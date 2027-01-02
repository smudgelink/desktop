//! Six small see-through windows that Windows itself blends over the desktop. Each is only as big as its picture.
use super::{Message, BALL, CARD, LAYERS};
use std::cell::Cell;
use std::ffi::c_void;
use std::path::PathBuf;
use std::ptr::{null, null_mut};
use std::sync::mpsc::{Receiver, RecvTimeoutError, TryRecvError};
use std::sync::Mutex;
use tiny_skia::PixmapMut;
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, SIZE, WPARAM};
use windows_sys::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, SelectObject, AC_SRC_ALPHA, AC_SRC_OVER,
    BITMAPINFO, BITMAPINFOHEADER, BI_RGB, BLENDFUNCTION, DIB_RGB_COLORS, HBITMAP, HDC, HGDIOBJ,
};
use windows_sys::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Threading::{
    CreateWaitableTimerExW, GetCurrentThreadId, SetWaitableTimer, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, INFINITE,
    TIMER_ALL_ACCESS,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetWindowLongPtrW, LoadCursorW, MsgWaitForMultipleObjects,
    PeekMessageW, PostThreadMessageW, RegisterClassW, SetWindowDisplayAffinity, SetWindowLongPtrW, ShowWindow, UpdateLayeredWindow,
    GWLP_USERDATA, IDC_HAND, MA_NOACTIVATE, MSG, PM_REMOVE, QS_ALLINPUT, SW_HIDE, SW_SHOWNOACTIVATE, ULW_ALPHA,
    WDA_EXCLUDEFROMCAPTURE, WDA_NONE, WM_APP, WM_LBUTTONDOWN, WM_MOUSEACTIVATE, WNDCLASSW, WS_EX_LAYERED,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
};

thread_local! { static GRABBED: Cell<Option<usize>> = const { Cell::new(None) }; }

unsafe extern "system" fn hear(w: HWND, m: u32, a: WPARAM, b: LPARAM) -> LRESULT {
    match m {
        WM_LBUTTONDOWN => {
            GRABBED.with(|g| g.set(Some(GetWindowLongPtrW(w, GWLP_USERDATA) as usize)));
            0
        }
        // Touching the ball or the card must not take the keyboard away from what you are working in.
        WM_MOUSEACTIVATE => MA_NOACTIVATE as LRESULT,
        _ => DefWindowProcW(w, m, a, b),
    }
}

pub fn this_thread() -> u32 {
    unsafe { GetCurrentThreadId() }
}

pub fn wake(thread: u32) {
    if thread != 0 {
        unsafe { PostThreadMessageW(thread, WM_APP, 0, 0) };
    }
}

struct Picture {
    dc: HDC,
    bitmap: HBITMAP,
    before: HGDIOBJ,
    bits: *mut u8,
    w: u32,
    h: u32,
}

impl Picture {
    fn new(w: u32, h: u32) -> Option<Self> {
        unsafe {
            let mut info: BITMAPINFO = std::mem::zeroed();
            info.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w as i32,
                biHeight: -(h as i32), // top row first
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                ..std::mem::zeroed()
            };
            let dc = CreateCompatibleDC(null_mut());
            let mut bits: *mut c_void = null_mut();
            let bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
            if bitmap.is_null() || bits.is_null() {
                DeleteDC(dc);
                return None;
            }
            let before = SelectObject(dc, bitmap);
            Some(Self { dc, bitmap, before, bits: bits as *mut u8, w, h })
        }
    }
    fn bytes(&mut self) -> &mut [u8] {
        unsafe { std::slice::from_raw_parts_mut(self.bits, self.w as usize * self.h as usize * 4) }
    }
}

impl Drop for Picture {
    fn drop(&mut self) {
        unsafe {
            SelectObject(self.dc, self.before);
            DeleteObject(self.bitmap);
            DeleteDC(self.dc);
        }
    }
}

struct Layer {
    window: HWND,
    picture: Option<Picture>,
    shown: bool,
}

pub struct Screen {
    layers: Vec<Layer>,
    timer: *mut c_void,
    origin: Option<(i32, i32)>,
    frames: Option<(PathBuf, u32)>,
}

impl Screen {
    pub fn open(origin: Option<(i32, i32)>, in_screenshots: bool, frames: Option<PathBuf>) -> Result<Self, String> {
        let name: Vec<u16> = "SmudgelStage\0".encode_utf16().collect();
        unsafe {
            let me = GetModuleHandleW(null());
            let class = WNDCLASSW {
                lpfnWndProc: Some(hear),
                hInstance: me,
                hCursor: LoadCursorW(null_mut(), IDC_HAND),
                lpszClassName: name.as_ptr(),
                ..std::mem::zeroed()
            };
            RegisterClassW(&class);
            let mut layers = Vec::new();
            for i in 0..LAYERS {
                let mut ex = WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
                if origin.is_none() {
                    ex |= WS_EX_TOPMOST;
                }
                if (i != BALL && i != CARD) || origin.is_some() {
                    ex |= WS_EX_TRANSPARENT; // clicks go through to whatever is underneath
                }
                let window = CreateWindowExW(ex, name.as_ptr(), name.as_ptr(), WS_POPUP, 0, 0, 1, 1, null_mut(), null_mut(), me, null());
                if window.is_null() {
                    return Err("could not make a window".into());
                }
                SetWindowLongPtrW(window, GWLP_USERDATA, i as isize);
                layers.push(Layer { window, picture: None, shown: false });
            }
            // A precise timer of our own. The usual way speeds up the clock of the whole computer.
            let timer = CreateWaitableTimerExW(null(), null(), CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS);
            let mut s = Self { layers, timer, origin, frames: frames.map(|f| (f, 0)) };
            s.in_screenshots(in_screenshots);
            Ok(s)
        }
    }

