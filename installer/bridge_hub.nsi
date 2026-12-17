; KASUGAI Canvas Bridge Hub installer
; 署名なし配布でもマルウェア類似動作を減らすため、bridge-hub.exe 本体から
; 自己インストール機能を外し、ファイル配置・自動起動・プロトコル登録だけを
; この通常インストーラーへ集約する。管理者権限は不要。

Unicode true
ManifestDPIAware true
RequestExecutionLevel user
AutoCloseWindow true
ShowInstDetails show

!ifndef BRIDGE_VERSION
  !define BRIDGE_VERSION "0.0.0"
!endif
!ifndef BRIDGE_EXE
  !define BRIDGE_EXE "..\server\target\release\bridge-hub.exe"
!endif
!ifndef BRIDGE_SETUP_OUT
  !define BRIDGE_SETUP_OUT "..\web\download\bridge-hub-setup.exe"
!endif

Name "KASUGAI Canvas Bridge Hub ${BRIDGE_VERSION}"
OutFile "${BRIDGE_SETUP_OUT}"
InstallDir "$LOCALAPPDATA\kasugai\bridge-hub"

; icon.ico は 16x16 から 256x256 までのマルチサイズ ICO を含む
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!include "MUI2.nsh"

; ユーザー入力を要するページを置かず、実行後は自動でファイル配置・登録・起動まで進める
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Japanese"

VIProductVersion "${BRIDGE_VERSION}.0"
VIAddVersionKey "ProductName" "KASUGAI Canvas Bridge Hub"
VIAddVersionKey "CompanyName" "KASUGAI"
VIAddVersionKey "LegalCopyright" "Copyright KASUGAI"
VIAddVersionKey "FileDescription" "KASUGAI Canvas Bridge Hub installer"
VIAddVersionKey "FileVersion" "${BRIDGE_VERSION}"
VIAddVersionKey "ProductVersion" "${BRIDGE_VERSION}"
VIAddVersionKey "OriginalFilename" "bridge-hub-setup.exe"

Section "Install"
  SetShellVarContext current
  SetOutPath "$INSTDIR"

  ; 旧 self-install 版が残している自動起動登録を掃除する。
  ; 失敗してよい（登録が無い環境が普通）ため結果は見ない
  nsExec::ExecToStack 'schtasks /Delete /TN KasugaiCanvasBridgeHub /F'
  Pop $0
  Pop $1
  nsExec::ExecToStack 'reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v KasugaiCanvasBridgeHub /f'
  Pop $0
  Pop $1
  Delete "$SMSTARTUP\KasugaiCanvasBridgeHub.vbs"
  DeleteRegKey HKCU "Software\Classes\kasugai-hub"

  ; インストール済みハブが exe をロックしている場合に備え、まず graceful shutdown を送る
  IfFileExists "$INSTDIR\bridge-hub.exe" 0 copy_start
    ExecWait '"$INSTDIR\bridge-hub.exe" --shutdown'
    Sleep 1200

  copy_start:
  StrCpy $2 0
  copy_retry:
    ClearErrors
    File /oname=bridge-hub.exe "${BRIDGE_EXE}"
    IfErrors copy_failed_or_retry copy_done
  copy_failed_or_retry:
    IntOp $2 $2 + 1
    IntCmp $2 5 copy_failed
    ; 新型ハブは /shutdown で止まる。旧 self-install 版には同経路が無いため、
    ; コピーがロックされた場合に限り移行用の taskkill へフォールバックする
    IfFileExists "$INSTDIR\bridge-hub.exe" 0 copy_wait
      ExecWait '"$INSTDIR\bridge-hub.exe" --shutdown'
    nsExec::ExecToStack 'taskkill /IM bridge-hub.exe /F'
    Pop $0
    Pop $1
    copy_wait:
    Sleep 900
    Goto copy_retry
  copy_failed:
    MessageBox MB_ICONSTOP|MB_OK "bridge-hub.exe を配置できませんでした。起動中のハブを停止してから再実行してください。"
    Abort
  copy_done:
  SetFileAttributes "$INSTDIR\bridge-hub.exe" NORMAL

  WriteUninstaller "$INSTDIR\uninstall.exe"

  ; 自動起動はタスク/Run キーではなく、ユーザーが確認・削除しやすい Startup ショートカットにする
  CreateShortcut "$SMSTARTUP\KASUGAI Bridge Hub.lnk" \
    "$INSTDIR\bridge-hub.exe" "--serve" \
    "$INSTDIR\bridge-hub.exe" 0 SW_SHOWNORMAL "" \
    "KASUGAI Canvas AI bridge hub" "$INSTDIR"

  ; CDN/ブラウザから必要時起動できるカスタムプロトコル
  WriteRegStr HKCU "Software\Classes\kasugai-bridge" "" "URL:KASUGAI Canvas Bridge Hub"
  WriteRegStr HKCU "Software\Classes\kasugai-bridge" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\kasugai-bridge\DefaultIcon" "" '"$INSTDIR\bridge-hub.exe",0'
  WriteRegStr HKCU "Software\Classes\kasugai-bridge\shell\open\command" "" '"$INSTDIR\bridge-hub.exe" --serve "%1"'

  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KasugaiCanvasBridgeHub" "DisplayName" "KASUGAI Canvas Bridge Hub"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KasugaiCanvasBridgeHub" "DisplayVersion" "${BRIDGE_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KasugaiCanvasBridgeHub" "Publisher" "KASUGAI"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KasugaiCanvasBridgeHub" "DisplayIcon" '"$INSTDIR\bridge-hub.exe",0'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KasugaiCanvasBridgeHub" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KasugaiCanvasBridgeHub" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KasugaiCanvasBridgeHub" "NoRepair" 1

  ; 別パスから手動起動されたハブが 8511 を占有していても、API 経由で止めてから起動する
  ExecWait '"$INSTDIR\bridge-hub.exe" --shutdown'
  Sleep 700
  Exec '"$INSTDIR\bridge-hub.exe" --serve'
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  IfFileExists "$INSTDIR\bridge-hub.exe" 0 no_hub_exe
    ExecWait '"$INSTDIR\bridge-hub.exe" --shutdown'
    Sleep 1200
  no_hub_exe:

  Delete "$SMSTARTUP\KASUGAI Bridge Hub.lnk"
  DeleteRegKey HKCU "Software\Classes\kasugai-bridge"

  ; 旧 self-install 版の登録も後始末する
  nsExec::ExecToStack 'schtasks /Delete /TN KasugaiCanvasBridgeHub /F'
  Pop $0
  Pop $1
  nsExec::ExecToStack 'reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v KasugaiCanvasBridgeHub /f'
  Pop $0
  Pop $1
  Delete "$SMSTARTUP\KasugaiCanvasBridgeHub.vbs"
  DeleteRegKey HKCU "Software\Classes\kasugai-hub"

  Delete "$INSTDIR\bridge-hub.exe"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  RMDir "$LOCALAPPDATA\kasugai"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KasugaiCanvasBridgeHub"
SectionEnd
