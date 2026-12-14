# Cutroom — Desktop Video Editor

## Technical Specification & Project Requirements Document

> **Working name:** Cutroom (rename freely)
> **Platform:** Windows 10/11 (x64) desktop app
> **Document version:** 1.0
> **Audience:** Claude Code (AI coding agent) and the developer supervising it

---

## 0. How Claude Code should use this document

**Read this section first. These are standing rules for every session.**

1. **Build in phases, in order.** Section 12 lists the phases (M0 → M7). Do not start a phase until every acceptance criterion of the previous one passes.
2. **Each phase ends in a working app.** The app must launch, and `npm run typecheck`, `npm run lint` and `npm test` must pass at the end of every phase.
3. **The data model in Section 6 is the source of truth.** Every feature reads and writes that model. Do not invent parallel state.
4. **Every change to the project goes through the command system (Section 7.3)** so that undo/redo always works. No direct mutation of project state from UI components.
5. **Write unit tests** for all pure logic: timeline operations, time math, the FFmpeg command builder and project serialization.
6. **Never block the UI thread.** FFmpeg, ffprobe, file I/O, thumbnail and waveform generation all run in the main process or in workers, never in React render code.
7. **Security defaults are mandatory** (Section 9.4): `contextIsolation: true`, `nodeIntegration: false`, and all Node access goes through a typed preload API.
8. **When something in this spec is ambiguous**, pick the simplest choice that matches professional editors (Premiere Pro, DaVinci Resolve, Shotcut), write the decision in `docs/DECISIONS.md`, and keep going.
9. **After finishing each phase**, update `docs/PROGRESS.md` with what was built, what was tested and any known issues.

---

## 1. Product overview

### 1.1 Vision

A fast, approachable, non-linear video editor (NLE) for Windows. It should be powerful enough for YouTube creators and short-form video (TikTok/Reels/Shorts), and simple enough for a beginner to use within 5 minutes.

### 1.2 Target users

- Content creators editing vlogs, tutorials and social clips
- Hobbyists editing family or travel footage
- Students learning video editing

### 1.3 Core user flow (must always work)

```
Create project → Import media → Drag to timeline → Cut / trim / arrange
→ Add titles, transitions, effects, audio → Preview → Export MP4
```

### 1.4 Out of scope for v1

- macOS / Linux builds (keep the code portable, but only test on Windows)
- Multi-user collaboration or cloud sync
- Multicam editing
- 3D compositing or motion tracking
- HDR workflows
- Plugin marketplace

---

## 2. Technology stack

| Layer                  | Choice                                                   | Notes                                                                  |
| ---------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| App shell              | **Electron** (latest stable)                             | Main + preload + renderer processes                                    |
| Build tooling          | **electron-vite**                                        | Fast HMR for the renderer                                              |
| Language               | **TypeScript** (strict mode)                             | Everywhere: main, preload, renderer                                    |
| UI                     | **React 18+**                                            | Function components + hooks only                                       |
| State                  | **Zustand** + **Immer**                                  | One project store, one UI store                                        |
| Styling                | **Tailwind CSS** + CSS variables                         | Dark theme by default                                                  |
| UI primitives          | **Radix UI**                                             | Menus, dialogs, sliders, tooltips                                      |
| Timeline rendering     | **HTML Canvas 2D** (or PixiJS if needed for performance) | DOM is too slow for long timelines                                     |
| Preview compositing    | **WebGL2** on a `<canvas>`                               | Video frames from pooled `<video>` elements                            |
| Audio playback         | **Web Audio API**                                        | Mixing, gain, fades, meters                                            |
| Media engine           | **FFmpeg + ffprobe**                                     | Bundled via `ffmpeg-static` / `ffprobe-static`, run as child processes |
| Background jobs        | Main-process job queue                                   | Proxy, thumbnail, waveform, export jobs                                |
| Persistence            | JSON project files (`.cutroom`)                          | Plus an autosave folder in `%APPDATA%`                                 |
| Validation             | **Zod**                                                  | Project file schema + IPC payloads                                     |
| Unit tests             | **Vitest**                                               |                                                                        |
| E2E tests              | **Playwright** (Electron mode)                           |                                                                        |
| Lint / format          | ESLint + Prettier                                        |                                                                        |
| Packaging              | **electron-builder** → NSIS installer (`.exe`)           |                                                                        |
| AI features (Phase M7) | **whisper.cpp** binary                                   | Offline speech-to-text                                                 |

---

## 3. Feature requirements

Priority: **P0** = required for v1 MVP, **P1** = required for v1.0 release, **P2** = post-v1 / stretch.
Each feature has an ID for referencing in commits and `PROGRESS.md`.

### 3.1 Project management

| ID     | Requirement                                                                                                                                                                                                                             | Priority |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| PRJ-01 | Create a new project with settings: name, resolution (presets: 1920×1080, 3840×2160, 1280×720, 1080×1920 vertical, 1080×1080 square, custom), frame rate (23.976, 24, 25, 29.97, 30, 50, 59.94, 60), audio sample rate (48 kHz default) | P0       |
| PRJ-02 | Save project as `.cutroom` (JSON). Ctrl+S saves, Ctrl+Shift+S saves as                                                                                                                                                                  | P0       |
| PRJ-03 | Open project; relink media if files have moved (prompt the user for a new location, then auto-relink other missing files in the same folder)                                                                                            | P0       |
| PRJ-04 | Recent projects list on the welcome screen                                                                                                                                                                                              | P0       |
| PRJ-05 | Autosave every 2 minutes (configurable) to `%APPDATA%/Cutroom/autosave/`, keeping the last 10 versions                                                                                                                                  | P0       |
| PRJ-06 | Crash recovery: on launch, if an autosave is newer than the last manual save, offer to restore it                                                                                                                                       | P0       |
| PRJ-07 | Unsaved-changes prompt on close; title bar shows `*` when dirty                                                                                                                                                                         | P0       |
| PRJ-08 | Change project settings after creation (resolution, fps)                                                                                                                                                                                | P1       |
| PRJ-09 | Project file versioning with a `schemaVersion` and migration functions                                                                                                                                                                  | P0       |

### 3.2 Media import & library

