param(
  [ValidateSet("Status", "Check", "Enable", "Disable")]
  [string]$Action = "Status",
  [string]$StartupDir = [Environment]::GetFolderPath("Startup")
)

$ErrorActionPreference = "Stop"
$ShortcutPath = Join-Path $StartupDir "vlc-rpc.lnk"
$RepoDir = Split-Path -Parent $PSScriptRoot
$LauncherVbs = Join-Path $PSScriptRoot "start-hidden.vbs"
$WshShell = New-Object -ComObject WScript.Shell
$Exists = Test-Path -LiteralPath $ShortcutPath
$Owned = $Exists -and $WshShell.CreateShortcut($ShortcutPath).Arguments -eq "`"$LauncherVbs`""
if ($Action -in @("Check", "Enable") -and $Exists -and -not $Owned) {
  throw "Another deployment owns the vlc-rpc startup shortcut."
}

switch ($Action) {
  "Status" {
    [PSCustomObject]@{
      ShortcutPath = $ShortcutPath
      Enabled      = $Owned
      OtherOwner   = $Exists -and -not $Owned
      LauncherVbs  = $LauncherVbs
    } | ConvertTo-Json
  }
  "Enable" {
    if (-not (Test-Path -LiteralPath $LauncherVbs)) {
      throw "Launcher not found: $LauncherVbs"
    }
    $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = Join-Path $env:SystemRoot "System32\wscript.exe"
    $Shortcut.Arguments = "`"$LauncherVbs`""
    $Shortcut.WorkingDirectory = $RepoDir
    $Shortcut.WindowStyle = 7
    $Shortcut.Description = "Start vlc-rpc silently in the background"
    $Shortcut.Save()
    Write-Output "Enabled startup shortcut: $ShortcutPath"
  }
  "Disable" {
    if ($Owned) {
      Remove-Item -LiteralPath $ShortcutPath -Force
      Write-Output "Removed startup shortcut: $ShortcutPath"
    } else {
      Write-Output "No startup shortcut owned by this installation."
    }
  }
}
