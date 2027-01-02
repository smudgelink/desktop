kill -9 $A; pkill -9 -f WebKit; sleep 1
P=/root/pkg; rm -rf $P; mkdir -p $P/DEBIAN $P/usr/bin $P/usr/share/applications $P/usr/share/mime/packages $P/usr/share/icons/hicolor/128x128/apps
cp smudgel $P/usr/bin/smudgel; chmod 755 $P/usr/bin/smudgel; curl -s http://10.0.2.2:9477/icon.png -o $P/usr/share/icons/hicolor/128x128/apps/smudgel.png
printf 'Package: smudgel\nVersion: 0.1.0\nArchitecture: amd64\nMaintainer: Smudgel <noreply@smudgel.invalid>\nSection: games\nPriority: optional\nInstalled-Size: %s\nDepends: libwebkit2gtk-4.1-0, libgtk-3-0, libayatana-appindicator3-1, libx11-6, libxrandr2, libxi6, libxfixes3, libxss1\nRecommends: fonts-noto-cjk\nDescription: A desktop animal that follows your pointer\n Needs an X11 session.\n' $(du -sk $P/usr | cut -f1) > $P/DEBIAN/control
printf '[Desktop Entry]\nType=Application\nName=Smudgel\nComment=A desktop animal that follows your pointer\nExec=smudgel %%f\nIcon=smudgel\nTerminal=false\nCategories=Game;Amusement;\nMimeType=application/x-smudgel;\n' > $P/usr/share/applications/app.smudgel.desktop
printf '<?xml version="1.0" encoding="UTF-8"?>\n<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info"><mime-type type="application/x-smudgel"><comment>Smudgel animal</comment><glob pattern="*.smudgel"/></mime-type></mime-info>\n' > $P/usr/share/mime/packages/smudgel.xml
dpkg-deb --root-owner-group -Zxz --build $P /root/smudgel_0.1.0_amd64.deb; up /root/smudgel_0.1.0_amd64.deb
apt-get install -y /root/smudgel_0.1.0_amd64.deb > /root/deb.txt 2>&1; say "deb install exit $?; $(dpkg -s smudgel | grep Status); $(which smudgel)"; up /root/deb.txt
xev -geometry 500x400+100+100 -event button > /root/xev.txt 2>&1 & X=$!; xdotool mousemove 350 300
/usr/bin/smudgel --data /root/live2 --no-main > /root/live.log 2>&1 & A=$!
sleep 45; for i in 1 2 3; do xdotool click 1; sleep 3; done; shot click-1
say "overlay $(xwininfo -root -tree | grep Overlay | tr -s ' '); clicks that reached the window below: $(grep -c '^ButtonPress' /root/xev.txt) of 3"
# exactly on the animal: find its black pixels by asking where it stands
xdotool mousemove 420 330; sleep 12; for d in -20 -40 -60; do xdotool mousemove_relative -- $d -10; xdotool click 1; sleep 2; done; shot click-2
say "after three more near the animal: $(grep -c '^ButtonPress' /root/xev.txt) of 6; alive $(kill -0 $A && echo yes || echo no)"
kill $X; up /root/live.log
