#requires -Version 5.1
<#
Sahand ERP HR final source collector - PowerShell only.
Run from project root: powershell -ExecutionPolicy Bypass -File .\collect-sahand-hr-final-powershell.ps1
Reads source files only; does not modify project or database.
#>
[CmdletBinding()]
param([string]$ProjectRoot = (Get-Location).Path)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $ProjectRoot).Path.TrimEnd('\','/')
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json'))) {
    throw 'package.json not found. Run from the Sahand ERP project root or pass -ProjectRoot.'
}
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$zip = Join-Path $root ("sahand-hr-final-source-$stamp.zip")
$stage = Join-Path ([System.IO.Path]::GetTempPath()) ("sahand-hr-collect-$([guid]::NewGuid().ToString('N'))")
$includePaths = @(
 'app','modules','libs','lib','prisma','tests','test','scripts','components','hooks','stores','types','middleware.ts',
 'package.json','package-lock.json','pnpm-lock.yaml','yarn.lock','tsconfig.json','next.config.js','next.config.mjs',
 'next.config.ts','prisma.config.ts','vitest.config.ts','jest.config.js','jest.config.ts'
)
$excludedDirs = @('node_modules','.git','.next','dist','build','coverage','.turbo','.vercel','generated','uploads','storage','public','tmp','temp','logs')
$excludedFiles = @('.env','.env.local','.env.production','.env.development','.env.test','.npmrc','.pypirc','id_rsa','id_ed25519')
$allowedExtensions = @('.ts','.tsx','.js','.jsx','.mjs','.cjs','.json','.sql','.prisma','.md','.yaml','.yml','.toml','.graphql','.gql')
$maxBytes = 2MB
$files = New-Object 'System.Collections.Generic.List[System.IO.FileInfo]'
foreach ($relative in $includePaths) {
    $path = Join-Path $root $relative
    if (-not (Test-Path -LiteralPath $path)) { continue }
    $item = Get-Item -LiteralPath $path -Force
    if ($item.PSIsContainer) {
        Get-ChildItem -LiteralPath $path -Recurse -File -Force -ErrorAction SilentlyContinue | ForEach-Object { $files.Add($_) }
    } else { $files.Add($item) }
}
$kept = 0
$skipped = 0
New-Item -ItemType Directory -Path $stage -Force | Out-Null
try {
    foreach ($file in ($files | Sort-Object FullName -Unique)) {
        $relative = $file.FullName.Substring($root.Length).TrimStart('\','/')
        $parts = $relative -split '[\\/]'
        $base = $file.Name.ToLowerInvariant()
        if (($parts | Where-Object { $excludedDirs -contains $_.ToLowerInvariant() }).Count -gt 0) { $skipped++; continue }
        if ($excludedFiles -contains $base -or $base -like '.env.*' -or $base -match '\.(pem|key|p12|pfx|crt|cer|sqlite|db|log|zip|7z|rar)$') { $skipped++; continue }
        if ($file.Length -gt $maxBytes -or $allowedExtensions -notcontains $file.Extension.ToLowerInvariant()) { $skipped++; continue }
        $dest = Join-Path $stage $relative
        $parent = Split-Path -Parent $dest
        if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
        Copy-Item -LiteralPath $file.FullName -Destination $dest -Force
        $kept++
    }
    @(
      'Sahand ERP HR final source collection',
      "Collected: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')",
      "Included files: $kept",
      "Skipped files: $skipped",
      'Includes relevant project source, routes, UI, schema, migrations, tests and configuration.',
      'Excludes .env files, known secrets, binaries, generated folders and node_modules.',
      'IMPORTANT: Review the archive for any credentials hardcoded in source before sharing.'
    ) | Set-Content -LiteralPath (Join-Path $stage 'COLLECTION-INFO.txt') -Encoding UTF8
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip, [System.IO.Compression.CompressionLevel]::Optimal, $false)
    Write-Host "ZIP created: $zip" -ForegroundColor Green
    Write-Host "Files included: $kept; skipped: $skipped"
    Write-Host 'Review ZIP for secrets before sending.' -ForegroundColor Yellow
} finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
}
