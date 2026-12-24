; Build with installer/build.ps1, which passes Version and Artefacts.
#ifndef Version
  #error Run installer/build.ps1
#endif

[Setup]
; Same id as v1.0.0, so that Setup upgrades it in place.
AppId={{8D6B4A2E-1B9C-4E7A-9F3D-2C5E7B11A011}
AppName=Vizual11
AppVersion={#Version}
AppPublisher=Vizual11
DefaultDirName={autopf}\Vizual11
DisableProgramGroupPage=yes
DisableDirPage=auto
LicenseFile=..\LICENSE
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\Vizual11.exe
OutputBaseFilename=Vizual11-{#Version}-Windows-Setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; "Just me" by default, so Windows does not ask for an administrator. Some DAWs only scan the shared VST3 folder,
; so the other choice stays. An existing installation keeps the choice it was made with.
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog commandline
CloseApplications=yes
VersionInfoVersion={#Version}
VersionInfoProductName=Vizual11
VersionInfoDescription=Vizual11 Setup

[Messages]
PrivilegesRequiredOverrideInstruction=Who is Vizual11 for?
PrivilegesRequiredOverrideText1=Just you needs no administrator password.%n%nChoose all users if your DAW does not find the plugin. Some only look in the shared plugin folder.
PrivilegesRequiredOverrideText2=Just you needs no administrator password.%n%nChoose all users if your DAW does not find the plugin. Some only look in the shared plugin folder.

[Types]
Name: full; Description: "App and plugin"
Name: custom; Description: "Choose"; Flags: iscustom

[Components]
Name: vst3; Description: "VST3 plugin for your DAW"; Types: full
Name: app; Description: "Standalone app"; Types: full

[Tasks]
Name: desktop; Description: "Create a desktop shortcut"; Components: app; Flags: unchecked
Name: ffmpeg; Description: "Download and install FFmpeg, needed to save videos (about 200 MB; accepts its licence)"; Check: FFmpegMissing

[Files]
Source: "{#Artefacts}\Standalone\Vizual11.exe"; DestDir: "{app}"; Components: app; Flags: ignoreversion
Source: "{#Artefacts}\VST3\Vizual11.vst3\*"; DestDir: "{autocf64}\VST3\Vizual11.vst3"; Components: vst3; Flags: ignoreversion recursesubdirs
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\THIRD-PARTY.txt"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Vizual11"; Filename: "{app}\Vizual11.exe"; Components: app
Name: "{autodesktop}\Vizual11"; Filename: "{app}\Vizual11.exe"; Tasks: desktop

[Run]
; winget installs per user, so run it as the person who started Setup, not as administrator.
Filename: "{cmd}"; Parameters: "/c winget install --id Gyan.FFmpeg --exact --source winget --accept-package-agreements --accept-source-agreements"; StatusMsg: "Installing FFmpeg..."; Tasks: ffmpeg; Flags: runasoriginaluser
Filename: "{app}\Vizual11.exe"; Description: "Open Vizual11"; Components: app; Flags: nowait postinstall skipifsilent

[Code]
function FFmpegMissing: Boolean;
var
  Find: TFindRec;
begin
  Result := FileSearch('ffmpeg.exe', GetEnv('PATH')) = '';
  if FindFirst(ExpandConstant('{%LOCALAPPDATA}\Microsoft\WinGet\Packages\Gyan.FFmpeg*'), Find) then
  begin
    FindClose(Find);
    Result := False;
  end;
end;

function HasWebView2: Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(HKLM32, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version)
    or RegQueryStringValue(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version);
end;

procedure CurStepChanged(Step: TSetupStep);
var
  Code: Integer;
begin
  if (Step = ssPostInstall) and not HasWebView2 and not WizardSilent then
    if MsgBox('Vizual11 also needs the Microsoft Edge WebView2 Runtime, which is missing on this PC. Open its download page?', mbConfirmation, MB_YESNO) = IDYES then
      ShellExec('open', 'https://developer.microsoft.com/microsoft-edge/webview2/', '', '', SW_SHOW, ewNoWait, Code);
end;
