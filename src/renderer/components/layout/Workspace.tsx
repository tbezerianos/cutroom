import { useRef, useState } from 'react';
import { DEFAULT_SETTINGS, type LayoutSettings } from '@shared/types/settings';
import { ui, useUiStore } from '../../stores/uiStore';
import { LibraryPanel } from '../library/LibraryPanel';
import { PreviewPanel } from '../preview/PreviewPanel';
import { InspectorPanel } from '../inspector/InspectorPanel';
import { TimelinePanel } from '../timeline/TimelinePanel';
import { JobsPanel } from '../jobs/JobsPanel';
import { Splitter } from './Splitter';

const MIN = { side: 200, center: 360, timeline: 160, top: 240 };

/** UI-01/UI-02: library | preview | inspector on top, timeline below; sizes persist. */
export function Workspace() {
  const saved = useUiStore((s) => s.settings.layout);
  const showJobs = useUiStore((s) => s.showJobs);
  const [layout, setLayout] = useState<LayoutSettings>(saved);
  const dragBase = useRef<LayoutSettings>(saved);
  const root = useRef<HTMLDivElement>(null);

  // Adopt persisted layout when settings load or "Reset Layout" runs.
  const [lastSaved, setLastSaved] = useState(saved);
  if (saved !== lastSaved) {
    setLastSaved(saved);
    setLayout(saved);
  }

  const clamp = (next: LayoutSettings): LayoutSettings => {
    const w = root.current?.clientWidth ?? 1600;
    const h = root.current?.clientHeight ?? 900;
    const leftWidth = Math.max(MIN.side, Math.min(next.leftWidth, w - next.rightWidth - MIN.center));
    const rightWidth = Math.max(MIN.side, Math.min(next.rightWidth, w - leftWidth - MIN.center));
    const timelineHeight = Math.max(MIN.timeline, Math.min(next.timelineHeight, h - MIN.top));
    return { leftWidth, rightWidth, timelineHeight };
  };

  const applyDrag = (fn: (base: LayoutSettings) => LayoutSettings) => setLayout(clamp(fn(dragBase.current)));
  const end = () => {
    void ui.updateSettings({ layout });
  };
  const begin = () => {
    dragBase.current = layout;
  };

  return (
    <div
      ref={root}
      className="flex h-full min-h-0 flex-col bg-app"
      data-testid="workspace"
      onPointerDownCapture={begin}
    >
      <div className="flex min-h-0 flex-1">
        <div style={{ width: layout.leftWidth }} className="min-w-0 shrink-0">
          <LibraryPanel />
        </div>
        <Splitter
          orientation="vertical"
          label="Resize media library"
          onDrag={(d) => applyDrag((b) => ({ ...b, leftWidth: b.leftWidth + d }))}
          onEnd={end}
        />
        <div className="min-w-0 flex-1">
          <PreviewPanel />
        </div>
        <Splitter
          orientation="vertical"
          label="Resize inspector"
          onDrag={(d) => applyDrag((b) => ({ ...b, rightWidth: b.rightWidth - d }))}
          onEnd={end}
        />
        <div style={{ width: layout.rightWidth }} className="min-w-0 shrink-0">
          {showJobs ? <JobsPanel /> : <InspectorPanel />}
        </div>
      </div>
      <Splitter
        orientation="horizontal"
        label="Resize timeline"
        onDrag={(d) => applyDrag((b) => ({ ...b, timelineHeight: b.timelineHeight - d }))}
        onEnd={end}
      />
      <div style={{ height: layout.timelineHeight }} className="min-h-0 shrink-0">
        <TimelinePanel />
      </div>
    </div>
  );
}

export function resetLayout(): void {
  void ui.updateSettings({ layout: DEFAULT_SETTINGS.layout });
}
