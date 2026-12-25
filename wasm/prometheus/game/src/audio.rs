//! The game's side of the audio: same interface as the desktop `Audio`, but every call is
//! posted to the engine running in the AudioWorklet (see `../../audio`).

#[path = "../../../../../Boss/src/audio/dsp.rs"]
pub mod dsp;
#[path = "../../../../../Boss/src/audio/music.rs"]
pub mod music;
#[path = "../../../../../Boss/src/audio/sfx.rs"]
pub mod sfx;

pub use music::{MusicState, Quant};
pub use sfx::Sfx;

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    safe fn prom_audio_ok() -> u32;
    safe fn prom_audio_play(id: u32, vol: f32, pan: f32, pitch: f32);
    safe fn prom_audio_stop(id: u32);
    safe fn prom_audio_music(state: u32, act: u32, quant: u32);
    safe fn prom_audio_paused(p: u32);
    /// Seconds of music as heard right now; negative while the engine is not running.
    safe fn prom_audio_clock() -> f64;
}

pub struct Audio {
    ok: bool,
    paused: bool,
    smooth_time: f64,
}

impl Audio {
    pub fn new() -> Audio {
        Audio { ok: prom_audio_ok() != 0, paused: false, smooth_time: 0.0 }
    }
    pub fn play(&self, s: Sfx, vol: f32, pan: f32, pitch: f32) {
        prom_audio_play(s as u32, vol, pan, pitch);
    }
    pub fn stop(&self, s: Sfx) {
        prom_audio_stop(s as u32);
    }
    pub fn music(&self, s: MusicState, q: Quant) {
        let (state, act) = match s {
            MusicState::Silent => (0, 0),
            MusicState::Title => (1, 0),
            MusicState::Intro => (2, 0),
            MusicState::Fight(a) => (3, a),
            MusicState::Rising(a) => (4, a),
            MusicState::Death => (5, 0),
            MusicState::Victory => (6, 0),
        };
        let quant = match q {
            Quant::Now => 0,
            Quant::Beat => 1,
            Quant::Bar => 2,
        };
        prom_audio_music(state, act as u32, quant);
    }
    pub fn set_paused(&mut self, p: bool) {
        if p != self.paused {
            self.paused = p;
            prom_audio_paused(p as u32);
        }
    }

    /// Same phase-locked smoothing as the desktop engine: run on the frame clock, gently
    /// pulled toward the audio clock.
    pub fn update(&mut self, dt: f64) {
        if self.paused {
            return;
        }
        if !self.ok {
            self.smooth_time += dt;
            return;
        }
        let target = prom_audio_clock();
        if target < 0.0 {
            return;
        }
        self.smooth_time += dt;
        let err = target - self.smooth_time;
        if err.abs() > 0.12 {
            self.smooth_time = target;
        } else {
            self.smooth_time += err * 0.08;
        }
    }
    pub fn music_time(&self) -> f64 {
        self.smooth_time.max(0.0)
    }
}
