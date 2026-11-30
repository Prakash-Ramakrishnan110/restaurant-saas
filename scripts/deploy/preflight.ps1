param(
    [string]$BaseUrl = "https://servemyfood.up.railway.app"
)
$ErrorActionPreference = "Continue"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$EvidencePath = Join-Path $RepoRoot "docs\evidence\deploy-preflight.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $EvidencePath) | Out-Null

$lines = New-Object System.Collections.Generic.List[string]
$lines.Add("# Production Preflight Check (Read-Only)")
$lines.Add("Target: $BaseUrl")
$lines.Add("Timestamp: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss K')")
$lines.Add("")

$anyFail = $false
function Record-Check {
    param([string]$Status, [string]$Name, [string]$Detail)
    if ($Status -eq "FAIL") { $script:anyFail = $true }
    $entry = "$Status | $Name | $Detail"
    $lines.Add($entry)
    Write-Output $entry
}

function Invoke-SafeGet {
    param([string]$Url, [hashtable]$Headers = @{})
    try {
        $r = Invoke-WebRequest -Uri $Url -Method GET -Headers $Headers -TimeoutSec 10 -UseBasicParsing -MaximumRedirection 0
        return @{ Status = [int]$r.StatusCode; Headers = $r.Headers; Body = [string]$r.Content }
    } catch {
        $resp = $_.Exception.Response
        $code = 0
        $hdrs = @{}
        $body = ""
        if ($resp) {
            try { $code = [int]$resp.StatusCode } catch {}
            try { $hdrs = $resp.Headers } catch {}
            try {
                $sr = New-Object System.IO.StreamReader($resp.GetResponseStream())
                $body = $sr.ReadToEnd()
            } catch {}
        }
        return @{ Status = $code; Headers = $hdrs; Body = $body; Error = $_.Exception.Message }
    }
}

# 1. HTTPS scheme
if ($BaseUrl.StartsWith("https://")) {
    Record-Check "PASS" "HTTPS_SCHEME" "Target uses HTTPS ($BaseUrl)"
} else {
    Record-Check "FAIL" "HTTPS_SCHEME" "Target does not use HTTPS ($BaseUrl)"
}

# 2. Health & Security Headers
$h = Invoke-SafeGet "$BaseUrl/health/"
if ($h.Status -eq 200) {
    Record-Check "PASS" "HEALTH_200" "GET /health/ returned 200"
} else {
    Record-Check "FAIL" "HEALTH_200" "GET /health/ returned $($h.Status)"
}

$hsts = [string]$h.Headers["Strict-Transport-Security"]
if ($hsts -match "max-age=") {
    Record-Check "PASS" "HSTS_HEADER" "Strict-Transport-Security: $hsts"
} else {
    Record-Check "FAIL" "HSTS_HEADER" "Strict-Transport-Security header missing"
}

$xcto = [string]$h.Headers["X-Content-Type-Options"]
if ($xcto -match "nosniff") {
    Record-Check "PASS" "NOSNIFF_HEADER" "X-Content-Type-Options: $xcto"
} else {
    Record-Check "FAIL" "NOSNIFF_HEADER" "X-Content-Type-Options nosniff missing"
}

$refPol = [string]$h.Headers["Referrer-Policy"]
if ($refPol -match "strict-origin-when-cross-origin") {
    Record-Check "PASS" "REFERRER_POLICY" "Referrer-Policy: $refPol"
} else {
    Record-Check "FAIL" "REFERRER_POLICY" "Referrer-Policy header missing or weak ('$refPol')"
}

$xfo = [string]$h.Headers["X-Frame-Options"]
if ($xfo -match "DENY|SAMEORIGIN") {
    Record-Check "PASS" "X_FRAME_OPTIONS" "X-Frame-Options: $xfo"
} else {
    Record-Check "FAIL" "X_FRAME_OPTIONS" "X-Frame-Options missing ('$xfo')"
}

$permPol = [string]$h.Headers["Permissions-Policy"]
if ($permPol -match "camera=\(\)") {
    Record-Check "PASS" "PERMISSIONS_POLICY" "Permissions-Policy: $permPol"
} else {
    Record-Check "FAIL" "PERMISSIONS_POLICY" "Permissions-Policy missing ('$permPol')"
}

$cspRo = [string]$h.Headers["Content-Security-Policy-Report-Only"]
if ($cspRo) {
    Record-Check "PASS" "CSP_REPORT_ONLY" "Content-Security-Policy-Report-Only present"
} else {
    Record-Check "FAIL" "CSP_REPORT_ONLY" "Content-Security-Policy-Report-Only missing"
}

