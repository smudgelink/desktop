# Installing Smudgel on Windows

This desktop app is not code signed. Because it has no paid Microsoft certificate, Windows will show a warning before opening it.

This guide tells you how to check the download first and what the warning says.

## 1. Check SHA-256 first

Only download Smudgel from the official download page. Compare the file checksum with `SHA256SUMS.txt` before you open it.

Open PowerShell in the download folder and run:

```powershell
Get-FileHash .\Smudgel_0.1.0_x64-setup.exe -Algorithm SHA256
Get-FileHash .\Smudgel_0.1.0_portable.zip -Algorithm SHA256
```

Every letter and digit must match `SHA256SUMS.txt`. If it does not match, delete the file and do not run it.

## 2. Install or run portable

**Installer (recommended):** Run `Smudgel_0.1.0_x64-setup.exe`. It installs for your user account only and needs no administrator rights.

**Portable:** Extract both files from `Smudgel_0.1.0_portable.zip` into the same folder, keeping `WebView2Loader.dll` beside `Smudgel.exe`. Run `Smudgel.exe`.

## 3. Windows SmartScreen warning

When you open an unsigned file, Windows SmartScreen shows a blue box:

> **Windows protected your PC**
> Microsoft Defender SmartScreen prevented an unrecognized app from starting. Running this app might put your PC at risk.

If the SHA-256 checksum matched:

1. Click **More info**.
2. Confirm the file name matches the file you checked.
3. Click **Run anyway**.

## 4. Your animal in the app

On the website, open **Take home** and press **Save pet file**. After installing, double-click that `.smudgel` file: your animal walks onto the desktop. You can also drag the file onto the app's window.

## 5. Out of the way while you work

Right-click the animal's icon by the clock.

- **Rest while I work**: it lies down in the corner of the screen and stays there.
- **Hide animal**, or Ctrl+Alt+H: it is gone until you call it back.
- It hides by itself when an app fills the screen. Settings can also hide it while you type.

## 6. Taking it off again

1. Right-click the icon by the clock and choose **Quit**.
2. Open Windows Settings, then Apps, find Smudgel and press **Uninstall**. For the portable version, delete its folder instead.

Your saved animals stay behind on purpose, in `%APPDATA%\app.smudgel.desktop`. To remove them too, press **Delete everything** in the app's settings before you uninstall.

## Privacy

The app opens no connection to the internet: no account, no update check, no usage counts. It reads where your pointer is and whether its left button is down, only to move the animal. It also checks whether an app fills the screen, how long ago you last typed or moved, and the volume if sounds are on. It never reads what you type, never looks at your screen, and installs no keyboard hook.
