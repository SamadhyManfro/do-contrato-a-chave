; Abertura rápida do arquivo único (portátil).
; O padrão do electron-builder descompacta tudo a cada abertura e apaga ao fechar. Esta seção roda antes da padrão:
; descompacta só na primeira vez de cada versão, em %LOCALAPPDATA%\DoContratoAChave, e depois abre direto.
; Os dados do usuário não ficam aqui: continuam ao lado do .exe. Se algo falhar, segue para a seção padrão.
!include "LogicLib.nsh"
!define /date DCC_COMPILADO "%Y%m%d%H%M%S"

Section
  StrCpy $R1 "$LOCALAPPDATA\DoContratoAChave"
  StrCpy $R2 "$R1\${VERSION}-${DCC_COMPILADO}"

  ${IfNot} ${FileExists} "$R2\pronto.txt"
    ; a janela tem tamanho fixo: cabem uns 35 caracteres
    Banner::show /NOUNLOAD "Preparando a primeira abertura..."
    InitPluginsDir
    SetOutPath "$PLUGINSDIR"
    SetCompress off
    File /oname=$PLUGINSDIR\dcc.7z "${APP_64}"
    SetCompress auto

    ; descompacta numa pasta provisória e só então dá o nome final: nunca abre uma cópia pela metade
    System::Call 'kernel32::GetCurrentProcessId() i.r3'
    StrCpy $R3 "$R1\preparando-$3"
    RMDir /r "$R3"
    SetOutPath "$R3"
    Nsis7z::Extract "$PLUGINSDIR\dcc.7z"
    SetOutPath "$PLUGINSDIR"
    Delete "$PLUGINSDIR\dcc.7z"
    ${If} ${FileExists} "$R3\${APP_EXECUTABLE_FILENAME}"
    ${AndIf} ${FileExists} "$R3\resources\app.asar"
      FileOpen $R4 "$R3\pronto.txt" w
      FileWrite $R4 "ok"
      FileClose $R4
      RMDir /r "$R2"
      Rename "$R3" "$R2"
    ${EndIf}
    RMDir /r "$R3"

    ; apaga as versões anteriores; se uma estiver aberta, a troca de nome falha e ela fica como está
    ${If} ${FileExists} "$R2\pronto.txt"
      FindFirst $R5 $R6 "$R1\*.*"
      ${DoWhile} $R6 != ""
        ${If} $R6 != "."
        ${AndIf} $R6 != ".."
        ${AndIf} "$R1\$R6" != $R2
          ClearErrors
          Rename "$R1\$R6" "$R1\apagar-$3"
          ${IfNot} ${Errors}
            RMDir /r "$R1\apagar-$3"
          ${EndIf}
        ${EndIf}
        FindNext $R5 $R6
      ${Loop}
      FindClose $R5
    ${EndIf}
    Banner::destroy
  ${EndIf}

  ${If} ${FileExists} "$R2\pronto.txt"
    System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_DIR", "$EXEDIR").r0'
    System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_FILE", "$EXEPATH").r0'
    System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_APP_FILENAME", "${APP_FILENAME}").r0'
    ${StdUtils.GetAllParameters} $R0 0
    SetOutPath "$EXEDIR"
    ClearErrors
    ExecWait '"$R2\${APP_EXECUTABLE_FILENAME}" $R0' $0
    ${IfNot} ${Errors}
      SetErrorLevel $0
      Quit
    ${EndIf}
  ${EndIf}
SectionEnd