    pub fn in_screenshots(&mut self, yes: bool) {
        for l in &self.layers {
            unsafe { SetWindowDisplayAffinity(l.window, if yes { WDA_NONE } else { WDA_EXCLUDEFROMCAPTURE }) };
        }
    }

    /// Gets an empty sheet of at least this size. A sheet that is a little too large is kept.
    pub fn begin(&mut self, layer: usize, w: u32, h: u32) {
        let l = &mut self.layers[layer];
        let fits = l.picture.as_ref().is_some_and(|p| p.w >= w && p.h >= h && p.w <= w + 128 && p.h <= h + 128);
        if !fits {
            l.picture = Picture::new(w, h);
        }
        if let Some(p) = &mut l.picture {
            p.bytes().fill(0);
        }
    }

    pub fn canvas(&mut self, layer: usize) -> Option<PixmapMut<'_>> {
        let p = self.layers[layer].picture.as_mut()?;
        let (w, h) = (p.w, p.h);
        PixmapMut::from_bytes(p.bytes(), w, h)
    }

    pub fn show(&mut self, layer: usize, x: i32, y: i32) {
        if let (Some((dir, n)), Some(p)) = (&mut self.frames, &mut self.layers[layer].picture) {
            let (w, h) = (p.w, p.h);
            let _ = std::fs::write(dir.join(format!("{n:06}_{layer}_{x}_{y}_{w}_{h}.bgra")), p.bytes());
            *n += 1;
        }
        let (ox, oy) = self.origin.unwrap_or((0, 0));
        let l = &mut self.layers[layer];
        let Some(p) = &l.picture else { return };
        let at = POINT { x: x + ox, y: y + oy };
        let size = SIZE { cx: p.w as i32, cy: p.h as i32 };
        let blend = BLENDFUNCTION { BlendOp: AC_SRC_OVER as u8, BlendFlags: 0, SourceConstantAlpha: 255, AlphaFormat: AC_SRC_ALPHA as u8 };
        unsafe {
            UpdateLayeredWindow(l.window, null_mut(), &at, &size, p.dc, &POINT { x: 0, y: 0 }, 0, &blend, ULW_ALPHA);
            if !l.shown {
                ShowWindow(l.window, SW_SHOWNOACTIVATE);
                l.shown = true;
            }
        }
    }

    pub fn hide(&mut self, layer: usize) {
        let l = &mut self.layers[layer];
        if l.shown {
            unsafe { ShowWindow(l.window, SW_HIDE) };
        }
        l.shown = false;
        l.picture = None;
    }

    /// Which layer was pressed since the last time.
    pub fn grabbed(&mut self) -> Option<usize> {
        GRABBED.with(|g| g.replace(None))
    }

    /// Sleeps until something is due, a message arrives, or a window is touched.
    pub fn rest(&mut self, ms: f64, rx: &Receiver<Message>) -> Result<Message, RecvTimeoutError> {
        unsafe {
            let early = rx.try_recv();
            if matches!(early, Err(TryRecvError::Empty)) && ms > 0.2 {
                if ms.is_finite() && !self.timer.is_null() {
                    let due = -(ms * 10_000.0) as i64;
                    SetWaitableTimer(self.timer, &due, 0, None, null(), 0);
                    MsgWaitForMultipleObjects(1, &self.timer, 0, INFINITE, QS_ALLINPUT);
                } else {
                    let t = if ms.is_finite() { ms.ceil() as u32 } else { INFINITE };
                    MsgWaitForMultipleObjects(0, null(), 0, t, QS_ALLINPUT);
                }
            }
            let mut m: MSG = std::mem::zeroed();
            while PeekMessageW(&mut m, null_mut(), 0, 0, PM_REMOVE) != 0 {
                DispatchMessageW(&m);
            }
            match early {
                Ok(m) => Ok(m),
                Err(TryRecvError::Disconnected) => Err(RecvTimeoutError::Disconnected),
                Err(TryRecvError::Empty) => rx.try_recv().map_err(|e| match e {
                    TryRecvError::Empty => RecvTimeoutError::Timeout,
                    TryRecvError::Disconnected => RecvTimeoutError::Disconnected,
                }),
            }
        }
    }
}

impl Drop for Screen {
    fn drop(&mut self) {
        for l in &self.layers {
            unsafe { DestroyWindow(l.window) };
        }
    }
}

/// Windows reads the sound while it plays, so the last one stays in memory until the next takes its place.
static SOUND: Mutex<Vec<u8>> = Mutex::new(Vec::new());

pub fn play(samples: &[i16], rate: u32) {
    let len = samples.len() as u32 * 2;
    let mut wav = Vec::with_capacity(44 + len as usize);
    wav.extend(b"RIFF");
    wav.extend((36 + len).to_le_bytes());
    wav.extend(b"WAVEfmt ");
    wav.extend(16u32.to_le_bytes());
    wav.extend([1, 0, 1, 0]);
    wav.extend(rate.to_le_bytes());
    wav.extend((rate * 2).to_le_bytes());
    wav.extend([2, 0, 16, 0]);
    wav.extend(b"data");
    wav.extend(len.to_le_bytes());
    wav.extend(samples.iter().flat_map(|v| v.to_le_bytes()));
    if let Ok(mut held) = SOUND.lock() {
        unsafe {
            PlaySoundW(null(), null_mut(), 0);
            *held = wav;
            PlaySoundW(held.as_ptr() as *const u16, null_mut(), SND_MEMORY | SND_ASYNC | SND_NODEFAULT);
        }
    }
}
