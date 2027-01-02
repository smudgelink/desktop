use super::PlatformSnapshot;
use crate::feel::Raw;
use std::ffi::c_void;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use windows_sys::core::GUID;
use windows_sys::Win32::Foundation::{FILETIME, POINT, RECT};
use windows_sys::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
use windows_sys::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
};
use windows_sys::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW,
    HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_SZ,
};
use windows_sys::Win32::System::SystemInformation::GetTickCount;
use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows_sys::Win32::System::Threading::GetSystemTimes;
use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, GetLastInputInfo, LASTINPUTINFO, VK_LBUTTON,
};
use windows_sys::Win32::UI::Shell::{
    SHQueryUserNotificationState, ShellExecuteW, QUNS_BUSY, QUNS_PRESENTATION_MODE,
    QUNS_RUNNING_D3D_FULL_SCREEN,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetCursorPos, GetForegroundWindow, GetSystemMetrics, GetWindowLongPtrW,
    GetWindowRect, SetWindowLongPtrW, SetWindowPos, ShowWindow,
    SystemParametersInfoW, GWL_EXSTYLE, HWND_BOTTOM, SM_CMONITORS, SM_CXVIRTUALSCREEN,
    SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SPI_GETCLIENTAREAANIMATION,
    SWP_FRAMECHANGED, SWP_NOACTIVATE, SW_SHOWNOACTIVATE, SW_SHOWNORMAL,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
};

/// The mouse wheel, so the animal can hang on while something scrolls.
/// Windows hands a copy of each mouse message to one hidden window. Only how far the wheel turned is kept. No hook, no keys, and not which window it was over.
mod wheel {
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};
    use std::sync::atomic::{AtomicI64, Ordering};
    use std::sync::Once;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DispatchMessageW, GetMessageW, SetTimer, HWND_MESSAGE, MSG, WM_INPUT, WM_TIMER,
    };

    #[repr(C)]
    struct Device {
        page: u16,
        usage: u16,
        flags: u32,
        target: *mut c_void,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Header {
        kind: u32,
        size: u32,
        device: *mut c_void,
        wparam: usize,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Mouse {
        header: Header,
        flags: u16,
        _pad: u16,
        button_flags: u16,
        button_data: u16,
        raw_buttons: u32,
        x: i32,
        y: i32,
        extra: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn RegisterRawInputDevices(devices: *const Device, count: u32, size: u32) -> i32;
        fn GetRawInputData(input: *mut c_void, command: u32, data: *mut c_void, size: *mut u32, header: u32) -> u32;
    }

    const RIDEV_INPUTSINK: u32 = 0x100;
    const RID_INPUT: u32 = 0x1000_0003;
    const RI_MOUSE_WHEEL: u16 = 0x0400;
    /// One notch of a wheel is 120 and moves a page by about 100 points.
    const NOTCH: f64 = 100.0 / 120.0;
    static TURNED: AtomicI64 = AtomicI64::new(0);
    static START: Once = Once::new();

    pub fn total() -> f64 {
        START.call_once(|| {
            let _ = std::thread::Builder::new().name("wheel".into()).spawn(|| unsafe { listen() });
        });
        TURNED.load(Ordering::Relaxed) as f64 * NOTCH
    }

    unsafe fn listen() {
        let class: Vec<u16> = "STATIC".encode_utf16().chain(Some(0)).collect();
        let win = CreateWindowExW(0, class.as_ptr(), null(), 0, 0, 0, 0, 0, HWND_MESSAGE, null_mut(), null_mut(), null());
        if win.is_null() {
            return;
        }
        let mouse = Device { page: 1, usage: 2, flags: RIDEV_INPUTSINK, target: win };
        let ask = || RegisterRawInputDevices(&mouse, 1, std::mem::size_of::<Device>() as u32);
        ask();
        // A program has one such registration for the mouse, and the settings window may take it when it opens. Asking again now and then brings it back.
        SetTimer(win, 1, 3000, None);
        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            if msg.message == WM_TIMER {
                ask();
            } else if msg.message == WM_INPUT {
                let mut data: Mouse = std::mem::zeroed();
                let mut size = std::mem::size_of::<Mouse>() as u32;
                let got = GetRawInputData(msg.lParam as *mut c_void, RID_INPUT, &mut data as *mut Mouse as *mut c_void, &mut size, std::mem::size_of::<Header>() as u32);
                // Kind 0 is a mouse. Turning away from you counts up, and that moves a page up.
                if got != u32::MAX && got > 0 && data.header.kind == 0 && data.button_flags & RI_MOUSE_WHEEL != 0 {
                    TURNED.fetch_sub(data.button_data as i16 as i64, Ordering::Relaxed);
                }
            }
            DispatchMessageW(&msg);
        }
    }
}

