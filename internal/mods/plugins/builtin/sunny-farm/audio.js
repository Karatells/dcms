// Процедурный звуковой движок (WebAudio API, без внешних файлов)
export class FarmAudio {
  constructor() {
    this.muted = localStorage.getItem('sunny_farm_muted') === '1';
    this.ctx = null;
  }

  _ctx() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  toggle() {
    this.muted = !this.muted;
    localStorage.setItem('sunny_farm_muted', this.muted ? '1' : '0');
    if (!this.muted) this.click();
    return this.muted;
  }

  _tone(freq, dur, type = 'sine', vol = 0.08, delay = 0, slideTo = null) {
    const ctx = this._ctx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  click() {
    this._tone(520, 0.055, 'triangle', 0.05, 0, 680);
  }

  plant() {
    this._tone(190, 0.09, 'triangle', 0.09, 0, 120);
    this._tone(340, 0.08, 'sine', 0.06, 0.05, 480);
  }

  water() {
    this._tone(420, 0.08, 'sine', 0.06, 0, 620);
    this._tone(560, 0.09, 'sine', 0.05, 0.06, 780);
    this._tone(700, 0.11, 'sine', 0.04, 0.12, 520);
  }

  fertilize() {
    [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.12, 'triangle', 0.055, i * 0.045));
  }

  harvest() {
    this._tone(587, 0.10, 'triangle', 0.08, 0);
    this._tone(784, 0.12, 'triangle', 0.08, 0.055);
    this._tone(1046, 0.18, 'sine', 0.07, 0.11);
  }

  coin() {
    this._tone(988, 0.08, 'sine', 0.07, 0);
    this._tone(1319, 0.18, 'sine', 0.08, 0.07);
  }

  levelUp() {
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((f, i) => this._tone(f, 0.22, 'triangle', 0.09, i * 0.08));
  }
}
