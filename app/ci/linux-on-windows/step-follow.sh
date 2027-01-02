kill -9 $A; pkill -9 -f WebKit; sleep 2; xrandr 2>/dev/null | head -2; xdotool mousemove 500 700
./smudgel --data $D --no-main --overlay-mode small > /root/live.log 2>&1 & A=$!
sleep 30; shot go-1; xdotool mousemove 150 200; sleep 28; shot go-2; xdotool mousemove 1150 600; sleep 28; shot go-3; xdotool mousemove 1150 200; xdotool click 1; sleep 12; shot go-4; up /root/live.log
say "under pointer: $(xdotool getmouselocation | tr '\n' ' ')"; say "overlay: $(xwininfo -root -tree | grep Overlay | tr -s ' ')"
