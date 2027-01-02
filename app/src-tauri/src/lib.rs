pub mod config;
pub mod feel;
pub mod pet_validate;
pub mod platform;
#[cfg(any(windows, target_os = "linux"))]
pub mod stage;
pub mod storage;

use config::{load_config, verify_receipt_json, AppConfig, ReceiptCheck};
use pet_validate::validate_pet_value;
use platform::PlatformSnapshot;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use storage::{
    atomic_write, delete_pet, export_all_zip, export_pet, import_pet_path, import_pet_text,
    init_storage, list_pets, load_settings, receipt_path, save_pet, save_settings, AppSettings,
    ImportResult, PetSummary,
};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const READY_ANIMALS: &[&str] = &[
    "ready:cat",
    "ready:dog",
    "ready:mouse",
    "ready:rabbit",
    "ready:duck",
    "ready:frog",
    "ready:capybara",
    "ready:spider",
];

#[derive(Debug, Clone, Default)]
pub struct CliArgs {
    pub data_dir: Option<PathBuf>,
    pub selftest_dir: Option<PathBuf>,
    pub selftest_out: Option<PathBuf>,
    pub import_file: Option<PathBuf>,
    pub overlay_mode: String, // "small" or "fullscreen"
    pub show_in_screenshots: bool,
    pub no_main: bool,
    pub open_file: Option<PathBuf>,
    pub bench_out: Option<PathBuf>,
    pub offscreen: bool,
    pub pointer_file: Option<PathBuf>,
    pub visit_limit_ms: Option<u64>,
    pub test_config: Option<PathBuf>,
    pub frames_dir: Option<PathBuf>,
    pub treat: Option<String>, // given two seconds after the start
    pub feel_file: Option<PathBuf>, // [[ms, {"music": true, "level": 0.6}], ...]
    pub finish_erase: Option<u32>,
}

#[derive(Debug, Clone)]
pub struct PointerScript {
    points: Vec<[f64; 7]>, // [ms, x, y, left button, full-screen program, typing, wheel so far] sorted by ms
    screens: Vec<[f64; 6]>, // [x, y, width, height, taskbar, scaling] in real pixels; the pointer decides which one counts
    started_at: Instant,
}

impl PointerScript {
    pub fn load(path: &Path) -> Result<Self, String> {
        let raw = fs::read_to_string(path).map_err(|e| format!("failed to read --pointer file: {e}"))?;
        // Either the points alone, or {"points": [...], "screens": [...]}.
        let bad = |e: serde_json::Error| format!("invalid --pointer JSON: {e}");
        let mut all: Value = serde_json::from_str(&raw).map_err(bad)?;
        let mut screens: Vec<[f64; 6]> = vec![[0.0, 0.0, 1280.0, 720.0, 40.0, 1.0]];
        if all.is_object() {
            if !all["screens"].is_null() {
                screens = serde_json::from_value(all["screens"].take()).map_err(bad)?;
            }
            all = all["points"].take();
        }
        if screens.is_empty() {
            return Err("--pointer file must name at least one screen".to_string());
        }
        let rows: Vec<Vec<f64>> = serde_json::from_value(all).map_err(bad)?;
        let at = |r: &Vec<f64>, i: usize| r.get(i).copied().unwrap_or(0.0);
        let mut points: Vec<[f64; 7]> = rows.iter().map(|r| std::array::from_fn(|i| at(r, i))).collect();
        if points.is_empty() {
            return Err("--pointer file must contain at least one [ms, x, y] or [ms, x, y, button] point".to_string());
        }
        points.sort_by(|a, b| a[0].partial_cmp(&b[0]).unwrap_or(std::cmp::Ordering::Equal));
        Ok(Self {
            points,
            screens,
            started_at: Instant::now(),
        })
    }

    pub fn sample_now(&self) -> (PlatformSnapshot, f64) {
        let elapsed_ms = self.started_at.elapsed().as_secs_f64() * 1000.0;
        let mut chosen = self.points[0];
        let mut last_change_ms = self.points[0][0];
        let mut prev_xy = (self.points[0][1], self.points[0][2]);
        for p in &self.points {
            if p[0] <= elapsed_ms {
                if (p[1] - prev_xy.0).abs() >= 1.0 || (p[2] - prev_xy.1).abs() >= 1.0 {
                    last_change_ms = p[0];
                    prev_xy = (p[1], p[2]);
                }
                chosen = *p;
            } else {
                break;
            }
        }
        let idle_ms = (elapsed_ms - last_change_ms).max(0.0);
        let (px, py) = (chosen[1], chosen[2]);
        let on = |s: &&[f64; 6]| px >= s[0] && px < s[0] + s[2] && py >= s[1] && py < s[1] + s[3];
        let [x, y, w, h, bar, scale] = *self.screens.iter().find(on).unwrap_or(&self.screens[0]);
        let snap = PlatformSnapshot {
            pointer_x: chosen[1],
            pointer_y: chosen[2],
            pointer_ok: true,
            button_down: chosen[3] > 0.0,
            mon_x: x,
            mon_y: y,
            mon_w: w,
            mon_h: h,
            work_x: x,
            work_y: y,
            work_w: w,
            work_h: h - bar,
            dpi_scale: scale,
            fullscreen_active: chosen[4] > 0.0,
            likely_typing: chosen[5] > 0.0,
            reduce_motion: false,
            wayland_unsupported: false,
            scroll: chosen[6],
            screens: self.screens.len() as u32,
        };
        (snap, idle_ms)
    }
}

#[derive(Debug, Default)]
pub struct VisitState {
    pub active_visit_pet_id: Option<String>,
    pub started_at: Option<Instant>,
    pub expired: bool,
}

pub fn parse_cli(args: &[String]) -> CliArgs {
    let mut out = CliArgs {
        overlay_mode: "fullscreen".to_string(),
        ..Default::default()
    };
    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--data" => {
                if let Some(v) = args.get(i + 1) {
                    out.data_dir = Some(PathBuf::from(v));
                    i += 2;
                    continue;
                }
            }
            "--selftest" => {
                if let (Some(dir), Some(file)) = (args.get(i + 1), args.get(i + 2)) {
                    out.selftest_dir = Some(PathBuf::from(dir));
                    out.selftest_out = Some(PathBuf::from(file));
                    i += 3;
                    continue;
                }
            }
            "--import" => {
                if let Some(v) = args.get(i + 1) {
                    out.import_file = Some(PathBuf::from(v));
                    i += 2;
                    continue;
                }
            }
            "--overlay-mode" => {
                if let Some(v) = args.get(i + 1) {
                    if v == "small" || v == "fullscreen" {
                        out.overlay_mode = v.clone();
                    }
                    i += 2;
                    continue;
                }
            }
            "--show-in-screenshots" => {
                out.show_in_screenshots = true;
            }
            "--no-main" => {
                out.no_main = true;
            }
            "--offscreen" => {
                out.offscreen = true;
            }
            "--pointer" => {
                if let Some(v) = args.get(i + 1) {
                    out.pointer_file = Some(PathBuf::from(v));
                    i += 2;
                    continue;
                }
            }
            "--visit-limit-ms" => {
                if let Some(v) = args.get(i + 1) {
                    out.visit_limit_ms = v.parse::<u64>().ok();
                    i += 2;
                    continue;
                }
            }
            "--test-config" => {
                if let Some(v) = args.get(i + 1) {
                    out.test_config = Some(PathBuf::from(v));
                    i += 2;
                    continue;
                }
            }
            "--treat" => {
                if let Some(v) = args.get(i + 1) {
                    out.treat = Some(v.clone());
                    i += 2;
                    continue;
                }
            }
            "--frames" => {
                if let Some(v) = args.get(i + 1) {
                    out.frames_dir = Some(PathBuf::from(v));
                    i += 2;
                    continue;
                }
            }
            "--feel" => {
                if let Some(v) = args.get(i + 1) {
                    out.feel_file = Some(PathBuf::from(v));
                    i += 2;
                    continue;
                }
            }
            "--finish-erase" => {
                if let Some(v) = args.get(i + 1) {
                    out.finish_erase = v.parse().ok();
                    i += 2;
                    continue;
                }
            }
            "--bench-out" => {
                if let Some(v) = args.get(i + 1) {
                    out.bench_out = Some(PathBuf::from(v));
                    i += 2;
                    continue;
                }
            }
            s if !s.starts_with('-') && s.to_ascii_lowercase().ends_with(".smudgel") => {
                out.open_file = Some(PathBuf::from(s));
            }
            _ => {}
        }
        i += 1;
    }
    out
}

