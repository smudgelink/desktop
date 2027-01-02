# Smudgel for the desktop

A small ink animal that walks beside your pointer, over everything else on the screen. Clicks go straight through it.

![The app on Windows](images/app-windows.png)

| System | State |
|---|---|
| Windows 10 and 11 | Installer and portable zip. Tested on Windows 10 |
| Linux, X11 | `.deb` for Ubuntu 22.04 or newer. Tested in an emulated machine only |
| macOS | Not released. The workflow builds a file, and nobody has run it yet |

The files are not signed yet, so Windows shows a warning. Check the SHA-256 in `SHA256SUMS.txt` before you open anything.

## What it reads

Where the pointer is and whether its left button is down, only to move the animal. It also checks whether an app fills the screen, and how long ago you last typed or moved. For its reactions it reads four numbers: the volume, how loud the speakers are being driven, how busy the processor is, and the battery. One switch turns that off. It never records sound, never reads what you type and never looks at your screen. It opens no connection to the internet: no account, no update check, no usage counts.

## What it does

Choose how it is drawn: flat ink, always from the side, or soft 3D with an ink outline, seen from a little above and turning to where it goes. It walks beside the pointer, keeps its own habits when you stop, and falls asleep on the taskbar. It dances when something plays, swells with the volume, sweats when the processor is busy and sips ink when the battery charges. Four toys are in the menu by the clock: a paper ball, a firefly, a thread and an inkpot. Throw the ball and it is carried back to your pointer. The same menu gives it salmon, a pillow, a cardboard box or a minute in the garden. A pillow or box stays where your pointer comes to rest, and the animal walks over to sleep there. You can also call a friend: your animal plays tag with it and brings it to your pointer, and on its card you stroke it, give it one of three things, or let it go. In the settings it can remind you to take a break after 30 to 90 minutes at the computer; that is off until you switch it on. You choose how soon it asks again, and it can think of your name while it waits; the name stays on your computer. Ten ready-made looks, a tuxedo among them, are in the window where you tune it.

On a Mac there is no paper ball, and because a Mac does not tell a program whether something is playing, it would not dance by itself there.

## Out of the way, and off again

Right-click the icon by the clock: **Rest while I work** sends the animal to the corner, **Quiet for 25 minutes** folds it into a paper tent until the time is up, **Hide animal** (Ctrl+Alt+H) puts it away. It hides by itself when an app fills the screen.

Uninstall it like any other program. Your animals stay behind on purpose; **Delete everything** in the settings removes them too.

## How it is made

On Windows and Linux the animal is drawn by the program itself: Rust, a small script interpreter for the engine, and a software painter. A web view is only used for the settings window, and closes with it.

## Build it

Node 24 or newer and Rust.

```sh
cd app
npm ci
npm run build
```

`npm run sync` copies the engine, fonts and words into the app and stops if a file differs from the tested one. `npm test` runs against the built program.

## Folders

| Folder | What is in it |
|---|---|
| `app/` | The app itself (Tauri 2) |
| `engine/` | A copy of the engine. Changes belong in the `engine` repository |
| `site/`, `config/` | Only the fonts, the mark and the words that the app shares with the website |

## Licence

MIT, see `LICENSE`.
