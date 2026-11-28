param(
    [Parameter(Mandatory=$true)][string]$ProjectRoot,
    [switch]$Apply
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $ProjectRoot).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'prisma\schema.prisma') -PathType Leaf) -or -not (Test-Path -LiteralPath (Join-Path $root 'package.json') -PathType Leaf)) { throw 'Invalid Sahand ERP project root.' }
$manifestName = 'phase34br-manifest.json'
$dashboardPage = Join-Path $root 'app\(erp)\dashboard\page.tsx'
if ((Test-Path -LiteralPath $dashboardPage -PathType Leaf) -and ((Get-FileHash -Algorithm SHA256 -LiteralPath $dashboardPage).Hash -eq 'D1309E4C880BF9539E15C4F47E1865077A0858195871FFA87D40C537D99FD648')) {
    $manifestName = 'phase34br-manifest-34a.json'
}
$manifestPath = Join-Path $PSScriptRoot $manifestName
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
Write-Host ('Selected baseline manifest: ' + $manifestName)
$errors = @()
foreach ($dependency in $manifest.requires) {
    $relative = $dependency.path.Replace('/', '\')
    $dest = Join-Path $root $relative
    if (-not (Test-Path -LiteralPath $dest -PathType Leaf)) { $errors += "Missing prerequisite: $relative"; continue }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $dest).Hash -ne $dependency.hash) { $errors += "Prerequisite hash mismatch: $relative" }
}
foreach ($entry in $manifest.files) {
    $relative = $entry.path.Replace('/', '\')
    $source = Join-Path $PSScriptRoot $relative
    $dest = Join-Path $root $relative
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { $errors += "Missing package file: $relative"; continue }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $source).Hash -ne $entry.after) { $errors += "Package hash mismatch: $relative"; continue }
    if ($null -eq $entry.before) {
        if (Test-Path -LiteralPath $dest) { $errors += "New file already exists: $relative" }
    } else {
        if (-not (Test-Path -LiteralPath $dest -PathType Leaf)) { $errors += "Missing original: $relative"; continue }
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath $dest).Hash -ne $entry.before) { $errors += "Original hash mismatch: $relative" }
    }
}
if ($errors.Count -gt 0) {
    $errors | ForEach-Object { Write-Host $_ -ForegroundColor Red }
    throw 'Preflight failed. No project files were changed.'
}
Write-Host ('Verified all ' + $manifest.files.Count + ' package and source file hashes.') -ForegroundColor Green
if (-not $Apply) { Write-Host 'Verification only. Run again with -Apply to copy files. No database changes.'; return }
$backup = Join-Path (Split-Path -Parent $root) ('sahand-phase34br-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $backup | Out-Null
# Finish backing up every existing file before writing any project file.
foreach ($entry in $manifest.files) {
    if ($null -ne $entry.before) {
        $relative = $entry.path.Replace('/', '\')
        $saved = Join-Path $backup $relative
        New-Item -ItemType Directory -Path (Split-Path -Parent $saved) -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $root $relative) -Destination $saved -Force
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath $saved).Hash -ne $entry.before) { throw "Backup verification failed: $relative" }
    }
}
Copy-Item -LiteralPath $manifestPath -Destination $backup
$attempted = @()
try {
    foreach ($entry in $manifest.files) {
        $relative = $entry.path.Replace('/', '\')
        $dest = Join-Path $root $relative
        $attempted += $entry
        New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $relative) -Destination $dest -Force
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath $dest).Hash -ne $entry.after) { throw "Copy verification failed: $relative" }
    }
} catch {
    Write-Warning ('Copy failed. Restoring attempted files from ' + $backup)
    foreach ($entry in $attempted) {
        $relative = $entry.path.Replace('/', '\')
        $dest = Join-Path $root $relative
        if ($null -ne $entry.before) { Copy-Item -LiteralPath (Join-Path $backup $relative) -Destination $dest -Force }
        elseif (Test-Path -LiteralPath $dest -PathType Leaf) { Remove-Item -LiteralPath $dest -Force }
    }
    throw
}
Write-Host ('Installed source files. Backup: ' + $backup) -ForegroundColor Green
Write-Host 'Database was not changed by this installer. No database migration is included. See README-fa.md.'
