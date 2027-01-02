//! One see-through window over the whole X11 desktop. Only the part that changed is sent, and clicks go through all of it
//! except where the paper ball or the card of a friend lies.
use super::{Message, BALL, CARD, LAYERS};
use std::cell::Cell;
use std::ffi::{c_int, c_uint, CString};
use std::path::PathBuf;
use std::ptr::null_mut;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};
use tiny_skia::PixmapMut;
use x11_dl::{xfixes, xlib};

const SHAPE_BOUNDING: c_int = 0;
const SHAPE_INPUT: c_int = 2;

#[derive(Default)]
struct Sheet {
    px: Vec<u8>,
    w: u32,
    h: u32,
    /// Where it is on the desktop now, if it is shown.
    at: Option<(i32, i32)>,
}

struct Window {
    x: xlib::Xlib,
    fixes: xfixes::Xlib,
    d: *mut xlib::Display,
    w: xlib::Window,
    /// What catches a press: one window over the ball, one over the card. Nothing is drawn in them.
    hands: [(usize, xlib::Window); 2],
    gc: xlib::GC,
    visual: *mut xlib::Visual,
    size: (i32, i32),
    /// Without a compositor a see-through window is a black one, so the window is cut to the animal's outline instead.
    blended: bool,
    raised: Cell<Instant>,
}

pub struct Screen {
    win: Option<Window>,
    sheets: Vec<Sheet>,
    frames: Option<(PathBuf, u32)>,
    /// The part of the desktop each layer covered before the picture now being drawn.
    stale: Vec<Option<Area>>,
}

type Area = (i32, i32, i32, i32); // left, top, right, bottom

impl Window {
    fn open() -> Option<Self> {
        let x = xlib::Xlib::open().ok()?;
        let fixes = xfixes::Xlib::open().ok()?;
        unsafe {
            let d = (x.XOpenDisplay)(std::ptr::null());
            if d.is_null() {
                return None;
            }
            let (mut major, mut minor) = (4, 0);
            (fixes.XFixesQueryVersion)(d, &mut major, &mut minor); // the server refuses regions until it is asked this
            let s = (x.XDefaultScreen)(d);
            let root = (x.XRootWindow)(d, s);
            let mut v: xlib::XVisualInfo = std::mem::zeroed();
            if (x.XMatchVisualInfo)(d, s, 32, xlib::TrueColor, &mut v) == 0 {
                (x.XCloseDisplay)(d);
                return None;
            }
            let size = ((x.XDisplayWidth)(d, s), (x.XDisplayHeight)(d, s));
            let mut a: xlib::XSetWindowAttributes = std::mem::zeroed();
            a.colormap = (x.XCreateColormap)(d, root, v.visual, xlib::AllocNone);
            a.override_redirect = xlib::True;
            let mask = xlib::CWColormap | xlib::CWOverrideRedirect | xlib::CWBorderPixel | xlib::CWBackPixel;
            let w = (x.XCreateWindow)(d, root, 0, 0, size.0 as c_uint, size.1 as c_uint, 0, 32, xlib::InputOutput as c_uint, v.visual, mask, &mut a);
            let mut b: xlib::XSetWindowAttributes = std::mem::zeroed();
            b.override_redirect = xlib::True;
            b.event_mask = xlib::ButtonPressMask;
            b.cursor = (x.XCreateFontCursor)(d, 60); // a hand
            let hands = [BALL, CARD].map(|i| (i, (x.XCreateWindow)(d, root, 0, 0, 1, 1, 0, 0, xlib::InputOnly as c_uint, null_mut(), xlib::CWOverrideRedirect | xlib::CWEventMask | xlib::CWCursor, &mut b)));
            let name = CString::new("Smudgel").ok()?;
            (x.XStoreName)(d, w, name.as_ptr());
            let none = (fixes.XFixesCreateRegion)(d, null_mut(), 0);
            (fixes.XFixesSetWindowShapeRegion)(d, w, SHAPE_INPUT, 0, 0, none);
            (fixes.XFixesDestroyRegion)(d, none);
            let cm = CString::new(format!("_NET_WM_CM_S{s}")).ok()?;
            let blended = (x.XGetSelectionOwner)(d, (x.XInternAtom)(d, cm.as_ptr(), xlib::False)) != 0;
            let gc = (x.XCreateGC)(d, w, 0, null_mut());
            let me = Self { x, fixes, d, w, hands, gc, visual: v.visual, size, blended, raised: Cell::new(Instant::now()) };
            if !blended {
                me.cut(&[]);
            }
            (me.x.XMapRaised)(d, w);
            (me.x.XFlush)(d);
            Some(me)
        }
    }

