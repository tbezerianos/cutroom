import { Panel } from '../layout/Splitter';

export function JobsPanel() {
  return (
    <Panel title="Background jobs">
      <p className="flex h-full items-center justify-center text-muted">No jobs</p>
    </Panel>
  );
}
