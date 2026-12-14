# Decisions

Choices made where the spec was ambiguous or the environment forced a call (spec §0.8).
Newest at the bottom. Each entry: context → decision → consequences.

---

## D-001 — FFmpeg build and app license (M0)

**Context:** §13 says libx264/libx265 require a GPL FFmpeg build, which makes the app GPL-compatible.
**Decision:** Use the GPLv3 FFmpeg 6.1.1 "essentials" build from gyan.dev, shipped by `ffmpeg-static@5.3.0`.
The app is licensed **GPL-3.0-or-later** (`package.json`). The installer ships the FFmpeg license as
`resources/bin/FFMPEG-LICENSE.txt`.
**Consequences:** libx264, libx265, NVENC/QSV/AMF, VP9, ProRes and Opus are all available (verified with
`ffmpeg -encoders`). If a closed-source release is ever needed, swap in an LGPL build, drop libx264/libx265,
and use only hardware or Media Foundation encoders.

## D-002 — Project location outside OneDrive (M0)

**Context:** The spec was drafted in a OneDrive-synced folder whose path has non-ASCII characters.
**Decision:** M0 was built in `C:\dev\cutroom`. At the user's request, the repo was then moved into the
OneDrive workspace folder (`...\Έγγραφα\theo\vscode\video_edito`), and later to its final home,
`C:\Users\theo\vscode\video_editor` (the Windows user `debbi` was granted full control on `C:\Users\theo\vscode`).
`docs/SPEC.md` is the working copy of the spec.
**Consequences:** After the move, typecheck, lint, unit tests, E2E tests and `build:win` all pass from the
Unicode path. OneDrive also syncs `node_modules`/`out`/`dist` (~1 GB+). If sync causes file locks
(`EBUSY`/`EPERM` during install or build), pause OneDrive syncing while building.

## D-003 — Module formats (M0)

**Decision:** `package.json` has `"type": "module"`. Main is built as ESM (`out/main/index.js`), so ESM-only
deps like `electron-store` work. The preload is forced to **CommonJS** (`out/preload/index.cjs`),
because sandboxed preloads (§9.4 `sandbox: true`) cannot be ESM.
**Consequences:** The preload can only `require('electron')`, and everything else must be bundled into it.
Keep the preload tiny.

## D-004 — FFmpeg binary resolution (M0)

**Decision:** `src/main/media/binaries.ts` resolves paths purely:

- dev → `node_modules/ffmpeg-static/ffmpeg.exe`, `node_modules/ffprobe-static/bin/win32/x64/ffprobe.exe`
- packaged → `<resources>/bin/ffmpeg.exe` / `ffprobe.exe` (electron-builder `extraResources`, outside asar so
  they can be executed)

`ffmpeg-static`/`ffprobe-static` are devDependencies, so they are not packed into the asar a second time.

## D-005 — `cutroom-media://` protocol design (M0)

**Decision:** URL format is `cutroom-media://file/<encodeURIComponent(absPath)>`. The scheme is registered
as `standard, secure, stream, supportFetchAPI, corsEnabled`. Responses carry
`Access-Control-Allow-Origin: *` and support single `Range` requests (206/416).
Only files in the main-process `PathRegistry` allow-list are served (403 otherwise). The userData folder
(cache, autosave) is allowed as a directory. Media files get allowed as the user picks them or opens a project.
**Why CORS:** video frames must be CORS-clean, or uploading them to WebGL (§7.2 compositor) taints the canvas.
The E2E test draws a decoded frame to a canvas and reads its pixels back to guard this.

## D-006 — Content-Security-Policy (M0)

**Decision:** The CSP is injected as a `<meta>` tag by a small Vite plugin. In production it is strict
(`script-src 'self'`). In dev only, it adds `'unsafe-inline'` scripts (React Refresh preamble) and `ws:`
(HMR). `img-src`/`media-src`/`connect-src` allow `cutroom-media:` and `blob:`.

## D-007 — IPC hardening (M0)

**Decision:** Every `ipcMain.handle` goes through `src/main/ipc/handle.ts`, which (1) rejects senders whose
frame URL is not our renderer (dev server URL or the bundled `index.html`) and (2) validates the argument
tuple with a Zod schema. Channel names and the `window.api` type live in `src/shared/types/ipc.ts`.

## D-008 — Tool/library versions (M0)

