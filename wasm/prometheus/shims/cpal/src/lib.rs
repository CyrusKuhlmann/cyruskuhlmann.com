//! The slice of cpal that the game's audio engine uses. Instead of opening a sound card it
//! keeps the engine's callback, and the AudioWorklet calls [`render`] whenever it needs
//! samples. Always 32-bit float stereo.

use std::cell::{Cell, RefCell};
use std::time::Duration;

type Callback<T> = Box<dyn FnMut(&mut [T], &OutputCallbackInfo)>;

thread_local! {
    static RATE: Cell<u32> = const { Cell::new(48000) };
    static CALLBACK: RefCell<Option<Callback<f32>>> = const { RefCell::new(None) };
}

pub const CHANNELS: usize = 2;

/// Must be called before the engine opens its stream.
pub fn set_sample_rate(hz: u32) {
    RATE.set(hz);
}
/// Fill `out` (interleaved stereo) from the engine.
pub fn render(out: &mut [f32]) {
    CALLBACK.with_borrow_mut(|cb| match cb {
        Some(cb) => cb(out, &OutputCallbackInfo),
        None => out.fill(0.0),
    })
}

#[derive(Debug)]
pub struct Error;
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("audio error")
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum SampleFormat {
    F32,
    I16,
    U16,
}

pub struct StreamConfig;
pub struct SupportedStreamConfig;
impl SupportedStreamConfig {
    pub fn sample_rate(&self) -> u32 {
        RATE.get()
    }
    pub fn channels(&self) -> u16 {
        CHANNELS as u16
    }
    pub fn sample_format(&self) -> SampleFormat {
        SampleFormat::F32
    }
    pub fn config(&self) -> StreamConfig {
        StreamConfig
    }
}

/// Output latency is added on the page's side, where the browser reports it, so both ends of
/// the timestamp are the same instant.
pub struct StreamInstant;
impl StreamInstant {
    pub fn duration_since(&self, _: StreamInstant) -> Duration {
        Duration::ZERO
    }
}
pub struct OutputStreamTimestamp {
    pub callback: StreamInstant,
    pub playback: StreamInstant,
}
pub struct OutputCallbackInfo;
impl OutputCallbackInfo {
    pub fn timestamp(&self) -> OutputStreamTimestamp {
        OutputStreamTimestamp { callback: StreamInstant, playback: StreamInstant }
    }
}

pub trait Sample: Sized + 'static {
    fn install(_: Callback<Self>) {}
}
impl Sample for i16 {}
impl Sample for u16 {}
impl Sample for f32 {
    fn install(cb: Callback<f32>) {
        CALLBACK.set(Some(cb));
    }
}

pub struct Host;
pub struct Device;
pub struct Stream;
pub fn default_host() -> Host {
    Host
}

pub mod traits {
    use super::*;

    pub trait HostTrait {
        fn default_output_device(&self) -> Option<Device>;
    }
    impl HostTrait for Host {
        fn default_output_device(&self) -> Option<Device> {
            Some(Device)
        }
    }
    pub trait DeviceTrait {
        fn default_output_config(&self) -> Result<SupportedStreamConfig, Error>;
        fn build_output_stream<T, D, E>(&self, _: StreamConfig, data: D, _: E, _: Option<Duration>) -> Result<Stream, Error>
        where
            T: Sample,
            D: FnMut(&mut [T], &OutputCallbackInfo) + 'static,
            E: FnMut(Error) + 'static;
    }
    impl DeviceTrait for Device {
        fn default_output_config(&self) -> Result<SupportedStreamConfig, Error> {
            Ok(SupportedStreamConfig)
        }
        fn build_output_stream<T, D, E>(&self, _: StreamConfig, data: D, _: E, _: Option<Duration>) -> Result<Stream, Error>
        where
            T: Sample,
            D: FnMut(&mut [T], &OutputCallbackInfo) + 'static,
            E: FnMut(Error) + 'static,
        {
            T::install(Box::new(data));
            Ok(Stream)
        }
    }
    pub trait StreamTrait {
        fn play(&self) -> Result<(), Error>;
    }
    impl StreamTrait for Stream {
        fn play(&self) -> Result<(), Error> {
            Ok(())
        }
    }
}
