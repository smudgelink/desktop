# The Linux app from a Windows PC

No Linux, Docker or WSL needed. About 8 GB of free disk while it runs. Done on 29 December 2026.

## Build
In an empty work folder `W`, either outside the project or in the ignored `release/`:

1. `python -m pip install --target W/py ziglang cargo-zigbuild zstandard pkgconf pycdlib` and `rustup target add x86_64-unknown-linux-gnu`.
2. `python sysroot.py W/debs libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libx11-dev libxinerama-dev libxss-dev libxdo-dev` fetches the Ubuntu 22.04 development packages and checks their SHA-256. `python -I undeb.py W/debs W/sysroot W/py` unpacks them.
3. Set `CARGO_ZIGBUILD_ZIG_PATH` to `W/py/ziglang/zig.exe`, `CARGO_TARGET_DIR` to `W/target`, `PKG_CONFIG` to `pkgconf.cmd` in this folder and `PKGCONF_REAL` to `W/py/pkgconf/.bin/pkgconf.exe` (one X11 library writes the library folder into the program; the wrapper gives it the Linux one), `PKG_CONFIG_ALLOW_CROSS=1`, `PKG_CONFIG_SYSROOT_DIR` to `W/sysroot`, and `PKG_CONFIG_LIBDIR` to the `pkgconfig` folders under `usr/lib/x86_64-linux-gnu`, `usr/share` and `usr/lib` in it, separated by `;`.
4. `export CARGO_ENCODED_RUSTFLAGS="$(node app/scripts/build.mjs --flags)"` keeps this PC's user name out of the file. The drawing engine has C code in it, which needs the same: `export CFLAGS_x86_64_unknown_linux_gnu="$(node app/scripts/build.mjs --cflags)"`.
5. In `app/src-tauri`: `cargo-zigbuild zigbuild --release --features tauri/custom-protocol --target x86_64-unknown-linux-gnu.2.35`.
6. `node app/scripts/build.mjs --check <file>` must say `ok`.

## Test
A throwaway Ubuntu machine without a window. It never touches this PC's screen or pointer.

1. QEMU for Windows, unpacked with 7-Zip, and `ubuntu-22.04-minimal-cloudimg-amd64.img`. Check both checksums.
2. `python -I seed.py W/py seed.iso user-data`. Beside `ship.mjs` put `first.sh`, `accept.sh`, the program as `smudgel.gz`, Node for Linux as `node.tar.xz`, `app/accept` with `tools/accept-app.mjs` as `share.tgz`, and an empty folder `out`.
3. `node ship.mjs`, then QEMU with `-accel tcg,thread=multi -cpu max,la57=off -smp 4 -m 1800 -display none -nic user,model=virtio-net-pci`, a fresh overlay disk and `seed.iso`. Pictures and results arrive in `out`.
4. `accept.sh` does the rest: installs the package, then follows, sleeps, clicks through, throws the ball with the machine's own mouse, rests, runs without a compositor, and ends with the shared acceptance. Look at the pictures too. `live.sh`, `step-follow.sh` and `step-clicks.sh` belong to the older web-page version.

**If the settings window stays blank:** `GALLIUM_DRIVER=softpipe` is missing. The normal software graphics driver refuses the emulated processor. That is the test machine, not the app.
