# Privacy Policy

Effective December 20, 2026.

OpenStreamDeck is made by Mino ([minocorp.io](https://minocorp.io)). It turns an iPhone, iPad, or Android device into buttons for your own Mac. This policy covers the iPhone, iPad, Android, and Mac apps.

## What we collect

Nothing. OpenStreamDeck has no accounts, no analytics, no advertising and no third-party SDKs, and it sends nothing to us.

## What stays on your devices

- **iPhone and iPad:** the computers you paired with (their name, network address and certificate fingerprint) and your settings are kept in the app's storage. The access token for each computer is kept in the Keychain. Removing a computer in Settings deletes its details and its token.
- **Android:** the computers you paired with and your settings are kept in app-private storage (excluded from cloud backup and device transfer). Access tokens are encrypted with a key stored in the Android Keystore. Removing a computer in Settings deletes its details and its token.
- **Mac:** your buttons, profiles, images and the list of paired phones are kept in `~/Library/Application Support/OpenStreamDeck`.

## Network

- The phone talks only to the Macs you pair it with, over your local network, through an encrypted connection that is pinned to that Mac's certificate. It reaches each Mac by its Bonjour name or by the addresses in the pairing code.
- The Mac app checks GitHub for updates. That request includes your IP address and app version, as any web request does, and GitHub's privacy policy applies to it. The app does not send any information about your Mac with it.

## Permissions

- **Camera:** used only to scan the pairing code shown on your Mac. Images are not saved or sent anywhere.
- **Local network:** used to find and connect to your Mac.
- **Accessibility and automation (Mac):** used only to run the actions you put on your buttons, such as pressing a shortcut or controlling another app.

## Children

OpenStreamDeck collects no data from anyone, including children.

## Changes

If this policy changes, the new version will be posted here with a new date. The history of this file is public in this repository.

## Contact

Open an issue at [github.com/minocorp/openstreamdeck/issues](https://github.com/minocorp/openstreamdeck/issues) or write to contact@minocorp.io.