    unsafe fn cut(&self, rows: &[xlib::XRectangle]) {
        let mut rows = rows.to_vec();
        let r = (self.fixes.XFixesCreateRegion)(self.d, rows.as_mut_ptr(), rows.len() as c_int);
        (self.fixes.XFixesSetWindowShapeRegion)(self.d, self.w, SHAPE_BOUNDING, 0, 0, r);
        (self.fixes.XFixesDestroyRegion)(self.d, r);
    }

    unsafe fn put(&self, a: Area, px: &mut [u8]) {
        let (w, h) = ((a.2 - a.0) as c_uint, (a.3 - a.1) as c_uint);
        let img = (self.x.XCreateImage)(self.d, self.visual, 32, xlib::ZPixmap, 0, px.as_mut_ptr() as *mut _, w, h, 32, 0);
        if !img.is_null() {
            (*img).byte_order = xlib::LSBFirst;
            (self.x.XPutImage)(self.d, self.w, self.gc, img, 0, 0, a.0, a.1, w, h);
            (*img).data = null_mut(); // the pixels are ours to free
            (self.x.XDestroyImage)(img);
        }
    }
}

impl Screen {
    pub fn open(_origin: Option<(i32, i32)>, _in_screenshots: bool, frames: Option<PathBuf>) -> Result<Self, String> {
        // An off-screen run draws everything and shows nothing.
        let win = if _origin.is_some() { None } else { Window::open() };
        Ok(Self { win, sheets: (0..LAYERS).map(|_| Sheet::default()).collect(), frames: frames.map(|f| (f, 0)), stale: vec![None; LAYERS] })
    }

    // X11 has no way to keep one window out of a screenshot.
    pub fn in_screenshots(&mut self, _yes: bool) {}

    pub fn begin(&mut self, layer: usize, w: u32, h: u32) {
        // The old place has to be wiped, and its size is about to change.
        let old = self.area(layer);
        let s = &mut self.sheets[layer];
        s.at = None;
        s.w = w;
        s.h = h;
        s.px.clear();
        s.px.resize((w * h * 4) as usize, 0);
        self.stale[layer] = old;
    }

    fn area(&self, layer: usize) -> Option<Area> {
        let s = &self.sheets[layer];
        s.at.map(|(x, y)| (x, y, x + s.w as i32, y + s.h as i32))
    }

