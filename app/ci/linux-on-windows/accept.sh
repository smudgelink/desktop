# The finished program on a real X11 desktop inside the test machine: package, following, clicks, the ball, cost, no compositor, then the shared acceptance.
cd /root/w; export DISPLAY=:7 SLOW=12 HOME=/root XDG_RUNTIME_DIR=/tmp/xdg LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=softpipe; mkdir -p -m 700 $XDG_RUNTIME_DIR
Xvfb :7 -screen 0 1280x800x24 +extension Composite +extension RANDR >/dev/null 2>&1 & sleep 4
eval "$(dbus-launch --sh-syntax)"; openbox >/dev/null 2>&1 & sleep 2; picom --backend xrender --config /dev/null >/root/picom.log 2>&1 & sleep 3
xsetroot -solid '#6fb08c'
up() { curl -s -T "$1" "http://10.0.2.2:9477/$(basename "$1")" >/dev/null; }
shot() { import -window root /root/$1.png && up /root/$1.png; }
say() { echo "$(date +%T) $*" | tee -a /root/progress.txt; up /root/progress.txt; }
set_() { mkdir -p $1; echo '{"startWithComputer":false,"autostartAsked":true,"sound":false,"hotkey":"Ctrl+Alt+H","hideInFullscreen":true,"hideWhileTyping":false,"showInScreenshots":true,"language":"en","activePetId":"ready:cat","lastAllowedPetId":"ready:cat","firstRunDone":true,"resting":'$2',"toy":"'$3'"}' > $1/settings.json; }
ticks() { awk '{print $14+$15}' /proc/$1/stat; }
sh app/ci/linux-deb.sh smudgel /root && up /root/smudgel_0.1.0_amd64.deb; apt-get install -y /root/smudgel_0.1.0_amd64.deb >/root/deb.txt 2>&1; say "package install exit $?, $(dpkg -s smudgel | grep Status), $(which smudgel)"; up /root/deb.txt
# 1. following, asleep, cost
xdotool mousemove 640 300; set_ /root/d1 false none; smudgel --data /root/d1 --no-main >/root/app1.log 2>&1 & A=$!; sleep 15; shot follow-1; xdotool mousemove 250 250; sleep 6; shot follow-2; xdotool mousemove 1000 600; sleep 6; shot follow-3
n=$(convert /root/follow-2.png -unique-colors -format %w info:); say "an animal can be seen: $([ "${n:-0}" -gt 20 ] && echo yes || echo NO), $n colours"
say "alive $(kill -0 $A && echo yes || echo no); private memory $(awk '/^Private/{s+=$2} END{print int(s/1024)}' /proc/$A/smaps_rollup) MB; processes $(pgrep -c smudgel) web $(pgrep -fc WebKit)"
sleep 40; t0=$(ticks $A); sleep 30; t1=$(ticks $A); say "asleep: $((t1-t0)) hundredths of a second of processor time in 30 s, on this emulated processor"; shot asleep
# 2. clicks go through the animal
xev -geometry 500x400+100+100 -event button >/root/xev.txt 2>&1 & X=$!; sleep 2; xdotool mousemove 350 300; sleep 8; for d in 0 30 60 90; do xdotool mousemove $((350+d)) 330; xdotool click 1; sleep 2; done; say "clicks that reached the window underneath: $(grep -c '^ButtonPress' /root/xev.txt) of 4"; shot clicks; kill $X $A; sleep 2; up /root/app1.log
# 3. the paper ball, with the machine's own mouse
xdotool mousemove 500 400; set_ /root/d2 false ball; smudgel --data /root/d2 --no-main >/root/app2.log 2>&1 & A=$!; sleep 20; shot ball-1
ball() { xwininfo -root -tree | grep -oE '[0-9]+x[0-9]+\+-?[0-9]+\+-?[0-9]+ +\+-?[0-9]+\+-?[0-9]+' | awk -F'[x+ ]+' '$1==$2 && $1>=36 && $1<=60 {print $5, $6, $1}' | tail -1; }
for try in 1 2 3; do set -- $(ball); [ -z "$1" ] && sleep 3 && continue; xdotool mousemove $(($1+$3/2)) $(($2+$3/2)) mousedown 1; sleep .6; for i in 1 2 3 4 5 6; do xdotool mousemove $((400+i*40)) $((500-i*40)); sleep .4; done; set -- $(ball); say "ball $1,$2 while the pointer is at 640,260"; [ -n "$1" ] && [ $1 -gt 560 ] && [ $2 -lt 330 ] && say "ball in the hand: yes" && shot ball-2 && xdotool mousemove 760 230 mouseup 1 && break; xdotool mouseup 1; sleep 3; done; sleep 3; say "ball after letting go: $(ball)"; shot ball-3; kill $A; up /root/app2.log
# 4. resting in the corner, then a desktop that cannot blend windows
xdotool mousemove 500 400; set_ /root/d3 true none; smudgel --data /root/d3 --no-main >/root/app3.log 2>&1 & A=$!; sleep 45; shot rest; kill $A; pkill picom; sleep 2
xdotool mousemove 500 400; smudgel --data /root/d1 --no-main >/root/app4.log 2>&1 & A=$!; sleep 15; shot plain; kill $A; up /root/app4.log; say "pictures done"
picom --backend xrender --config /dev/null >/root/picom.log 2>&1 & sleep 2
for p in parity bad kill; do timeout 1500 node tools/accept-app.mjs /root/w/smudgel $p > /root/accept-$p.txt 2>&1; say "$p exit $?: $(tail -3 /root/accept-$p.txt | tr '\n' ' ')"; up /root/accept-$p.txt; done; say END
