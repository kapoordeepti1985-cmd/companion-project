# Saves a full copy of the database (structure + all data) to db\backup.sql.
# Run from the project folder while Docker is running:
#     powershell -ExecutionPolicy Bypass -File db\export-data.ps1
# To load it back into an empty database later:
#     powershell -ExecutionPolicy Bypass -File db\export-data.ps1 -Restore
#
# WARNING: the backup holds users' emails, names, chats, bookings and payments.
# Don't put it on GitHub once real people use the site: git keeps it forever, even after you delete the file.
param([switch]$Restore)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
$compose = @("compose", "-f", "deploy/docker-compose.yml")

if ($Restore) {
    if (-not (Test-Path "db/backup.sql")) { throw "db\backup.sql not found" }
    docker @compose cp "db/backup.sql" "postgres:/tmp/backup.sql"
    docker @compose exec -T postgres psql -U app -d platform -v ON_ERROR_STOP=1 -q -f /tmp/backup.sql
    docker @compose exec -T postgres rm -f /tmp/backup.sql
    Write-Host "Restored db\backup.sql into the database."
    exit 0
}

# pg_dump writes the file inside the container (plain UTF-8), then we copy it out.
# (Using > in PowerShell would save it as UTF-16, which psql can't read back.)
docker @compose exec -T postgres pg_dump -U app -d platform --clean --if-exists --no-owner -f /tmp/backup.sql
docker @compose cp "postgres:/tmp/backup.sql" "db/backup.sql"
docker @compose exec -T postgres rm -f /tmp/backup.sql
$size = [math]::Round((Get-Item "db/backup.sql").Length / 1MB, 2)
Write-Host "Saved db\backup.sql ($size MB)."