struct InputTracker {
    last_scroll: f64,
    last_px: i32,
    last_py: i32,
    last_btn: bool,
    last_mouse_tick: u32,
    last_input_tick: u32,
}

static TRACKER: Mutex<InputTracker> = Mutex::new(InputTracker {
    last_scroll: 0.0,
    last_px: -99999,
    last_py: -99999,
    last_btn: false,
    last_mouse_tick: 0,
    last_input_tick: 0,
});

// Minimal COM vtable helpers for polling master system volume without pulling in the full `windows` crate.
const CLSID_MMDEVICE_ENUMERATOR: GUID = GUID::from_u128(0xbcde0395_e52f_467c_8e3d_c4579291692e);
const IID_IMMDEVICE_ENUMERATOR: GUID = GUID::from_u128(0xa95664d2_9614_4f35_a746_de8db63617e6);
const IID_IAUDIO_METER_INFORMATION: GUID = GUID::from_u128(0xc02216f6_8c67_4b5b_9d00_d008e73e0064);
const IID_IAUDIO_ENDPOINT_VOLUME: GUID = GUID::from_u128(0x5cdf2c82_841e_4546_9722_0cf74078229a);

#[repr(C)]
struct IUnknownVtbl {
    query_interface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> i32,
    add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
    release: unsafe extern "system" fn(*mut c_void) -> u32,
}

#[repr(C)]
struct IMMDeviceEnumeratorVtbl {
    base: IUnknownVtbl,
    enum_audio_endpoints: unsafe extern "system" fn(*mut c_void, i32, u32, *mut *mut c_void) -> i32,
    get_default_audio_endpoint: unsafe extern "system" fn(*mut c_void, i32, i32, *mut *mut c_void) -> i32,
}

#[repr(C)]
struct IMMDeviceVtbl {
    base: IUnknownVtbl,
    activate: unsafe extern "system" fn(*mut c_void, *const GUID, u32, *mut c_void, *mut *mut c_void) -> i32,
}

#[repr(C)]
struct IAudioEndpointVolumeVtbl {
    base: IUnknownVtbl,
    register_control_change_notify: *const c_void,
    unregister_control_change_notify: *const c_void,
    get_channel_count: *const c_void,
    set_master_volume_level: *const c_void,
    set_master_volume_level_scalar: *const c_void,
    get_master_volume_level: *const c_void,
    get_master_volume_level_scalar: unsafe extern "system" fn(*mut c_void, *mut f32) -> i32,
    set_channel_volume_level: *const c_void,
    set_channel_volume_level_scalar: *const c_void,
    get_channel_volume_level: *const c_void,
    get_channel_volume_level_scalar: *const c_void,
    set_mute: *const c_void,
    get_mute: unsafe extern "system" fn(*mut c_void, *mut i32) -> i32,
}

// The peak meter answers with one number, the one a volume bar shows. It gives no sound.
#[repr(C)]
struct IAudioMeterInformationVtbl {
    base: IUnknownVtbl,
    get_peak_value: unsafe extern "system" fn(*mut c_void, *mut f32) -> i32,
}

