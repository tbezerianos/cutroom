import { useRef, useState } from 'react';
import { ContextMenu } from 'radix-ui';
import type { Track } from '@shared/types/project';
import * as cmd from '../../core/commands/timeline';
import { projectActions } from '../../stores/projectStore';
import { menuContent, menuItem } from '../library/LibraryPanel';
import type { Row } from './geometry';

/** Track headers (TL-14): name, mute/solo/hide/lock, height resize, context menu. */
export function TrackHeaders({ tracks, rows, scrollY }: { tracks: Track[]; rows: Row[]; scrollY: number }) {
  return (
    <div className="relative h-full overflow-hidden">
      <div style={{ transform: `translateY(${-scrollY}px)` }}>
        {rows.map((r) => {
          const t = tracks[r.trackIndex];
          return t ? (
            <TrackHeader
              key={t.id}
              track={t}
              row={r}
              canDelete={tracks.filter((x) => x.kind === t.kind).length > 1}
            />
          ) : null;
        })}
      </div>
    </div>
  );
}

function TrackHeader({ track, row, canDelete }: { track: Track; row: Row; canDelete: boolean }) {
  const [editing, setEditing] = useState(false);
  const resize = useRef<{ y: number; h: number } | null>(null);
  const set = (patch: Parameters<typeof cmd.setTrackProps>[1]) =>
    projectActions.execute(cmd.setTrackProps(track.id, patch));

  const toggle = (label: string, key: 'muted' | 'solo' | 'hidden' | 'locked', glyph: string) => (
    <button
      type="button"
      aria-label={`${label} ${track.name}`}
      aria-pressed={track[key]}
      title={label}
      data-testid={`track-${key}`}
      onClick={() => set({ [key]: !track[key] })}
      className={`h-5 w-5 rounded text-[10px] font-semibold ${track[key] ? 'bg-accent text-accent-fg' : 'text-muted hover:bg-surface-2'}`}
    >
      {glyph}
    </button>
  );

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <div
          className="absolute inset-x-0 flex flex-col justify-center gap-1 border-b border-border/60 bg-surface px-2"
          style={{ top: row.y, height: row.height }}
          data-testid="track-header"
          data-track-name={track.name}
        >
          <div className="flex items-center gap-1">
            <span className={`text-[10px] ${track.kind === 'video' ? 'text-sky-400' : 'text-emerald-400'}`}>
              {track.kind === 'video' ? '▣' : '♪'}
            </span>
            {editing ? (
              <input
                autoFocus
                defaultValue={track.name}
                aria-label="Track name"
                className="min-w-0 flex-1 rounded bg-surface-2 px-1 text-[12px] outline-none"
                onBlur={(e) => {
                  setEditing(false);
                  const v = e.currentTarget.value.trim();
                  if (v && v !== track.name) set({ name: v });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') setEditing(false);
                }}
              />
            ) : (
              <span
                className="min-w-0 flex-1 truncate text-[12px]"
                onDoubleClick={() => setEditing(true)}
                title="Double-click to rename"
              >
                {track.name}
              </span>
            )}
          </div>
          {row.height >= 36 && (
            <div className="flex items-center gap-0.5">
              {track.kind === 'video' ? toggle('Hide', 'hidden', 'H') : toggle('Mute', 'muted', 'M')}
              {track.kind === 'audio' && toggle('Solo', 'solo', 'S')}
              {toggle('Lock', 'locked', 'L')}
            </div>
          )}
          <div
            className="absolute inset-x-0 bottom-0 h-1 cursor-row-resize hover:bg-accent/60"
            role="separator"
            aria-label={`Resize ${track.name}`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              resize.current = { y: e.clientY, h: track.height };
              projectActions.begin('Resize Track');
            }}
            onPointerMove={(e) => {
              if (!resize.current) return;
              const h = Math.max(
                28,
                Math.min(200, Math.round(resize.current.h + e.clientY - resize.current.y)),
              );
              projectActions.preview(cmd.setTrackProps(track.id, { height: h }));
            }}
            onPointerUp={() => {
              if (!resize.current) return;
              resize.current = null;
              projectActions.commitTransaction();
            }}
          />
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={menuContent}>
          <ContextMenu.Item className={menuItem} onSelect={() => setEditing(true)}>
            Rename
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItem}
            onSelect={() => projectActions.execute(cmd.moveTrack(track.id, 1))}
          >
            Move Up
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItem}
            onSelect={() => projectActions.execute(cmd.moveTrack(track.id, -1))}
          >
            Move Down
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItem}
            onSelect={() => projectActions.execute(cmd.closeGaps(track.id))}
          >
            Close Gaps
          </ContextMenu.Item>
          <ContextMenu.Separator className="my-1 h-px bg-border" />
          <ContextMenu.Item
            className={menuItem}
            disabled={!canDelete}
            onSelect={() => projectActions.execute(cmd.removeTrack(track.id))}
          >
            Delete Track
          </ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
