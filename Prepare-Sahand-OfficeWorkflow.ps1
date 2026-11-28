param([string]$Root = (Get-Location).Path, [switch]$ApplyLogo)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).Path
if (-not (Test-Path -LiteralPath (Join-Path $Root 'prisma\schema.prisma'))) { throw 'Run from the Sahand ERP project root.' }
$utf8 = New-Object System.Text.UTF8Encoding($false)
$old = '.brand img { width: 90px; height: 70px; object-fit: contain; }'
$new = '.brand img { width: 120px; height: 90px; object-fit: contain; flex-shrink: 0; }'
$folders = @('app','components','modules','libs','permissions','stores','tests','prisma')
$sourceFiles = @(foreach ($folder in $folders) {
  $dir = Join-Path $Root $folder
  if (Test-Path -LiteralPath $dir) {
    Get-ChildItem -LiteralPath $dir -File -Recurse | Where-Object {
      $_.Extension -in @('.ts','.tsx','.js','.jsx','.mjs','.cjs','.css','.prisma','.sql') -and
      $_.FullName -notmatch '[\\/](node_modules|\.next|generated|dist|build|\.git)[\\/]' -and
      $_.Name -notmatch '(?i)(secret|credential|password|\.env|\.local\.)'
    }
  }
})
if ($ApplyLogo) {
  $hits = @($sourceFiles | Where-Object { $_.Extension -in @('.ts','.tsx','.js','.jsx') } | Where-Object {
    $t = [IO.File]::ReadAllText($_.FullName)
    $t.Contains($old) -and $t.Contains('company-logo') -and $t.Contains('/logo.png') -and $t.Contains('window.print')
  })
  if ($hits.Count -eq 1) {
    $p = $hits[0].FullName
    $t = [IO.File]::ReadAllText($p)
    if ([regex]::Matches($t,[regex]::Escape($old)).Count -eq 1) {
      $backup = Join-Path ([IO.Path]::GetTempPath()) ('sahand-logo-' + [guid]::NewGuid().ToString('N') + '.bak')
      Copy-Item -LiteralPath $p -Destination $backup
      # Preserve BOM and all other bytes (UTF-8 source).
      $bytes = [IO.File]::ReadAllBytes($p)
      $raw = $utf8.GetString($bytes)
      [IO.File]::WriteAllBytes($p, $utf8.GetBytes($raw.Replace($old,$new)))
      Write-Host "Logo updated: $p"; Write-Host "Backup: $backup"
    } else { Write-Warning 'Logo rule is not unique; no file changed.' }
  } else { Write-Warning "Expected exactly one known print template, found $($hits.Count); no file changed." }
}
$stage = Join-Path ([IO.Path]::GetTempPath()) ('sahand-office-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
try {
  foreach ($f in $sourceFiles) {
    $rel = $f.FullName.Substring($Root.TrimEnd('\','/').Length + 1)
    $dest = Join-Path $stage $rel
    New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
    Copy-Item -LiteralPath $f.FullName -Destination $dest
  }
  foreach ($name in @('package.json','tsconfig.json','prisma.config.ts','proxy.ts','next.config.ts','eslint.config.mjs','AGENTS.md')) {
    $p = Join-Path $Root $name
    if (Test-Path -LiteralPath $p -PathType Leaf) { Copy-Item -LiteralPath $p -Destination (Join-Path $stage $name) }
  }
  $zip = Join-Path $Root ('sahand-office-source-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.zip')
  Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
  Write-Host "Source archive: $zip"
  Write-Host 'Review archive for hardcoded secrets before sharing. No database or migration command was run.'
} finally { Remove-Item -LiteralPath $stage -Recurse -Force }
