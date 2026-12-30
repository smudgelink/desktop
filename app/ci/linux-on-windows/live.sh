cd /root/w; export DISPLAY=:7 HOME=/root XDG_RUNTIME_DIR=/tmp/xdg LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=softpipe; mkdir -p -m 700 $XDG_RUNTIME_DIR
up() { curl -s -T "$1" "http://10.0.2.2:9477/$(basename "$1")" >/dev/null; }
say() { echo "$(date +%T) $*" | tee -a /root/live.txt; up /root/live.txt; }
Xvfb :7 -screen 0 1280x800x24 +extension Composite +extension RANDR >/dev/null 2>&1 & sleep 4
eval "$(dbus-launch --sh-syntax)"; openbox >/dev/null 2>&1 & sleep 2; picom --backend xrender --config /dev/null >/root/picom.log 2>&1 & sleep 2
shot() { import -window root /root/$1.png && up /root/$1.png; }
xsetroot -solid '#6fb08c'; D=/root/live; mkdir -p $D; xdotool mousemove 640 300
./smudgel --data $D > /root/live.log 2>&1 & A=$!
sleep 40; say "alive $(kill -0 $A && echo yes || echo no)"; shot live-1
say "windows: $(xwininfo -root -tree | grep -i smudgel | tr -s ' ' | tr '\n' ';')"
W=$(xdotool search --name '^Smudgel$' | tail -1); say "main window $W"; for w in $(xdotool search --onlyvisible --name Smudgel); do say "$w $(xdotool getwindowname $w) $(xdotool getwindowgeometry $w | tr '\n' ' ')"; done
curl -s http://10.0.2.2:9477/more.sh -o more.sh; . ./more.sh; up /root/live.log; say end
