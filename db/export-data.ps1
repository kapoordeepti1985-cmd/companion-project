# Saves a full copy of the data (structure + all data) to the db folder:
#   db\backup.sql             the main database "platform": the main website AND every business from
#                             Admin → Websites (each in its own schema, site_<name>)
#   db\backup-site_<name>.sql only for a business that has its own database
# Run from the project folder while Docker is running:
#     powershell -ExecutionPolicy Bypass -File db\export-data.ps1
# To load the copies back (each into its database; a missing brand database is created first):
#     powershell -ExecutionPolicy Bypass -File db\export-data.ps1 -Restore
#
# WARNING: the backups hold users' emails, names, chats, bookings and payments.
# Don't put them on GitHub once real people use the site: git keeps them forever, even after you delete the file.
param([switch]$Restore)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
$compose = @("compose", "-f", "deploy/docker-compose.yml")

function FileFor($db) { if ($db -eq "platform") { "db/backup.sql" } else { "db/backup-$db.sql" } }

if ($Restore) {
    $files = @(Get-ChildItem "db" -Filter "backup*.sql" | Sort-Object Name)
    if (-not $files) { throw "No db\backup*.sql files found" }
    foreach ($f in $files) {
        $db = if ($f.Name -eq "backup.sql") { "platform" } else { $f.BaseName.Substring(7) }
        if ($db -notmatch '^(platform|site_[a-z0-9_]+)$') { Write-Host "Skipping $($f.Name)"; continue }
        if ($db -ne "platform") {
            $exists = docker @compose exec -T postgres psql -U app -d platform -tAc "SELECT 1 FROM pg_database WHERE datname = '$db'"
            if (-not $exists) { docker @compose exec -T postgres psql -U app -d platform -c "CREATE DATABASE $db" | Out-Null }
        }
        docker @compose cp $f.FullName "postgres:/tmp/backup.sql"
        docker @compose exec -T postgres psql -U app -d $db -v ON_ERROR_STOP=1 -q -f /tmp/backup.sql
        docker @compose exec -T postgres rm -f /tmp/backup.sql
        Write-Host "Restored $($f.Name) into $db."
    }
    exit 0
}

# the main database and every brand website's database
$dbs = @("platform") + @(docker @compose exec -T postgres psql -U app -d platform -tAc "SELECT datname FROM pg_database WHERE datname LIKE 'site\_%' ORDER BY datname" |
    ForEach-Object { $_.Trim() } | Where-Object { $_ -match '^site_[a-z0-9_]+$' })
foreach ($db in $dbs) {
    $out = FileFor $db
    # pg_dump writes the file inside the container (plain UTF-8), then we copy it out.
    # (Using > in PowerShell would save it as UTF-16, which psql can't read back.)
    docker @compose exec -T postgres pg_dump -U app -d $db --clean --if-exists --no-owner -f /tmp/backup.sql
    docker @compose cp "postgres:/tmp/backup.sql" $out
    docker @compose exec -T postgres rm -f /tmp/backup.sql
    $size = [math]::Round((Get-Item $out).Length / 1MB, 2)
    Write-Host "Saved $out ($size MB)."
}
