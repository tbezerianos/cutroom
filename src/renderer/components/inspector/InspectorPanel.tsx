import { Panel } from '../layout/Splitter';

export function InspectorPanel() {
  return (
    <Panel title="Inspector">
      <p className="flex h-full items-center justify-center text-muted">
        Select a clip to see its properties
      </p>
    </Panel>
  );
}
