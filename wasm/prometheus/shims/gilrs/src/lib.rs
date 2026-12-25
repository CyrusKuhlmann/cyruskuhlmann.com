//! The slice of gilrs that the game's `input.rs` uses, on top of the browser Gamepad API.
//! The page fills one flat array per frame; see `prom_pads` in `play/shell.js`.

pub const PADS: usize = 4;
/// connected, stick x, stick y (up = +1), then the 17 buttons of the "standard" mapping.
pub const STRIDE: usize = 20;

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    unsafe fn prom_pads(out: *mut f32);
}

/// Indices of the browser's standard gamepad mapping.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(usize)]
pub enum Button {
    South = 0,
    East = 1,
    West = 2,
    North = 3,
    LeftTrigger = 4,
    RightTrigger = 5,
    LeftTrigger2 = 6,
    RightTrigger2 = 7,
    Select = 8,
    Start = 9,
    DPadUp = 12,
    DPadDown = 13,
    DPadLeft = 14,
    DPadRight = 15,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Axis {
    LeftStickX,
    LeftStickY,
}

pub struct ButtonData(f32);
impl ButtonData {
    pub fn value(&self) -> f32 {
        self.0
    }
}

#[derive(Clone, Copy)]
pub struct Gamepad<'a>(&'a [f32]);
impl Gamepad<'_> {
    pub fn is_connected(&self) -> bool {
        self.0[0] > 0.0
    }
    pub fn value(&self, a: Axis) -> f32 {
        match a {
            Axis::LeftStickX => self.0[1],
            Axis::LeftStickY => self.0[2],
        }
    }
    pub fn button_data(&self, b: Button) -> Option<ButtonData> {
        Some(ButtonData(self.0[3 + b as usize]))
    }
    pub fn is_pressed(&self, b: Button) -> bool {
        self.0[3 + b as usize] > 0.5
    }
}

pub struct Gilrs {
    state: [f32; PADS * STRIDE],
}
impl Gilrs {
    /// The game drains this queue once per frame before reading; there is no queue here, so
    /// that is the moment we take a fresh snapshot.
    pub fn next_event(&mut self) -> Option<()> {
        unsafe { prom_pads(self.state.as_mut_ptr()) };
        None
    }
    pub fn gamepads(&self) -> impl Iterator<Item = (usize, Gamepad<'_>)> {
        self.state.chunks(STRIDE).map(Gamepad).enumerate()
    }
}

#[derive(Default)]
pub struct GilrsBuilder;
impl GilrsBuilder {
    pub fn new() -> Self {
        GilrsBuilder
    }
    pub fn with_default_filters(self, _: bool) -> Self {
        self
    }
    pub fn build(self) -> Result<Gilrs, ()> {
        Ok(Gilrs { state: [0.0; PADS * STRIDE] })
    }
}
