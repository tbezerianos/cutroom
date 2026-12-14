import { useMemo, useState, type DragEvent } from 'react';
import { ContextMenu } from 'radix-ui';
import { formatDuration } from '@shared/time';
import { displaySize } from '@shared/mediaInfo';
import type { MediaAsset, MediaKind } from '@shared/types/project';
import type { DerivedMedia } from '@shared/types/media';
import { removeMedia } from '../../core/commands/media';
import { projectActions, useProjectStore } from '../../stores/projectStore';
import { ui, useUiStore } from '../../stores/uiStore';
import { importDroppedFiles, importViaDialog, relinkAsset, useMediaCache } from '../../services/mediaService';
import { Panel } from '../layout/Splitter';
import { IconButton, inputClass } from '../common/ui';
import { MEDIA_DRAG_TYPE, currentMediaDrag } from '../timeline/dragTypes';

type Filter = 'all' | MediaKind;

/** MED-04/05/06/08: media library with grid + list views, hover-scrub, search, offline badges. */
export function LibraryPanel() {
  const media = useProjectStore((s) => s.project?.media);
  const view = useUiStore((s) => s.settings.libraryView);
  const selected = useUiStore((s) => s.selectedMediaIds);
  const derived = useMediaCache((s) => s.derived);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [dropping, setDropping] = useState(false);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.values(media ?? {})
      .filter((m) => (filter === 'all' || m.kind === filter) && (!q || m.name.toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [media, query, filter]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDropping(false);
    if (e.dataTransfer.files.length > 0) void importDroppedFiles(e.dataTransfer.files);
  };

  const select = (id: string, e: React.MouseEvent) => {
    if (e.ctrlKey) {
      ui.set({
        selectedMediaIds: selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id],
      });
    } else if (!selected.includes(id) || selected.length > 1) {
      ui.set({ selectedMediaIds: [id] });
    }
  };

  const total = Object.keys(media ?? {}).length;

  return (
    <Panel
      title="Media"
      testId="library"
      actions={
        <>
          <IconButton
            label="Grid view"
            active={view === 'grid'}
            onClick={() => void ui.updateSettings({ libraryView: 'grid' })}
          >
            ▦
          </IconButton>
          <IconButton
            label="List view"
            active={view === 'list'}
            onClick={() => void ui.updateSettings({ libraryView: 'list' })}
          >
            ☰
          </IconButton>
          <IconButton
            label="Import media"
            shortcut="Ctrl+I"
            onClick={() => void importViaDialog()}
            data-testid="library-import"
          >
            ＋
          </IconButton>
        </>
      }
    >
      <div
        className={`flex h-full flex-col ${dropping ? 'outline-2 -outline-offset-2 outline-accent outline-dashed' : ''}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            setDropping(true);
          }
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={onDrop}
        data-testid="library-dropzone"
      >
        {total > 0 && (
          <div className="flex shrink-0 gap-1.5 border-b border-border p-2">
            <input
              className={`${inputClass} h-7 flex-1 text-[12px]`}
              placeholder="Search"
              aria-label="Search media"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              className={`${inputClass} h-7 w-[88px] text-[12px]`}
              aria-label="Filter by type"
              value={filter}
              onChange={(e) => setFilter(e.target.value as Filter)}
            >
              <option value="all">All</option>
              <option value="video">Video</option>
              <option value="audio">Audio</option>
              <option value="image">Images</option>
            </select>
          </div>
        )}
        <div
          className="min-h-0 flex-1 overflow-auto"
          onClick={(e) => e.target === e.currentTarget && ui.set({ selectedMediaIds: [] })}
        >
          {total === 0 ? (
            <button
              type="button"
              onClick={() => void importViaDialog()}
              className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted hover:text-fg"
            >
              <span className="text-3xl">⇪</span>
              <span>Drag files here to import</span>
              <span className="text-[11px]">or click to browse (Ctrl+I)</span>
            </button>
          ) : items.length === 0 ? (
            <p className="p-4 text-center text-muted">No matches</p>
          ) : view === 'grid' ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2 p-2">
              {items.map((m) => (
                <MediaContextMenu key={m.id} asset={m}>
                  <GridItem
                    asset={m}
                    derived={derived[m.cacheKey]}
                    selected={selected.includes(m.id)}
                    onPick={select}
                  />
                </MediaContextMenu>
              ))}
            </div>
          ) : (
            <table className="w-full text-[12px]">
              <thead className="sticky top-0 bg-surface text-left text-muted">
                <tr>
                  <th className="px-2 py-1 font-normal">Name</th>
                  <th className="px-2 py-1 font-normal">Duration</th>
                  <th className="px-2 py-1 font-normal">Size</th>
                  <th className="px-2 py-1 font-normal">FPS</th>
                  <th className="px-2 py-1 font-normal">Codec</th>
                </tr>
              </thead>
              <tbody>
                {items.map((m) => (
                  <MediaContextMenu key={m.id} asset={m}>
                    <ListRow asset={m} selected={selected.includes(m.id)} onPick={select} />
                  </MediaContextMenu>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Panel>
  );
}

function startDrag(e: DragEvent, asset: MediaAsset) {
  const sel = ui.get().selectedMediaIds;
  const ids = sel.includes(asset.id) ? sel : [asset.id];
  currentMediaDrag.ids = ids;
  e.dataTransfer.setData(MEDIA_DRAG_TYPE, JSON.stringify(ids));
  e.dataTransfer.effectAllowed = 'copy';
}

const kindIcon: Record<MediaKind, string> = { video: '🎞', audio: '♪', image: '🖼' };

function Badges({ asset }: { asset: MediaAsset }) {
  return (
    <>
      {asset.status === 'offline' && (
        <span
          className="rounded bg-danger px-1 text-[10px] font-semibold text-white"
          data-testid="offline-badge"
          title="File is missing. Right-click → Relink."
        >
          OFFLINE
        </span>
      )}
      {asset.status === 'online' && asset.proxyStatus === 'pending' && (
        <span className="rounded bg-surface-2 px-1 text-[10px] text-muted" data-testid="proxy-pending">
          proxy…
        </span>
      )}
      {asset.proxyStatus === 'ready' && (
        <span className="rounded bg-surface-2 px-1 text-[10px] text-success" data-testid="proxy-ready">
          proxy
        </span>
      )}
      {asset.proxyStatus === 'failed' && (
        <span className="rounded bg-danger/80 px-1 text-[10px] text-white" title="Proxy generation failed">
          proxy ✕
        </span>
      )}
    </>
  );
}

function GridItem({
  asset,
  derived,
  selected,
  onPick,
  ...rest
}: {
  asset: MediaAsset;
  derived: DerivedMedia | undefined;
  selected: boolean;
  onPick: (id: string, e: React.MouseEvent) => void;
} & React.HTMLAttributes<HTMLDivElement>) {
  const [scrub, setScrub] = useState<number | null>(null);
  const thumbs = derived?.thumbnails;
  const frame = thumbs ? Math.min(thumbs.index.count - 1, scrub ?? Math.min(1, thumbs.index.count - 1)) : 0;
  const aspect = asset.video ? displaySize(asset.video) : null;

  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      data-testid="media-item"
      data-media-name={asset.name}
      onDragStart={(e) => startDrag(e, asset)}
      onMouseDown={(e) => (e.button === 0 || e.button === 2) && onPick(asset.id, e)}
      {...rest}
      className={`group cursor-default overflow-hidden rounded border ${selected ? 'border-accent' : 'border-transparent hover:border-border'}`}
      title={asset.path}
    >
      <div
        className="relative aspect-video overflow-hidden bg-app"
        onMouseMove={(e) => {
          if (!thumbs || thumbs.index.count < 2) return;
          const r = e.currentTarget.getBoundingClientRect();
          setScrub(Math.floor(((e.clientX - r.left) / r.width) * thumbs.index.count));
        }}
        onMouseLeave={() => setScrub(null)}
      >
        {thumbs ? (
          <SpriteFrame derived={thumbs} frame={frame} />
        ) : (
          <div className="flex h-full items-center justify-center text-2xl text-muted">
            {kindIcon[asset.kind]}
          </div>
        )}
        <div className="absolute left-1 top-1 flex gap-1">
          <Badges asset={asset} />
        </div>
        {asset.kind !== 'image' && (
          <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 font-mono text-[10px]">
            {formatDuration(asset.durationUs)}
          </span>
        )}
        {asset.status === 'offline' && <div className="absolute inset-0 bg-danger/20" />}
      </div>
      <div className="flex items-center gap-1 px-1 py-1 text-[11px]">
        <span className="text-muted">{kindIcon[asset.kind]}</span>
        <span className={`truncate ${asset.status === 'offline' ? 'text-danger' : ''}`}>{asset.name}</span>
        {aspect && <span className="ml-auto shrink-0 text-[10px] text-muted">{aspect.height}p</span>}
      </div>
    </div>
  );
}

/** Shows one tile of a thumbnail sprite sheet, scaled to fill its box. */
export function SpriteFrame({
  derived,
  frame,
}: {
  derived: NonNullable<DerivedMedia['thumbnails']>;
  frame: number;
}) {
  const { index, url } = derived;
  const col = frame % index.cols;
  const row = Math.floor(frame / index.cols);
  return (
    <div
      className="h-full w-full bg-no-repeat"
      style={{
        backgroundImage: `url("${url}")`,
        backgroundSize: `${index.cols * 100}% ${index.rows * 100}%`,
        backgroundPosition: `${index.cols > 1 ? (col / (index.cols - 1)) * 100 : 0}% ${index.rows > 1 ? (row / (index.rows - 1)) * 100 : 0}%`,
      }}
    />
  );
}

function ListRow({
  asset,
  selected,
  onPick,
  ...rest
}: {
  asset: MediaAsset;
  selected: boolean;
  onPick: (id: string, e: React.MouseEvent) => void;
} & React.HTMLAttributes<HTMLTableRowElement>) {
  const size = asset.video ? displaySize(asset.video) : null;
  return (
    <tr
      draggable
      data-testid="media-item"
      data-media-name={asset.name}
      onDragStart={(e) => startDrag(e, asset)}
      onMouseDown={(e) => (e.button === 0 || e.button === 2) && onPick(asset.id, e)}
      {...rest}
      className={`border-b border-border/40 ${selected ? 'bg-accent/15' : 'hover:bg-surface-2'}`}
      title={asset.path}
    >
      <td className="max-w-[160px] px-2 py-1">
        <div className="flex items-center gap-1">
          <span className="text-muted">{kindIcon[asset.kind]}</span>
          <span className={`truncate ${asset.status === 'offline' ? 'text-danger' : ''}`}>{asset.name}</span>
          <Badges asset={asset} />
        </div>
      </td>
      <td className="px-2 py-1 font-mono">
        {asset.kind === 'image' ? '—' : formatDuration(asset.durationUs)}
      </td>
      <td className="px-2 py-1">{size ? `${size.width}×${size.height}` : '—'}</td>
      <td className="px-2 py-1">
        {asset.video && asset.kind === 'video' ? (asset.video.fps.num / asset.video.fps.den).toFixed(2) : '—'}
      </td>
      <td className="px-2 py-1">{[asset.video?.codec, asset.audio?.codec].filter(Boolean).join(' / ')}</td>
    </tr>
  );
}

export const menuItem =
  'flex cursor-default select-none items-center rounded px-2 py-1.5 text-[12px] outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-fg data-[disabled]:opacity-40';
export const menuContent = 'z-50 min-w-[180px] rounded-md border border-border bg-surface-2 p-1 shadow-xl';

/** EDT-03: right-click menu on library items. */
function MediaContextMenu({ asset, children }: { asset: MediaAsset; children: React.ReactNode }) {
  const ids = () => {
    const sel = ui.get().selectedMediaIds;
    return sel.includes(asset.id) ? sel : [asset.id];
  };
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={menuContent}>
          <ContextMenu.Item
            className={menuItem}
            onSelect={() => void relinkAsset(asset.id)}
            data-testid="menu-relink"
          >
            {asset.status === 'offline' ? 'Relink…' : 'Replace File…'}
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItem}
            disabled={asset.status === 'offline'}
            onSelect={() => void window.api.app.showItemInFolder(asset.path)}
          >
            Show in Explorer
          </ContextMenu.Item>
          <ContextMenu.Separator className="my-1 h-px bg-border" />
          <ContextMenu.Item
            className={menuItem}
            onSelect={() => {
              projectActions.execute(removeMedia(ids()));
              ui.set({ selectedMediaIds: [] });
            }}
          >
            Remove from Project
          </ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
