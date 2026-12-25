//! The game's audio engine (synthesiser, live score, mixer, reverb, limiter) as a module of
//! its own, so it can run inside an AudioWorklet, off the page's main thread.
//! `play/audio-worklet.js` is the other half.
#![allow(dead_code)]

extern crate webstd as std;

#[path = "../../../../../Boss/src/audio/mod.rs"]
mod audio;
#[path = "../../../../../Boss/src/tuning.rs"]
mod tuning;

use audio::{Audio, MusicState, Quant, sfx::ALL_SFX};
use std::cell::RefCell;

/// Web Audio's fixed block size.
const BLOCK: usize = 128;

struct Host {
    audio: Audio,
    out: [f32; BLOCK * cpal::CHANNELS],
}

thread_local! {
    static HOST: RefCell<Option<Host>> = const { RefCell::new(None) };
}
fn with<R>(f: impl FnOnce(&mut Host) -> R) -> R {
    HOST.with_borrow_mut(|h| f(h.as_mut().expect("audio_init has not been called")))
}

/// Builds the engine and synthesises every sound effect. Takes a moment.
#[unsafe(no_mangle)]
pub extern "C" fn audio_init(sample_rate: f32) {
    cpal::set_sample_rate(sample_rate as u32);
    HOST.set(Some(Host { audio: Audio::new(), out: [0.0; _] }));
}

/// Renders one block of interleaved stereo and returns its address.
#[unsafe(no_mangle)]
pub extern "C" fn audio_render() -> *const f32 {
    with(|h| {
        cpal::render(&mut h.out);
        h.audio.update(BLOCK as f64 / h.audio.sr as f64);
        h.out.as_ptr()
    })
}

/// Seconds of music at the start of the block just rendered.
#[unsafe(no_mangle)]
pub extern "C" fn audio_clock() -> f64 {
    with(|h| h.audio.music_time())
}

#[unsafe(no_mangle)]
pub extern "C" fn audio_play(id: usize, vol: f32, pan: f32, pitch: f32) {
    if let Some(s) = ALL_SFX.get(id) {
        with(|h| h.audio.play(*s, vol, pan, pitch))
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn audio_stop(id: usize) {
    if let Some(s) = ALL_SFX.get(id) {
        with(|h| h.audio.stop(*s))
    }
}
/// The numbers are assigned in `game/src/audio.rs`.
#[unsafe(no_mangle)]
pub extern "C" fn audio_music(state: u32, act: u32, quant: u32) {
    let act = act as u8;
    let s = match state {
        1 => MusicState::Title,
        2 => MusicState::Intro,
        3 => MusicState::Fight(act),
        4 => MusicState::Rising(act),
        5 => MusicState::Death,
        6 => MusicState::Victory,
        _ => MusicState::Silent,
    };
    let q = match quant {
        1 => Quant::Beat,
        2 => Quant::Bar,
        _ => Quant::Now,
    };
    with(|h| h.audio.music(s, q))
}
#[unsafe(no_mangle)]
pub extern "C" fn audio_music_gain(g: f32) {
    with(|h| h.audio.set_music_gain(g))
}
#[unsafe(no_mangle)]
pub extern "C" fn audio_sfx_gain(g: f32) {
    with(|h| h.audio.set_sfx_gain(g))
}
#[unsafe(no_mangle)]
pub extern "C" fn audio_paused(p: u32) {
    with(|h| h.audio.set_paused(p != 0))
}
