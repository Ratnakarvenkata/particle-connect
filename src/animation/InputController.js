import { Raycaster, Plane, Vector2, Vector3 } from 'three';
import { INTERACTION } from '../config.js';
import { damp } from '../utils/math.js';

/**
 * Pointer / touch / keyboard input.
 * - Projects the pointer onto the word plane (z = 0) by raycasting, so all
 *   interaction happens in world space.
 * - Short press (< clickMaxMs, < clickMaxMovePx) = click; longer = hold (attract).
 * - Strength values ease in/out so particles never snap.
 */
export class InputController {
  constructor(element, camera, callbacks) {
    this.element = element;
    this.camera = camera;
    this.callbacks = callbacks; // { onClick, onTogglePause, onReset, onFirstInteraction }

    this.ndc = new Vector2(0, 0);
    this.smoothNdc = new Vector2(0, 0); // for camera parallax
    this._zeroNdc = new Vector2(0, 0);
    this.world = new Vector3();
    this.prevWorld = new Vector3();
    this.hasPointer = false;
    this.isTouch = false;
    this.pressed = false;
    this.holding = false;
    this.downStamp = 0; // event timestamp (same clock as performance.now())
    this.downX = 0;
    this.downY = 0;

    this.active = 0; // eased 0..1
    this.attract = 0; // eased 0..1
    this.speed = 0; // world units / s
    this.interacted = false;

    this._raycaster = new Raycaster();
    this._plane = new Plane(new Vector3(0, 0, 1), 0);
    this._hit = new Vector3();

    this._onMove = this._onMove.bind(this);
    this._onDown = this._onDown.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onLeave = this._onLeave.bind(this);
    this._onKey = this._onKey.bind(this);

    element.addEventListener('pointermove', this._onMove);
    element.addEventListener('pointerdown', this._onDown);
    window.addEventListener('pointerup', this._onUp);
    window.addEventListener('pointercancel', this._onLeave);
    element.addEventListener('pointerleave', this._onLeave);
    window.addEventListener('keydown', this._onKey);
  }

  _updateNdc(e) {
    const rect = this.element.getBoundingClientRect();
    this.ndc.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
  }

  _markInteracted() {
    if (this.interacted) return;
    this.interacted = true;
    this.callbacks.onFirstInteraction?.();
  }

  _onMove(e) {
    this.isTouch = e.pointerType === 'touch';
    this._updateNdc(e);
    // Mouse: active while hovering. Touch: only while finger is down.
    this.hasPointer = !this.isTouch || this.pressed;
  }

  _onDown(e) {
    this.isTouch = e.pointerType === 'touch';
    this._updateNdc(e);
    this.pressed = true;
    this.hasPointer = true;
    this.downStamp = e.timeStamp;
    this.downX = e.clientX;
    this.downY = e.clientY;
    this.element.setPointerCapture?.(e.pointerId);
  }

  _onUp(e) {
    if (!this.pressed) return;
    // Event timestamps are immune to main-thread stalls (a timer is not)
    const dt = e.timeStamp - this.downStamp;
    const moved = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
    const wasHolding = this.holding;
    this.pressed = false;
    this.holding = false;
    if (this.isTouch) this.hasPointer = false;
    if (!wasHolding && dt < INTERACTION.clickMaxMs && moved < INTERACTION.clickMaxMovePx) {
      this._markInteracted();
      this.callbacks.onClick?.();
    }
  }

  _onLeave() {
    this.hasPointer = false;
    this.pressed = false;
    this.holding = false;
  }

  _onKey(e) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    // Only while the hero is on screen, and never steal keys from form fields/links
    if (this.callbacks.keysEnabled && !this.callbacks.keysEnabled()) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'A' || tag === 'BUTTON') return;
    if (e.code === 'Space') {
      e.preventDefault();
      this.callbacks.onTogglePause?.();
    } else if (e.code === 'KeyR') {
      this.callbacks.onReset?.();
    }
  }

  // Called once per frame (real time, even when paused, so easing stays smooth)
  update(dt) {
    // Hold is decided here, in the frame loop, which runs after queued input
    // events — so a late-delivered pointerup can never be mistaken for a hold.
    if (this.pressed && !this.holding && performance.now() - this.downStamp >= INTERACTION.clickMaxMs) {
      this.holding = true;
      this._markInteracted();
    }

    this._raycaster.setFromCamera(this.ndc, this.camera);
    if (this._raycaster.ray.intersectPlane(this._plane, this._hit)) {
      this.prevWorld.copy(this.world);
      this.world.copy(this._hit);
      this.speed = dt > 0 ? this.world.distanceTo(this.prevWorld) / dt : 0;
    }

    const fade = 1 / INTERACTION.pointerFade;
    this.active += ((this.hasPointer ? 1 : 0) - this.active) * damp(fade * 3, dt);
    this.attract += ((this.holding ? 1 : 0) - this.attract) * damp(fade * 3, dt);
    this.smoothNdc.lerp(this.hasPointer ? this.ndc : this._zeroNdc, damp(2.5, dt));
  }

  dispose() {
    this.element.removeEventListener('pointermove', this._onMove);
    this.element.removeEventListener('pointerdown', this._onDown);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointercancel', this._onLeave);
    this.element.removeEventListener('pointerleave', this._onLeave);
    window.removeEventListener('keydown', this._onKey);
  }
}