pub struct AppState {
    pub config: AppConfig,
    pub cli: CliArgs,
    pub data_dir: PathBuf,
    pub settings: Mutex<AppSettings>,
    pub hidden: AtomicBool,
    pub overlay_hwnd: AtomicIsize,
    pub sleeping: AtomicBool,
    pub hotkey_active: Mutex<String>,
    pub hotkey_error: Mutex<String>,
    pub stop_poll: AtomicBool,
    pub last_snap: Mutex<PlatformSnapshot>,
    pub pointer_script: Option<PointerScript>,
    pub visit: Mutex<VisitState>,
    pub visit_limit: Duration,
    pub offscreen_origin: (i32, i32),
    pub tray_gen: AtomicU8,
    pub quit_requested: AtomicBool,
    pub erase_requested: AtomicBool,
    /// It was clicked while it asked for a break.
    pub break_taken: AtomicBool,
    /// A file opened from outside, kept until the window can say what came of it.
    pub arrived: Mutex<Option<Value>>,
    #[cfg(any(windows, target_os = "linux"))]
    pub stage: std::sync::OnceLock<stage::Handle>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStatePayload {
    pub settings: AppSettings,
    pub pets: Vec<PetSummary>,
    pub active_pet: Value,
    pub active_pet_id: String,
    pub hidden: bool,
    pub hotkey_error: String,
    pub overlay_mode: String,
    pub data_dir: String,
    pub receipt: ReceiptCheck,
    pub wayland_unsupported: bool,
    pub reduce_motion: bool,
    pub initial_snap: PlatformSnapshot,
    pub offscreen: bool,
    pub bench_enabled: bool,
    pub gate_enabled: bool,
    pub gate_price_usd: Option<f64>,
    pub visit_remaining_secs: Option<u64>,
    pub visit_expired: bool,
    pub os: String,
}

fn blank_ready_pet(animal: &str, style: &str) -> Value {
    let mut id_bytes = format!("ready_{animal}");
    while id_bytes.len() < 22 {
        id_bytes.push('_');
    }
    id_bytes.truncate(22);
    let raw = json!({
        "kind": "pet",
        "v": 1,
        "engine": 1,
        "id": id_bytes,
        "body": {
            "name": "",
            "animal": animal,
            "look": if style == "above" { json!({ "view": "above" }) } else { json!({}) },
            "tune": { "size": 100, "outline": 50, "follow": 35, "nerve": 60, "sound": false }
        },
        "parent": null,
        "marks": []
    });
    validate_pet_value(raw).unwrap_or(json!({}))
}

fn resolve_active_pet(data_dir: &Path, active_id: &str, style: &str) -> (String, Value) {
    if let Some(name) = active_id.strip_prefix("ready:") {
        if READY_ANIMALS.contains(&active_id) {
            return (active_id.to_string(), blank_ready_pet(name, style));
        }
    }
    let pets = storage::list_pets(data_dir);
    if let Some(found) = pets.into_iter().find(|p| p.id == active_id) {
        return (found.id, found.file);
    }
    ("ready:cat".to_string(), blank_ready_pet("cat", style))
}

fn check_saved_receipt(data_dir: &Path, cfg: &AppConfig) -> ReceiptCheck {
    if !cfg.own_drawing_pass.enabled {
        return ReceiptCheck {
            valid: true,
            reason: String::new(),
            product: String::new(),
            issued: String::new(),
        };
    }
    let p = receipt_path(data_dir);
    if !p.exists() {
        return ReceiptCheck {
            valid: false,
            reason: String::new(),
            product: String::new(),
            issued: String::new(),
        };
    }
    match fs::read_to_string(&p) {
        Ok(raw) => verify_receipt_json(&raw, cfg),
        Err(_) => ReceiptCheck {
            valid: false,
            reason: "Could not read saved receipt.".to_string(),
            product: String::new(),
            issued: String::new(),
        },
    }
}

fn get_hwnd(window: &tauri::WebviewWindow) -> isize {
    #[cfg(windows)]
    {
        window.hwnd().map(|h| h.0 as isize).unwrap_or(0)
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        0
    }
}

fn is_own_drawing(pet: &Value) -> bool {
    pet.get("body")
        .and_then(|b| b.get("animal"))
        .and_then(|a| a.as_str())
        == Some("yours")
}

fn is_pet_allowed(state: &AppState, pet: &Value) -> bool {
    if !state.config.own_drawing_pass.enabled || !is_own_drawing(pet) {
        return true;
    }
    check_saved_receipt(&state.data_dir, &state.config).valid
}

fn sync_visit_timer(state: &AppState) {
    let (active_id, active_pet) = {
        let s = state.settings.lock().unwrap();
        resolve_active_pet(&state.data_dir, &s.active_pet_id, &s.style)
    };
    let allowed = is_pet_allowed(state, &active_pet);
    if allowed {
        {
            let mut s = state.settings.lock().unwrap();
            if s.last_allowed_pet_id != active_id {
                s.last_allowed_pet_id = active_id;
                let _ = save_settings(&state.data_dir, &s);
            }
        }
        let mut vs = state.visit.lock().unwrap();
        vs.active_visit_pet_id = None;
        vs.started_at = None;
        // Keep `expired` flag until next user action so the main window can display the notice if open.
    } else {
        let mut vs = state.visit.lock().unwrap();
        if vs.active_visit_pet_id.as_deref() != Some(active_id.as_str()) || vs.started_at.is_none() {
            vs.active_visit_pet_id = Some(active_id);
            vs.started_at = Some(Instant::now());
            vs.expired = false;
        }
    }
}

fn clear_visit_expired(state: &AppState) {
    let mut vs = state.visit.lock().unwrap();
    vs.expired = false;
}

#[cfg(target_os = "windows")]
fn webview_data_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("webview")
}

#[cfg(target_os = "windows")]
fn webview_browser_args(offscreen: bool) -> Option<String> {
    if !offscreen {
        return None;
    }
    let existing = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
    let extra = "--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling";
    if existing.trim().is_empty() {
        Some(extra.to_string())
    } else {
        Some(format!("{} {}", existing.trim(), extra))
    }
}

fn build_state_payload(state: &AppState) -> AppStatePayload {
    let settings = state.settings.lock().unwrap().clone();
    let pets = list_pets(&state.data_dir);
    let (active_id, active_pet) = resolve_active_pet(&state.data_dir, &settings.active_pet_id, &settings.style);
    let snap = state.last_snap.lock().unwrap().clone();
    let hotkey_error = state.hotkey_error.lock().unwrap().clone();
    let receipt = check_saved_receipt(&state.data_dir, &state.config);
    let (visit_remaining_secs, visit_expired) = {
        let vs = state.visit.lock().unwrap();
        let rem = vs.started_at.map(|t| {
            let elapsed = t.elapsed();
            if elapsed >= state.visit_limit {
                0
            } else {
                (state.visit_limit - elapsed).as_secs()
            }
        });
        (rem, vs.expired)
    };
    let gate_enabled = state.config.own_drawing_pass.enabled;
    let gate_price_usd = if gate_enabled {
        state.config.own_drawing_pass.price_usd
    } else {
        None
    };
    AppStatePayload {
        settings,
        pets,
        active_pet,
        active_pet_id: active_id,
        hidden: state.hidden.load(Ordering::Relaxed),
        hotkey_error,
        overlay_mode: state.cli.overlay_mode.clone(),
        data_dir: state.data_dir.display().to_string(),
        receipt,
        wayland_unsupported: snap.wayland_unsupported,
        reduce_motion: snap.reduce_motion,
        initial_snap: snap,
        offscreen: state.cli.offscreen,
        bench_enabled: state.cli.bench_out.is_some(),
        gate_enabled,
        gate_price_usd,
        visit_remaining_secs,
        visit_expired,
        os: std::env::consts::OS.to_string(),
    }
}

fn emit_overlay_update(app: &AppHandle, state: &AppState) {
    let payload = build_state_payload(state);
    let _ = app.emit("state-changed", &payload);
    #[cfg(any(windows, target_os = "linux"))]
    if let Some(stage) = state.stage.get() {
        stage.send(stage::Message::State(stage_state(payload)));
    }
}

/// The animal has no use for the whole shelf, only for the one that is out.
#[cfg(any(windows, target_os = "linux"))]
fn stage_state(mut payload: AppStatePayload) -> String {
    payload.pets.clear();
    serde_json::to_string(&payload).unwrap_or_else(|_| "{}".into())
}

