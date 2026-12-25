#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef AppArch
  #define AppArch "x64"
#endif
#ifndef SourceExe
  #define SourceExe "..\target\x86_64-pc-windows-msvc\release\openstreamdeck.exe"
#endif

[Setup]
AppId={{8E9A3B4C-7C55-4E91-9A6B-1F53D40E9B2D}
AppName=OpenStreamDeck
AppVersion={#AppVersion}
AppPublisher=minocorp
AppPublisherURL=https://github.com/minocorp/openstreamdeck
AppSupportURL=https://github.com/minocorp/openstreamdeck/issues
DefaultDirName={localappdata}\Programs\OpenStreamDeck
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\target
OutputBaseFilename=OpenStreamDeck-{#AppVersion}-{#AppArch}-setup
SetupIconFile=OpenStreamDeck.ico
UninstallDisplayIcon={app}\OpenStreamDeck.exe
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
AppMutex=Local\ai.minocorp.openstreamdeck.running
CloseApplications=force
RestartApplications=no
#if AppArch == "arm64"
ArchitecturesAllowed=arm64
ArchitecturesInstallIn64BitMode=arm64
#else
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
#endif

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "korean"; MessagesFile: "compiler:Languages\Korean.isl"

[Files]
Source: "{#SourceExe}"; DestDir: "{app}"; DestName: "OpenStreamDeck.exe"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\OpenStreamDeck"; Filename: "{app}\OpenStreamDeck.exe"

[Registry]
; Clean up the login startup entry if the user enabled "Open at Login" before uninstalling.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: none; ValueName: "OpenStreamDeck"; Flags: uninsdeletevalue
; Register openstreamdeck:// custom URL scheme for 1-click preset and profile imports.
Root: HKCU; Subkey: "Software\Classes\openstreamdeck"; ValueType: string; ValueData: "URL:OpenStreamDeck Protocol"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\openstreamdeck"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKCU; Subkey: "Software\Classes\openstreamdeck\DefaultIcon"; ValueType: string; ValueData: """{app}\OpenStreamDeck.exe"",0"
Root: HKCU; Subkey: "Software\Classes\openstreamdeck\shell\open\command"; ValueType: string; ValueData: """{app}\OpenStreamDeck.exe"" ""%1"""
; Register .osdprofile file association.
Root: HKCU; Subkey: "Software\Classes\.osdprofile"; ValueType: string; ValueData: "OpenStreamDeck.Profile"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\OpenStreamDeck.Profile"; ValueType: string; ValueData: "OpenStreamDeck Profile"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\OpenStreamDeck.Profile\DefaultIcon"; ValueType: string; ValueData: """{app}\OpenStreamDeck.exe"",0"
Root: HKCU; Subkey: "Software\Classes\OpenStreamDeck.Profile\shell\open\command"; ValueType: string; ValueData: """{app}\OpenStreamDeck.exe"" ""%1"""
; Add OpenStreamDeck as an alternate handler for .streamDeckProfile without replacing the default app.
Root: HKCU; Subkey: "Software\Classes\.streamDeckProfile\OpenWithProgids"; ValueType: string; ValueName: "OpenStreamDeck.Profile"; ValueData: ""; Flags: uninsdeletevalue

[UninstallDelete]
; Clean up legacy WebView2 user-data folder if an earlier version created it next to the executable.
Type: filesandordirs; Name: "{app}\OpenStreamDeck.exe.WebView2"

[Run]
Filename: "{app}\OpenStreamDeck.exe"; Description: "{cm:LaunchProgram,OpenStreamDeck}"; Flags: nowait postinstall skipifsilent
; Relaunch automatically after a silent self-update.
Filename: "{app}\OpenStreamDeck.exe"; Flags: nowait skipifnotsilent
