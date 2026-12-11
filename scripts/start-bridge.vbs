Option Explicit

Dim shell, fs, root, node
Set shell = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
root = fs.GetParentFolderName(fs.GetParentFolderName(WScript.ScriptFullName))
node = WScript.Arguments(0)
shell.Run Chr(34) & node & Chr(34) & " " & Chr(34) & root & "\src\bridge.mjs" & Chr(34), 0, False