| ID     | Requirement                                                                                                                     | Priority |
| ------ | ------------------------------------------------------------------------------------------------------------------------------- | -------- |
| MED-01 | Import via File → Import, Ctrl+I, or drag and drop from File Explorer                                                           | P0       |
| MED-02 | Supported inputs: video MP4, MOV, MKV, WebM, AVI; audio MP3, WAV, AAC, M4A, FLAC, OGG; images PNG, JPG, WebP, GIF (static), BMP | P0       |
| MED-03 | Run ffprobe on import: duration, resolution, fps, codec, audio channels, sample rate, rotation metadata                         | P0       |
| MED-04 | Media library panel: grid view with thumbnails, and list view with metadata columns                                             | P0       |
| MED-05 | Hover-scrub thumbnails (move the mouse across a thumbnail to preview the clip)                                                  | P1       |
| MED-06 | Search and filter by type (video/audio/image)                                                                                   | P1       |
| MED-07 | Bins (folders) inside the library                                                                                               | P1       |
| MED-08 | Show offline/missing media with a red warning badge                                                                             | P0       |
| MED-09 | Source monitor: double-click a library item to preview it, set In/Out points (I/O keys), then insert into the timeline          | P1       |
| MED-10 | Import a whole folder                                                                                                           | P2       |

### 3.3 Proxy & cache system

| ID     | Requirement                                                                                                                                                                               | Priority |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| PRX-01 | On import, if the codec cannot be played by Chromium (e.g. HEVC, ProRes, MKV containers, AVI), generate a playback proxy automatically: H.264 MP4, 720p or 540p, keyframe every 15 frames | P0       |
| PRX-02 | Optional proxies for 4K footage (setting: "Generate proxies for media larger than 1080p")                                                                                                 | P1       |
| PRX-03 | Toggle "Use proxies for preview" in the preview panel. **Export always uses original media.**                                                                                             | P1       |
| PRX-04 | Cache folder `%APPDATA%/Cutroom/cache/` holding proxies, thumbnails and waveforms, keyed by a file hash (path + size + mtime)                                                             | P0       |
| PRX-05 | Settings page shows cache size, with a "Clear cache" button                                                                                                                               | P1       |
| PRX-06 | Background job panel showing progress of proxy/thumbnail/waveform jobs                                                                                                                    | P0       |

### 3.4 Timeline

