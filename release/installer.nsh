; ETD - Windows protocol cleanup
; Remove only the protocol owned by this installation.

!macro customUnInstall

  Push $0

  ClearErrors

  ReadRegStr $0 HKCU \
    "Software\Classes\eviltd\shell\open\command" ""

  IfErrors etd_protocol_cleanup_done

  StrCmp $0 '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"' \
    0 etd_protocol_cleanup_done

  DeleteRegKey HKCU "Software\Classes\eviltd"

  etd_protocol_cleanup_done:

  Pop $0

  ClearErrors

!macroend