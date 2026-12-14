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
