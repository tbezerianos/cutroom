# Progress

## M0 — Project setup ✅ (2026-12-14)

### Built

- **Scaffold:** electron-vite 6 + React 19 + TypeScript 6 (strict, `noUncheckedIndexedAccess`) + Tailwind 4
  (dark theme tokens as CSS variables) + ESLint 10 + Prettier + Vitest 5 + Playwright.
- **Secure window** (`src/main/windows.ts`): `contextIsolation`, `sandbox`, no `nodeIntegration`, `webSecurity` on,
  navigation and new windows blocked, minimum size 1280×720 (UI-10).
- **Typed preload bridge** (`src/preload/index.ts` → `window.api`, contract in `src/shared/types/ipc.ts`).
  IPC handlers validate arguments with Zod and reject untrusted senders (`src/main/ipc/handle.ts`).
- **`cutroom-media://` protocol** (`src/main/protocol.ts`): range requests, CORS-clean for WebGL, allow-list via
  `PathRegistry`.
- **FFmpeg/ffprobe** bundled (dev: npm packages; packaged: `resources/bin`). Spawn wrapper uses argv arrays only
  (`src/main/media/ffmpeg.ts`).
- **Logging:** electron-log to `%APPDATA%/Cutroom/logs/main.log`, rotating at 5 MB, uncaught errors captured.
- **Fixtures:** `npm run fixtures` generates all 5 §11.3 files into `tests/fixtures/` (git-ignored).
- **Packaging:** `npm run build:win` → `dist/Cutroom-Setup-<version>.exe` (NSIS, per-user, desktop + Start menu
  shortcuts, `.cutroom` file association, FFmpeg in `extraResources`).
- Single-instance lock and placeholder icon.

### Tested

| Check                                                                                                                                                                       | Result |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `npm run typecheck`                                                                                                                                                         | ✅     |
| `npm run lint`                                                                                                                                                              | ✅     |
| `npm test`: 24 unit tests (media URL/range parsing, path allow-list, binary resolution, **`ffmpeg -version` via main spawn wrapper**, no shell interpretation)              | ✅     |
| `npm run test:e2e`: 3 Electron tests (secure globals + min size; ffmpeg version through bridge; protocol 403 → allow → 206 range + `<video>` seek + CORS-clean canvas read) | ✅     |
| Same E2E suite against the **packaged** app (`CUTROOM_E2E_EXE=dist/win-unpacked/Cutroom.exe npx playwright test`)                                                           | ✅     |
| `npm run dev` opens the window                                                                                                                                              | ✅     |
| `npm run build:win` produces installer (~154 MB)                                                                                                                            | ✅     |

### Known issues / follow-ups

- **ffprobe is old (4.0.2, 2018)**, from `ffprobe-static`, while ffmpeg is 6.1.1. Replace it with a matching
  ffprobe 6.x before M2 relies on probing (newer codecs/containers may be misreported).
- Installer is unsigned, so expect a SmartScreen warning (code signing is P2).
- Icon is a single-size placeholder (see D-010).
- Renderer bundle is ~570 kB unminified for React alone. That's fine for a local desktop app; revisit if
  startup exceeds the §9.1 budget.
- The installer has not yet been installed and run on a clean machine (required at M6/v1.0).

## M1 — Data model, project files, app shell ✅ (2026-12-14)

### Built

- **Model + validation:** `src/shared/types/project.ts` (spec §6), Zod schema with compile-time check
  that it matches the types, migration pipeline (`schema/migrations.ts`), factories with spec defaults.
- **Time math:** `src/shared/time.ts` — µs integers, rational fps, frame conversion, snapping, timecode
  format/parse (non-drop-frame).
- **Command system:** `Command` + Immer-patch `History` with transactions for gestures (D-013),
  project store, UI store.
- **Project files:** atomic save (`*.tmp` + rename), relative media paths for moved projects, open with
  offline detection, Save / Save As / recent projects (+ Windows jump list), `.cutroom` launch argument.
- **Autosave + crash recovery** (D-015). **Unsaved-changes prompt** for close/new/open, `*` in title.
- **App shell:** welcome screen (new, open, recent, recovery banner), new-project / project-settings
  dialog (resolution presets + custom, all §3.1 frame rates, sample rate, background), workspace with
  resizable panels saved in settings, native menu bar (File, Edit, Clip, Sequence, View, Window, Help) with
  live Undo/Redo labels, shortcut system with all §10 defaults, toasts, About and Shortcuts dialogs.
