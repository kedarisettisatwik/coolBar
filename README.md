<img src="docs/img/icon.png" width="72" alt="">

# CoolBar

A small app for Windows 10 and 11 that sits on your taskbar, next to your other apps:

- **On the taskbar**: a timer that shows the time while it runs, your copied texts, screenshots, a file box, notes and a calculator. You choose which.
- **Phone**: send files and texts both ways between your phone and your PC over your own Wi-Fi. Nothing to install on the phone.
- **Desktop**: your own picture or MP4 video as the wallpaper, and folder and app icons with a tidy paper look.

**[Download it for Windows 10 and 11](https://github.com/kedarisettisatwik/coolBar/releases/latest/download/CoolBar-Setup.exe)** (64-bit).

![CoolBar: connect a phone](docs/img/new-connect.webp)

## Install

1. Run `CoolBar-Setup.exe`. No administrator is needed.
2. Releases are not signed yet, so Windows may show a blue warning. Choose **More info**, then **Run anyway**.
3. A welcome screen asks what should change. Until you press **Start CoolBar**, nothing on your PC is different.

## What it changes, and how to go back

| Change | How to go back |
| --- | --- |
| Shows small icons over the free space of the taskbar. The taskbar itself is not changed | Right-click the CoolBar icon, then **Close CoolBar** |
| Folder icons, through a hidden `desktop.ini` in each desktop folder | Turn off **Paper folders** |
| Icons of the app shortcuts on the desktop | Choose the **Original** look |
| Shows your own picture or video over the Windows wallpaper, only if you add one | Choose **Windows wallpaper** in the settings. Your wallpaper itself is never changed |
| Size of the desktop icons and the shortcut arrows, only if you ask | The same switch, or uninstall |

Uninstalling, in Windows settings under Apps, puts all of it back.

## Build it yourself

Windows with [Node.js](https://nodejs.org) 22 or newer:

```
npm install
npm run dist
```

The installer appears in `dist`. `npm start` runs the app without installing.

- `src/`: the strip on the taskbar, the small window above it, the app window and the welcome screen (Electron)
- `src/phone.js` and `src/phone/`: the connection with the phone, and the page it opens. `npm test` checks it.
- `src/wallpaper.js`: the wallpaper, in a process of its own so that the app never depends on it
- `helper/Helper.cs`: the only part that talks to Windows itself
- `site/` and `docs/`: the website

## Code signing policy

Releases are not signed yet. Every release is built from this repository by [GitHub Actions](.github/workflows/release.yml), never on a private computer.

- Committer, reviewer and approver: [kedarisettisatwik](https://github.com/kedarisettisatwik)
- Privacy policy: [no information goes to other networked systems unless you ask for it](PRIVACY.md)

## Licence

[MIT](LICENSE). Other open-source parts are listed in [THIRD-PARTY.md](THIRD-PARTY.md). Windows is a trademark of Microsoft. CoolBar is not made or approved by Microsoft.