thread_local! {
    // Asking what fills the screen costs more than asking where the pointer is, so it is asked five times a second.
    static SLOW: std::cell::Cell<(Option<Instant>, bool)> = const { std::cell::Cell::new((None, false)) };
    static COM_INIT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Loudness (0 when muted) and the peak meter of the speakers in use.
fn read_sound() -> Option<(f32, Option<f32>)> {
    unsafe {
        COM_INIT.with(|init| {
            if !init.get() {
                let _ = CoInitializeEx(std::ptr::null(), COINIT_MULTITHREADED as u32);
                init.set(true);
            }
        });

        let mut enumerator: *mut c_void = std::ptr::null_mut();
        let hr = CoCreateInstance(
            &CLSID_MMDEVICE_ENUMERATOR,
            std::ptr::null_mut(),
            CLSCTX_ALL,
            &IID_IMMDEVICE_ENUMERATOR,
            &mut enumerator,
        );
        if hr < 0 || enumerator.is_null() {
            return None;
        }

        let mut device: *mut c_void = std::ptr::null_mut();
        let enum_vtbl = *(enumerator as *const *const IMMDeviceEnumeratorVtbl);
        // eRender = 0, eConsole = 0
        let hr = ((*enum_vtbl).get_default_audio_endpoint)(enumerator, 0, 0, &mut device);
        ((*enum_vtbl).base.release)(enumerator);
        if hr < 0 || device.is_null() {
            return None;
        }

        let mut endpoint: *mut c_void = std::ptr::null_mut();
        let dev_vtbl = *(device as *const *const IMMDeviceVtbl);
        let hr = ((*dev_vtbl).activate)(
            device,
            &IID_IAUDIO_ENDPOINT_VOLUME,
            CLSCTX_ALL,
            std::ptr::null_mut(),
            &mut endpoint,
        );
        let mut meter: *mut c_void = std::ptr::null_mut();
        let mut peak: f32 = 0.0;
        let heard = ((*dev_vtbl).activate)(device, &IID_IAUDIO_METER_INFORMATION, CLSCTX_ALL, std::ptr::null_mut(), &mut meter) >= 0
            && !meter.is_null()
            && {
                let vtbl = *(meter as *const *const IAudioMeterInformationVtbl);
                let ok = ((*vtbl).get_peak_value)(meter, &mut peak) >= 0;
                ((*vtbl).base.release)(meter);
                ok && peak.is_finite()
            };
        ((*dev_vtbl).base.release)(device);
        if hr < 0 || endpoint.is_null() {
            return None;
        }

        let mut level: f32 = -1.0;
        let ep_vtbl = *(endpoint as *const *const IAudioEndpointVolumeVtbl);
        let hr = ((*ep_vtbl).get_master_volume_level_scalar)(endpoint, &mut level);
        let mut mute: i32 = 0;
        let muted = ((*ep_vtbl).get_mute)(endpoint, &mut mute) >= 0 && mute != 0;
        ((*ep_vtbl).base.release)(endpoint);
        if hr < 0 || !level.is_finite() {
            return None;
        }
        Some((if muted { 0.0 } else { level.clamp(0.0, 1.0) }, heard.then_some(peak.clamp(0.0, 1.0))))
    }
}

/// Reads the numbers the animal reacts to. Lives on a thread of its own.
#[derive(Default)]
pub struct Feeler {
    last: Option<(u64, u64)>,
}

impl Feeler {
    pub const EVERY_MS: u64 = 400;

    pub fn read(&mut self, all: bool) -> Raw {
        let mut raw = Raw::default();
        if let Some((volume, peak)) = read_sound() {
            raw.volume = Some(volume);
            raw.peak = peak;
        }
        if !all {
            return raw;
        }
        unsafe {
            let zero = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
            let (mut idle, mut kernel, mut user) = (zero, zero, zero);
            if GetSystemTimes(&mut idle, &mut kernel, &mut user) != 0 {
                let n = |t: FILETIME| ((t.dwHighDateTime as u64) << 32) | t.dwLowDateTime as u64;
                // The kernel's time already contains the idle time.
                let (rest, all) = (n(idle), n(kernel) + n(user));
                if let Some((r, a)) = self.last {
                    if all > a {
                        raw.cpu = Some((1.0 - rest.saturating_sub(r) as f32 / (all - a) as f32).clamp(0.0, 1.0));
                    }
                }
                self.last = Some((rest, all));
            }
            let mut p: SYSTEM_POWER_STATUS = std::mem::zeroed();
            // 255 means unknown; flag 128 means there is no battery.
            if GetSystemPowerStatus(&mut p) != 0 && p.BatteryLifePercent <= 100 && p.BatteryFlag & 128 == 0 {
                raw.battery = Some(p.BatteryLifePercent as f32 / 100.0);
                raw.charging = p.ACLineStatus == 1;
            }
        }
        raw
    }
}

fn is_fullscreen_active(mon_rc: &RECT, overlay_hwnd: isize) -> bool {
    unsafe {
        let mut state: i32 = 0;
        if SHQueryUserNotificationState(&mut state) >= 0
            && (state == QUNS_RUNNING_D3D_FULL_SCREEN
                || state == QUNS_PRESENTATION_MODE
                || state == QUNS_BUSY)
        {
            // Confirm foreground is not our own window
            let fg = GetForegroundWindow();
            if !fg.is_null() && fg as isize != overlay_hwnd {
                return true;
            }
        }
        let fg = GetForegroundWindow();
        if fg.is_null() || fg as isize == overlay_hwnd {
            return false;
        }
        let mut wr = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        if GetWindowRect(fg, &mut wr) == 0 {
            return false;
        }
        let covers_mon = wr.left <= mon_rc.left + 1
            && wr.top <= mon_rc.top + 1
            && wr.right >= mon_rc.right - 1
            && wr.bottom >= mon_rc.bottom - 1;
        // Ignore desktop shell window
        if covers_mon {
            let mut class_buf = [0u16; 64];
            let len = windows_sys::Win32::UI::WindowsAndMessaging::GetClassNameW(
                fg,
                class_buf.as_mut_ptr(),
                class_buf.len() as i32,
            );
            if len > 0 {
                let cls = String::from_utf16_lossy(&class_buf[..len as usize]);
                if cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" {
                    return false;
                }
            }
            return true;
        }
        false
    }
}

