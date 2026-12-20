; Vizual11 Windows x64 Installer (Inno Setup 6)
; Builds Vizual11-Setup-1.0.0.exe containing VST3 plugin and Standalone app.

#define MyAppName "Vizual11"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "Vizual11 Audio"
#define MyAppExeName "Vizual11.exe"

[Setup]
AppId={{8D6B4A2E-1B9C-4E7A-9F3D-2C5E7B11A011}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
OutputDir=output
OutputBaseFilename=Vizual11-Setup-{#MyAppVersion}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Types]
Name: "full"; Description: "Full installation (VST3 + Standalone)"
Name: "vst3"; Description: "VST3 plugin only"
Name: "standalone"; Description: "Standalone desktop app only"
Name: "custom"; Description: "Custom installation"; Flags: iscustom

[Components]
Name: "vst3"; Description: "VST3 Plugin (64-bit) for DAWs"; Types: full vst3 custom
Name: "standalone"; Description: "Standalone Desktop App"; Types: full standalone custom

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut for Vizual11"; GroupDescription: "Additional shortcuts:"; Components: standalone; Flags: unchecked

#ifndef BuildDir
  #define BuildDir "..\build"
#endif

[Files]
Source: "{#BuildDir}\Vizual11_artefacts\Release\VST3\Vizual11.vst3\*"; DestDir: "{commoncf}\VST3\Vizual11.vst3"; Components: vst3; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#BuildDir}\Vizual11_artefacts\Release\Standalone\Vizual11.exe"; DestDir: "{app}"; Components: standalone; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Components: standalone
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon; Components: standalone

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Launch {#MyAppName}"; Components: standalone; Flags: nowait postinstall skipifsilent
