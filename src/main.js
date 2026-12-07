import WaveSurfer from 'wavesurfer.js';

/* ============ Audio Engine ============ */
let actx;

function ensureCtx() {
  if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') actx.resume();
  return actx;
}

class Deck {
  constructor(id) {
    this.id = id;
    this.file = null;
    this.name = '';
    this.bpm = null;
    this.playing = false;
    this.loopOn = false;
    this.cueTime = 0;
    this.tempo = 0;      // percent
    this.eq = { bass: 0, mid: 0, treble: 0 }; // dB -24..+6
    this.ctx = ensureCtx();
    this.gain = this.ctx.createGain();
    this.bass = this.ctx.createBiquadFilter();
    this.mid = this.ctx.createBiquadFilter();
    this.treble = this.ctx.createBiquadFilter();
    this.bass.type = 'lowshelf'; this.bass.frequency.value = 250;
    this.mid.type = 'peaking'; this.mid.frequency.value = 1500; this.mid.Q.value = 1;
    this.treble.type = 'highshelf'; this.treble.frequency.value = 5000;
    // chain: source -> bass -> mid -> treble -> gain -> destination
    this.bass.connect(this.mid); this.mid.connect(this.treble);
    this.treble.connect(this.gain); this.gain.connect(this.ctx.destination);
    this.source = null;
    this.startedAt = 0;
    this.offset = 0;
    this.loopStart = 0;
    this.loopEnd = 0;
    this.buffer = null;

    this.wave = WaveSurfer.create({
      container: document.getElementById('wave' + id),
      waveColor: id === 'A' ? '#7a4a9c' : '#3a7a8c',
      progressColor: id === 'A' ? '#ff2d95' : '#00f0ff',
      barWidth: 2, barGap: 1, barRadius: 2, height: 52,
      cursorWidth: 2,
      cursorColor: '#ffe14d',
    });
    this.wave.on('interaction', () => {
      if (this.playing) { this.offset = this.wave.getCurrentTime(); this.startedAt = this.ctx.currentTime; }
    });

    this.bindPlatter();
    this.bindKnobs();
  }

  get effTempo() { return 1 + this.tempo / 100; }

  async load(file) {
    this.stop();
    const arrayBuf = await file.arrayBuffer();
    this.buffer = await this.ctx.decodeAudioData(arrayBuf);
    await this.wave.load(URL.createObjectURL(file));
    this.file = file;
    this.name = file.name.replace(/\.[^.]+$/, '');
    this.bpm = detectBPM(this.buffer);
    this.offset = 0;
    document.getElementById('title' + this.id).textContent = this.name;
    document.getElementById('bpm' + this.id).textContent = 'BPM ' + (this.bpm ? this.bpm.toFixed(1) : '--');
  }

  play() {
    if (!this.buffer || this.playing) return;
    ensureCtx();
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = this.effTempo;
    src.connect(this.bass);
    src.onended = () => { if (!this.loopOn) this.playing = false, updatePlayBtn(this.id); };
    src.start(0, this.offset);
    this.source = src;
    this.startedAt = this.ctx.currentTime;
    this.loopStart = this.offset;
    this.loopEnd = this.offset + this.buffer.duration * 0.125; // 1/8 of track loop
    this.playing = true;
    updatePlayBtn(this.id);
  }

  stop() {
    if (this.source) { try { this.source.onended = null; this.source.stop(); } catch (e) {} this.source.disconnect(); this.source = null; }
    this.playing = false;
    updatePlayBtn(this.id);
  }

  get currentTime() {
    if (!this.playing) return this.offset;
    const t = this.offset + (this.ctx.currentTime - this.startedAt) * this.effTempo;
    if (this.loopOn && t >= this.loopEnd) return this.loopStart + ((t - this.loopStart) % (this.loopEnd - this.loopStart));
    return Math.min(t, this.buffer ? this.buffer.duration : 0);
  }

