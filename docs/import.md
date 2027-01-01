# Spreadsheet Migration & Safe Data Export

Proofline includes a header-mapped, non-destructive importer (`src/lib/server/imports/`) designed for migrating legacy spreadsheets into the SQLite/libSQL database without trusting fixed row positions or formula outputs.

## Design Guarantees

1. **Header mapping over fixed row indices**: Tabs (`Opportunities`, `Applications`, `Review & Archive`, `Companies`, `Recruiters & Contacts`, `UAE Agencies`, `Email Events`, `CV Evidence`, `Interviews`, `Offers`, `Search Strategy`, `Sync Log`, `Radar Log`, `Setup`) auto-detect header rows rather than hardcoding row offsets.
2. **Derived reporting tabs skipped cleanly**: `Dashboard`, `Smart Calendar`, `Action Centre` / `Action Center`, and `Analytics Data` are recognized and skipped without overwriting computed metrics.
3. **Formulas never executed**: Cell strings starting with `=` are flagged in dry-run warnings rather than evaluated; CSV exports escape formula-leading characters (`=`, `+`, `-`, `@`, `\t`, `\r`) with a leading single quote (`'`) to prevent formula injection.
4. **URL & date validation**:
   - Only `http:` / `https:` URLs pass safety checks; `javascript:` or invalid schemes emit warnings and are nulled cleanly.
   - Excel serial dates (`46387` etc.) convert cleanly via `convertSpreadsheetSerialDate`; blank/dash/unknown dates stay `null` instead of silently fabricating dates.
5. **Two-phase dry-run -> backup-confirmed commit**:
   - Dry-run (`runImportDryRun`) inspects `.xlsx` (via `read-excel-file`), `.csv` (RFC 4180 parser), or `.json` sheets, builds deterministic row checksums and `mig-...` fallback IDs when legacy IDs are missing, and queues ambiguous/missing-ID rows for review instead of forcing risky links.
   - Commit (`commitImportRun`) requires explicit `backupConfirmed: true`, writes a pre-commit workspace JSON snapshot first, deduplicates via `source_record_mappings` checksums so repeated imports update only changed rows (`unchanged` stays untouched), and emits a full reconciliation report.

## Running an Authorized Import

### Via Web UI

1. Sign in and navigate to **Settings -> Import & reconciliation** (`/settings/import`).
2. Upload your exported `.xlsx`, `.csv`, or `.json` file (up to 15 MiB) and click **Run dry-run preview**.
3. Review per-tab counts (`New`, `Updated`, `Unchanged`, `Review`) and warnings.
4. Confirm read-only spreadsheet preservation and click **Commit staged import**.
5. Resolve any flagged items in the **Ambiguous & duplicate review queue** below.

### Via CLI

```bash
# 1. Dry-run preview (makes zero career-record changes)
pnpm run import:sheet -- path/to/authorized-export.xlsx

# 2. Commit after reviewing the dry-run summary
pnpm run import:sheet -- path/to/authorized-export.xlsx --commit
```

## Preparation Bank Import (JSON)

Owner interview, spoken English, and coding practice banks can be previewed and committed via:

1. **Web UI**: **Settings -> Import & Reconciliation** (`/settings/import`) -> **Interview & Coding Preparation Bank** upload card (`Preview preparation bank` -> verify counts and modified `stableId`s -> confirm backup -> `Commit bank import`).
2. **CLI**: Keep private JSON files under `private-data/` (gitignored):

```bash
# Dry-run preview
pnpm run import:prep -- private-data/Career_Studio_Interview_Bank.json

# Commit after reviewing preview
pnpm run import:prep -- private-data/Career_Studio_Interview_Bank.json --commit
```

Re-importing identical items reports `0` created / `0` updated without duplication; edited items create a new `prep_item_versions` revision while preserving all historical `prep_attempts` untouched. Workspace JSON backups (`schemaVersion: "1.1"`) include all preparation bank tables.

## Exporting & Backups

- **Full JSON workspace snapshot**: `GET /api/v1/export?format=json` (or **Download full JSON backup** in `/settings`).
- **Formula-safe CSV**: `GET /api/v1/export?format=csv&entity=applications` (supports `jobs`, `applications`, `contacts`, `companies`).
