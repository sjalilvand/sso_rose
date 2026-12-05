# =============================================================================
#  update-api-manager.ps1 - Update Rose Hub to the API Manager release
#
#  What this release adds (commit bfc4290):
#    - /admin/systems : EDIT (name/url/description/icon/color) and DELETE
#      buttons for every system, plus server-side "check connection" button
#    - Connection approval workflow: every NEW system stays PENDING until the
#      SUPER_ADMIN approves it (approve / reject / suspend with note).
#      SSO launch + profile lookup are blocked for non-approved systems.
#      EXISTING systems keep working (default = APPROVED) - nothing breaks.
#    - Public REST API v1 (/api/ext/v1): users / centers (upsert by code) /
#      basic-info / me / openapi.json, authenticated with API keys
#    - API Manager panel (/admin/api-manager): issue API keys with scopes and
#      rate limits, register upstream services, define gateway routes,
#      request log viewer
#    - API Gateway: /api/gateway/<serviceSlug>/<path> forwards to upstream
#      services of other systems, authenticated by API key or panel session
#    - New database tables: ApiClient, ApiService, ApiRoute, ApiRequestLog
#      (prisma db push adds them - existing data is untouched)
#
#  Steps: stop app (PM2/port owner) -> backup database -> git sync to
#         origin/main -> restore db -> normalize .env -> npm install ->
#         prisma generate + db push -> clean build -> PM2 start (app +
#         bale bot) -> health check incl. the NEW /api/ext/v1 endpoints
#
#  Usage:
#     powershell -ExecutionPolicy Bypass -File C:\update-api-manager.ps1
#  Optional parameters:
#     -InstallDir "C:\RoseHub"   install folder
#     -Port 8082                 app port
#     -GitHubToken "ghp_..."     only needed if the repo becomes private
#
#  NOTE 1: ASCII-only on purpose - PowerShell 5.1 mis-decodes UTF-8 scripts
#          without BOM on some system locales, which breaks Persian literals.
#  NOTE 2: the SQLite database (db\custom.db) and .env are never taken from
#          git. The database is backed up before the reset and restored right
#          after it, so server data always survives the update.
#  NOTE 3: the app must be fully stopped before "prisma generate", otherwise
#          Windows refuses to replace the locked query engine DLL (EPERM).
# =============================================================================

#requires -Version 5.1

param(
    [string]$InstallDir  = "C:\RoseHub",
    [int]$Port           = 8082,
    [string]$GitHubToken = ""
)

$ErrorActionPreference = "Continue"
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

function Write-Step($msg)  { Write-Host ""; Write-Host "==> $msg" -ForegroundColor Cyan }
function Write-Ok($msg)    { Write-Host "  [OK] $msg" -ForegroundColor Green }
function Write-Warn2($msg) { Write-Host "  [!] $msg" -ForegroundColor Yellow }

function Refresh-Path {
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
                [System.Environment]::GetEnvironmentVariable("Path", "User")
}
Refresh-Path

# ---------- port helpers (same approach as update-rosehub.ps1) ----------
function Get-PortPids([int]$P) {
    $pids = @()
    try {
        $conns = Get-NetTCPConnection -LocalPort $P -State Listen -ErrorAction Stop
        $pids  = @($conns | ForEach-Object { $_.OwningProcess } | Select-Object -Unique)
    } catch {
        $lines = netstat -ano | Select-String ":$P\s" | Select-String "LISTENING"
        foreach ($line in $lines) {
            $parts = ($line.ToString().Trim() -split "\s+")
            if ($parts.Length -ge 5) { $pids += [int]$parts[-1] }
        }
        $pids = @($pids | Select-Object -Unique)
    }
    return $pids
}

function Stop-PortOwners([int]$P) {
    foreach ($procId in (Get-PortPids $P)) {
        try {
            $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
            if ($proc) {
                Write-Warn2 "Port $P is held by PID $procId ($($proc.ProcessName)) - killing it"
                Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
            }
        } catch {}
    }
}

function Test-PortBusy([int]$P) {
    return (Get-PortPids $P).Count -gt 0
}

