import { randomBytes } from 'node:crypto';
import { unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { showSave } from '../dialogs';
import { z } from 'zod';
import { IPC } from '@shared/types/ipc';
import type { JobSpec } from '../jobs/JobQueue';
import { runFfmpeg } from '../media/ffmpeg';
import { EncoderDetection } from '../services/EncoderDetection';
import type { MainContext } from '../context';
import { log } from '../logging';
import { handle } from './handle';

const pathSchema = z.string().min(1).max(32_767);

const requestSchema = z.object({
  label: z.string().max(500),
  args: z.array(z.string().max(1_000_000)).min(1).max(100_000),
  outputPath: pathSchema,
  inputs: z.array(pathSchema).max(10_000),
  durationUs: z.number().nonnegative(),
});

export function exportJob(ctx: MainContext, req: z.infer<typeof requestSchema>): JobSpec {
  return {
    kind: 'export',
    label: req.label,
    pool: 'export',
    outputPath: req.outputPath,
    async run({ signal, onProgress }) {
      const t0 = Date.now();
      // Long graphs would exceed the Windows command-line limit: pass the graph as a script file.
      const args = [...req.args];
      const fc = args.indexOf('-filter_complex');
      let script: string | null = null;
      if (fc >= 0 && args[fc + 1] !== undefined) {
        script = join(ctx.tempDir, `graph-${randomBytes(6).toString('hex')}.txt`);
        await writeFile(script, args[fc + 1]!, 'utf8');
        args.splice(fc, 2, '-filter_complex_script', script);
      }
      try {
        await runFfmpeg(ctx.binaries.ffmpeg, ['-y', '-loglevel', 'error', ...args], {
          signal,
          durationUs: req.durationUs,
          onProgress,
        });
      } finally {
        if (script) await unlink(script).catch(() => undefined);
      }
      log.info(`[export] ${req.outputPath} done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    },
    // EXP-06: a cancelled or failed export deletes the partial file.
    cleanup: () => unlink(req.outputPath).catch(() => undefined),
  };
}

export function registerExportIpc(ctx: MainContext): void {
  const encoders = new EncoderDetection(ctx.binaries.ffmpeg);
  // Warm the cache at startup so the export dialog opens instantly (EXP-07 "detect at startup").
  setTimeout(() => void encoders.detect(), 3000);

  handle(IPC.exportDetectEncoders, z.tuple([]), () => encoders.detect());

  handle(
    IPC.exportShowSaveDialog,
    z.tuple([z.string().max(255), z.string().regex(/^[a-z0-9]{1,8}$/)]),
    async (name, ext) => {
      const safe = name.replace(/[<>:"/\\|?*]/g, '_') || 'Export';
      const dir = ctx.settings.get().lastExportDir;
      const chosen = await showSave(ctx.getWindow(), {
        title: 'Export',
        defaultPath: dir ? join(dir, `${safe}.${ext}`) : `${safe}.${ext}`,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      });
      if (!chosen) return null;
      const file = extname(chosen).toLowerCase() === `.${ext}` ? chosen : `${chosen}.${ext}`;
      ctx.allowedOutputs.add(file.toLowerCase());
      ctx.settings.set({ lastExportDir: dirname(file) });
      return file;
    },
  );

  handle(IPC.exportStart, z.tuple([requestSchema]), (req) => {
    if (!ctx.allowedOutputs.has(req.outputPath.toLowerCase())) {
      throw new Error('Output path was not chosen in the export dialog');
    }
    if (req.args.at(-1) !== req.outputPath) throw new Error('Output path must be the last argument');
    for (const input of req.inputs) {
      if (!ctx.paths.isAllowed(input)) throw new Error(`Input not allowed: ${basename(input)}`);
    }
    const info = ctx.jobs.enqueue(exportJob(ctx, req));
    return info.id;
  });

  handle(
    IPC.exportWriteTempPng,
    z.tuple([z.string().startsWith('data:image/png;base64,').max(64_000_000)]),
    async (dataUrl) => {
      const file = join(ctx.tempDir, `${randomBytes(8).toString('hex')}.png`);
      await writeFile(file, Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64'));
      return file;
    },
  );
}
