# Proofline — Visual & Interaction Design Spec

## Identity: "Quiet Infrastructure"

Proofline avoids decorative SaaS templates, marketing heroes, neon accents, gradient tiles, and glassmorphism. Its visual language combines disciplined editorial typography, crisp 1px neutral hairlines, restrained cobalt-blue interactive accents, and compact tabular layouts suited for daily morning execution across desktop and mobile.

## Color Tokens

Tokens live in `src/lib/styles/tokens.css` as CSS custom properties and map directly into Tailwind v4 `@theme inline`.

### Light Theme

- Canvas: `#FFFFFF`
- Sidebar / muted surface: `#F7F8F7`
- Raised surface: `#FFFFFF`
- Primary ink: `#171A18`
- Secondary ink: `#58625D`
- Border / hairline: `#E3E7E4`
- Brand / interactive: `#29483B` (hover `#20392F`)
- Positive: `#17643B` (subtle tint `#ECF6F0`)
- Warning: `#875508` (subtle tint `#FDF5E6`)
- Critical: `#A32C30` (subtle tint `#FCEEEE`)
- Informational: `#315B97` (subtle tint `#EEF4FC`)

### Dark Theme

- Canvas: `#101110`
- Sidebar / muted surface: `#171917`
- Raised surface: `#1B1D1B`
- Primary ink: `#F2F4F2`
- Secondary ink: `#ADB7B0`
- Border / hairline: `#303630`
- Brand / interactive: `#A5CDB5` (hover `#C4E2CF`, text on brand `#101110`)
- Positive: `#83D3A4` (subtle tint `#15291E`)
- Warning: `#F0C16D` (subtle tint `#2B2213`)
- Critical: `#F3A1A1` (subtle tint `#2D1819`)
- Informational: `#9EBFF4` (subtle tint `#172233`)

All text/background and interactive combinations are checked against WCAG 2.2 AA contrast ratios, and statuses pair color with explicit labels and consistent Lucide icons.

## Typography & Layout Grid

- **Fonts**: Self-hosted `@fontsource-variable/geist` (`Geist Variable`) and `@fontsource-variable/geist-mono` (`Geist Mono Variable`).
- **Scale**: Page title `26px–28px` (weight `600`, tight tracking), section headings `17px–18px` (`600`), body `14px–15px`, table rows `14px`, metadata/badges `12px–13px`. Numerical counters, scores, and dates use `font-variant-numeric: tabular-nums`.
- **Spacing**: `4 / 8 / 12 / 16 / 20 / 24 / 32 / 40px` scale. Control radius `6px–8px`, panel radius `10px–12px`.
- **Shell**:
  - Desktop (`1280px`, `1440px`): collapsible `232px` sidebar (`56px` rail), `56px` sticky topbar with breadcrumbs, `Ctrl/Cmd+K` search palette trigger, sync freshness indicator, single `+ Add` action, and account menu.
  - Tablet (`768px`): collapsed rail or compact drawer navigation.
  - Mobile (`390px`): bottom navigation (`Today`, `Opportunities`, `Applications`, `More`), `16px` readable inputs, full-sheet detail drawers, zero horizontal page overflow.

## Five Navigation Sections

1. **Today**: Focused morning action list (checkbox completion, reason, estimated minutes, due date, snooze), compact 3-metric strip, next interview card, weekly application progress chart (with table fallback), recent activity, and up to 5 verified high-priority leads.
2. **Opportunities**: Workhorse filterable table (`Ready`, `Verify first`, `Saved`, `Archive` tabs), multi-criteria filters persisted in URL query params, sticky header, pagination, bulk save/archive, and slide-over/routable detail view with honest score breakdown, visa evidence, and safe `Mark as applied` transaction flow.
3. **Applications**: Unified table + optional stage board + interview calendar view over one dataset; immutable timeline events, interview recording (explicit IANA timezone + Asia/Kolkata preview), and offer component breakdown.
4. **Contacts**: Companies, verified public recruiter contacts (`No verified contact` when unconfirmed), verified vs unverified-screenshot agency references, communication log, and human-approved follow-up drafts.
5. **Insights**: Funnel cohorts (excluding `Saved` from submitted cohorts), weekly velocity chart with true dates, country/visa breakdown, career evidence library (`production` vs `personal`), and research/sync audit log. Settings (`timezone`, targets, integration credentials, import/export, review queue) live cleanly under the account menu.