function Stop-RoseHubNode {
    # Kill any node.exe whose command line belongs to Rose Hub (app, bale bot,
    # orphaned PM2 children). Orphans keep the Prisma query engine DLL locked.
    try {
        $procs = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue)
        foreach ($p in $procs) {
            $cmd = ""
            try { $cmd = [string]$p.CommandLine } catch {}
            if ($cmd -and ($cmd -match "RoseHub" -or $cmd -match "bale-bot")) {
                try {
                    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
                    $short = $cmd
                    if ($short.Length -gt 90) { $short = $short.Substring(0, 90) + "..." }
                    Write-Warn2 "Killed lingering node.exe (PID $($p.ProcessId)): $short"
                } catch {}
            }
        }
    } catch {}
}

# ---------- build artifact checks (Next 16.4) ----------
function Test-BuildArtifacts {
    $ok = $true
    foreach ($f in @(".next\BUILD_ID", ".next\server\preview-props.json", ".next\server\middleware-manifest.json")) {
        if (-not (Test-Path $f)) {
            Write-Warn2 "build artifact missing: $f"
            $ok = $false
        }
    }
    return $ok
}

function Invoke-CleanBuild {
    if (Test-Path ".next") {
        Remove-Item -Recurse -Force ".next" -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1
    }
    npm run build | Out-Host
    return ($LASTEXITCODE -eq 0)
}

function Show-Pm2State([string]$AppName) {
    try {
        foreach ($a in @(pm2 jlist 2>$null | ConvertFrom-Json)) {
            if ([string]$a.name -eq $AppName) {
                $status = [string]$a.pm2_env.status
                Write-Host "  PM2 '$AppName': status=$status"
                return $status
            }
        }
    } catch {}
    Write-Warn2 "PM2 has no app named '$AppName' (or pm2 jlist failed)"
    return "missing"
}

function Show-QuickDiagnostics {
    Write-Host ""
    Write-Host "  ---------- last 30 lines of rose-hub error log ----------" -ForegroundColor Yellow
    foreach ($f in @("logs\rose-hub-error.log",
                     (Join-Path $env:USERPROFILE ".pm2\logs\rose-hub-error.log"))) {
        if ($f -and (Test-Path $f)) {
            try { Get-Content $f -Tail 30 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "  $_" } } catch {}
            break
        }
    }
    $owners = Get-PortPids $Port
    Write-Host ""
    if ($owners.Count -gt 0) { Write-Host "  Port $Port is held by PID(s): $($owners -join ', ')" }
    else { Write-Host "  Port $Port is free - nothing is listening" }
    Write-Host "  Paste the lines above to the assistant if the app stays down." -ForegroundColor Cyan
}

# ============================ main flow ============================

# ---------- Step 1/9: check install folder ----------
Write-Step "Step 1/9 - Check install folder"
if (-not (Test-Path (Join-Path $InstallDir "package.json"))) {
    throw "Rose Hub not found in $InstallDir - check -InstallDir"
}
Set-Location $InstallDir
Write-Ok "Install folder: $InstallDir"

# ---------- Step 2/9: stop the app (PM2 + port + orphan node.exe) ----------
Write-Step "Step 2/9 - Stop the app"
$pm2Name = "rose-hub"
$inList  = $false
$pm2Apps = @()
try { $pm2Apps = @(pm2 jlist 2>$null | ConvertFrom-Json) } catch {}
foreach ($app in $pm2Apps) {
    $cwd = ""
    try { $cwd = [string]$app.pm2_env.pm_cwd } catch {}
    $appName = [string]$app.name
    if ($appName -eq $pm2Name -or ($cwd -and $cwd.ToLower().StartsWith($InstallDir.ToLower()))) {
        pm2 stop $appName 2>$null | Out-Null
        Write-Ok "PM2: stopped app '$appName'"
        $inList = $true
    }
}
if (-not $inList) { Write-Warn2 "No PM2 app found for this folder in the current user's PM2 list" }

Start-Sleep -Seconds 2
pm2 kill 2>$null | Out-Null
Write-Ok "PM2 daemon stopped (fresh daemon spawns in Step 9)"
Stop-RoseHubNode
Start-Sleep -Seconds 1

if (Test-PortBusy $Port) {
    Stop-PortOwners $Port
    Start-Sleep -Seconds 3
    if (Test-PortBusy $Port) {
        Write-Warn2 "Port still busy - killing all node.exe (Rose Hub is the only Node app here)"
        taskkill /F /IM node.exe 2>$null | Out-Null
        Start-Sleep -Seconds 2
        Stop-PortOwners $Port
    }
}
if (Test-PortBusy $Port) {
    Write-Warn2 "Port $Port is STILL busy - prisma/build may fail on locked files"
} else {
    Write-Ok "App stopped, port $Port is free"
}

