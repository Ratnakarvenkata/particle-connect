// Loaded only with ?debug (dynamic import keeps it out of the main chunk).
export class DebugPanel {
  constructor(experience) {
    this.experience = experience;
    const el = document.createElement('pre');
    el.className = 'debug-panel';
    document.body.appendChild(el);
    this.el = el;
    this.timer = setInterval(() => this.update(), 250);
    this.update();
  }

  update() {
    const s = this.experience.getStats();
    this.el.textContent = [
      `fps        ${s.fps.toFixed(1)}`,
      `tier       ${s.tier}`,
      `particles  ${s.particles}`,
      `lines      ${s.lines}`,
      `state      ${s.state}`,
      `formation  ${s.formation.toFixed(3)}`,
      `paused     ${s.paused}`,
      `gpgpu      ${s.simSupported ? 'on' : 'off (fallback)'}`,
      `programs   ${s.programs}`,
      `shaders    ${s.shaderErrors === 0 ? 'ok' : s.shaderErrors + ' error(s)'}`,
    ].join('\n');
  }

  dispose() {
    clearInterval(this.timer);
    this.el.remove();
  }
}
