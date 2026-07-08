# Crypto + Vault Spine — Design

Status: approved, pending plan
Date: 2026-07-08
Slice: #1 of the roadmap in `README.md`

## Goal

Replace the stubbed unlock flow and mock vault data with a real, encrypted,
locally-stored vault. This is the highest-risk slice — mistakes here are
catastrophic for a password manager — so it gets the most scrutiny before
anything else is layered on top.

Scope is deliberately narrow: one item type (Login), no clipboard handling,
no auto-lock timer, no biometrics. Those are separate, later slices.

## Non-goals (explicitly deferred)

Clipboard auto-clear, auto-lock timer, lock-on-sleep/minimize, TOTP,
attachments, custom fields, additional item types, import/export, backups,
biometrics, multiple vaults, password history, breach detection, mobile/sync.

## 1. Architecture

New Rust crates: `rusqlite` (bundled SQLite), `argon2`, `chacha20poly1305`,
`zeroize`, `rand` (OsRng).

Backend layers under `src-tauri/src/`:
- `crypto/` — Argon2id KDF + XChaCha20-Poly1305 AEAD. Pure functions, no I/O,
  no SQL, no Tauri types. Independently unit-testable.
- `vault/` — schema, CRUD, session state (`VaultSession`). Owns the SQLite
  connection and the derived key. Calls into `crypto/` for every
  encrypt/decrypt; never rolls its own crypto.
- `commands/` — thin `#[tauri::command]` wrappers. Validate input shape,
  delegate to `vault/`, map internal errors to a small serializable error
  enum. No business logic lives here.

Frontend: `src/data/mockVault.ts` is deleted. A new `src/services/vault.ts`
wraps `invoke()` calls behind typed functions. The Zustand store keeps its
current UI-state-only role — no plaintext secrets are cached in the store,
only what's transiently rendered by a component.

## 2. Vault file & schema

SQLite file at `app_data_dir()/vault.db` (Tauri's per-app data directory,
e.g. `%APPDATA%\myPsswds\vault.db` on Windows).

```sql
CREATE TABLE vault_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),        -- single row, enforced
  kdf_salt BLOB NOT NULL,
  argon2_mem_kib INTEGER NOT NULL,
  argon2_iterations INTEGER NOT NULL,
  argon2_parallelism INTEGER NOT NULL,
  canary_nonce BLOB NOT NULL,
  canary_ciphertext BLOB NOT NULL
);

CREATE TABLE items (
  id TEXT PRIMARY KEY,                          -- uuid v4
  title TEXT NOT NULL,
  website TEXT,
  category TEXT NOT NULL,
  tags TEXT NOT NULL,                           -- JSON array
  favorite INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,                     -- ISO 8601
  modified_at TEXT NOT NULL,
  username_nonce BLOB, username_ct BLOB,
  email_nonce BLOB, email_ct BLOB,
  password_nonce BLOB NOT NULL, password_ct BLOB NOT NULL,
  notes_nonce BLOB, notes_ct BLOB
);
CREATE INDEX idx_items_title ON items(title);
```

**Plaintext fields** (title, website, category, tags, favorite, timestamps):
chosen deliberately so list rendering, search, and sort never require
decryption. This is the point of field-level over whole-DB encryption.

**Encrypted fields** (username, email, password, notes): each gets its own
random 24-byte XChaCha20-Poly1305 nonce, generated fresh per write —
including on update, never reused.

**Canary, not a separate password hash.** At vault creation, a fixed known
string is encrypted under the freshly-derived key and stored in
`vault_meta`. On unlock, the candidate key attempts to decrypt it —
AEAD authentication failure means wrong password. One less mechanism to
get wrong; the AEAD tag we already need is the verifier.

**Argon2id parameters:** memory 64 MiB, iterations 3, parallelism 4 (OWASP's
higher-security tier, appropriate for a desktop app where a few hundred ms
on unlock is an acceptable and expected cost). Stored per-vault in
`vault_meta` so future parameter upgrades don't break existing vaults.

## 3. Tauri command surface

```
vault_exists() -> bool
create_vault(master_password: String) -> ()
unlock_vault(master_password: String) -> ()
lock_vault() -> ()

list_items() -> Vec<ItemSummary>        // plaintext fields only
get_item(id: String) -> ItemDetail      // decrypts username/email/notes; password withheld
reveal_password(id: String) -> String   // decrypts password only, on explicit user action
create_item(input: NewItemInput) -> ItemSummary
update_item(id: String, input: ItemInput) -> ItemSummary
delete_item(id: String) -> ()
toggle_favorite(id: String) -> ()
```

