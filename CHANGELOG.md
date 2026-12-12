# Changelog

All notable changes to **Lively OLED Audio Stages** will be documented in this file.

## [rainbow-lattice-v1.0.1] - 2026-12-12
### Fixed
- **Continuous Dense Bass Shockwaves (`stages/rainbow_lattice`)**: Deduplicated beat triggers by `beatCount` across high-refresh-rate frames, separated `shockwavePool` (16 slots) and `melodyWavePool` (8 slots) to eliminate circular pool aliasing, expanded WebGL2 shader wave arrays (`u_sw[16]`, `u_mw[8]`) with early-exit counts and radial displacement clamping (`0.085`), and tightened beat cooldown to `0.16s` so dense bass beats emit continuously from the center while outer rings expand uninterrupted to the viewport edge.
- **Smooth Active-to-Idle Deceleration (`stages/rainbow_lattice`)**: Replaced instantaneous `isSilent` speed/flow/scatter step drops with asymmetric attack/release smoothing and continuous `idleMix`-blended coast-down inertia (`smoothFlowRate`, `smoothPhaseSpeed`), switched simulation settle detection to frame-rate-independent `idleSettledSec >= 0.35`, and deferred 60 FPS idle throttling until deceleration completes.
### Tests
- Expanded `tests/test_rainbow_lattice.js` with 180Hz single-beat deduplication, dense multi-wave monotonic expansion, and `ACTIVE -> IDLE` smooth coast-down regression checks.

## [v1.0.0] - 2026-12-08
### Added
- **Three Universal Frosted-Rainbow Logo Stages (`stages/illit`, `stages/babymonster_bm`, `stages/babymonster_full`)**: Four-layer deterministic acoustic choreography, fixed-thickness 90-degree four-edge rainbow glow, hollow rim chase, central sub-bass shockwave, 2D R2 background ripples, and anti-strobe guardrails.
- **Universal Rainbow Lattice Stage (`stages/rainbow_lattice`)**: Renders 2,800 crisp rainbow dots on a zero-upload WebGL2 Transform Feedback GPU pipeline with structural `K` switching and idle simulation skipping.
- **Special Scripted Edition (`special/babymonster_full_choom`)**: Timeline-locked choreography synchronized to live playback via first-sound `songClock` trigger with zero bundled audio.
- **Verification, Documentation, and Packaging**: Automated headless Edge verification suite (`tests/test_logo_stages.js`, `tests/test_rainbow_lattice.js`, `tests/test_special_stages.js`), trigger specification (`docs/STAGE_TRIGGER_RULES.md`), bilingual documentation (`README.md`, `README_zh.md`), and isolated 5-archive ZIP packaging (`build.ps1`, `verify_build.ps1`).
