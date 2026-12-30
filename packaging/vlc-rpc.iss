; Inno Setup 6 installer script for VLC RPC (Windows x64, per-user, unsigned).
; Build via: scripts\build-release.ps1 (requires ISCC.exe from Inno Setup 6).

#define AppName "VLC RPC"
#define AppSlug "vlc-rpc"
#ifndef AppVersion
  #define AppVersion "2.0.0"
#endif
#define AppPublisher "XAIDEN"
#define AppURL "https://github.com/tanmaypsb/vlc-rpc"
#define StagingDir "..\dist\staging\vlc-rpc-win-x64"

[Setup]
AppId={{8D6E7F1C-5C9A-4B28-9E14-4C94D7A2F501}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppURL}
AppSupportURL={#AppURL}/issues
DefaultDirName={localappdata}\Programs\{#AppSlug}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
AllowNoIcons=yes
CloseApplications=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename={#AppSlug}-{#AppVersion}-win-x64-setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
LicenseFile={#StagingDir}\LICENSE
UninstallDisplayIcon={app}\runtime\node.exe

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "configurevlc"; Description: "Configure VLC loopback HTTP and single-instance mode (close VLC first, backs up vlcrc)"; Flags: unchecked
Name: "startup"; Description: "Start VLC RPC silently when Windows signs in"; Flags: unchecked

[Files]
Source: "{#StagingDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "portable.flag,config\*"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\scripts\start-hidden.vbs"""; WorkingDir: "{app}"

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\scripts\start-hidden.vbs"""; Description: "Start VLC RPC silently now"; Flags: postinstall nowait skipifsilent unchecked

[Code]
function RunHelper(Exe, Params: String): Boolean;
var
  ResultCode: Integer;
begin
  Result := Exec(ExpandConstant(Exe), ExpandConstant(Params), ExpandConstant('{app}'),
    SW_HIDE, ewWaitUntilTerminated, ResultCode) and (ResultCode = 0);
end;

function RunNode(Params: String): Boolean;
begin
  Result := RunHelper('{app}\runtime\node.exe', Params);
end;

function Startup(Action: String): Boolean;
begin
  Result := RunHelper('{sys}\WindowsPowerShell\v1.0\powershell.exe',
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{app}\scripts\manage-startup.ps1" -Action ' + Action);
end;

function StopInstance: Boolean;
begin
  Result := not FileExists(ExpandConstant('{app}\runtime\node.exe')) or
    RunNode('"{app}\src\app.js" --stop');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if FileExists(ExpandConstant('{app}\portable.flag')) or
     FileExists(ExpandConstant('{app}\config\config.js')) or
     (FileExists(ExpandConstant('{app}\src\app.js')) and
      not FileExists(ExpandConstant('{app}\unins000.exe'))) then
    Result := 'Choose a separate folder for the installed copy.'
  else if WizardIsTaskSelected('startup') and
          FileExists(ExpandConstant('{userstartup}\vlc-rpc.lnk')) and
          not FileExists(ExpandConstant('{app}\unins000.exe')) then
    Result := 'Another VLC RPC startup shortcut exists. Clear the startup option to continue.'
  else if not StopInstance then
    Result := 'Close this VLC RPC instance before upgrading.';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Action: String;
begin
  if CurStep <> ssPostInstall then exit;
  if not RunNode('"{app}\scripts\setup-vlc-http.js" --init') then
    RaiseException('Could not initialize per-user configuration.');
  if WizardIsTaskSelected('startup') and not Startup('Check') then
    RaiseException('Another deployment owns the VLC RPC startup shortcut.');
  if WizardIsTaskSelected('configurevlc') and
     not RunNode('"{app}\scripts\setup-vlc-http.js" --apply') then
    RaiseException('VLC setup failed. Close VLC, check the port and retry setup.');
  if WizardIsTaskSelected('startup') then Action := 'Enable' else Action := 'Disable';
  if not Startup(Action) then
    RaiseException('Startup update failed. Check for another VLC RPC shortcut.');
end;

function InitializeUninstall: Boolean;
begin
  Result := StopInstance and Startup('Disable') and
    RunNode('"{app}\scripts\setup-vlc-http.js" --restore');
  if not Result then
    SuppressibleMsgBox('Could not stop VLC RPC or restore its settings. Check the setup scripts before retrying.',
      mbError, MB_OK, IDOK);
end;
