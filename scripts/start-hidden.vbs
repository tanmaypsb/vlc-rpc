' Silent background launcher for vlc-rpc (no console window).
Option Explicit

Dim shell, fso, scriptDir, repoDir, nodeExe, appJs, cmd
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
repoDir = fso.GetParentFolderName(scriptDir)
appJs = fso.BuildPath(repoDir, "src\app.js")

nodeExe = "C:\node-v24.15.0-win-x64\node.exe"
If Not fso.FileExists(nodeExe) Then
  nodeExe = "node"
End If

shell.CurrentDirectory = repoDir
cmd = """" & nodeExe & """ """ & appJs & """"
' Window style 0 = hidden, False = do not wait for exit.
shell.Run cmd, 0, False