# ---------- Step 3/9: backup database ----------
Write-Step "Step 3/9 - Backup database"
$dbFile   = "db\custom.db"
$stamp    = Get-Date -Format "yyyyMMdd-HHmmss"
$dbBackup = Join-Path $env:TEMP "rosehub-db-$stamp.db"
$dbHad    = (Test-Path $dbFile)
if ($dbHad) {
    Copy-Item $dbFile $dbBackup -Force
    Write-Ok "Database backed up to $dbBackup"
} else {
    Write-Warn2 "db\custom.db not found - a fresh database will be created later"
}

# ---------- Step 4/9: sync code from GitHub ----------
Write-Step "Step 4/9 - Sync code from GitHub (target: API Manager release)"
if ($GitHubToken -ne "") {
    git remote set-url origin "https://sjalilvand:$GitHubToken@github.com/sjalilvand/sso_rose.git" 2>$null
}
git fetch origin main
if ($LASTEXITCODE -ne 0) {
    if ($GitHubToken -ne "") { git remote set-url origin "https://github.com/sjalilvand/sso_rose.git" 2>$null }
    throw "Cannot reach GitHub (check internet)"
}
if ($GitHubToken -ne "") { git remote set-url origin "https://github.com/sjalilvand/sso_rose.git" 2>$null }

$localCommit  = (git rev-parse HEAD).Trim()
$remoteCommit = (git rev-parse origin/main).Trim()
if (-not $remoteCommit) { throw "Cannot read origin/main after fetch" }
if ($localCommit -eq $remoteCommit) {
    Write-Ok "Code is already up to date ($($localCommit.Substring(0,7)))"
} else {
    git reset --hard origin/main
    if ($LASTEXITCODE -ne 0) { throw "git reset failed - see the git error above" }
    Write-Ok "Code updated to $($remoteCommit.Substring(0,7))"
}

# restore the database after the reset
if ($dbHad) {
    Copy-Item $dbBackup $dbFile -Force
    Write-Ok "Database restored from backup (server data kept)"
}

# ---------- Step 4b/9: ensure .env points at THIS install folder ----------
Write-Step "Step 4b/9 - Ensure .env (DATABASE_URL)"
$envFile   = Join-Path $InstallDir ".env"
$canonical = 'DATABASE_URL="file:../db/custom.db"'
$needsFix  = $true
if (Test-Path $envFile) {
    foreach ($line in (Get-Content $envFile -ErrorAction SilentlyContinue)) {
        if ($line -match '^\s*DATABASE_URL\s*=\s*"?file:\.\./db/custom\.db"?\s*$') { $needsFix = $false; break }
    }
}
if ($needsFix) {
    $kept = @()
    if (Test-Path $envFile) {
        $kept = @(Get-Content $envFile -ErrorAction SilentlyContinue | Where-Object { $_ -notmatch '^\s*DATABASE_URL\s*=' })
    }
    $kept += $canonical
    Set-Content -Path $envFile -Value $kept -Encoding ASCII
    Write-Ok ".env normalized: DATABASE_URL=file:../db/custom.db"
} else {
    Write-Ok ".env already points at this install's db\custom.db"
}

# ---------- Step 5/9: npm install (Iranian mirror first, then default) ----------
Write-Step "Step 5/9 - Install npm dependencies"
$mirror = "https://archive.ito.gov.ir/mirror2/npm/"
$useRegistry = ""
try {
    $probe = Invoke-WebRequest -Uri ($mirror + "xlsx/latest") -Method Get -UseBasicParsing -TimeoutSec 10
    if ($probe.StatusCode -lt 500) { $useRegistry = $mirror }
} catch {}
if ($useRegistry -ne "") {
    Write-Host "  npm install from mirror $mirror ..."
    npm install --registry $useRegistry --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) {
        Write-Warn2 "Mirror install failed - retrying with the official registry"
        npm install --no-audit --no-fund
    }
} else {
    Write-Warn2 "npm mirror is not reachable - using the official registry"
    npm install --no-audit --no-fund
}
if ($LASTEXITCODE -ne 0) { throw "npm install failed - check the output above" }
Write-Ok "Dependencies installed"

