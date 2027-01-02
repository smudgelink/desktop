// Linux platform adapter for X11 sessions. Libraries are opened at run time, so a missing one switches off a feature
// instead of stopping the app. Under Wayland an app cannot ask where the pointer is, so the app says so and stands still.
use super::PlatformSnapshot;
use crate::feel::Raw;
use std::ffi::{c_int, c_long, c_uchar, c_uint, c_ulong, CStr};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};
use x11_dl::{xinerama, xlib, xss};

fn is_wayland_session() -> bool {
    if let Ok(t) = std::env::var("XDG_SESSION_TYPE") {
        if t.eq_ignore_ascii_case("wayland") {
            return true;
        }
    }
    std::env::var_os("WAYLAND_DISPLAY").is_some() && std::env::var_os("DISPLAY").is_none()
}

/// One private connection to the X server per thread. Nothing here reads keys: only the pointer, the idle time and window state.
struct Screen {
    x: xlib::Xlib,
    heads: Option<xinerama::Xlib>,
    idle: Option<xss::Xss>,
    d: *mut xlib::Display,
    root: xlib::Window,
    active: xlib::Atom,
    state: xlib::Atom,
    full: xlib::Atom,
    area: xlib::Atom,
    calm: bool,
    calm_at: Option<Instant>,
    last_pointer: (i32, i32, bool),
    pointer_at: Instant,
}

/// A window can close between two questions about it. Xlib's own answer to that is to end the program.
unsafe extern "C" fn carry_on(_: *mut xlib::Display, _: *mut xlib::XErrorEvent) -> c_int {
    0
}

impl Screen {
    fn open() -> Option<Self> {
        let x = xlib::Xlib::open().ok()?;
        unsafe {
            let d = (x.XOpenDisplay)(std::ptr::null());
            if d.is_null() {
                return None;
            }
            (x.XSetErrorHandler)(Some(carry_on));
            let root = (x.XDefaultRootWindow)(d);
            let atom = |n: &CStr| (x.XInternAtom)(d, n.as_ptr(), xlib::False);
            let (active, state, full, area) = (
                atom(c"_NET_ACTIVE_WINDOW"),
                atom(c"_NET_WM_STATE"),
                atom(c"_NET_WM_STATE_FULLSCREEN"),
                atom(c"_NET_WORKAREA"),
            );
            Some(Self {
                heads: xinerama::Xlib::open().ok(),
                idle: xss::Xss::open().ok(),
                x,
                d,
                root,
                active,
                state,
                full,
                area,
                calm: false,
                calm_at: None,
                last_pointer: (i32::MIN, 0, false),
                pointer_at: Instant::now(),
            })
        }
    }

    /// Reads a property made of 32-bit items, which Xlib hands over as longs.
    unsafe fn longs(&self, w: xlib::Window, prop: xlib::Atom) -> Vec<c_ulong> {
        let (mut ty, mut fmt, mut n, mut left, mut p): (c_ulong, c_int, c_ulong, c_ulong, *mut c_uchar) =
            (0, 0, 0, 0, std::ptr::null_mut());
        let ok = (self.x.XGetWindowProperty)(
            self.d, w, prop, 0, 64 as c_long, xlib::False, xlib::AnyPropertyType as c_ulong,
            &mut ty, &mut fmt, &mut n, &mut left, &mut p,
        );
        let mut out = Vec::new();
        if ok == xlib::Success as c_int && !p.is_null() {
            if fmt == 32 {
                out = std::slice::from_raw_parts(p as *const c_ulong, n as usize).to_vec();
            }
            (self.x.XFree)(p as *mut _);
        }
        out
    }

    /// The screen the pointer is on, and how many there are.
    unsafe fn head_at(&self, px: i32, py: i32) -> ((i32, i32, i32, i32), u32) {
        let screen = (self.x.XDefaultScreen)(self.d);
        let all = (0, 0, (self.x.XDisplayWidth)(self.d, screen), (self.x.XDisplayHeight)(self.d, screen));
        let Some(h) = &self.heads else { return (all, 1) };
        let mut n: c_int = 0;
        let list = (h.XineramaQueryScreens)(self.d, &mut n);
        if list.is_null() {
            return (all, 1);
        }
        let heads = std::slice::from_raw_parts(list, n.max(0) as usize);
        let hit = heads
            .iter()
            .map(|s| (s.x_org as i32, s.y_org as i32, s.width as i32, s.height as i32))
            .find(|(x, y, w, h)| px >= *x && px < x + w && py >= *y && py < y + h);
        (self.x.XFree)(list as *mut _);
        (hit.unwrap_or(all), n.max(1) as u32)
    }

    /// How long nobody has touched anything.
    unsafe fn still(&self) -> Option<Duration> {
        let s = self.idle.as_ref()?;
        let info = (s.XScreenSaverAllocInfo)();
        if info.is_null() {
            return None;
        }
        let ok = (s.XScreenSaverQueryInfo)(self.d, self.root, info) != 0;
        let idle = Duration::from_millis((*info).idle as u64);
        (self.x.XFree)(info as *mut _);
        ok.then_some(idle)
    }

