!include nsDialogs.nsh
!include LogicLib.nsh
!include FileFunc.nsh

!define INSTALL_PASSWORD "2025"

!macro customInit
  ; In silent mode (/S): allow automatic OTA updates & rollbacks on an already-authorized
  ; installation ($INSTDIR\Horizon Lait.exe exists), otherwise require /PASSWORD=2025.
  ${If} ${Silent}
    ${IfNot} ${FileExists} "$INSTDIR\Horizon Lait.exe"
      ${GetParameters} $R0
      ${GetOptions} $R0 "/PASSWORD=" $R1
      StrCmpS $R1 "${INSTALL_PASSWORD}" +3 0
        SetErrorLevel 1
        Quit
    ${EndIf}
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Var PasswordDialog
  Var PasswordLabel
  Var PasswordInput
  Var PasswordValue

  Page custom PasswordPageCreate PasswordPageLeave

  Function PasswordPageCreate
    ; Skip interactive password prompt if updating an already-authorized installation
    ${If} ${FileExists} "$INSTDIR\Horizon Lait.exe"
      Abort
    ${EndIf}

    !insertmacro MUI_HEADER_TEXT "Mot de passe requis" "Veuillez saisir le mot de passe pour continuer l'installation."

    nsDialogs::Create 1018
    Pop $PasswordDialog
    ${If} $PasswordDialog == error
      Abort
    ${EndIf}

    ${NSD_CreateLabel} 0u 10u 100% 24u "Entrez le mot de passe d'installation pour $(^Name) :"
    Pop $PasswordLabel

    ${NSD_CreatePassword} 0u 38u 180u 14u ""
    Pop $PasswordInput
    ${NSD_SetFocus} $PasswordInput

    nsDialogs::Show
  FunctionEnd

  Function PasswordPageLeave
    ${NSD_GetText} $PasswordInput $PasswordValue
    StrCmpS $PasswordValue "${INSTALL_PASSWORD}" PasswordOk
      MessageBox MB_OK|MB_ICONEXCLAMATION "Mot de passe incorrect. Veuillez réessayer."
      ${NSD_SetText} $PasswordInput ""
      ${NSD_SetFocus} $PasswordInput
      Abort
    PasswordOk:
  FunctionEnd
!macroend