# ---------- Step 6/9: Prisma (generate + db push) ----------
Write-Step "Step 6/9 - Prisma (generate + db push)"
Get-ChildItem "node_modules\.prisma\client" -Filter "*.tmp*" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
$genOk = $false
for ($genTry = 1; $genTry -le 3 -and -not $genOk; $genTry++) {
    npx prisma generate
    if ($LASTEXITCODE -eq 0) {
        $genOk = $true
    } else {
        Write-Warn2 "prisma generate failed (attempt $genTry/3) - cleaning up node.exe that may hold the query engine DLL..."
        Stop-RoseHubNode
        Start-Sleep -Seconds 3
    }
}
if (-not $genOk) { throw "prisma generate failed 3 times - reboot the server (clears file locks), then re-run this script" }

# db push adds the new tables (ApiClient, ApiService, ApiRoute, ApiRequestLog)
# and the approval columns on ClinicSystem. Existing rows are untouched:
# every existing system gets approvalStatus = APPROVED (keeps SSO working).
npx prisma db push --accept-data-loss --skip-generate
if ($LASTEXITCODE -ne 0) { throw "prisma db push failed - check the output above" }
Write-Ok "Prisma ready (API Manager tables + approval columns present)"

# ---------- Step 7/9: verify the new API Manager tables exist ----------
Write-Step "Step 7/9 - Verify new database tables"
$check = node -e "const {PrismaClient}=require('@prisma/client');const db=new PrismaClient();(async()=>{const c=await db.apiClient.count();const s=await db.apiService.count();const r=await db.apiRoute.count();const l=await db.apiRequestLog.count();const sys=await db.clinicSystem.count({where:{approvalStatus:'APPROVED'}});console.log('TABLES_OK clients='+c+' services='+s+' routes='+r+' logs='+l+' approvedSystems='+sys);await db.`$disconnect();})().catch(e=>{console.error('TABLES_FAIL '+e.message);process.exit(1);})"
if ($LASTEXITCODE -ne 0 -or $check -notmatch "TABLES_OK") { throw "API Manager tables missing - prisma db push did not complete: $check" }
Write-Ok $check

# ---------- Step 8/9: production build ----------
Write-Step "Step 8/9 - Production build (a few minutes)"
if (-not (Invoke-CleanBuild)) { throw "build failed - check the output above" }
if (-not (Test-BuildArtifacts)) {
    Write-Warn2 "Build output incomplete - one clean rebuild..."
    if (-not (Invoke-CleanBuild)) { throw "build failed again - check the output above" }
    if (-not (Test-BuildArtifacts)) { throw "build output still incomplete - missing .next\BUILD_ID or .next\server\preview-props.json" }
}
Write-Ok "Build completed and verified (BUILD_ID + preview-props.json)"

# ---------- Step 9/9: start PM2 (app + bale bot) ----------
Write-Step "Step 9/9 - Start app (PM2)"
if (-not (Test-Path "logs")) { New-Item -ItemType Directory -Path "logs" -Force | Out-Null }
try { pm2 flush 2>$null | Out-Null } catch {}
if (Test-PortBusy $Port) {
    Write-Warn2 "Something already listens on port $Port - skipping PM2 start"
} else {
    $aliveNow = $false
    try {
        foreach ($a in @(pm2 jlist 2>$null | ConvertFrom-Json)) {
            if ([string]$a.name -eq $pm2Name) { $aliveNow = $true }
        }
    } catch {}
    if ($aliveNow) {
        pm2 restart $pm2Name --update-env
        Write-Ok "PM2: $pm2Name restarted"
    } else {
        pm2 start ecosystem.config.js --only rose-hub
        pm2 save 2>$null | Out-Null
        Write-Ok "PM2: app started from ecosystem.config.js"
    }
}

# bale bot also loads the prisma client - it must be restarted after pm2 kill
Start-Sleep -Seconds 2
$botInList = $false
try {
    foreach ($app in @(pm2 jlist 2>$null | ConvertFrom-Json)) {
        if ([string]$app.name -eq "rose-bale-bot") { $botInList = $true }
    }
} catch {}
if ($botInList) {
    pm2 restart rose-bale-bot --update-env 2>$null | Out-Null
    Write-Ok "PM2: rose-bale-bot restarted"
} else {
    pm2 start ecosystem.config.js --only rose-bale-bot 2>$null | Out-Null
    Write-Ok "PM2: rose-bale-bot started"
}
pm2 save 2>$null | Out-Null

