# Cutroom

A desktop video editor for Windows (Electron + React + FFmpeg). See [docs/SPEC.md](docs/SPEC.md).

## Getting started

```powershell
npm install          # downloads ffmpeg/ffprobe; Electron downloads on first run
npm run fixtures     # generate test media into tests/fixtures/
npm run dev          # run the app with hot reload
```

## Scripts

| Script                            | What it does                        |
| --------------------------------- | ----------------------------------- |
| `npm run dev`                     | Dev mode with HMR                   |
| `npm run typecheck`               | TypeScript (node, web, e2e configs) |
| `npm run lint` / `npm run format` | ESLint / Prettier                   |
| `npm test`                        | Unit tests (Vitest)                 |
| `npm run test:e2e`                | Build + Playwright Electron tests   |
| `npm run build:win`               | NSIS installer in `dist/`           |

## Docs

- [docs/SPEC.md](docs/SPEC.md): the specification (source of truth)
- [docs/DECISIONS.md](docs/DECISIONS.md): decisions made along the way
- [docs/PROGRESS.md](docs/PROGRESS.md): what is built and tested per phase
