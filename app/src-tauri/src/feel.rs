//! What the animal can feel of the computer: loudness, whether something is playing, how busy the processor is, the battery.
//! Numbers only, read on this computer and kept there. No sound is recorded, no window is looked at.
use serde::{Deserialize, Serialize};
use std::time::Instant;

/// What one look at the system gives. None: this system does not say.
#[derive(Debug, Clone, Default)]
pub struct Raw {
    /// Since the last look, 0 to 1.
    pub cpu: Option<f32>,
    pub battery: Option<f32>,
    pub charging: bool,
    /// 0 when muted.
    pub volume: Option<f32>,
    /// How loud the speakers are being driven right now, 0 to 1.
    pub peak: Option<f32>,
}

/// What the animal is told. It is rounded, so it only changes when something really did.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Feel {
    pub cpu: Option<f32>,
    pub battery: Option<f32>,
    pub charging: bool,
    pub music: bool,
    pub level: f32,
    pub volume: Option<f32>,
}

pub struct Senses {
    heard: f32,
    loud: f32,
    music: bool,
    last: Instant,
}

impl Default for Senses {
    fn default() -> Self {
        Self { heard: 0.0, loud: 0.0, music: false, last: Instant::now() }
    }
}

impl Senses {
    pub fn next(&mut self, raw: Raw) -> Feel {
        let dt = self.last.elapsed().as_secs_f32().min(3.0);
        self.last = Instant::now();
        self.after(raw, dt)
    }

    /// A ping is not music. Something has to play for about three seconds first, and a pause of two ends it.
    fn after(&mut self, raw: Raw, dt: f32) -> Feel {
        let peak = raw.peak.unwrap_or(0.0);
        let audible = peak > 0.004 && raw.volume.unwrap_or(1.0) > 0.004;
        self.heard = (self.heard + if audible { dt } else { -dt * 1.5 }).clamp(0.0, 3.0);
        if self.heard >= 2.9 {
            self.music = true;
        } else if self.heard <= 0.0 {
            self.music = false;
        }
        self.loud += (peak - self.loud) * (dt * 0.8).min(1.0);
        let tenth = |v: f32| (v * 10.0).round() / 10.0;
        Feel {
            // Three words are enough: calm, working, flat out.
            cpu: raw.cpu.map(|v| if v > 0.85 { 0.9 } else if v >= 0.65 { 0.7 } else { 0.3 }),
            battery: raw.battery.map(|v| (v * 100.0).round() / 100.0),
            charging: raw.charging,
            music: self.music,
            level: if self.music { tenth(self.loud.clamp(0.2, 1.0)) } else { 0.0 },
            volume: raw.volume.map(|v| (v * 100.0).round() / 100.0),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sound(peak: f32) -> Raw {
        Raw { peak: Some(peak), volume: Some(0.5), ..Raw::default() }
    }

    #[test]
    fn a_ping_is_not_music_and_a_song_is() {
        let mut s = Senses::default();
        assert!(!s.after(sound(0.6), 0.4).music);
        for _ in 0..6 {
            assert!(!s.after(sound(0.0), 0.4).music);
        }
        let mut f = Feel::default();
        for _ in 0..9 {
            f = s.after(sound(0.5), 0.4);
        }
        assert!(f.music && f.level > 0.3);
        assert!(s.after(sound(0.0), 0.4).music, "a short gap between two bars");
        for _ in 0..6 {
            f = s.after(sound(0.0), 0.4);
        }
        assert!(!f.music);
    }

    #[test]
    fn muted_music_is_silence() {
        let mut s = Senses::default();
        for _ in 0..12 {
            assert!(!s.after(Raw { volume: Some(0.0), ..sound(0.9) }, 0.4).music);
        }
    }

    #[test]
    fn small_changes_of_load_are_not_news() {
        let mut s = Senses::default();
        let at = |c: f32| Raw { cpu: Some(c), ..Raw::default() };
        assert_eq!(s.after(at(0.1), 1.0), s.after(at(0.5), 1.0));
        assert_ne!(s.after(at(0.1), 1.0), s.after(at(0.95), 1.0));
    }
}