Electron 45, electron-vite 6 (Vite 8 / Rolldown), React 19, TypeScript 6, Tailwind 4, Zod 4, Vitest 5,
ESLint 10 (flat config), electron-builder 26. `@types/node` is pinned to `^24` because `ffmpeg-static`
pulls in `@types/node@10` transitively, which otherwise breaks peer resolution. npm 11 requires install
scripts to be approved: `ffmpeg-static`, `esbuild` and `electron-winstaller` are listed in `allowScripts`.
Electron downloads its binary lazily on first run.

## D-009 — Typecheck split (M0)

**Decision:** Three tsconfigs are checked separately: `tsconfig.node.json` (main/preload/shared/scripts/unit
tests, Node types only), `tsconfig.web.json` (renderer + shared, DOM types only) and `tsconfig.e2e.json`
(Playwright tests, Node + DOM). The root `tsconfig.json` is an editor-only umbrella. This keeps Node APIs
out of the renderer at the type level, and ESLint `no-restricted-imports` keeps `shared/`, `renderer/core/`
and `renderer/export/` pure (§4.1).

## D-010 — Placeholder icon (M0)

`resources/icon.png`/`icon.ico` is a generated 256×256 placeholder (a stylized timeline). The `.ico` holds a
single 256 px image, not the multi-size icon §13 asks for. Replace it with designed artwork before v1.0.

## D-011 — ffprobe 6.1.1 instead of ffprobe-static (M1)

**Context:** `ffprobe-static` ships ffprobe 4.0.2 (2018), while ffmpeg is 6.1.1.
**Decision:** `scripts/fetch-ffprobe.ts` (run on `postinstall`) downloads `ffprobe-win32-x64.gz` from the
same `eugeneware/ffmpeg-static` release `b6.1.1` that ffmpeg-static uses, checks its SHA-256 and writes
`vendor/ffprobe/ffprobe.exe` (git-ignored). electron-builder copies it to `resources/bin`. `ffprobe-static`
was removed.

## D-012 — Model details the spec left open (M1)

- `ClipBase.transform` is present on every clip (also audio clips) so there is one clip shape; it is only
  used for clips on video tracks.
- `crop.*` values are fractions 0..1 of the source width/height removed from each edge (shown as % in UI).
- `anchorX/Y` are pixel offsets from the clip's centre in its fitted, unscaled space.
- Rotation is degrees clockwise (screen space, y down), matching FFmpeg's `rotate` filter.
- `schemaVersion` starts at 1; `src/shared/schema/migrations.ts` holds step functions n→n+1.

## D-013 — Undo history lives in core/history.ts (M1)

**Decision:** The Immer-patch history is a pure class (`src/renderer/core/history.ts`, unit-tested) owned by
`stores/projectStore.ts` instead of a separate `historyStore.ts`. Gestures use `begin/preview/commit`:
each `preview(cmd)` is applied to the pre-gesture state, so drag commands are "total delta since
pointer-down" and never accumulate rounding error. Limit is 500 entries (spec: ≥ 200).
**Silent changes:** job results (proxy ready), online/offline status and fields stamped by save
(`relativePath`, `modifiedAt`) are applied with `applySilently` — no undo entry, no dirty flag. Runtime
job results are re-applied after undo/redo by the media service (`reconcile`).
Commands are grouped by domain (`core/commands/project.ts`, `media.ts`, `timeline.ts`, …) rather than
one file per command.

## D-014 — Menu accelerators are display-only (M1)

**Decision:** Native menu items show their shortcut but use `registerAccelerator: false`. Keys are handled
by the renderer shortcut system (`shortcuts/keymap.ts`), which uses physical key codes for letters (works
on Greek and other non-Latin layouts) and lets text fields keep Ctrl+C/V/Z/A, Delete and arrows.
Menus, shortcuts, buttons and context menus all dispatch through one action registry (`actions.ts`).

## D-015 — Unsaved-changes and crash recovery flow (M1)

- Closing the window while dirty: main cancels the close and asks the renderer, which shows
  Save / Don't Save / Cancel and then calls `app.confirmClose()`. New/Open/Close project use the same prompt.
- Autosave: the renderer sends the project every `autosaveIntervalSec` (default 120) when it changed
  since the last autosave and has unsaved changes. Main writes
  `%APPDATA%/Cutroom/autosave/<projectId>/<timestamp>.autosave.json` and keeps 10 per project.
