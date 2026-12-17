import { TIMELINE, SCATTER } from '../config.js';
import { clamp, easeInOutSine, easeOutCubic, easeInOutCubic } from '../utils/math.js';

export const STATES = {
  SCATTER: '01 SCATTER',
  DISCOVERY: '02 DISCOVERY',
  FORMATION: '03 FORMATION',
  LIVING: '04 LIVING',
  DISSOLVE: '05 DISSOLVE',
  DISSOLVED: '05 DISSOLVED',
  REASSEMBLY: '06 REASSEMBLY',
};

/**
 * Explicit narrative state machine. It owns two values:
 *   formation (0..1) – drives the shader mix between scatter and target
 *   spread    (1..1.4) – scales the scatter volume after a dissolve
 * Only one tween is ever active, so states cannot conflict. A click during a
 * transition starts a new tween from the *current* value (no jumps), with a
 * duration proportional to the remaining distance.
 */
export class StateMachine {
  constructor({ reducedMotion = false } = {}) {
    this.reducedMotion = reducedMotion;
    this.listeners = new Set();
    this.reset();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _set(state) {
    if (this.state === state) return;
    this.state = state;
    this.stateTime = 0;
    for (const fn of this.listeners) fn(state);
  }

  _tween(key, to, duration, ease, onDone) {
    const from = this[key];
    this.tween = { key, from, to, duration: Math.max(0.0001, duration), t: 0, ease, onDone };
  }

  reset() {
    this.tween = null;
    this.spreadTween = null;
    this.formation = 0;
    this.spread = 1;
    this.state = null;
    if (this.reducedMotion) {
      // Skip the scatter intro and show the formed word
      this.formation = 1;
      this._set(STATES.LIVING);
    } else {
      this._set(STATES.SCATTER);
    }
  }

  // Click toggles dissolve ⇄ reassembly from wherever we are
  toggle() {
    switch (this.state) {
      case STATES.SCATTER:
        this._startDiscovery();
        break;
      case STATES.DISCOVERY:
      case STATES.FORMATION:
      case STATES.LIVING:
      case STATES.REASSEMBLY:
        this._dissolve();
        break;
      case STATES.DISSOLVE:
      case STATES.DISSOLVED:
        this._reassemble();
        break;
      default:
        break;
    }
  }

  _startDiscovery() {
    this._set(STATES.DISCOVERY);
    this._tween('formation', 0.6, TIMELINE.discovery, easeInOutSine, () => {
      this._set(STATES.FORMATION);
      this._tween('formation', 1, TIMELINE.formation, easeOutCubic, () => this._set(STATES.LIVING));
    });
  }

  _dissolve() {
    this._set(STATES.DISSOLVE);
    const remaining = this.formation; // proportion of a full dissolve still to go
    this._tween('formation', 0, TIMELINE.dissolve * Math.max(remaining, 0.25), easeInOutCubic, () =>
      this._set(STATES.DISSOLVED),
    );
    this._tweenSpread(SCATTER.dissolveSpread, TIMELINE.dissolve);
  }

  _reassemble() {
    this._set(STATES.REASSEMBLY);
    const remaining = 1 - this.formation;
    this._tween('formation', 1, TIMELINE.reassembly * Math.max(remaining, 0.25), easeInOutCubic, () =>
      this._set(STATES.LIVING),
    );
  }

  _tweenSpread(to, duration) {
    this.spreadTween = { from: this.spread, to, t: 0, duration };
  }

  update(dt) {
    this.stateTime += dt;

    if (this.state === STATES.SCATTER && this.stateTime >= TIMELINE.scatterHold) {
      this._startDiscovery();
    }

    if (this.spreadTween) {
      const s = this.spreadTween;
      s.t += dt;
      const k = easeInOutSine(clamp(s.t / s.duration, 0, 1));
      this.spread = s.from + (s.to - s.from) * k;
      if (s.t >= s.duration) this.spreadTween = null;
    }

    const tw = this.tween;
    if (tw) {
      tw.t += dt;
      const k = tw.ease(clamp(tw.t / tw.duration, 0, 1));
      this[tw.key] = tw.from + (tw.to - tw.from) * k;
      if (tw.t >= tw.duration) {
        this[tw.key] = tw.to;
        this.tween = null;
        if (tw.onDone) tw.onDone();
      }
    }
  }
}
