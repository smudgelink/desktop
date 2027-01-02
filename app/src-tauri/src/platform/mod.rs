use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformSnapshot {
    pub pointer_x: f64,
    pub pointer_y: f64,
    pub pointer_ok: bool,
    pub button_down: bool,
    pub mon_x: f64,
    pub mon_y: f64,
    pub mon_w: f64,
    pub mon_h: f64,
    pub work_x: f64,
    pub work_y: f64,
    pub work_w: f64,
    pub work_h: f64,
    pub dpi_scale: f64,
    pub fullscreen_active: bool,
    pub likely_typing: bool,
    pub reduce_motion: bool,
    pub wayland_unsupported: bool,
    /// How far the wheel has turned since the app started, in points; down is positive. A running total, so no turn is lost between two looks.
    pub scroll: f64,
    /// How many screens there are. When one is taken away, an animal resting on it has to come to another.
    pub screens: u32,
}

impl Default for PlatformSnapshot {
    fn default() -> Self {
        Self {
            pointer_x: 0.0,
            pointer_y: 0.0,
            pointer_ok: false,
            button_down: false,
            mon_x: 0.0,
            mon_y: 0.0,
            mon_w: 1280.0,
            mon_h: 720.0,
            work_x: 0.0,
            work_y: 0.0,
            work_w: 1280.0,
            work_h: 680.0,
            dpi_scale: 1.0,
            fullscreen_active: false,
            likely_typing: false,
            reduce_motion: false,
            wayland_unsupported: false,
            scroll: 0.0,
            screens: 1,
        }
    }
}

#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "windows")]
pub use self::windows::*;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use self::macos::*;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
pub use self::linux::*;
