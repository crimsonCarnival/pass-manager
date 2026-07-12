# pass-manager (myPsswds)

Local-first, offline desktop password manager built with **Tauri v2 + React + Rust**.
Your vault stays encrypted and on your device — no account, no cloud, no sync required.

> **Status: work in progress.** The crypto + vault spine is done: real Argon2id
> key derivation, XChaCha20-Poly1305 field-level encryption, SQLite storage, and
> full Login item CRUD. The password generator and clipboard are real too: CSPRNG
> generation with entropy/strength scoring, system clipboard with configurable
> auto-clear, and password history on every change. The health dashboard is real
> too: local weak/reused/old detection with a computed score, plus opt-in HIBP
> Pwned Passwords breach checking. Auto-lock and a relocatable (portable-drive-
> friendly) vault location are real. TOTP (rotating 2FA codes) is real too —
> this app can be your authenticator for an entry, not just its password
> manager. Backups and import/export are real. Every Settings section is now
> real — Appearance included (accent color, font size, high contrast).
> See [Roadmap](#roadmap).

## Vision

- **Local-first & offline by default** — nothing leaves the machine.
- **Strong cryptography** — Argon2id key derivation, XChaCha20-Poly1305 authenticated encryption, performed in the Rust backend (never in the frontend).
- **Minimal attack surface** — the UI only ever talks to a narrow, well-defined Tauri command interface.
- **Fast, polished UX** — vault, generator, health dashboard, TOTP, and more.

## Tech stack

| Layer | Choice |
| --- | --- |
| Shell | Tauri v2 |
| Frontend | React 19, TypeScript, Vite 7, Tailwind CSS v4 |
| State | Zustand |
| Icons | Lucide |
| Backend | Rust (encryption, storage, generation, OS integration) |

## Getting started

Prerequisites: **Node 20+**, **pnpm**, **Rust** (stable, MSVC toolchain on Windows), and the platform [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm tauri dev           # run the desktop app (compiles the Rust backend)
pnpm dev                 # frontend only, in the browser (no Rust)
pnpm exec tsc --noEmit   # type-check
```

Build distributables (NSIS installer + MSI + portable exe):

```bash
pnpm tauri build
```

## What works today

- Locked → unlocked flow with real Argon2id + XChaCha20-Poly1305 encryption.
- Full Login item CRUD: create, edit, delete, favorite — all fields except
  title/website/category/tags/timestamps are encrypted at rest.
- Vault list + details backed by real SQLite storage, search (Ctrl/⌘+K).
- Password generator: CSPRNG generation in the Rust backend, live entropy/
  strength scoring, save straight to a new vault item.
- System clipboard copy (generator output and every vault detail field), with
  a configurable auto-clear delay (Settings → Security).
- Password history: every password change is kept, viewable/copyable from a
  modal on the item detail view.
- TOTP: store a shared secret per item (manual base32 entry or paste an
  `otpauth://` URI), real RFC 6238 codes (SHA1/256/512) generated locally,
  live countdown, raw secret revealable as a backup.
- Password health dashboard: real weak/reused/old-password detection and a
  computed score, entirely local. Optional HIBP Pwned Passwords breach
  checking (off by default, k-anonymity — only a hash prefix ever leaves the
  device), cached with a manual recheck.
- Auto-lock on inactivity (configurable) and on window minimize.
- Relocatable vault: move `vault.db` to any folder — e.g. a USB drive — from
  Settings → Advanced. Handles the drive being unreachable at launch safely
  (never silently spins up a second vault).
- Optional website favicons (off by default — fetches from Google's favicon
  service, so it's opt-in like the breach check).
- Backups: manual or opportunistic-automatic (checked on unlock, no
  background service), stored next to the vault so they travel with a
  relocated one, rotation by keep-count, and restore with an automatic
  pre-restore safety backup.
- Import from CSV (recognizes this app's own headers plus common Bitwarden
  CSV column names) or JSON (plaintext or this app's encrypted export
  format). Export to plaintext CSV (explicit confirmation) or an encrypted
  JSON blob keyed independently of the live vault.
- Sectioned settings, all real: light/dark theme, 6 accent colors, font size,
  high contrast, clipboard auto-clear, breach-check opt-in, auto-lock, vault
  location, favicon opt-in, launch-on-start, backup/restore, import/export.

Biometrics and the other item types/features below are not yet built.

## Roadmap

1. ~~Crypto + vault spine~~ — done: Argon2id, XChaCha20-Poly1305, SQLite, real unlock, Login CRUD.
2. ~~Password generator + strength/entropy~~ — done: CSPRNG generation, real
   clipboard with auto-clear, password history.
3. Item types + custom fields + search.
4. ~~Health dashboard + breach detection~~ — done: local scoring, opt-in HIBP
   k-anonymity check.
5. ~~TOTP~~ (done: RFC 6238, manual/URI entry), attachments, QR.
6. ~~Import/export, backup/restore~~ — done: CSV/JSON import (Bitwarden CSV
   headers recognized), encrypted/CSV export, manual + opportunistic-automatic
   backups, rotation, restore with a pre-restore safety net.
7. Biometrics, multiple vaults, ~~portable mode~~ (done: relocatable vault
   location), polish.

## License

TBD.