| ID    | Requirement                                                                                                                                         | Priority |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| TL-01 | Multiple video tracks (V1, V2, …) and audio tracks (A1, A2, …). Add, remove, rename and reorder tracks. Higher video tracks render on top           | P0       |
| TL-02 | Drag media from the library onto a track. Video files with audio create a linked video clip + audio clip pair                                       | P0       |
| TL-03 | Move clips by dragging, between tracks too. Clips may not overlap on the same track (in overwrite mode, a dropped clip overwrites what is under it) | P0       |
| TL-04 | Trim clip start and end by dragging edges; the trim cannot go beyond the source media length (except images, which are unlimited)                   | P0       |
| TL-05 | Split at playhead (S or Ctrl+K); splits all selected clips, or the clips under the playhead if nothing is selected                                  | P0       |
| TL-06 | Delete (leaves a gap) and Ripple Delete (Shift+Delete, closes the gap)                                                                              | P0       |
| TL-07 | Snapping to clip edges, playhead and markers (toggle with N); show a snap indicator line                                                            | P0       |
| TL-08 | Timeline zoom (Ctrl+scroll, +/− keys, zoom slider, "fit to window" with backslash `\`)                                                              | P0       |
| TL-09 | Horizontal scroll, and a time ruler showing timecode `HH:MM:SS:FF`                                                                                  | P0       |
| TL-10 | Playhead: click the ruler to jump, drag to scrub (with audio scrubbing, toggle)                                                                     | P0       |
| TL-11 | Selection: click, Ctrl+click to add, Shift+click for range, marquee drag-select, Ctrl+A                                                             | P0       |
| TL-12 | Copy / cut / paste / duplicate clips (paste at the playhead on the original track)                                                                  | P0       |
| TL-13 | Link/unlink video and audio (Ctrl+L). Linked clips move, trim and delete together                                                                   | P0       |
| TL-14 | Track controls: mute, solo (audio), hide (video), lock, track height resize                                                                         | P0       |
| TL-15 | Clip thumbnails on video clips (filmstrip), waveforms on audio clips                                                                                | P0       |
| TL-16 | Ripple trim, roll edit, slip and slide tools                                                                                                        | P1       |
| TL-17 | Insert vs overwrite edit modes when dropping                                                                                                        | P1       |
| TL-18 | Markers on the timeline (M key) with name, color and notes; marker list panel; jump between markers                                                 | P1       |
| TL-19 | Clip colors/labels and renaming clips                                                                                                               | P1       |
| TL-20 | Enable/disable a clip (Shift+E)                                                                                                                     | P1       |
| TL-21 | Close all gaps on a track                                                                                                                           | P1       |
| TL-22 | Nested sequences / compound clips                                                                                                                   | P2       |
| TL-23 | Multiple sequences per project (tabs)                                                                                                               | P2       |

### 3.5 Preview / program monitor

| ID     | Requirement                                                                                                                                   | Priority |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| PRV-01 | Composite preview of the timeline at the playhead, rendered to a canvas at project aspect ratio                                               | P0       |
| PRV-02 | Playback controls: play/pause (Space), J/K/L shuttle (repeated J/L = 2×, 4×, 8×), Left/Right = 1 frame, Shift+Left/Right = 1 second, Home/End | P0       |
| PRV-03 | Real-time playback of 1080p30 with 2 video tracks + 3 audio tracks without dropped frames on a mid-range PC (see Section 9.1)                 | P0       |
| PRV-04 | Timecode display (current / total)                                                                                                            | P0       |
| PRV-05 | Preview resolution: Full, 1/2, 1/4                                                                                                            | P1       |
| PRV-06 | Dropped-frame indicator                                                                                                                       | P1       |
| PRV-07 | Safe-area / title-safe guides overlay, and a rule-of-thirds grid                                                                              | P1       |
| PRV-08 | Direct manipulation: select a clip in the preview and drag/scale/rotate it with on-canvas handles                                             | P1       |
| PRV-09 | Loop playback between In/Out points                                                                                                           | P1       |
| PRV-10 | Full-screen preview (F11 or a button)                                                                                                         | P1       |
| PRV-11 | Audio level meters (stereo, dBFS, peak hold)                                                                                                  | P1       |

### 3.6 Clip properties (Inspector panel)

| ID     | Requirement                                                                             | Priority |
| ------ | --------------------------------------------------------------------------------------- | -------- |
| INS-01 | Inspector panel shows the properties of the selected clip                               | P0       |
| INS-02 | Transform: position X/Y, scale (uniform + non-uniform), rotation, anchor point, opacity | P0       |
| INS-03 | Crop: left/right/top/bottom                                                             | P1       |
| INS-04 | Flip horizontal / vertical                                                              | P1       |
| INS-05 | Fit modes when clip aspect differs from project: Fit (letterbox), Fill (crop), Stretch  | P0       |
| INS-06 | Audio: volume (dB, −60 to +12), pan, mute                                               | P0       |
| INS-07 | Speed: 10%–1000%, reverse, "maintain audio pitch" toggle                                | P1       |
| INS-08 | Blend modes: normal, multiply, screen, overlay, add, darken, lighten                    | P2       |
| INS-09 | Reset buttons for each property group                                                   | P0       |

### 3.7 Keyframe animation

| ID    | Requirement                                                                                                                    | Priority |
| ----- | ------------------------------------------------------------------------------------------------------------------------------ | -------- |
| KF-01 | Any numeric property (transform, opacity, volume, effect parameters) can be keyframed with a stopwatch toggle in the Inspector | P1       |
| KF-02 | Add/remove keyframe at playhead; jump to previous/next keyframe                                                                | P1       |
| KF-03 | Interpolation: linear, hold, ease-in, ease-out, ease-in-out (bezier)                                                           | P1       |
| KF-04 | Keyframe lane shown under the clip on the timeline (expandable); drag keyframes to move them                                   | P1       |
| KF-05 | Preview and export must interpolate identically (same shared function)                                                         | P1       |

### 3.8 Transitions

| ID    | Requirement                                                                                                                                                          | Priority |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| TR-01 | Transitions panel; drag a transition onto a cut between two clips on the same track                                                                                  | P1       |
| TR-02 | Video transitions: cross dissolve, dip to black, dip to white, wipe (L/R/U/D), slide (L/R/U/D), zoom in/out, blur dissolve                                           | P1       |
| TR-03 | Audio transitions: crossfade (constant power, constant gain)                                                                                                         | P1       |
| TR-04 | Adjustable duration (drag edges or Inspector); default 1 second; requires enough handle media on both clips (if not, shorten to what's available and show a warning) | P1       |
| TR-05 | Ctrl+D applies the default transition at the nearest cut                                                                                                             | P1       |
| TR-06 | Fade in / fade out on a single clip (transition to/from transparent)                                                                                                 | P1       |

### 3.9 Text & titles

| ID     | Requirement                                                                                                                            | Priority |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| TXT-01 | Add a text clip (T key or Titles panel) to a video track; default duration 5 s                                                         | P1       |
| TXT-02 | Properties: text content (multi-line), font family (system fonts), size, weight, italic, color, alignment, line height, letter spacing | P1       |
| TXT-03 | Stroke/outline, drop shadow, background box (color, opacity, padding, corner radius)                                                   | P1       |
| TXT-04 | Title templates: lower third, centered title, subtitle bar, end-card                                                                   | P1       |
| TXT-05 | Text animation presets: fade, slide up, typewriter, pop                                                                                | P2       |
| TXT-06 | Text is rendered to an RGBA image (canvas) for both preview and export, so they match exactly                                          | P1       |

### 3.10 Effects & color

| ID    | Requirement                                                                                                                                            | Priority |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| FX-01 | Effects panel; drag an effect onto a clip; stack multiple effects per clip; reorder; enable/disable each; delete                                       | P1       |
| FX-02 | Basic color correction: exposure, brightness, contrast, saturation, temperature, tint, highlights, shadows                                             | P1       |
| FX-03 | Effects: Gaussian blur, sharpen, vignette, black & white, sepia, invert, film grain                                                                    | P1       |
| FX-04 | Every effect must have a WebGL shader (preview) **and** an FFmpeg filter equivalent (export). Maintain them side by side in one effect definition file | P1       |
| FX-05 | LUT support (.cube files)                                                                                                                              | P2       |
| FX-06 | Chroma key (green/blue screen) with color picker, tolerance, softness, spill suppression                                                               | P2       |
| FX-07 | Video scopes: waveform, vectorscope, RGB parade, histogram                                                                                             | P2       |
| FX-08 | Stabilization (FFmpeg vidstab two-pass, as a background job)                                                                                           | P2       |
| FX-09 | Adjustment layers (effects apply to all tracks below)                                                                                                  | P2       |

### 3.11 Audio

| ID     | Requirement                                                                       | Priority |
| ------ | --------------------------------------------------------------------------------- | -------- |
| AUD-01 | Waveforms rendered on audio clips (precomputed peak data, cached)                 | P0       |
| AUD-02 | Clip volume with a draggable "rubber band" line on the clip                       | P1       |
| AUD-03 | Audio fade-in/out handles on clip corners                                         | P1       |
| AUD-04 | Track volume and pan; master volume                                               | P1       |
| AUD-05 | Detach audio from a video clip                                                    | P0       |
| AUD-06 | Audio mixer panel with per-track faders and meters                                | P2       |
| AUD-07 | Normalize clip audio (to −14 LUFS for web, or a chosen target)                    | P2       |
| AUD-08 | Audio effects: EQ (3-band), compressor, noise reduction (FFmpeg `afftdn`), reverb | P2       |
| AUD-09 | Auto-ducking: lower the music track when dialogue is present                      | P2       |
| AUD-10 | Record voiceover from microphone directly onto a track                            | P2       |

### 3.12 Export

| ID     | Requirement                                                                                                                                                       | Priority                          |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| EXP-01 | Export dialog: file name, location, format, resolution, fps, quality                                                                                              | P0                                |
| EXP-02 | Formats: MP4 (H.264 + AAC) [default], MP4 (H.265 + AAC), WebM (VP9 + Opus), MOV (ProRes 422), MP3/WAV (audio only), GIF, PNG image sequence, current frame as PNG | P0 for MP4 H.264; P1 for the rest |
| EXP-03 | Presets: YouTube 1080p, YouTube 4K, TikTok/Reels/Shorts (1080×1920), Instagram square, High quality master, Small file size                                       | P0                                |
| EXP-04 | Quality control: CRF slider (with a plain-language label: "Best / High / Medium / Small file") or target bitrate                                                  | P0                                |
| EXP-05 | Export range: entire sequence, or In/Out range                                                                                                                    | P1                                |
| EXP-06 | Progress bar with percentage, elapsed time, estimated time left; cancel button (deletes the partial file)                                                         | P0                                |
| EXP-07 | Hardware encoding when available: NVIDIA NVENC, Intel Quick Sync, AMD AMF. Detect at startup (`ffmpeg -encoders` + a 1-frame test encode); fall back to libx264   | P1                                |
| EXP-08 | Render queue: queue multiple exports and run them one after another                                                                                               | P2                                |
| EXP-09 | Windows notification + "Open folder" button when export finishes                                                                                                  | P1                                |
| EXP-10 | Export output must visually match the preview (same transforms, effects, text, timing) — see Section 8                                                            | P0                                |
| EXP-11 | Export captions as an `.srt` file, or burned into the video                                                                                                       | P2                                |

### 3.13 Editing infrastructure

| ID     | Requirement                                                                                            | Priority                   |
| ------ | ------------------------------------------------------------------------------------------------------ | -------------------------- |
| EDT-01 | Undo/redo (Ctrl+Z / Ctrl+Y and Ctrl+Shift+Z) for every project change, with at least 200 history steps | P0                         |
| EDT-02 | History panel listing actions by name; click to jump to a state                                        | P2                         |
| EDT-03 | Right-click context menus on clips, tracks, library items and the timeline                             | P0                         |
| EDT-04 | Keyboard shortcuts as listed in Section 10; customizable in Settings                                   | P0 (defaults), P2 (custom) |

### 3.14 User interface & workspace

| ID    | Requirement                                                                                                          | Priority          |
| ----- | -------------------------------------------------------------------------------------------------------------------- | ----------------- |
| UI-01 | Default layout: Media library (top-left), Preview (top-center), Inspector (top-right), Timeline (bottom, full width) | P0                |
| UI-02 | Resizable panels with draggable splitters; layout is saved between sessions                                          | P0                |
| UI-03 | Dark theme (default) and light theme                                                                                 | P0 dark, P2 light |
| UI-04 | Native-feeling menu bar: File, Edit, Clip, Sequence, View, Window, Help                                              | P0                |
| UI-05 | Welcome screen: New project, Open project, recent projects                                                           | P0                |
| UI-06 | Settings window: general, autosave, cache, playback, export defaults, shortcuts                                      | P1                |
| UI-07 | Tooltips with shortcut hints on every toolbar button                                                                 | P1                |
| UI-08 | Toast notifications for non-blocking messages; modal dialogs only for decisions                                      | P0                |
| UI-09 | High-DPI support (125%, 150%, 200% Windows scaling)                                                                  | P0                |
| UI-10 | Minimum window size 1280×720                                                                                         | P0                |

### 3.15 AI-assisted features (Phase M7)

| ID    | Requirement                                                                                                                                  | Priority |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| AI-01 | Auto-captions: run whisper.cpp offline on a clip's audio, create a captions track with editable subtitle segments                            | P2       |
| AI-02 | Caption styling (uses the text system) and burn-in on export                                                                                 | P2       |
| AI-03 | Remove silences: detect silences (FFmpeg `silencedetect`, threshold + minimum duration), preview proposed cuts, apply as one undoable action | P2       |
| AI-04 | Scene detection: split a long clip at scene changes (FFmpeg `select='gt(scene,0.3)'`)                                                        | P2       |
| AI-05 | Text-based editing: show the transcript; deleting words removes those segments from the timeline                                             | P2       |

---

## 4. Architecture

### 4.1 Process model

```
┌────────────────────────────── Electron ───────────────────────────────┐
│                                                                        │
│  MAIN PROCESS (Node.js)                                                │
│  ├── WindowManager          create/restore windows, menus             │
│  ├── ProjectFileService     load/save/validate/migrate .cutroom       │
│  ├── AutosaveService        timed autosave + crash recovery           │
│  ├── MediaProbeService      ffprobe → MediaInfo                       │
│  ├── JobQueue               concurrency-limited background jobs       │
│  │    ├── ProxyJob          ffmpeg → H.264 proxy                      │
│  │    ├── ThumbnailJob      ffmpeg → sprite sheet of frames           │
│  │    ├── WaveformJob       ffmpeg → PCM → peak data (.json/.bin)     │
│  │    └── ExportJob         ffmpeg filter_complex render              │
│  ├── EncoderDetection       find NVENC / QSV / AMF                    │
│  ├── CacheService           cache paths, size, cleanup                │
│  └── SettingsService        app settings (electron-store)             │
│                                                                        │
│  PRELOAD (contextBridge)  →  window.api  (typed, Zod-validated)       │
│                                                                        │
│  RENDERER (React)                                                      │
│  ├── stores/                project store (Zustand+Immer), UI store   │
│  ├── core/                  PURE logic: time, timeline ops, commands, │
│  │                          keyframe interpolation, effect defs       │
│  ├── playback/              PlaybackEngine, VideoPool, AudioEngine,   │
│  │                          Compositor (WebGL2)                       │
│  ├── components/            panels, timeline canvas, inspector …      │
│  └── export/                FFmpeg command builder (pure, tested)     │
└────────────────────────────────────────────────────────────────────────┘
```

**Rules:**

- `src/renderer/core/` and `src/shared/` must contain **pure TypeScript with no React, DOM or Node imports**, so they can be unit tested directly.
- The FFmpeg command builder is pure: `(project, exportSettings) → { args: string[], inputs: string[] }`. The main process only executes it.

### 4.2 Folder structure

```
cutroom/
├── docs/
│   ├── SPEC.md               (this document)
│   ├── DECISIONS.md
│   └── PROGRESS.md
├── resources/                 icons, installer assets
├── src/
│   ├── main/
│   │   ├── index.ts
│   │   ├── windows.ts
│   │   ├── menu.ts
│   │   ├── ipc/               one file per IPC domain
│   │   ├── services/          ProjectFile, Autosave, Cache, Settings, EncoderDetection
│   │   ├── media/             probe.ts, ffmpeg.ts (spawn wrapper), paths.ts
│   │   └── jobs/              JobQueue.ts, ProxyJob.ts, ThumbnailJob.ts, WaveformJob.ts, ExportJob.ts
│   ├── preload/
│   │   └── index.ts           exposes window.api
│   ├── shared/
│   │   ├── types/             project.ts, media.ts, ipc.ts, export.ts
│   │   ├── schema/            Zod schemas + migrations
│   │   └── time.ts            time math (pure)
│   └── renderer/
│       ├── index.html
│       ├── main.tsx
│       ├── App.tsx
│       ├── core/
│       │   ├── commands/      Command interface + one file per command
│       │   ├── timeline/      ops.ts (move, trim, split, ripple…), snapping.ts, query.ts
│       │   ├── keyframes.ts
│       │   ├── effects/       registry.ts + one file per effect (shader + ffmpeg filter)
│       │   └── transitions/   registry.ts + one file per transition
│       ├── export/
│       │   └── buildFfmpegArgs.ts
│       ├── playback/
│       │   ├── PlaybackEngine.ts
│       │   ├── VideoPool.ts
│       │   ├── AudioEngine.ts
│       │   ├── Compositor.ts
│       │   └── TextRasterizer.ts
│       ├── stores/
│       │   ├── projectStore.ts
│       │   ├── historyStore.ts
│       │   └── uiStore.ts
│       ├── components/
│       │   ├── layout/        Workspace, Panel, Splitter
│       │   ├── welcome/
│       │   ├── library/
│       │   ├── preview/
│       │   ├── timeline/      TimelineCanvas, Ruler, TrackHeaders, Playhead
│       │   ├── inspector/
│       │   ├── effects/
│       │   ├── export/
│       │   ├── settings/
│       │   └── common/
│       ├── hooks/
│       ├── shortcuts/         keymap.ts, useShortcuts.ts
│       └── styles/
├── tests/
│   ├── unit/                  mirrors src/ structure
│   ├── e2e/                   Playwright Electron tests
│   └── fixtures/              small sample media (generated by script, see 11.3)
├── scripts/
│   └── make-fixtures.ts       generates test media with ffmpeg (testsrc, sine)
├── electron.vite.config.ts
├── electron-builder.yml
├── package.json
└── tsconfig*.json
```

---

## 5. Time representation (critical)

- **All times in the project model are integers in microseconds (µs)**, type alias `type Micros = number`. Never store floating-point seconds.
- Edits (cuts, trims, moves) are **snapped to frame boundaries** of the sequence frame rate.
- Frame rates are stored as rationals: `{ num: 30000, den: 1001 }` for 29.97.
- `src/shared/time.ts` provides (all unit-tested):
  - `framesToMicros(frame, fps)`, `microsToFrames(us, fps)` (floor)
  - `snapToFrame(us, fps)`
  - `formatTimecode(us, fps)` → `HH:MM:SS:FF` (non-drop-frame in v1)
  - `parseTimecode(str, fps)`
  - `microsToSeconds(us)` (only for FFmpeg args and the HTML video element)

---

## 6. Data model (source of truth)

Defined in `src/shared/types/project.ts`, validated by Zod in `src/shared/schema/`.

```ts
type ID = string; // nanoid
type Micros = number; // integer microseconds
type Rational = { num: number; den: number };

interface Project {
  schemaVersion: number; // start at 1
  id: ID;
  name: string;
  createdAt: string; // ISO
  modifiedAt: string;
  settings: ProjectSettings;
  media: Record<ID, MediaAsset>;
  bins: Bin[];
  sequences: Record<ID, Sequence>;
  activeSequenceId: ID;
}

interface ProjectSettings {
  width: number;
  height: number;
  fps: Rational;
  sampleRate: number; // 48000
  backgroundColor: string; // '#000000'
}

interface MediaAsset {
  id: ID;
  kind: 'video' | 'audio' | 'image';
  path: string; // absolute path to original file
  relativePath?: string; // relative to project file, used for relinking
  name: string;
  fileSize: number;
  mtimeMs: number;
  durationUs: Micros; // 0 for images
  video?: {
    width: number;
    height: number;
    fps: Rational;
    codec: string;
    rotation: 0 | 90 | 180 | 270;
    hasAlpha: boolean;
  };
  audio?: { channels: number; sampleRate: number; codec: string };
  cacheKey: string; // hash for proxy/thumbnail/waveform lookup
  proxyStatus: 'none' | 'pending' | 'ready' | 'failed';
  status: 'online' | 'offline';
  binId?: ID;
}

interface Bin {
  id: ID;
  name: string;
  parentId?: ID;
}

interface Sequence {
  id: ID;
  name: string;
  tracks: Track[]; // ordered; video tracks first (V1 = bottom)
  markers: Marker[];
  inPoint?: Micros;
  outPoint?: Micros;
}

interface Track {
  id: ID;
  kind: 'video' | 'audio';
  name: string;
  clips: Clip[]; // kept sorted by start, never overlapping
  transitions: Transition[];
  muted: boolean;
  solo: boolean; // audio only
  hidden: boolean; // video only
  locked: boolean;
  volumeDb: number; // audio only
  pan: number; // -1..1, audio only
  height: number; // UI px
}

type Clip = MediaClip | TextClip | ColorClip;

interface ClipBase {
  id: ID;
  name: string;
  start: Micros; // position on timeline
  duration: Micros; // length on timeline (after speed)
  enabled: boolean;
  color?: string;
  linkGroupId?: ID; // linked A/V clips share this
  transform: AnimatableTransform; // video clips only
  effects: EffectInstance[];
  audio?: ClipAudio; // audio-bearing clips only
}

interface MediaClip extends ClipBase {
  type: 'media';
  mediaId: ID;
  sourceIn: Micros; // where in the source media the clip starts
  speed: number; // 1 = normal; negative not allowed — use `reversed`
  reversed: boolean;
  preservePitch: boolean;
  fitMode: 'fit' | 'fill' | 'stretch';
}

interface TextClip extends ClipBase {
  type: 'text';
  text: TextStyle & { content: string };
}

interface ColorClip extends ClipBase {
  type: 'color';
  color: string;
}

interface AnimatableTransform {
  positionX: AnimProp; // px offset from center, project space
  positionY: AnimProp;
  scaleX: AnimProp; // 1 = 100%
  scaleY: AnimProp;
  uniformScale: boolean;
  rotation: AnimProp; // degrees
  anchorX: AnimProp;
  anchorY: AnimProp;
  opacity: AnimProp; // 0..1
  crop: { left: AnimProp; right: AnimProp; top: AnimProp; bottom: AnimProp };
  flipH: boolean;
  flipV: boolean;
}

interface AnimProp {
  value: number; // used when keyframes is empty
  keyframes: Keyframe[]; // times relative to clip start
}

interface Keyframe {
  time: Micros;
  value: number;
  easing:
    'linear' | 'hold' | 'easeIn' | 'easeOut' | 'easeInOut' | { bezier: [number, number, number, number] };
}

interface ClipAudio {
  volumeDb: AnimProp;
  pan: AnimProp;
  muted: boolean;
  fadeIn: Micros;
  fadeOut: Micros;
}

interface EffectInstance {
  id: ID;
  effectType: string; // key in effect registry, e.g. 'blur'
  enabled: boolean;
  params: Record<string, AnimProp | string | boolean>;
}

interface Transition {
  id: ID;
  transitionType: string; // key in transition registry
  clipAId: ID; // outgoing clip
  clipBId: ID; // incoming clip
  duration: Micros; // centered on the cut
  alignment: 'center' | 'startAtCut' | 'endAtCut';
  params: Record<string, number | string | boolean>;
}

interface Marker {
  id: ID;
  time: Micros;
  duration: Micros; // 0 = point marker
  name: string;
  color: string;
  notes: string;
}

interface TextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
  stroke?: { color: string; width: number };
  shadow?: { color: string; blur: number; offsetX: number; offsetY: number };
  background?: { color: string; opacity: number; padding: number; radius: number };
}
```

**Invariants (enforce in `core/timeline/ops.ts`, test each one):**

1. Clips on one track never overlap and are sorted by `start`.
2. `sourceIn + duration * speed <= media.durationUs` for video/audio media clips.
3. All times are integers and frame-aligned to the sequence fps.
4. Linked clips (same `linkGroupId`) always have identical `start` and `duration` unless unlinked.
5. A transition only exists between two adjacent clips on the same track, and both have enough handle media.

---

## 7. Core subsystems

### 7.1 Media pipeline (main process)

1. **Probe:** `ffprobe -v quiet -print_format json -show_format -show_streams <file>` → map to `MediaAsset`.
2. **Thumbnails:** one sprite sheet per media file: frames at regular intervals (1 per second, max 200), 160 px wide, JPEG. Store sprite + JSON index in cache.
3. **Waveforms:** decode audio to mono 8 kHz PCM via ffmpeg pipe, compute min/max peaks per 256 samples, save as binary `Float32Array` file. Renderer draws from peaks at any zoom level (downsample further when zoomed out).
4. **Proxies:** `ffmpeg -i in -vf scale=-2:540 -c:v libx264 -preset veryfast -crf 23 -g 15 -c:a aac -b:a 128k out.mp4`.
5. **JobQueue:** max concurrency = `max(1, cpuCount/2)` for thumbnails/waveforms, 1 for proxies, 1 for exports. Jobs report progress by parsing ffmpeg `-progress pipe:1` output. Jobs are cancellable (kill the child process).

### 7.2 Playback engine (renderer)

- **PlaybackEngine** owns the clock (`performance.now()` based, audio clock is master when audio is playing), the playhead position and play state, and emits frame ticks via `requestAnimationFrame`.
- **VideoPool:** a pool of hidden `<video>` elements, one per _active_ media clip around the playhead. Preload clips that start within the next 2 seconds. Use `requestVideoFrameCallback` for frame-accurate sync; seek when drift exceeds 1 frame.
- **Compositor (WebGL2):** each frame:
  1. Collect visible clips at playhead time, bottom track first.
  2. For each clip: upload the video frame (or text/image texture) → apply effect shaders in order → draw with the evaluated transform (keyframes interpolated at current time) and opacity.
  3. Apply transitions by rendering both clips and mixing them in a transition shader.
- **AudioEngine (Web Audio):** media element sources or decoded buffers routed through per-clip gain/pan → per-track gain/pan → master gain → analyser (meters) → destination. Fades and volume keyframes as gain automation.
- **Paused scrubbing:** seek video elements and render a single frame; debounce seeks during fast scrubbing, showing the nearest thumbnail sprite frame until the real frame arrives.

### 7.3 Command system (undo/redo)

```ts
interface Command {
  label: string; // shown in Edit menu: "Undo Split Clip"
  apply(draft: Project): void; // mutates an Immer draft
}
```

- `historyStore` uses Immer **patches**: executing a command records `patches` and `inversePatches`. Undo applies the inverse patches, redo applies the patches.
- Continuous gestures (dragging a slider, dragging a clip) produce **one** history entry: begin a transaction on pointer-down, commit on pointer-up.
- Every user-facing project change has a named command: `AddClip`, `MoveClips`, `TrimClip`, `SplitClips`, `DeleteClips`, `RippleDelete`, `SetClipProperty`, `AddKeyframe`, `AddTransition`, `AddEffect`, `AddTrack`, etc.

### 7.4 Effect & transition registry

Each effect is defined once:

```ts
interface EffectDefinition {
  type: string; // 'blur'
  name: string; // 'Gaussian Blur'
  category: 'color' | 'blur' | 'stylize' | 'key' | 'distort';
  params: ParamDefinition[]; // name, kind (number/color/bool/enum), min, max, default, animatable
  glsl: string; // WebGL2 fragment shader for preview
  toFfmpegFilter(params: Resolved, ctx: FilterCtx): string; // e.g. `gblur=sigma=${...}`
}
```

Transitions follow the same pattern, mapping to FFmpeg `xfade` transitions where possible.

### 7.5 Export pipeline

1. Renderer calls `buildFfmpegArgs(project, sequenceId, exportSettings)` (pure function).
2. The builder produces one `filter_complex` graph:
   - Each media clip input: `-ss`/`-t` trim (or `trim`/`atrim` filters), `setpts` for speed, `reverse` if reversed, scale/crop/rotate/`overlay` for transforms, effect filters from the registry, `fade`/`xfade` for transitions.
   - Text clips: rendered to PNG files by `TextRasterizer` beforehand (same code as preview), then overlaid with `enable='between(t,a,b)'`.
   - Keyframed properties: convert to FFmpeg expressions (`overlay=x='...'`) for linear/hold; for eased curves, sample per frame into piecewise-linear expressions (max 1 sample per frame).
   - Audio: per-clip `volume`, `pan`, `afade`, `adelay` for positioning, `amix` with `normalize=0`.
   - Background: a `color` source at project resolution and fps for the full sequence length.
3. Main process runs ffmpeg with `-progress pipe:1 -nostats`, reports progress, supports cancel.
4. **Fallback for complex projects:** if the filter graph becomes too large (e.g. > 150 clips), render in segments and concatenate, or switch to frame-by-frame rendering from the WebGL compositor piped as raw frames to ffmpeg stdin. Choose and document in `DECISIONS.md` when you reach it.

### 7.6 IPC API (preload)

All channels typed in `src/shared/types/ipc.ts`; payloads validated with Zod in main.

```ts
window.api = {
  project:  { open(), save(project, path?), saveAs(project), listRecent(), readAutosave(), …},
  media:    { pickFiles(), probe(paths), getThumbnails(cacheKey), getWaveform(cacheKey), relink(mediaId) },
  jobs:     { onProgress(cb), cancel(jobId), list() },
  export:   { start(args, outputPath), cancel(jobId), onProgress(cb), detectEncoders() },
  app:      { getSettings(), setSettings(patch), getPaths(), showItemInFolder(path), onMenuCommand(cb) },
  fonts:    { listSystemFonts() },
}
```

Renderer media access to local files uses a custom protocol (`cutroom-media://`) registered in main with range-request support, so `<video>` elements can stream large files. Do **not** disable `webSecurity`.