# 3. Debug OFF
$nf = Invoke-SafeGet "$BaseUrl/__preflight_nonexistent_404_check__"
if ($nf.Body -match "You're seeing this error because you have|DJANGO_SETTINGS_MODULE|Traceback \(most recent call last\)") {
    Record-Check "FAIL" "DEBUG_OFF" "Django debug traceback exposed on 404"
} else {
    Record-Check "PASS" "DEBUG_OFF" "No Django debug trace on 404 (HTTP $($nf.Status))"
}

# 4. CORS rejects unknown Origin
$cors = Invoke-SafeGet "$BaseUrl/health/" @{ Origin = "https://evil.example" }
$acao = [string]$cors.Headers["Access-Control-Allow-Origin"]
if ($acao -eq "*" -or $acao -eq "https://evil.example") {
    Record-Check "FAIL" "CORS_EXACT" "Untrusted origin allowed: Access-Control-Allow-Origin=$acao"
} else {
    Record-Check "PASS" "CORS_EXACT" "Untrusted origin rejected (ACAO='$acao')"
}

# 5. Sign-in page does not offer demo quick-login text
$loginPage = Invoke-SafeGet "$BaseUrl/login"
if ($loginPage.Body -match "One-Click Demo|Demo Login|demo123|owner@kavericafe") {
    Record-Check "FAIL" "NO_DEMO_QUICK_LOGIN" "Sign-in page exposes demo quick-login text"
} else {
    Record-Check "PASS" "NO_DEMO_QUICK_LOGIN" "Sign-in page contains no demo quick-login text (HTTP $($loginPage.Status))"
}

# 6. Known demo emails with one wrong password return generic failure (throttle-safe single attempt each)
$demoEmails = @("owner@kavericafe.com", "demo@servemyfood.in", "admin@example.com")
$genericOk = $true
$loginDetails = @()
foreach ($em in $demoEmails) {
    $payload = (@{ email = $em; password = "WrongPassword!PreflightCheck99" } | ConvertTo-Json -Compress)
    try {
        $lr = Invoke-WebRequest -Uri "$BaseUrl/api/v1/auth/login/" -Method POST -Body $payload -ContentType "application/json" -TimeoutSec 10 -UseBasicParsing
        $genericOk = $false
        $loginDetails += "$em->HTTP $($lr.StatusCode)"
    } catch {
        $resp = $_.Exception.Response
        $code = if ($resp) { [int]$resp.StatusCode } else { 0 }
        $loginDetails += "$em->HTTP $code"
        if ($code -notin @(400, 401, 403, 429)) {
            $genericOk = $false
        }
    }
    Start-Sleep -Milliseconds 300
}
if ($genericOk) {
    Record-Check "PASS" "DEMO_LOGIN_GENERIC_FAIL" "Known demo emails returned generic auth failure ($($loginDetails -join ', '))"
} else {
    Record-Check "FAIL" "DEMO_LOGIN_GENERIC_FAIL" "Unexpected login response ($($loginDetails -join ', '))"
}

# 7. /admin/, /api/docs/, /api/schema/ not publicly open in production
$adm = Invoke-SafeGet "$BaseUrl/admin/"
if ($adm.Status -in @(301, 302, 401, 403, 404)) {
    Record-Check "PASS" "ADMIN_GATED" "GET /admin/ returned HTTP $($adm.Status) (not open unauthenticated)"
} else {
    Record-Check "FAIL" "ADMIN_GATED" "GET /admin/ returned HTTP $($adm.Status)"
}

$docs = Invoke-SafeGet "$BaseUrl/api/docs/"
if ($docs.Status -in @(401, 403, 404)) {
    Record-Check "PASS" "API_DOCS_CLOSED" "GET /api/docs/ returned HTTP $($docs.Status)"
} else {
    Record-Check "FAIL" "API_DOCS_CLOSED" "GET /api/docs/ is publicly open (HTTP $($docs.Status))"
}

$schema = Invoke-SafeGet "$BaseUrl/api/schema/"
if ($schema.Status -in @(401, 403, 404)) {
    Record-Check "PASS" "API_SCHEMA_CLOSED" "GET /api/schema/ returned HTTP $($schema.Status)"
} else {
    Record-Check "FAIL" "API_SCHEMA_CLOSED" "GET /api/schema/ is publicly open (HTTP $($schema.Status))"
}

# 8. Directory indexes off
$dirIdx = Invoke-SafeGet "$BaseUrl/static/"
if ($dirIdx.Body -match "Index of /|<title>Directory listing") {
    Record-Check "FAIL" "DIRECTORY_INDEX_OFF" "Directory listing exposed at /static/"
} else {
    Record-Check "PASS" "DIRECTORY_INDEX_OFF" "No directory index at /static/ (HTTP $($dirIdx.Status))"
}

$lines.Add("")
$lines.Add("OVERALL: $(if ($anyFail) { 'FAIL' } else { 'PASS' })")
$lines | Set-Content -Path $EvidencePath -Encoding UTF8
Write-Output "Saved preflight evidence to $EvidencePath"
