# pass-manager (myPsswds)

Local-first, offline desktop password manager built with **Tauri v2 + React + Rust**.
Your vault stays encrypted and on your device — no account, no cloud, no sync required.

> **Status: work in progress.** The crypto + vault spine is done: real Argon2id
> key derivation, XChaCha20-Poly1305 field-level encryption, SQLite storage, and
> full Login item CRUD. Generator, health dashboard, and settings are still
> polished UI shells over placeholder data. See [Roadmap](#roadmap).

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
- Password generator layout (controls live, output is a fixed sample).
- Password health dashboard (placeholder figures).
- Sectioned settings; live light/dark theme.

Clipboard access is not wired yet — copy actions are clearly labelled as a
preview. Auto-lock, biometrics, and the other item types/features below are
not yet built.

## Roadmap

1. ~~Crypto + vault spine~~ — done: Argon2id, XChaCha20-Poly1305, SQLite, real unlock, Login CRUD.
2. Password generator + strength/entropy.
3. Item types + custom fields + search.
4. Health dashboard + breach detection (HIBP k-anonymity).
5. TOTP, attachments, QR.
6. Import/export, backup/restore.
7. Biometrics, multiple vaults, portable mode, polish.

## License

TBD.
