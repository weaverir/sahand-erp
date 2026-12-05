param(
    [string]$ProjectRoot = (Get-Location).Path
)

$ErrorActionPreference = 'Stop'
$PackageRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Test-Path -LiteralPath $ProjectRoot -PathType Container)) {
    throw "ProjectRoot does not exist: $ProjectRoot"
}
$ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot 'package.json')) -or
    -not (Test-Path -LiteralPath (Join-Path $ProjectRoot 'prisma/schema.prisma'))) {
    throw 'The selected folder is not a Sahand ERP project root.'
}

# Baseline hashes are the exact CRM-03B files installed from Sahand-CRM-03B.zip.
# New files must not already exist. Any mismatch stops before the first write.
$Files = @(
    [pscustomobject]@{ Path = 'modules/sales/customer-directory-service.ts'; Base = '581c5aa160cf42c7adb7b83a5e4b21919af2b904df37ed5fb3678108c7537014'; New = '7b3213dc2ff15b804ff1d7289970432240114497f4db33dc8882cfe16add5731' },
    [pscustomobject]@{ Path = 'app/(erp)/sales/customers/page.tsx'; Base = '446cc6a21dcb9ac1a2b69827cba5e0811771653f9a20cab890a7b83bb9bb4d5b'; New = '6b48e1feac00f1fc6b22106c2aab8a8c819a7350c74cae976cf2bd1393cfd1ff' },
    [pscustomobject]@{ Path = 'modules/sales/customer-bulk-assignment-policy.ts'; Base = 'MISSING'; New = '080acde6e115dc02b47bd1a83c5fac9ddcb6e518980e84577f5b13514b868b19' },
    [pscustomobject]@{ Path = 'modules/sales/customer-bulk-assignment-service.ts'; Base = 'MISSING'; New = '1121a4202e2ad9a5dc3d4eb02742b1c81d8f45e66871334804f41d4c669ef8ca' },
    [pscustomobject]@{ Path = 'app/(erp)/sales/customers/assignments/bulk/page.tsx'; Base = 'MISSING'; New = '9eb10202b008a3c71d1e3ed156e6660014c4c72d1291d647cee181839cccc938' },
    [pscustomobject]@{ Path = 'app/(erp)/sales/customers/assignments/bulk/actions.ts'; Base = 'MISSING'; New = 'c2e359f270567b060bc15c9ed32978302e0da800a35e4e4c4335f3359b8f132e' },
    [pscustomobject]@{ Path = 'app/(erp)/sales/customers/assignments/bulk/bulk-assignment-form.tsx'; Base = 'MISSING'; New = 'febda31835f7ead1eabc319b3bef1ee5632617afb789dcffed1d0c6c8c9b7fa6' },
    [pscustomobject]@{ Path = 'tests/customer-bulk-assignment.test.cjs'; Base = 'MISSING'; New = 'b321193d02eaedf6c2f388475da471c49ad99426ed75ed03dc9c3ba41690446c' }
)

$Conflicts = New-Object System.Collections.Generic.List[string]
foreach ($File in $Files) {
    $Relative = $File.Path.Replace('/', [IO.Path]::DirectorySeparatorChar)
    $Source = Join-Path $PackageRoot $Relative
    $Target = Join-Path $ProjectRoot $Relative

    if (-not (Test-Path -LiteralPath $Source -PathType Leaf)) {
        $Conflicts.Add("Package file missing: $($File.Path)")
        continue
    }

    $PackageHash = (Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($PackageHash -ne $File.New) {
        $Conflicts.Add("Package integrity check failed: $($File.Path)")
        continue
    }

    if ($File.Base -eq 'MISSING') {
        if (Test-Path -LiteralPath $Target) {
            $Conflicts.Add("New target already exists: $($File.Path)")
        }
        continue
    }

    if (-not (Test-Path -LiteralPath $Target -PathType Leaf)) {
        $Conflicts.Add("Project file missing: $($File.Path)")
        continue
    }
    $CurrentHash = (Get-FileHash -LiteralPath $Target -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($CurrentHash -ne $File.Base) {
        $Conflicts.Add("Project file changed since CRM-03B baseline: $($File.Path)")
    }
}

if ($Conflicts.Count -gt 0) {
    Write-Host 'CRM-03C installation stopped. No project files were changed.' -ForegroundColor Red
    foreach ($Conflict in $Conflicts) { Write-Host " - $Conflict" -ForegroundColor Yellow }
    throw 'Preflight conflict detected. Send the latest versions of the conflicting files before installing.'
}

$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$BackupRoot = Join-Path ([IO.Path]::GetTempPath()) "Sahand-CRM03C-Backup-$Stamp"
New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null

# Back up every existing target before the first replacement.
foreach ($File in $Files) {
    if ($File.Base -eq 'MISSING') { continue }
    $Relative = $File.Path.Replace('/', [IO.Path]::DirectorySeparatorChar)
    $Target = Join-Path $ProjectRoot $Relative
    $Backup = Join-Path $BackupRoot $Relative
    New-Item -ItemType Directory -Path (Split-Path -Parent $Backup) -Force | Out-Null
    Copy-Item -LiteralPath $Target -Destination $Backup -Force
}

$Created = New-Object System.Collections.Generic.List[string]
try {
    foreach ($File in $Files) {
        $Relative = $File.Path.Replace('/', [IO.Path]::DirectorySeparatorChar)
        $Source = Join-Path $PackageRoot $Relative
        $Target = Join-Path $ProjectRoot $Relative
        New-Item -ItemType Directory -Path (Split-Path -Parent $Target) -Force | Out-Null
        if ($File.Base -eq 'MISSING') { $Created.Add($Target) }
        Copy-Item -LiteralPath $Source -Destination $Target -Force
        $InstalledHash = (Get-FileHash -LiteralPath $Target -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($InstalledHash -ne $File.New) { throw "Post-copy integrity check failed: $($File.Path)" }
    }
}
catch {
    Write-Host 'Installation failed. Restoring original files...' -ForegroundColor Red
    foreach ($File in $Files) {
        $Relative = $File.Path.Replace('/', [IO.Path]::DirectorySeparatorChar)
        $Target = Join-Path $ProjectRoot $Relative
        if ($File.Base -eq 'MISSING') {
            if (Test-Path -LiteralPath $Target) { Remove-Item -LiteralPath $Target -Force }
        } else {
            $Backup = Join-Path $BackupRoot $Relative
            if (Test-Path -LiteralPath $Backup -PathType Leaf) { Copy-Item -LiteralPath $Backup -Destination $Target -Force }
        }
    }
    throw
}

Write-Host ''
Write-Host 'Sahand CRM-03C installed successfully.' -ForegroundColor Green
Write-Host "Files installed: $($Files.Count)"
Write-Host "Backup location: $BackupRoot"
Write-Host 'No Prisma schema or migration files were changed.' -ForegroundColor Cyan
Write-Host 'No database command was executed.' -ForegroundColor Cyan