- Crash detection: `autosave/session.json` is set to `cleanExit: false` at startup and `true` on
  `will-quit`. Recovery is offered (welcome screen banner) only after an unclean exit, for the newest
  autosave that is newer than its project file's mtime. A restored project opens dirty.

## D-016 — Test hooks (M1)

With `CUTROOM_E2E=1`, main exposes `__cutroomTest` (allow-list a file, queue answers for native file
dialogs). `CUTROOM_USER_DATA` points userData at a temp folder so tests are isolated. The renderer always
exposes `window.__cutroom` (stores, history, actions) for E2E assertions and devtools; it grants nothing the
renderer could not already do.

## D-017 — Media pipeline details (M2)

- **Kind detection:** image extensions → `image` (GIF treated as a still); otherwise a non-cover-art video
  stream → `video`; otherwise audio → `audio`.
- **Proxy rule (PRX-01):** a video needs a proxy unless its container is MP4/M4V/MOV/WebM _and_ its codec is
  H.264/VP8/VP9/AV1 _and_ its pixel format is 4:2:0 8-bit (Chromium cannot decode 4:2:2/4:4:4/10-bit H.264).
  Proxies are 540p (or source height if smaller). PRX-02 (`proxyLargeMedia`) also proxies sources taller
  than 1080p.
- **Thumbnails:** one JPEG sprite per file (10 columns) via `select` + `tile`, frames 1/s, max 200,
  160 px wide, plus a JSON index. Images get a single tile; audio has none.
- **Waveforms:** Float32 [min,max] pairs per 256 samples of 8 kHz mono (≈31 peaks/s), streamed from
  ffmpeg stdout.
- **Cache files** are named `<cacheKey>.{proxy.mp4,thumbs.jpg,thumbs.json,peaks.bin}` in one folder; the key
  is SHA-1 of (lower-cased path, size, mtime). Jobs write to a temp name and rename on success.
- **Offline detection** runs on project open and whenever the window regains focus.
- **Relink** asks for one file, then probes files with the same names in that folder and relinks every other
  offline asset that matches by name and kind, as one undoable command.
- **Explorer drops** use `webUtils.getPathForFile` in the preload (File.path was removed from Electron).

## D-018 — Timeline interaction details (M3)

- Selection always includes linked partners (TL-13); Alt-drag-free unlink is via Clip → Unlink.
- Moving clips between tracks only moves within the same kind (video↔video, audio↔audio); linked
  partners move by the same track delta.
- Split with nothing selected splits every clip under the playhead on unlocked tracks.
- Snap threshold is 8 screen pixels; all edit results are rounded to whole frames (D-012).
- Text clips, transitions and markers editing are deferred (P1); the data model supports them.

## D-019 — Playback clock and sync (M4)

- Clock: `performance.now()` anchors the playhead; all media elements are slaved to it, and a
  video linked to an audio clip follows that audio element's actual position (audio is master,
  spec §7.2). Correction nudges `playbackRate` (video ±25 %, audio ±5 %); offsets > 250 ms seek.
- Drift is measured from element `currentTime` readings, which jitter by a few ms, so the A/V
  acceptance metric is the offset smoothed with an EMA (α = 0.1 per frame, ≈ 160 ms), after a
  600 ms warm-up once an element starts playing.
- Video-track clips are silent; sound comes from audio-track clips (linked pairs) (D-012).
- Reverse and > 4× shuttle are silent; reverse playback seeks every frame (scrub quality).
- Layout model: `world = frameCentre + position + R(rotation)·S(scale)·(local − anchor)`;
  crop is measured on the (flipped) image as seen. Shared with export (`src/shared/render/layout.ts`).

## D-020 — Export graph (M5)

- One `filter_complex` graph for the whole sequence, composited at project resolution, then
  letterboxed (scale + pad) to the output size, so a 9:16 preset never distorts a 16:9 project.
- Keyframes are evaluated at the start of each clip's exported part (the MVP has no keyframe UI).
- Video-track clips are silent; audio comes from audio-track clips (D-012).
- No segmenting fallback yet: the graph is written to a script file, so only ffmpeg's own limits
  apply. Revisit if projects with > 150 clips become slow (spec §7.5 step 4).
- Export always reads original media, never proxies.
