# Remote Sandbox (Skye executes in the cloud)

> PRs **#102–#106** · directory `skye-backend/src/remoteSandbox/` · real **E2B**
> provider only (no mocks). Local fallback when no key is configured.

Skye runs **all commands and all file tools inside a per-chat cloud sandbox**
(a "blank box") instead of the host machine. The user's project is never
mounted, never synced, and never visible to the agent.

## TL;DR

```bash
# backend process env (Render service — no new variables added):
E2B_API_KEY=e2b_...          # required for remote mode
SKYE_REMOTE_SANDBOX=on|off   # optional override (default: on when key exists)
SKYE_SANDBOX_TEMPLATE=...    # optional: skip the data template (uses this name)
SKYE_SANDBOX_NETWORK=open    # optional: drop the egress allowlist
SKYE_SANDBOX_ALLOWED_HOSTS=  # optional: replace the allowlist (comma list)
SKYE_SANDBOX_PACKAGES=       # optional: extra packages at sandbox create
```

**Nothing else needs to be added.** The data-stack template is built
automatically from the Dockerfile in `templateSpec.ts` using the existing
`E2B_API_KEY`.

---

## 1. The blank box

| Concept | Value |
| --- | --- |
| Workspace root (in the box) | `/home/user/skye` (`manifest.workspaceRoot`) |
| Command cwd | the tracked sandbox `pwd()` when it is under the workspace, else the workspace root — **never a host path** |
| Repo sync | **none** (PR #106 removed `syncWorkspace` entirely) |
| What the agent sees | only files it creates + user uploads pushed to `uploads/` |
| Idle GC | `manifest.idleTimeoutMs` (15 min) — one sandbox per chat, rebuilt transparently on expiry |

Because nothing is synced, two users (or two chats) never see each other's
project files.

### Host → sandbox upload flow

1. The frontend uploads attachments to the host (`CLEW_UPLOADS_DIR`, default
   `<tmp>/skye-uploads`).
2. `E2BSandboxHandle.pushUploads()` copies them to the **same absolute path
   inside the box** (one-way, caps `maxUploadFiles: 1000`,
   `maxUploadBytes: 512 MB`, batch 25).
3. Prompt `@<absPath>` references therefore resolve identically in **bash**
   (`ls /tmp/skye-uploads/...`) and the file tools (identity zone in
   `pathPolicy.ts`) — no translation, no model confusion (PR #108).

### Sandbox → host write-back

`writeToolContentAsync` writes into the box **and** mirrors the file to
`<host cwd>/skye-workspace/<relative path>` (git-ignored). This is the only
host write; it is best-effort and one-way — the sandbox stays the source of
truth.

---

## 2. The data template (`skye-data`)

`src/remoteSandbox/templateSpec.ts` holds a Dockerfile with the full
data-analysis stack; `template.ts` builds it **once per E2B account** on the
first remote chat (a few minutes, then cached):

- **Base:** `python:3.11-slim`
- **apt:** `ripgrep`, `tesseract-ocr` + `eng`, `ghostscript`, `qpdf`,
  `poppler-utils`, `pandoc`, `git`, `curl`, font libraries for PDF rendering
- **pip:** `reportlab`, `python-docx`, `docx2txt`, `python-pptx`, `pdfplumber`,
  `pymupdf`, `pypdf`, `pytesseract`, `ocrmypdf`, `pandas`, `openpyxl`,
  `xlsxwriter`, `numpy`, `matplotlib`, `pillow`, `weasyprint`
- **`WORKDIR /home/user/skye`**

So bash commands like `python xlsx2csv data.xlsx out.csv`,
`pdftotext`/`pdftoppm`, `libreoffice`-free docx conversion via `python-docx`,
and OCR via `tesseract` all work out of the box.

- Package list is **test-guarded** (`DATA_TEMPLATE_REQUIRED_PACKAGES`
  must appear in the Dockerfile — `test/remoteSandbox.test.mjs`), as is the
  Debian-trixie validity of apt package names (PR #107: the old transitional
  `libgdk-pixbuf2.0-0` was dropped in trixie and made the build exit 100).
- **Failure recovery (PR #107):** usability is checked via
  `Template.getInfo().defaultBuild` — not `exists()` — because a *failed*
  build still registers the template name but leaves no usable `default`
  tag (symptom: `404: tag 'default' does not exist`). A broken record is
  deleted and rebuilt automatically, and `Sandbox.create` retries once
  after a forced rebuild — the account self-heals on the next chat with no
  manual E2B cleanup.
- Set `SKYE_SANDBOX_TEMPLATE=<name>` to skip the build entirely and use an
  existing template.
- Template build/start failures are tagged `[remoteSandbox:template]` in the
  tool card so the stage is obvious.

---

## 3. File tools route to the sandbox (PR #106)

When remote mode is on, **Read / Write / Edit / Notebook / Glob / Grep**
resolve paths through `pathPolicy.ts` and talk to the sandbox instead of the
host:

| Input | Resolution |
| --- | --- |
| relative (`docs/a.md`, `./x`, `..`) | sandbox tool cwd |
| absolute under `/home/user/skye` | allowed as-is |
| host upload path (`/…/skye-uploads/f.pdf`) | **same path** in the box (identity zone — pushed there at ensure) |
| `~/…` | workspace root (tool-side "home") |
| any other host path (project, `/etc`, …) | **throws `SandboxIsolationError`** — invisible by design |

Implementation notes:

- `fs.ts#getToolFs()` returns the remote `FsOperations` in sandbox mode, else
  the host implementation (zero change when remote is off).
- Async twins replace sync reads/writes in the tools
  (`readFileWithMetadataAsync`, `getFileModTimeAsync`, `writeToolContentAsync`);
  a sync call in remote mode throws a clear error instead of touching the host.
- **Grep/Glob run `rg` inside the sandbox** (`remoteRipGrep`,
  `remoteGlobFiles`) with identical flags/output to the host path, so result
  parsing is unchanged.
- **PDFs/notebooks/images** are materialized to a host temp file (extension +
  mtime preserved) so the existing pdfjs pipeline runs unmodified. **PDF page
  rendering (`pdftoppm`) and page count (`pdfinfo`) run inside the sandbox**
  (`remotePdf.ts` — the host has no poppler; the template ships
  poppler-utils) and rendered JPEGs are fetched back to the host
  tool-results dir with an unchanged result shape (PR #108).
- **Cwd**: every prompt surface (`CWD:`, `<env> Working directory:`,
  `Primary working directory:`) renders through `toolCwd()` — sandbox-aware
  even when the tracked state is the host cwd — so the model is never told
  the host cwd (`/app` on Render) and its first command already targets the
  box (PR #110/#111; an earlier attempt to also seed the tracked state was
  reverted in #111 because host `realpath` aborted startup with
  `Path "/home/user/skye" does not exist`). Host bootstrap (hooks, config,
  git, skills, transcripts) keeps the host cwd. Sandbox paths (workspace +
  upload zone) are never validated
  against the host — `realpath` recovery and project-cwd enforcement skip
  them in remote mode, so cwd can't be reset to a host path (PR #108).
- File-history snapshots, LSP hooks, and IDE diagnostics are skipped in
  remote mode (they are host-only features).

---

## 4. Network policy

Default = **allowlist** (npm/PyPI/apt/crates registries, GitHub, common CDNs,
`127.0.0.1` for local dev servers inside the box) with
`denyOut: ['0.0.0.0/0']` — everything else is blocked (E2B's egress rules).

- `SKYE_SANDBOX_NETWORK=open` → E2B open egress (private ranges still denied
  by E2B).
- `SKYE_SANDBOX_ALLOWED_HOSTS=a.b,c.d` → comma-replaces the default list.
- Extra packages: `SKYE_SANDBOX_PACKAGES="pip:polars, npm:tsx, apt:jq"` —
  applied idempotently at every sandbox create.

## 5. Failure stages (tool-card tags)

| Tag | Meaning |
| --- | --- |
| `[remoteSandbox:template]` | data template build/lookup failed (bad key, E2B down, apt package error) |
| `[remoteSandbox:create] 404: tag 'default' does not exist` | poisoned template record — auto-heals: broken record is deleted and rebuilt on the next command (PR #107) |
| `[remoteSandbox:create]` | sandbox create failed (auth, template, network policy) |
| `[remoteSandbox:prepare]` | workspace/upload push failed (box destroyed automatically) |
| `[remoteSandbox:exec]` | command failed to start |

No key → the layer reports "add `E2B_API_KEY` or set
`SKYE_REMOTE_SANDBOX=off`" and **Bash falls back to the host** (file tools
likewise run on the host) — the app keeps working.

## 6. Tests & gates

```bash
cd skye-backend && node --test test/remoteSandbox.test.mjs   # 17 tests
./node_modules/.bin/tsc --noEmit -p tsconfig.json            # no new errors
node build.mjs
```

Covered: manifest shape, network policy + host matching, package parsing,
enable predicate, **blank-box path policy** (relative/workspace/upload/
isolation/tilde), **template package guard**.
