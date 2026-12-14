import { useState } from 'react';
import { RESOLUTION_PRESETS, defaultProjectSettings } from '@shared/factories';
import { FRAME_RATES, fpsEquals } from '@shared/time';
import type { ProjectSettings } from '@shared/types/project';
import { Button, Field, Modal, inputClass } from '../common/ui';

const CUSTOM = 'custom';

/** PRJ-01 (new project) and PRJ-08 (change settings later). */
export function ProjectSettingsDialog({
  mode,
  initialName = 'Untitled',
  initial = defaultProjectSettings(),
  onSubmit,
  onClose,
}: {
  mode: 'new' | 'edit';
  initialName?: string;
  initial?: ProjectSettings;
  onSubmit: (name: string, settings: ProjectSettings) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [width, setWidth] = useState(initial.width);
  const [height, setHeight] = useState(initial.height);
  const [fpsIndex, setFpsIndex] = useState(() =>
    Math.max(
      0,
      FRAME_RATES.findIndex((r) => fpsEquals(r.fps, initial.fps)),
    ),
  );
  const [sampleRate, setSampleRate] = useState(initial.sampleRate);
  const [background, setBackground] = useState(initial.backgroundColor);

  const presetIndex = RESOLUTION_PRESETS.findIndex((p) => p.width === width && p.height === height);
  const [custom, setCustom] = useState(presetIndex < 0);
  const valid = name.trim().length > 0 && width >= 16 && height >= 16 && width <= 8192 && height <= 8192;

  const submit = () => {
    if (!valid) return;
    const even = (n: number) => Math.round(n / 2) * 2; // H.264 needs even dimensions
    onSubmit(name.trim(), {
      width: even(width),
      height: even(height),
      fps: { ...FRAME_RATES[fpsIndex]!.fps },
      sampleRate,
      backgroundColor: background,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'new' ? 'New Project' : 'Project Settings'}
      testId="project-settings-dialog"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={!valid} data-testid="project-settings-ok">
            {mode === 'new' ? 'Create' : 'Apply'}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Name">
          <input
            autoFocus
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-testid="project-name"
          />
        </Field>
        <Field label="Resolution">
          <select
            className={inputClass}
            value={custom ? CUSTOM : String(presetIndex)}
            onChange={(e) => {
              if (e.target.value === CUSTOM) {
                setCustom(true);
                return;
              }
              const p = RESOLUTION_PRESETS[Number(e.target.value)]!;
              setCustom(false);
              setWidth(p.width);
              setHeight(p.height);
            }}
          >
            {RESOLUTION_PRESETS.map((p, i) => (
              <option key={p.label} value={i}>
                {p.label}
              </option>
            ))}
            <option value={CUSTOM}>Custom…</option>
          </select>
        </Field>
        {custom && (
          <Field label="Size (px)">
            <div className="flex items-center gap-2">
              <input
                type="number"
                className={inputClass}
                value={width}
                min={16}
                max={8192}
                onChange={(e) => setWidth(Number(e.target.value))}
                aria-label="Width"
              />
              <span className="text-muted">×</span>
              <input
                type="number"
                className={inputClass}
                value={height}
                min={16}
                max={8192}
                onChange={(e) => setHeight(Number(e.target.value))}
                aria-label="Height"
              />
            </div>
          </Field>
        )}
        <Field label="Frame rate">
          <select
            className={inputClass}
            value={fpsIndex}
            onChange={(e) => setFpsIndex(Number(e.target.value))}
          >
            {FRAME_RATES.map((r, i) => (
              <option key={r.label} value={i}>
                {r.label} fps
              </option>
            ))}
          </select>
        </Field>
        <Field label="Sample rate">
          <select
            className={inputClass}
            value={sampleRate}
            onChange={(e) => setSampleRate(Number(e.target.value))}
          >
            <option value={48000}>48 kHz</option>
            <option value={44100}>44.1 kHz</option>
          </select>
        </Field>
        <Field label="Background">
          <input
            type="color"
            className="h-8 w-16 cursor-pointer rounded border border-border bg-app"
            value={background}
            onChange={(e) => setBackground(e.target.value)}
          />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