  setTempo(pct) {
    this.tempo = pct;
    if (this.source) { this.offset = this.currentTime; this.startedAt = this.ctx.currentTime; this.source.playbackRate.value = this.effTempo; }
    document.getElementById('tempo' + this.id).textContent = pct.toFixed(1) + '%';
  }

  setEQ(band, db) {
    this.eq[band] = db;
    this[band].gain.value = db;
  }

  cue() {
    if (this.playing) {
      // jump back to cue point
      this.offset = this.cueTime; this.startedAt = this.ctx.currentTime;
      if (this.source) { try { this.source.stop(); } catch (e) {} }
      this.source = null; this.playing = false;
      this.play();
    } else {
      this.offset = this.cueTime;
      this.wave.setTime(this.cueTime);
    }
  }

  toggleLoop() {
    if (!this.buffer) return;
    this.loopOn = !this.loopOn;
    if (this.loopOn) {
      const t = this.currentTime;
      this.loopStart = t;
      this.loopEnd = t + Math.max(0.5, (60 / (this.bpm || 120)) * 4 * this.effTempo); // 4-beat loop
    }
    document.querySelectorAll(`.deck[data-deck="${this.id}"] .btn.loop`).forEach(b => b.classList.toggle('on', this.loopOn));
  }

  syncTo(other) {
    if (!this.bpm || !other.bpm) return;
    // set our tempo so BPMs match
    this.setTempo(((other.bpm / this.bpm) - 1) * 100);
    document.querySelectorAll(`.deck[data-deck="${this.id}"] .btn.sync`).forEach(b => b.classList.add('on'));
  }

  /* scratch via platter drag */
  bindPlatter() {
    const platter = document.getElementById('platter' + this.id);
    const vinyl = platter.querySelector('.vinyl');
    let lastAngle = null, dragging = false, scratchT = 0;

    const angleOf = e => {
      const r = platter.getBoundingClientRect();
      const x = (e.touches ? e.touches[0].clientX : e.clientX) - (r.left + r.width / 2);
      const y = (e.touches ? e.touches[0].clientY : e.clientY) - (r.top + r.height / 2);
      return Math.atan2(y, x);
    };
    const down = e => { dragging = true; lastAngle = angleOf(e); scratchT = this.currentTime; e.preventDefault(); };
    const move = e => {
      if (!dragging || !this.buffer) return;
      const a = angleOf(e);
      let d = a - lastAngle;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      lastAngle = a;
      // rotate vinyl
      vinyl._rot = (vinyl._rot || 0) + d;
      vinyl.style.transform = `rotate(${vinyl._rot}rad)`;
      // scrub audio: 1 rad ≈ 1/8 of a revolution
      if (this.playing) { try { this.source.stop(); this.source = null; } catch (err) {} this.playing = false; }
      scratchT = Math.max(0, Math.min(this.buffer.duration, scratchT + d / (Math.PI * 2) * 0.5));
      this.offset = scratchT;
      this.wave.setTime(scratchT);
      e.preventDefault();
    };
    const up = () => { dragging = false; };
    platter.addEventListener('pointerdown', down);
    platter.addEventListener('pointermove', move);
    platter.addEventListener('pointerup', up);
    platter.addEventListener('pointercancel', up);
  }

