#!/bin/sh
# Makes the Linux package from a finished program file. Run on Linux from the app folder:
#   sh ci/linux-deb.sh <path to the Smudgel program> <output folder>
# (On a real Linux machine `npm run build` also makes this and an AppImage.)
set -e
prog=$1; out=${2:-.}; here=$(cd "$(dirname "$0")/.." && pwd); ver=$(sed -n 's/^version *= *"\(.*\)"/\1/p' "$here/src-tauri/Cargo.toml" | head -1); P=$(mktemp -d)
mkdir -p "$P/DEBIAN" "$P/usr/bin" "$P/usr/share/applications" "$P/usr/share/mime/packages" "$P/usr/share/icons/hicolor/128x128/apps"; chmod 755 "$P"
install -m 755 "$prog" "$P/usr/bin/smudgel"; install -m 644 "$here/src-tauri/icons/128x128.png" "$P/usr/share/icons/hicolor/128x128/apps/smudgel.png"
cat > "$P/DEBIAN/control" <<C
Package: smudgel
Version: $ver
Architecture: amd64
Maintainer: Smudgel <noreply@smudgel.invalid>
Section: games
Priority: optional
Installed-Size: $(du -sk "$P/usr" | cut -f1)
Depends: libwebkit2gtk-4.1-0, libgtk-3-0, libayatana-appindicator3-1, libx11-6, libxfixes3, libxinerama1, libxss1
Recommends: fonts-noto-cjk
Description: A desktop animal that follows your pointer
 Needs an X11 session.
C
cat > "$P/usr/share/applications/app.smudgel.desktop" <<C
[Desktop Entry]
Type=Application
Name=Smudgel
Comment=A desktop animal that follows your pointer
Exec=smudgel %f
Icon=smudgel
Terminal=false
Categories=Game;Amusement;
MimeType=application/vnd.smudgel.pet+json;
C
cat > "$P/usr/share/mime/packages/smudgel.xml" <<C
<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info"><mime-type type="application/vnd.smudgel.pet+json"><comment>Smudgel animal</comment><glob pattern="*.smudgel"/></mime-type></mime-info>
C
dpkg-deb --root-owner-group -Zxz --build "$P" "$out/smudgel_${ver}_amd64.deb"; rm -rf "$P"
