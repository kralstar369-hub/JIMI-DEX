Option Explicit
Dim shell, fso, root, command, result
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
command = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & root & "\scripts\install.ps1"""
result = shell.Run(command, 0, True)
If result = 0 Then
  MsgBox "JIMI DEX installed. Use the desktop shortcut to open it.", 64, "JIMI DEX"
Else
  MsgBox "Installation did not complete. Check that PowerShell script execution is allowed.", 48, "JIMI DEX"
End If