---

## 8. Preview–export parity

This is the most common failure in hobby video editors. Rules:

- Keyframe interpolation, transform math and text rasterization are **shared functions** used by both the compositor and the export builder.
- Every effect/transition definition must ship with both implementations (GLSL + FFmpeg).
- **Parity test** (automated, P1): for a fixture project, export frames at 5 timestamps and render the same timestamps through the compositor offscreen; compare with a perceptual diff (SSIM ≥ 0.95 or mean pixel delta < 3%).

---

## 9. Non-functional requirements

### 9.1 Performance (reference PC: 6-core CPU, 16 GB RAM, GTX 1660-class GPU, SSD)

| Metric                                             | Target                                                  |
| -------------------------------------------------- | ------------------------------------------------------- |
| Cold start to welcome screen                       | < 3 s                                                   |
| Open project with 100 clips                        | < 2 s                                                   |
| Import 10 files (probe + library visible)          | < 2 s (thumbnails/waveforms may continue in background) |
| Timeline interaction (drag, zoom, scroll)          | 60 fps with 500 clips                                   |
| Preview playback 1080p30, 2 video + 3 audio tracks | 0 dropped frames                                        |
| Seek/scrub response (paused)                       | < 100 ms to show the new frame                          |
| Export 1 minute of 1080p30 (libx264, medium)       | < 1.5× real time; < 0.5× with NVENC                     |
| Memory with a 30-minute project open               | < 2 GB                                                  |

