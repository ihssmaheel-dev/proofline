# Proofline — Visual & Interaction Design Spec

## Identity: "Quiet Infrastructure"

Proofline avoids decorative SaaS templates, marketing heroes, neon accents, gradient tiles, and glassmorphism. Its visual language combines disciplined editorial typography, crisp 1px neutral hairlines, restrained cobalt-blue interactive accents, and compact tabular layouts suited for daily morning execution across desktop and mobile.

## Color Tokens

Tokens live in `src/lib/styles/tokens.css` as CSS custom properties and map directly into Tailwind v4 `@theme inline`.

### Light Theme

- Canvas: `#f7f7f8`
- Sidebar / muted subtle surface: `#ffffff` / `#efeff1`
- Raised & elevated surfaces: `#ffffff`
- Primary ink: `#111318`
- Secondary ink: `#525866` (`--text-muted`: `#5c6370`)
- Border hairline / control: `rgba(15, 23, 42, 0.08)` / `rgba(15, 23, 42, 0.14)`
- Primary action button: `#111318` (`--brand-fg`: `#ffffff`, hover `#232730`)
- Cobalt accent: `#1d4ed8` (`--accent-soft`: `rgba(29, 78, 216, 0.09)`)
- Positive: `#065f46` (`--status-positive-bg`: `rgba(4, 120, 87, 0.09)`)
- Warning: `#92400e` (`--status-warning-bg`: `rgba(180, 83, 9, 0.1)`)
- Critical: `#9f1239` (`--status-critical-bg`: `rgba(190, 18, 60, 0.09)`)
- Informational: `#1e40af` (`--status-info-bg`: `rgba(29, 78, 216, 0.09)`)

### Dark Theme

- Canvas: `#0b0c0e`
- Sidebar / raised surface: `#121417` (`--bg-elevated`: `#1a1d21`, `--bg-subtle`: `#1c2026`)
- Primary ink: `#f3f4f6`
- Secondary ink: `#a1a9b5` (`--text-muted`: `#8e96a4`)
- Border hairline / control: `rgba(255, 255, 255, 0.08)` / `rgba(255, 255, 255, 0.14)`
- Primary action button: `#f3f4f6` (`--brand-fg`: `#0b0c0e`, hover `#ffffff`)
- Cobalt accent: `#60a5fa` (`--accent-soft`: `rgba(59, 130, 246, 0.14)`)
- Positive: `#34d399` (`--status-positive-bg`: `rgba(52, 211, 153, 0.13)`)
- Warning: `#fbbf24` (`--status-warning-bg`: `rgba(251, 191, 36, 0.13)`)
- Critical: `#fb7185` (`--status-critical-bg`: `rgba(251, 113, 133, 0.13)`)
- Informational: `#60a5fa` (`--status-info-bg`: `rgba(59, 130, 246, 0.14)`)

### Visualization Tokens (`src/lib/styles/tokens.css`)

- Monochromatic cobalt progression: `--chart-cobalt-1` .. `--chart-cobalt-5`
- Tracks & grid hairlines: `--chart-track`, `--chart-grid`, `--chart-muted`
- Genuine wins / completed milestones only: `--chart-positive`
- Restrained Today focus panel wash: `--focus-wash`

All text/background and interactive combinations are checked against WCAG 2.2 AA contrast ratios, and statuses pair color with explicit labels and consistent Lucide icons.

## Typography & Layout Grid

- **Fonts**: Self-hosted `@fontsource-variable/mona-sans` (`Mona Sans Variable`) and `@fontsource-variable/geist-mono` (`Geist Mono Variable`).
- **Scale**: Page title `22px` (`PageHeader` uniform across all routes), section headings `16px–17px` (`600`), body `14px`, table rows `13px`, metadata/badges `11.5px–12.5px`. Numerical counters, scores, and dates use `font-variant-numeric: tabular-nums`.
- **Spacing**: `4 / 8 / 12 / 16 / 20 / 24 / 32 / 40px` scale. Control radius `6px–8px`, panel radius `10px–12px`. Thin arrow-free scrollbars (`6px`).
- **Shell**:
  - Desktop (`1280px`, `1440px`): collapsible `232px` sidebar (`56px` rail) including Today, Daily Preparation, Opportunities, Applications, Contacts, Insights, and Settings; `56px` sticky topbar with breadcrumbs, `Ctrl/Cmd+K` search palette trigger, sync freshness indicator, single `+ New` action, and account menu. Full-width main canvas.
  - Tablet (`768px`): collapsed rail or compact drawer navigation.
  - Mobile (`390px`, `320px`): 5-tab bottom bar (`Today`, `Prep`, `Roles`, `Apps`, `More`) plus bottom sheets for secondary screens and `+ Quick Create`, `16px` readable inputs, full-sheet detail dialogs, zero horizontal page overflow.

## Five Main Sections, Daily Preparation & Settings

1. **Today (`/today`)**: Focused Morning Command Center with shared 45-minute budget, compact **Preparation** 4-slot matrix, prioritized career actions (`Career Actions` keeping urgent interviews visible while parking excess overdue backlog), next-interview summary, weekly application sparkline (ECharts), recent milestones, collapsible system logs, and up to 3 verified ready leads (with Verify-first kept separate).
2. **Daily Preparation (`/preparation`)**: Streamlined Q&A reader and custom category workspace with view-answer reveal, 1-click read completion, optional note capture, owner-only custom items/categories, and `/settings?tab=import` bank import link.
3. **Opportunities (`/opportunities`)**: Workhorse filterable `DataTable` (`Ready`, `Verify first`, `Saved`, `Applied`, `Archive` tabs), multi-criteria filters persisted in URL query params, sticky header, pagination, bulk save/archive, and slide-over/routable detail view with honest score breakdown, visa evidence, and safe `Mark as applied` transaction flow.
4. **Applications (`/applications`)**: Unified list `DataTable` + 5-column Kanban drag-and-drop board + monthly 7-column calendar view with Selected Day Agenda; immutable timeline events, interview recording (explicit IANA timezone + Asia/Kolkata preview), and offer component breakdown.
5. **Contacts (`/contacts`)**: Filterable `DataTable` views for verified public recruiter contacts (`No public email` when unconfirmed), company watchlist, and verified vs unverified-screenshot agency references, communication log, and human-approved follow-up drafts.
6. **Insights (`/insights`)**: Submitted-only funnel cohorts (ECharts trapezoid funnel, excluding `Saved`), weekly submission velocity combo bar+line chart, horizontal grouped country bars + sponsorship donut, isolated 30-day Practice Metrics (calendar heatmap, track coverage chart, 6-week volume trend), tabular Career Evidence Library, and collapsible Data & Audit Operations.
7. **Settings (`/settings?tab=...`)**: Unified tabbed workspace (`Workspace & Appearance`, `API & MCP Tokens`, `Import & Reconcile`, `Backups & Exports`, `Session Security`) with anchored header and no scroll jumping across tabs.
