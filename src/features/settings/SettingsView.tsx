import { useEffect, useState } from "react";
import {
  SlidersHorizontal,
  ShieldCheck,
  Palette,
  DatabaseBackup,
  ArrowLeftRight,
  Wrench,
  Info,
  Sun,
  Moon,
  FolderOpen,
  Lock,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { isEnabled, enable as enableAutostart, disable as disableAutostart } from "@tauri-apps/plugin-autostart";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { SettingGroup, SettingRow } from "../../components/ui/SettingGroup";
import { Toggle } from "../../components/ui/Toggle";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { RestoreBackupModal } from "./RestoreBackupModal";
import { useAppStore } from "../../store/useAppStore";
import { vaultService, isVaultError } from "../../services/vault";
import { formatDate } from "../../utils/time";
import { isMobilePlatform } from "../../utils/platform";
import type { AccentColor, BackupEntry, FontSize, Theme, VaultLocationInfo } from "../../types";

type SettingsSection =
  | "general"
  | "security"
  | "appearance"
  | "backups"
  | "importexport"
  | "advanced"
  | "about";

const NAV: { id: SettingsSection; label: string; icon: LucideIcon }[] = [
  { id: "general", label: "General", icon: SlidersHorizontal },
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "backups", label: "Backups", icon: DatabaseBackup },
  { id: "importexport", label: "Import & Export", icon: ArrowLeftRight },
  { id: "advanced", label: "Advanced", icon: Wrench },
  { id: "about", label: "About", icon: Info },
];

export function SettingsView() {
  const [section, setSection] = useState<SettingsSection>("appearance");
  const [hasPickedSection, setHasPickedSection] = useState(false);
  const mobile = isMobilePlatform();
  const showNav = !mobile || !hasPickedSection;
  const showPanel = !mobile || hasPickedSection;

  return (
    <div className="flex h-full">
      {/* Sub-nav */}
      {showNav && (
        <nav
          className={[
            "shrink-0 border-r border-border p-3",
            mobile ? "w-full" : "w-52",
          ].join(" ")}
        >
          {NAV.map(({ id, label, icon: Icon }) => {
            const active = id === section;
            return (
              <button
                key={id}
                onClick={() => {
                  setSection(id);
                  setHasPickedSection(true);
                }}
                className={[
                  "mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition",
                  active
                    ? "bg-primary/10 font-medium text-primary"
                    : "text-muted hover:bg-surface-2 hover:text-text",
                ].join(" ")}
              >
                <Icon size={16} />
                {label}
              </button>
            );
          })}
        </nav>
      )}

      {/* Panel */}
      {showPanel && (
        <div className={["flex-1 overflow-y-auto py-6", mobile ? "px-4" : "px-8"].join(" ")}>
          {mobile && (
            <button
              type="button"
              onClick={() => setHasPickedSection(false)}
              className="mb-4 flex items-center gap-1.5 text-sm text-muted transition hover:text-text"
            >
              ← Back to settings
            </button>
          )}
          {section === "appearance" && <AppearancePanel />}
          {section === "general" && <GeneralPanel />}
          {section === "security" && <SecurityPanel />}
          {section === "backups" && <BackupsPanel />}
          {section === "importexport" && <ImportExportPanel />}
          {section === "advanced" && <AdvancedPanel />}
          {section === "about" && <AboutPanel />}
        </div>
      )}
    </div>
  );
}

const readOnly = (v: string) => (
  <span className="rounded-md bg-surface-2 px-2.5 py-1 text-xs text-muted">{v}</span>
);

const ACCENT_SWATCHES: { id: AccentColor; label: string; hex: string }[] = [
  { id: "indigo", label: "Indigo", hex: "#4f46e5" },
  { id: "blue", label: "Blue", hex: "#2563eb" },
  { id: "green", label: "Green", hex: "#15803d" },
  { id: "purple", label: "Purple", hex: "#7e22ce" },
  { id: "rose", label: "Rose", hex: "#be123c" },
  { id: "amber", label: "Amber", hex: "#b45309" },
];

const FONT_SIZES: { id: FontSize; label: string }[] = [
  { id: "small", label: "Small" },
  { id: "default", label: "Default" },
  { id: "large", label: "Large" },
];

