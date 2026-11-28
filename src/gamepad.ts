// Gamepad (手柄) adapter for the desktop pet.
//
// Source: native Rust XInput poller emitting the `kuro-gamepad` event. The
// WebView2 Gamepad API does not enumerate pads for a background, unfocused
// transparent pet window, so the backend reads XInput directly and forwards
// raw state here. This layer only *reports* intent; main.ts routes every
// callback into the active 2D/3D engine (and the agent companion).

import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export type GamepadAction =
  | 'happy'
  | 'curious'
  | 'sleep'
  | 'wake'
  | 'tail_pat'
  | 'cross'
  | 'pet';

export interface GamepadHooks {
  /** Trigger a built-in expression/action demo. */
  onAction(action: GamepadAction): void;
  /** Simulate a real key tap (keydown then keyup) so the cat types / flicks its tail. */
  onTapKey(vk: number): void;
  /** Move gaze toward a normalized 0..1 screen position (stick driven). */
  onGaze(nx: number, ny: number): void;
  /** Raw left-stick deflection (-1..1) for the paw that rests on the stick. */
  onStick(nx: number, ny: number): void;
  /** Raw right-stick deflection (-1..1) for the other paw resting on it. */
  onRightStick(nx: number, ny: number): void;
  /** Face button (ABXY) press / release so a paw + tail can plant on it. */
  onFace(btn: 'a' | 'b' | 'x' | 'y', down: boolean): void;
  /** Shoulder bumper (LB/RB) press / release. */
  onShoulder(side: 'l' | 'r', down: boolean): void;
  /** D-pad cross direction press / release. */
  onDpad(dir: 'up' | 'down' | 'left' | 'right', down: boolean): void;
  /** Hold-to-pet (shoulder button down / up). */
  onPet(down: boolean, side: 'left' | 'right'): void;
  /** Scroll wheel tick. */
  onWheel(): void;
  /** A controller was connected. */
  onConnect(label: string): void;
  /** A controller was disconnected. */
  onDisconnect(): void;
}

interface PadButtons {
  a: boolean;
  b: boolean;
  x: boolean;
  y: boolean;
  lb: boolean;
  rb: boolean;
  lt: boolean;
  rt: boolean;
  start: boolean;
  back: boolean;
  dUp: boolean;
  dDown: boolean;
  dLeft: boolean;
  dRight: boolean;
}

interface PadAxes {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
}

interface PadState {
  connected: boolean;
  buttons: PadButtons;
  axes: PadAxes;
}

// Letter VKs used when a face / dpad button doubles as a "typing" tap so the
// cat reacts like real keyboard mashing (key press + tail flick + body bob).
const VK_A = 0x41;
const VK_B = 0x42;
const VK_X = 0x58;
const VK_Y = 0x59;
const VK_W = 0x57;
const VK_S = 0x53;
const VK_D = 0x44;

const DEADZONE = 0.18;

const BUTTON_NAMES: Array<keyof PadButtons> = [
  'a',
  'b',
  'x',
  'y',
  'lb',
  'rb',
  'lt',
  'rt',
  'start',
  'back',
  'dUp',
  'dDown',
  'dLeft',
  'dRight',
];

export class GamepadController {
  private readonly hooks: GamepadHooks;
  private unlisten: UnlistenFn | null = null;
  private prev: Record<keyof PadButtons, boolean> = this.emptyButtons();
  private prevConnected = false;
  private prevPet: { left: boolean; right: boolean } = { left: false, right: false };
  private lastGazeCenter = false;

  constructor(hooks: GamepadHooks) {
    this.hooks = hooks;
  }

  async start(): Promise<void> {
    if (this.unlisten) return;
    this.unlisten = await listen<PadState>('kuro-gamepad', (ev) => this.handle(ev.payload));
  }

  stop(): void {
    if (this.unlisten) {
      this.unlisten();
      this.unlisten = null;
    }
    this.prev = this.emptyButtons();
    this.prevConnected = false;
    this.prevPet = { left: false, right: false };
  }

  private emptyButtons(): Record<keyof PadButtons, boolean> {
    return {
      a: false,
      b: false,
      x: false,
      y: false,
      lb: false,
      rb: false,
      lt: false,
      rt: false,
      start: false,
      back: false,
      dUp: false,
      dDown: false,
      dLeft: false,
      dRight: false,
    };
  }

  private handle(state: PadState): void {
    if (!state || typeof state !== 'object') return;
    const buttons = state.buttons ?? this.emptyButtons();
    const axes = state.axes ?? { lx: 0, ly: 0, rx: 0, ry: 0 };

    // Connection / disconnection transitions.
    if (state.connected && !this.prevConnected) {
      this.hooks.onConnect('XInput 手柄');
    } else if (!state.connected && this.prevConnected) {
      this.hooks.onDisconnect();
      this.releasePet();
      this.recenterGaze();
    }
    this.prevConnected = Boolean(state.connected);

    if (!state.connected) {
      this.prev = this.emptyButtons();
      return;
    }

    this.handleButtons(buttons);
    this.handleSticks(axes.lx, axes.ly, axes.rx, axes.ry);
  }

