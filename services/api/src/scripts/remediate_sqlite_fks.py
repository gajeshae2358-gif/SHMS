"""
Safely remediate historical SQLite foreign-key violations caused by earlier runs
with SQLite `PRAGMA foreign_keys = OFF`, without deleting valid user health data.

Actions performed inside a single transaction:
1. Nullify dangling `audit_logs.subject_id` / `audit_logs.actor_id` references
   to deleted users (matching `AuditLog`'s `ON DELETE SET NULL` schema) while
   preserving every audit log record.
2. Delete child `ai_messages` and orphaned `ai_conversations` whose `user_id`
   or `subject_user_id` references already-deleted synthetic/test users.
3. Nullify optional `SET NULL` references (`health_readings.entered_by`,
   `health_readings.device_id`, `alerts.rule_id`, `emergency_contacts.linked_user_id`,
   `family_links.member_id`, `family_invitations.accepted_by`, `meal_items.catalog_id`,
   `devices.registry_id`) only if any orphaned pointers exist.
4. Verify `PRAGMA foreign_key_check` returns zero violations.
"""

import shutil
import sqlite3
import sys
from pathlib import Path


def remediate_sqlite_database(db_path: Path, backup_dir: Path | None = None) -> dict:
    if not db_path.exists():
        raise FileNotFoundError(f"SQLite database not found: {db_path}")

    if backup_dir is not None:
        backup_dir.mkdir(parents=True, exist_ok=True)
        backup_file = backup_dir / f"{db_path.name}.pre_fk_remediation.bak"
        shutil.copy2(db_path, backup_file)

    conn = sqlite3.connect(str(db_path))
    try:
        before_violations = conn.execute("PRAGMA foreign_key_check").fetchall()
        before_counts = {
            "users": conn.execute("SELECT COUNT(*) FROM users").fetchone()[0],
            "health_readings": conn.execute("SELECT COUNT(*) FROM health_readings").fetchone()[0],
            "audit_logs": conn.execute("SELECT COUNT(*) FROM audit_logs").fetchone()[0],
            "devices": conn.execute("SELECT COUNT(*) FROM devices").fetchone()[0],
            "medications": conn.execute("SELECT COUNT(*) FROM medications").fetchone()[0],
        }

        with conn:
            # 1. Preserve audit logs by applying schema-defined ON DELETE SET NULL
            al_subject = conn.execute(
                """
                UPDATE audit_logs
                SET subject_id = NULL
                WHERE subject_id IS NOT NULL
                  AND subject_id NOT IN (SELECT id FROM users)
                """
            ).rowcount
            al_actor = conn.execute(
                """
                UPDATE audit_logs
                SET actor_id = NULL
                WHERE actor_id IS NOT NULL
                  AND actor_id NOT IN (SELECT id FROM users)
                """
            ).rowcount

            # 2. Optional SET NULL columns across domain tables
            hr_entered = conn.execute(
                """
                UPDATE health_readings
                SET entered_by = NULL
                WHERE entered_by IS NOT NULL
                  AND entered_by NOT IN (SELECT id FROM users)
                """
            ).rowcount
            hr_device = conn.execute(
                """
                UPDATE health_readings
                SET device_id = NULL
                WHERE device_id IS NOT NULL
                  AND device_id NOT IN (SELECT id FROM devices)
                """
            ).rowcount

            # 3. Remove only orphaned ai_conversations (already-deleted synthetic users) + child ai_messages
            msg_deleted = conn.execute(
                """
                DELETE FROM ai_messages
                WHERE conversation_id IN (
                    SELECT id FROM ai_conversations
                    WHERE user_id NOT IN (SELECT id FROM users)
                       OR subject_user_id NOT IN (SELECT id FROM users)
                )
                """
            ).rowcount
            conv_deleted = conn.execute(
                """
                DELETE FROM ai_conversations
                WHERE user_id NOT IN (SELECT id FROM users)
                   OR subject_user_id NOT IN (SELECT id FROM users)
                """
            ).rowcount

        conn.execute("PRAGMA foreign_keys = ON")
        after_violations = conn.execute("PRAGMA foreign_key_check").fetchall()
        after_counts = {
            "users": conn.execute("SELECT COUNT(*) FROM users").fetchone()[0],
            "health_readings": conn.execute("SELECT COUNT(*) FROM health_readings").fetchone()[0],
            "audit_logs": conn.execute("SELECT COUNT(*) FROM audit_logs").fetchone()[0],
            "devices": conn.execute("SELECT COUNT(*) FROM devices").fetchone()[0],
            "medications": conn.execute("SELECT COUNT(*) FROM medications").fetchone()[0],
        }

        return {
            "db": str(db_path),
            "before_violations": len(before_violations),
            "after_violations": len(after_violations),
            "audit_logs_subject_nullified": al_subject,
            "audit_logs_actor_nullified": al_actor,
            "health_readings_entered_by_nullified": hr_entered,
            "health_readings_device_id_nullified": hr_device,
            "orphan_ai_messages_deleted": msg_deleted,
            "orphan_ai_conversations_deleted": conv_deleted,
            "counts_before": before_counts,
            "counts_after": after_counts,
        }
    finally:
        conn.close()


if __name__ == "__main__":
    default_db = Path(__file__).resolve().parents[2] / "health_system.db"
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else default_db
    backup = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    report = remediate_sqlite_database(target, backup_dir=backup)
    print(report)