    pub fn canvas(&mut self, layer: usize) -> Option<PixmapMut<'_>> {
        let s = &mut self.sheets[layer];
        PixmapMut::from_bytes(&mut s.px, s.w, s.h)
    }

    pub fn show(&mut self, layer: usize, x: i32, y: i32) {
        let s = &mut self.sheets[layer];
        if let Some((dir, n)) = &mut self.frames {
            let _ = std::fs::write(dir.join(format!("{n:06}_{layer}_{x}_{y}_{}_{}.bgra", s.w, s.h)), &s.px);
            *n += 1;
        }
        s.at = Some((x, y));
        let new = self.area(layer);
        let old = self.stale[layer].take();
        self.repaint(old, new);
        if let (Some(w), Some(a)) = (&self.win, new) {
            if let Some((_, hand)) = w.hands.iter().find(|h| h.0 == layer) {
                unsafe {
                    (w.x.XMoveResizeWindow)(w.d, *hand, a.0 + 8, a.1 + 8, (a.2 - a.0 - 16).max(1) as c_uint, (a.3 - a.1 - 16).max(1) as c_uint);
                    (w.x.XMapRaised)(w.d, *hand);
                    (w.x.XFlush)(w.d);
                }
            }
        }
    }

    pub fn hide(&mut self, layer: usize) {
        let old = self.area(layer);
        self.sheets[layer] = Sheet::default();
        if old.is_some() {
            self.repaint(old, None);
        }
        if let Some(w) = &self.win {
            if let Some((_, hand)) = w.hands.iter().find(|h| h.0 == layer) {
                unsafe {
                    (w.x.XUnmapWindow)(w.d, *hand);
                    (w.x.XFlush)(w.d);
                }
            }
        }
    }

    /// Puts the layers together inside the changed part and sends it. Two parts far from each other are sent apart.
    fn repaint(&self, a: Option<Area>, b: Option<Area>) {
        let Some(win) = &self.win else { return };
        let room = |a: Area| (a.2 - a.0) as i64 * (a.3 - a.1) as i64;
        let parts: Vec<Area> = match (a, b) {
            (Some(a), Some(b)) => {
                let u = (a.0.min(b.0), a.1.min(b.1), a.2.max(b.2), a.3.max(b.3));
                if room(u) <= room(a) + room(b) { vec![u] } else { vec![a, b] }
            }
            (a, b) => a.into_iter().chain(b).collect(),
        };
        for a in parts {
            let a = (a.0.max(0), a.1.max(0), a.2.min(win.size.0), a.3.min(win.size.1));
            if a.2 > a.0 && a.3 > a.1 {
                let mut px = self.together(a);
                unsafe { win.put(a, &mut px) };
            }
        }
        unsafe {
            if !win.blended {
                win.cut(&self.outline(win.size));
            }
            if win.raised.get().elapsed() > Duration::from_secs(1) {
                win.raised.set(Instant::now());
                (win.x.XRaiseWindow)(win.d, win.w);
            }
            (win.x.XFlush)(win.d);
        }
    }

    fn together(&self, a: Area) -> Vec<u8> {
        let w = (a.2 - a.0) as usize;
        let mut out = vec![0u8; w * (a.3 - a.1) as usize * 4];
        for (i, s) in self.sheets.iter().enumerate() {
            let Some(b) = self.area(i) else { continue };
            let (l, t, r, e) = (a.0.max(b.0), a.1.max(b.1), a.2.min(b.2), a.3.min(b.3));
            if r <= l {
                continue;
            }
            for y in t..e {
                let from = ((y - b.1) as usize * s.w as usize + (l - b.0) as usize) * 4;
                let to = ((y - a.1) as usize * w + (l - a.0) as usize) * 4;
                let n = (r - l) as usize * 4;
                for (d, s) in out[to..to + n].chunks_exact_mut(4).zip(s.px[from..from + n].chunks_exact(4)) {
                    match s[3] {
                        0 => {}
                        255 => d.copy_from_slice(s),
                        k => {
                            for j in 0..4 {
                                d[j] = s[j] + (d[j] as u16 * (255 - k as u16) / 255) as u8;
                            }
                        }
                    }
                }
            }
        }
        out
    }

    fn outline(&self, size: (i32, i32)) -> Vec<xlib::XRectangle> {
        let mut rows = Vec::new();
        for (i, s) in self.sheets.iter().enumerate() {
            let Some(b) = self.area(i) else { continue };
            for y in 0..s.h as i32 {
                let row = &s.px[(y as usize * s.w as usize * 4)..][..s.w as usize * 4];
                let mut x = 0;
                while x < s.w as i32 {
                    let on = |x: i32| x < s.w as i32 && row[x as usize * 4 + 3] > 110;
                    let from = x;
                    while on(x) {
                        x += 1;
                    }
                    let (l, r) = ((b.0 + from).max(0), (b.0 + x).min(size.0));
                    if r > l && b.1 + y >= 0 && b.1 + y < size.1 {
                        rows.push(xlib::XRectangle { x: l as i16, y: (b.1 + y) as i16, width: (r - l) as u16, height: 1 });
                    }
                    x += 1;
                }
            }
        }
        rows
    }

    /// Which layer was pressed since the last time.
    pub fn grabbed(&mut self) -> Option<usize> {
        let w = self.win.as_ref()?;
        let mut hit = None;
        unsafe {
            while (w.x.XPending)(w.d) > 0 {
                let mut e: xlib::XEvent = std::mem::zeroed();
                (w.x.XNextEvent)(w.d, &mut e);
                if e.get_type() == xlib::ButtonPress && e.button.button == 1 {
                    // X gives the press to one window until release. Letting go keeps the pointer readable everywhere.
                    (w.x.XUngrabPointer)(w.d, xlib::CurrentTime);
                    hit = w.hands.iter().find(|h| h.1 == e.button.window).map(|h| h.0);
                }
            }
        }
        hit
    }

    pub fn rest(&mut self, ms: f64, rx: &Receiver<Message>) -> Result<Message, RecvTimeoutError> {
        if ms.is_finite() {
            rx.recv_timeout(Duration::from_secs_f64(ms.max(0.0) / 1000.0))
        } else {
            rx.recv().map_err(|_| RecvTimeoutError::Disconnected)
        }
    }
}