  private handleButtons(buttons: PadButtons): void {
    const rising = (name: keyof PadButtons): boolean =>
      Boolean(buttons[name]) && !this.prev[name];
    const falling = (name: keyof PadButtons): boolean =>
      !Boolean(buttons[name]) && this.prev[name];

    // Face buttons: expression action + a typing tap so the cat types and flicks its tail.
    if (rising('a')) {
      this.hooks.onFace('a', true);
      this.hooks.onAction('happy');
      this.hooks.onTapKey(VK_A);
    } else if (falling('a')) this.hooks.onFace('a', false);
    if (rising('b')) {
      this.hooks.onFace('b', true);
      this.hooks.onAction('curious');
      this.hooks.onTapKey(VK_B);
    } else if (falling('b')) this.hooks.onFace('b', false);
    if (rising('x')) {
      this.hooks.onFace('x', true);
      // Single press never grumps; X only looks attentive. Anger builds only
      // from rapid repeated mashing, the same as keyboard key-bashing.
      this.hooks.onAction('curious');
      this.hooks.onTapKey(VK_X);
    } else if (falling('x')) this.hooks.onFace('x', false);
    if (rising('y')) {
      this.hooks.onFace('y', true);
      this.hooks.onAction('tail_pat');
      this.hooks.onTapKey(VK_Y);
    } else if (falling('y')) this.hooks.onFace('y', false);

    // Shoulder buttons: hold to pet (left / right). The engine only unlocks
    // purring after back-and-forth cursor strokes, so a static pad hold would
    // otherwise look dead — fire a visible happy / tail-pat demo on press too.
    const lb = Boolean(buttons.lb);
    const rb = Boolean(buttons.rb);
    if (lb && !this.prevPet.left) {
      // Demo action (tail-pat vs happy) is chosen in main.ts by near/far-tail
      // side, so the far paw-pressed bumper doesn't whip the tail.
      this.hooks.onShoulder('l', true);
      this.hooks.onPet(true, 'left');
    }
    if (!lb && this.prevPet.left) {
      this.hooks.onShoulder('l', false);
      this.hooks.onPet(false, 'left');
    }
    if (rb && !this.prevPet.right) {
      this.hooks.onShoulder('r', true);
      this.hooks.onPet(true, 'right');
    }
    if (!rb && this.prevPet.right) {
      this.hooks.onShoulder('r', false);
      this.hooks.onPet(false, 'right');
    }
    this.prevPet.left = lb;
    this.prevPet.right = rb;

    // Triggers: scroll wheel ticks (edge triggered).
    if (rising('lt') || rising('rt')) this.hooks.onWheel();

    // Start wakes the cat; Back plays a curious beat.
    if (rising('start')) this.hooks.onAction('wake');
    if (rising('back')) this.hooks.onAction('curious');

    // D-pad doubles as arrow-ish typing taps, and drives the cross press animation.
    if (rising('dUp')) this.hooks.onTapKey(VK_W);
    if (rising('dDown')) this.hooks.onTapKey(VK_S);
    if (rising('dLeft')) this.hooks.onTapKey(VK_A);
    if (rising('dRight')) this.hooks.onTapKey(VK_D);
    if (rising('dUp')) this.hooks.onDpad('up', true);
    if (falling('dUp')) this.hooks.onDpad('up', false);
    if (rising('dDown')) this.hooks.onDpad('down', true);
    if (falling('dDown')) this.hooks.onDpad('down', false);
    if (rising('dLeft')) this.hooks.onDpad('left', true);
    if (falling('dLeft')) this.hooks.onDpad('left', false);
    if (rising('dRight')) this.hooks.onDpad('right', true);
    if (falling('dRight')) this.hooks.onDpad('right', false);

    for (const name of BUTTON_NAMES) {
      this.prev[name] = Boolean(buttons[name]);
    }
  }

  private applyDeadzone(vx: number, vy: number): { x: number; y: number } {
    let ax = typeof vx === 'number' && Number.isFinite(vx) ? vx : 0;
    let ay = typeof vy === 'number' && Number.isFinite(vy) ? vy : 0;
    const mag = Math.hypot(ax, ay);
    if (mag < DEADZONE) {
      ax = 0;
      ay = 0;
    } else {
      const scaled = (mag - DEADZONE) / (1 - DEADZONE);
      ax = (ax / mag) * Math.min(1, scaled);
      ay = (ay / mag) * Math.min(1, scaled);
    }
    return { x: ax, y: ay };
  }

  private handleSticks(lx: number, ly: number, rx: number, ry: number): void {
    const left = this.applyDeadzone(lx, ly);
    this.hooks.onStick(left.x, left.y);

    const right = this.applyDeadzone(rx, ry);
    this.hooks.onRightStick(right.x, right.y);

    if (left.x === 0 && left.y === 0) {
      this.recenterGaze();
      return;
    }

    this.lastGazeCenter = false;
    const nx = Math.min(1, Math.max(0.5 + left.x * 0.45, 0));
    const ny = Math.min(1, Math.max(0.5 + left.y * 0.45, 0));
    this.hooks.onGaze(nx, ny);
  }

  private releasePet(): void {
    if (this.prevPet.left) this.hooks.onPet(false, 'left');
    if (this.prevPet.right) this.hooks.onPet(false, 'right');
    this.prevPet = { left: false, right: false };
  }

  private recenterGaze(): void {
    if (!this.lastGazeCenter) {
      this.lastGazeCenter = true;
      this.hooks.onGaze(0.5, 0.5);
    }
  }
}
