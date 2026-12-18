/* RelicSound — 纯 WebAudio 合成的转盘音效与四类遗物登场旋律（无音频文件） */
(function () {
  'use strict';

  class RelicSound {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.noiseBuf = null;
      this.muted = false;
      this.volume = 0.62;
      this.lastTickAt = 0;
    }

    ensure() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return true;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        // 轻微压限，避免和弦叠加时削波
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 5;
        comp.attack.value = 0.004;
        comp.release.value = 0.2;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);
        const len = Math.floor(this.ctx.sampleRate * 1.2);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return true;
      } catch (err) {
        this.ctx = null;
        this.master = null;
        return false;
      }
    }

    setMuted(muted) {
      this.muted = !!muted;
      if (this.master && this.ctx) {
        const t = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, t, 0.025);
      }
    }

    now() {
      return this.ctx ? this.ctx.currentTime : 0;
    }

    // 基础音色：振荡器 + 包络；可选频率滑动、低通、颤音
    tone(freq, when, dur, opts) {
      if (!this.ctx || this.muted) return;
      opts = opts || {};
      const ctx = this.ctx;
      const t0 = Math.max(ctx.currentTime, when);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = opts.type || 'sine';
      osc.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (opts.glide) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.glide), t0 + dur * (opts.glideAt || 1));
      }
      if (opts.detune) osc.detune.setValueAtTime(opts.detune, t0);
      let out = gain;
      if (opts.filter) {
        const flt = ctx.createBiquadFilter();
        flt.type = opts.filter.type || 'lowpass';
        flt.frequency.setValueAtTime(opts.filter.freq || 1200, t0);
        if (opts.filter.to) flt.frequency.exponentialRampToValueAtTime(Math.max(40, opts.filter.to), t0 + dur);
        flt.Q.value = opts.filter.q || 0.8;
        gain.connect(flt);
        out = flt;
      }
      if (opts.pan && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = opts.pan;
        out.connect(p);
        out = p;
      }
      out.connect(this.master);
      const peak = Math.max(0.0002, opts.vol === undefined ? 0.08 : opts.vol);
      const attack = Math.min(dur * 0.5, opts.attack === undefined ? 0.008 : opts.attack);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + Math.max(0.002, attack));
      if (opts.sustain) {
        gain.gain.setValueAtTime(peak, t0 + Math.max(attack, dur * 0.55));
      }
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.start(t0);
      osc.stop(t0 + dur + 0.04);
      if (opts.vibrato) {
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.value = opts.vibrato.rate || 5.2;
        lfoGain.gain.value = opts.vibrato.depth || 4;
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        lfo.start(t0 + (opts.vibrato.delay || 0));
        lfo.stop(t0 + dur + 0.04);
      }
    }

    // 噪声：用于风声、抖动、爆汁
    noise(when, dur, opts) {
      if (!this.ctx || this.muted || !this.noiseBuf) return;
      opts = opts || {};
      const ctx = this.ctx;
      const t0 = Math.max(ctx.currentTime, when);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const flt = ctx.createBiquadFilter();
      flt.type = opts.type || 'bandpass';
      flt.frequency.setValueAtTime(Math.max(30, opts.freq || 1200), t0);
      if (opts.to) flt.frequency.exponentialRampToValueAtTime(Math.max(30, opts.to), t0 + dur);
      flt.Q.value = opts.q === undefined ? 0.8 : opts.q;
      const gain = ctx.createGain();
      const peak = opts.vol === undefined ? 0.05 : opts.vol;
      const attack = opts.attack === undefined ? 0.01 : opts.attack;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + Math.max(0.003, attack));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      let out = gain;
      if (opts.pan && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = opts.pan;
        gain.connect(p);
        out = p;
      }
      src.connect(flt);
      flt.connect(gain);
      out.connect(this.master);
      src.start(t0);
      src.stop(t0 + dur + 0.04);
    }

    // 转盘每经过一格时的“咔哒”声
    tick(progress) {
      if (!this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      if (now - this.lastTickAt < 0.028) return;
      this.lastTickAt = now;
      const p = progress === undefined ? 0.5 : progress;
      const vol = 0.02 + 0.024 * (1 - p);
      this.tone(980 + 340 * (1 - p), now, 0.035, { type: 'triangle', vol: vol, glide: 720, attack: 0.001 });
      this.noise(now, 0.022, { type: 'highpass', freq: 2600, q: 0.7, vol: 0.018, attack: 0.001 });
    }

    spinStart() {
      if (!this.ensure() || this.muted) return;
      const t = this.now();
      // 低频推力 + 一段向上扫的风声
      this.tone(96, t, 0.55, { type: 'sine', vol: 0.16, glide: 52, attack: 0.01 });
      this.noise(t, 0.62, { type: 'bandpass', freq: 240, to: 2200, q: 1.3, vol: 0.085, attack: 0.1 });
      this.tone(196, t + 0.04, 0.5, { type: 'sawtooth', vol: 0.02, glide: 392, filter: { type: 'lowpass', freq: 900, to: 2400 } });
      [880, 1174.66, 1567.98].forEach((f, i) => {
        this.tone(f, t + 0.05 + i * 0.055, 0.22, { type: 'triangle', vol: 0.03, attack: 0.002 });
      });
    }

    spinStop() {
      if (!this.ctx || this.muted) return;
      const t = this.now();
      this.tone(120, t, 0.22, { type: 'sine', vol: 0.13, glide: 58, attack: 0.004 });
      this.noise(t, 0.12, { type: 'lowpass', freq: 520, q: 0.7, vol: 0.05, attack: 0.004 });
    }

    // 小提示音：打开图鉴 / 轻点
    uiOpen() {
      if (!this.ctx || this.muted) return;
      const t = this.now();
      this.tone(523.25, t, 0.14, { type: 'sine', vol: 0.035, attack: 0.004 });
      this.tone(783.99, t + 0.06, 0.18, { type: 'sine', vol: 0.03, attack: 0.004 });
    }

    uiOn() {
      if (!this.ctx || this.muted) return;
      const t = this.now();
      this.tone(659.25, t, 0.14, { type: 'triangle', vol: 0.05, attack: 0.004 });
      this.tone(987.77, t + 0.07, 0.2, { type: 'triangle', vol: 0.045, attack: 0.004 });
    }

    win(category) {
      if (!this.ensure() || this.muted) return;
      const t = this.now() + 0.03;
      const N = {
        D3: 146.83, A3: 220, Bb3: 233.08, C4: 261.63, Cs4: 277.18, D4: 293.66, E4: 329.63, Fs4: 369.99,
        G4: 392, Gs4: 415.3, A4: 440, B4: 493.88, C5: 523.25, Cs5: 554.37, D5: 587.33, E5: 659.25,
        Fs5: 739.99, G5: 783.99, A5: 880, B5: 987.77, C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98
      };

      if (category === 'wild') {
        // 森林长笛：D 大调五声音阶，带点草木气息
        this.noise(t, 0.5, { type: 'bandpass', freq: 1600, to: 4200, q: 0.7, vol: 0.035, attack: 0.12 });
        this.tone(N.D3, t, 0.9, { type: 'sine', vol: 0.06, attack: 0.08 });
        const seq = [N.D4, N.E4, N.Fs4, N.A4, N.B4, N.D5, N.Fs5];
        seq.forEach((f, i) => {
          const at = t + 0.04 + i * 0.085;
          this.tone(f, at, 0.5, { type: 'triangle', vol: 0.085 - i * 0.005, attack: 0.02, vibrato: { rate: 5.4, depth: 5.5, delay: 0.12 } });
          this.tone(f * 2, at, 0.32, { type: 'sine', vol: 0.018, attack: 0.02 });
        });
        [N.A4, N.D5, N.Fs5].forEach((f, i) => this.tone(f, t + 0.72 + i * 0.03, 0.55, { type: 'triangle', vol: 0.04, attack: 0.02 }));
        // 小木鱼/沙锤
        for (let i = 0; i < 3; i++) {
          this.noise(t + 0.08 + i * 0.16, 0.1, { type: 'bandpass', freq: 5200, q: 0.8, vol: 0.032, attack: 0.006, pan: -0.25 + i * 0.25 });
        }
      } else if (category === 'dark') {
        // 低音轰鸣 + 下行小调 + 不协和的高频闪音
        this.tone(56, t, 0.95, { type: 'sine', vol: 0.2, glide: 34, attack: 0.006 });
        this.tone(N.D3, t, 1.15, { type: 'sawtooth', vol: 0.038, attack: 0.03, filter: { type: 'lowpass', freq: 320, to: 190 } });
        this.noise(t, 0.65, { type: 'lowpass', freq: 340, q: 1.2, vol: 0.085, attack: 0.004 });
        const seq = [N.D4, N.Cs4, N.C4, N.Bb3, N.A3];
        seq.forEach((f, i) => {
          const at = t + 0.06 + i * 0.13;
          this.tone(f, at, 0.42, { type: 'sawtooth', vol: 0.06, attack: 0.012, filter: { type: 'lowpass', freq: 860 - i * 90, to: 360, q: 1.8 }, vibrato: { rate: 4.2, depth: 6 } });
          this.tone(f / 2, at, 0.44, { type: 'square', vol: 0.018, attack: 0.012, filter: { type: 'lowpass', freq: 420 } });
        });
        this.tone(N.D3, t + 0.66, 0.85, { type: 'sawtooth', vol: 0.075, attack: 0.01, filter: { type: 'lowpass', freq: 520, to: 180, q: 1.4 } });
        this.tone(N.Gs4 * 2, t + 0.08, 0.7, { type: 'triangle', vol: 0.018, attack: 0.06, vibrato: { rate: 7, depth: 18 } });
        this.tone(62, t + 0.66, 0.6, { type: 'sine', vol: 0.14, glide: 38, attack: 0.01 });
      } else if (category === 'snack') {
        // 焦糖色的小跳音：大调琶音 + 弹跳 + 糖果般的高音
        this.noise(t, 0.16, { type: 'bandpass', freq: 1100, q: 1.2, vol: 0.06, attack: 0.004 });
        this.tone(220, t, 0.16, { type: 'sine', vol: 0.12, glide: 520, attack: 0.004 });
        const mel = [
          [N.C5, 0.00, 0.24], [N.E5, 0.075, 0.24], [N.G5, 0.15, 0.26], [N.C6, 0.24, 0.4],
          [N.G5, 0.36, 0.2], [N.E5, 0.43, 0.2], [N.G5, 0.5, 0.2], [N.C6, 0.57, 0.46]
        ];
        mel.forEach((m, i) => {
          this.tone(m[0], t + 0.04 + m[1], m[2], { type: 'triangle', vol: 0.088 - i * 0.004, attack: 0.006, vibrato: i > 4 ? { rate: 6.2, depth: 4 } : null });
          this.tone(m[0] * 2, t + 0.04 + m[1], m[2] * 0.7, { type: 'sine', vol: 0.022, attack: 0.004 });
        });
        [N.C6, N.E6, N.G6].forEach((f, i) => this.tone(f, t + 0.6 + i * 0.045, 0.42, { type: 'sine', vol: 0.032, attack: 0.006 }));
        for (let i = 0; i < 4; i++) {
          this.noise(t + 0.26 + i * 0.105, 0.07, { type: 'highpass', freq: 5200, q: 0.8, vol: 0.022, attack: 0.004, pan: -0.3 + i * 0.2 });
        }
      } else if (category === 'fruit') {
        // 多汁的拨弦上行 + 水花 + 气泡
        this.noise(t, 0.5, { type: 'bandpass', freq: 650, to: 2400, q: 0.8, vol: 0.085, attack: 0.022 });
        const seq = [N.G4, N.B4, N.D5, N.Fs5, N.A5, N.B5, N.D6, N.E6];
        seq.forEach((f, i) => {
          const at = t + 0.03 + i * 0.068;
          this.tone(f, at, 0.48, { type: 'triangle', vol: 0.08 - i * 0.004, attack: 0.005, glideAt: 0.25 });
          this.tone(f * 2, at, 0.18, { type: 'sine', vol: 0.03, attack: 0.003 });
        });
        [N.D6, N.Fs5, N.A5, N.E6].forEach((f, i) => this.tone(f, t + 0.62 + i * 0.04, 0.5, { type: 'sine', vol: 0.034, attack: 0.01, vibrato: { rate: 6, depth: 5 } }));
        // 气泡啵啵声
        [[0.2, 520, 900], [0.36, 760, 1250], [0.5, 430, 760], [0.72, 620, 1000]].forEach((b, i) => {
          this.tone(b[1], t + b[0], 0.11, { type: 'sine', vol: 0.05, glide: b[2], attack: 0.005, pan: -0.3 + i * 0.2 });
        });
        this.tone(110, t, 0.35, { type: 'sine', vol: 0.09, glide: 70, attack: 0.006 });
      }
    }
  }

  window.RelicSound = RelicSound;
})();
