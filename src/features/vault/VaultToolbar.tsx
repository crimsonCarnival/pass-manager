import { Plus, Download, Upload, Wand2, Lock } from "lucide-react";
import { Button } from "../../components/ui/Button";
import {
  Toolbar,
  ToolbarDivider,
  ToolbarSpacer,
} from "../../components/ui/Toolbar";
import { useAppStore } from "../../store/useAppStore";

interface VaultToolbarProps {
  onNewEntry: () => void;
}

/**
 * Vault action toolbar. New Entry, Generator and Lock are functional; Import
 * and Export need file-handling work that's out of scope for this slice.
 */
export function VaultToolbar({ onNewEntry }: VaultToolbarProps) {
  const setSection = useAppStore((s) => s.setSection);
  const lock = useAppStore((s) => s.lock);

  return (
    <Toolbar>
      <Button variant="primary" icon={<Plus size={15} />} onClick={onNewEntry}>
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
      <Button
        variant="ghost"
        size="sm"
        icon={<Lock size={15} />}
        onClick={() => lock()}
      >
        Lock
      </Button>
    </Toolbar>
  );
}