function AppearancePanel() {
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const accentColor = useAppStore((s) => s.accentColor);
  const setAccentColor = useAppStore((s) => s.setAccentColor);
  const fontSize = useAppStore((s) => s.fontSize);
  const setFontSize = useAppStore((s) => s.setFontSize);
  const highContrast = useAppStore((s) => s.highContrast);
  const setHighContrast = useAppStore((s) => s.setHighContrast);
  const themes: { id: Theme; label: string; icon: LucideIcon }[] = [
    { id: "light", label: "Light", icon: Sun },
    { id: "dark", label: "Dark", icon: Moon },
  ];

  return (
    <div className="max-w-xl">
      <SectionHeader
        title="Appearance"
        description="Theme, accent color, font size, and contrast are all live and persist across restarts."
      />
      <div className="mt-6">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
          Theme
        </h2>
        <div className="flex gap-2">
          {themes.map(({ id, label, icon: Icon }) => {
            const active = theme === id;
            return (
              <button
                key={id}
                onClick={() => setTheme(id)}
                className={[
                  "flex flex-1 items-center justify-center gap-2 rounded-lg border py-3 text-sm transition",
                  active
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-border text-muted hover:text-text",
                ].join(" ")}
              >
                <Icon size={16} />
                {label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-6">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
          Accent color
        </h2>
        <div className="flex gap-2">
          {ACCENT_SWATCHES.map(({ id, label, hex }) => (
            <button
              key={id}
              onClick={() => setAccentColor(id)}
              aria-label={label}
              title={label}
              className={[
                "flex h-9 w-9 items-center justify-center rounded-full border-2 transition",
                accentColor === id ? "border-text" : "border-transparent",
              ].join(" ")}
            >
              <span className="h-6 w-6 rounded-full" style={{ backgroundColor: hex }} />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-6">
        <SettingGroup title="Interface">
          <SettingRow
            label="Font size"
            description="Scale UI text"
            control={
              <div className="flex gap-1 rounded-lg border border-border p-0.5">
                {FONT_SIZES.map(({ id, label }) => (
                  <button
                    key={id}
                    onClick={() => setFontSize(id)}
                    className={[
                      "rounded-md px-2.5 py-1 text-xs transition",
                      fontSize === id ? "bg-primary/10 font-medium text-primary" : "text-muted hover:text-text",
                    ].join(" ")}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
          />
          <SettingRow
            label="High contrast"
            description="Boost contrast for readability"
            control={
              <Toggle
                label="High contrast"
                checked={highContrast}
                onChange={setHighContrast}
                hideLabel
              />
            }
          />
        </SettingGroup>
      </div>
    </div>
  );
}

function GeneralPanel() {
  const pushToast = useAppStore((s) => s.pushToast);
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const lock = useAppStore((s) => s.lock);
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);

  useEffect(() => {
    if (isMobilePlatform()) {
      setLoading(false);
      return;
    }
    isEnabled()
      .then(setAutostartEnabled)
      .catch(() => setAutostartEnabled(false))
      .finally(() => setLoading(false));
  }, []);

  async function handleToggle(checked: boolean) {
    setLoading(true);
    try {
      if (checked) {
        await enableAutostart();
      } else {
        await disableAutostart();
      }
      setAutostartEnabled(await isEnabled());
    } catch {
      pushToast("Couldn't change startup setting.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-xl">
      <SectionHeader title="General" description="App-wide preferences." />
      {!isMobilePlatform() && (
        <div className="mt-6">
          <SettingGroup title="Startup">
            <SettingRow
              label="Launch on system start"
              control={
                <Toggle
                  label="Launch on system start"
                  checked={autostartEnabled}
                  onChange={handleToggle}
                  disabled={loading}
                  hideLabel
                />
              }
            />
          </SettingGroup>
        </div>
      )}
      {isMobilePlatform() && (
        <div className="mt-6">
          <SettingGroup title="Session">
            <SettingRow
              label="Lock vault"
              control={
                <Button variant="subtle" size="sm" icon={<Lock size={14} />} onClick={lock}>
                  Lock
                </Button>
              }
            />
            <SettingRow
              label="Theme"
              control={
                <Button
                  variant="subtle"
                  size="sm"
                  icon={theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
                  onClick={toggleTheme}
                >
                  {theme === "dark" ? "Light" : "Dark"}
                </Button>
              }
            />
          </SettingGroup>
        </div>
      )}
    </div>
  );
}

const CLIPBOARD_CLEAR_OPTIONS: { label: string; value: number | null }[] = [
  { label: "Off", value: null },
  { label: "10 s", value: 10 },
  { label: "20 s", value: 20 },
  { label: "30 s", value: 30 },
  { label: "60 s", value: 60 },
];

const AUTO_LOCK_OPTIONS: { label: string; value: number | null }[] = [
  { label: "Off", value: null },
  { label: "1 min", value: 1 },
  { label: "5 min", value: 5 },
  { label: "15 min", value: 15 },
  { label: "30 min", value: 30 },
];

function SecurityPanel() {
  const clipboardClearSeconds = useAppStore((s) => s.clipboardClearSeconds);
  const setClipboardClearSeconds = useAppStore((s) => s.setClipboardClearSeconds);
  const breachCheckEnabled = useAppStore((s) => s.breachCheckEnabled);
  const setBreachCheckEnabled = useAppStore((s) => s.setBreachCheckEnabled);
  const autoLockMinutes = useAppStore((s) => s.autoLockMinutes);
  const setAutoLockMinutes = useAppStore((s) => s.setAutoLockMinutes);
  const lockOnMinimize = useAppStore((s) => s.lockOnMinimize);
  const setLockOnMinimize = useAppStore((s) => s.setLockOnMinimize);
  const showFaviconsEnabled = useAppStore((s) => s.showFaviconsEnabled);
  const setShowFaviconsEnabled = useAppStore((s) => s.setShowFaviconsEnabled);

  return (
    <div className="max-w-xl">
      <SectionHeader title="Security" description="How the vault locks and protects secrets." />
      <div className="mt-6">
        <SettingGroup title="Auto-lock">
          <SettingRow
            label="Lock after inactivity"
            control={
              <select
                value={autoLockMinutes ?? "off"}
                onChange={(e) =>
                  setAutoLockMinutes(e.target.value === "off" ? null : Number(e.target.value))
                }
                className="rounded-md border border-border bg-surface-2 px-2.5 py-1 text-xs outline-none focus:border-primary"
              >
                {AUTO_LOCK_OPTIONS.map(({ label, value }) => (
                  <option key={label} value={value ?? "off"}>
                    {label}
                  </option>
                ))}
              </select>
            }
          />
          <SettingRow
            label="Lock on minimize"
            control={
              <Toggle
                label="Lock on minimize"
                checked={lockOnMinimize}
                onChange={setLockOnMinimize}
                hideLabel
              />
            }
          />
        </SettingGroup>
        <SettingGroup title="Clipboard">
          <SettingRow
            label="Clear copied secrets after"
            control={
              <select
                value={clipboardClearSeconds ?? "off"}
                onChange={(e) =>
                  setClipboardClearSeconds(
                    e.target.value === "off" ? null : Number(e.target.value),
                  )
                }
                className="rounded-md border border-border bg-surface-2 px-2.5 py-1 text-xs outline-none focus:border-primary"
              >
                {CLIPBOARD_CLEAR_OPTIONS.map(({ label, value }) => (
                  <option key={label} value={value ?? "off"}>
                    {label}
                  </option>
                ))}
              </select>
            }
          />
        </SettingGroup>
        <SettingGroup title="Unlock methods">
          <SettingRow label="Windows Hello" description="Unlock with biometrics" control={<Toggle label="Windows Hello" checked={false} disabled hideLabel />} />
        </SettingGroup>
        <SettingGroup title="Privacy">
          <SettingRow
            label="Check passwords against known breaches"
            description="Sends only a 5-character hash prefix to the free HIBP Pwned Passwords API — never your password. Off by default."
            control={
              <Toggle
                label="Check passwords against known breaches"
                checked={breachCheckEnabled}
                onChange={setBreachCheckEnabled}
                hideLabel
              />
            }
          />
          <SettingRow
            label="Show website icons"
            description="Fetches icons from Google's favicon service based on each entry's website. Off by default, consistent with this app's local-first pitch."
            control={
              <Toggle
                label="Show website icons"
                checked={showFaviconsEnabled}
                onChange={setShowFaviconsEnabled}
                hideLabel
              />
            }
          />
        </SettingGroup>
      </div>
    </div>
  );
}

const BACKUP_FREQUENCY_OPTIONS: { label: string; value: number | null }[] = [
  { label: "Off", value: null },
  { label: "Daily", value: 1 },
  { label: "Weekly", value: 7 },
];

const BACKUP_KEEP_OPTIONS: { label: string; value: number | null }[] = [
  { label: "5", value: 5 },
  { label: "10", value: 10 },
  { label: "20", value: 20 },
  { label: "Unlimited", value: null },
];

function BackupsPanel() {
  const pushToast = useAppStore((s) => s.pushToast);
  const backupFrequencyDays = useAppStore((s) => s.backupFrequencyDays);
  const setBackupFrequencyDays = useAppStore((s) => s.setBackupFrequencyDays);
  const backupKeepVersions = useAppStore((s) => s.backupKeepVersions);
  const setBackupKeepVersions = useAppStore((s) => s.setBackupKeepVersions);
  const restoreBackup = useAppStore((s) => s.restoreBackup);

  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [backingUp, setBackingUp] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);

  async function refreshBackups() {
    try {
      setBackups(await vaultService.listBackups());
    } catch {
      setBackups([]);
    }
  }

  useEffect(() => {
    void refreshBackups();
  }, []);

  async function handleBackupNow() {
    setBackingUp(true);
    try {
      await vaultService.createBackup(backupKeepVersions);
      await refreshBackups();
      pushToast("Backup created.");
    } catch {
      pushToast("Couldn't create a backup.");
    } finally {
      setBackingUp(false);
    }
  }

  async function handleRestore(filename: string) {
    setRestoreOpen(false);
    try {
      await restoreBackup(filename);
      pushToast("Vault restored — unlock with that backup's master password.");
    } catch {
      pushToast("Couldn't restore that backup.");
    }
  }

  const lastBackup = backups[0];

  return (
    <div className="max-w-xl">
      <SectionHeader title="Backups" description="Encrypted, local backups of your vault." />
      <div className="mt-6">
        <SettingGroup title="Automatic backups">
          <SettingRow
            label="Frequency"
            description="Checked opportunistically on unlock — not a background service."
            control={
              <select
                value={backupFrequencyDays ?? "off"}
                onChange={(e) =>
                  setBackupFrequencyDays(e.target.value === "off" ? null : Number(e.target.value))
                }
                className="rounded-md border border-border bg-surface-2 px-2.5 py-1 text-xs outline-none focus:border-primary"
              >
                {BACKUP_FREQUENCY_OPTIONS.map(({ label, value }) => (
                  <option key={label} value={value ?? "off"}>
                    {label}
                  </option>
                ))}
              </select>
            }
          />
          <SettingRow
            label="Keep versions"
            control={
              <select
                value={backupKeepVersions ?? "unlimited"}
                onChange={(e) =>
                  setBackupKeepVersions(
                    e.target.value === "unlimited" ? null : Number(e.target.value),
                  )
                }
                className="rounded-md border border-border bg-surface-2 px-2.5 py-1 text-xs outline-none focus:border-primary"
              >
                {BACKUP_KEEP_OPTIONS.map(({ label, value }) => (
                  <option key={label} value={value ?? "unlimited"}>
                    {label}
                  </option>
                ))}
              </select>
            }
          />
          <SettingRow
            label="Last backup"
            control={readOnly(lastBackup ? formatDate(lastBackup.createdAt) : "Never")}
          />
        </SettingGroup>
        <div className="mt-4 flex gap-2">
          <Button
            variant="subtle"
            size="sm"
            icon={<DatabaseBackup size={14} />}
            onClick={() => void handleBackupNow()}
            disabled={backingUp}
          >
            {backingUp ? "Backing up…" : "Back up now"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setRestoreOpen(true)}
            disabled={backups.length === 0}
          >
            Restore…
          </Button>
        </div>
      </div>

      {restoreOpen && (
        <RestoreBackupModal
          entries={backups}
          onRestore={(filename) => void handleRestore(filename)}
          onClose={() => setRestoreOpen(false)}
        />
      )}
    </div>
  );
}

function ImportExportPanel() {
  const pushToast = useAppStore((s) => s.pushToast);

  const [importPath, setImportPath] = useState<string | null>(null);
  const [importPassword, setImportPassword] = useState("");
  const [needsImportPassword, setNeedsImportPassword] = useState(false);
  const [importing, setImporting] = useState(false);

  const [exportPassword, setExportPassword] = useState("");
  const [showExportPasswordField, setShowExportPasswordField] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [confirmingCsvExport, setConfirmingCsvExport] = useState(false);

  async function runImport(srcPath: string, password: string | null) {
    setImporting(true);
    try {
      const summary = await vaultService.importFile(srcPath, password);
      setImportPath(null);
      setNeedsImportPassword(false);
      setImportPassword("");
      pushToast(
        summary.skipped > 0
          ? `Imported ${summary.imported}, skipped ${summary.skipped}.`
          : `Imported ${summary.imported}.`,
      );
    } catch (e) {
      if (isVaultError(e) && e.kind === "PasswordRequired") {
        setImportPath(srcPath);
        setNeedsImportPassword(true);
        return;
      }
      pushToast(isVaultError(e) && e.kind === "WrongPassword" ? "Incorrect password." : "Couldn't import that file.");
    } finally {
      setImporting(false);
    }
  }

  async function handleChooseImportFile() {
    const path = await open({
      multiple: false,
      title: "Choose a file to import",
      filters: [{ name: "CSV or JSON", extensions: ["csv", "json"] }],
    });
    if (!path || Array.isArray(path)) return;
    await runImport(path, null);
  }

  async function handleExportEncrypted() {
    if (!exportPassword) return;
    const destPath = await save({
      title: "Save encrypted export",
      defaultPath: "mypsswds-export.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (!destPath) return;
    setExporting(true);
    try {
      await vaultService.exportEncrypted(exportPassword, destPath);
      setExportPassword("");
      setShowExportPasswordField(false);
      pushToast("Encrypted export saved.");
    } catch (e) {
      pushToast(isVaultError(e) && e.kind === "WrongPassword" ? "Incorrect master password." : "Couldn't export.");
    } finally {
      setExporting(false);
    }
  }

  async function handleExportCsv() {
    setConfirmingCsvExport(false);
    const destPath = await save({
      title: "Save CSV export",
      defaultPath: "mypsswds-export.csv",
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (!destPath) return;
    setExporting(true);
    try {
      await vaultService.exportCsv(destPath);
      pushToast("CSV export saved.");
    } catch {
      pushToast("Couldn't export.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="max-w-xl">
      <SectionHeader title="Import & Export" description="Move data in and out. Exports of plaintext will require explicit confirmation." />
      <div className="mt-6">
        <SettingGroup title="Import">
          <SettingRow
            label="From CSV / JSON"
            description="Recognizes this app's own export headers, plus common Bitwarden CSV column names."
            control={
              <Button variant="subtle" size="sm" onClick={() => void handleChooseImportFile()} disabled={importing}>
                {importing ? "Importing…" : "Choose file"}
              </Button>
            }
          />
        </SettingGroup>
        {needsImportPassword && importPath && (
          <div className="mt-2 flex items-center gap-2 rounded-lg border border-border bg-surface p-3">
            <input
              type="password"
              value={importPassword}
              onChange={(e) => setImportPassword(e.target.value)}
              placeholder="Export password"
              className="flex-1 rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm outline-none focus:border-primary"
            />
            <Button
              variant="primary"
              size="sm"
              disabled={!importPassword || importing}
              onClick={() => void runImport(importPath, importPassword)}
            >
              Unlock &amp; import
            </Button>
          </div>
        )}
        <SettingGroup title="Export">
          <SettingRow
            label="Encrypted JSON"
            control={
              <Button
                variant="subtle"
                size="sm"
                onClick={() => setShowExportPasswordField((s) => !s)}
                disabled={exporting}
              >
                Export
              </Button>
            }
          />
          {showExportPasswordField && (
            <div className="mb-2 flex items-center gap-2 rounded-lg border border-border bg-surface p-3">
              <input
                type="password"
                value={exportPassword}
                onChange={(e) => setExportPassword(e.target.value)}
                placeholder="Master password"
                className="flex-1 rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm outline-none focus:border-primary"
              />
              <Button
                variant="primary"
                size="sm"
                disabled={!exportPassword || exporting}
                onClick={() => void handleExportEncrypted()}
              >
                {exporting ? "Exporting…" : "Save…"}
              </Button>
            </div>
          )}
          <SettingRow
            label="CSV (plaintext)"
            description="Not recommended"
            control={
              <Button
                variant="subtle"
                size="sm"
                onClick={() => setConfirmingCsvExport(true)}
                disabled={exporting}
              >
                Export
              </Button>
            }
          />
        </SettingGroup>
      </div>

      {confirmingCsvExport && (
        <ConfirmDialog
          title="Export plaintext CSV?"
          body="Every password and TOTP secret will be written to disk unencrypted. Anyone with access to that file can read everything in your vault."
          confirmLabel="Export anyway"
          danger
          onConfirm={() => void handleExportCsv()}
          onCancel={() => setConfirmingCsvExport(false)}
        />
      )}
    </div>
  );
}

function AdvancedPanel() {
  const pushToast = useAppStore((s) => s.pushToast);
  const relocateVaultLocation = useAppStore((s) => s.relocateVaultLocation);
  const [location, setLocation] = useState<VaultLocationInfo | null>(null);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    vaultService.getVaultLocation().then(setLocation).catch(() => setLocation(null));
  }, []);

  async function handleChangeLocation() {
    const dir = await open({ directory: true, multiple: false, title: "Choose vault folder" });
    if (!dir || Array.isArray(dir)) return;
    setMoving(true);
    try {
      await relocateVaultLocation(dir);
      const updated = await vaultService.getVaultLocation();
      setLocation(updated);
      pushToast("Vault moved.");
    } catch {
      pushToast("Couldn't move the vault there.");
    } finally {
      setMoving(false);
    }
  }

  return (
    <div className="max-w-xl">
      <SectionHeader title="Advanced" description="Encryption and storage internals." />
      <div className="mt-6">
        <SettingGroup title="Encryption">
          <SettingRow label="Cipher" control={readOnly("XChaCha20-Poly1305")} />
          <SettingRow label="Key derivation" control={readOnly("Argon2id")} />
        </SettingGroup>
        <SettingGroup title="Storage">
          <SettingRow
            label="Vault location"
            description={location?.isDefault ? "Default (app data)" : "Custom location"}
            control={readOnly(location?.dir ?? "…")}
          />
          <SettingRow
            label="Change location"
            description="Moves vault.db to a new folder — e.g. a USB drive, for portable use."
            control={
              <Button
                variant="subtle"
                size="sm"
                icon={<FolderOpen size={14} />}
                onClick={() => void handleChangeLocation()}
                disabled={moving}
              >
                {moving ? "Moving…" : "Choose folder"}
              </Button>
            }
          />
        </SettingGroup>
      </div>
    </div>
  );
}

function AboutPanel() {
  return (
    <div className="max-w-xl">
      <SectionHeader title="About" />
      <div className="mt-6 rounded-xl border border-border bg-surface p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ShieldCheck size={22} />
          </div>
          <div>
            <div className="font-semibold">myPsswds</div>
            <div className="text-sm text-muted">Version 0.1.0 · UI skeleton</div>
          </div>
        </div>
        <p className="mt-4 text-sm text-muted">
          Local-first, offline password manager. Built with Tauri, React and
          Rust. Your vault never leaves this device.
        </p>
        <div className="mt-4 flex gap-2">
          <Badge tone="primary">Tauri v2</Badge>
          <Badge tone="neutral">Offline</Badge>
          <Badge tone="success">Local-first</Badge>
        </div>
      </div>
    </div>
  );
}
