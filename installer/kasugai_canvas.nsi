!include "MUI2.nsh"

!ifndef BUILD_EXE
  !define BUILD_EXE "..\server\target\release\kasugai_canvas.exe"
!endif
!ifndef SAMPLE_PROJECTS
  !define SAMPLE_PROJECTS "..\web\projects"
!endif
!ifndef WEB_DIR
  !define WEB_DIR "..\web"
!endif

!define APP_NAME "KASUGAI Canvas"
!define APP_EXE "kasugai_canvas.exe"
!define CONFIG_FILE_NAME "kasugai_canvas.kasc"
!define PROJECT_MANIFEST_FILE_NAME "project.json"
!define INSTALL_DIR "C:\kasugai\kasugai_canvas"

Name "${APP_NAME}"
; icon.ico は 16x16 から 256x256 までのマルチサイズ ICO を含む
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
; SETUP_OUT: run.py /D override
!ifndef SETUP_OUT
  !define SETUP_OUT "kasugai_canvas_setup.exe"
!endif
OutFile "..\download\${SETUP_OUT}"
InstallDir "${INSTALL_DIR}"
InstallDirRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KASUGAI Canvas" "InstallLocation"
RequestExecutionLevel user
ManifestDPIAware true
Unicode True

VIProductVersion "7.4.5.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "FileDescription" "${APP_NAME} installer"
VIAddVersionKey "FileVersion" "7.4.5"
VIAddVersionKey "CompanyName" "${U+5C71}${U+672C}${U+7ADC}${U+4E09}"
VIAddVersionKey "LegalCopyright" "Copyright ${U+00A9} ${U+5C71}${U+672C}${U+7ADC}${U+4E09}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_PARAMETERS "--open-browser"
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Create desktop shortcut"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION CreateDesktopShortcut
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Japanese"

Function .onInit
  ; 既存の本体プロセスは停止する（8510・旧版の内蔵ハブ8511も道連れ解放）。
  ; 常駐の bridge-hub.exe は共有コンポーネントのためここでは殺さず、
  ; 後段の bridge-hub-setup.exe /S が必要時に停止・差し替える
  ExecWait '"$SYSDIR\taskkill.exe" /IM "${APP_EXE}" /T /F'
FunctionEnd

Section "Install"
  SetOutPath "$INSTDIR"
  File "${BUILD_EXE}"

  SetOutPath "$INSTDIR\web"
  ; vendor/ (vendored gsimaps) is served from the CDN and must not be bundled.
  ; The /x exclusion also covers a locally re-fetched web/vendor/.
  ; verify/results/ is verification evidence (screenshots/JSON, >100MB) —
  ; not needed at runtime and exceeds the GitHub file limit, so excluded.
  File /r /x "vendor" /x "results" "${WEB_DIR}\*"

  ; AI ブリッジハブ（アプリ・ブラウザ WebGIS 共通の常駐1本・:8511）は
  ; web/download に同梱した専用インストーラーへ委譲する。runtime 本体は
  ; 自己インストールしない。/S 指定でも setup 側がファイル配置・Startup
  ; ショートカット・kasugai-bridge: 登録・初回起動まで行う
  IfFileExists "$INSTDIR\web\download\bridge-hub-setup.exe" 0 hub_setup_missing
    DetailPrint "Installing KASUGAI Canvas Bridge Hub..."
    ExecWait '"$INSTDIR\web\download\bridge-hub-setup.exe" /S' $0
    IntCmp $0 0 hub_setup_done hub_setup_error hub_setup_error
  hub_setup_missing:
    DetailPrint "bridge-hub-setup.exe is missing; bridge hub installation was skipped."
    Goto hub_setup_done
  hub_setup_error:
    DetailPrint "bridge-hub-setup.exe failed; bridge hub installation was skipped."
  hub_setup_done:

  SetOutPath "$INSTDIR\projects"
  ; /x "default" は相対パスではなく項目名にマッチするため、
  ; default/ と default_local\default/ の両方がここで除外される
  File /nonfatal /r /x "default" /x "_portal_test" "${SAMPLE_PROJECTS}\*"

  CreateDirectory "$INSTDIR\projects\default"
  CreateDirectory "$INSTDIR\data"
  ; ユーザーが編集し得るプロジェクト(.kasc・canvas_data 等)は既存ファイルを
  ; 上書きせず、不足分のみ補充する(SetOverwrite off)。
  ; /x で抜けた default/ が対象（default_local は廃止済み）
  SetOverwrite off
  SetOutPath "$INSTDIR\projects\default"
  File /nonfatal /r "${SAMPLE_PROJECTS}\default\*"
  SetOverwrite on

  WriteUninstaller "$INSTDIR\uninstall.exe"

  CreateDirectory "$SMPROGRAMS\KASUGAI Canvas"
  CreateShortcut "$SMPROGRAMS\KASUGAI Canvas\kasugai_canvas.lnk" "$INSTDIR\${APP_EXE}" "--open-browser"

  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KASUGAI Canvas" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KASUGAI Canvas" "UninstallString" "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KASUGAI Canvas" "InstallLocation" "$INSTDIR"

  WriteRegStr HKCU "Software\Classes\.kasc" "" "KASUGAI.Canvas"
  WriteRegStr HKCU "Software\Classes\KASUGAI.Canvas" "" "KASUGAI Canvas ${U+30D7}${U+30ED}${U+30B8}${U+30A7}${U+30AF}${U+30C8}"
  WriteRegStr HKCU "Software\Classes\KASUGAI.Canvas\DefaultIcon" "" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKCU "Software\Classes\KASUGAI.Canvas\shell\open\command" "" '"$INSTDIR\${APP_EXE}" "--open-browser" "%1"'
  ; Windows 8+ ファイルの関連付け反映
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)r'

  ; ブラウザ連携: ホスト版(CDN)ページ→127.0.0.1 の Local Network Access を
  ; Chrome/Edge のポリシーで事前許可（HKCU・管理者権限不要）。
  ; アプリをブラウザ環境のブートストラップとして使うための初期設定。
  ; ブラウザ再起動後に有効
  StrCpy $0 "Software\Policies\Google\Chrome\LocalNetworkAccessAllowedForUrls"
  Call WriteLnaAllow
  StrCpy $0 "Software\Policies\Microsoft\Edge\LocalNetworkAccessAllowedForUrls"
  Call WriteLnaAllow
