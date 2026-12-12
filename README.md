# Lively OLED Audio Stages

[English](README.md) | [中文 (繁體)](README_zh.md)

Pure `#000000` OLED audio-reactive Lively Wallpaper stage collection (`v1.0.0`) featuring zero-configuration frosted-rainbow logo stages, a WebGL2 Transform Feedback rainbow lattice particle stage, and a single-track scripted showcase edition. All stages passively read Windows WASAPI 128-bin loopback audio via `window.livelyAudioListener` with zero HTML UI controls and zero Web Audio (`AudioContext`) or microphone streams.

---

## Release Packages

Each stage ships as an independent Lively Wallpaper `.zip` archive with its own GitHub Release tag under this single `main` repository.

| Package Archive | Release Tag | Stage Type | Key Visual and Engine Specs | Entrypoint |
| :--- | :--- | :--- | :--- | :--- |
| `Lively_ILLIT_Logo_Stage_v1.0.0.zip` | `illit-v1.0.0` | Universal Logo Stage | ILLIT `:II:+` 7-block / 5-unit frosted rainbow stage with 4-layer deterministic choreography, 4-edge glow, rim chase, and 2D R2 ripples | [`stages/illit/index.html`](stages/illit/index.html) |
| `Lively_BABYMONSTER_BM_Stage_v1.0.0.zip` | `babymonster-bm-v1.0.0` | Universal Logo Stage | BABYMONSTER 4-stroke geometric `BM` emblem (`Path2D` cubic Beziers) with `B` vs `M` and 3-part choreography | [`stages/babymonster_bm/index.html`](stages/babymonster_bm/index.html) |
| `Lively_BABYMONSTER_Full_Stage_v1.0.0.zip` | `babymonster-full-v1.0.0` | Universal Logo Stage | BABYMONSTER 12-block split-`O` full banner (11 logical units) with `BABY ↔ MONSTER` and `BABY → MON → STER` choreography | [`stages/babymonster_full/index.html`](stages/babymonster_full/index.html) |
| `Lively_Rainbow_Lattice_Stage_v1.0.1.zip` | `rainbow-lattice-v1.0.1` | Universal Particle Stage | Zero-rotation widescreen 2,800 crisp rainbow dot lattice running on a WebGL2 Transform Feedback GPU pipeline with structural `K` switching | [`stages/rainbow_lattice/index.html`](stages/rainbow_lattice/index.html) |
| `Lively_BABYMONSTER_Full_CHOOM_Special_v1.0.0.zip` | `choom-special-v1.0.0` | Special Scripted Stage | Timeline-locked BABYMONSTER full banner choreographed for BABYMONSTER "CHOOM" (`120.000 BPM`); code only, zero bundled audio | [`special/babymonster_full_choom/index.html`](special/babymonster_full_choom/index.html) |

---

## Visual Previews

| ILLIT `:II:+` | BABYMONSTER `BM` | BABYMONSTER Full |
| :---: | :---: | :---: |
| ![ILLIT Stage](stages/illit/assets/preview.png) | ![BABYMONSTER BM Stage](stages/babymonster_bm/assets/preview.png) | ![BABYMONSTER Full Stage](stages/babymonster_full/assets/preview.png) |

| Rainbow Lattice | BABYMONSTER Full (CHOOM Special) |
| :---: | :---: |
| ![Rainbow Lattice Stage](stages/rainbow_lattice/assets/preview.png) | ![BABYMONSTER CHOOM Special Stage](special/babymonster_full_choom/assets/preview.png) |

---

## Demo Videos

### ILLIT `:II:+` Stage

https://github.com/user-attachments/assets/325bb4f1-0297-44cf-b98e-1e870a5e6002

### Rainbow Lattice Stage

https://github.com/user-attachments/assets/0c144a48-2d54-48d8-a3eb-4a7da0359f2b

### BABYMONSTER Full (CHOOM Special)

https://github.com/user-attachments/assets/646d0419-dab3-4803-abad-648ee4cf6f51

---

## File List and Component Roles

| Path | Role | Core Responsibility |
| :--- | :--- | :--- |
| [`stages/illit/`](stages/illit/) | Universal Stage | ILLIT `:II:+` stage HTML, `LivelyInfo.json` (`--audio`), and `assets/preview.png`. |
| [`stages/babymonster_bm/`](stages/babymonster_bm/) | Universal Stage | BABYMONSTER `BM` emblem stage HTML, `LivelyInfo.json`, and `assets/preview.png`. |
| [`stages/babymonster_full/`](stages/babymonster_full/) | Universal Stage | BABYMONSTER 12-block full banner HTML, `LivelyInfo.json`, and `assets/preview.png`. |
| [`stages/rainbow_lattice/`](stages/rainbow_lattice/) | Universal Particle Stage | WebGL2 Transform Feedback 2,800-dot lattice stage HTML, `LivelyInfo.json`, and `assets/preview.png`. |
| [`special/babymonster_full_choom/`](special/babymonster_full_choom/) | Scripted Special Stage | Single-track timeline choreography HTML for "CHOOM" (120.000 BPM), `LivelyInfo.json`, and `assets/preview.png`. |
| [`docs/STAGE_TRIGGER_RULES.md`](docs/STAGE_TRIGGER_RULES.md) | Trigger Specification | Acoustic channel bands, 4-layer choreography thresholds, 9 shared visual effects, and anti-strobe guardrails. |
| [`tests/test_logo_stages.js`](tests/test_logo_stages.js) | Headless Edge Smoke Suite | Verifies DOM/audio purity, low-volume wakeup, `STEP_LR`, `isSlam`, 2D R2 ripple clearance, and `< 6.94ms` frame budget for the 3 logo stages. |
| [`tests/test_rainbow_lattice.js`](tests/test_rainbow_lattice.js) | Headless Edge GPU Suite | Verifies WebGL2 Transform Feedback (`0 bufferSubData`), center-density retention under 144Hz beats, `IDLE` pass skipping, and `K` switching. |
| [`tests/test_special_stages.js`](tests/test_special_stages.js) | Special Stage Smoke Suite | Verifies DOM/audio purity, `songClock` start on first audible frame, pause/resume gating, and `IDLE` reset for scripted stages. |
| [`build.ps1`](build.ps1) | Release Packager | Packages and audits all 5 standalone `.zip` archives into `releases/`. |
| [`verify_build.ps1`](verify_build.ps1) | Verification Runner | Validates all 5 manifests, runs all Edge smoke suites, and audits all 5 `.zip` archives. |

