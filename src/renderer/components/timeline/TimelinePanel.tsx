import { useMemo, useState } from 'react';
import { ContextMenu } from 'radix-ui';
import { formatTimecode } from '@shared/time';
import { sequenceDuration } from '../../core/timeline/query';
import { useActiveSequence, useProjectStore } from '../../stores/projectStore';
import { usePlaybackStore } from '../../stores/playbackStore';
import { ui, useUiStore } from '../../stores/uiStore';
import { runAction } from '../../actions';
import { shortcutFor } from '../../shortcuts/keymap';
import { setZoom, timelineView } from '../../services/timelineActions';
import { Panel } from '../layout/Splitter';
import { IconButton } from '../common/ui';
import { menuContent, menuItem } from '../library/LibraryPanel';
import { TimelineCanvas, type MenuTarget } from './TimelineCanvas';
import { TrackHeaders } from './TrackHeaders';
import { HEADER_WIDTH, MAX_PX_PER_SECOND, MIN_PX_PER_SECOND, RULER_HEIGHT, computeRows } from './geometry';

const zoomToSlider = (pps: number) =>
  Math.log(pps / MIN_PX_PER_SECOND) / Math.log(MAX_PX_PER_SECOND / MIN_PX_PER_SECOND);
const sliderToZoom = (v: number) => MIN_PX_PER_SECOND * Math.pow(MAX_PX_PER_SECOND / MIN_PX_PER_SECOND, v);