pub fn poll_snapshot(overlay_hwnd: isize) -> PlatformSnapshot {
    let mut snap = PlatformSnapshot::default();
    snap.scroll = wheel::total();
    unsafe {
        snap.screens = GetSystemMetrics(SM_CMONITORS).max(1) as u32;
        let mut pt = POINT { x: 0, y: 0 };
        let ok = GetCursorPos(&mut pt) != 0;
        snap.pointer_ok = ok;
        snap.pointer_x = pt.x as f64;
        snap.pointer_y = pt.y as f64;

        let btn = (GetAsyncKeyState(VK_LBUTTON as i32) as u16 & 0x8000) != 0;
        snap.button_down = btn;

        let hmon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            rcMonitor: RECT {
                left: 0,
                top: 0,
                right: 1280,
                bottom: 720,
            },
            rcWork: RECT {
                left: 0,
                top: 0,
                right: 1280,
                bottom: 680,
            },
            dwFlags: 0,
        };
        if !hmon.is_null() && GetMonitorInfoW(hmon, &mut mi) != 0 {
            let mut dpi_x: u32 = 96;
            let mut dpi_y: u32 = 96;
            if GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y) >= 0 && dpi_x > 0 {
                snap.dpi_scale = (dpi_x as f64 / 96.0).clamp(0.75, 4.0);
            }
            snap.mon_x = mi.rcMonitor.left as f64;
            snap.mon_y = mi.rcMonitor.top as f64;
            snap.mon_w = (mi.rcMonitor.right - mi.rcMonitor.left) as f64;
            snap.mon_h = (mi.rcMonitor.bottom - mi.rcMonitor.top) as f64;
            snap.work_x = mi.rcWork.left as f64;
            snap.work_y = mi.rcWork.top as f64;
            snap.work_w = (mi.rcWork.right - mi.rcWork.left) as f64;
            snap.work_h = (mi.rcWork.bottom - mi.rcWork.top) as f64;
            snap.fullscreen_active = SLOW.with(|c| {
                let (at, was) = c.get();
                if at.is_some_and(|t| t.elapsed() < Duration::from_millis(200)) {
                    return was;
                }
                let now = is_fullscreen_active(&mi.rcMonitor, overlay_hwnd);
                c.set((Some(Instant::now()), now));
                now
            });
        }

        // System "reduce motion": SPI_GETCLIENTAREAANIMATION returns 0 when animations are disabled.
        let mut anim_enabled: i32 = 1;
        if SystemParametersInfoW(
            SPI_GETCLIENTAREAANIMATION,
            0,
            &mut anim_enabled as *mut i32 as *mut c_void,
            0,
        ) != 0
        {
            snap.reduce_motion = anim_enabled == 0;
        }

        // Typing detection: compare last-input timestamp with pointer/button movement.
        // Never reads any key or installs any keyboard hook.
        let mut lii = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if GetLastInputInfo(&mut lii) != 0 {
            let now = GetTickCount();
            if let Ok(mut tr) = TRACKER.lock() {
                let moved = (pt.x - tr.last_px).abs() >= 2 || (pt.y - tr.last_py).abs() >= 2;
                let clicked = btn != tr.last_btn;
                // Turning the wheel is not typing. Counting it as such hid the animal just when it should hang on.
                let rolled = snap.scroll != tr.last_scroll;
                if moved || clicked || rolled {
                    tr.last_scroll = snap.scroll;
                    tr.last_px = pt.x;
                    tr.last_py = pt.y;
                    tr.last_btn = btn;
                    tr.last_mouse_tick = now;
                }
                if lii.dwTime != tr.last_input_tick {
                    tr.last_input_tick = lii.dwTime;
                }
                let since_input = now.wrapping_sub(lii.dwTime);
                let input_newer_than_mouse = lii.dwTime.wrapping_sub(tr.last_mouse_tick) < 0x8000_0000
                    && lii.dwTime.wrapping_sub(tr.last_mouse_tick) > 120;
                snap.likely_typing = since_input < 1800 && input_newer_than_mouse;
            }
        }
    }

    snap
}

