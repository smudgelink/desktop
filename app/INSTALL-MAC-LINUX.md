> Not for publication yet. A Linux package exists (`app/dist/linux/`) and has run in a test machine only. **No macOS file exists.**

# Installing Smudgel on macOS and Linux

This desktop app is not code signed. Because it has no paid developer certificate, your operating system will show a warning before opening it.

Compare the SHA-256 checksum against `SHA256SUMS.txt` before you run any file. If it does not match, delete the file and do not open it.

## macOS

Check the checksum in Terminal:

```bash
shasum -a 256 Smudgel*.dmg
```

When a build is downloaded without notarization, macOS shows:

> **"Smudgel" cannot be opened because the developer cannot be verified.**

If the SHA-256 checksum matched:

1. Drag `Smudgel.app` into **Applications**.
2. Open **System Settings**, then **Privacy & Security**.
3. Scroll down to the message about Smudgel and click **Open Anyway**.
4. Enter your Mac login password if asked, then click **Open**.

## Linux (X11 only)

For Ubuntu 22.04, Debian 12 and newer systems of the same family. Check the checksum in a terminal:

```bash
sha256sum smudgel_*_amd64.deb
```

1. Install: `sudo apt install ./smudgel_0.1.0_amd64.deb`. The dot and slash matter.
2. Open **Smudgel** from your app menu, or run `smudgel`.
3. To remove it: `sudo apt remove smudgel`.

**Pick an X11 session.** On the sign-in screen click the gear and choose the one with "Xorg" or "X11" in its name. Under Wayland an app cannot ask where the pointer is, so the animal cannot follow it.

The animal needs a desktop that can draw transparent windows. Most can by default; on a bare window manager run a compositor such as `picom`.
