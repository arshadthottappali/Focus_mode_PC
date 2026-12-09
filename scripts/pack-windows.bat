@echo off
setlocal
cd /d "%~dp0\.."

echo Building Focus Mode Chrome and Firefox ZIP packages...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$ver = (Get-Content 'manifest.json' -Raw | ConvertFrom-Json).version;" ^
  "New-Item -ItemType Directory -Force -Path 'dist' | Out-Null;" ^
  "Add-Type -AssemblyName System.IO.Compression.FileSystem;" ^
  "function Build-ExtZip($outZip, $manifestSrc) {" ^
  "  if (Test-Path $outZip) { Remove-Item $outZip -Force }" ^
  "  $zip = [System.IO.Compression.ZipFile]::Open($outZip, 'Create');" ^
  "  try {" ^
  "    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Resolve-Path $manifestSrc).Path, 'manifest.json', 'Optimal') | Out-Null;" ^
  "    foreach ($dir in @('src', 'assets')) {" ^
  "      Get-ChildItem -Path $dir -Recurse -File | ForEach-Object {" ^
  "        $rel = $_.FullName.Substring((Get-Location).Path.Length + 1).Replace('\', '/');" ^
  "        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, 'Optimal') | Out-Null;" ^
  "      }" ^
  "    }" ^
  "  } finally { $zip.Dispose() }" ^
  "  Write-Host ('Created ' + $outZip);" ^
  "}" ^
  "Build-ExtZip ('dist\focus-mode-chrome-v' + $ver + '.zip') 'manifest.json';" ^
  "Build-ExtZip ('dist\focus-mode-firefox-v' + $ver + '.zip') 'manifest.firefox.json';"

echo.
echo Done! Upload dist\focus-mode-firefox-v*.zip to https://addons.mozilla.org/en-US/developers/addon/submit/distribution
pause