---

## Architecture and Technical Highlights

### 1. Frosted Rainbow Logo Stages (`illit`, `babymonster_bm`, `babymonster_full`)
- **Pure `#000000` OLED Canvas and Anti-Strobe Guardrails**: Zero `Math.random()`, zero `shadowBlur`, zero hot-loop `ctx.filter = 'blur(...)'`, capped fill luminance (`0.03` hollow / `0.17` groove bed / `0.85` peak, hard ceiling `0.94`), and capped perimeter edge glow (`0.72`).
- **Four-Layer Cross-Track Acoustic Choreography**:
  - **Bed & Riser (`bedEnv`, `riserVis`)**: Scale-invariant spectral fullness keeps sparse intros hollow (`0.03`), raises groove beds (`0.17`), and steps pre-chorus builds across `25% → 50% → 75% → 100%`.
  - **Deterministic Event Routing (`STEP_LR` / `SEG2` / `SEG3`)**: Routes quiet narrow-band intros and main melodies to left-to-right `STEP_LR`, crisp high-mid accents to 2-part `SEG2`, and sub-bass triplet/accent hits to 3-part `SEG3`.
  - **Wideband Slam (`isSlam`)**: Full-spectrum transient hits flash all blocks (`0.11s`) followed by a `0.18s` dark rebound (`slamDip`).
  - **Shared Frame Effects**: Fixed-thickness `90°` sharp-corner four-edge rainbow glow (`6` speed tiers), hollow rim comet chase, centroid micro-bounce, central bass shockwave, and deterministic 2D R2 quasi-uniform background ripples with logo exclusion box.

### 2. Rainbow Lattice Stage (`stages/rainbow_lattice`)
- **WebGL2 Transform Feedback Pipeline**: Runs particle simulation (`simProg` ping-pong VAO/VBO) and instanced rendering (`drawProg`) on the GPU with zero per-frame `bufferSubData` uploads and pre-allocated audio/structure reuse objects.
- **Zero-Rotation Widescreen Aspect Lattice**: Renders 2,800 crisp circular rainbow dots (`baseDiam` `2.8–5.0` CSS px, `resScale` `0.85–1.20`) stretched proportionally across `100%` of the viewport (`+1%` overscan) with diagonal, radial, and ring 360° color gradients and structural `K` pattern transitions (default `K = 7`).
- **Beat Displacement Without Center Voiding**: Beat ripple offsets are applied transiently in the draw shader rather than accumulated back into simulation coordinates, and independent wave pools allow up to 16 concurrent bass shockwaves (8 melody waves) to expand uninterrupted to the edges with capped displacement (`0.085`).
- **Smooth Coast-Down & Idle Power Saving**: Stopping audio drives an asymmetric exponential coast-down into idle breathing before 60 FPS throttling and Pass 1 simulation skipping (`simPassesSkipped`) engage.

### 3. Special Scripted Stage (`special/babymonster_full_choom`)
- **Frontend Code Only**: Contains zero copyrighted audio files; designed to be paired with live playback of BABYMONSTER "CHOOM" (`120.000 BPM`).
- **Automatic First-Sound Sync**: Starts `songClock = 0` on the first audible frame, executes the `[00]`–`[14]` timeline choreography, and automatically resets to `IDLE` (`songClock = -1`) after `>= 0.8s` of silence. Start playback after at least 1 second of silence for frame-accurate alignment.

---

## Installation and Usage

1. Download the desired stage `.zip` file(s) from [GitHub Releases](https://github.com/bryanhuang0511/Lively-OLED-Audio-Stages/releases).
2. Open [Lively Wallpaper](https://rocksdanister.github.io/lively/) and drag each `.zip` file directly into the Lively window to import and apply.
3. Play system audio from any music player or browser; each stage reacts automatically via Windows WASAPI loopback (`--audio`).

---

## Development and Verification

Prerequisites: Node.js, PowerShell, and Microsoft Edge (used by headless CDP/WebGL2 verification scripts).

```powershell
# 1. Build all 5 clean stage ZIP archives into releases/
.\build.ps1 -PackageZip

# 2. Validate manifests, run all Edge smoke tests, and audit all 5 ZIPs
.\verify_build.ps1
```

---

## Related Project

- [Lively-AOD-Music-Hub](https://github.com/bryanhuang0511/Lively-AOD-Music-Hub) — WebGL2 starfield and synced-lyrics AOD music player wallpaper.

---

## License

Released under the [MIT License](LICENSE).
