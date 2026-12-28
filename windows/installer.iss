;  youtubeEdit 설치 파일. 관리자 권한 없이 내 계정에만 설치한다.
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{A9E2C5B4-3F17-4D68-8E0B-51C7D94F2A36}
AppName=youtubeEdit
AppVersion={#AppVersion}
AppPublisher=mnunu123
DefaultDirName={localappdata}\Programs\youtubeEdit
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename=youtubeEdit-Setup-{#AppVersion}
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\youtubeEdit.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=no

[Languages]
Name: "korean"; MessagesFile: "compiler:Languages\Korean.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"

[InstallDelete]
; 지난 버전에만 있던 파일이 섞이지 않게 비우고 새로 넣는다
Type: filesandordirs; Name: "{app}\app"

[Files]
Source: "..\dist\youtubeEdit\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\youtubeEdit"; Filename: "{app}\youtubeEdit.exe"
Name: "{userdesktop}\youtubeEdit"; Filename: "{app}\youtubeEdit.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\youtubeEdit.exe"; Description: "{cm:LaunchProgram,youtubeEdit}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{app}\youtubeEdit.exe"; Parameters: "--quit"; RunOnceId: "Quit"

[Code]
// 새 버전을 덮어쓰기 전에, 켜져 있는 프로그램을 먼저 끈다
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  if FileExists(ExpandConstant('{app}\youtubeEdit.exe')) then
    Exec(ExpandConstant('{app}\youtubeEdit.exe'), '--quit', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
end;
