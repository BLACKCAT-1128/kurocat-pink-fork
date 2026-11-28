//! Native gamepad (XInput) polling.
//!
//! The WebView2 Gamepad API does not enumerate pads for a background, unfocused
//! transparent pet window, so we poll XInput natively and forward the raw state
//! to the frontend over the `kuro-gamepad` event. The frontend owns all semantic
//! mapping (actions, key taps, gaze, pet hold).

use serde::Serialize;

#[cfg(windows)]
use std::ffi::CString;
#[cfg(windows)]
use std::sync::OnceLock;
#[cfg(windows)]
use std::time::Duration;
#[cfg(windows)]
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct PadButtons {
  a: bool,
  b: bool,
  x: bool,
  y: bool,
  lb: bool,
  rb: bool,
  lt: bool,
  rt: bool,
  start: bool,
  back: bool,
  d_up: bool,
  d_down: bool,
  d_left: bool,
  d_right: bool,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct PadAxes {
  lx: f32,
  ly: f32,
  rx: f32,
  ry: f32,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct PadState {
  connected: bool,
  buttons: PadButtons,
  axes: PadAxes,
}

#[cfg(windows)]
#[repr(C)]
struct XinputGamepad {
  w_buttons: u16,
  b_left_trigger: u8,
  b_right_trigger: u8,
  s_thumb_lx: i16,
  s_thumb_ly: i16,
  s_thumb_rx: i16,
  s_thumb_ry: i16,
}

#[cfg(windows)]
#[repr(C)]
struct XinputState {
  dw_packet_number: u32,
  gamepad: XinputGamepad,
}

#[cfg(windows)]
type XInputGetStateFn = unsafe extern "system" fn(u32, *mut XinputState) -> u32;

#[cfg(windows)]
const THUMB_DEADZONE: i16 = 7849;
#[cfg(windows)]
const TRIGGER_THRESHOLD: u8 = 30;

#[cfg(windows)]
mod mask {
  pub const DPAD_UP: u16 = 0x0001;
  pub const DPAD_DOWN: u16 = 0x0002;
  pub const DPAD_LEFT: u16 = 0x0004;
  pub const DPAD_RIGHT: u16 = 0x0008;
  pub const START: u16 = 0x0010;
  pub const BACK: u16 = 0x0020;
  pub const LB: u16 = 0x0100;
  pub const RB: u16 = 0x0200;
  pub const A: u16 = 0x1000;
  pub const B: u16 = 0x2000;
  pub const X: u16 = 0x4000;
  pub const Y: u16 = 0x8000;
}

#[cfg(windows)]
fn load_xinput_get_state() -> Option<XInputGetStateFn> {
  static LIB: OnceLock<usize> = OnceLock::new();
  let lib = *LIB.get_or_init(|| {
    for name in ["xinput1_4.dll", "xinput9_1_0.dll", "xinput1_3.dll"] {
      let Ok(c) = CString::new(name) else { continue };
      // SAFETY: LoadLibraryA receives a valid NUL-terminated module name.
      let h = unsafe {
        windows_sys::Win32::System::LibraryLoader::LoadLibraryA(c.as_ptr() as *const u8)
      };
      if !h.is_null() {
        return h as usize;
      }
    }
    0
  });

  if lib == 0 {
    return None;
  }
  let h = lib as windows_sys::Win32::Foundation::HMODULE;
  // SAFETY: the library handle is valid for the process lifetime.
  let proc = unsafe {
    windows_sys::Win32::System::LibraryLoader::GetProcAddress(h, b"XInputGetState\0".as_ptr())
  };
  let proc_fn = proc?;
  Some(unsafe {
    std::mem::transmute::<unsafe extern "system" fn() -> isize, XInputGetStateFn>(proc_fn)
  })
}

#[cfg(windows)]
fn thumb_to_float(v: i16) -> f32 {
  let deadzone = THUMB_DEADZONE as f32 / 32768.0;
  let f = (v as f32 / 32768.0).clamp(-1.0, 1.0);
  if f.abs() < deadzone {
    0.0
  } else {
    // Rescale so deflection past the deadzone still spans the full -1..1 range.
    let sign = f.signum();
    sign * ((f.abs() - deadzone) / (1.0 - deadzone))
  }
}

#[cfg(windows)]
fn read_state() -> PadState {
  let Some(get_state) = load_xinput_get_state() else {
    return PadState::default();
  };

  for index in 0..4u32 {
    let mut state = std::mem::MaybeUninit::<XinputState>::zeroed();
    // SAFETY: `state` out-pointer is valid and large enough for XINPUT_STATE.
    let result = unsafe { get_state(index, state.as_mut_ptr()) };
    if result != 0 {
      // ERROR_DEVICE_NOT_CONNECTED (1167) or similar: try the next slot.
      continue;
    }
    let state = unsafe { state.assume_init() };
    let g = state.gamepad;
    let b = g.w_buttons;

    return PadState {
      connected: true,
      buttons: PadButtons {
        a: b & mask::A != 0,
        b: b & mask::B != 0,
        x: b & mask::X != 0,
        y: b & mask::Y != 0,
        lb: b & mask::LB != 0,
        rb: b & mask::RB != 0,
        lt: g.b_left_trigger >= TRIGGER_THRESHOLD,
        rt: g.b_right_trigger >= TRIGGER_THRESHOLD,
        start: b & mask::START != 0,
        back: b & mask::BACK != 0,
        d_up: b & mask::DPAD_UP != 0,
        d_down: b & mask::DPAD_DOWN != 0,
        d_left: b & mask::DPAD_LEFT != 0,
        d_right: b & mask::DPAD_RIGHT != 0,
      },
      axes: PadAxes {
        lx: thumb_to_float(g.s_thumb_lx),
        ly: thumb_to_float(g.s_thumb_ly),
        rx: thumb_to_float(g.s_thumb_rx),
        ry: thumb_to_float(g.s_thumb_ry),
      },
    };
  }

  PadState::default()
}

/// Spawn the native gamepad poller. No-op on non-Windows targets.
pub fn start_gamepad_watcher(app: AppHandle) {
  #[cfg(windows)]
  {
    std::thread::spawn(move || loop {
      let state = read_state();
      let _ = app.emit("kuro-gamepad", &state);
      std::thread::sleep(Duration::from_millis(40));
    });
  }
  #[cfg(not(windows))]
  {
    let _ = app;
  }
}