/// Seconds since a key, the mouse or the wheel was last used. Which one is not asked.
pub fn still_for() -> f64 {
    let mut lii = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    unsafe {
        if GetLastInputInfo(&mut lii) == 0 {
            return 0.0;
        }
        GetTickCount().wrapping_sub(lii.dwTime) as f64 / 1000.0
    }
}

pub fn offscreen_origin() -> (i32, i32) {
    unsafe {
        let vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        let vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
        let _vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        let ox = if vx - 4000 > -28000 {
            vx - 4000
        } else {
            (vx + vw + 4000).min(28000)
        };
        let oy = vy.clamp(-20000, 20000);
        (ox, oy)
    }
}

pub fn show_window_offscreen(hwnd: isize, x: i32, y: i32, w: i32, h: i32) {
    if hwnd == 0 {
        return;
    }
    unsafe {
        let win = hwnd as *mut c_void;
        let ex = GetWindowLongPtrW(win, GWL_EXSTYLE);
        let desired = (ex & !(WS_EX_TOPMOST as isize)) | WS_EX_NOACTIVATE as isize | WS_EX_TOOLWINDOW as isize;
        SetWindowLongPtrW(win, GWL_EXSTYLE, desired);
        SetWindowPos(
            win,
            HWND_BOTTOM,
            x,
            y,
            w.max(1),
            h.max(1),
            SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
        ShowWindow(win, SW_SHOWNOACTIVATE);
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

pub fn set_autostart(enabled: bool, exe_path: &Path) -> Result<(), String> {
    let subkey = wide("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    let value_name = wide("Smudgel");
    unsafe {
        let mut hkey: *mut c_void = std::ptr::null_mut();
        let rc = RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_WRITE, &mut hkey);
        if rc != 0 {
            return Err(format!("RegOpenKeyExW failed: {rc}"));
        }
        if enabled {
            // Starting with the computer brings the animal, not the settings window.
            let cmd = format!("\"{}\" --no-main", exe_path.display());
            let mut data: Vec<u16> = cmd.encode_utf16().chain(Some(0)).collect();
            let byte_len = (data.len() * 2) as u32;
            let rc2 = RegSetValueExW(
                hkey,
                value_name.as_ptr(),
                0,
                REG_SZ,
                data.as_mut_ptr() as *const u8,
                byte_len,
            );
            RegCloseKey(hkey);
            if rc2 != 0 {
                return Err(format!("RegSetValueExW failed: {rc2}"));
            }
        } else {
            let _ = RegDeleteValueW(hkey, value_name.as_ptr());
            RegCloseKey(hkey);
        }
    }
    Ok(())
}

pub fn get_autostart() -> bool {
    let subkey = wide("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    let value_name = wide("Smudgel");
    unsafe {
        let mut hkey: *mut c_void = std::ptr::null_mut();
        let rc = RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_READ, &mut hkey);
        if rc != 0 {
            return false;
        }
        let mut len: u32 = 0;
        let rc2 = RegQueryValueExW(
            hkey,
            value_name.as_ptr(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut len,
        );
        RegCloseKey(hkey);
        rc2 == 0 && len > 0
    }
}

pub fn open_url_in_browser(url: &str) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Refused non-http URL".to_string());
    }
    let op = wide("open");
    let target: Vec<u16> = std::ffi::OsStr::new(url)
        .encode_wide()
        .chain(Some(0))
        .collect();
    let res = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            op.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if (res as isize) <= 32 {
        return Err("Failed to open browser".to_string());
    }
    Ok(())
}

fn shell_open(what: &std::ffi::OsStr) -> Result<(), String> {
    let op = wide("open");
    let target: Vec<u16> = what.encode_wide().chain(Some(0)).collect();
    let res = unsafe {
        ShellExecuteW(std::ptr::null_mut(), op.as_ptr(), target.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL)
    };
    if (res as isize) <= 32 {
        return Err("Windows could not open that".to_string());
    }
    Ok(())
}

pub fn open_folder(path: &Path) -> Result<(), String> {
    shell_open(path.as_os_str())
}

/// The list of installed apps in Windows Settings, where Smudgel is removed like any other program.
pub fn open_uninstall_page() -> Result<(), String> {
    shell_open(std::ffi::OsStr::new("ms-settings:appsfeatures"))
}

pub fn wait_for_exit(pid: u32, most: Duration) {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE};
    unsafe {
        let p = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
        if !p.is_null() {
            WaitForSingleObject(p, most.as_millis() as u32);
            CloseHandle(p);
        }
    }
}
