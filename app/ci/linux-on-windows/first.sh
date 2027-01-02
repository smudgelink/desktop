(while sleep 6; do curl -s -T /root/run.log http://10.0.2.2:9477/run.log; done) &
echo 'Acquire::ForceIPv4 "true"; Acquire::Languages "none"; APT::Install-Recommends "false";' > /etc/apt/apt.conf.d/99fast
sed -i 's/^deb-src/#&/; /multiverse/d; /backports/d' /etc/apt/sources.list
up() { curl -s -T "$1" "http://10.0.2.2:9477/$(basename "$1")" >/dev/null; }
say() { echo "$(date +%T) $*" | tee -a /root/progress.txt; up /root/progress.txt; }
say "booted: $(. /etc/os-release; echo $PRETTY_NAME) $(uname -m)"
export DEBIAN_FRONTEND=noninteractive
echo 'force-unsafe-io' > /etc/dpkg/dpkg.cfg.d/fast; printf 'path-exclude=/usr/share/doc/*\npath-exclude=/usr/share/man/*\npath-exclude=/usr/share/locale/*\n' > /etc/dpkg/dpkg.cfg.d/slim
systemctl stop unattended-upgrades snapd 2>/dev/null; apt-get update
apt-get install -y -q --no-install-recommends xvfb openbox picom xdotool imagemagick x11-utils x11-xserver-utils dbus-x11 procps xz-utils libwebkit2gtk-4.1-0 libgtk-3-0 libayatana-appindicator3-1 librsvg2-2 fonts-dejavu-core
say "packages in"
cd /root; for f in share.tgz node.tar.xz smudgel.gz; do curl -s "http://10.0.2.2:9477/$f" -o $f; done
mkdir -p w node; tar xzf share.tgz -C w; tar xJf node.tar.xz -C node --strip-components=1; gunzip -c smudgel.gz > w/smudgel; chmod +x w/smudgel; export PATH=$PATH:/root/node/bin
say "node $(node -v); sha256 $(sha256sum w/smudgel | cut -c1-64)"
ldd w/smudgel | grep -i "not found" && say "MISSING LIBRARIES" || say "every library found"
curl -s http://10.0.2.2:9477/accept.sh -o accept.sh; bash accept.sh

