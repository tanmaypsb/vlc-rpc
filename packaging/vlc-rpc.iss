; Inno Setup 6 installer script for vlc-rpc (Windows x64, per-user, unsigned).
; Build via: scripts\build-release.ps1 (requires ISCC.exe from Inno Setup 6).

#define AppName "vlc-rpc"
#define AppVersion "1.3.1"
#define AppPublisher "vlc-rpc contributors (MIT)"
#define AppURL "https://github.com/GreenDiscord/vlc-rpc"
#define StagingDir "..\dist\staging\vlc-rpc-win-x64"

[Setup]
AppId={{8D6E7F1C-5C9A-4B28-9E14-4C94D7A2F501}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppURL}
AppSupportURL={#AppURL}/issues
DefaultDirName={localappdata}\Programs\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename={#AppName}-{#AppVersion}-win-x64-setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
LicenseFile={#StagingDir}\LICENSE
UninstallDisplayIcon={app}\runtime\node.exe

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "configurevlc"; Description: "Configure VLC loopback HTTP interface (creates backup; required for normal File Explorer launches)"; Flags: checkedonce
Name: "startup"; Description: "Start vlc-rpc silently when Windows signs in"; Flags: unchecked

[Files]
Source: "{#StagingDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "portable.flag,config\*"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "wscript.exe"; Parameters: """{app}\scripts\start-hidden.vbs"""; WorkingDir: "{app}"

[Run]
Filename: "{app}\runtime\node.exe"; Parameters: """{app}\scripts\setup-vlc-http.js"" --apply"; WorkingDir: "{app}"; StatusMsg: "Configuring VLC loopback HTTP interface..."; Flags: runhidden waituntilterminated; Tasks: configurevlc
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\scripts\manage-startup.ps1"" -Action Enable"; WorkingDir: "{app}"; StatusMsg: "Enabling silent Windows startup..."; Flags: runhidden waituntilterminated; Tasks: startup
Filename: "wscript.exe"; Parameters: """{app}\scripts\start-hidden.vbs"""; Description: "Start vlc-rpc silently now"; Flags: postinstall nowait skipifsilent

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\scripts\manage-startup.ps1"" -Action Disable"; WorkingDir: "{app}"; Flags: runhidden waituntilterminated; RunOnceId: "DisableStartup"
Filename: "{app}\runtime\node.exe"; Parameters: """{app}\scripts\setup-vlc-http.js"" --restore"; WorkingDir: "{app}"; Flags: runhidden waituntilterminated; RunOnceId: "RestoreVlcSettings"

[Code]
procedure CurStepChanged(CurStep: TSetupStep);
begin
  // Per-user config in %APPDATA%\vlc-rpc is preserved automatically across upgrades.
end;
