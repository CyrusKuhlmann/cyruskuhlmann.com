//! `std`, with the two things a browser build cannot do replaced: reading the clock and
//! starting a thread. The crates that use it say `extern crate webstd as std;`, so the
//! game's own `std::time::Instant::now()` resolves here without editing the game.

pub use ::std::*;

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    /// Milliseconds on a monotonic clock.
    safe fn prom_now() -> f64;
}

pub mod time {
    pub use ::std::time::Duration;

    #[derive(Clone, Copy, PartialEq, PartialOrd, Debug)]
    pub struct Instant(f64);

    impl Instant {
        pub fn now() -> Instant {
            Instant(super::prom_now())
        }
        pub fn elapsed(&self) -> Duration {
            Duration::from_secs_f64(((super::prom_now() - self.0) * 1e-3).max(0.0))
        }
    }
}

pub mod thread {
    /// Runs the closure right here. The only caller is the audio engine, which uses a thread
    /// to synthesise its sound bank; in the browser that already happens off the main thread.
    pub fn spawn<F: FnOnce()>(f: F) {
        f()
    }
}
