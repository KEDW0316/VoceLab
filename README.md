<div align="center">

<img src="branding/VoceLab-1024.png" alt="VoceLab" width="116" />

# VoceLab

**Record a short phrase, hear yourself back the instant you stop, and refine your voice with your own ears.**

A desktop vocal‑practice studio built around immediate self‑feedback. Capture from your audio interface like a DAW, listen back right away with volume, speed, and A–B loop controls, inspect a studio‑grade RTA spectrum, and save only the takes worth keeping — 100% local.

[**English**](README.md) · [한국어](README.ko.md)

[![Release](https://img.shields.io/github/v/release/kedw0316/vocelab?include_prereleases&sort=semver&label=download&color=14b8a6)](https://github.com/kedw0316/vocelab/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-2dd4bf)](https://github.com/kedw0316/vocelab/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Website](https://img.shields.io/badge/website-kedw0316.github.io%2FVoceLab-6b7280)](https://kedw0316.github.io/VoceLab/)

<img src="docs/img/screenshot-en.png" alt="VoceLab interface" width="840" />

</div>

---

## Why VoceLab — the core loop

Numbers don't sing — **ears do**. No single metric can capture what makes a voice feel free, resonant, or musical. Singers improve by singing a short phrase, **hearing what actually came out**, comparing it with how it felt inside, and trying again immediately:

> ### 🎙 Record → ▶️ Hear it back instantly → 👂 Notice → 🎚 Adjust → 🔁 Again

Hit `Space` to record, sing a phrase or scale, hit `Space` to stop — and **the take plays back right away**. Practice dozens of throwaway reps without cluttering your disk; compare your latest rep against the previous scratch take in one click; drag across the waveform to loop a tricky passaggio; slow playback down (`0.75×` / `0.5×`) while preserving pitch; and **save or ★ favorite only the takes you actually want to keep**.

## Features

- 🎙 **Instant Record → Listen loop** — stop recording and hear your take immediately (once or on continuous loop). Press `Space` anytime to jump straight into the next rep.
- 🎚 **Full audio & volume control** — live playback volume (`0–200%`), optional auto‑leveling for quiet vocal exercises, pitch‑preserving slow playback (`1.0×` / `0.75×` / `0.5×`), and independent guide‑tone volume.
- ✂️ **Waveform A–B region loop & seek** — click anywhere to seek, or drag across a phrase on the waveform to loop just that section.
- 🧪 **Scratch takes vs. Saved library** — practice freely without filling your disk with unnamed files. Recent scratch takes stay in memory for quick A/B comparison; save, inline‑rename, and ★ favorite only the takes worth keeping.
- 📈 **Studio RTA spectrum analyzer** — high‑resolution continuous harmonic & formant curve with Peak Hold, spectral tilt (`Flat` / `+3` / `+4.5 dB/oct`), and interactive frequency + note crosshair (`Hz · Note · dB`).
- 🎵 **Live pitch tuner** — note + octave and cents in Korean vocal notation (`2옥 라`) or scientific notation (`A4`), active during live input, monitoring, and playback.
- 🎹 **Scale practice** — 17 vocal warm‑up scales with adjustable guide‑tone volume and quick semitone transposition (`[` / `]`).
- 🌐 **Korean / English & 100% local** — switch language anytime; audio never leaves your machine.

## Download

Grab the latest installer from [**Releases**](https://github.com/kedw0316/vocelab/releases/latest):

- **Windows** — `VoceLab-Setup.exe` → run to install.
- **macOS** — `VoceLab.dmg` → open and drag VoceLab into Applications.

> macOS builds are unsigned, so the first launch may be blocked. Right‑click the app → **Open** once; after that it opens normally.

## Run from source

Prerequisites: **Python 3.11+**, **Node 18+**.

```bash
# 1) Build the web UI (rebuild whenever the frontend changes)
cd frontend && npm install && npm run build && cd ..

# 2) Install the backend and launch
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\Activate.ps1
pip install -e .
python -m vocelab
```

Frontend‑only dev: `cd frontend && npm run dev` (runs on mock data without a backend).
Open devtools: `VOCELAB_DEBUG=1 python -m vocelab`.

```bash
# Tests (no audio hardware needed)
pip install pytest && PYTHONPATH=src pytest
```

## Architecture

- **Backend (Python)** — audio I/O (`sounddevice` / PortAudio), signal processing & time‑stretch (`numpy` / `scipy`), pitch & optional acoustic analysis (`praat-parselmouth`). Strictly UI‑agnostic and unit‑testable without hardware.
- **Frontend (Web)** — React + TypeScript + Tailwind inside a native `pywebview` shell (`window.pywebview.api`).

```
src/vocelab/   # Python: audio / dsp / scales / synth / sessions / analysis / webapp
frontend/      # React web UI (Vite) with KO/EN i18n
packaging/     # PyInstaller (.spec) + Inno Setup (.iss) installer
site/          # Landing page (GitHub Pages)
docs/          # Vocal-exercise & acoustic references
```

## Releases

Pushing a `v*` tag builds the Windows installer and the macOS DMG via GitHub Actions and attaches them to a GitHub Release:

```bash
git tag v0.2.0 && git push origin v0.2.0
```

Details: [`packaging/README.md`](./packaging/README.md).

## Support

If VoceLab helps your practice, you can [**buy me a coffee on Ko‑fi ☕**](https://ko-fi.com/pongtuna).

## License

[MIT](./LICENSE)