### 9.2 Reliability

- Never lose more than 2 minutes of work (autosave).
- Project files are written atomically: write to `*.tmp`, then rename.
- A failed job (proxy, waveform) must never crash the app; show an error badge and a retry option.
- Unhandled errors are caught and logged to `%APPDATA%/Cutroom/logs/` (rotating, electron-log).

### 9.3 Usability

- Every action available from the menu bar, a keyboard shortcut or a right-click menu.
- Empty states explain what to do ("Drag files here to import").
- Destructive actions are undoable instead of asking "Are you sure?".

### 9.4 Security

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` for the renderer.
- Strict Content-Security-Policy; no remote content loaded.
- Validate all IPC input with Zod; only allow file paths the user picked or that are in the project.
- FFmpeg is spawned with an argument array (`spawn(ffmpegPath, args)`), never via a shell string.

### 9.5 Accessibility

- All controls reachable by keyboard; visible focus rings.
- Text contrast WCAG AA in both themes.
- Icon-only buttons have `aria-label`s.

---

## 10. Default keyboard shortcuts

| Action                           | Shortcut                                |
| -------------------------------- | --------------------------------------- |
| Play / pause                     | Space                                   |
| Shuttle reverse / stop / forward | J / K / L                               |
| Previous / next frame            | ← / →                                   |
| Back / forward 1 second          | Shift+← / Shift+→                       |
| Go to start / end                | Home / End                              |
| Previous / next edit point       | ↑ / ↓                                   |
| Set In / Out                     | I / O                                   |
| Clear In / Out                   | Alt+X                                   |
| Split at playhead                | S or Ctrl+K                             |
| Delete / Ripple delete           | Delete / Shift+Delete                   |
| Undo / Redo                      | Ctrl+Z / Ctrl+Y (also Ctrl+Shift+Z)     |
| Cut / Copy / Paste / Duplicate   | Ctrl+X / Ctrl+C / Ctrl+V / Ctrl+Shift+D |
| Select all                       | Ctrl+A                                  |
| Link / unlink                    | Ctrl+L                                  |
| Enable / disable clip            | Shift+E                                 |
| Add marker                       | M                                       |
| Toggle snapping                  | N                                       |
| Zoom in / out / fit              | + / − / \                               |
| Add default transition           | Ctrl+D                                  |
| New text                         | T                                       |
| Selection tool / Razor tool      | V / C                                   |
| Import                           | Ctrl+I                                  |
| New / Open / Save / Save as      | Ctrl+N / Ctrl+O / Ctrl+S / Ctrl+Shift+S |
| Export                           | Ctrl+E                                  |
| Full-screen preview              | F11                                     |

---

## 11. Testing strategy

### 11.1 Unit tests (Vitest) — required

- `shared/time.ts`: conversions, timecode format/parse for all supported frame rates.
- `core/timeline/ops.ts`: move, trim, split, ripple delete, paste, snapping — including edge cases (trim beyond source, overlaps, locked tracks, linked clips).
- Command system: every command → apply → undo returns the exact previous project (deep equal).
- `keyframes.ts`: all easing types, before first / after last keyframe.
- `buildFfmpegArgs.ts`: snapshot tests for fixture projects (simple cut, multi-track overlay, transition, text, speed change, keyframed opacity).
- Project schema: round-trip save → load, and migration from every older `schemaVersion`.

### 11.2 E2E tests (Playwright + Electron)

- Launch → new project → import fixture video → drag to timeline → split → delete half → export MP4 → assert output exists and ffprobe duration is correct (±1 frame).
- Save → close → reopen → timeline identical.
- Undo/redo across 20 mixed operations.
- Autosave + crash-recovery flow.

### 11.3 Test fixtures

Generate with `scripts/make-fixtures.ts` (do not commit large binaries):

- `testsrc2` 10 s 1080p30 H.264 with a 440 Hz sine audio
- `testsrc2` 5 s 720p25 HEVC in MKV (tests the proxy path)
- 4 s vertical 1080×1920 clip
- A WAV file with speech-like gaps (for silence detection)
- A PNG with transparency

---

## 12. Implementation phases (milestones)

Each phase lists its deliverables and **acceptance criteria**. Do not move on until all criteria pass.

### M0 — Project setup (foundation)

- electron-vite + React + TypeScript (strict) + Tailwind + ESLint + Prettier + Vitest + Playwright.
- Secure window config (Section 9.4), typed preload bridge skeleton, custom `cutroom-media://` protocol.
- ffmpeg/ffprobe bundled and callable; `scripts/make-fixtures.ts` works.
- `docs/DECISIONS.md` and `docs/PROGRESS.md` created.
- **Accept:** `npm run dev` opens a window; `npm test`, `npm run lint`, `npm run typecheck` pass; a test prints `ffmpeg -version` from main; `npm run build:win` produces an installer.

