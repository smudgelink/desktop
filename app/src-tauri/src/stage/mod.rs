//! The animal on the desktop, without a web view. One thread runs the drawing engine (the same JavaScript files as the
//! website) in a small interpreter, asks where the pointer is, and puts the picture on the screen in the same pass.
pub mod model;
pub mod paint;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
use self::windows::Screen;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
use self::linux::Screen;

use crate::platform::PlatformSnapshot;
use paint::Painter;
use rquickjs::{Context, Ctx, Function, Object, Runtime, TypedArray};
use std::cell::{Cell, RefCell};
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender, TryRecvError};
use std::thread;
use std::time::{Duration, Instant};

/// Layers, back to front: footprints, the animal, the toy that nobody has to pick up (firefly, thread, inkpot), the paper ball,
/// a friend that visits, and its card. Only the ball and the card can be touched.
pub const LAYERS: usize = 6;
pub const BALL: usize = 3;
pub const CARD: usize = 5;

const ENGINE: &[(&str, &str)] = &[
    ("native.js", include_str!("../../../web/native.js")),
    ("gsap.js", include_str!("../../../web/vendor/gsap.min.js")),
    ("ink.js", include_str!("../../../web/engine/ink.js")),
    ("brushes", "__brushes()"),
    ("look.js", include_str!("../../../web/engine/look.js")),
    ("kinds.js", include_str!("../../../web/engine/kinds.js")),
    ("gait.js", include_str!("../../../web/engine/gait.js")),
    ("pets.js", include_str!("../../../web/engine/pets.js")),
    ("made.js", include_str!("../../../web/engine/made.js")),
    ("drawn.js", include_str!("../../../web/engine/drawn.js")),
    ("above.js", include_str!("../../../web/engine/above.js")),
    ("petfile.js", include_str!("../../../web/engine/petfile.js")),
    ("antics.js", include_str!("../../../web/engine/antics.js")),
    ("treats.js", include_str!("../../../web/engine/treats.js")),
];

pub enum Message {
    /// Everything the animal needs to know, as the settings page sees it.
    State(String),
    ScreenshotsChanged(bool),
    /// Loudness, load, battery (feel.rs), when one of them changed.
    Feel(String),
    /// Something for it to do (engine/treats.js).
    Treat(String),
}

/// What the stage asks of the rest of the app.
pub struct Host {
    pub first_state: String,
    pub in_screenshots: bool,
    /// Test only: where an off-screen run puts its pictures.
    pub origin: Option<(i32, i32)>,
    pub frames: Option<PathBuf>,
    pub look: Box<dyn Fn() -> PlatformSnapshot + Send>,
    pub bench: Box<dyn Fn(String) + Send>,
    /// It was clicked while it asked for a break.
    pub answered: Box<dyn Fn() + Send>,
}

pub struct Handle {
    tx: Sender<Message>,
    thread: u32,
}

impl Handle {
    pub fn send(&self, m: Message) {
        let _ = self.tx.send(m);
        wake(self.thread);
    }
}

#[cfg(windows)]
fn wake(thread: u32) {
    self::windows::wake(thread);
}
#[cfg(not(windows))]
fn wake(_thread: u32) {}

struct Shared {
    screen: Screen,
    painter: Painter,
}

fn told(ctx: &Ctx, name: &str) -> String {
    let e = ctx.catch();
    match e.as_exception() {
        Some(x) => format!("{name}: {} {}", x.message().unwrap_or_default(), x.stack().unwrap_or_default()),
        None => format!("{name}: {e:?}"),
    }
}

fn engine() -> Result<(Runtime, Context), String> {
    let rt = Runtime::new().map_err(|e| e.to_string())?;
    rt.set_max_stack_size(3 << 20);
    rt.set_gc_threshold(2 << 20);
    let cx = Context::full(&rt).map_err(|e| e.to_string())?;
    Ok((rt, cx))
}

fn load(ctx: &Ctx, files: &[(&str, &str)]) -> Result<(), String> {
    for (name, text) in files {
        ctx.eval::<(), _>(*text).map_err(|_| told(ctx, name))?;
    }
    Ok(())
}

fn basics<'js>(ctx: &Ctx<'js>, start: Instant) -> rquickjs::Result<Object<'js>> {
    let g = ctx.globals();
    g.set("__now", Function::new(ctx.clone(), move || start.elapsed().as_secs_f64() * 1000.0)?)?;
    g.set("__log", Function::new(ctx.clone(), |s: String| eprintln!("{s}"))?)?;
    g.set("__colour", Function::new(ctx.clone(), |s: String| paint::colour(&s) as f64)?)?;
    Ok(g)
}

