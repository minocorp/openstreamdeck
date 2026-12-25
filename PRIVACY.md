# Privacy Policy

Effective December 23, 2026.

OpenStreamDeck is made by Mino ([minocorp.io](https://minocorp.io)). It turns an iPhone, iPad, or Android device into buttons for your own Mac or Windows PC. This policy covers the iPhone, iPad, Android, Mac, and Windows apps, and the website [openstreamdeck.com](https://openstreamdeck.com).

## What we collect

Nothing. OpenStreamDeck has no accounts, no analytics, no advertising and no third-party SDKs, and the apps send nothing to us. The website is covered [below](#website).

## What stays on your devices

- **iPhone and iPad:** the computers you paired with (their name, network address and certificate fingerprint) and your settings are kept in the app's storage. The access token for each computer is kept in the Keychain. Removing a computer in Settings deletes its details and its token.
- **Android:** the computers you paired with and your settings are kept in app-private storage (excluded from cloud backup and device transfer). Access tokens are encrypted with a key stored in the Android Keystore. Removing a computer in Settings deletes its details and its token.
- **Mac:** your buttons, profiles, images and the list of paired phones are kept in `~/Library/Application Support/OpenStreamDeck`.
- **Windows:** the same things are kept in `%APPDATA%\OpenStreamDeck`.

## Network

- The phone talks only to the computers you pair it with, over your local network, through an encrypted connection that is pinned to that computer's certificate. It reaches each computer by its Bonjour name or by the addresses in the pairing code.
- The Mac and Windows apps check GitHub for updates. That request includes your IP address and app version, as any web request does, and GitHub's privacy policy applies to it. The apps do not send any other information about your computer with it.

## Permissions

- **Camera:** used only to scan the pairing code shown on your computer. Images are not saved or sent anywhere.
- **Local network:** used to find and connect to your computer.
- **Accessibility and automation (Mac):** used only to run the actions you put on your buttons, such as pressing a shortcut or controlling another app.

## Website

- The website sets no cookies and has no analytics. Cloudflare serves it, so Cloudflare handles your IP address as any web host does, and [its privacy policy](https://www.cloudflare.com/privacypolicy/) applies. We use the address only to limit how many requests it can make in a minute.
- The website's demo lets you scan a code and press the keys on the page from your phone. The keys shown on the page and the ones you press pass through our server on Cloudflare to get from one to the other. They are not saved, and the code stops working after an hour. The apps do not use this server.
- Shared deck links (`openstreamdeck.com/p?d=...`) carry the shared layout in the URL itself so the website can preview the deck and generate a link preview image on Cloudflare. Shell commands, local file paths, and custom pictures are excluded from shared links, and nothing is saved in a database.
- Download links lead to GitHub and the App Store, whose own privacy policies apply.

## Children

OpenStreamDeck collects no data from anyone, including children.

## Changes

If this policy changes, the new version will be posted here with a new date. The history of this file is public in this repository.

## Contact

Open an issue at [github.com/minocorp/openstreamdeck/issues](https://github.com/minocorp/openstreamdeck/issues) or write to contact@minocorp.io.
