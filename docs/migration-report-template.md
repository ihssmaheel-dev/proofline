# Spreadsheet Cutover & Reconciliation Report Template

Use this checklist and report format during authorized migration from a legacy career spreadsheet to Proofline.

- **Migration Date (UTC)**: `YYYY-MM-DDTHH:MM:SSZ`
- **Operator**: Single Owner
- **Source Workbook Export**: `<filename.xlsx>` (SHA-256: `<sha256>`)
- **Read-Only Backup Preserved**: Yes (original Google Sheet untouched; pre-commit Proofline JSON backup ID: `<export-id>`)

## 1. Per-Tab Reconciliation Summary

| Source Sheet Tab                                            | Target Table          | Header Row | Rows Read | Created | Updated | Unchanged | Review Queue | Warnings |
| ----------------------------------------------------------- | --------------------- | ---------- | --------- | ------- | ------- | --------- | ------------ | -------- |
| Opportunities                                               | `jobs`, `job_sources` | Row 6      |           |         |         |           |              |          |
| Applications                                                | `applications`        | Row 6      |           |         |         |           |              |          |
| Review & Archive                                            | `jobs` (`archived`)   | Row 6      |           |         |         |           |              |          |
| Companies                                                   | `companies`           | Row 6      |           |         |         |           |              |          |
| Recruiters & Contacts                                       | `contacts`            | Row 6      |           |         |         |           |              |          |
| UAE Agencies                                                | `agency_references`   | Row 6      |           |         |         |           |              |          |
| Email Events                                                | `email_events`        | Row 6      |           |         |         |           |              |          |
| CV Evidence                                                 | `career_evidence`     | Row 6      |           |         |         |           |              |          |
| Interviews                                                  | `interviews`          | Row 6      |           |         |         |           |              |          |
| Offers                                                      | `offers`              | Row 6      |           |         |         |           |              |          |
| Search Strategy                                             | `search_strategy`     | Row 6      |           |         |         |           |              |          |
| Sync Log                                                    | `sync_runs`           | Row 4      |           |         |         |           |              |          |
| Radar Log                                                   | `research_runs`       | Row 6      |           |         |         |           |              |          |
| Setup                                                       | `user_preferences`    | Row 6      |           |         |         |           |              |          |
| Dashboard / Smart Calendar / Action Centre / Analytics Data | _Skipped (derived)_   | —          | —         | —       | —       | —         | —            | —        |

## 2. Spot-Check Verification Checklist (3–5 Sample Records)

- [ ] Opportunity with confirmed role-level visa sponsorship matches URL, country, and `priorityScore`.
- [ ] Archived opportunity retains original `archiveReason` and stays excluded from `Ready`.
- [ ] Submitted application preserves `appliedDate`, `resumeVersion`, and does not create phantom duplicates.
- [ ] Interview timestamp displays accurately in configured IANA timezone alongside original zone.
- [ ] Review queue (`/settings/import`) reviewed and any missing-ID / ambiguous rows resolved or kept pending intentionally.

## 3. Cutover Approval

- **Dry-run preview reviewed**: `[ ]`
- **Post-import `export?format=json` snapshot verified**: `[ ]`
- **Legacy sheet switched to read-only archive**: `[ ]`
