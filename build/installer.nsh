; Before the files go: the taskbar comes back. Only a real uninstall also puts folder icons, app icons and the icon size back;
; an update runs this too (with /KEEP_APP_DATA), and must leave them alone.
!macro customUnInstall
  nsExec::Exec '"$INSTDIR\resources\helper.exe" restore'
  Pop $R0
  Sleep 1500 ; the helper of the app that was just closed needs a moment to leave
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/KEEP_APP_DATA" $R1
  ${If} ${Errors}
  ${AndIfNot} ${isUpdated}
    nsExec::Exec '"$INSTDIR\resources\helper.exe" undo'
    Pop $R0
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.CoolBar"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.CoolBar"
  ${EndIf}
!macroend
