# Deployment & Infrastructure Guide
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-DEP-001

---

## 1. Container Architecture (Docker & Docker Compose)

The entire system is containerized with multi-stage Docker builds ensuring lightweight, secure production images.

```yaml
services:
  api:
    build:
      context: ./services/api
      dockerfile: Dockerfile
    ports:
      - "8000:8000"
    environment:
      - DATABASE_URL=postgresql+asyncpg://postgres:postgres@db:5432/smart_health
      - REDIS_URL=redis://redis:6379/0
    depends_on:
      - db
      - redis

  worker:
    build:
      context: ./services/api
      dockerfile: Dockerfile.worker
    environment:
      - DATABASE_URL=postgresql+asyncpg://postgres:postgres@db:5432/smart_health
      - REDIS_URL=redis://redis:6379/0
    depends_on:
      - db
      - redis

  web:
    build:
      context: ./apps/web
      dockerfile: Dockerfile
    ports:
      - "3000:3000"
    environment:
      - NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
    depends_on:
      - api

  db:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: smart_health
    volumes:
      - pgdata:/var/lib/postgresql/data
    ports:
      - "5432:5432"

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"

volumes:
  pgdata:
```

---

## 2. CI/CD Pipeline Stages

1. **Static Analysis & Security Scan:** Code linting (`ruff`, `eslint`), secret scanning (`detect-secrets`), vulnerability scans on dependencies.
2. **Automated Test Matrix:** Unit tests, database migrations rollback test, authorization matrix coverage test.
3. **Container Build & Attestation:** Build non-root container images with immutable version tags.
4. **Staging Smoke Tests:** Health check verification (`/healthz` and `/readyz`).
5. **Zero-Downtime Rolling Deployment:** Blue/Green or rolling update with readiness probes.

