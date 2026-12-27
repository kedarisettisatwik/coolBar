<img src="docs/img/icon.png" width="72" alt="">

# CoolBar

One small bar instead of the Windows taskbar, with your apps, copied text, files, notes, a timer and a calculator in it. It can also give your desktop folders and app icons a tidy paper look, and play your own picture or MP4 video as the wallpaper.

**[Try it in your browser](https://kedarisettisatwik.github.io/coolBar/)** or **[download it for Windows 10 and 11](https://github.com/kedarisettisatwik/coolBar/releases/latest/download/CoolBar-Setup.exe)** (64-bit).

![CoolBar at the bottom of the screen](docs/img/share.jpg)

## Install

1. Run `CoolBar-Setup.exe`. No administrator is needed.
2. Releases are not signed yet, so Windows may show a blue warning. Choose **More info**, then **Run anyway**.
3. A welcome screen asks what should change. Until you press **Start CoolBar**, nothing on your PC is different.

## What it changes, and how to go back

| Change | How to go back |
| --- | --- |
| Hides the Windows taskbar while it runs | Close CoolBar in its settings, or press Ctrl+Alt+Q |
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

- `src/`: the bar, the settings and the welcome screen (Electron)
- `src/wallpaper.js`: the wallpaper, in a process of its own so that the bar never depends on it
- `helper/Helper.cs`: the only part that talks to Windows itself
- `site/` and `docs/`: the website. `npm run build` puts the bar's own code into it.

## Code signing policy

Releases are not signed yet. Every release is built from this repository by [GitHub Actions](.github/workflows/release.yml), never on a private computer.

- Committer, reviewer and approver: [kedarisettisatwik](https://github.com/kedarisettisatwik)
- Privacy policy: [this program will not transfer any information to other networked systems](PRIVACY.md)

## Licence

[MIT](LICENSE). Other open-source parts are listed in [THIRD-PARTY.md](THIRD-PARTY.md). Windows is a trademark of Microsoft. CoolBar is not made or approved by Microsoft.
