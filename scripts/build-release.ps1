param(
  [Parameter(Mandatory=$true)][string]$NodeRuntimeDir,
  [string]$NpmCmd = (Join-Path $NodeRuntimeDir "npm.cmd"),
  [string]$Iscc,
  [switch]$SkipInstaller
)

$ErrorActionPreference = "Stop"
$RepoDir = Split-Path -Parent $PSScriptRoot
$Version = (Get-Content -LiteralPath (Join-Path $RepoDir "package.json") -Raw | ConvertFrom-Json).version
$DistDir = Join-Path $RepoDir "dist"
$StagingDir = Join-Path $DistDir "staging\vlc-rpc-win-x64"
$PortableZip = Join-Path $DistDir "vlc-rpc-$Version-win-x64-portable.zip"
$ChecksumFile = Join-Path $DistDir "SHA256SUMS.txt"

$NodeExe = Join-Path $NodeRuntimeDir "node.exe"
$NodeLicense = Join-Path $NodeRuntimeDir "LICENSE"

if (-not (Test-Path -LiteralPath $NodeExe)) {
  throw "Node.js executable not found: $NodeExe"
}

if ((& $NodeExe -p "process.platform+'-'+process.arch") -ne 'win32-x64') {
  throw "Expected Windows x64 Node.js"
}
if (!(Test-Path -LiteralPath $NodeLicense) -or !(Test-Path -LiteralPath $NpmCmd)) {
  throw "Node.js license and npm.cmd are required"
}
if (Test-Path -LiteralPath $StagingDir) {
  Remove-Item -LiteralPath $StagingDir -Recurse -Force
}
New-Item -ItemType Directory -Path $StagingDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $StagingDir "runtime") -Force | Out-Null

# Copy application sources and metadata (never copy developer config/ or lockfiles).
foreach ($item in @("src", "LICENSE", "README.md", "RELEASE_NOTES.md", "package.json", "package-lock.json", "example.png", "scripts\start-hidden.vbs", "scripts\setup-vlc-http.js", "scripts\manage-startup.ps1")) {
  $srcPath = Join-Path $RepoDir $item
  $destination = Join-Path $StagingDir $item
  New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
  Copy-Item -LiteralPath $srcPath -Destination $destination -Recurse -Force
}

# Bundle Windows x64 Node.js runtime and license notices.
Copy-Item -LiteralPath $NodeExe -Destination (Join-Path $StagingDir "runtime\node.exe") -Force
$Notices = @()
$Notices += "THIRD-PARTY NOTICES FOR vlc-rpc"
$Notices += "==============================="
$Notices += ""
$Notices += "This distribution is UNSIGNED. Windows SmartScreen may display a warning."
$Notices += ""
$Notices += "--- Project License (MIT) ---"
$Notices += (Get-Content -LiteralPath (Join-Path $RepoDir "LICENSE") -Raw)
if (Test-Path -LiteralPath $NodeLicense) {
  $Notices += ""
  $Notices += "--- Node.js Runtime License ---"
  $Notices += (Get-Content -LiteralPath $NodeLicense -Raw)
}

# Install production-only dependencies into staging.
Push-Location $StagingDir
try {
  & $NpmCmd ci --omit=dev --ignore-scripts --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) {
    throw "npm ci --omit=dev failed with exit code $LASTEXITCODE"
  }
} finally {
  Pop-Location
}

# vlc.js publishes test fixtures including a sample vlcrc with example passwords.
foreach ($fixture in @("node_modules\vlc.js\test", "node_modules\vlc.js\lib\test")) {
  $path = Join-Path $StagingDir $fixture
  if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
}
$packages = (Get-Content -LiteralPath (Join-Path $StagingDir "node_modules\.package-lock.json") -Raw | ConvertFrom-Json).packages
foreach ($package in $packages.PSObject.Properties) {
  $folder = Join-Path $StagingDir $package.Name
  $license = Get-ChildItem -LiteralPath $folder -File | Where-Object Name -Match '^licen[cs]e' | Select-Object -First 1
  if ($license) {
    $licenseText = Get-Content -LiteralPath $license.FullName -Raw -Encoding UTF8
  } else {
    $readme = Get-Content -LiteralPath (Join-Path $folder 'README.md') -Raw -Encoding UTF8
    $licenseText = [regex]::Match($readme, '(?s)\(The MIT License\).*?SOFTWARE\.').Value
    if (!$licenseText) { throw "Missing license for $($package.Name)" }
  }
  $Notices += "`r`n--- $($package.Name) $($package.Value.version) ($($package.Value.license)) ---"
  $Notices += $licenseText
}
Set-Content -LiteralPath (Join-Path $StagingDir "THIRD_PARTY_NOTICES.txt") -Value ($Notices -join "`r`n") -Encoding UTF8

# Build portable ZIP with portable.flag so config stays next to the bundle.
Set-Content -LiteralPath (Join-Path $StagingDir "portable.flag") -Value "portable`r`n" -Encoding ASCII
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$tempZip = "$PortableZip.$PID.tmp"
$archive = [IO.Compression.ZipFile]::Open($tempZip, [IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in Get-ChildItem -LiteralPath $StagingDir -File -Recurse -Force) {
    $entry = $file.FullName.Substring($StagingDir.Length + 1).Replace('\', '/')
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $entry) | Out-Null
  }
} finally {
  $archive.Dispose()
}
Move-Item -LiteralPath $tempZip -Destination $PortableZip -Force
Remove-Item -LiteralPath (Join-Path $StagingDir "portable.flag") -Force

$Artifacts = @($PortableZip)

# Compile Inno Setup installer if ISCC.exe is available.
if (-not $SkipInstaller) {
  $IsccCandidates = @(
    "C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
    "C:\Program Files\Inno Setup 6\ISCC.exe",
    (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe")
  )
  if (!$Iscc) {
    $Iscc = $IsccCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  }
  if ($Iscc) {
    $IssPath = Join-Path $RepoDir "packaging\vlc-rpc.iss"
    & $Iscc "/DAppVersion=$Version" $IssPath
    if ($LASTEXITCODE -ne 0) {
      throw "Inno Setup compiler failed with exit code $LASTEXITCODE"
    }
    $InstallerPath = Join-Path $DistDir "vlc-rpc-$Version-win-x64-setup.exe"
    if (!(Test-Path -LiteralPath $InstallerPath)) { throw "Installer output missing" }
    $Artifacts += $InstallerPath
  } else {
    throw "Inno Setup 6 required. Supply -Iscc or explicitly select -SkipInstaller."
  }
}

# Generate SHA-256 checksums for all produced release artifacts.
$ChecksumLines = foreach ($file in $Artifacts) {
  $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
  "$hash  $(Split-Path -Leaf $file)"
}
Set-Content -LiteralPath $ChecksumFile -Value ($ChecksumLines -join "`r`n") -Encoding ASCII

Write-Output "Build complete (UNSIGNED artifacts):"
$Artifacts | ForEach-Object { Write-Output "  $_" }
Write-Output "  $ChecksumFile"
