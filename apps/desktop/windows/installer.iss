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
Source: "..\target\THIRD_PARTY_NOTICES.txt"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\OpenStreamDeck"; Filename: "{app}\OpenStreamDeck.exe"

[Registry]
; Clean up the login startup entry if the user enabled "Open at Login" before uninstalling.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: none; ValueName: "OpenStreamDeck"; Flags: uninsdeletevalue

[Run]
Filename: "{app}\OpenStreamDeck.exe"; Description: "{cm:LaunchProgram,OpenStreamDeck}"; Flags: nowait postinstall skipifsilent
; Relaunch automatically after a silent self-update.
Filename: "{app}\OpenStreamDeck.exe"; Flags: nowait skipifnotsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/f /im OpenStreamDeck.exe"; Flags: runhidden; RunOnceId: "Quit"
