param(
  [string]$NodeRuntimeDir = "C:\node-v24.15.0-win-x64",
  [string]$Version = "1.3.1",
  [switch]$SkipInstaller
)

$ErrorActionPreference = "Stop"
$RepoDir = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $RepoDir "dist"
$StagingDir = Join-Path $DistDir "staging\vlc-rpc-win-x64"
$PortableZip = Join-Path $DistDir "vlc-rpc-$Version-win-x64-portable.zip"
$ChecksumFile = Join-Path $DistDir "SHA256SUMS.txt"

$NodeExe = Join-Path $NodeRuntimeDir "node.exe"
$NodeLicense = Join-Path $NodeRuntimeDir "LICENSE"
$NpmCmd = Join-Path $NodeRuntimeDir "npm.cmd"

if (-not (Test-Path -LiteralPath $NodeExe)) {
  throw "Node.js executable not found: $NodeExe"
}

if (Test-Path -LiteralPath $DistDir) {
  Remove-Item -LiteralPath $DistDir -Recurse -Force
}
New-Item -ItemType Directory -Path $StagingDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $StagingDir "runtime") -Force | Out-Null

# Copy application sources and metadata (never copy developer config/ or lockfiles).
foreach ($item in @("src", "scripts", "LICENSE", "README.md", "package.json", "package-lock.json", "example.png")) {
  $srcPath = Join-Path $RepoDir $item
  if (Test-Path -LiteralPath $srcPath) {
    Copy-Item -LiteralPath $srcPath -Destination (Join-Path $StagingDir $item) -Recurse -Force
  }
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
Set-Content -LiteralPath (Join-Path $StagingDir "THIRD_PARTY_NOTICES.txt") -Value ($Notices -join "`r`n") -Encoding UTF8

# Install production-only dependencies into staging.
Push-Location $StagingDir
try {
  & $NpmCmd ci --omit=dev --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) {
    throw "npm ci --omit=dev failed with exit code $LASTEXITCODE"
  }
} finally {
  Pop-Location
}

# Build portable ZIP with portable.flag so config stays next to the bundle.
Set-Content -LiteralPath (Join-Path $StagingDir "portable.flag") -Value "portable`r`n" -Encoding ASCII
Compress-Archive -Path (Join-Path $StagingDir "*") -DestinationPath $PortableZip -CompressionLevel Optimal
Remove-Item -LiteralPath (Join-Path $StagingDir "portable.flag") -Force

$Artifacts = @($PortableZip)

# Compile Inno Setup installer if ISCC.exe is available.
if (-not $SkipInstaller) {
  $IsccCandidates = @(
    "C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
    "C:\Program Files\Inno Setup 6\ISCC.exe",
    (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe")
  )
  $Iscc = $IsccCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if ($Iscc) {
    $IssPath = Join-Path $RepoDir "packaging\vlc-rpc.iss"
    & $Iscc $IssPath
    if ($LASTEXITCODE -ne 0) {
      throw "Inno Setup compiler failed with exit code $LASTEXITCODE"
    }
    $InstallerPath = Join-Path $DistDir "vlc-rpc-$Version-win-x64-setup.exe"
    if (Test-Path -LiteralPath $InstallerPath) {
      $Artifacts += $InstallerPath
    }
  } else {
    Write-Warning "Inno Setup 6 (ISCC.exe) not found; skipped .exe installer compilation. Portable ZIP built successfully."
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
