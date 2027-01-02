// macOS platform adapter. Type-checked for Apple chips from Windows; it has never been linked or run on a Mac.
use super::PlatformSnapshot;
use crate::feel::Raw;
use std::path::Path;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{LogicalPosition, LogicalSize, WebviewWindow};

static OVERLAY: OnceLock<WebviewWindow> = OnceLock::new();

pub fn attach_overlay(win: &WebviewWindow) {
    let _ = win.set_visible_on_all_workspaces(true);
    let _ = OVERLAY.set(win.clone());
}

/// "Reduce motion" from System Settings, asked again every 30 seconds.
fn reduce_motion() -> bool {
    static LAST: Mutex<Option<(Instant, bool)>> = Mutex::new(None);
    let mut last = LAST.lock().unwrap();
    if let Some((at, v)) = *last {
        if at.elapsed() < Duration::from_secs(30) {
            return v;
        }
    }
    let v = Command::new("defaults")
        .args(["read", "com.apple.universalaccess", "reduceMotion"])
        .output()
        .map(|o| o.stdout.starts_with(b"1"))
        .unwrap_or(false);
    *last = Some((Instant::now(), v));
    v
}

#[repr(C)]
#[derive(Copy, Clone)]
struct CGPoint {
    x: f64,
    y: f64,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct CGSize {
    width: f64,
    height: f64,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct CGRect {
    origin: CGPoint,
    size: CGSize,
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventCreate(source: *const std::ffi::c_void) -> *const std::ffi::c_void;
    fn CGEventGetLocation(event: *const std::ffi::c_void) -> CGPoint;
    fn CGEventSourceButtonState(state_id: u32, button: u32) -> bool;
    fn CGEventSourceSecondsSinceLastEventType(state_id: u32, event_type: u32) -> f64;
    fn CGEventSourceCounterForEventType(state_id: u32, event_type: u32) -> u32;
    fn CGMainDisplayID() -> u32;
    fn CGGetDisplaysWithPoint(point: CGPoint, max: u32, displays: *mut u32, count: *mut u32) -> i32;
    fn CGDisplayBounds(display: u32) -> CGRect;
    fn CGGetActiveDisplayList(max: u32, displays: *mut u32, count: *mut u32) -> i32;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(cf: *const std::ffi::c_void);
}

const K_CG_EVENT_SOURCE_STATE_HID_SYSTEM_STATE: u32 = 1;
const K_CG_LEFT_MOUSE_BUTTON: u32 = 0;
const K_CG_EVENT_KEY_DOWN: u32 = 10;
const K_CG_EVENT_SCROLL_WHEEL: u32 = 22;

/// A Mac counts scroll events for anyone who asks, without a permission. It does not say which way, so every turn counts as down.
fn scrolled() -> f64 {
    static SEEN: Mutex<Option<(u32, f64)>> = Mutex::new(None);
    let n = unsafe { CGEventSourceCounterForEventType(K_CG_EVENT_SOURCE_STATE_HID_SYSTEM_STATE, K_CG_EVENT_SCROLL_WHEEL) };
    let mut seen = SEEN.lock().unwrap();
    let (was, total) = seen.unwrap_or((n, 0.0));
    let total = total + n.wrapping_sub(was).min(40) as f64 * 24.0;
    *seen = Some((n, total));
    total
}

fn ask(program: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(program).args(args).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Reads the numbers the animal reacts to. A Mac does not tell a program whether something is playing, so that stays unknown.
#[derive(Default)]
pub struct Feeler {}

impl Feeler {
    pub const EVERY_MS: u64 = 2000;

    pub fn read(&mut self, all: bool) -> Raw {
        let mut raw = Raw::default();
        if let Some(t) = ask("osascript", &["-e", "set s to get volume settings", "-e", "if output muted of s then return 0", "-e", "return output volume of s"]) {
            raw.volume = t.trim().parse::<f32>().ok().map(|v| (v / 100.0).clamp(0.0, 1.0));
        }
        if !all {
            return raw;
        }
        // "{ 1.52 1.60 1.71 }": how many programs wanted a processor in the last minute.
        if let Some(t) = ask("sysctl", &["-n", "vm.loadavg"]) {
            let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4) as f32;
            raw.cpu = t.split_whitespace().nth(1).and_then(|v| v.parse::<f32>().ok()).map(|v| (v / cores).clamp(0.0, 1.0));
        }
        if let Some(t) = ask("pmset", &["-g", "batt"]) {
            raw.battery = t.split_whitespace().find_map(|w| w.trim_end_matches(';').strip_suffix('%')?.parse::<f32>().ok()).map(|v| (v / 100.0).clamp(0.0, 1.0));
            raw.charging = t.contains("AC Power");
        }
        raw
    }
}

/// Seconds since a key, the mouse or the wheel was last used. Which one is not asked.
pub fn still_for() -> f64 {
    const ANY_INPUT: u32 = u32::MAX;
    unsafe { CGEventSourceSecondsSinceLastEventType(K_CG_EVENT_SOURCE_STATE_HID_SYSTEM_STATE, ANY_INPUT) }.max(0.0)
}

pub fn poll_snapshot(_overlay_hwnd: isize) -> PlatformSnapshot {
    let mut snap = PlatformSnapshot::default();
    unsafe {
        let ev = CGEventCreate(std::ptr::null());
        if !ev.is_null() {
            let pt = CGEventGetLocation(ev);
            CFRelease(ev);
            snap.pointer_x = pt.x;
            snap.pointer_y = pt.y;
            snap.pointer_ok = true;
        }
        snap.button_down =
            CGEventSourceButtonState(K_CG_EVENT_SOURCE_STATE_HID_SYSTEM_STATE, K_CG_LEFT_MOUSE_BUTTON);

        // Idle time comparison only; never reads any key code or character.
        let since_key = CGEventSourceSecondsSinceLastEventType(
            K_CG_EVENT_SOURCE_STATE_HID_SYSTEM_STATE,
            K_CG_EVENT_KEY_DOWN,
        );
        snap.likely_typing = since_key >= 0.0 && since_key < 1.8;

        // The screen the pointer is on, so the animal can follow it to a second one.
        let (mut display, mut count) = (CGMainDisplayID(), 0u32);
        let at = CGPoint { x: snap.pointer_x, y: snap.pointer_y };
        if CGGetDisplaysWithPoint(at, 1, &mut display, &mut count) != 0 || count == 0 {
            display = CGMainDisplayID();
        }
        let mut screens = 0u32;
        if CGGetActiveDisplayList(0, std::ptr::null_mut(), &mut screens) == 0 {
            snap.screens = screens.max(1);
        }
        let bounds = CGDisplayBounds(display);
        snap.mon_x = bounds.origin.x;
        snap.mon_y = bounds.origin.y;
        snap.mon_w = bounds.size.width.max(1.0);
        snap.mon_h = bounds.size.height.max(1.0);
        snap.work_x = snap.mon_x;
        snap.work_y = snap.mon_y;
        snap.work_w = snap.mon_w;
        snap.work_h = (snap.mon_h - 48.0).max(1.0);
        snap.dpi_scale = 1.0;
    }
    snap.reduce_motion = reduce_motion();
    snap.scroll = scrolled();

    snap
}

pub fn apply_overlay_styles(hwnd: isize, show_in_screenshots: bool) {
    if let Some(w) = OVERLAY.get() {
        let _ = w.set_always_on_top(true);
        let _ = w.set_ignore_cursor_events(true);
    }
    set_capture_visibility(hwnd, show_in_screenshots);
}

pub fn set_capture_visibility(_hwnd: isize, show_in_screenshots: bool) {
    if let Some(w) = OVERLAY.get() {
        let _ = w.set_content_protected(!show_in_screenshots);
    }
}

/// Pointer and screens are given in points on macOS, and so is the window.
pub fn move_overlay_physical(_hwnd: isize, x: i32, y: i32, w: i32, h: i32) {
    if let Some(o) = OVERLAY.get() {
        let _ = o.set_size(LogicalSize::new(w.max(1) as f64, h.max(1) as f64));
        let _ = o.set_position(LogicalPosition::new(x as f64, y as f64));
    }
}

pub fn offscreen_origin() -> (i32, i32) {
    (-12000, -12000)
}

pub fn show_window_offscreen(_hwnd: isize, _x: i32, _y: i32, _w: i32, _h: i32) {}

fn launch_agent_path() -> Option<std::path::PathBuf> {
    let home = std::env::var_os("HOME")?;
    Some(
        Path::new(&home)
            .join("Library")
            .join("LaunchAgents")
            .join("app.smudgel.desktop.plist"),
    )
}

pub fn set_autostart(enabled: bool, exe_path: &Path) -> Result<(), String> {
    let plist = launch_agent_path().ok_or_else(|| "HOME not set".to_string())?;
    if enabled {
        if let Some(parent) = plist.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let body = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\"><dict>\n<key>Label</key><string>app.smudgel.desktop</string>\n<key>ProgramArguments</key><array><string>{}</string><string>--no-main</string></array>\n<key>RunAtLoad</key><true/>\n</dict></plist>\n",
            exe_path.display()
        );
        std::fs::write(&plist, body).map_err(|e| e.to_string())?;
    } else if plist.exists() {
        let _ = std::fs::remove_file(&plist);
    }
    Ok(())
}

pub fn get_autostart() -> bool {
    launch_agent_path().map(|p| p.exists()).unwrap_or(false)
}

pub fn open_url_in_browser(url: &str) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Refused non-http URL".to_string());
    }
    Command::new("open")
        .arg(url)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn open_folder(path: &Path) -> Result<(), String> {
    Command::new("open").arg(path).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// macOS has no such page: an app is removed by moving it to the bin.
pub fn open_uninstall_page() -> Result<(), String> {
    Err("use the package manager".to_string())
}

pub fn wait_for_exit(pid: u32, most: std::time::Duration) {
    let end = std::time::Instant::now() + most;
    while std::time::Instant::now() < end && Command::new("kill").args(["-0", &pid.to_string()]).status().is_ok_and(|s| s.success()) {
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}