### M1 — Data model, project files, app shell

- Types + Zod schemas (Section 6), `time.ts`, project store, command system with undo/redo.
- Welcome screen, new project dialog, save/open/save-as, recent projects, dirty indicator, autosave + crash recovery.
- Workspace layout with resizable panels (empty panels OK), menu bar, shortcut system.
- **Accept:** create → save → reopen round-trips exactly; autosave restores after killing the process; unit tests for time math and schema pass.

### M2 — Media import & library

- Import (dialog + drag/drop), ffprobe, library grid/list, thumbnails, waveforms, proxy generation, job queue + job panel, cache service, offline media + relink.
- **Accept:** importing all fixtures shows correct metadata and thumbnails; the HEVC/MKV fixture gets a proxy automatically; renaming a media file on disk shows it as offline and relink fixes it.

### M3 — Timeline (MVP editing)

- Canvas timeline: tracks, ruler, playhead, clips with thumbnails/waveforms, zoom/scroll.
- Drag from library, move, trim, split, delete, ripple delete, snapping, selection, copy/paste/duplicate, link/unlink, track mute/solo/hide/lock, add/remove tracks.
- All edits as commands.
- **Accept:** all TL P0 requirements work; ops unit tests cover the invariants in Section 6; 500-clip timeline scrolls/zooms at 60 fps.

