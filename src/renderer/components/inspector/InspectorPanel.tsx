import { useRef, type ReactNode } from 'react';
import { formatDuration } from '@shared/time';
import type { Clip, FitMode, ID } from '@shared/types/project';
import type { Command } from '../../core/commands/Command';
import * as cmd from '../../core/commands/timeline';
import { findClip } from '../../core/timeline/query';
import { projectActions, useActiveSequence } from '../../stores/projectStore';
import { useUiStore } from '../../stores/uiStore';
import { Panel } from '../layout/Splitter';
import { inputClass } from '../common/ui';

/** Inspector (INS-01…06, INS-09): non-keyframed clip properties. Edits apply to the selection. */
export function InspectorPanel() {
  const seq = useActiveSequence();
  const selected = useUiStore((s) => s.selectedClipIds);
  const inspectedId = useUiStore((s) => s.inspectedClipId);

  const found = seq
    ? selected.map((id) => findClip(seq, id)).filter((x) => x !== null && x !== undefined)
    : [];
  if (!seq || found.length === 0) {
    return (
      <Panel title="Inspector" testId="inspector">
        <p className="flex h-full items-center justify-center px-6 text-center text-muted">
          Select a clip to see its properties
        </p>
      </Panel>
    );
  }
  const visual = found.filter((f) => f.track.kind === 'video');
  const audible = found.filter((f) => f.clip.audio);
  const primary =
    found.find((f) => f.clip.id === inspectedId && f.track.kind === 'video') ?? visual[0] ?? found[0]!;
  const audioPrimary =
    audible.find((f) => f.clip.linkGroupId && f.clip.linkGroupId === primary.clip.linkGroupId) ?? audible[0];
  const vIds = visual.map((f) => f.clip.id);
  const aIds = audible.map((f) => f.clip.id);
  const c = primary.clip;
  const count = new Set(found.map((f) => f.clip.linkGroupId ?? f.clip.id)).size;

  return (
    <Panel title="Inspector" testId="inspector">
      <div className="h-full overflow-y-auto pb-6 text-[12px]">
        <div className="border-b border-border px-3 py-2">
          <div className="truncate font-medium" data-testid="inspector-name">
            {count > 1 ? `${count} clips selected` : c.name}
          </div>
          <div className="text-[11px] text-muted">
            {primary.track.name} · {formatDuration(c.duration)}
          </div>
        </div>

        {visual.length > 0 && <VideoSections clip={primary.clip} ids={vIds} />}
        {audioPrimary && <AudioSection clip={audioPrimary.clip} ids={aIds} />}
      </div>
    </Panel>
  );
}

function VideoSections({ clip, ids }: { clip: Clip; ids: ID[] }) {
  const t = clip.transform;
  const set = (key: cmd.TransformKey) => (v: number) => cmd.setTransformValue(ids, key, v);
  return (
    <>
      <Section title="Transform" onReset={() => projectActions.execute(cmd.resetClipGroup(ids, 'transform'))}>
        {clip.type === 'media' && (
          <Row label="Fit">
            <select
              aria-label="Fit mode"
              data-testid="fit-mode"
              className={`${inputClass} h-7`}
              value={clip.fitMode}
              onChange={(e) => projectActions.execute(cmd.setFitMode(ids, e.currentTarget.value as FitMode))}
            >
              <option value="fit">Fit (letterbox)</option>
              <option value="fill">Fill (crop)</option>
              <option value="stretch">Stretch</option>
            </select>
          </Row>
        )}
        <Slider
          label="Position X"
          testId="pos-x"
          value={t.positionX.value}
          min={-4000}
          max={4000}
          step={1}
          unit="px"
          make={set('positionX')}
        />
        <Slider
          label="Position Y"
          testId="pos-y"
          value={t.positionY.value}
          min={-4000}
          max={4000}
          step={1}
          unit="px"
          make={set('positionY')}
        />
        <Slider
          label={t.uniformScale ? 'Scale' : 'Scale X'}
          testId="scale"
          value={t.scaleX.value * 100}
          min={0}
          max={500}
          step={1}
          unit="%"
          make={(v) => cmd.setTransformValue(ids, 'scaleX', v / 100)}
        />
        {!t.uniformScale && (
          <Slider
            label="Scale Y"
            testId="scale-y"
            value={t.scaleY.value * 100}
            min={0}
            max={500}
            step={1}
            unit="%"
            make={(v) => cmd.setTransformValue(ids, 'scaleY', v / 100)}
          />
        )}
        <Row label="">
          <label className="flex items-center gap-1.5 text-muted">
            <input
              type="checkbox"
              checked={t.uniformScale}
              onChange={(e) =>
                projectActions.execute(cmd.setTransformFlags(ids, { uniformScale: e.currentTarget.checked }))
              }
            />
            Uniform scale
          </label>
        </Row>
        <Slider
          label="Rotation"
          testId="rotation"
          value={t.rotation.value}
          min={-360}
          max={360}
          step={0.1}
          unit="°"
          make={set('rotation')}
        />
        <Slider
          label="Anchor X"
          value={t.anchorX.value}
          min={-4000}
          max={4000}
          step={1}
          unit="px"
          make={set('anchorX')}
        />
        <Slider
          label="Anchor Y"
          value={t.anchorY.value}
          min={-4000}
          max={4000}
          step={1}
          unit="px"
          make={set('anchorY')}
        />
        <Slider
          label="Opacity"
          testId="opacity"
          value={t.opacity.value * 100}
          min={0}
          max={100}
          step={1}
          unit="%"
          make={(v) => cmd.setTransformValue(ids, 'opacity', v / 100)}
        />
        <Row label="Flip">
          <div className="flex gap-3 text-muted">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={t.flipH}
                onChange={(e) =>
                  projectActions.execute(cmd.setTransformFlags(ids, { flipH: e.currentTarget.checked }))
                }
              />
              Horizontal
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={t.flipV}
                onChange={(e) =>
                  projectActions.execute(cmd.setTransformFlags(ids, { flipV: e.currentTarget.checked }))
                }
              />
              Vertical
            </label>
          </div>
        </Row>
      </Section>
      <Section title="Crop" onReset={() => projectActions.execute(cmd.resetClipGroup(ids, 'crop'))}>
        {(['left', 'right', 'top', 'bottom'] as const).map((edge) => (
          <Slider
            key={edge}
            label={edge[0]!.toUpperCase() + edge.slice(1)}
            value={t.crop[edge].value * 100}
            min={0}
            max={100}
            step={0.5}
            unit="%"
            make={(v) => cmd.setCrop(ids, edge, v / 100)}
          />
        ))}
      </Section>
    </>
  );
}

