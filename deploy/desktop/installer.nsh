!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!ifndef BUILD_UNINSTALLER
Var RuntimeMode
Var ModeSSH
Var ModeLocal
Var ModeLater

!macro customPageAfterChangeDir
  Page custom RuntimePage RuntimePageLeave
!macroend

Function RuntimePage
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 28u "选择任务运行方式。连接和密钥将在应用内设置。"
  Pop $0
  ${NSD_CreateRadioButton} 0 34u 100% 16u "通过 SSH 连接 Linux 服务（无需安装 WSL）"
  Pop $ModeSSH
  ${NSD_Check} $ModeSSH
  ${NSD_CreateRadioButton} 0 58u 100% 16u "在本机运行（稍后在应用内准备 WSL2）"
  Pop $ModeLocal
  ${NSD_CreateRadioButton} 0 82u 100% 16u "稍后设置，先查看示例"
  Pop $ModeLater
  nsDialogs::Show
FunctionEnd

Function RuntimePageLeave
  StrCpy $RuntimeMode "ssh"
  ${NSD_GetState} $ModeLocal $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $RuntimeMode "local"
  ${EndIf}
  ${NSD_GetState} $ModeLater $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $RuntimeMode "later"
  ${EndIf}
FunctionEnd

!macro customInstall
  WriteRegStr HKCU "Software\NCC\Tianpeng" "InstallMode" "$RuntimeMode"
!macroend
!endif