export function TimelinePanel() {
  const seq = useActiveSequence();
  const fps = useProjectStore((s) => s.project?.settings.fps);
  const tool = useUiStore((s) => s.tool);
  const snapping = useUiStore((s) => s.settings.snapping);
  const pxPerSecond = useUiStore((s) => s.pxPerSecond);
  const scrollX = useUiStore((s) => s.scrollX);
  const scrollY = useUiStore((s) => s.scrollY);
  const time = usePlaybackStore((s) => s.time);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const layout = useMemo(() => (seq ? computeRows(seq) : null), [seq]);

  if (!seq || !layout || !fps) return <Panel title="Timeline">{null}</Panel>;

  const duration = sequenceDuration(seq);
  const contentWidth = Math.max(
    (duration / 1e6) * pxPerSecond + timelineView.width * 0.5,
    timelineView.width,
  );
  const sc = (id: string) => shortcutFor(id);
  const act = (id: string) => () => runAction(id);

  const actions = (
    <>
      <span className="mr-2 font-mono text-[12px] tabular-nums text-fg" data-testid="timeline-timecode">
        {formatTimecode(time, fps)}
      </span>
      <IconButton
        label="Selection tool"
        shortcut={sc('tool.select')}
        active={tool === 'select'}
        onClick={act('tool.select')}
      >
        ➤
      </IconButton>
      <IconButton
        label="Razor tool"
        shortcut={sc('tool.razor')}
        active={tool === 'razor'}
        onClick={act('tool.razor')}
      >
        ✂
      </IconButton>
      <IconButton
        label="Snapping"
        shortcut={sc('seq.toggleSnapping')}
        active={snapping}
        onClick={act('seq.toggleSnapping')}
      >
        🧲
      </IconButton>
      <span className="mx-1 h-4 w-px bg-border" />
      <IconButton label="Add video track" onClick={act('seq.addVideoTrack')}>
        +V
      </IconButton>
      <IconButton label="Add audio track" onClick={act('seq.addAudioTrack')}>
        +A
      </IconButton>
      <span className="mx-1 h-4 w-px bg-border" />
      <IconButton label="Zoom out" shortcut={sc('view.zoomOut')} onClick={act('view.zoomOut')}>
        −
      </IconButton>
      <input
        type="range"
        aria-label="Timeline zoom"
        min={0}
        max={1}
        step={0.001}
        value={zoomToSlider(pxPerSecond)}
        onChange={(e) => setZoom(sliderToZoom(Number(e.currentTarget.value)))}
        className="w-24 accent-[var(--color-accent)]"
      />
      <IconButton label="Zoom in" shortcut={sc('view.zoomIn')} onClick={act('view.zoomIn')}>
        +
      </IconButton>
      <IconButton label="Zoom to fit" shortcut={sc('view.zoomFit')} onClick={act('view.zoomFit')}>
        ⇔
      </IconButton>
    </>
  );

  const item = (label: string, id: string, disabled = false) => (
    <ContextMenu.Item className={menuItem} disabled={disabled} onSelect={act(id)}>
      <span className="flex-1">{label}</span>
      {sc(id) && <span className="ml-4 text-[11px] opacity-60">{sc(id)}</span>}
    </ContextMenu.Item>
  );
  const onClip = menu?.clipId != null;

  return (
    <Panel title="Timeline" actions={actions} testId="timeline">
      <div className="absolute inset-0 flex flex-col">
        <div className="flex min-h-0 flex-1">
          <div className="shrink-0 border-r border-border" style={{ width: HEADER_WIDTH }}>
            <div className="border-b border-border bg-surface-2" style={{ height: RULER_HEIGHT }} />
            <div className="relative" style={{ height: `calc(100% - ${RULER_HEIGHT}px)` }}>
              <TrackHeaders tracks={seq.tracks} rows={layout.rows} scrollY={scrollY} />
            </div>
          </div>
          <div className="relative min-w-0 flex-1">
            <ContextMenu.Root>
              <ContextMenu.Trigger asChild>
                <div className="h-full w-full">
                  <TimelineCanvas
                    rows={layout.rows}
                    contentHeight={layout.contentHeight}
                    onMenuTarget={setMenu}
                  />
                </div>
              </ContextMenu.Trigger>
              <ContextMenu.Portal>
                <ContextMenu.Content className={menuContent} data-testid="timeline-menu">
                  {onClip ? (
                    <>
                      {item('Cut', 'edit.cut')}
                      {item('Copy', 'edit.copy')}
                      {item('Paste', 'edit.paste')}
                      {item('Duplicate', 'edit.duplicate')}
                      <ContextMenu.Separator className="my-1 h-px bg-border" />
                      {item('Split at Playhead', 'clip.split')}
                      {item('Link / Unlink', 'clip.toggleLink')}
                      {item('Detach Audio', 'clip.detachAudio')}
                      {item('Enable / Disable', 'clip.toggleEnabled')}
                      <ContextMenu.Separator className="my-1 h-px bg-border" />
                      {item('Delete', 'edit.delete')}
                      {item('Ripple Delete', 'edit.rippleDelete')}
                    </>
                  ) : (
                    <>
                      {item('Paste', 'edit.paste')}
                      {item('Select All', 'edit.selectAll')}
                      <ContextMenu.Separator className="my-1 h-px bg-border" />
                      {item('Add Video Track', 'seq.addVideoTrack')}
                      {item('Add Audio Track', 'seq.addAudioTrack')}
                    </>
                  )}
                </ContextMenu.Content>
              </ContextMenu.Portal>
            </ContextMenu.Root>
          </div>
        </div>
        <div className="flex h-3 shrink-0 border-t border-border">
          <div className="shrink-0" style={{ width: HEADER_WIDTH }} />
          <div
            className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
            aria-label="Timeline horizontal scroll"
            ref={(el) => {
              if (el && Math.abs(el.scrollLeft - scrollX) > 1) el.scrollLeft = scrollX;
            }}
            onScroll={(e) => {
              const x = e.currentTarget.scrollLeft;
              if (Math.abs(x - ui.get().scrollX) > 1) ui.set({ scrollX: x });
            }}
          >
            <div style={{ width: contentWidth, height: 1 }} />
          </div>
        </div>
      </div>
    </Panel>
  );
}
