# =============================================================================
#  fix-rose-doctor.ps1 - Fix the "Rose Doctor" registration in Rose Hub SSO
#
#  Problem reported:
#    - Two duplicate "Rose Doctor" entries exist in Rose Hub, both showing
#      the yellow "under review" badge (approvalStatus = PENDING), so the
#      "SSO login" button on rosedoctor.ir does not work.
#    - One entry has a broken URL (130.185.73.157 without scheme/port),
#      the other has "rosedoctor.ir" without the scheme.
#
#  What this script does (no build, no app restart needed):
#    Step 1  Check install folder (C:\RoseHub)
#    Step 2  Backup the SQLite database
#    Step 3  Sync code from GitHub (fetch + reset to origin/main)
#    Step 4  Run scripts\fix-rose-doctor.cjs which:
#              - keeps ONE canonical "Rose Doctor" entry
#              - sets url = http://rosedoctor.ir
#              - sets clientId = rose-c9c785f7-178749 (matches the
#                special-spoon backend default)
#              - sets approvalStatus = APPROVED (SSO enabled)
#              - deletes the duplicate "Rose Doctor" entries
#              - prints the final clientId/clientSecret so you can compare
#                them with the backend .env of special-spoon
#            (ROSE_HUB_CLIENT_ID / ROSE_HUB_CLIENT_SECRET)
#
#  Usage:
#     powershell -ExecutionPolicy Bypass -File C:\fix-rose-doctor.ps1
#  Optional parameter:
#     -InstallDir "C:\RoseHub"
#
#  NOTE 1: ASCII-only on purpose - PowerShell 5.1 mis-decodes UTF-8 scripts
#          without BOM on some system locales.
#  NOTE 2: The database is backed up before the git reset and restored right
#          after it, so server data always survives.
# =============================================================================

#requires -Version 5.1

param(
    [string]$InstallDir = "C:\RoseHub"
)

$ErrorActionPreference = "Continue"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

function Write-Step($msg)  { Write-Host ""; Write-Host "==> $msg" -ForegroundColor Cyan }
function Write-Ok($msg)    { Write-Host "  [OK] $msg" -ForegroundColor Green }
function Write-Warn2($msg) { Write-Host "  [!] $msg" -ForegroundColor Yellow }

function Refresh-Path {
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
                [System.Environment]::GetEnvironmentVariable("Path", "User")
}
Refresh-Path

# ---------- Step 1: check install folder ----------
Write-Step "Step 1/4 - Check install folder"
if (-not (Test-Path (Join-Path $InstallDir "package.json"))) {
    throw "Rose Hub not found in $InstallDir - check -InstallDir"
}
Set-Location $InstallDir
Write-Ok "Install folder: $InstallDir"

# ---------- Step 2: backup database ----------
Write-Step "Step 2/4 - Backup database"
$dbFile   = "db\custom.db"
$stamp    = Get-Date -Format "yyyyMMdd-HHmmss"
$dbBackup = Join-Path $env:TEMP "rosehub-db-$stamp.db"
$dbHad    = (Test-Path $dbFile)
if ($dbHad) {
    Copy-Item $dbFile $dbBackup -Force
    Write-Ok "Database backed up to $dbBackup"
} else {
    Write-Warn2 "db\custom.db not found - continuing (fix script creates the entry if missing)"
}

# ---------- Step 3: sync code from GitHub ----------
Write-Step "Step 3/4 - Sync code from GitHub"
git fetch origin main
if ($LASTEXITCODE -ne 0) { throw "Cannot reach GitHub (check internet)" }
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
if ($dbHad) {
    Copy-Item $dbBackup $dbFile -Force
    Write-Ok "Database restored from backup (server data kept)"
}
if (-not (Test-Path "scripts\fix-rose-doctor.cjs")) {
    throw "scripts\fix-rose-doctor.cjs not found - git sync did not bring it (check internet / repo)"
}

# ---------- Step 4: run the DB fix ----------
Write-Step "Step 4/4 - Fix the Rose Doctor registration in the database"
node scripts\fix-rose-doctor.cjs
if ($LASTEXITCODE -ne 0) {
    Write-Warn2 "The fix script reported an error - restore the backup if needed:"
    Write-Warn2 "  Copy-Item $dbBackup $dbFile -Force"
    throw "fix-rose-doctor.cjs failed - see the output above"
}

Write-Host ""
Write-Host "================================================================="
Write-Host "  Rose Doctor SSO fix finished"
Write-Host "================================================================="
Write-Host "  What was done:"
Write-Host "    - one canonical 'Rose Doctor' entry, url = http://rosedoctor.ir"
Write-Host "    - approvalStatus = APPROVED (SSO + gateway enabled)"
Write-Host "    - clientId/clientSecret aligned with the special-spoon backend"
Write-Host "    - duplicate 'Rose Doctor' entries deleted"
Write-Host "  Check on the server side of Rose Doctor (special-spoon):"
Write-Host "    - backend env ROSE_HUB_CLIENT_ID / ROSE_HUB_CLIENT_SECRET must"
Write-Host "      match the values printed above"
Write-Host "    - the deployed frontend must be rebuilt (dist still had the old"
Write-Host "      gateway URL rosedoctor.ir:8082 baked in). After updating the"
Write-Host "      special-spoon repo, run its standard upgrade:"
Write-Host "        powershell -ExecutionPolicy Bypass -File deploy\rosepsy-server-native.ps1 -Mode upgrade"
Write-Host "  Verify in the browser (Ctrl+F5):"
Write-Host "    - http://130.185.73.157:8082/systems  -> Rose Doctor card shows"
Write-Host "      'connected', no yellow 'under review' badge"
Write-Host "    - rosedoctor.ir login page shows gateway = 130.185.73.157:8082"
Write-Host "      and the SSO button opens the Rose Hub login page"
Write-Host "================================================================="
