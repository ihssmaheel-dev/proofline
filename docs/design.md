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

All text/background and interactive combinations are checked against WCAG 2.2 AA contrast ratios, and statuses pair color with explicit labels and consistent Lucide icons.

## Typography & Layout Grid

- **Fonts**: Self-hosted `@fontsource-variable/geist` (`Geist Variable`) and `@fontsource-variable/geist-mono` (`Geist Mono Variable`).
- **Scale**: Page title `26px–28px` (weight `600`, tight tracking), section headings `17px–18px` (`600`), body `14px–15px`, table rows `14px`, metadata/badges `12px–13px`. Numerical counters, scores, and dates use `font-variant-numeric: tabular-nums`.
- **Spacing**: `4 / 8 / 12 / 16 / 20 / 24 / 32 / 40px` scale. Control radius `6px–8px`, panel radius `10px–12px`.
- **Shell**:
  - Desktop (`1280px`, `1440px`): collapsible `232px` sidebar (`56px` rail), `56px` sticky topbar with breadcrumbs, `Ctrl/Cmd+K` search palette trigger, sync freshness indicator, single `+ Add` action, and account menu.
  - Tablet (`768px`): collapsed rail or compact drawer navigation.
  - Mobile (`390px`): 5-tab bottom bar (`Today`, `Roles`, `Apps`, `People`, `Insights`) plus `+` Quick Create sheet reaching Preparation and entities, `16px` readable inputs, full-sheet detail dialogs, zero horizontal page overflow.

## Five Main Sections & Daily Preparation

1. **Today (`/today`)**: Focused Morning Command Center with shared 45-minute budget, compact **Preparation** 4-slot group (`HR / Behavioral`, `Technical`, `Spoken English`, `Coding Practice`), prioritized career actions (`Today's actions` keeping due urgent interviews visible while parking excess stale backlog), 3-metric strip, next interview card, weekly application progress chart, recent activity, and up to 5 verified high-priority leads. Daily practice flow lives in `/preparation` with owner-only completion, revealable answers, follow-up reflection, career evidence links, and mobile Back focus retention.
2. **Opportunities (`/opportunities`)**: Workhorse filterable table (`Ready`, `Verify first`, `Saved`, `Archive` tabs), multi-criteria filters persisted in URL query params, sticky header, pagination, bulk save/archive, and slide-over/routable detail view with honest score breakdown, visa evidence, and safe `Mark as applied` transaction flow.
3. **Applications (`/applications`)**: Unified table + optional stage board + interview calendar view over one dataset; immutable timeline events, interview recording (explicit IANA timezone + Asia/Kolkata preview), and offer component breakdown.
4. **Contacts (`/contacts`)**: Companies, verified public recruiter contacts (`No verified contact` when unconfirmed), verified vs unverified-screenshot agency references, communication log, and human-approved follow-up drafts.
5. **Insights (`/insights`)**: Submitted-only funnel cohorts (excluding `Saved`), weekly submission velocity alongside isolated 30-day Preparation Practice Metrics, country/visa breakdown, career evidence library (`production` vs `personal`), and research/sync audit log. Settings (`timezone`, targets, integration credentials, spreadsheet & preparation bank import/export, review queue) live under the Settings menu.
