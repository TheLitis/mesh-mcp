Option Explicit

Dim shell, fs, root, node
Set shell = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
root = fs.GetParentFolderName(fs.GetParentFolderName(WScript.ScriptFullName))
node = WScript.Arguments(0)
shell.Run Chr(34) & node & Chr(34) & " " & Chr(34) & root & "\src\bridge.mjs" & Chr(34), 0, False
If fs.FileExists(fs.GetParentFolderName(root) & "\auto-update.enabled") And fs.FileExists(root & "\scripts\Update.ps1") Then
    WScript.Sleep 5000
    shell.Run "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File " & Chr(34) & root & "\scripts\Update.ps1" & Chr(34) & " -Mode Automatic", 0, False
End If