SectionEnd

; $0=レジストリキー → ホスト版 origin を未登録なら空きスロットへ追加。
; 既存ポリシーエントリは温存する
Function WriteLnaAllow
  StrCpy $1 1
lna_scan:
  ReadRegStr $2 HKCU "$0" "$1"
  StrCmp $2 "https://yamamoto-ryuzo.github.io" lna_done
  StrCmp $2 "" lna_write
  IntOp $1 $1 + 1
  IntCmp $1 99 lna_done lna_scan
lna_write:
  WriteRegStr HKCU "$0" "$1" "https://yamamoto-ryuzo.github.io"
lna_done:
FunctionEnd

Function CreateDesktopShortcut
  CreateShortcut "$DESKTOP\kasugai_canvas.lnk" "$INSTDIR\${APP_EXE}" "--open-browser"
FunctionEnd

Section "Uninstall"
  Delete "$DESKTOP\kasugai_canvas.lnk"
  Delete "$SMPROGRAMS\KASUGAI Canvas\kasugai_canvas.lnk"
  RMDir "$SMPROGRAMS\KASUGAI Canvas"
  RMDir /r "$INSTDIR\web"
  RMDir /r "$INSTDIR\projects"
  Delete "$INSTDIR\${APP_EXE}"
  Delete "$INSTDIR\bridge-hub.exe"
  Delete "$INSTDIR\kasugai_canvas.update.json"
  Delete "$INSTDIR\kasugai_canvas.cloud.json"
  Delete "$INSTDIR\kasugai_canvas.projects.json"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KASUGAI Canvas"
  DeleteRegKey HKCU "Software\Classes\KASUGAI.Canvas"
  DeleteRegKey HKCU "Software\Classes\.kasc"
  ; インストール時に書いた LNA 許可（自前の origin 値のみ）を除去
  StrCpy $0 "Software\Policies\Google\Chrome\LocalNetworkAccessAllowedForUrls"
  Call un.RemoveLnaAllow
  StrCpy $0 "Software\Policies\Microsoft\Edge\LocalNetworkAccessAllowedForUrls"
  Call un.RemoveLnaAllow
SectionEnd

; $0=レジストリキー → 値がホスト版 origin と一致するエントリだけ削除
Function un.RemoveLnaAllow
  StrCpy $1 1
un_lna_scan:
  ReadRegStr $2 HKCU "$0" "$1"
  StrCmp $2 "" un_lna_done
  StrCmp $2 "https://yamamoto-ryuzo.github.io" 0 un_lna_next
    DeleteRegValue HKCU "$0" "$1"
  un_lna_next:
  IntOp $1 $1 + 1
  IntCmp $1 99 un_lna_done un_lna_scan
un_lna_done:
FunctionEnd
