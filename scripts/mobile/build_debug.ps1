param(
    [string]$ApiBaseUrl = "http://10.0.2.2:8000"
)
$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$FrontendDir = Join-Path $RepoRoot "frontend"
$AndroidDir = Join-Path $RepoRoot "mobile\android"
$EvidenceDir = Join-Path $RepoRoot "docs\evidence\mobile"
New-Item -ItemType Directory -Force -Path $EvidenceDir | Out-Null

# Safety Gate (S5): Debug builds must NEVER target production URLs
$envJson = Get-Content (Join-Path $RepoRoot "mobile\config\environments.json") -Raw | ConvertFrom-Json
$prodHosts = @($envJson.production.allowedHosts)
$prodUrl = [string]$envJson.production.apiBaseUrl
$targetHost = ""
try { $targetHost = ([Uri]$ApiBaseUrl).Host.ToLowerInvariant() } catch { $targetHost = $ApiBaseUrl.ToLowerInvariant() }
foreach ($h in $prodHosts) {
    if ($targetHost -eq ([string]$h).ToLowerInvariant()) {
        throw "BLOCKED (S5): Debug builds must never target production URL/host ($h). Use build_release.ps1 for production."
    }
}
if ($prodUrl -and ($ApiBaseUrl.TrimEnd('/') -ieq $prodUrl.TrimEnd('/'))) {
    throw "BLOCKED (S5): Debug builds must never target production URL ($prodUrl)."
}

# Check tools
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js not found" }
if (-not (Get-Command java -ErrorAction SilentlyContinue)) { throw "JDK 17 not found" }

# Version from git
$verCode = [int](git rev-list --count HEAD)
$verName = (git describe --tags --always).Trim()

Push-Location $FrontendDir
try {
    $env:VITE_NATIVE = "1"
    $env:VITE_API_BASE_URL = $ApiBaseUrl
    $env:NODE_OPTIONS = "--max-old-space-size=2048"
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend native build failed" }
    npx.cmd cap sync android
    if ($LASTEXITCODE -ne 0) { throw "Capacitor sync failed" }
} finally {
    Pop-Location
}

Push-Location $AndroidDir
try {
    .\gradlew.bat assembleStagingDebug "-PappVersionCode=$verCode" "-PappVersionName=$verName"
    if ($LASTEXITCODE -ne 0) { throw "Gradle assembleStagingDebug failed" }
} finally {
    Pop-Location
}

$apkPath = Join-Path $AndroidDir "app\build\outputs\apk\staging\debug\app-staging-debug.apk"
if (-not (Test-Path $apkPath)) { throw "Debug APK not found at $apkPath" }
$sizeBytes = (Get-Item $apkPath).Length
$sha256 = (Get-FileHash $apkPath -Algorithm SHA256).Hash

$report = @"
Build Type: Staging Debug (Developer tool only - NEVER share with restaurants)
Version Code: $verCode
Version Name: $verName
API Base URL: $ApiBaseUrl
APK Path: $apkPath
Size (bytes): $sizeBytes
Size (MB): $([math]::Round($sizeBytes / 1MB, 2))
SHA-256: $sha256
"@
$report | Set-Content (Join-Path $EvidenceDir "debug-apk-info.txt") -Encoding UTF8
Write-Output $report