  /* knob drag: vertical drag = value change */
  bindKnobs() {
    this.knobVals = { bass: 0, mid: 0, treble: 0 };
    document.querySelectorAll(`.deck[data-deck="${this.id}"] .knob`).forEach(k => {
      const kind = k.dataset.knob;
      const cap = k.querySelector('.knob-cap');
      cap._angle = 0;
      let startY = 0, startVal = 0;
      cap.addEventListener('pointerdown', e => { startY = e.clientY; startVal = this.knobVals[kind]; cap.setPointerCapture(e.pointerId); e.preventDefault(); });
      cap.addEventListener('pointermove', e => {
        if (!cap.hasPointerCapture || e.buttons === 0 && e.pointerType === 'mouse') return;
        if (e.clientY === undefined) return;
        const dy = startY - e.clientY;
        let v;
        if (kind === 'tempo') {
          v = Math.max(-25, Math.min(25, startVal + dy * 0.2));
          this.setTempo(v);
          cap._angle = v * 3;
        } else {
          v = Math.max(-24, Math.min(6, startVal + dy * 0.3));
          this.knobVals[kind] = v;
          this.setEQ(kind, v);
          cap._angle = (v + 24) / 30 * 270 - 135;
        }
        cap.style.setProperty('transform', `rotate(${cap._angle}deg)`);
        e.preventDefault();
      });
      cap.addEventListener('pointerup', e => cap.releasePointerCapture(e.pointerId));
    });
  }
}

/* ============ BPM Detection (simple energy autocorrelation) ============ */
function detectBPM(buffer) {
  const data = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  // downsample envelope, 100 Hz
  const hop = Math.floor(sr / 100);
  const env = [];
  for (let i = 0; i + hop < data.length; i += hop) {
    let sum = 0;
    for (let j = 0; j < hop; j += 8) sum += Math.abs(data[i + j]);
    env.push(sum / (hop / 8));
  }
  const n = env.length;
  if (n < 600) return null;
  // check first 60 seconds of envelope
  const win = Math.min(n, 6000);
  let bestLag = -1, bestScore = 0;
  for (let lag = 25; lag <= 200; lag++) { // 30..240 BPM at 100Hz
    let score = 0;
    for (let i = 0; i < win - lag; i += 4) score += env[i] * env[i + lag];
    if (score > bestScore) { bestScore = score; bestLag = lag; }
  }
  if (bestLag < 0) return null;
  return 6000 / bestLag;
}

/* ============ Drum pads (WebAudio synthesized one-shots) ============ */
const PADS = [
  { name: 'KICK', fn: ctx => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(150, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(40, ctx.currentTime + 0.12);
      g.gain.setValueAtTime(1, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      o.connect(g); g.connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.32);
    } },
  { name: 'SNARE', fn: ctx => {
      const len = ctx.sampleRate * 0.2;
      const b = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.3));
      const s = ctx.createBufferSource(); s.buffer = b;
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1200;
      const g = ctx.createGain(); g.gain.value = 0.8;
      s.connect(f); f.connect(g); g.connect(ctx.destination); s.start();
    } },
  { name: 'HAT', fn: ctx => {
      const len = ctx.sampleRate * 0.06;
      const b = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
      const s = ctx.createBufferSource(); s.buffer = b;
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
      const g = ctx.createGain(); g.gain.value = 0.5;
      s.connect(f); f.connect(g); g.connect(ctx.destination); s.start();
    } },
  { name: 'CLAP', fn: ctx => {
      const len = ctx.sampleRate * 0.25;
      const b = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const burst = (i % Math.floor(ctx.sampleRate * 0.012)) < ctx.sampleRate * 0.003 ? 1 : 0.2;
        d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.4)) * burst;
      }
      const s = ctx.createBufferSource(); s.buffer = b;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500;
      const g = ctx.createGain(); g.gain.value = 0.9;
      s.connect(f); f.connect(g); g.connect(ctx.destination); s.start();
    } },
  { name: 'BEEP', fn: ctx => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.3, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
      o.connect(g); g.connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.16);
    } },
  { name: 'ZAP', fn: ctx => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(1200, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(80, ctx.currentTime + 0.25);
      g.gain.setValueAtTime(0.3, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      o.connect(g); g.connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.32);
    } },
];

function buildPads() {
  const grid = document.getElementById('padGrid');
  PADS.forEach(p => {
    const b = document.createElement('button');
    b.className = 'pad';
    b.textContent = p.name;
    const hit = () => {
      ensureCtx();
      p.fn(actx);
      b.classList.add('hit');
      setTimeout(() => b.classList.remove('hit'), 120);
    };
    b.addEventListener('pointerdown', hit);
    grid.appendChild(b);
  });
}

