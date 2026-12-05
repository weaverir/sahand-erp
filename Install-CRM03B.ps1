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

# Baseline hashes are from sahand-source-final-20261203-074121.zip.
# If any target changed after that snapshot, the installer stops before writing anything.
$Files = @(
    [pscustomobject]@{ Path = 'modules/sales/customer-directory-policy.ts'; Base = 'c27149e9d51a3659f7720366479fb394f9baa902845f9e380c802c0c5aca4f84'; New = '65e1a0940962dcf3c1818b7e82513a557d460915b684c272b122691b75018bdc' },
    [pscustomobject]@{ Path = 'modules/sales/customer-directory-service.ts'; Base = '2a8218641a5e28eaaca14e435a0508b44c3002cd203622c20915baea8f25c181'; New = '581c5aa160cf42c7adb7b83a5e4b21919af2b904df37ed5fb3678108c7537014' },
    [pscustomobject]@{ Path = 'modules/sales/customer-profile-service.ts'; Base = '459afcf19c3bb1e39953718c07aab809c172b8a23127ac0e24adda8ca7158684'; New = '5b4b9687b09947a8405b14f906117f8b72b65d0fe95fd5f9576f5806d190f928' },
    [pscustomobject]@{ Path = 'app/(erp)/sales/customers/page.tsx'; Base = 'd208eede968a56ab717cfeaeddc838e295c804e4ab2c3fec4e702ad408b4755b'; New = '446cc6a21dcb9ac1a2b69827cba5e0811771653f9a20cab890a7b83bb9bb4d5b' },
    [pscustomobject]@{ Path = 'app/(erp)/sales/customers/[id]/assignment/page.tsx'; Base = '6592a81b5fb6247ed0bc6b62e0977bd8e14d1b6aedaad318245bf555b74ff365'; New = '87ee1a3d4238e546e61c0ad90cbff13bf634044d6b3af415b4df2e3a5e89bcbf' },
    [pscustomobject]@{ Path = 'components/layout/erp-shell.tsx'; Base = '27d25311313c47f681cdd5dbca5e9b9c5641741b26c9e61cac11b3295aedee1b'; New = '5e52a5623ebd54bb239c4d1a9f348c2c1d9bfb66653fa429f746915fa47bf22a' },
    [pscustomobject]@{ Path = 'tests/customer-directory.test.cjs'; Base = '090596316def86c61ec2cb0eb5f3c8856cd68aa786f9d20c96b0f78ad258eb1c'; New = 'bbde25a20d030952fb290f3545e5c21aab25de1022e3730ef93b9a961441f1e2' },
    [pscustomobject]@{ Path = 'tests/customer-profile.test.cjs'; Base = '1e9dc540001308898b74836f88726be886ffad6c2214a96d8816357ca56bc9f0'; New = '094905a246c6e66924023b91bfc6e2c11288fda67418c8d474ba7de8c2754bea' }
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
    if (-not (Test-Path -LiteralPath $Target -PathType Leaf)) {
        $Conflicts.Add("Project file missing: $($File.Path)")
        continue
    }

    $CurrentHash = (Get-FileHash -LiteralPath $Target -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($CurrentHash -ne $File.Base) {
        $Conflicts.Add("Project file changed since source snapshot: $($File.Path)")
    }

    $PackageHash = (Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($PackageHash -ne $File.New) {
        $Conflicts.Add("Package integrity check failed: $($File.Path)")
    }
}

if ($Conflicts.Count -gt 0) {
    Write-Host 'CRM-03B installation stopped. No project files were changed.' -ForegroundColor Red
    foreach ($Conflict in $Conflicts) { Write-Host " - $Conflict" -ForegroundColor Yellow }
    throw 'Preflight conflict detected. Send the latest versions of the conflicting files before installing.'
}

$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$BackupRoot = Join-Path ([IO.Path]::GetTempPath()) "Sahand-CRM03B-Backup-$Stamp"
New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null

# Back up every target before the first replacement.
foreach ($File in $Files) {
    $Relative = $File.Path.Replace('/', [IO.Path]::DirectorySeparatorChar)
    $Target = Join-Path $ProjectRoot $Relative
    $Backup = Join-Path $BackupRoot $Relative
    $BackupDirectory = Split-Path -Parent $Backup
    New-Item -ItemType Directory -Path $BackupDirectory -Force | Out-Null
    Copy-Item -LiteralPath $Target -Destination $Backup -Force
}

try {
    foreach ($File in $Files) {
        $Relative = $File.Path.Replace('/', [IO.Path]::DirectorySeparatorChar)
        $Source = Join-Path $PackageRoot $Relative
        $Target = Join-Path $ProjectRoot $Relative
        Copy-Item -LiteralPath $Source -Destination $Target -Force

        $InstalledHash = (Get-FileHash -LiteralPath $Target -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($InstalledHash -ne $File.New) {
            throw "Post-copy integrity check failed: $($File.Path)"
        }
    }
}
catch {
    Write-Host 'Installation failed. Restoring all original files...' -ForegroundColor Red
    foreach ($File in $Files) {
        $Relative = $File.Path.Replace('/', [IO.Path]::DirectorySeparatorChar)
        $Target = Join-Path $ProjectRoot $Relative
        $Backup = Join-Path $BackupRoot $Relative
        if (Test-Path -LiteralPath $Backup -PathType Leaf) {
            Copy-Item -LiteralPath $Backup -Destination $Target -Force
        }
    }
    throw
}

Write-Host ''
Write-Host 'Sahand CRM-03B installed successfully.' -ForegroundColor Green
Write-Host "Files replaced: $($Files.Count)"
Write-Host "Backup location: $BackupRoot"
Write-Host 'No Prisma schema or migration files were changed.' -ForegroundColor Cyan
Write-Host 'No database command was executed.' -ForegroundColor Cyan