- ffprobe upgraded to 6.1.1 (D-011).

### Tested

| Check                                                                                                                                                                                                                                                                            | Result      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| typecheck / lint / prettier                                                                                                                                                                                                                                                      | ✅          |
| Unit: time math at all 8 frame rates, timecode round-trips, schema round-trip + byte-stable re-save, validation errors, migrations, History (undo exactness, 250-step undo, transactions, dirty tracking), atomic write, relative-path relink, autosave pruning + recovery rules | ✅ 90 tests |
| E2E: create → save → reopen identical; undo/redo flips dirty marker                                                                                                                                                                                                              | ✅          |
| E2E: unsaved-changes prompt on close                                                                                                                                                                                                                                             | ✅          |
| E2E: autosave → kill process tree → relaunch offers recovery → restore                                                                                                                                                                                                           | ✅          |

## M2 — Media import & library ✅ (2026-12-14)

### Built

- Import via File → Import / Ctrl+I / library button / drag & drop from Explorer (MED-01), all §3.2 formats.
- ffprobe mapping → `MediaAsset` (duration, size, fps, codecs, channels, sample rate, rotation, alpha).
- Library panel: grid view with thumbnails and **hover-scrub** (MED-05), list view with metadata columns,
  search + type filter (MED-06), multi-select, drag source for the timeline, right-click menu
  (relink / show in Explorer / remove), empty state.
- Job queue (light pool = cpus/2, proxy 1, export 1) with progress, cancel, retry, failure isolation;
  Background Jobs panel (Window → Background Jobs).
- Thumbnail sprites, waveform peaks, automatic proxies for non-Chromium formats (D-017), cache folder.
- Offline badge, relink with automatic same-folder relink (PRJ-03, MED-08).

### Tested

| Check                                                                                                                                                                                                                                                                                                    | Result |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Unit: probe mapping (video/audio/image/cover art/rotation/proxy rule), real ffprobe on all 5 fixtures, thumbnail layout, peak accumulator across chunk boundaries, progress parsing, cache keys, job queue (concurrency, failure, cancel, retry, dedupe), real thumbnail/waveform/proxy jobs on fixtures | ✅     |
| E2E: import all fixtures → metadata, 4 thumbnails, HEVC proxy ready; import undo/redo; rename 2 files on disk → 2 offline badges → relink one → both online                                                                                                                                              | ✅     |

### Known issues

- Bins (MED-07, P1) and folder import (MED-10, P2) not built yet.

## M3 — Timeline editing ✅ (2026-12-14)

### Built

- Canvas timeline (one `<canvas>`, HiDPI, redraws on rAF only when stores change): ruler with
  timecode, V tracks top-down then A tracks, filmstrip thumbnails, waveforms, link badges, offline
  bars, selection, ghost while dropping, marquee, snap line, playhead.
- Track headers: rename (double-click), hide/mute/solo/lock, height drag, right-click
  (rename, move up/down, close gaps, delete).
- Drag media from the library (or files from Explorer) onto a track (TL-02); video+audio placed as
  a linked pair on V_n / A_n (creates tracks as needed).
