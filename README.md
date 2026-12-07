# NEON//MIX — Mobile DJ App 🎧

A neon/cyberpunk mobile DJ app built with **Capacitor** (Android & iOS) + **Vite** + **Web Audio API**.

## Features

- 🎛 **Dual decks** (A/B) with crossfader
- 📀 **Scratching** — drag the vinyl platter to scratch
- 🎚 **EQ knobs** (bass / mid / treble) + tempo/pitch (±25%)
- 🔁 **Loop & cue points** (4-beat auto loop)
- 🎵 **Waveform visualization** per deck (wavesurfer.js)
- 🥁 **6 built-in drum pads** (kick, snare, hat, clap, beep, zap) — synthesized in WebAudio
- 🧠 **BPM detection & SYNC** — autocorrelation-based BPM detection; SYNC matches deck tempo to the other deck
- 📚 **Track library** — load your own local audio files (MP3/WAV/etc.)

## Visual assets

All visuals are **open-source / generated**: the vinyl turntables, neon glow, waveforms, and drum pads are pure CSS + Canvas — no proprietary sprites. Everything is embedded locally and works offline.

## Audio

The app plays **the user's own local audio files** (loaded via file picker / library). Drum pad one-shots are synthesized with the Web Audio API (CC0-equivalent, generated at runtime).

## Getting started

```bash
npm install
npm run dev          # web dev server at http://localhost:5173
```

### Build for mobile (Capacitor)

Requires Android SDK / Android Studio (or Xcode for iOS):

```bash
npm run build
npx cap add android   # first time only
npx cap add ios       # first time only (macOS required)
npx cap sync
npx cap open android  # open in Android Studio
```

## Tech stack

- [Capacitor](https://capacitorjs.com) — native shell for Android/iOS
- [Vite](https://vite.dev) — build tooling
- [wavesurfer.js](https://wavesurfer-js.org) — waveforms
- Web Audio API — playback, EQ, tempo, scratch, BPM detection, drum synthesis
- Pure CSS — neon/cyberpunk UI, vinyl turntables

## License

MIT