function AudioSection({ clip, ids }: { clip: Clip; ids: ID[] }) {
  const a = clip.audio!;
  return (
    <Section title="Audio" onReset={() => projectActions.execute(cmd.resetClipGroup(ids, 'audio'))}>
      <Slider
        label="Volume"
        testId="volume"
        value={a.volumeDb.value}
        min={-60}
        max={12}
        step={0.1}
        unit="dB"
        format={(v) => (v <= -60 ? '-∞' : v.toFixed(1))}
        make={(v) => cmd.setClipAudio(ids, { volumeDb: v })}
      />
      <Slider
        label="Pan"
        testId="pan"
        value={a.pan.value * 100}
        min={-100}
        max={100}
        step={1}
        unit=""
        make={(v) => cmd.setClipAudio(ids, { pan: v / 100 })}
      />
      <Row label="">
        <label className="flex items-center gap-1.5 text-muted">
          <input
            type="checkbox"
            data-testid="clip-mute"
            checked={a.muted}
            onChange={(e) =>
              projectActions.execute(cmd.setClipAudio(ids, { muted: e.currentTarget.checked }))
            }
          />
          Mute clip
        </label>
      </Row>
    </Section>
  );
}

function Section({ title, onReset, children }: { title: string; onReset: () => void; children: ReactNode }) {
  return (
    <section className="border-b border-border px-3 py-2" aria-label={title}>
      <header className="mb-1.5 flex items-center">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">{title}</h3>
        <button
          type="button"
          className="ml-auto rounded px-1.5 text-[11px] text-muted hover:bg-surface-2 hover:text-fg"
          onClick={onReset}
          aria-label={`Reset ${title}`}
          title={`Reset ${title}`}
        >
          ↺ Reset
        </button>
      </header>
      <div className="flex flex-col gap-1">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <span className="w-20 shrink-0 text-muted">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Slider + numeric field. A slider drag is one undo step (transaction); typing commits on Enter/blur. */
function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  make,
  format,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  make: (v: number) => Command;
  format?: (v: number) => string;
  testId?: string;
}) {
  const dragging = useRef(false);
  const shown = format ? format(value) : String(Math.round(value * 100) / 100);
  const apply = (v: number) => {
    if (!Number.isFinite(v)) return;
    if (dragging.current) projectActions.preview(make(v));
    else projectActions.execute(make(v));
  };
  return (
    <Row label={label}>
      <div className="flex items-center gap-2">
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={Math.min(max, Math.max(min, value))}
          className="min-w-0 flex-1 accent-[var(--color-accent)]"
          onPointerDown={() => {
            dragging.current = true;
            projectActions.begin(`Change ${label}`);
          }}
          onPointerUp={() => {
            if (!dragging.current) return;
            dragging.current = false;
            projectActions.commitTransaction();
          }}
          onChange={(e) => apply(Number(e.currentTarget.value))}
        />
        <input
          key={shown}
          aria-label={`${label} value`}
          data-testid={testId}
          defaultValue={shown}
          className="h-6 w-16 flex-none rounded border border-border bg-app px-1 text-right text-[12px] tabular-nums text-fg outline-none focus:border-accent"
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.currentTarget.value = shown;
              e.currentTarget.blur();
            }
          }}
          onBlur={(e) => {
            const raw = e.currentTarget.value.trim();
            if (raw === shown) return;
            const v = raw === '-∞' ? min : Number(raw);
            if (Number.isFinite(v)) projectActions.execute(make(Math.min(max, Math.max(min, v))));
            else e.currentTarget.value = shown;
          }}
        />
        <span className="w-5 text-[11px] text-muted">{unit}</span>
      </div>
    </Row>
  );
}
