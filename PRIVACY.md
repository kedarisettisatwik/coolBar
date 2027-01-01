# Privacy

CoolBar has no account, no tracking and no automatic update check, and nothing goes over the internet. Only one thing uses your network, and only when you turn it on: **Connect phone**.

While Connect phone is on, CoolBar serves a small page on your own network. A phone gets in only with the code on your screen and after you press Allow. Files and texts go straight between the phone and the PC. They are not encrypted on the way, so use a network you trust. It is off when CoolBar starts.

 The buttons "New version" and "Report" in the settings open a GitHub page in your browser; nothing is sent with it.

What CoolBar keeps, only on your PC:

- **Your settings, notes and pinned texts**, in `%APPDATA%\CoolBar\state.json`.
- **The file box: copies of files you drop there, screenshots taken with CoolBar, and files from your phone**, in `%APPDATA%\CoolBar\Files`, until you remove them.
- **Copies of pictures and videos you add as wallpaper**, in `%APPDATA%\CoolBar\Wallpapers`, until you remove them.
- **A short log of starts and errors**, in `%APPDATA%\CoolBar\log.txt`. It is only shared if you send it to someone.
- **Copied text, and texts from your phone,** are held in memory and forgotten when CoolBar closes. Only text you pin is saved.

Uninstalling removes the program but leaves the `%APPDATA%\CoolBar` folder, so notes and files are not lost by accident. Delete the folder to remove them too.
