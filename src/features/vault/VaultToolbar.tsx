import { Plus, Download, Upload, Wand2, Lock } from "lucide-react";
import { Button } from "../../components/ui/Button";
import {
  Toolbar,
  ToolbarDivider,
  ToolbarSpacer,
} from "../../components/ui/Toolbar";
import { useAppStore } from "../../store/useAppStore";

/**
 * Vault action toolbar. Present in the layout now; actions that need backend
 * work (create/import/export) are disabled with a hint. Generator and Lock are
 * navigation/state only, so they work today.
 */
export function VaultToolbar() {
  const setSection = useAppStore((s) => s.setSection);
  const lock = useAppStore((s) => s.lock);

  return (
    <Toolbar>
      <Button variant="primary" icon={<Plus size={15} />} disabled>
        New Entry
      </Button>
      <Button variant="ghost" size="sm" icon={<Upload size={15} />} disabled>
        Import
      </Button>
      <Button variant="ghost" size="sm" icon={<Download size={15} />} disabled>
        Export
      </Button>
      <ToolbarDivider />
      <Button
        variant="ghost"
        size="sm"
        icon={<Wand2 size={15} />}
        onClick={() => setSection("generator")}
      >
        Generator
      </Button>
      <ToolbarSpacer />
      <Button variant="ghost" size="sm" icon={<Lock size={15} />} onClick={lock}>
        Lock
      </Button>
    </Toolbar>
  );
}