/* ============ App wiring ============ */
const decks = {};
const library = [];

function updatePlayBtn(id) {
  const btn = document.querySelector(`.deck[data-deck="${id}"] .btn.play`);
  btn.classList.toggle('playing', decks[id].playing);
  btn.textContent = decks[id].playing ? '❚❚' : '▶';
  const platter = document.getElementById('platter' + id);
  platter._spin = decks[id].playing;
}

// vinyl auto-spin while playing
(function spinLoop() {
  for (const id of ['A', 'B']) {
    const platter = document.getElementById('platter' + id);
    const vinyl = platter.querySelector('.vinyl');
    if (platter._spin && decks[id] && decks[id].playing && decks[id].buffer) {
      vinyl._rot = (vinyl._rot || 0) + 0.06;
      vinyl.style.transform = `rotate(${vinyl._rot}rad)`;
    }
  }
  requestAnimationFrame(spinLoop);
})();

// waveform position refresh
(function waveLoop() {
  for (const id of ['A', 'B']) {
    const d = decks[id];
    if (d && d.buffer && d.playing) d.wave.setTime(d.currentTime);
  }
  requestAnimationFrame(waveLoop);
})();

function addToLibrary(file) {
  library.push(file);
  renderLibrary();
}

function renderLibrary() {
  const ul = document.getElementById('libraryList');
  ul.innerHTML = '';
  if (!library.length) {
    ul.innerHTML = '<div class="lib-empty">No tracks yet — add some!</div>';
    return;
  }
  library.forEach((f, i) => {
    const li = document.createElement('li');
    li.className = 'library-item';
    const name = document.createElement('span');
    name.className = 'lib-name';
    name.textContent = f.name;
    const loadA = document.createElement('button');
    loadA.className = 'btn'; loadA.textContent = '→ A';
    loadA.onclick = () => decks.A.load(f);
    const loadB = document.createElement('button');
    loadB.className = 'btn'; loadB.textContent = '→ B';
    loadB.onclick = () => decks.B.load(f);
    li.append(name, loadA, loadB);
    ul.appendChild(li);
  });
}

function init() {
  decks.A = new Deck('A');
  decks.B = new Deck('B');
  buildPads();

  // direct deck file inputs
  document.querySelectorAll('.file-input').forEach(inp => {
    inp.addEventListener('change', () => {
      if (inp.files[0]) { decks[inp.dataset.deck].load(inp.files[0]); addToLibrary(inp.files[0]); }
    });
  });

  // library modal
  const modal = document.getElementById('libraryModal');
  document.getElementById('libraryBtn').onclick = () => { modal.hidden = false; };
  document.getElementById('closeLibrary').onclick = () => { modal.hidden = true; };
  document.getElementById('libraryFiles').addEventListener('change', e => {
    [...e.target.files].forEach(addToLibrary);
    e.target.value = '';
  });

  // deck buttons
  document.querySelectorAll('.btn[data-act]').forEach(btn => {
    const d = decks[btn.dataset.deck];
    btn.addEventListener('click', () => {
      switch (btn.dataset.act) {
        case 'play': d.playing ? d.stop() : d.play(); break;
        case 'cue': d.cue(); break;
        case 'loop': d.toggleLoop(); break;
        case 'sync': d.syncTo(d === decks.A ? decks.B : decks.A); break;
      }
    });
  });

  // crossfader
  const xf = document.getElementById('crossfader');
  const applyXF = () => {
    const v = parseFloat(xf.value); // 0=A 1=B
    const curve = x => Math.pow(x, 1.5); // mild curve for smooth blending
    decks.A.gain.gain.value = curve(1 - v);
    decks.B.gain.gain.value = curve(v);
  };
  xf.addEventListener('input', applyXF);
  applyXF();
}

init();