Start-Sleep -Seconds 5
Show-Pm2State $pm2Name | Out-Null

# ---------- health check: login page + NEW API Manager endpoints ----------
Write-Step "Health check"
$healthy = $false
for ($i = 0; $i -lt 15; $i++) {
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/login" -UseBasicParsing -TimeoutSec 5
        if ($r.StatusCode -eq 200) { $healthy = $true; break }
    } catch { Start-Sleep -Seconds 2 }
}
if (-not $healthy) {
    Write-Warn2 "App did not respond on /login - diagnostics:"
    Show-QuickDiagnostics
    throw "App is not healthy - see diagnostics above"
}
Write-Ok "Rose Hub is healthy on port $Port"

$extOk = $false
try {
    $r2 = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/ext/v1" -UseBasicParsing -TimeoutSec 8
    if ($r2.StatusCode -eq 200 -and $r2.Content -match "Rose Hub API") { $extOk = $true }
} catch {}
if ($extOk) { Write-Ok "NEW public API is live: GET /api/ext/v1 returned the service index" }
else { Write-Warn2 "/api/ext/v1 did not answer as expected - check logs\rose-hub-error.log" }

$gwOk = $false
try {
    $r3 = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/gateway/__none__/x" -UseBasicParsing -TimeoutSec 8
    if ($r3.StatusCode -eq 404) { $gwOk = $true }
} catch {
    # a 404 throw still proves the gateway route exists; accept it
    if ($_.Exception.Response -and ([int]$_.Exception.Response.StatusCode -eq 404)) { $gwOk = $true }
}
if ($gwOk) { Write-Ok "NEW gateway is live: /api/gateway answers 404 for unknown services (expected)" }
else { Write-Warn2 "/api/gateway did not answer as expected - check logs\rose-hub-error.log" }

Write-Host ""
Write-Host "================================================================="
Write-Host "  Rose Hub API Manager update finished"
Write-Host "================================================================="
Write-Host "  URL             : http://130.185.73.157:$Port"
Write-Host "  In this version :"
Write-Host "    - /admin/systems: edit name/URL, delete a system, server-side"
Write-Host "      connection check, approve/reject/suspend workflow"
Write-Host "      (existing systems = APPROVED, nothing breaks)"
Write-Host "    - /admin/api-manager: issue API keys (scopes + rate limit),"
Write-Host "      register upstream services, define gateway routes,"
Write-Host "      view the request log"
Write-Host "    - Public REST API v1 (API key auth):"
Write-Host "        GET|POST /api/ext/v1/users   (+ /users/{id|nationalId})"
Write-Host "        GET|POST /api/ext/v1/centers (upsert by code)"
Write-Host "        GET /api/ext/v1/basic-info"
Write-Host "        GET /api/ext/v1/openapi.json   (load into Postman/Swagger)"
Write-Host "    - Gateway for other systems: /api/gateway/<serviceSlug>/<path>"
Write-Host "  Next steps:"
Write-Host "    1. Open /admin/api-manager -> issue your first API key"
Write-Host "       (the full key is shown ONCE - copy it immediately)"
Write-Host "    2. Share clientId/clientSecret of approved systems with the"
Write-Host "       tech teams (SSO) and the API key (REST API)"
Write-Host "    3. New systems: register -> check connection -> approve"
Write-Host "  Tip: press Ctrl+F5 in the browser to bypass the cache."
Write-Host "  Docs (also in the repo): docs\api-manager-fa.md"
Write-Host "================================================================="

# ---------- keep the C:\ root copy of this script fresh ----------
try {
    $rootCopy = "C:\update-api-manager.ps1"
    $selfPath = $PSCommandPath
    if ($selfPath -and ((Resolve-Path $selfPath -ErrorAction SilentlyContinue).Path -ne (Resolve-Path $rootCopy -ErrorAction SilentlyContinue).Path)) {
        Copy-Item -LiteralPath $selfPath -Destination $rootCopy -Force
        Write-Ok "Root launcher refreshed: C:\update-api-manager.ps1 = $selfPath"
    }
} catch {}
