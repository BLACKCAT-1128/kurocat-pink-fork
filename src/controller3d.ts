import * as THREE from 'three';

export type PadFaceBtn = 'a' | 'b' | 'x' | 'y';

// Outer pink shell provides a soft rim around the lighter top panel so the
// pale area never reads as an unstuck white patch floating on the body.
const SHELL_BODY = '#f3c4dd';
const SHELL_TOP = '#ffeef6';
const PANEL_INSET = '#fbd6e9';
const GRIP = '#efbcd8';
const ACCENT = '#e696c5';
const SOCKET = '#dd7fb4';
const STICK_BASE = '#e696c5';
const STICK_CAP = '#ffe9f4';
const BTN_FACE = '#fff8fc';
const BTN_TEXT = '#b3156f';
const BTN_PRESSED = '#c4177a';
const BTN_PRESSED_TEXT = '#ffffff';

function letterTexture(letter: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 64, 64);
  g.fillStyle = color;
  g.font = '800 38px "Segoe UI", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(letter, 32, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Pink-white Flydigi-style gamepad built from three.js primitives to sit in
 * front of the 3D cat where the keyboard+mouse desk normally lives.
 */
export class Gamepad3D {
  public readonly group = new THREE.Group();

  private readonly stickLAnchor = new THREE.Vector3(-0.30, 0.18, 0.02);
  private readonly stickRAnchor = new THREE.Vector3(0.30, 0.18, 0.24);
  private readonly faceAnchors: Record<PadFaceBtn, THREE.Vector3> = {
    y: new THREE.Vector3(0.58, 0.19, -0.08),
    a: new THREE.Vector3(0.58, 0.19, 0.22),
    b: new THREE.Vector3(0.71, 0.19, 0.07),
    x: new THREE.Vector3(0.45, 0.19, 0.07),
  };

  private readonly stickLCap: THREE.Mesh;
  private readonly stickRCap: THREE.Mesh;
  private readonly dpH: THREE.Mesh;
  private readonly dpV: THREE.Mesh;
  private readonly dpadMat: THREE.MeshBasicMaterial;
  private readonly dpadAnchor = new THREE.Vector3(-0.56, 0.17, 0.20);
  private readonly faceMeshes: Record<PadFaceBtn, THREE.Mesh>;
  private readonly faceMats: Record<PadFaceBtn, THREE.MeshBasicMaterial>;
  private readonly labelMeshes: Record<PadFaceBtn, THREE.Mesh>;
  private readonly labelMats: Record<
    PadFaceBtn,
    { normal: THREE.MeshBasicMaterial; pressed: THREE.MeshBasicMaterial }
  >;
  private readonly shoulderMeshes: Record<'l' | 'r', THREE.Mesh>;
  private readonly shoulderMats: Record<'l' | 'r', THREE.MeshBasicMaterial>;
  private readonly shoulderAnchors: Record<'l' | 'r', THREE.Vector3>;
  private readonly shoulderBaseY = 0.12;