pub fn start(host: Host) -> Handle {
    let (tx, rx) = channel();
    let (id_tx, id_rx) = channel();
    let _ = thread::Builder::new()
        .name("stage".into())
        .stack_size(8 << 20)
        .spawn(move || {
            #[cfg(windows)]
            let _ = id_tx.send(self::windows::this_thread());
            #[cfg(not(windows))]
            let _ = id_tx.send(0u32);
            if let Err(e) = perform(host, rx) {
                eprintln!("stage: {e}");
            }
        });
    Handle { tx, thread: id_rx.recv().unwrap_or(0) }
}

fn perform(host: Host, rx: Receiver<Message>) -> Result<(), String> {
    let (rt, cx) = engine()?;
    let start = Instant::now();
    let poll = Rc::new(Cell::new(100.0f64));
    let shared = Rc::new(RefCell::new(Shared {
        screen: Screen::open(host.origin, host.in_screenshots, host.frames.clone())?,
        painter: Painter::default(),
    }));
    let Host { first_state, look, bench, answered, .. } = host;

    cx.with(|ctx| -> Result<(), String> {
        let bind = || -> rquickjs::Result<()> {
            let g = basics(&ctx, start)?;
            let s = shared.clone();
            g.set("__begin", Function::new(ctx.clone(), move |layer: usize, w: u32, h: u32| {
                let s = &mut *s.borrow_mut();
                s.painter.reset();
                s.screen.begin(layer.min(LAYERS - 1), w, h);
            })?)?;
            let s = shared.clone();
            g.set("__draw", Function::new(ctx.clone(), move |layer: usize, list: TypedArray<f64>, n: usize| {
                let s = &mut *s.borrow_mut();
                let list: &[f64] = list.as_ref();
                if let Some(mut pm) = s.screen.canvas(layer.min(LAYERS - 1)) {
                    s.painter.run(&mut pm, &list[..n.min(list.len())]);
                }
            })?)?;
            let s = shared.clone();
            g.set("__show", Function::new(ctx.clone(), move |layer: usize, x: i32, y: i32| {
                s.borrow_mut().screen.show(layer.min(LAYERS - 1), x, y);
            })?)?;
            let s = shared.clone();
            g.set("__hide", Function::new(ctx.clone(), move |layer: usize| {
                s.borrow_mut().screen.hide(layer.min(LAYERS - 1));
            })?)?;
            let p = poll.clone();
            g.set("__poll", Function::new(ctx.clone(), move |ms: f64| p.set(ms))?)?;
            g.set("__chirp", Function::new(ctx.clone(), |from: f64, to: f64| chirp(from, to))?)?;
            g.set("__invoke", Function::new(ctx.clone(), move |name: String, args: String| -> Option<String> {
                match name.as_str() {
                    "get_app_state" => Some(first_state.clone()),
                    "break_taken" => {
                        answered();
                        None
                    }
                    "report_bench_frames" => {
                        bench(args);
                        None
                    }
                    _ => None,
                }
            })?)?;
            Ok(())
        };
        bind().map_err(|_| told(&ctx, "bind"))?;
        load(&ctx, ENGINE)?;
        load(&ctx, &[
            ("toys.js", include_str!("../../../web/engine/toys.js")),
            ("guests.js", include_str!("../../../web/engine/guests.js")),
            ("overlay.js", include_str!("../../../web/overlay.js")),
        ])
    })?;

    // Whatever a promise put off has to run before the next picture.
    let settle = || while let Ok(true) = rt.execute_pending_job() {};
    let tell = |name: &str, body: Option<String>| {
        cx.with(|ctx| {
            if let Ok(f) = ctx.globals().get::<_, Function>("__event") {
                if f.call::<_, ()>((name, body)).is_err() {
                    eprintln!("stage: {}", told(&ctx, name));
                }
            }
        });
        settle();
    };
    settle();

    let mut looked = Instant::now() - Duration::from_secs(1);
    let mut last = String::new();
    let mut waiting = 0.0f64;
    loop {
        // 1. Messages from the app, and a hand on the paper ball or the card.
        let step = shared.borrow_mut().screen.rest(waiting, &rx);
        match step {
            Ok(m) => {
                let mut next = Some(m);
                while let Some(m) = next.take() {
                    match m {
                        Message::State(json) => {
                            last.clear();
                            tell("state-changed", Some(json));
                        }
                        Message::Feel(json) => tell("feel", Some(json)),
                        Message::Treat(json) => tell("treat", Some(json)),
                        Message::ScreenshotsChanged(v) => shared.borrow_mut().screen.in_screenshots(v),
                    }
                    next = match rx.try_recv() {
                        Ok(m) => Some(m),
                        Err(TryRecvError::Empty) => None,
                        Err(TryRecvError::Disconnected) => return Ok(()),
                    };
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return Ok(()),
        }
        let grabbed = shared.borrow_mut().screen.grabbed();
        match grabbed {
            Some(BALL) => tell("toy-grab", None),
            Some(CARD) => tell("card-touch", None),
            _ => {}
        }

        // 2. Where the pointer is. 0 means once for every picture, less than 0 means never.
        let pace = poll.get();
        if pace >= 0.0 && looked.elapsed().as_secs_f64() * 1000.0 + 1.0 >= pace {
            looked = Instant::now();
            if let Ok(json) = serde_json::to_string(&look()) {
                if json != last {
                    tell("platform-tick", Some(json.clone()));
                    last = json;
                }
            }
        }

        // 3. Whatever is due: the next picture, a timer, or nothing.
        let next: f64 = cx.with(|ctx| {
            ctx.globals()
                .get::<_, Function>("__pump")
                .and_then(|f| f.call(()))
                .unwrap_or_else(|_| {
                    eprintln!("stage: {}", told(&ctx, "pump"));
                    100.0
                })
        });
        settle();
        let pace = poll.get();
        let until_frame = if next < 0.0 { f64::INFINITY } else { next };
        let until_look = match pace {
            p if p < 0.0 => f64::INFINITY,
            0.0 if next >= 0.0 => f64::INFINITY, // the next picture brings its own look
            p => (p.max(50.0) - looked.elapsed().as_secs_f64() * 1000.0).max(0.0),
        };
        waiting = until_frame.min(until_look);
    }
}

/// Runs the shared walking test on every pet file in a folder, in the same interpreter the animal lives in.
pub fn selftest(files: Vec<(String, String)>) -> Result<String, String> {
    thread::Builder::new()
        .stack_size(8 << 20)
        .spawn(move || {
            let (_rt, cx) = engine()?;
            cx.with(|ctx| {
                basics(&ctx, Instant::now()).map_err(|_| told(&ctx, "bind"))?;
                load(&ctx, ENGINE)?;
                load(&ctx, &[("parity.js", include_str!("../../../web/shared/parity.js"))])?;
                let list = serde_json::to_string(&files).map_err(|e| e.to_string())?;
                ctx.globals().set("__files", list).map_err(|e| e.to_string())?;
                ctx.eval::<String, _>("JSON.stringify(Object.fromEntries(JSON.parse(__files).map(([n, t]) => [n, Parity.run(t)])))")
                    .map_err(|_| told(&ctx, "parity"))
            })
        })
        .map_err(|e| e.to_string())?
        .join()
        .map_err(|_| "the self test stopped".to_string())?
}

/// A short whistle that slides from one pitch to another, as 16-bit samples.
const RATE: u32 = 22050;
fn whistle(from: f64, to: f64) -> Vec<i16> {
    let (mut phase, n) = (0.0f64, RATE as usize / 5);
    (0..n)
        .map(|i| {
            let t = i as f64 / RATE as f64;
            phase = (phase + from * (to / from).powf((t / 0.13).min(1.0)) / RATE as f64).fract();
            let loud = if t < 0.02 { 0.0001 * 900f64.powf(t / 0.02) } else { 0.09 * (0.0001f64 / 0.09).powf((t - 0.02) / 0.17) };
            ((4.0 * (phase - 0.5).abs() - 1.0) * loud * 32767.0) as i16
        })
        .collect()
}

#[cfg(windows)]
fn chirp(from: f64, to: f64) {
    self::windows::play(&whistle(from, to), RATE);
}

#[cfg(target_os = "linux")]
fn chirp(from: f64, to: f64) {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let bytes: Vec<u8> = whistle(from, to).iter().flat_map(|v| v.to_le_bytes()).collect();
    thread::spawn(move || {
        let rate = format!("--rate={RATE}");
        let ways: [(&str, Vec<&str>); 2] = [
            ("pacat", vec!["--format=s16le", &rate, "--channels=1"]),
            ("aplay", vec!["-q", "-f", "S16_LE", "-r", "22050", "-c", "1", "-"]),
        ];
        for (name, args) in ways {
            if let Ok(mut p) = Command::new(name).args(args).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() {
                if let Some(mut i) = p.stdin.take() {
                    let _ = i.write_all(&bytes);
                }
                if p.wait().is_ok_and(|s| s.success()) {
                    return;
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_whistle_is_short_and_quiet() {
        let w = whistle(620.0, 880.0);
        assert_eq!(w.len(), 4410);
        assert!(w.iter().all(|v| v.abs() < 3200));
        assert!(w.iter().any(|v| v.abs() > 1500));
    }

    #[test]
    fn the_engine_loads_and_a_cat_walks() {
        let cat = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../accept/pets/ready-cat.smudgel")).unwrap();
        let out = selftest(vec![("cat".into(), cat)]).unwrap();
        assert!(out.contains("\"path\""), "{out}");
    }
}
