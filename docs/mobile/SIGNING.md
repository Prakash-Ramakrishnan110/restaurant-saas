# Android Release Signing Guide

## Rules
- **NEVER** commit `.jks`, `.keystore`, or signing passwords to git.
- **NEVER** share debug APKs (`app-staging-debug.apk`) with restaurants.
- Debug builds targeting production URLs are blocked automatically by `scripts/mobile/build_debug.ps1`.

## 1. Generate Owner Release Keystore (one-time, stored in owner password manager)
```bash
keytool -genkey -v -keystore servemyfood-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias servemyfood-staff
```

## 2. Configure Environment Variables Before Building Release
```powershell
$env:ANDROID_KEYSTORE_PATH     = "C:\secure\servemyfood-release.jks"
$env:ANDROID_KEYSTORE_PASSWORD = "<owner-store-password>"
$env:ANDROID_KEY_ALIAS         = "servemyfood-staff"
$env:ANDROID_KEY_PASSWORD      = "<owner-key-password>"
```

## 3. Build Signed Release APK
```powershell
# Staging release (package: in.fusionengine.servemyfood.staff.staging)
.\scripts\mobile\build_release.ps1 -EnvName staging

# Production release (package: in.fusionengine.servemyfood.staff)
.\scripts\mobile\build_release.ps1 -EnvName production
```

## 4. Verify Release Security Flags
- `debuggable false`
- `minifyEnabled true` & `shrinkResources true`
- `android:allowBackup="false"`
- `android:usesCleartextTraffic="false"`
- `WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)` (disabled in release)
- APK size and SHA-256 recorded in `docs/evidence/mobile/release-<env>-apk-info.txt`
