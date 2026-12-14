import { ui } from '../../stores/uiStore';
import { Button, Modal } from '../common/ui';

/** Placeholder until M5. */
export function ExportDialog() {
  return (
    <Modal
      open
      title="Export"
      onClose={ui.closeDialog}
      footer={<Button onClick={ui.closeDialog}>Close</Button>}
    >
      <p className="text-muted">Export arrives in M5.</p>
    </Modal>
  );
}
