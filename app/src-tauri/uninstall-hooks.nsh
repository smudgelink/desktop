; The bundler leaves an empty .smudgel entry behind after uninstalling. Remove it only when no other program owns it.
!macro NSIS_HOOK_POSTUNINSTALL
  ; Starting with the computer was switched on in the app, so the bundler does not know about it.
  ; An update runs this too, and must leave it alone.
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Smudgel"
  ${EndIf}
  ReadRegStr $0 HKCU "Software\Classes\.smudgel" ""
  ${If} $0 == ""
    DeleteRegValue HKCU "Software\Classes\.smudgel" "Smudgel Pet_backup"
    DeleteRegValue HKCU "Software\Classes\.smudgel" ""
    DeleteRegKey /ifempty HKCU "Software\Classes\.smudgel"
  ${EndIf}
!macroend
