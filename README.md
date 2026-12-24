<div align="center">

<img src="apps/site/public/favicon.svg" alt="" width="88" height="88">

# OpenStreamDeck

Turn an iPhone, iPad or Android device into a deck of keys for your Mac or Windows PC. Free and open source, with no account.

[Try it in your browser](https://openstreamdeck.com) · [Download](#get-started) · [한국어](https://openstreamdeck.com/ko)

[![Latest release](https://img.shields.io/github/v/release/minocorp/openstreamdeck?label=desktop&color=1e6ef4)](https://github.com/minocorp/openstreamdeck/releases/latest)
[![CI](https://github.com/minocorp/openstreamdeck/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/minocorp/openstreamdeck/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/minocorp/openstreamdeck?color=18873a)](LICENSE)

<a href="https://openstreamdeck.com"><img src="assets/readme/hero.webp" alt="A phone lying on a desk, showing fifteen colorful keys such as Reply, Deploy, Play and Mute" width="880"></a>

</div>

## What it does

<p align="center">
<img src="assets/readme/follow.webp" alt="A phone with call keys next to a video call window" width="32%">
<img src="assets/readme/make.webp" alt="The editor window naming a new key while the phone shows it" width="32%">
<img src="assets/readme/grid.webp" alt="A phone with a grid of sixty-four small keys" width="32%">
</p>

- **Follows your apps.** Give an app its own profile, and the keys switch when you switch to it.
- **Yours to make.** Pick a key's action, name, color and icon on the computer. The phone changes as you go.
- **Any size.** From 2 to 8 keys a side. An iPhone turns to fit the shape.

A key can press a keyboard shortcut or a media key, turn the microphone off and on, open an app, a file or a website, type saved text, run a shell command or a Mac Shortcut, or open a folder with more keys. One key can also run several of these actions in a row.

## Get started

1. Install the app on **your computer** and on **your phone**.

   | Computer | Phone |
   | :-- | :-- |
   | [Mac](https://openstreamdeck.com/download/mac), macOS 13 or later | [iPhone and iPad](https://apps.apple.com/app/id6849752879), iOS 18 or later |
   | [Windows](https://openstreamdeck.com/download/windows), or [Windows on Arm](https://openstreamdeck.com/download/windows-arm) | [Android](https://openstreamdeck.com/download/android) (APK), Android 8 or later |

2. On the computer, choose **Connect Phone…** from the menu bar or system tray icon.
3. Scan the code with the phone, and press a key.

The Windows installer is not signed, so Windows may warn you about it: press **More info**, then **Run anyway**.

The desktop app updates itself.

## Private by design

Presses go from your phone to your computer over your own network, encrypted and pinned to your computer's certificate. There is no account, no analytics and no ads. The only call the desktop app makes on its own is to ask GitHub for updates. Read the [privacy policy](PRIVACY.md).

## Contribute

The desktop app is written in Rust with an editor in React, the iPhone and iPad app in SwiftUI, and the Android app in Kotlin with Jetpack Compose. [Contributing](CONTRIBUTING.md) shows how to build and test them, and [Issues](https://github.com/minocorp/openstreamdeck/issues) is the place for bugs and ideas.

## License

[Apache License 2.0](LICENSE). Copyright 2026 Mino. The license covers the code, not the OpenStreamDeck name and icon.

OpenStreamDeck is not affiliated with Elgato or Corsair.