    unsafe fn read(&mut self, snap: &mut PlatformSnapshot) {
        let (mut r, mut c, mut x, mut y, mut wx, mut wy, mut mask): (c_ulong, c_ulong, c_int, c_int, c_int, c_int, c_uint) =
            (0, 0, 0, 0, 0, 0, 0);
        if (self.x.XQueryPointer)(self.d, self.root, &mut r, &mut c, &mut x, &mut y, &mut wx, &mut wy, &mut mask) != 0 {
            snap.pointer_x = x as f64;
            snap.pointer_y = y as f64;
            snap.pointer_ok = true;
            snap.button_down = mask & xlib::Button1Mask != 0;
            let now = (x, y, snap.button_down);
            if now != self.last_pointer {
                self.last_pointer = now;
                self.pointer_at = Instant::now();
            }
        }
        let ((mx, my, mw, mh), screens) = self.head_at(x, y);
        snap.screens = screens;
        (snap.mon_x, snap.mon_y, snap.mon_w, snap.mon_h) = (mx as f64, my as f64, mw as f64, mh as f64);
        (snap.work_x, snap.work_y, snap.work_w, snap.work_h) = (snap.mon_x, snap.mon_y, snap.mon_w, snap.mon_h);
        // The free area is given for all screens together: keep the part that lies on this one.
        if let [ax, ay, aw, ah, ..] = self.longs(self.root, self.area)[..] {
            let (l, t) = ((ax as f64).max(snap.mon_x), (ay as f64).max(snap.mon_y));
            let (e, b) = (((ax + aw) as f64).min(snap.mon_x + snap.mon_w), ((ay + ah) as f64).min(snap.mon_y + snap.mon_h));
            if e - l > 160.0 && b - t > 160.0 {
                (snap.work_x, snap.work_y, snap.work_w, snap.work_h) = (l, t, e - l, b - t);
            }
        }
        if let Some(&w) = self.longs(self.root, self.active).first() {
            snap.fullscreen_active = w != 0 && self.longs(w, self.state).contains(&self.full);
        }
        // Someone is typing when there was input a moment ago and it was not the pointer. Which key is never asked.
        if let Some(idle) = self.still() {
            snap.likely_typing = idle < Duration::from_millis(1200)
                && self.pointer_at.elapsed() > idle + Duration::from_millis(300);
        }
        if self.calm_at.map_or(true, |t| t.elapsed() > Duration::from_secs(30)) {
            self.calm_at = Some(Instant::now());
            self.calm = Command::new("gsettings")
                .args(["get", "org.gnome.desktop.interface", "enable-animations"])
                .output()
                .map(|o| o.stdout.starts_with(b"false"))
                .unwrap_or(false);
        }
        snap.reduce_motion = self.calm;
    }
}