/// The menu by the clock speaks the language chosen in the app, from the same words.
fn word(lang: &str, key: &str) -> String {
    static WORDS: std::sync::OnceLock<HashMap<&'static str, HashMap<String, String>>> = std::sync::OnceLock::new();
    let all = WORDS.get_or_init(|| {
        [
            ("en", include_str!("../../web/lang/en.json")),
            ("zh", include_str!("../../web/lang/zh.json")),
            ("ko", include_str!("../../web/lang/ko.json")),
            ("ja", include_str!("../../web/lang/ja.json")),
        ]
        .into_iter()
        .map(|(l, t)| {
            let mut w: HashMap<String, String> = serde_json::from_str(t).unwrap_or_default();
            w.retain(|k, _| k.starts_with("app.tray.") || k.starts_with("a."));
            (l, w)
        })
        .collect()
    });
    all.get(lang).and_then(|w| w.get(key)).or_else(|| all["en"].get(key)).cloned().unwrap_or_else(|| key.to_string())
}

fn rebuild_tray_menu(app: &AppHandle, state: &AppState) {
    if state.cli.offscreen {
        return;
    }
    let hidden = state.hidden.load(Ordering::Relaxed);
    let pets = list_pets(&state.data_dir);
    let (lang, resting, toy) = {
        let s = state.settings.lock().unwrap();
        (s.language.clone(), s.resting, s.toy.clone())
    };
    let say = |key: &str| word(&lang, key);

    let mut animal_items: Vec<Box<dyn tauri::menu::IsMenuItem<tauri::Wry>>> = Vec::new();
    for id in READY_ANIMALS {
        let mut label = say(&id.replace("ready:", "a."));
        if let Some(first) = label.get_mut(0..1) {
            first.make_ascii_uppercase();
        }
        if let Ok(mi) = MenuItem::with_id(app, *id, label, true, None::<&str>) {
            animal_items.push(Box::new(mi));
        }
    }
    if !pets.is_empty() {
        if let Ok(sep) = PredefinedMenuItem::separator(app) {
            animal_items.push(Box::new(sep));
        }
        for p in pets.iter().take(40) {
            let label = if p.name.is_empty() {
                p.animal.clone()
            } else {
                p.name.clone()
            };
            let menu_id = format!("pet:{}", p.id);
            if let Ok(mi) = MenuItem::with_id(app, menu_id, label, true, None::<&str>) {
                animal_items.push(Box::new(mi));
            }
        }
    }

    let refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> =
        animal_items.iter().map(|b| b.as_ref()).collect();
    let animals_sub = match Submenu::with_items(app, say("app.tray.animals"), true, &refs) {
        Ok(s) => s,
        Err(_) => return,
    };
    let toggle_label = say(if hidden { "app.tray.show" } else { "app.tray.hide" });
    let Ok(toggle_item) = MenuItem::with_id(app, "toggle_hide", toggle_label, true, None::<&str>) else {
        return;
    };
    let Ok(settings_item) = MenuItem::with_id(app, "open_settings", say("app.tray.settings"), true, None::<&str>) else {
        return;
    };
    let Ok(sep2) = PredefinedMenuItem::separator(app) else {
        return;
    };
    let Ok(quit_item) = MenuItem::with_id(app, "quit_app", say("app.tray.quit"), true, None::<&str>) else {
        return;
    };
    let check = |id: &str, key: &str, on: bool| CheckMenuItem::with_id(app, id, say(key), true, on, None::<&str>);
    // Read in one go, before the items are made: two locks in one statement wait for each other for ever.
    let (focusing, muted) = {
        let s = state.settings.lock().unwrap();
        (s.focus_until > now_ms(), !s.sound)
    };
    let (Ok(rest_item), Ok(focus_item), Ok(mute_item)) = (
        check("rest", "app.tray.rest", resting),
        check("focus", "app.tray.focus", focusing),
        check("mute", "app.tray.mute", muted),
    ) else {
        return;
    };
    let toys = {
        let (Ok(a), Ok(b), Ok(c), Ok(d), Ok(line)) = (
            check("toy:ball", "app.tray.ball", toy == "ball"),
            check("toy:firefly", "app.tray.firefly", toy == "firefly"),
            check("toy:thread", "app.tray.thread", toy == "thread"),
            check("toy:pot", "app.tray.pot", toy == "pot"),
            PredefinedMenuItem::separator(app),
        ) else {
            return;
        };
        // On macOS every click goes through to what is below the animal, so there is no ball to pick up.
        vec![(line, if cfg!(target_os = "macos") { vec![b, c, d] } else { vec![a, b, c, d] })]
    };
    // These are part of the animal's own picture, so every system has them. The laptop belongs to the reminder in the settings.
    let gifts: Vec<_> = TREATS[..5]
        .iter()
        .filter_map(|k| MenuItem::with_id(app, format!("treat:{k}"), say(&format!("app.tray.{k}")), true, None::<&str>).ok())
        .collect();
    let gift_refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = gifts.iter().map(|b| b as _).collect();
    let Ok(gifts_sub) = Submenu::with_items(app, say("app.tray.give"), true, &gift_refs) else {
        return;
    };
    let mut items: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = vec![&animals_sub, &gifts_sub, &toggle_item, &rest_item, &focus_item, &mute_item];
    for (line, all) in &toys {
        items.push(line);
        items.extend(all.iter().map(|t| t as &dyn tauri::menu::IsMenuItem<tauri::Wry>));
    }
    items.extend([&sep2 as &dyn tauri::menu::IsMenuItem<tauri::Wry>, &settings_item, &quit_item]);
    if let Ok(menu) = Menu::with_items(app, &items) {
        if let Some(tray) = app.tray_by_id("smudgel-tray") {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

fn ensure_main_window(app: &AppHandle) {
    let st = app.state::<Arc<AppState>>();
    let offscreen = st.cli.offscreen;
    if let Some(win) = app.get_webview_window("main") {
        if !offscreen {
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_focus();
        }
        return;
    }
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Smudgel")
        .inner_size(940.0, 820.0)
        .min_inner_size(390.0, 600.0)
        .resizable(true);
    if offscreen {
        let (ox, oy) = st.offscreen_origin;
        builder = builder
            .visible(false)
            .focused(false)
            .skip_taskbar(true)
            .position(ox as f64, oy as f64);
    } else {
        builder = builder.visible(true).center();
    }
    #[cfg(target_os = "windows")]
    {
        builder = builder.data_directory(webview_data_dir(&st.data_dir));
        if let Some(args) = webview_browser_args(offscreen) {
            builder = builder.additional_browser_args(&args);
        }
    }
    if let Ok(win) = builder.build() {
        if offscreen {
            let (ox, oy) = st.offscreen_origin;
            let hwnd = get_hwnd(&win);
            platform::show_window_offscreen(hwnd, ox, oy, 940, 820);
        }
    }
}

fn toggle_hidden(app: &AppHandle, state: &Arc<AppState>, to: bool) {
    state.hidden.store(to, Ordering::Relaxed);
    #[cfg(target_os = "macos")]
    if !state.cli.offscreen {
        if let Some(ov) = app.get_webview_window("overlay") {
            if to {
                let _ = ov.hide();
            } else {
                let _ = ov.show();
                let hwnd = state.overlay_hwnd.load(Ordering::Relaxed);
                let show_cap = state.cli.show_in_screenshots
                    || state.settings.lock().unwrap().show_in_screenshots;
                platform::apply_overlay_styles(hwnd, show_cap);
            }
        }
    }
    rebuild_tray_menu(app, state);
    emit_overlay_update(app, state);
}

fn apply_hotkey(app: &AppHandle, state: &AppState, new_key: &str) -> Result<(), String> {
    if state.cli.offscreen {
        return Ok(());
    }
    let parsed: Shortcut = new_key
        .parse()
        .map_err(|_| "bad_hotkey".to_string())?;

    let mut active = state.hotkey_active.lock().unwrap();
    if *active == new_key {
        return Ok(());
    }
    let gs = app.global_shortcut();
    let old_key = active.clone();
    if !old_key.is_empty() {
        if let Ok(old_sc) = old_key.parse::<Shortcut>() {
            let _ = gs.unregister(old_sc);
        }
    }

    match gs.register(parsed) {
        Ok(()) => {
            *active = new_key.to_string();
            *state.hotkey_error.lock().unwrap() = String::new();
            Ok(())
        }
        Err(_) => {
            // Re-register old shortcut if available
            if !old_key.is_empty() {
                if let Ok(old_sc) = old_key.parse::<Shortcut>() {
                    let _ = gs.register(old_sc);
                }
            }
            *state.hotkey_error.lock().unwrap() = "taken".to_string();
            Err("taken".to_string())
        }
    }
}

fn handle_incoming_file(app: &AppHandle, state: &Arc<AppState>, path: &Path) {
    let res = import_pet_path(&state.data_dir, path, None);
    if res.ok && !res.id.is_empty() {
        clear_visit_expired(state);
        {
            let mut s = state.settings.lock().unwrap();
            s.active_pet_id = res.id.clone();
            let _ = save_settings(&state.data_dir, &s);
        }
        sync_visit_timer(state);
        rebuild_tray_menu(app, state);
        emit_overlay_update(app, state);
        // Said out loud, because a double-click that seems to do nothing is the moment people give up.
        if state.hidden.load(Ordering::Relaxed) {
            toggle_hidden(app, state, false);
        }
    }
    *state.arrived.lock().unwrap() = Some(json!({ "result": res, "path": path }));
    ensure_main_window(app);
    let _ = app.emit("external-import", ());
}

#[tauri::command]
fn get_app_state(state: State<Arc<AppState>>) -> AppStatePayload {
    build_state_payload(&state)
}

#[tauri::command]
fn list_user_pets(state: State<Arc<AppState>>) -> Vec<PetSummary> {
    list_pets(&state.data_dir)
}

#[tauri::command]
fn select_pet(app: AppHandle, state: State<Arc<AppState>>, id: String) -> Result<AppStatePayload, String> {
    clear_visit_expired(&state);
    {
        let mut s = state.settings.lock().unwrap();
        s.active_pet_id = id;
        save_settings(&state.data_dir, &s)?;
    }
    sync_visit_timer(&state);
    let _ = app.emit("hidden-changed", state.hidden.load(Ordering::Relaxed));
    if state.hidden.load(Ordering::Relaxed) {
        toggle_hidden(&app, &state, false);
    } else {
        rebuild_tray_menu(&app, &state);
        emit_overlay_update(&app, &state);
    }
    Ok(build_state_payload(&state))
}

#[tauri::command]
fn save_pet_edit(
    app: AppHandle,
    state: State<Arc<AppState>>,
    file: Value,
) -> Result<AppStatePayload, String> {
    let is_ready = file
        .get("id")
        .and_then(|v| v.as_str())
        .map(|s| s.starts_with("ready_"))
        .unwrap_or(false);

    if is_ready {
        // Editing a ready animal forks it into a user animal with a fresh 22-char id.
        let mut cloned = file.clone();
        if let Some(obj) = cloned.as_object_mut() {
            obj.insert("id".to_string(), Value::String(pet_validate::generate_id()));
        }
        let sum = save_pet(&state.data_dir, cloned)?;
        let mut s = state.settings.lock().unwrap();
        s.active_pet_id = sum.id;
        save_settings(&state.data_dir, &s)?;
    } else {
        let sum = save_pet(&state.data_dir, file)?;
        let mut s = state.settings.lock().unwrap();
        s.active_pet_id = sum.id;
        save_settings(&state.data_dir, &s)?;
    }

    sync_visit_timer(&state);
    rebuild_tray_menu(&app, &state);
    emit_overlay_update(&app, &state);
    Ok(build_state_payload(&state))
}

#[tauri::command]
fn remove_pet(
    app: AppHandle,
    state: State<Arc<AppState>>,
    id: String,
) -> Result<AppStatePayload, String> {
    delete_pet(&state.data_dir, &id)?;
    {
        let mut s = state.settings.lock().unwrap();
        if s.active_pet_id == id {
            s.active_pet_id = "ready:cat".to_string();
        }
        if s.last_allowed_pet_id == id {
            s.last_allowed_pet_id = "ready:cat".to_string();
        }
        save_settings(&state.data_dir, &s)?;
    }
    sync_visit_timer(&state);
    rebuild_tray_menu(&app, &state);
    emit_overlay_update(&app, &state);
    Ok(build_state_payload(&state))
}

#[tauri::command]
fn import_pet_file(
    app: AppHandle,
    state: State<Arc<AppState>>,
    path: String,
    mode: Option<String>,
) -> ImportResult {
    let res = import_pet_path(&state.data_dir, Path::new(&path), mode.as_deref());
    if res.ok && !res.id.is_empty() {
        clear_visit_expired(&state);
        let mut s = state.settings.lock().unwrap();
        s.active_pet_id = res.id.clone();
        let _ = save_settings(&state.data_dir, &s);
        drop(s);
        sync_visit_timer(&state);
        rebuild_tray_menu(&app, &state);
        emit_overlay_update(&app, &state);
    }
    res
}

#[tauri::command]
fn import_pet_content(
    app: AppHandle,
    state: State<Arc<AppState>>,
    text: String,
    mode: Option<String>,
) -> ImportResult {
    let res = import_pet_text(&state.data_dir, &text, mode.as_deref());
    if res.ok && !res.id.is_empty() {
        clear_visit_expired(&state);
        let mut s = state.settings.lock().unwrap();
        s.active_pet_id = res.id.clone();
        let _ = save_settings(&state.data_dir, &s);
        drop(s);
        sync_visit_timer(&state);
        rebuild_tray_menu(&app, &state);
        emit_overlay_update(&app, &state);
    }
    res
}

#[tauri::command]
fn export_pet_file(
    state: State<Arc<AppState>>,
    id: String,
    out_path: String,
) -> Result<(), String> {
    if let Some(name) = id.strip_prefix("ready:") {
        let pet = blank_ready_pet(name, &state.settings.lock().unwrap().style);
        let bytes = serde_json::to_vec(&pet).map_err(|e| e.to_string())?;
        return atomic_write(Path::new(&out_path), &bytes);
    }
    export_pet(&state.data_dir, &id, Path::new(&out_path))
}

#[tauri::command]
fn export_all_pets_zip(state: State<Arc<AppState>>, out_path: String) -> Result<usize, String> {
    export_all_zip(&state.data_dir, Path::new(&out_path))
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<Arc<AppState>>,
    patch: Value,
) -> Result<AppStatePayload, String> {
    let mut new_hotkey: Option<String> = None;
    let mut new_autostart: Option<bool> = None;
    let mut new_capture: Option<bool> = None;

    {
        let mut s = state.settings.lock().unwrap();
        if let Some(v) = patch.get("startWithComputer").and_then(|x| x.as_bool()) {
            s.start_with_computer = v;
            s.autostart_asked = true;
            new_autostart = Some(v);
        }
        if let Some(v) = patch.get("autostartAsked").and_then(|x| x.as_bool()) {
            s.autostart_asked = v;
        }
        if let Some(v) = patch.get("sound").and_then(|x| x.as_bool()) {
            s.sound = v;
        }
        if let Some(v) = patch.get("hotkey").and_then(|x| x.as_str()) {
            let trimmed = v.trim();
            if !trimmed.is_empty() && trimmed != s.hotkey {
                new_hotkey = Some(trimmed.to_string());
            }
        }
        if let Some(v) = patch.get("hideInFullscreen").and_then(|x| x.as_bool()) {
            s.hide_in_fullscreen = v;
        }
        if let Some(v) = patch.get("hideWhileTyping").and_then(|x| x.as_bool()) {
            s.hide_while_typing = v;
        }
        if let Some(v) = patch.get("showInScreenshots").and_then(|x| x.as_bool()) {
            s.show_in_screenshots = v;
            new_capture = Some(v);
        }
        if let Some(v) = patch.get("language").and_then(|x| x.as_str()) {
            if matches!(v, "en" | "zh" | "ko" | "ja") {
                s.language = v.to_string();
            }
        }
        if let Some(v) = patch.get("resting").and_then(|x| x.as_bool()) {
            s.resting = v;
            if v {
                s.focus_until = 0;
            }
        }
        if let Some(v) = patch.get("toy").and_then(|x| x.as_str()) {
            if matches!(v, "none" | "ball" | "firefly" | "thread" | "pot") {
                s.toy = v.to_string();
                // Nobody plays while it is told to rest.
                if v != "none" {
                    s.resting = false;
                }
            }
        }
        if let Some(v) = patch.get("reacts").and_then(|x| x.as_bool()) {
            s.reacts = v;
        }
        if let Some(v) = patch.get("focusMinutes").and_then(|x| x.as_u64()) {
            s.focus_until = if v == 0 { 0 } else { now_ms() + v.min(240) * 60_000 };
            if v != 0 {
                s.resting = false;
            }
        }
        if let Some(v) = patch.get("breakEvery").and_then(|x| x.as_u64()) {
            s.break_every = v.min(240) as u32;
        }
        if let Some(v) = patch.get("breakLater").and_then(|x| x.as_u64()) {
            s.break_later = v.clamp(1, 120) as u32;
        }
        if let (Some(name), Some(ink)) = (patch.get("callMe").and_then(|x| x.as_str()), patch.get("callInk").and_then(|x| x.as_str())) {
            if ink.len() <= 24_000 && ink.bytes().all(|b| b.is_ascii_digit() || b == b' ') {
                s.call_me = name.chars().filter(|c| !c.is_control()).take(16).collect();
                s.call_ink = if s.call_me.is_empty() { String::new() } else { ink.to_string() };
            }
        }
        if let Some(v) = patch.get("style").and_then(|x| x.as_str()) {
            s.style = if v == "above" { v.to_string() } else { String::new() };
        }
        if let Some(v) = patch.get("firstRunDone").and_then(|x| x.as_bool()) {
            s.first_run_done = v;
        }
        save_settings(&state.data_dir, &s)?;
    }

    if let Some(auto) = new_autostart {
        if let Ok(exe) = std::env::current_exe() {
            let _ = platform::set_autostart(auto, &exe);
        }
    }

    if let Some(hk) = new_hotkey {
        apply_hotkey(&app, &state, &hk)?;
        let mut s = state.settings.lock().unwrap();
        s.hotkey = hk;
        save_settings(&state.data_dir, &s)?;
    }

    if let Some(cap) = new_capture {
        let effective = state.cli.show_in_screenshots || cap;
        #[cfg(any(windows, target_os = "linux"))]
        if let Some(stage) = state.stage.get() {
            stage.send(stage::Message::ScreenshotsChanged(effective));
        }
        #[cfg(target_os = "macos")]
        if !state.cli.offscreen {
            platform::set_capture_visibility(state.overlay_hwnd.load(Ordering::Relaxed), effective);
        }
    }

    rebuild_tray_menu(&app, &state);
    emit_overlay_update(&app, &state);
    Ok(build_state_payload(&state))
}

#[tauri::command]
fn set_hidden(app: AppHandle, state: State<Arc<AppState>>, hidden: bool) -> AppStatePayload {
    toggle_hidden(&app, &state, hidden);
    build_state_payload(&state)
}

/// The result of a file opened from outside the window, told once.
#[tauri::command]
fn take_arrived(state: State<Arc<AppState>>) -> Option<Value> {
    state.arrived.lock().unwrap().take()
}

#[tauri::command]
fn open_data_folder(state: State<Arc<AppState>>) -> Result<(), String> {
    platform::open_folder(&state.data_dir)
}

#[tauri::command]
fn open_uninstall_page() -> Result<(), String> {
    platform::open_uninstall_page()
}

/// Removes every saved animal, the settings and the start-up entry, then closes the app.
/// The settings window keeps files of its own open until it is gone, so a second copy of the app finishes the job.
#[tauri::command]
fn erase_everything(app: AppHandle, state: State<Arc<AppState>>) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    if state.cli.data_dir.is_none() {
        let _ = platform::set_autostart(false, &exe);
    }
    std::process::Command::new(&exe)
        .arg("--data")
        .arg(&state.data_dir)
        .args(["--finish-erase", &std::process::id().to_string()])
        .spawn()
        .map_err(|e| e.to_string())?;
    state.erase_requested.store(true, Ordering::Relaxed);
    state.stop_poll.store(true, Ordering::Relaxed);
    state.quit_requested.store(true, Ordering::Relaxed);
    app.exit(0);
    Ok(())
}

/// Only what the app itself put there is deleted, so a folder that also holds something else keeps it.
fn finish_erase(data_dir: &Path) {
    const OURS: &[&str] = &["pets", "history", "backups", "webview", "EBWebView", "library.json", "settings.json", "receipt.json", "pets.json", "last-import.json"];
    for _ in 0..60 {
        thread::sleep(Duration::from_millis(250));
        let mut left = false;
        for name in OURS {
            let p = data_dir.join(name);
            if p.is_dir() {
                let _ = fs::remove_dir_all(&p);
            } else if p.exists() {
                let _ = fs::remove_file(&p);
            }
            left |= p.exists();
        }
        if !left {
            break;
        }
    }
    let _ = fs::remove_dir(data_dir); // stays when anything else is in it
}

#[tauri::command]
fn open_studio(state: State<Arc<AppState>>) -> Result<(), String> {
    if state.config.studio_url.is_empty() {
        return Err("No studio URL configured.".to_string());
    }
    platform::open_url_in_browser(&state.config.studio_url)
}

#[tauri::command]
fn import_receipt_file(
    app: AppHandle,
    state: State<Arc<AppState>>,
    path: String,
) -> ReceiptCheck {
    let meta = match fs::metadata(&path) {
        Ok(m) => m,
        Err(_) => {
            return ReceiptCheck {
                valid: false,
                reason: "Could not read receipt file.".to_string(),
                product: String::new(),
                issued: String::new(),
            }
        }
    };
    if meta.len() > 16 * 1024 {
        return ReceiptCheck {
            valid: false,
            reason: "Receipt file is too large.".to_string(),
            product: String::new(),
            issued: String::new(),
        };
    }
    let text = match fs::read_to_string(&path) {
        Ok(s) => s,
        Err(_) => {
            return ReceiptCheck {
                valid: false,
                reason: "Could not read receipt file.".to_string(),
                product: String::new(),
                issued: String::new(),
            }
        }
    };
    let check = verify_receipt_json(&text, &state.config);
    if check.valid {
        let _ = atomic_write(&receipt_path(&state.data_dir), text.as_bytes());
        clear_visit_expired(&state);
        sync_visit_timer(&state);
        emit_overlay_update(&app, &state);
    }
    check
}

/// Only the web view version of the animal, on macOS, asks to be moved.
#[tauri::command]
fn move_overlay_rect(state: State<Arc<AppState>>, x: i32, y: i32, w: i32, h: i32) {
    #[cfg(target_os = "macos")]
    if !state.cli.offscreen {
        platform::move_overlay_physical(state.overlay_hwnd.load(Ordering::Relaxed), x, y, w, h);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (state, x, y, w, h);
}

#[tauri::command]
fn set_overlay_sleeping(state: State<Arc<AppState>>, sleeping: bool) {
    state.sleeping.store(sleeping, Ordering::Relaxed);
}

#[tauri::command]
fn report_bench_frames(state: State<Arc<AppState>>, data: Value) {
    if let Some(out) = &state.cli.bench_out {
        if let Ok(bytes) = serde_json::to_vec_pretty(&data) {
            let _ = atomic_write(out, &bytes);
        }
    }
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    ensure_main_window(&app);
}

/// Every pet file in a folder. One that is far too large becomes a stand-in that is still too large to be accepted.
fn selftest_files(folder: &Path) -> Result<Vec<(String, String)>, String> {
    let mut paths: Vec<PathBuf> = fs::read_dir(folder)
        .map_err(|e| format!("read_dir failed: {e}"))?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("smudgel"))
        .collect();
    paths.sort();
    let mut files = Vec::new();
    for p in paths {
        let name = p.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string();
        let big = fs::metadata(&p).map_err(|e| e.to_string())?.len() > 2 * 1024 * 1024;
        files.push((name, if big { "x".repeat(300_000) } else { fs::read_to_string(&p).unwrap_or_default() }));
    }
    Ok(files)
}

fn run_one_shot_import(cli: &CliArgs) {
    let data_dir = cli
        .data_dir
        .clone()
        .unwrap_or_else(|| std::env::temp_dir().join("smudgel-import"));
    let _ = init_storage(&data_dir);
    let import_file = cli.import_file.as_ref().unwrap();
    let res = import_pet_path(&data_dir, import_file, None);
    let out = json!({
        "ok": res.ok,
        "error": res.error,
        "id": res.id,
        "status": res.status,
    });
    if let Ok(bytes) = serde_json::to_vec_pretty(&out) {
        let _ = atomic_write(&data_dir.join("last-import.json"), &bytes);
    }
}

#[cfg(any(windows, target_os = "linux"))]
fn run_selftest(cli: &CliArgs) {
    let done = selftest_files(cli.selftest_dir.as_ref().unwrap())
        .and_then(stage::selftest)
        .and_then(|out| fs::write(cli.selftest_out.as_ref().unwrap(), out).map_err(|e| e.to_string()));
    if let Err(e) = done {
        eprintln!("selftest error: {e}");
        std::process::exit(1);
    }
}

#[cfg(target_os = "macos")]
struct SelftestState {
    folder: PathBuf,
    out_file: PathBuf,
}

#[cfg(target_os = "macos")]
#[tauri::command]
fn selftest_get_files(st: State<SelftestState>) -> Result<Vec<Value>, String> {
    Ok(selftest_files(&st.folder)?.into_iter().map(|(name, text)| json!({ "name": name, "text": text })).collect())
}

#[cfg(target_os = "macos")]
#[tauri::command]
fn selftest_finish(app: AppHandle, st: State<SelftestState>, results: HashMap<String, Value>) {
    if let Ok(bytes) = serde_json::to_vec_pretty(&results) {
        let _ = atomic_write(&st.out_file, &bytes);
    }
    app.exit(0);
}

#[cfg(target_os = "macos")]
fn run_selftest(cli: &CliArgs) {
    let folder = cli.selftest_dir.clone().unwrap();
    let out_file = cli.selftest_out.clone().unwrap();
    let tmp_webview = std::env::temp_dir().join(format!("smudgel-selftest-{}", std::process::id()));
    let _ = fs::create_dir_all(&tmp_webview);

    let result = tauri::Builder::default()
        .manage(SelftestState { folder, out_file })
        .invoke_handler(tauri::generate_handler![selftest_get_files, selftest_finish])
        .setup(move |app| {
            let builder =
                WebviewWindowBuilder::new(app, "selftest", WebviewUrl::App("selftest.html".into()))
                    .title("Smudgel Selftest")
                    .position(-12000.0, -12000.0)
                    .inner_size(320.0, 200.0)
                    .visible(false)
                    .focused(false)
                    .skip_taskbar(true);
            #[cfg(target_os = "windows")]
            let builder = builder.data_directory(tmp_webview.clone());
            builder.build()?;
            Ok(())
        })
        .run(app_context());

    if let Err(e) = result {
        eprintln!("selftest error: {e}");
        std::process::exit(1);
    }
}

/// Where the pointer is and what the desktop looks like, or what a test says they are.
fn look_around(state: &AppState) -> PlatformSnapshot {
    if let Some(ps) = &state.pointer_script {
        return ps.sample_now().0;
    }
    let mut s = platform::poll_snapshot(state.overlay_hwnd.load(Ordering::Relaxed));
    if state.cli.offscreen {
        s.fullscreen_active = false;
        s.likely_typing = false;
    }
    s
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn tell_feel(app: &AppHandle, state: &AppState, feel: &feel::Feel) {
    #[cfg(any(windows, target_os = "linux"))]
    {
        let _ = app;
        if let (Some(stage), Ok(json)) = (state.stage.get(), serde_json::to_string(feel)) {
            stage.send(stage::Message::Feel(json));
        }
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = state;
        let _ = app.emit_to("overlay", "feel", feel);
    }
}

/// Tells the animal to do something (engine/treats.js). asks: it is the break reminder, so a click on it counts as an answer.
fn tell_treat(app: &AppHandle, state: &AppState, kind: &str, asks: bool) {
    let body = json!({ "kind": kind, "asks": asks });
    #[cfg(any(windows, target_os = "linux"))]
    {
        let _ = app;
        if let Some(stage) = state.stage.get() {
            stage.send(stage::Message::Treat(body.to_string()));
        }
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = state;
        let _ = app.emit_to("overlay", "treat", body);
    }
}

/// The first five are in the menu. "friend" is somebody who visits (engine/guests.js).
const TREATS: [&str; 6] = ["salmon", "pillow", "box", "garden", "friend", "laptop"];

/// From the menu or the settings page. An animal that was hidden comes out for it, and quiet time ends.
fn give(app: &AppHandle, state: &Arc<AppState>, kind: &str) {
    if !TREATS.contains(&kind) {
        return;
    }
    let quiet = {
        let mut s = state.settings.lock().unwrap();
        let was = s.focus_until != 0;
        s.focus_until = 0;
        if was {
            let _ = save_settings(&state.data_dir, &s);
        }
        was
    };
    if state.hidden.load(Ordering::Relaxed) {
        toggle_hidden(app, state, false);
    } else if quiet {
        rebuild_tray_menu(app, state);
        emit_overlay_update(app, state);
    }
    tell_treat(app, state, kind, false);
}

#[tauri::command]
fn give_treat(app: AppHandle, state: State<Arc<AppState>>, kind: String) {
    give(&app, &state, &kind);
}

/// Also only for the web view on macOS: its window lets every click through, except while the pointer is on a friend's card.
#[tauri::command]
fn catch_clicks(app: AppHandle, on: bool) {
    if let Some(w) = app.get_webview_window("overlay") {
        let _ = w.set_ignore_cursor_events(!on);
    }
}

/// Only the web view version of the animal, on macOS, calls this one.
#[tauri::command]
fn break_taken(state: State<Arc<AppState>>) {
    state.break_taken.store(true, Ordering::Relaxed);
}

/// Reads loudness, load and battery on a thread of its own and passes them on when they change. Also ends quiet time.
fn start_feeling(app: AppHandle, state: Arc<AppState>) {
    let script: Vec<(u64, feel::Feel)> = state
        .cli
        .feel_file
        .as_ref()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    thread::spawn(move || {
        let start = Instant::now();
        let (mut feeler, mut senses, mut last) = (platform::Feeler::default(), feel::Senses::default(), None);
        let (mut breaks, mut counted, mut treat) = (feel::Breaks::default(), Instant::now(), state.cli.treat.clone());
        while !state.stop_poll.load(Ordering::Relaxed) {
            let (sound, reacts, until, every, later) = {
                let s = state.settings.lock().unwrap();
                (s.sound, s.reacts, s.focus_until, s.break_every, s.break_later)
            };
            if until != 0 && until <= now_ms() {
                {
                    let mut s = state.settings.lock().unwrap();
                    s.focus_until = 0;
                    let _ = save_settings(&state.data_dir, &s);
                }
                rebuild_tray_menu(&app, &state);
                emit_overlay_update(&app, &state);
            }
            let hidden = state.hidden.load(Ordering::Relaxed);
            let dt = counted.elapsed().as_secs_f64();
            if dt >= 1.0 {
                counted = Instant::now();
                if state.break_taken.swap(false, Ordering::Relaxed) {
                    breaks.taken();
                }
                let still = if every == 0 || state.cli.offscreen { 0.0 } else { platform::still_for() };
                if breaks.next(every, later, dt, still, hidden || until != 0) {
                    tell_treat(&app, &state, "laptop", true);
                }
                if start.elapsed().as_secs() >= 2 {
                    if let Some(k) = treat.take() {
                        tell_treat(&app, &state, &k, false);
                    }
                }
            }
            let now = if !script.is_empty() {
                let ms = start.elapsed().as_millis() as u64;
                script.iter().rev().find(|r| r.0 <= ms).map(|r| r.1.clone())
            } else if hidden || state.cli.offscreen || !(sound || reacts) {
                None
            } else {
                Some(senses.next(feeler.read(reacts)))
            };
            if now.is_some() && now != last {
                tell_feel(&app, &state, now.as_ref().unwrap());
                last = now;
            }
            thread::sleep(Duration::from_millis(if script.is_empty() { platform::Feeler::EVERY_MS } else { 100 }));
        }
    });
}

/// Ends a trial visit when its time is up, also while no window is open.
fn end_visit_if_due(app: &AppHandle, state: &Arc<AppState>) {
    if state.config.own_drawing_pass.enabled {
        let due = {
            let vs = state.visit.lock().unwrap();
            vs.started_at
                .map(|t| t.elapsed() >= state.visit_limit)
                .unwrap_or(false)
        };
        if due {
            let valid_now =
                check_saved_receipt(&state.data_dir, &state.config).valid;
            if valid_now {
                let mut vs = state.visit.lock().unwrap();
                vs.started_at = None;
                vs.active_visit_pet_id = None;
                vs.expired = false;
            } else {
                let fallback_id = {
                    let s = state.settings.lock().unwrap();
                    let cand = s.last_allowed_pet_id.clone();
                    drop(s);
                    let (fid, fpet) = resolve_active_pet(&state.data_dir, &cand, "");
                    if is_pet_allowed(state, &fpet) {
                        fid
                    } else {
                        "ready:cat".to_string()
                    }
                };
                {
                    let mut s = state.settings.lock().unwrap();
                    s.active_pet_id = fallback_id.clone();
                    s.last_allowed_pet_id = fallback_id;
                    let _ = save_settings(&state.data_dir, &s);
                }
                {
                    let mut vs = state.visit.lock().unwrap();
                    vs.started_at = None;
                    vs.active_visit_pet_id = None;
                    vs.expired = true;
                }
                rebuild_tray_menu(app, state);
                emit_overlay_update(app, state);
            }
        }
    }
}

/// macOS still shows the animal in a see-through web view.
#[cfg(target_os = "macos")]
fn web_overlay(app: &mut tauri::App, state: &Arc<AppState>, initial_snap: &PlatformSnapshot) -> tauri::Result<()> {
    let cli_for_setup = &state.cli;
    let show_in_screenshots = state.settings.lock().unwrap().show_in_screenshots;
    let dpi = initial_snap.dpi_scale.max(1.0);
    let (ow, oh, ox, oy) = if cli_for_setup.offscreen {
        let (bx, by) = state.offscreen_origin;
        if cli_for_setup.overlay_mode == "small" {
            (260.0, 240.0, bx as f64, by as f64)
        } else {
            (1280.0, 720.0, bx as f64, by as f64)
        }
    } else if cli_for_setup.overlay_mode == "small" {
        (260.0 / dpi, 240.0 / dpi, 400.0 / dpi, 300.0 / dpi)
    } else {
        // Keep 1 px shorter than full monitor height so DWM does not treat transparent overlay as fullscreen flip.
        (
            initial_snap.mon_w / dpi,
            (initial_snap.mon_h - 1.0).max(160.0) / dpi,
            initial_snap.mon_x / dpi,
            initial_snap.mon_y / dpi,
        )
    };

    let mut ov_builder =
        WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("overlay.html".into()))
            .title("Smudgel Overlay")
            .transparent(true)
            .decorations(false)
            .always_on_top(!cli_for_setup.offscreen)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .focused(false)
            .position(ox, oy)
            .inner_size(ow.max(180.0), oh.max(160.0))
            .visible(!cli_for_setup.offscreen);
    #[cfg(target_os = "windows")]
    {
        ov_builder = ov_builder.data_directory(webview_data_dir(&data_dir));
        if let Some(args) = webview_browser_args(cli_for_setup.offscreen) {
            ov_builder = ov_builder.additional_browser_args(&args);
        }
    }

    if let Ok(ov) = ov_builder.build() {
        let _ = ov.set_ignore_cursor_events(true);
        #[cfg(not(windows))]
        platform::attach_overlay(&ov);
        let hwnd = get_hwnd(&ov);
        state.overlay_hwnd.store(hwnd, Ordering::Relaxed);
        if cli_for_setup.offscreen {
            let (bx, by) = state.offscreen_origin;
            platform::show_window_offscreen(hwnd, bx, by, ow as i32, oh as i32);
        } else {
            let show_cap = cli_for_setup.show_in_screenshots || show_in_screenshots;
            platform::apply_overlay_styles(hwnd, show_cap);
        }
    }

    // Start OS pointer / fullscreen / typing / visit-gate polling thread
    let poll_app = app.handle().clone();
    let poll_state = state.clone();
    let init_mon = (
        initial_snap.mon_x as i32,
        initial_snap.mon_y as i32,
        initial_snap.mon_w as i32,
        initial_snap.mon_h as i32,
    );
    thread::spawn(move || {
        let mut last_mon = init_mon;
        let mut prev_emitted: Option<(i64, i32, i32, bool, bool, bool, bool, i32, i32, i32, i32)> = None;

        while !poll_state.stop_poll.load(Ordering::Relaxed) {
            end_visit_if_due(&poll_app, &poll_state);

            let hidden = poll_state.hidden.load(Ordering::Relaxed);
            let sleeping = poll_state.sleeping.load(Ordering::Relaxed);
            let hwnd = poll_state.overlay_hwnd.load(Ordering::Relaxed);

            let snap = if let Some(ps) = &poll_state.pointer_script {
                ps.sample_now().0
            } else if poll_state.cli.offscreen {
                let mut s = platform::poll_snapshot(hwnd);
                s.fullscreen_active = false;
                s.likely_typing = false;
                s
            } else {
                platform::poll_snapshot(hwnd)
            };
            // Keep fullscreen overlay attached to active monitor (multi-monitor + DPI)
            if poll_state.cli.overlay_mode == "fullscreen"
                && !hidden
                && !poll_state.cli.offscreen
            {
                let cur_mon = (
                    snap.mon_x as i32,
                    snap.mon_y as i32,
                    snap.mon_w as i32,
                    snap.mon_h as i32,
                );
                if cur_mon != last_mon && cur_mon.2 > 0 && cur_mon.3 > 0 {
                    last_mon = cur_mon;
                    platform::move_overlay_physical(
                        hwnd,
                        cur_mon.0,
                        cur_mon.1,
                        cur_mon.2,
                        (cur_mon.3 - 1).max(160),
                    );
                }
            }

            let sig = (
                snap.scroll as i64,
                snap.pointer_x as i32,
                snap.pointer_y as i32,
                snap.button_down,
                snap.fullscreen_active,
                snap.likely_typing,
                snap.reduce_motion,
                snap.mon_x as i32,
                snap.mon_y as i32,
                snap.mon_w as i32,
                snap.mon_h as i32,
            );
            let changed = prev_emitted != Some(sig);

            *poll_state.last_snap.lock().unwrap() = snap.clone();
            // Send nothing to the web view while asleep unless something actually changed.
            if !hidden && changed {
                prev_emitted = Some(sig);
                let _ = poll_app.emit_to("overlay", "platform-tick", &snap);
            }

            let sleep_ms = if hidden || sleeping { 250 } else { 16 };
            thread::sleep(Duration::from_millis(sleep_ms));
        }
    });
    Ok(())
}

/// In one place only: twice in one program, and the tests do not link on a Mac.
fn app_context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    let cli = parse_cli(&args);

    // Test-only options are strictly refused unless --data is also given.
    if (cli.offscreen
        || cli.pointer_file.is_some()
        || cli.bench_out.is_some()
        || cli.visit_limit_ms.is_some()
        || cli.frames_dir.is_some()
        || cli.feel_file.is_some()
        || cli.treat.is_some()
        || cli.finish_erase.is_some()
        || cli.test_config.is_some())
        && cli.data_dir.is_none()
    {
        eprintln!("Refused: test options (--offscreen, --pointer, --bench-out, --visit-limit-ms, --test-config, --frames, --feel, --treat, --finish-erase) require --data <folder>.");
        std::process::exit(2);
    }

    if let (Some(pid), Some(dir)) = (cli.finish_erase, &cli.data_dir) {
        platform::wait_for_exit(pid, Duration::from_secs(10));
        finish_erase(dir);
        return;
    }

    // 1. One-shot --import mode (with --data)
    if cli.import_file.is_some() && cli.data_dir.is_some() && cli.selftest_dir.is_none() {
        run_one_shot_import(&cli);
        return;
    }

    // 2. --selftest <folder> <out.json> mode
    if cli.selftest_dir.is_some() && cli.selftest_out.is_some() {
        run_selftest(&cli);
        return;
    }

    let pointer_script = match &cli.pointer_file {
        Some(p) => match PointerScript::load(p) {
            Ok(ps) => Some(ps),
            Err(e) => {
                eprintln!("{e}");
                std::process::exit(2);
            }
        },
        None => None,
    };

    let cfg = match &cli.test_config {
        Some(p) => match fs::read_to_string(p)
            .map_err(|e| e.to_string())
            .and_then(|raw| serde_json::from_str::<AppConfig>(&raw).map_err(|e| e.to_string()))
        {
            Ok(c) => c,
            Err(e) => {
                eprintln!("Invalid --test-config file: {e}");
                std::process::exit(2);
            }
        },
        None => load_config(),
    };
    let cli_for_setup = cli.clone();
    let offscreen_origin = if cli.offscreen {
        platform::offscreen_origin()
    } else {
        (0, 0)
    };
    let visit_limit = Duration::from_millis(cli.visit_limit_ms.unwrap_or(600_000));

    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(|app, _sc, ev| {
            if ev.state() == ShortcutState::Pressed {
                let st = app.state::<Arc<AppState>>().inner().clone();
                let next = !st.hidden.load(Ordering::Relaxed);
                toggle_hidden(app, &st, next);
            }
        }).build());

    // Single-instance only in normal mode (skip if --data is set for isolated parallel tests)
    if cli.data_dir.is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let other_cli = parse_cli(&argv);
            let st = app.state::<Arc<AppState>>().inner().clone();
            if let Some(p) = other_cli.open_file.or(other_cli.import_file) {
                handle_incoming_file(app, &st, &p);
            } else if !other_cli.no_main {
                ensure_main_window(app);
            }
        }));
    }

    builder
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                if window.label() == "main" {
                    // Allow main window to destroy (stays in tray + overlay) to free WebView2 memory.
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_app_state,
            list_user_pets,
            select_pet,
            save_pet_edit,
            remove_pet,
            import_pet_file,
            import_pet_content,
            export_pet_file,
            export_all_pets_zip,
            update_settings,
            set_hidden,
            open_studio,
            import_receipt_file,
            move_overlay_rect,
            set_overlay_sleeping,
            give_treat,
            catch_clicks,
            break_taken,
            report_bench_frames,
            show_main_window,
            take_arrived,
            open_data_folder,
            open_uninstall_page,
            erase_everything,
        ])
        .setup(move |app| {
            let data_dir = match &cli_for_setup.data_dir {
                Some(d) => d.clone(),
                None => app
                    .path()
                    .app_data_dir()
                    .unwrap_or_else(|_| std::env::temp_dir().join("smudgel")),
            };
            init_storage(&data_dir).map_err(|e| std::io::Error::other(e))?;
            let mut settings = load_settings(&data_dir);
            let mut arrived = None;

            // Written again at every start: an update may have cleared it or moved the program.
            if settings.start_with_computer && cli_for_setup.data_dir.is_none() {
                if let Ok(exe) = std::env::current_exe() {
                    let _ = platform::set_autostart(true, &exe);
                }
            }

            // Handle file passed directly on first launch (double-click or --import without --data)
            if let Some(fp) = cli_for_setup
                .open_file
                .as_ref()
                .or(cli_for_setup.import_file.as_ref())
            {
                let res = import_pet_path(&data_dir, fp, None);
                if res.ok && !res.id.is_empty() {
                    settings.active_pet_id = res.id.clone();
                    let _ = save_settings(&data_dir, &settings);
                }
                arrived = Some(json!({ "result": res, "path": fp }));
            }

            let state = Arc::new(AppState {
                config: cfg.clone(),
                cli: cli_for_setup.clone(),
                data_dir: data_dir.clone(),
                settings: Mutex::new(settings.clone()),
                hidden: AtomicBool::new(false),
                overlay_hwnd: AtomicIsize::new(0),
                sleeping: AtomicBool::new(false),
                hotkey_active: Mutex::new(String::new()),
                hotkey_error: Mutex::new(String::new()),
                stop_poll: AtomicBool::new(false),
                last_snap: Mutex::new(PlatformSnapshot::default()),
                pointer_script,
                visit: Mutex::new(VisitState::default()),
                visit_limit,
                offscreen_origin,
                tray_gen: AtomicU8::new(0),
                quit_requested: AtomicBool::new(false),
                erase_requested: AtomicBool::new(false),
                break_taken: AtomicBool::new(false),
                arrived: Mutex::new(arrived),
                #[cfg(any(windows, target_os = "linux"))]
                stage: std::sync::OnceLock::new(),
            });
            sync_visit_timer(&state);
            app.manage(state.clone());

            // Register global hide hotkey and build system tray icon only when not in --offscreen mode.
            if !cli_for_setup.offscreen {
                let _ = apply_hotkey(app.handle(), &state, &settings.hotkey);

                // Build system tray icon from site/mark.svg raster
                let tray_bytes = include_bytes!("../icons/tray.png");
                let tray_icon = tauri::image::Image::from_bytes(tray_bytes).ok();
                let mut tray_builder = TrayIconBuilder::with_id("smudgel-tray")
                    .tooltip("Smudgel")
                    .on_menu_event(|app, event| {
                        let id = event.id().as_ref();
                        let st = app.state::<Arc<AppState>>().inner().clone();
                        if id == "quit_app" {
                            st.stop_poll.store(true, Ordering::Relaxed);
                            st.quit_requested.store(true, Ordering::Relaxed);
                            app.exit(0);
                        } else if id == "toggle_hide" {
                            let next = !st.hidden.load(Ordering::Relaxed);
                            toggle_hidden(app, &st, next);
                        } else if id == "mute" {
                            // Only the sound: a hidden animal stays hidden, and a resting one keeps resting.
                            {
                                let mut s = st.settings.lock().unwrap();
                                s.sound = !s.sound;
                                let _ = save_settings(&st.data_dir, &s);
                            }
                            rebuild_tray_menu(app, &st);
                            emit_overlay_update(app, &st);
                        } else if id == "rest" || id == "focus" || id.starts_with("toy:") {
                            {
                                let mut s = st.settings.lock().unwrap();
                                if id == "rest" {
                                    s.resting = !s.resting;
                                    s.focus_until = 0;
                                } else if id == "focus" {
                                    s.focus_until = if s.focus_until > now_ms() { 0 } else { now_ms() + 25 * 60_000 };
                                    s.resting = false;
                                } else {
                                    let toy = &id[4..];
                                    s.toy = if s.toy == toy && !s.resting { "none".into() } else { toy.into() };
                                    s.resting = false;
                                }
                                let _ = save_settings(&st.data_dir, &s);
                            }
                            if st.hidden.load(Ordering::Relaxed) {
                                toggle_hidden(app, &st, false);
                            } else {
                                rebuild_tray_menu(app, &st);
                                emit_overlay_update(app, &st);
                            }
                        } else if let Some(kind) = id.strip_prefix("treat:") {
                            give(app, &st, kind);
                        } else if id == "open_settings" {
                            ensure_main_window(app);
                            let _ = app.emit("open-tab", "settings");
                        } else if id.starts_with("ready:") {
                            clear_visit_expired(&st);
                            let mut s = st.settings.lock().unwrap();
                            s.active_pet_id = id.to_string();
                            let _ = save_settings(&st.data_dir, &s);
                            drop(s);
                            sync_visit_timer(&st);
                            if st.hidden.load(Ordering::Relaxed) {
                                toggle_hidden(app, &st, false);
                            } else {
                                rebuild_tray_menu(app, &st);
                                emit_overlay_update(app, &st);
                            }
                        } else if let Some(pid) = id.strip_prefix("pet:") {
                            clear_visit_expired(&st);
                            let mut s = st.settings.lock().unwrap();
                            s.active_pet_id = pid.to_string();
                            let _ = save_settings(&st.data_dir, &s);
                            drop(s);
                            sync_visit_timer(&st);
                            if st.hidden.load(Ordering::Relaxed) {
                                toggle_hidden(app, &st, false);
                            } else {
                                rebuild_tray_menu(app, &st);
                                emit_overlay_update(app, &st);
                            }
                        }
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            ensure_main_window(tray.app_handle());
                        }
                    });
                if let Some(img) = tray_icon {
                    tray_builder = tray_builder.icon(img);
                }
                let _ = tray_builder.build(app);
                rebuild_tray_menu(app.handle(), &state);
            }

            let initial_snap = if let Some(ps) = &state.pointer_script {
                ps.sample_now().0
            } else if cli_for_setup.offscreen {
                let mut s = platform::poll_snapshot(0);
                s.fullscreen_active = false;
                s.likely_typing = false;
                s
            } else {
                platform::poll_snapshot(0)
            };
            *state.last_snap.lock().unwrap() = initial_snap.clone();
            #[cfg(any(windows, target_os = "linux"))]
            {
                let looking = state.clone();
                let answering = state.clone();
                let bench_out = cli_for_setup.bench_out.clone();
                if let Some(dir) = &cli_for_setup.frames_dir {
                    let _ = fs::create_dir_all(dir);
                }
                let handle = stage::start(stage::Host {
                    first_state: stage_state(build_state_payload(&state)),
                    in_screenshots: cli_for_setup.show_in_screenshots || settings.show_in_screenshots,
                    origin: cli_for_setup.offscreen.then_some(state.offscreen_origin),
                    frames: cli_for_setup.frames_dir.clone(),
                    look: Box::new(move || {
                        let snap = look_around(&looking);
                        *looking.last_snap.lock().unwrap() = snap.clone();
                        snap
                    }),
                    answered: Box::new(move || answering.break_taken.store(true, Ordering::Relaxed)),
                    bench: Box::new(move |args| {
                        if let (Some(out), Ok(v)) = (&bench_out, serde_json::from_str::<Value>(&args)) {
                            let _ = atomic_write(out, v["data"].to_string().as_bytes());
                        }
                    }),
                });
                let _ = state.stage.set(handle);
                if state.config.own_drawing_pass.enabled {
                    let (app, state) = (app.handle().clone(), state.clone());
                    thread::spawn(move || {
                        while !state.stop_poll.load(Ordering::Relaxed) {
                            end_visit_if_due(&app, &state);
                            thread::sleep(Duration::from_millis(250));
                        }
                    });
                }
            }

            #[cfg(target_os = "macos")]
            web_overlay(app, &state, &initial_snap)?;

            start_feeling(app.handle().clone(), state.clone());

            // Show main window on startup unless --no-main is passed
            if !cli_for_setup.no_main {
                ensure_main_window(app.handle());
            }

            Ok(())
        })
        .build(app_context())
        .expect("error while building Smudgel desktop application")
        .run(|app, event| {
            // Keep running in the tray when the main window is closed!
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                let st = app.state::<Arc<AppState>>();
                if !st.quit_requested.load(Ordering::Relaxed) {
                    api.prevent_exit();
                }
            }
        });
}

#[cfg(test)]
mod locks {
    /// A lock taken inside a call lives until the end of the statement. A second one on the same thing in that statement waits for ever,
    /// and the off-screen checks never build the menu, so they do not notice.
    #[test]
    fn no_statement_locks_the_same_thing_twice() {
        for (i, part) in include_str!("lib.rs").split([';', '{', '}']).enumerate() {
            let mut held: Vec<&str> = part.match_indices(".lock()").map(|(at, _)| part[..at].rsplit(|c: char| !(c.is_alphanumeric() || c == '_' || c == '.')).next().unwrap_or("")).collect();
            let all = held.len();
            held.sort();
            held.dedup();
            assert_eq!(all, held.len(), "statement {i} locks twice: {part}");
        }
    }
}
