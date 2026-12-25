//! The game's haptics mixer, with its output also sent to the browser's gamepad actuator.
//! (On the desktop `input.rs` does that part, through Windows.Gaming.Input.)

#[path = "../../../../../Boss/src/rumble.rs"]
mod mixer;

use std::ops::{Deref, DerefMut};

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    safe fn prom_rumble(low: f32, high: f32, left: f32, right: f32);
}

pub struct Rumble(mixer::Rumble);

impl Rumble {
    pub fn new() -> Self {
        Rumble(mixer::Rumble::new())
    }
    pub fn update(&mut self, dt: f32) -> [f32; 4] {
        let v = self.0.update(dt);
        prom_rumble(v[0], v[1], v[2], v[3]);
        v
    }
}
impl Deref for Rumble {
    type Target = mixer::Rumble;
    fn deref(&self) -> &mixer::Rumble {
        &self.0
    }
}
impl DerefMut for Rumble {
    fn deref_mut(&mut self) -> &mut mixer::Rumble {
        &mut self.0
    }
}
