# Changelog

All notable changes to **Lively OLED Audio Stages** will be documented in this file.

## [v1.0.0] - 2026-12-08
### Added
- **Three Universal Frosted-Rainbow Logo Stages (`stages/illit`, `stages/babymonster_bm`, `stages/babymonster_full`)**: Four-layer deterministic acoustic choreography, fixed-thickness 90-degree four-edge rainbow glow, hollow rim chase, central sub-bass shockwave, 2D R2 background ripples, and anti-strobe guardrails.
- **Universal Rainbow Lattice Stage (`stages/rainbow_lattice`)**: Renders 2,800 crisp rainbow dots on a zero-upload WebGL2 Transform Feedback GPU pipeline with structural `K` switching and idle simulation skipping.
- **Special Scripted Edition (`special/babymonster_full_choom`)**: Timeline-locked choreography synchronized to live playback via first-sound `songClock` trigger with zero bundled audio.
- **Verification, Documentation, and Packaging**: Automated headless Edge verification suite (`tests/test_logo_stages.js`, `tests/test_rainbow_lattice.js`, `tests/test_special_stages.js`), trigger specification (`docs/STAGE_TRIGGER_RULES.md`), bilingual documentation (`README.md`, `README_zh.md`), and isolated 5-archive ZIP packaging (`build.ps1`, `verify_build.ps1`).