### M4 — Preview & playback

- PlaybackEngine, VideoPool, WebGL compositor, AudioEngine, transport controls and shortcuts, timecode, scrubbing.
- Inspector panel with transform, fit mode, opacity and volume (non-keyframed).
- **Accept:** PRV-01…04 pass; multi-track playback in sync (A/V drift < 1 frame over 60 s); changes in Inspector update the preview immediately.

### M5 — Export (MVP complete 🎉)

- Export dialog, presets, `buildFfmpegArgs`, ExportJob with progress/cancel, encoder detection, completion notification.
- **Accept:** EXP P0 requirements pass; E2E export test passes; exported file matches preview (manual check + snapshot tests). **At this point the app is a usable MVP — tag `v0.1.0`.**

### M6 — v1.0 features

Build in this order, one at a time, each with tests:

1. Keyframes (KF-*)
2. Text & titles (TXT-*)
3. Transitions (TR-*)
4. Effects & color (FX-01…04)
5. Speed controls (INS-07)
6. Audio fades, rubber bands, track volume (AUD-02…04)
7. Markers, In/Out, source monitor, remaining TL P1
8. Remaining export formats, hardware encoding
9. Settings window, light polish of all P1 items
10. Preview–export parity test (Section 8)

- **Accept:** every P1 requirement passes; installer tested on a clean Windows 11 machine/VM. Tag `v1.0.0`.

