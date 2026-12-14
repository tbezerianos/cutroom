import { useEffect, useRef, useState } from 'react';
import { formatTimecode } from '@shared/time';
import { sequenceDuration } from '../../core/timeline/query';
import { useActiveSequence, useProjectStore } from '../../stores/projectStore';
import { usePlaybackStore } from '../../stores/playbackStore';
import { runAction } from '../../actions';
import { shortcutFor } from '../../shortcuts/keymap';
import { playbackEngine } from '../../playback/PlaybackEngine';
import { Panel } from '../layout/Splitter';
import { IconButton } from '../common/ui';

type Quality = 1 | 0.5 | 0.25;

/** Program monitor (PRV-01…06, PRV-10). */
export function PreviewPanel() {
  const settings = useProjectStore((s) => s.project?.settings);
  const seq = useActiveSequence();
  const time = usePlaybackStore((s) => s.time);
  const playing = usePlaybackStore((s) => s.playing);
  const rate = usePlaybackStore((s) => s.rate);
  const dropped = usePlaybackStore((s) => s.droppedFrames);
  const [quality, setQuality] = useState<Quality>(1);
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    playbackEngine.attachCanvas(canvasRef.current);
    return () => playbackEngine.attachCanvas(null);
  }, []);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = settings?.width ?? 1920;
  const H = settings?.height ?? 1080;
  const scale = Math.min((box.w - 16) / W, (box.h - 16) / H);
  const cssW = Math.max(1, Math.floor(W * Math.max(scale, 0)));
  const cssH = Math.max(1, Math.floor(H * Math.max(scale, 0)));
  const dpr = window.devicePixelRatio || 1;
  const backW = Math.max(2, Math.min(W, Math.round(cssW * dpr)) * quality);
  const backH = Math.max(2, Math.round((backW * H) / W));

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    if (c.width !== Math.round(backW) || c.height !== backH) {
      c.width = Math.round(backW);
      c.height = backH;
      playbackEngine.invalidate();
    }
  }, [backW, backH]);

  const duration = seq ? sequenceDuration(seq) : 0;
  const fps = settings?.fps ?? { num: 30, den: 1 };
  const sc = (id: string) => shortcutFor(id);
  const act = (id: string) => () => runAction(id);

  const actions = (
    <>
      {dropped > 0 && (
        <span
          className="mr-2 text-[11px] text-amber-400"
          title="Dropped frames during playback"
          data-testid="dropped-frames"
        >
          {dropped} dropped
        </span>
      )}
      <select
        aria-label="Preview resolution"
        className="h-6 rounded bg-surface-2 px-1 text-[11px]"
        value={quality}
        onChange={(e) => {
          setQuality(Number(e.currentTarget.value) as Quality);
          playbackEngine.invalidate();
        }}
      >
        <option value={1}>Full</option>
        <option value={0.5}>1/2</option>
        <option value={0.25}>1/4</option>
      </select>
      <IconButton
        label="Full screen preview"
        onClick={() => void areaRef.current?.parentElement?.requestFullscreen()}
      >
        ⛶
      </IconButton>
    </>
  );

  return (
    <Panel title="Program" actions={actions} testId="preview">
      <div className="flex h-full flex-col bg-black/40">
        <div ref={areaRef} className="relative flex min-h-0 flex-1 items-center justify-center">
          <canvas
            ref={canvasRef}
            data-testid="preview-canvas"
            aria-label="Program monitor"
            style={{ width: cssW, height: cssH }}
            className="bg-black shadow-lg"
            onDoubleClick={() => void areaRef.current?.parentElement?.requestFullscreen()}
          />
        </div>
        <div className="flex h-10 shrink-0 items-center gap-1 border-t border-border px-2">
          <span className="w-28 font-mono text-[12px] tabular-nums" data-testid="preview-timecode">
            {formatTimecode(time, fps)}
          </span>
          <div className="mx-auto flex items-center gap-1">
            <IconButton label="Go to start" shortcut={sc('play.start')} onClick={act('play.start')}>
              ⏮
            </IconButton>
            <IconButton
              label="Previous frame"
              shortcut={sc('play.prevFrame')}
              onClick={act('play.prevFrame')}
            >
              ◀|
            </IconButton>
            <IconButton
              label={playing ? 'Pause' : 'Play'}
              shortcut={sc('play.toggle')}
              onClick={act('play.toggle')}
              data-testid="play-toggle"
              className="w-9 text-[15px]"
            >
              {playing ? '❚❚' : '▶'}
            </IconButton>
            <IconButton label="Next frame" shortcut={sc('play.nextFrame')} onClick={act('play.nextFrame')}>
              |▶
            </IconButton>
            <IconButton label="Go to end" shortcut={sc('play.end')} onClick={act('play.end')}>
              ⏭
            </IconButton>
            {playing && rate !== 1 && <span className="ml-1 text-[11px] text-accent">{rate}×</span>}
          </div>
          <span
            className="w-28 text-right font-mono text-[12px] tabular-nums text-muted"
            data-testid="preview-duration"
          >
            {formatTimecode(duration, fps)}
          </span>
        </div>
      </div>
    </Panel>
  );
}
