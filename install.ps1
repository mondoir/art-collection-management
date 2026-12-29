# Install or start Mondoir Collection Manager from this folder. Needs Docker
# Desktop and nothing else: no Node.js, no Bash, no administrator rights, and no
# download by this script. Safe to repeat. An existing .env and existing data are
# never replaced. Computer size and limits: SYSTEM-REQUIREMENTS.md. Optional for a new installation: $env:MONDOIR_CM_PORT = 9000
$ErrorActionPreference = 'Continue'
Set-StrictMode -Version 2
Set-Location -LiteralPath $PSScriptRoot

function Stop-Install([string]$Reason) {
  [Console]::Error.WriteLine("`nInstallation stopped: $Reason")
  exit 1
}
function Test-Docker { & docker @args *> $null; $LASTEXITCODE -eq 0 }
function Get-Setting([string]$Key) {
  $line = @(Get-Content -LiteralPath .env) -match "^$Key=" | Select-Object -Last 1
  if ($line) { $line.Substring($Key.Length + 1).Trim() } else { '' }
}
function Test-PortInUse([int]$Port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try { $client.Connect('127.0.0.1', $Port); $true } catch { $false } finally { $client.Close() }
}
function New-Secret([int]$Bytes) {
  $buffer = New-Object byte[] $Bytes
  $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $random.GetBytes($buffer) } finally { $random.Dispose() }
  -join ($buffer | ForEach-Object { $_.ToString('x2') })
}
# Use the container's own client, so that no proxy setting of this computer interferes.
function Get-Local([string]$Path) {
  (& docker compose exec -T collection-manager wget -qO- "http://127.0.0.1:8080$Path" 2> $null) -join ''
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Stop-Install 'Docker is not installed. See https://docs.docker.com/get-started/get-docker/' }
if (-not (Test-Docker compose version)) { Stop-Install 'Docker Compose v2 is missing. Update Docker Desktop.' }
if (-not (Test-Docker info)) { Stop-Install 'Docker does not answer. Open Docker Desktop, wait until it is running, and try again.' }

if (-not (Test-Path -LiteralPath .env)) {
  $name = if ($env:COMPOSE_PROJECT_NAME) { $env:COMPOSE_PROJECT_NAME } else { Split-Path -Leaf $PSScriptRoot }
  $volume = ($name.ToLowerInvariant() -replace '[^a-z0-9_-]', '' -replace '^[_-]+', '') + '_pgdata'
  if (Test-Docker volume inspect $volume) {
    Stop-Install "a database of an earlier installation exists (Docker volume $volume), but its .env file is missing. Put the original .env back. New secrets would lock you out of that collection."
  }
  $port = 8080
  if ($env:MONDOIR_CM_PORT) { $port = [int]$env:MONDOIR_CM_PORT }
  else { while ((Test-PortInUse $port) -and $port -lt 8099) { $port++ } }
  if (Test-PortInUse $port) { Stop-Install "port $port is already used by another program. Set `$env:MONDOIR_CM_PORT to another port and run this again." }
  # Create the file empty and private first. The secrets follow.
  $file = Join-Path $PSScriptRoot '.env'
  [System.IO.File]::WriteAllText($file, '')
  if ($env:OS -eq 'Windows_NT') {
    $me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    # Removing inheritance keeps entries set on the file itself. Reset clears those.
    & icacls $file /reset *> $null
    if ($LASTEXITCODE -eq 0) { & icacls $file /inheritance:r /grant:r "${me}:F" *> $null }
  } else { & chmod 600 $file }
  if ($LASTEXITCODE -ne 0) { Remove-Item -LiteralPath $file; Stop-Install 'the permissions of .env could not be restricted to your account.' }
  # The recovery key is normally created in the application. MONDOIR_CM_SERVER_RECOVERY_KEY=1
  # keeps it in this file instead, managed by the server.
  $serverKey = $env:MONDOIR_CM_SERVER_RECOVERY_KEY -eq '1'
  $lines = @("POSTGRES_PASSWORD=$(New-Secret 16)", "SESSION_SECRET=$(New-Secret 32)")
  if ($serverKey) { $lines += "MONDOIR_CM_BACKUP_PASSPHRASE=$(New-Secret 32)" }
  $lines += "MONDOIR_CM_PORT=$port", ''
  [System.IO.File]::WriteAllText($file, ($lines -join "`n"))
  Write-Host 'Created .env with new random secrets, readable by your account only.'
  if ($serverKey) { Write-Host 'IMPORTANT: encrypted backups can only be opened with MONDOIR_CM_BACKUP_PASSPHRASE from that file. Save a copy away from this computer.' }
  else { Write-Host 'After signing in, create the backup recovery key and keep your own copy. Backups are blocked until then.' }
} else {
  foreach ($rule in @(@('POSTGRES_PASSWORD', 1), @('SESSION_SECRET', 24))) {
    $value = Get-Setting $rule[0]
    if ($value -match 'CHANGE_ME' -or $value.Length -lt $rule[1]) {
      Stop-Install "$($rule[0]) in .env is missing, too short or still a placeholder. Restore the .env of this installation."
    }
  }
  if ((Get-Setting MONDOIR_CM_BACKUP_PASSPHRASE).Length -lt 8 -and (Get-Setting ATHAR_BACKUP_PASSPHRASE).Length -lt 8) {
    Write-Host "No recovery key is set in .env. Unless one is saved under Backups in the application, backups are blocked. See 'Backup recovery key' in USER-GUIDE.md."
    if (Get-Setting BACKUP_ENCRYPTION_KEY) { Write-Warning 'BACKUP_ENCRYPTION_KEY in this file was written by an older wizard. The application has never used it.' }
  }
}
# From here on .env decides. A variable of this shell would silently override it.
foreach ($key in 'MONDOIR_CM_PORT', 'POSTGRES_PASSWORD', 'SESSION_SECRET') { [Environment]::SetEnvironmentVariable($key, $null) }
$port = Get-Setting MONDOIR_CM_PORT
if (-not $port) { $port = '8080' }
if (-not (& docker compose ps --status running -q) -and (Test-PortInUse $port)) {
  Stop-Install "port $port is already used by another program. Change MONDOIR_CM_PORT in .env and run this again."
}

Write-Host 'Building and starting the containers. The first run takes minutes.'
& docker compose up -d --build
if ($LASTEXITCODE -ne 0) { Stop-Install 'Docker Compose reported the error above. Nothing was removed; correct it and run this again.' }

$tries = 90
while ((Get-Local '/api/healthz') -notmatch '"status":"ok"') {
  $tries--
  if ($tries -le 0) { Stop-Install "the application did not become healthy within 3 minutes. Run 'docker compose logs collection-manager' to see why." }
  Start-Sleep -Seconds 2
}

Write-Host "`nMondoir Collection Manager $((Get-Content -LiteralPath VERSION -Raw).Trim()) is running: http://127.0.0.1:$port"
if ((Get-Local '/api/auth/setup-status') -match '"needsBootstrap":true') {
  $found = [regex]::Matches((& docker compose logs --no-log-prefix --tail 200 collection-manager) -join "`n", '"setupToken":"([A-Za-z0-9_-]+)"')
  if ($found.Count -eq 0) { Stop-Install "the setup token is not in the recent log. Run 'docker compose restart collection-manager', then run this again." }
  Write-Host "One-time setup token for the first administrator:`n`n  $($found[$found.Count - 1].Groups[1].Value)`n"
} else {
  Write-Host 'This collection already has an administrator. Sign in as usual.'
}