### M7 — Advanced & AI (post-v1)

- P2 items, prioritized: auto-captions → remove silences → chroma key → LUTs → scopes → audio mixer & effects → render queue → stabilization → text-based editing.

---

## 13. Packaging & distribution

- `electron-builder` NSIS installer, per-user install by default, desktop + Start menu shortcuts.
- Register `.cutroom` file association (double-click opens the project).
- App icon in `resources/icon.ico` (256×256 multi-size).
- FFmpeg binaries included in `extraResources`; resolve their path correctly in both dev and packaged builds (`app.isPackaged`).
- **Licensing:** use an **LGPL** FFmpeg build if the app may be distributed closed-source (note: libx264/libx265 require GPL builds; if a GPL build is used, the app must be GPL-compatible). Record the choice in `DECISIONS.md`.
- Auto-update (electron-updater) — P2.
- Code signing — P2 (unsigned installers trigger Windows SmartScreen warnings).

---

## 14. Definition of done (every feature)

- [ ] Meets its requirement row(s) in Section 3
- [ ] Goes through the command system and is undoable (if it changes the project)
- [ ] Has a keyboard shortcut and/or menu entry where applicable
- [ ] Unit tests for its pure logic
- [ ] Preview and export produce the same result (for visual/audio features)
- [ ] No TypeScript errors, no lint errors, all tests passing
- [ ] `docs/PROGRESS.md` updated