  constructor(scene: THREE.Scene) {
    this.group.position.set(0.12, 0.08, 1.05);
    this.group.rotation.x = 0.22;

    // Pink shell forms one continuous rim around the whole pad. The lighter
    // panel is a small central badge only, so the pale surface never bleeds
    // out over the shell sides as an irregular white blob.
    const shellGeo = new THREE.SphereGeometry(1, 28, 18);
    const shell = new THREE.Mesh(
      shellGeo,
      new THREE.MeshBasicMaterial({ color: SHELL_BODY }),
    );
    shell.scale.set(0.80, 0.16, 0.50);
    this.group.add(shell);

    const plate = new THREE.Mesh(
      new THREE.SphereGeometry(1, 28, 18),
      new THREE.MeshBasicMaterial({ color: SHELL_TOP }),
    );
    plate.scale.set(0.52, 0.075, 0.30);
    plate.position.y = 0.065;
    this.group.add(plate);

    const inset = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 14),
      new THREE.MeshBasicMaterial({ color: PANEL_INSET }),
    );
    inset.scale.set(0.40, 0.05, 0.22);
    inset.position.y = 0.085;
    this.group.add(inset);

    // Two slanted downward grips.
    const gripGeo = new THREE.SphereGeometry(1, 20, 14);
    const gripMat = new THREE.MeshBasicMaterial({ color: GRIP });
    const gripL = new THREE.Mesh(gripGeo, gripMat);
    gripL.scale.set(0.24, 0.17, 0.32);
    gripL.position.set(-0.62, -0.02, 0.26);
    gripL.rotation.y = 0.18;
    this.group.add(gripL);
    const gripR = new THREE.Mesh(gripGeo, gripMat);
    gripR.scale.set(0.24, 0.17, 0.32);
    gripR.position.set(0.62, -0.02, 0.26);
    gripR.rotation.y = -0.18;
    this.group.add(gripR);

    // Shoulder bumpers (LB / RB): low rounded bars hugging the rear top edge.
    const shoulderGeo = new THREE.SphereGeometry(1, 18, 12);
    const shMatL = new THREE.MeshBasicMaterial({ color: ACCENT });
    const shMatR = new THREE.MeshBasicMaterial({ color: ACCENT });
    const shLAnchor = new THREE.Vector3(-0.53, this.shoulderBaseY, -0.32);
    const shL = new THREE.Mesh(shoulderGeo, shMatL);
    shL.scale.set(0.13, 0.05, 0.09);
    shL.rotation.y = 0.16;
    shL.position.copy(shLAnchor);
    this.group.add(shL);
    const shRAnchor = new THREE.Vector3(0.53, this.shoulderBaseY, -0.32);
    const shR = new THREE.Mesh(shoulderGeo, shMatR);
    shR.scale.set(0.13, 0.05, 0.09);
    shR.rotation.y = -0.16;
    shR.position.copy(shRAnchor);
    this.group.add(shR);
    this.shoulderMeshes = { l: shL, r: shR };
    this.shoulderMats = { l: shMatL, r: shMatR };
    this.shoulderAnchors = { l: shLAnchor, r: shRAnchor };

    // Analog sticks: a darker socket disc under the base and an accent rim
    // around the cream cap give the pale cap a defined outline.
    const buildStick = (anchor: THREE.Vector3): THREE.Mesh => {
      const socket = new THREE.Mesh(
        new THREE.CylinderGeometry(0.135, 0.14, 0.02, 18),
        new THREE.MeshBasicMaterial({ color: SOCKET }),
      );
      socket.position.set(anchor.x, anchor.y - 0.015, anchor.z);
      this.group.add(socket);
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.12, 0.05, 18),
        new THREE.MeshBasicMaterial({ color: STICK_BASE }),
      );
      base.position.copy(anchor);
      this.group.add(base);
      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.096, 0.096, 0.016, 18),
        new THREE.MeshBasicMaterial({ color: SOCKET }),
      );
      rim.position.set(anchor.x, anchor.y + 0.03, anchor.z);
      this.group.add(rim);
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: STICK_CAP }),
      );
      cap.position.set(anchor.x, anchor.y + 0.03, anchor.z);
      this.group.add(cap);
      return cap;
    };
    this.stickLCap = buildStick(this.stickLAnchor);
    this.stickRCap = buildStick(this.stickRAnchor);

    // D-pad (cross) seated on an accent bezel disc so the pale cross does not
    // blur into the light top panel.
    const dpBezel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.135, 0.135, 0.02, 20),
      new THREE.MeshBasicMaterial({ color: SOCKET }),
    );
    dpBezel.position.set(this.dpadAnchor.x, this.dpadAnchor.y - 0.006, this.dpadAnchor.z);
    this.group.add(dpBezel);
    this.dpadMat = new THREE.MeshBasicMaterial({ color: BTN_FACE });
    this.dpH = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.085), this.dpadMat);
    this.dpH.position.set(this.dpadAnchor.x, this.dpadAnchor.y + 0.004, this.dpadAnchor.z);
    this.group.add(this.dpH);
    this.dpV = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.05, 0.24), this.dpadMat);
    this.dpV.position.set(this.dpadAnchor.x, this.dpadAnchor.y + 0.004, this.dpadAnchor.z);
    this.group.add(this.dpV);

    // ABXY diamond.
    this.faceMeshes = {} as Record<PadFaceBtn, THREE.Mesh>;
    this.faceMats = {} as Record<PadFaceBtn, THREE.MeshBasicMaterial>;
    this.labelMeshes = {} as Record<PadFaceBtn, THREE.Mesh>;
    this.labelMats = {} as Record<
      PadFaceBtn,
      { normal: THREE.MeshBasicMaterial; pressed: THREE.MeshBasicMaterial }
    >;
    const labels: Record<PadFaceBtn, string> = { a: 'A', b: 'B', x: 'X', y: 'Y' };
    const btnGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.04, 18);
    const socketGeo = new THREE.CylinderGeometry(0.108, 0.112, 0.022, 18);
    (Object.keys(this.faceAnchors) as PadFaceBtn[]).forEach((btn) => {
      const anchor = this.faceAnchors[btn];
      const socket = new THREE.Mesh(
        socketGeo,
        new THREE.MeshBasicMaterial({ color: SOCKET }),
      );
      socket.position.set(anchor.x, anchor.y - 0.006, anchor.z);
      this.group.add(socket);
      const mat = new THREE.MeshBasicMaterial({ color: BTN_FACE });
      const mesh = new THREE.Mesh(btnGeo, mat);
      mesh.position.copy(anchor);
      this.group.add(mesh);
      this.faceMeshes[btn] = mesh;
      this.faceMats[btn] = mat;

      const normalMat = new THREE.MeshBasicMaterial({
        map: letterTexture(labels[btn], BTN_TEXT),
        transparent: true,
        depthWrite: false,
      });
      const pressedMat = new THREE.MeshBasicMaterial({
        map: letterTexture(labels[btn], BTN_PRESSED_TEXT),
        transparent: true,
        depthWrite: false,
      });
      const label = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.12), normalMat);
      label.rotation.x = -Math.PI / 2;
      label.position.set(anchor.x, anchor.y + 0.026, anchor.z);
      this.group.add(label);
      this.labelMeshes[btn] = label;
      this.labelMats[btn] = { normal: normalMat, pressed: pressedMat };
    });

    // Center menu dots.
    const dotMat = new THREE.MeshBasicMaterial({ color: ACCENT });
    const dotGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12);
    const dotL = new THREE.Mesh(dotGeo, dotMat);
    dotL.position.set(-0.10, 0.16, 0.02);
    this.group.add(dotL);
    const dotR = new THREE.Mesh(dotGeo, dotMat);
    dotR.position.set(0.10, 0.16, 0.02);
    this.group.add(dotR);

    this.group.visible = false;
    scene.add(this.group);
  }

  public setVisible(v: boolean): void {
    this.group.visible = v;
  }

  /** Move the left stick cap with deflection (-1..1). */
  public setStick(nx: number, ny: number): void {
    const cx = this.stickLAnchor.x + nx * 0.05;
    const cz = this.stickLAnchor.z + ny * 0.05;
    this.stickLCap.position.set(cx, this.stickLAnchor.y + 0.03, cz);
  }

  /** Move the right stick cap with deflection (-1..1). */
  public setStickR(nx: number, ny: number): void {
    const cx = this.stickRAnchor.x + nx * 0.05;
    const cz = this.stickRAnchor.z + ny * 0.05;
    this.stickRCap.position.set(cx, this.stickRAnchor.y + 0.03, cz);
  }

  /** Depress / highlight a face button (deep rose + white label, like the shoulder bumpers). */
  public setFace(btn: PadFaceBtn, down: boolean): void {
    const mesh = this.faceMeshes[btn];
    const mat = this.faceMats[btn];
    const label = this.labelMeshes[btn];
    const lmats = this.labelMats[btn];
    if (!mesh || !mat) return;
    mesh.position.y = this.faceAnchors[btn].y + (down ? -0.014 : 0);
    mat.color.set(down ? BTN_PRESSED : BTN_FACE);
    if (label && lmats) label.material = down ? lmats.pressed : lmats.normal;
  }

  /** Depress / highlight a shoulder bumper (LB / RB). */
  public setShoulder(side: 'l' | 'r', down: boolean): void {
    const mesh = this.shoulderMeshes[side];
    const mat = this.shoulderMats[side];
    if (!mesh || !mat) return;
    mesh.position.y = this.shoulderBaseY + (down ? -0.014 : 0);
    mat.color.set(down ? BTN_PRESSED : ACCENT);
  }

  /** Depress / highlight the D-pad cross on press. */
  public setDpad(down: boolean): void {
    const y = this.dpadAnchor.y + (down ? -0.014 : 0);
    this.dpH.position.y = y;
    this.dpV.position.y = y;
    this.dpadMat.color.set(down ? BTN_PRESSED : BTN_FACE);
  }

  /** Mirror the pad 180° for cat-facing, matching the 2D orientation. */
  public setOrientation(orient: 'cat' | 'viewer'): void {
    this.group.rotation.set(0.22, orient === 'cat' ? Math.PI : 0, 0);
  }

  /** World position of a shoulder bumper anchor (for the 3D tail to reach). */
  public shoulderWorld(side: 'l' | 'r', out: THREE.Vector3): THREE.Vector3 {
    return this.group.localToWorld(out.copy(this.shoulderAnchors[side]));
  }

  // Paw contact points: lift the resting paw above the stick cap / button top so
  // the mitten does not sink into the shell or clip through the stick.
  public stickLWorld(out: THREE.Vector3, dx = 0, dz = 0): THREE.Vector3 {
    out.copy(this.stickLAnchor);
    out.x += dx * 0.05;
    out.z += dz * 0.05;
    out.y += 0.16;
    return this.group.localToWorld(out);
  }

  public stickRWorld(out: THREE.Vector3, dx = 0, dz = 0): THREE.Vector3 {
    out.copy(this.stickRAnchor);
    out.x += dx * 0.05;
    out.z += dz * 0.05;
    out.y += 0.16;
    return this.group.localToWorld(out);
  }

  public faceWorld(btn: PadFaceBtn, out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.faceAnchors[btn]);
    out.y += 0.06;
    return this.group.localToWorld(out);
  }

  /** World position of the D-pad cross anchor (for the paw / bubble). */
  public dpadWorld(out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.dpadAnchor);
    out.y += 0.06;
    return this.group.localToWorld(out);
  }
}