`reveal_password` is separate from `get_item` so the password is decrypted
only when the user clicks reveal — matching the reveal toggle already built
in `VaultDetail`, and the spec principle of not holding decrypted passwords
in memory longer than necessary.

Every command except `vault_exists`/`create_vault`/`unlock_vault` first
checks the session is unlocked and returns a typed `Locked` error otherwise.

`toggle_favorite` is separate from `update_item` because it only touches a
plaintext column — no decrypt/re-encrypt round trip needed, and the
frontend's star-click shouldn't require assembling a full item payload.

## 4. Session state

```rust
struct VaultSession {
    key: Zeroizing<[u8; 32]>,
    conn: rusqlite::Connection,
}
// Tauri managed state: Mutex<Option<VaultSession>>
```

Every item-touching command locks the mutex, requires `Some`. `lock_vault`
sets it to `None`, dropping and zeroizing the key via `Zeroizing`'s `Drop`
impl. This is also the hook later slices (auto-lock, lock-on-sleep,
lock-on-minimize) will call into — no redesign needed for those.

## 5. Frontend changes

- New `VaultSetup` screen (first run, no vault file): master password +
  confirmation field, basic strength feedback, explicit "no recovery if
  lost" warning. Distinct from `LockScreen` per the earlier design decision.
- `App.tsx` gate becomes three-way: no vault → `VaultSetup`; vault exists +
  locked → `LockScreen`; vault exists + unlocked → `AppShell`. Vault
  existence checked via `vault_exists()` on startup.
- `LockScreen` / `VaultSetup` call real `unlock_vault` / `create_vault`;
  wrong-password and other errors surface inline instead of the current
  "any non-empty string unlocks" stub.
- `VaultView` calls `list_items()` on mount/unlock instead of importing
  `mockVault`.
- `VaultDetail`'s reveal button calls `reveal_password(id)`.
- `VaultToolbar`'s **New Entry** opens a real create form. Quick-action bar's
  **Edit**, **Delete**, **Favorite** become functional. Delete requires a
  confirmation dialog (destructive action, per project conventions).
  **Duplicate**, **Move**, **Import**, **Export** remain disabled —
  out of scope.
- Copy actions remain stubbed (toast) — real clipboard handling is a
  separate later slice, not bundled here.

## 6. Error handling

Rust side: a single `VaultError` enum (`Locked`, `WrongPassword`,
`AlreadyExists`, `NotFound`, `Io(...)`, `Db(...)`) implementing
`serde::Serialize` so it crosses the Tauri boundary as a structured object,
not a stringly-typed blob. Frontend `vaultService.ts` narrows these into
user-facing messages; components never see raw Rust error strings.

Corrupted vault file (fails to open as SQLite, or `vault_meta` missing/
malformed) surfaces as a distinct error on `unlock_vault`, not a panic —
the app must not crash on a bad file, per the spec's security-test
requirements.

## 7. Testing

**Rust unit tests** (in `crypto/` and `vault/`):
- KDF determinism: same password + salt → same derived key.
- AEAD round-trip: encrypt then decrypt returns original plaintext.
- Wrong key fails AEAD authentication (canary rejects wrong password).
- Tampered ciphertext (flipped bit) fails authentication, not silently
  garbles.
- Nonce is never reused across two writes of the same field (generate N,
  assert uniqueness).
- Locking zeroizes: best-effort check that the key bytes are cleared after
  `lock_vault` (can't fully prove memory state from Rust, but catches
  regressions if the zeroize call is removed).

**Rust integration test:** create vault → insert item → close/reopen
connection → unlock with correct password → item round-trips correctly →
raw bytes read directly from the `.db` file do not contain the plaintext
password (grep the file bytes in the test).

**Frontend:** no test framework exists in this repo yet; per project testing
policy, one won't be introduced unprompted. Verification is manual, via the
running Tauri app: create a vault, add/edit/delete an item, lock and unlock,
reveal a password, restart the app and confirm persistence. Screenshots
taken for both themes before calling the slice done, consistent with how
the UI skeleton slice was verified.

## Open items resolved during brainstorming

- Encryption model: field-level (not whole-DB/SQLCipher).
- First-run UX: dedicated `VaultSetup` screen, not a dual-mode LockScreen.
- Vault location: OS app-data dir (portable/custom-path mode deferred).
- Session key handling: held in Tauri managed state, zeroized on lock (not
  re-derived per operation — Argon2id is deliberately slow, re-deriving per
  reveal/copy would be a poor UX tradeoff for negligible security gain given
  the key already lives only in backend memory, never crosses to the
  frontend).
