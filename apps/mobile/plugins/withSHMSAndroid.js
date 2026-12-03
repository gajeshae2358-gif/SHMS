const fs = require("fs");
const path = require("path");
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
} = require("expo/config-plugins");

const HEALTH_CONNECT_PERMISSIONS = [
  "android.permission.health.READ_HEART_RATE",
  "android.permission.health.READ_OXYGEN_SATURATION",
  "android.permission.health.READ_BLOOD_PRESSURE",
  "android.permission.health.READ_BLOOD_GLUCOSE",
  "android.permission.health.READ_BODY_TEMPERATURE",
  "android.permission.health.READ_STEPS",
  "android.permission.health.READ_SLEEP",
  "android.permission.health.READ_RESPIRATORY_RATE",
];

const BLE_PERMISSIONS = [
  { name: "android.permission.BLUETOOTH_SCAN", usesPermissionFlags: "neverForLocation" },
  { name: "android.permission.BLUETOOTH_CONNECT" },
  { name: "android.permission.ACCESS_FINE_LOCATION" },
  { name: "android.permission.ACCESS_COARSE_LOCATION" },
];

function ensurePermission(manifest, permObj) {
  if (!manifest["uses-permission"]) {
    manifest["uses-permission"] = [];
  }
  const exists = manifest["uses-permission"].some(
    (entry) => entry.$ && entry.$["android:name"] === permObj.name
  );
  if (!exists) {
    const attrs = { "android:name": permObj.name };
    if (permObj.usesPermissionFlags) {
      attrs["android:usesPermissionFlags"] = permObj.usesPermissionFlags;
    }
    manifest["uses-permission"].push({ $: attrs });
  }
}

module.exports = function withSHMSAndroid(config) {
  config = withAppBuildGradle(config, (cfg) => {
    let contents = cfg.modResults.contents;
    const depLine = 'implementation("androidx.health.connect:connect-client:1.1.0")';
    if (!contents.includes("androidx.health.connect:connect-client")) {
      contents = contents.replace(
        /dependencies\s*\{/,
        `dependencies {\n    ${depLine}`
      );
      cfg.modResults.contents = contents;
    }
    return cfg;
  });

  config = withMainApplication(config, (cfg) => {
    let contents = cfg.modResults.contents;
    const isKotlin = cfg.modResults.language === "kt";

    if (isKotlin) {
      if (!contents.includes("import com.shms.health.HealthConnectPackage")) {
        contents = contents.replace(
          /package\s+[^\r\n]+/,
          (match) => `${match}\n\nimport com.shms.health.HealthConnectPackage`
        );
      }
      if (!contents.includes("HealthConnectPackage()")) {
        if (/PackageList\(this\)\.packages\.apply\s*\{/.test(contents)) {
          contents = contents.replace(
            /PackageList\(this\)\.packages\.apply\s*\{/,
            (match) => `${match}\n              add(HealthConnectPackage())`
          );
        } else {
          contents = contents.replace(
            /return\s+PackageList\(this\)\.packages/,
            `return PackageList(this).packages.apply {\n              add(HealthConnectPackage())\n            }`
          );
        }
      }
    } else {
      if (!contents.includes("import com.shms.health.HealthConnectPackage;")) {
        contents = contents.replace(
          /package\s+[^\r\n]+;/,
          (match) => `${match}\n\nimport com.shms.health.HealthConnectPackage;`
        );
      }
      if (!contents.includes("new HealthConnectPackage()")) {
        contents = contents.replace(
          /return\s+packages;/,
          `packages.add(new HealthConnectPackage());\n      return packages;`
        );
      }
    }

    cfg.modResults.contents = contents;
    return cfg;
  });

  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;

    for (const perm of HEALTH_CONNECT_PERMISSIONS) {
      ensurePermission(manifest, { name: perm });
    }
    for (const blePerm of BLE_PERMISSIONS) {
      ensurePermission(manifest, blePerm);
    }

    if (!manifest.queries) {
      manifest.queries = [];
    }
    const hasHcQuery = manifest.queries.some(
      (q) =>
        q.package &&
        q.package.some(
          (p) => p.$ && p.$["android:name"] === "com.google.android.apps.healthdata"
        )
    );
    if (!hasHcQuery) {
      manifest.queries.push({
        package: [{ $: { "android:name": "com.google.android.apps.healthdata" } }],
      });
    }

    const application = manifest.application && manifest.application[0];
    if (application) {
      if (application.activity && application.activity[0]) {
        const mainActivity = application.activity[0];
        if (!mainActivity["intent-filter"]) {
          mainActivity["intent-filter"] = [];
        }
        const hasRationale = mainActivity["intent-filter"].some(
          (f) =>
            f.action &&
            f.action.some(
              (a) =>
                a.$ &&
                a.$["android:name"] ===
                  "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE"
            )
        );
        if (!hasRationale) {
          mainActivity["intent-filter"].push({
            action: [
              {
                $: {
                  "android:name":
                    "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE",
                },
              },
            ],
          });
        }
      }

      if (!application["activity-alias"]) {
        application["activity-alias"] = [];
      }
      const hasAlias = application["activity-alias"].some(
        (alias) =>
          alias.$ && alias.$["android:name"] === "ViewPermissionUsageActivity"
      );
      if (!hasAlias) {
        application["activity-alias"].push({
          $: {
            "android:name": "ViewPermissionUsageActivity",
            "android:exported": "true",
            "android:targetActivity": ".MainActivity",
            "android:permission":
              "android.permission.START_VIEW_PERMISSION_USAGE",
          },
          "intent-filter": [
            {
              action: [
                {
                  $: {
                    "android:name":
                      "android.intent.action.VIEW_PERMISSION_USAGE",
                  },
                },
              ],
              category: [
                {
                  $: {
                    "android:name":
                      "android.intent.category.HEALTH_PERMISSIONS",
                  },
                },
              ],
            },
          ],
        });
      }
    }

    return cfg;
  });

  config = withDangerousMod(config, [
    "android",
    async (cfg) => {
      const projectRoot = cfg.modRequest.projectRoot;
      const srcDir = path.join(projectRoot, "native", "android");
      const dstDir = path.join(
        cfg.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "java",
        "com",
        "shms",
        "health"
      );
      fs.mkdirSync(dstDir, { recursive: true });
      for (const file of ["HealthConnectModule.kt", "HealthConnectPackage.kt"]) {
        const srcFile = path.join(srcDir, file);
        if (fs.existsSync(srcFile)) {
          fs.copyFileSync(srcFile, path.join(dstDir, file));
        }
      }
      return cfg;
    },
  ]);

  return config;
};
