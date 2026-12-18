/* RelicSound — 纯 WebAudio 合成的转盘音效与四类遗物登场旋律（无音频文件） */
(function () {
  'use strict';

  // 原创循环氛围配乐参数：D 大调五声/调式，72 BPM，16 拍 ≈ 13.33 秒一循环。
  // 旋律走向、和弦排列与节奏型都是本文件里现写的合成序列，不引用任何现成歌曲。
  const MUSIC_BPM = 72;
  const MUSIC_LOOP_BEATS = 16;
  const MUSIC_BUS_LEVEL = 0.5;   // 音乐总线相对 volume 的增益（让配乐轻于音效）
  const MUSIC_DEFAULT_VOLUME = 0.65;
  const MUSIC_TIMER_MS = 400;    // 前瞻调度器心跳
  const MUSIC_FADE_OUT = 0.9;    // stopMusic 后声部收声的淡出窗口（秒）
  const MUSIC_CLEANUP_MS = 1600; // 淡出后断开节点（毫秒）

  // 一圈和声：Dadd9 → Bm11 → Gmaj9 → A9sus → Dadd9（最后一小节 2+2 拍解决回主和弦）
  const MUSIC_CHORDS = [
    { beat: 0, beats: 4, root: 73.42, notes: [146.83, 220.00, 329.63, 369.99] },
    { beat: 4, beats: 4, root: 61.74, notes: [123.47, 185.00, 220.00, 293.66] },
    { beat: 8, beats: 4, root: 49.00, notes: [98.00, 146.83, 246.94, 369.99] },
    { beat: 12, beats: 2, root: 55.00, notes: [110.00, 164.81, 246.94, 293.66] },
    { beat: 14, beats: 2, root: 73.42, notes: [146.83, 220.00, 329.63, 369.99] }
  ];

  // 拨弦琶音用的 D 大调五声音阶（D E F# A B），以及每小节 8 个八分音符格子的走向（-1 = 休止）
  const MUSIC_SCALE = [293.66, 329.63, 369.99, 440.00, 493.88, 587.33, 659.25, 739.99, 880.00, 987.77, 1174.66];
  const MUSIC_ARP = [
    [5, -1, 7, 6, 8, 7, 5, -1],
    [4, 6, 7, -1, 9, 8, 7, 6],
    [5, 7, 8, -1, 9, 8, 7, -1],
    [3, 5, 6, 7, 8, 7, 5, -1]
  ];
  const MUSIC_BELL_TIMES = [3.5, 7.25, 11.5, 14.5]; // 拍
  const MUSIC_BELLS = [1174.66, 1318.51, 1479.98, 1760.00, 1975.53]; // D6 E6 F#6 A6 B6

  class RelicSound {
    constructor() {
      this.ctx = null;
      this.comp = null;        // 主压缩器（SFX 与音乐共用）
      this.master = null;
      this.musicBus = null;    // 独立音乐总线：只受 volume 影响，不受 muted 影响
      this.noiseBuf = null;
      this.muted = false;
      this.volume = MUSIC_DEFAULT_VOLUME;
      this.lastTickAt = 0;
      this.musicOn = false;    // 只作标记，不自行启动
      this.musicPlaying = false;
      this.musicSession = null;
      this.musicGen = 0;
    }

    ensure() {
      if (this.ctx) {
        try {
          if (!this.comp) this._ensureComp();
          if (!this.master) this._buildSfxBus();
          if (!this.musicBus) this._buildMusicBus();
        } catch (err) {
          return false;
        }
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return true;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        this.ctx = new AC();
        // 轻微压限，避免和弦叠加时削波；SFX 与音乐最后都汇入它
        this._ensureComp();
        // SFX 总线：保持 this.master 作为所有现有音效的唯一出口
        this._buildSfxBus();
        // 独立音乐总线：默认 0 增益，由 startMusic 淡入
        this._buildMusicBus();
        const len = Math.floor(this.ctx.sampleRate * 1.2);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return true;
      } catch (err) {
        try { if (this.master) this.master.disconnect(); } catch (e) { /* ignore */ }
        try { if (this.musicBus) this.musicBus.disconnect(); } catch (e) { /* ignore */ }
        try { if (this.comp) this.comp.disconnect(); } catch (e) { /* ignore */ }
        this.ctx = null;
        this.comp = null;
        this.master = null;
        this.musicBus = null;
        this.noiseBuf = null;
        return false;
      }
    }

    // 创建（或复用）压缩器，并把输出接到 destination
    _ensureComp() {
      if (!this.ctx) return null;
      if (this.comp) return this.comp;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 5;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      comp.connect(this.ctx.destination);
      this.comp = comp;
      return comp;
    }

    // SFX 总线：保留 this.master 的语义，只受 muted / volume 影响
    _buildSfxBus() {
      if (!this.ctx) return null;
      try { if (this.master) this.master.disconnect(); } catch (err) { /* ignore */ }
      const g = this.ctx.createGain();
      g.gain.value = this.muted ? 0 : this.volume;
      g.connect(this._ensureComp());
      this.master = g;
      return g;
    }

    // 音乐总线：与 SFX 并行但独立，不受 muted 影响；只在 startMusic 时淡入
    _buildMusicBus() {
      if (!this.ctx) return null;
      try { if (this.musicBus) this.musicBus.disconnect(); } catch (err) { /* ignore */ }
      const g = this.ctx.createGain();
      g.gain.value = 0;
      g.connect(this._ensureComp());
      this.musicBus = g;
      return g;
    }

    setMuted(muted) {
      this.muted = !!muted;
      if (this.master && this.ctx) {
        const t = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, t, 0.025);
      }
    }

    setVolume(v) {
      const n = Number(v);
      this.volume = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : MUSIC_DEFAULT_VOLUME;
      if (this.ctx) {
        const t = this.ctx.currentTime;
        if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, t, 0.04);
        // 音乐只在播放时跟随音量；已停播/正在淡出的总线保持 0
        if (this.musicBus && this.musicPlaying) {
          this.musicBus.gain.setTargetAtTime(this.volume * MUSIC_BUS_LEVEL, t, 0.04);
        }
      }
      return this.volume;
    }

    setMusicOn(on) {
      this.musicOn = !!on;
      if (this.musicOn) {
        if (this.ensure()) this.startMusic();
      } else {
        this.stopMusic();
      }
    }

    /* ---------- 原创合成配乐：全部由 WebAudio 节点现场合成，无音频文件、无外部 URL ---------- */

    // 给当前正在排的循环记账；节流回收时按循环桶整批断开
    _track(session, node, isSource) {
      if (!node || !session) return node;
      const bucket = session.current;
      if (bucket) {
        bucket.nodes.push(node);
        if (isSource) bucket.sources.push(node);
      } else {
        session.nodes.push(node);
        if (isSource) session.sources.push(node);
      }
      return node;
    }

    // 合成的混响脉冲响应：按指数衰减的低通噪声，左右声道用不同的伪随机序列
    _makeReverbIR(seconds, decay) {
      const rate = this.ctx.sampleRate;
      const len = Math.max(1, Math.floor(rate * seconds));
      const buf = this.ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        let seed = ch === 0 ? 0x9e3779b9 : 0x51ed270b;
        let lp = 0;
        for (let i = 0; i < len; i++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          const white = (seed / 4294967296) * 2 - 1;
          lp += (white - lp) * 0.42; // 一阶低通，柔化高频
          data[i] = lp * Math.pow(1 - i / len, decay);
        }
      }
      return buf;
    }

    _createMusicSession(gen) {
      const ctx = this.ctx;
      const beat = 60 / MUSIC_BPM;
      const bus = ctx.createGain();
      bus.gain.value = 1;
      bus.connect(this.musicBus);
      const session = {
        gen: gen,
        bus: bus,
        nodes: [bus],
        sources: [],
        buckets: [],
        current: null,
        delaySend: null,
        timer: null,
        disposeTimer: null,
        loopIndex: 0,
        nextLoopAt: 0,
        loopDur: beat * MUSIC_LOOP_BEATS
      };
      // 合成混响：主和声/拨弦/铃音整体送一点湿润感
      try {
        if (ctx.createConvolver) {
          const conv = ctx.createConvolver();
          conv.buffer = this._makeReverbIR(2.4, 3.0);
          const wet = ctx.createGain();
          wet.gain.value = 0.24;
          bus.connect(conv);
          conv.connect(wet);
          wet.connect(this.musicBus);
          session.nodes.push(conv, wet);
        }
      } catch (err) { /* 没有 Convolver 的环境退化为纯干声 + 延迟 */ }
      // 附点八分延迟：给拨弦/铃音一点回声尾巴
      try {
        const delay = ctx.createDelay(2);
        delay.delayTime.value = Math.min(1.8, beat * 0.75);
        const fb = ctx.createGain();
        fb.gain.value = 0.3;
        const tone = ctx.createBiquadFilter();
        tone.type = 'lowpass';
        tone.frequency.value = 2200;
        tone.Q.value = 0.5;
        const wet = ctx.createGain();
        wet.gain.value = 0.32;
        const send = ctx.createGain();
        send.gain.value = 0.5;
        send.connect(delay);
        delay.connect(tone);
        tone.connect(fb);
        fb.connect(delay);
        delay.connect(wet);
        wet.connect(this.musicBus);
        session.delaySend = send;
        session.nodes.push(delay, fb, tone, wet, send);
      } catch (err) { session.delaySend = null; }
      return session;
    }

    startMusic() {
      if (!this.musicOn || this.musicPlaying) return;
      if (!this.ensure() || !this.ctx) return;
      const ctx = this.ctx;
      let session = null;
      try {
        this.musicGen += 1;
        const gen = this.musicGen;
        this._buildMusicBus(); // 每次开播都用一条全新的干净音乐总线
        if (!this.musicBus) return;
        session = this._createMusicSession(gen);
        this.musicSession = session;
        this.musicPlaying = true;
        const t = ctx.currentTime;
        this.musicBus.gain.setValueAtTime(0.0001, t);
        this.musicBus.gain.setTargetAtTime(this.volume * MUSIC_BUS_LEVEL, t, 0.4);
        session.nextLoopAt = t + 0.16;
        this._scheduleMusicLoop(session);
        session.timer = setInterval(() => this._musicTick(session, gen), MUSIC_TIMER_MS);
      } catch (err) {
        if (session) this._disposeMusicSession(session, true);
        this.musicPlaying = false;
        this.musicSession = null;
        try { if (this.musicBus) this.musicBus.disconnect(); } catch (e) { /* ignore */ }
        this.musicBus = null;
      }
    }

    stopMusic() {
      const session = this.musicSession;
      this.musicPlaying = false;
      if (!session) return;
      this.musicSession = null;
      if (session.timer) {
        clearInterval(session.timer);
        session.timer = null;
      }
      const gen = session.gen;
      const ctx = this.ctx;
      if (ctx) {
        const t = ctx.currentTime;
        if (this.musicBus) this.musicBus.gain.setTargetAtTime(0, t, 0.15);
        // 已预排的声部（包括下一循环还没开始的）统一在淡出窗口后收声
        for (const bucket of session.buckets) {
          for (const src of bucket.sources) {
            try { src.stop(t + MUSIC_FADE_OUT); } catch (err) { /* ignore */ }
          }
        }
      }
      if (session.disposeTimer) clearTimeout(session.disposeTimer);
      session.disposeTimer = setTimeout(() => {
        session.disposeTimer = null;
        this._disposeMusicSession(session, this.musicGen === gen);
      }, MUSIC_CLEANUP_MS);
    }

    _disposeMusicSession(session, dropBus) {
      if (!session) return;
      if (session.timer) {
        clearInterval(session.timer);
        session.timer = null;
      }
      if (session.disposeTimer) {
        clearTimeout(session.disposeTimer);
        session.disposeTimer = null;
      }
      for (const bucket of session.buckets) {
        for (const src of bucket.sources) { try { src.stop(); } catch (err) { /* ignore */ } }
        for (const node of bucket.nodes) { try { node.disconnect(); } catch (err) { /* ignore */ } }
      }
      session.buckets.length = 0;
      for (const src of session.sources) { try { src.stop(); } catch (err) { /* ignore */ } }
      for (const node of session.nodes) { try { node.disconnect(); } catch (err) { /* ignore */ } }
      session.nodes.length = 0;
      session.sources.length = 0;
      if (dropBus) {
        if (this.musicSession === session) this.musicSession = null;
        if (this.musicBus) {
          try { this.musicBus.disconnect(); } catch (err) { /* ignore */ }
          this.musicBus = null;
        }
      }
    }

    // lookahead 心跳：始终保持“当前循环 + 下一循环”已排好；顺带回收已结束的循环节点
    _musicTick(session, gen) {
      if (!this.musicPlaying || this.musicSession !== session || this.musicGen !== gen) return;
      const ctx = this.ctx;
      if (!ctx) return;
      const now = ctx.currentTime;
      for (let i = session.buckets.length - 1; i >= 0; i--) {
        const bucket = session.buckets[i];
        if (bucket.endAt && bucket.endAt < now - 0.3) {
          for (const node of bucket.nodes) { try { node.disconnect(); } catch (err) { /* ignore */ } }
          session.buckets.splice(i, 1);
        }
      }
      try {
        let guard = 0;
        while (session.nextLoopAt < now + session.loopDur + 0.25 && guard++ < 3) {
          this._scheduleMusicLoop(session);
        }
      } catch (err) {
        this.stopMusic();
      }
    }

    _scheduleMusicLoop(session) {
      const ctx = this.ctx;
      const beat = 60 / MUSIC_BPM;
      const loopDur = beat * MUSIC_LOOP_BEATS;
      const now = ctx.currentTime;
      let t0 = session.nextLoopAt;
      // 后台被节流、错过了循环边界：不追赶旧拍点（避免多个循环叠着响），而是从当下重新起一圈
      if (t0 < now - 0.05) t0 = now + 0.08;
      session.nextLoopAt = t0 + loopDur;
      session.loopDur = loopDur;
      const li = session.loopIndex;
      session.loopIndex = li + 1;

      const bucket = { nodes: [], sources: [], endAt: t0 + loopDur + 3.0 };
      session.buckets.push(bucket);
      session.current = bucket;
      try {
        // 1) 柔和 pad 和弦 + 低音
        for (const chord of MUSIC_CHORDS) {
          const at = t0 + chord.beat * beat;
          const dur = chord.beats * beat;
          this._musicPad(session, at, dur, chord.notes);
          this._musicBass(session, at, dur, chord.root);
        }
        // 2) 三角波拨弦琶音（D 大调五声，8 分音符，带休止与左右轻摆）
        for (let bar = 0; bar < MUSIC_ARP.length; bar++) {
          const row = MUSIC_ARP[bar];
          for (let step = 0; step < row.length; step++) {
            const idx = row[step];
            if (idx < 0) continue;
            const at = t0 + (bar * 4 + step * 0.5) * beat;
            const accent = step === 0 ? 1.14 : (step % 2 === 0 ? 0.96 : 0.85);
            const drift = 1 + 0.06 * Math.sin((li + bar * 3 + step) * 1.7);
            const pan = Math.sin((step + li * 2 + bar) * 0.9) * 0.3;
            this._musicPluck(session, at + 0.006, MUSIC_SCALE[idx], 0.056 * accent * drift, pan, 0.3);
          }
        }
        // 3) 清脆铃音：每轮 4 颗，音高随循环轮换
        for (let i = 0; i < MUSIC_BELL_TIMES.length; i++) {
          const at = t0 + MUSIC_BELL_TIMES[i] * beat;
          const freq = MUSIC_BELLS[(i + li) % MUSIC_BELLS.length];
          const pan = (i % 2 === 0 ? -0.4 : 0.4) * (0.6 + 0.4 * Math.sin(li + i));
          this._musicBell(session, at, freq, 0.024, pan);
        }
        // 4) 极轻的风声
        this._musicAir(session, t0, beat * 6.4, { freq: 460, to: 920, q: 0.5, vol: 0.012, pan: -0.18 });
        this._musicAir(session, t0 + beat * 8, beat * 6.2, { freq: 380, to: 780, q: 0.5, vol: 0.010, pan: 0.22 });
        // 5) 沙锤：每两拍在后半拍轻点一下，力度非常轻
        for (let s = 0; s < MUSIC_LOOP_BEATS * 2; s++) {
          if (s % 4 !== 3) continue;
          const at = t0 + s * 0.5 * beat;
          const v = 0.0085 * (1 + 0.3 * Math.sin(s * 1.3 + li * 0.7));
          this._musicShaker(session, at, v, -0.25 + 0.5 * (Math.floor(s / 4) % 2));
        }
      } finally {
        session.current = null;
      }
    }

    _musicPad(session, t0, dur, notes) {
      const ctx = this.ctx;
      const attack = Math.min(1.0, dur * 0.45);
      const release = 1.15;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.Q.value = 0.55;
      filt.frequency.setValueAtTime(420, t0);
      filt.frequency.linearRampToValueAtTime(1180, t0 + Math.min(2.6, dur * 0.6));
      filt.frequency.linearRampToValueAtTime(640, t0 + dur + release);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(1, t0 + attack);
      env.gain.setValueAtTime(1, t0 + Math.max(attack, dur - 0.35));
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + release);
      filt.connect(env);
      env.connect(session.bus);
      this._track(session, filt);
      this._track(session, env);
      const stopAt = t0 + dur + release + 0.08;
      notes.forEach((freq, i) => {
        const g = ctx.createGain();
        g.gain.value = i === 0 ? 0.021 : 0.017;
        g.connect(filt);
        this._track(session, g);
        const tri = ctx.createOscillator();
        tri.type = 'triangle';
        tri.frequency.setValueAtTime(freq, t0);
        tri.detune.setValueAtTime(-5, t0);
        tri.connect(g);
        tri.start(t0);
        tri.stop(stopAt);
        this._track(session, tri, true);
        const sine = ctx.createOscillator();
        sine.type = 'sine';
        sine.frequency.setValueAtTime(freq, t0);
        sine.detune.setValueAtTime(6, t0);
        sine.connect(g);
        sine.start(t0);
        sine.stop(stopAt);
        this._track(session, sine, true);
      });
    }

    _musicBass(session, t0, dur, root) {
      const ctx = this.ctx;
      const attack = 0.24;
      const release = 0.95;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 310;
      filt.Q.value = 0.6;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(1, t0 + attack);
      env.gain.setValueAtTime(1, t0 + Math.max(attack, dur - 0.25));
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + release);
      filt.connect(env);
      env.connect(session.bus);
      this._track(session, filt);
      this._track(session, env);
      const stopAt = t0 + dur + release + 0.08;
      [['sine', root, 0.08], ['triangle', root, 0.026], ['sine', root * 2, 0.022]].forEach((v) => {
        const osc = ctx.createOscillator();
        osc.type = v[0];
        osc.frequency.setValueAtTime(v[1], t0);
        const g = ctx.createGain();
        g.gain.value = v[2];
        osc.connect(g);
        g.connect(filt);
        osc.start(t0);
        osc.stop(stopAt);
        this._track(session, osc, true);
        this._track(session, g);
      });
    }

    _musicPluck(session, t0, freq, vol, pan, send) {
      const ctx = this.ctx;
      const dur = 1.05;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(Math.max(0.001, vol), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      this._track(session, g);
      let out = g;
      if (ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = pan || 0;
        g.connect(p);
        out = p;
        this._track(session, p);
      }
      out.connect(session.bus);
      if (session.delaySend) {
        const ds = ctx.createGain();
        ds.gain.value = send === undefined ? 0.28 : send;
        out.connect(ds);
        ds.connect(session.delaySend);
        this._track(session, ds);
      }
      const stopAt = t0 + dur + 0.06;
      const tri = ctx.createOscillator();
      tri.type = 'triangle';
      tri.frequency.setValueAtTime(freq, t0);
      tri.connect(g);
      tri.start(t0);
      tri.stop(stopAt);
      this._track(session, tri, true);
    }

    _musicBell(session, t0, freq, vol, pan) {
      const ctx = this.ctx;
      const dur = 2.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(Math.max(0.001, vol), t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      this._track(session, g);
      let out = g;
      if (ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = pan || 0;
        g.connect(p);
        out = p;
        this._track(session, p);
      }
      out.connect(session.bus);
      if (session.delaySend) {
        const ds = ctx.createGain();
        ds.gain.value = 0.4;
        out.connect(ds);
        ds.connect(session.delaySend);
        this._track(session, ds);
      }
      const stopAt = t0 + dur + 0.06;
      [[freq, 1], [freq * 2.76, 0.16]].forEach((v) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(v[0], t0);
        if (v[1] === 1) {
          osc.connect(g);
        } else {
          const og = ctx.createGain();
          og.gain.value = v[1];
          osc.connect(og);
          og.connect(g);
          this._track(session, og);
        }
        osc.start(t0);
        osc.stop(stopAt);
        this._track(session, osc, true);
      });
    }

    _musicAir(session, t0, dur, opts) {
      if (!this.noiseBuf) return;
      const ctx = this.ctx;
      opts = opts || {};
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.Q.value = opts.q === undefined ? 0.5 : opts.q;
      const base = opts.freq || 520;
      flt.frequency.setValueAtTime(base, t0);
      flt.frequency.exponentialRampToValueAtTime(opts.to || base * 1.8, t0 + dur * 0.55);
      flt.frequency.exponentialRampToValueAtTime(base, t0 + dur);
      const g = ctx.createGain();
      const peak = opts.vol === undefined ? 0.012 : opts.vol;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + Math.min(1.8, dur * 0.4));
      g.gain.linearRampToValueAtTime(peak * 0.6, t0 + dur * 0.7);
      g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
      let out = g;
      if (opts.pan !== undefined && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = opts.pan;
        g.connect(p);
        out = p;
        this._track(session, p);
      }
      src.connect(flt);
      flt.connect(g);
      out.connect(session.bus);
      src.start(t0);
      src.stop(t0 + dur + 0.06);
      this._track(session, src, true);
      this._track(session, flt);
      this._track(session, g);
    }

    _musicShaker(session, t0, vol, pan) {
      if (!this.noiseBuf) return;
      const ctx = this.ctx;
      const dur = 0.085;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const flt = ctx.createBiquadFilter();
      flt.type = 'highpass';
      flt.frequency.value = 5600;
      flt.Q.value = 0.7;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(Math.max(0.0005, vol), t0 + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      this._track(session, g);
      let out = g;
      if (ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = pan || 0;
        g.connect(p);
        out = p;
        this._track(session, p);
      }
      src.connect(flt);
      flt.connect(g);
      out.connect(session.bus);
      src.start(t0);
      src.stop(t0 + dur + 0.03);
      this._track(session, src, true);
      this._track(session, flt);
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
