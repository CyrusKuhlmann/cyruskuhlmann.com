//! PROMETHEUS in the browser.
//!
//! Every module marked with a `../Boss/src` path is the desktop game's own file, compiled as
//! it is. What differs here: this entry point, the audio proxy, rumble, and the shims for the
//! clock and the gamepad (`../shims`). There is no frame pacer: the browser paces the frames.
#![allow(dead_code)]

extern crate webstd as std;

#[path = "../../../../../Boss/src/app.rs"]
mod app;
mod audio;
#[path = "../../../../../Boss/src/debug.rs"]
mod debug;
#[path = "../../../../../Boss/src/game/mod.rs"]
mod game;
#[path = "../../../../../Boss/src/input.rs"]
mod input;
#[path = "../../../../../Boss/src/math.rs"]
mod math;
#[path = "../../../../../Boss/src/render/mod.rs"]
mod render;
mod rumble;
#[path = "../../../../../Boss/src/tuning.rs"]
mod tuning;

use macroquad::miniquad::conf::{Conf as MiniConf, Platform, WebGLVersion};

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    /// Launch options from the page (its URL query). Negative means "not given".
    safe fn prom_option(which: u32) -> f32;
    /// The first frame is about to be drawn.
    safe fn prom_started();
    /// The player chose Quit.
    safe fn prom_quit();
}

fn options() -> app::Options {
    let get = |i| Some(prom_option(i)).filter(|v| *v >= 0.0);
    app::Options {
        msaa: get(0).map(|v| v as i32),
        fight: get(1).map(|v| v as u8),
        auto: get(2).is_some(),
        god: get(3).is_some(),
        debug: get(4).is_some(),
        boss_hp: get(5),
        ..Default::default()
    }
}

fn window_conf() -> macroquad::conf::Conf {
    macroquad::conf::Conf {
        miniquad_conf: MiniConf {
            window_title: "PROMETHEUS".to_string(),
            high_dpi: true,
            // The renderer needs float render targets and multisampled renderbuffers.
            platform: Platform { webgl_version: WebGLVersion::WebGL2, ..Default::default() },
            ..Default::default()
        },
        draw_call_vertex_capacity: 48000,
        draw_call_index_capacity: 96000,
        ..Default::default()
    }
}

#[macroquad::main(window_conf)]
async fn main() {
    let mut app = app::App::new(options());
    prom_started();
    while !app.quit {
        app.frame(macroquad::time::get_frame_time());
        macroquad::window::next_frame().await;
    }
    prom_quit();
}
