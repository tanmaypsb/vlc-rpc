param(
  [ValidateSet("Status", "Enable", "Disable")]
  [string]$Action = "Status"
)

$ErrorActionPreference = "Stop"
$StartupDir = [Environment]::GetFolderPath("Startup")
$ShortcutPath = Join-Path $StartupDir "vlc-rpc.lnk"
$RepoDir = Split-Path -Parent $PSScriptRoot
$LauncherVbs = Join-Path $PSScriptRoot "start-hidden.vbs"

switch ($Action) {
  "Status" {
    [PSCustomObject]@{
      ShortcutPath = $ShortcutPath
      Enabled      = (Test-Path -LiteralPath $ShortcutPath)
      LauncherVbs  = $LauncherVbs
    } | ConvertTo-Json
  }
  "Enable" {
    if (-not (Test-Path -LiteralPath $LauncherVbs)) {
      throw "Launcher not found: $LauncherVbs"
    }
    $WshShell = New-Object -ComObject WScript.Shell
    $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = "wscript.exe"
    $Shortcut.Arguments = "`"$LauncherVbs`""
    $Shortcut.WorkingDirectory = $RepoDir
    $Shortcut.WindowStyle = 7
    $Shortcut.Description = "Start vlc-rpc silently in the background"
    $Shortcut.Save()
    Write-Output "Enabled startup shortcut: $ShortcutPath"
  }
  "Disable" {
    if (Test-Path -LiteralPath $ShortcutPath) {
      Remove-Item -LiteralPath $ShortcutPath -Force
      Write-Output "Removed startup shortcut: $ShortcutPath"
    } else {
      Write-Output "Startup shortcut was not enabled."
    }
  }
}