fn pactl(args: &[&str]) -> Option<String> {
    let out = Command::new("pactl").env("LC_ALL", "C").args(args).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Reads the numbers the animal reacts to. Lives on a thread of its own.
#[derive(Default)]
pub struct Feeler {
    last: Option<(u64, u64)>,
    deaf: bool,
}

fn first_percent(text: &str) -> Option<f32> {
    text.split_whitespace().find_map(|tok| tok.strip_suffix('%')?.parse::<f32>().ok()).map(|v| (v / 100.0).clamp(0.0, 1.0))
}

/// Idle time and all time, from the first line of /proc/stat.
fn cpu_times(stat: &str) -> Option<(u64, u64)> {
    let n: Vec<u64> = stat.lines().next()?.strip_prefix("cpu ")?.split_whitespace().take(8).filter_map(|v| v.parse().ok()).collect();
    (n.len() >= 5).then(|| (n[3] + n[4], n.iter().sum()))
}

impl Feeler {
    pub const EVERY_MS: u64 = 1500;

    pub fn read(&mut self, all: bool) -> Raw {
        let mut raw = Raw::default();
        if !self.deaf {
            match pactl(&["get-sink-volume", "@DEFAULT_SINK@"]) {
                Some(text) => {
                    let muted = pactl(&["get-sink-mute", "@DEFAULT_SINK@"]).is_some_and(|t| t.contains("yes"));
                    raw.volume = first_percent(&text).map(|v| if muted { 0.0 } else { v });
                    // Linux says that something is playing, not how loud it is; the volume stands in for that.
                    if let Some(sinks) = all.then(|| pactl(&["list", "short", "sinks"])).flatten() {
                        raw.peak = Some(if sinks.contains("RUNNING") { raw.volume.unwrap_or(0.5).max(0.2) } else { 0.0 });
                    }
                }
                // No sound server here. It is not asked again.
                None => self.deaf = true,
            }
        }
        if !all {
            return raw;
        }
        if let Some((rest, sum)) = std::fs::read_to_string("/proc/stat").ok().and_then(|t| cpu_times(&t)) {
            if let Some((r, a)) = self.last {
                if sum > a {
                    raw.cpu = Some((1.0 - rest.saturating_sub(r) as f32 / (sum - a) as f32).clamp(0.0, 1.0));
                }
            }
            self.last = Some((rest, sum));
        }
        for dir in std::fs::read_dir("/sys/class/power_supply").into_iter().flatten().flatten() {
            let get = |f: &str| std::fs::read_to_string(dir.path().join(f)).unwrap_or_default().trim().to_string();
            // A mouse or a headset has a battery too, with the scope "Device".
            if get("type") == "Battery" && get("scope") != "Device" {
                if let Ok(v) = get("capacity").parse::<f32>() {
                    raw.battery = Some((v / 100.0).clamp(0.0, 1.0));
                    raw.charging = matches!(get("status").as_str(), "Charging" | "Full" | "Not charging");
                    break;
                }
            }
        }
        raw
    }
}

/// How much larger than usual the desktop draws, from the desktop's own font size setting.
fn scale() -> f64 {
    static SCALE: std::sync::OnceLock<f64> = std::sync::OnceLock::new();
    *SCALE.get_or_init(|| {
        let asked = std::env::var("GDK_SCALE").ok().and_then(|v| v.parse::<f64>().ok());
        let fonts = || {
            let out = Command::new("xrdb").arg("-query").output().ok()?;
            let text = String::from_utf8(out.stdout).ok()?;
            text.lines().find_map(|l| l.strip_prefix("Xft.dpi:")?.trim().parse::<f64>().ok()).map(|d| d / 96.0)
        };
        asked.or_else(fonts).unwrap_or(1.0).clamp(1.0, 4.0)
    })
}

thread_local! { static SCREEN: std::cell::RefCell<Option<Screen>> = const { std::cell::RefCell::new(None) }; }

/// Seconds since a key, the mouse or the wheel was last used. Which one is not asked. 0 when the system does not say.
pub fn still_for() -> f64 {
    SCREEN.with(|s| {
        let mut s = s.borrow_mut();
        if s.is_none() {
            *s = Screen::open();
        }
        s.as_ref().and_then(|s| unsafe { s.still() }).map_or(0.0, |d| d.as_secs_f64())
    })
}

pub fn poll_snapshot(_overlay_hwnd: isize) -> PlatformSnapshot {
    let mut snap = PlatformSnapshot::default();
    snap.wayland_unsupported = is_wayland_session();
    SCREEN.with(|s| {
        let mut s = s.borrow_mut();
        if s.is_none() {
            *s = Screen::open();
        }
        if let Some(s) = s.as_mut() {
            unsafe { s.read(&mut snap) };
        }
    });
    if snap.wayland_unsupported {
        // The screen size is right, but the pointer is only known over a few windows. Better none than a wrong one.
        snap.pointer_ok = false;
        snap.button_down = false;
        snap.likely_typing = false;
    }
    // X11 counts real pixels; the animal is drawn in scaled ones.
    snap.dpi_scale = scale();
    snap
}

pub fn offscreen_origin() -> (i32, i32) {
    (-12000, -12000)
}

pub fn show_window_offscreen(_hwnd: isize, _x: i32, _y: i32, _w: i32, _h: i32) {}

fn desktop_entry_path() -> Option<PathBuf> {
    let home = std::env::var_os("HOME")?;
    Some(Path::new(&home).join(".config").join("autostart").join("smudgel.desktop"))
}

pub fn set_autostart(enabled: bool, exe_path: &Path) -> Result<(), String> {
    let path = desktop_entry_path().ok_or_else(|| "HOME not set".to_string())?;
    if enabled {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        // An AppImage runs from a folder that is gone after a restart, so the file itself has to be named.
        let exe = std::env::var_os("APPIMAGE").map(PathBuf::from).unwrap_or_else(|| exe_path.to_path_buf());
        let quoted = exe.display().to_string().replace('\\', "\\\\").replace('"', "\\\"").replace('%', "%%");
        let body = format!("[Desktop Entry]\nType=Application\nName=Smudgel\nExec=\"{quoted}\" --no-main\nTerminal=false\n");
        std::fs::write(&path, body).map_err(|e| e.to_string())?;
    } else if path.exists() {
        let _ = std::fs::remove_file(&path);
    }
    Ok(())
}

pub fn get_autostart() -> bool {
    desktop_entry_path().map(|p| p.exists()).unwrap_or(false)
}

pub fn open_url_in_browser(url: &str) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Refused non-http URL".to_string());
    }
    Command::new("xdg-open").arg(url).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn open_folder(path: &Path) -> Result<(), String> {
    Command::new("xdg-open").arg(path).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Every distribution has its own place for this; the settings page names the command instead.
pub fn open_uninstall_page() -> Result<(), String> {
    Err("use the package manager".to_string())
}

pub fn wait_for_exit(pid: u32, most: std::time::Duration) {
    let end = std::time::Instant::now() + most;
    while std::time::Instant::now() < end && Command::new("kill").args(["-0", &pid.to_string()]).status().is_ok_and(|s| s.success()) {
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_texts_become_numbers() {
        assert_eq!(first_percent("Volume: front-left: 26214 /  40% / -23.88 dB"), Some(0.4));
        assert_eq!(cpu_times("cpu  10 0 10 70 10 0 0 0 0 0\ncpu0 1 2 3"), Some((80, 100)));
        assert_eq!(cpu_times("nonsense"), None);
    }
}