- Move (with track change inside the same kind), trim both edges (clamped to source and
  neighbours), razor tool, split at playhead (TL-05), delete / ripple delete, copy / cut / paste /
  duplicate, link/unlink/detach audio, enable/disable, close gaps, add/remove/reorder tracks,
  in/out points, prev/next edit, frame stepping, snapping (edges, playhead, markers; toggle N),
  zoom (Ctrl+wheel at pointer, +/−, slider, fit `\`), marquee and Ctrl/Shift selection.
- All edits are pure ops (`core/timeline/ops.ts`) wrapped as commands; drags are one undo step
  (transaction preview from the pre-gesture state). Every result is frame-aligned.

### Tested

| Check                                                                                                                                                                                          | Result |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Unit: 33 timeline-op tests incl. randomised fuzz (300 random ops at 30, 29.97, 23.976 fps keeping every invariant and undoing exactly)                                                         | ✅     |
| E2E: drag clip to timeline → linked V1/A1 pair; split with S; click + Delete removes linked half; 20 mixed operations undo and redo to identical snapshots; 512 clips draw in < 8 ms per frame | ✅     |

### Known issues

- Transitions (TL-16, P1) and markers UI (TL-17, P1) not built; text clips arrive with M5's scope cut (D-018).

## M4 — Preview & playback ✅ (2026-12-14)

### Built

- `PlaybackEngine`: transport (play/pause, J/K/L shuttle 1–8× both ways, frame/second stepping,
  Home/End), frame loop, dropped-frame counter, paused scrubbing with coalesced seeks.
- `MediaPool` (video and audio elements per clip around the playhead, 2 s preload, drift
  correction by playbackRate nudging, seek when > 250 ms off).
- WebGL2 `Compositor` drawing quads from the shared `layout.ts` math (fit/fill/stretch, position,
  scale, rotation, anchor, opacity, crop, flip); colour and image clips.
- `AudioEngine` (Web Audio): per-clip gain/pan with track volume, mute and solo; audio is the
  master clock for linked video (D-019).
- Program monitor: project-aspect canvas, timecode current/total, transport buttons, preview
  resolution Full / ½ / ¼ (PRV-05), dropped-frame indicator (PRV-06), full screen (PRV-10).
- Inspector: fit mode, position, scale (uniform or X/Y), rotation, anchor, opacity, flip, crop,
  volume, pan, clip mute, reset per group; slider drags are one undo step.

### Tested

| Check                                                                                                                                                                                                              | Result             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| Unit: layout math (fit modes, transform order, crop + flip UVs, rotated bounds, keyframe evaluation, gain/fade helpers)                                                                                            | ✅ 146 tests total |
| E2E: preview pixel shows the clip; opacity 0 → black, undo → back; scale 50 % → letterboxed corner; J/K/L rates; 60 s playback across 8 clips with smoothed A/V drift < 1 frame (typical ≈ 7 ms, worst ≈ 27–32 ms) | ✅                 |

### Known issues

- A/V drift headroom is thin on the worst momentary blip (≈ 30 ms vs 33 ms limit), see D-019.
- Speed/reverse (INS-07), keyframe UI, text, transitions and effects are v1.0 (M6) items.

## M5 — Export ✅ (2026-12-14) — MVP `v0.1.0`

### Built

- `buildFfmpegArgs` (pure, `src/renderer/export/`): black colour base at project size; each clip
  trimmed with `-ss/-t`, placed with `setpts`, flipped / cropped / scaled / faded / rotated from the
  shared layout math and overlaid with `enable`; colour and image clips; audio with volume, pan,
  fades, `adelay` and `amix normalize=0` over a silent base; letterboxing to other output aspects;
  In/Out range (EXP-05).
- Formats: MP4 H.264 / H.265, WebM VP9, MOV ProRes 422, MP3, WAV (EXP-02).
- Encoders: x264/x265/VP9/ProRes plus NVENC / Quick Sync / AMF when the startup test encode
  succeeds (EXP-07).
- Export dialog: presets (EXP-03), resolution, frame rate, quality slider with plain-language
  labels (EXP-04), encoder, range; progress with elapsed and remaining time and cancel, which
  deletes the partial file (EXP-06); toast with "Open folder" plus a Windows notification (EXP-09).
- Long graphs are passed to ffmpeg as a `-filter_complex_script` file (Windows command-line limit).

### Tested

| Check                                                                                                                                                                     | Result                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Unit: graph + argv snapshots; trims, offsets, fades, pan, volume, rotation, crop/flip, colour clips; In/Out range; audio-only formats; letterbox + solo rules; CRF labels | ✅                                             |
| Unit: real ffmpeg render of a 3-clip fixture project → duration and streams checked with ffprobe                                                                          | ✅                                             |
| E2E: import → drag → split → delete half → export MP4 via the dialog → ffprobe duration within 1 frame, H.264 + AAC                                                       | ✅                                             |
| Full suite: 151 unit tests, 10 E2E tests                                                                                                                                  | ✅ (see known issue on the 60 s playback test) |

### Known issues

- Automated preview/export pixel-parity test (spec §8, P1) not written yet; transforms share one
  layout module and were checked by eye.
- No segment/frame-pipe fallback for very large graphs (> 150 clips); see D-020.
- The 60 s A/V sync E2E is load-sensitive: in one full-suite run it collected too few sync
  samples (346 < 500) and failed; it passes alone (worst smoothed drift ≈ 30 ms, limit 33 ms).
