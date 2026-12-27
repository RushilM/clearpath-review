# ClearPath Review

[![Live Demo URL](https://img.shields.io/badge/Live_Demo_URL-Deploy_Pending-18181B?style=for-the-badge)](https://YOUR-LIVE-DEMO-URL.vercel.app)
[![Next.js 15](https://img.shields.io/badge/Next.js_15-App_Router-18181B?style=for-the-badge)](https://nextjs.org)
[![Turso + Drizzle](https://img.shields.io/badge/Turso_%2F_libSQL-Drizzle_ORM-16A34A?style=for-the-badge)](https://turso.tech)
[![Vitest](https://img.shields.io/badge/Tests-42_Passing_(5_Suites)-16A34A?style=for-the-badge)](#quick-start-local-verification--vercel--turso-deployment)

> **Product Thesis:** ClearPath Financial’s growth isn’t bottlenecked by a lack of copy linters—it is bottlenecked by **Excel & email compliance operations** (unstructured intake, FIFO triage queues, full-document `v2` re-reads, manual rate-change hunts, unmonitored affiliate drift, and examiner inbox archaeology). **ClearPath Review** is a calm, role-tailored **Marketing Compliance OS** across **Personal Loans, Credit Cards, Mortgage Prequalification, and Affiliate Partners** that multiplies review throughput while keeping humans firmly in control of every approval.

---

## 4 Distinct Role Workspaces + Supervisor Pipeline Board

Open the app and land directly in **Maya Patel’s Compliance Inbox (`/queue`)**—**zero login wall, zero API-key wall, zero setup**. Use the **bottom-left Account Switcher** (or **`⌘K` Command Palette**) to switch perspectives; each person sees **only the navigation, language, and controls their job requires**:

| Perspective | Home Route | Sidebar Navigation | Purpose & Guardrails |
| :--- | :--- | :--- | :--- |
| **Maya Patel** · Compliance Analyst | `/queue` | `Inbox` · `Board` · `Rates` · `Policy` · `Reports` | Master-Detail daily triage (`340px` inbox + centered reading canvas), 1-click Tier-0 batch fast-track, `v1 → v2` delta diffs, `Team` OOO drawer, supervisor Kanban `Board`, and live Rate-Card updates. |
| **Elena Vance, Esq.** · Legal Counsel | `/escalations` | `Escalations` · `Board` · `Policy & Rates` · `Audit Trail` | Executive Master-Detail desk scoped strictly to Legal-gated / critical escalations, rendered-vs-quarantined HTML evidence, Legal Override friction gate, and SHA-256 Examiner Certificate. |
| **Alex Rivera** · Growth Marketer | `/campaigns` | `+ New Campaign` · `My Campaigns` · `Approved Copy` | Calm plain-English workspace (*Needs your revision*, *In review*, *Live & expiring soon*), Notion-style Drafting Studio with live `<50ms` pre-flight checklist, and `Import ▾` (CSV / Forwarded Email)—**zero SLAs, risk scores, rule IDs, or compliance-ops clutter**. |
| **Samira Chen** · Affiliate Ops | `/affiliates` | `Partners` · `Expirations` · `Live Rates` | Clean 4-column partner watchlist opening a `560px` Partner Detail slide-over (`Re-Scan`, `Send Takedown Notice`, `Copy Partner Fix Link` → standalone zero-trust `/partner/[token]` portal). |

---

## 3-Minute Evaluator Tour (7 Steps)

Use the **bottom-left Account Switcher** to switch roles, press **`⌘K`** anywhere to jump to campaigns or actions, press **`?`** for shortcuts & quick guide, and click **Reset Demo Workspace** inside the Account Switcher at any time (resets only your isolated browser workspace in `<150ms`).

| Step | Perspective & Route | Action | What It Demonstrates |
| :---: | :--- | :--- | :--- |
| **1** | **Maya Patel** · `/queue` *(Landing)* | Inspect the **Reg Z anti-false-positive pair** (`CP-2026-001` Personal Loan APR-only Search Ad in Tier 0 vs. `CP-2026-002` `$0 annual fee` Credit Card Search Ad in Legal), click **`Approve all`** on `"2 routine ads ready"`, then open **`Team`** in the top bar to toggle **Jordan Kim** OOO or run **`Auto-Balance Queue`**. | Proves regulatory precision (`12 CFR § 1026.24(d)(1)` closed-end APR-only copy is clean; `§ 1026.16(b)(1)` open-end `$0 annual fee` triggers disclosure), 1-click Tier-0 throughput velocity, and instant OOO workload rerouting. |
| **2** | **Maya Patel** · `/board` | Open **`Board`** in the sidebar to see all 14 requests across **5 compliance-native columns** (*In Review*, *Needs Revision*, *With Legal*, *Drift & Expiring*, *Approved & Live*). Drag a `Fast-track` card to *Approved & Live*, then try dragging a Legal/Critical card (`CP-2026-004`) to *Approved & Live*—and click any card to inspect it in the `760px` slide-over. | Replaces ClearPath’s master Excel status tracker with a supervisor Kanban pipeline backed by real state-machine guardrails (clean drops approve & audit-log; blocked drops stop with a Legal guardrail alert). |
| **3** | **Maya Patel** · `/queue` (`CP-2026-003`) | Select **`Debt Consolidation Landing Page (v2 Resubmission)`** (`CP-2026-003`), switch to **`Changes`** (`v1 → v2` Delta Diff) to see unchanged paragraphs collapsed behind **`Verified in v1`**, review the open `UDAAP-03` finding, check **`⋯ → Details & Audit`** for **Precedent Memory**, and click **`Approve`**. | Eliminates full-document re-reads on `v2` submissions and stops reviewers from re-litigating previously approved ClearPath wording. |
| **4** | **Maya Patel** · `/rates` → `/policy` | On **`Rates`**, update **ClearPath Fixed Personal Loan** (`RC-PL-FIXED`) from **`7.49% / $400.66` → `7.99% / $405.43`**, inspect the live **Blast Radius Impact Preview**, and publish (`v5`). Visit **`Policy → Disclosures`** to see Personal Loan disclosures dynamically reflect **`7.99%` / `$405.43`**. | **Living Rate-Card Cascade:** Atomically flags stale owned (`CP-2026-012`) & affiliate (`CP-2026-013`) placements with 4-hour remediation SLAs and dynamically interpolates active rates across disclosures and partner portals. |
| **5** | **Elena Vance, Esq.** · `/escalations` | Switch to **Legal Counsel** in the bottom-left switcher. Inspect **`FastLoansReview.io`** (`CP-2026-004`) to see the **"Why this needs Legal"** brief, rendered-vs-escaped **Quarantined Hidden DOM** (`SEC-CLOAK-01` prompt injection), and **Override Friction Gate** (`Waive & Approve`). | Proves executive Legal escalation triage, dual-channel HTML cloaking quarantine, non-waivable hard-stop protection, and mandatory written override justification. |
| **6** | **Alex Rivera** · `/campaigns` → `/submit` | Switch to **Growth Marketer**. Notice zero SLAs or rule IDs; click **`Edit & Resubmit`** on `CP-2026-008` for the Notion-clean Drafting Studio + live `<50ms` pre-flight checklist, then open top-bar **`Import ▾`** to test **CSV Tracker Import (5 rows)** and **Paste Forwarded Email**. | Bridges both halves of ClearPath’s legacy `"Excel and email"` workflow into structured, pre-checked drafts while keeping marketers focused strictly on copy. |
| **7** | **Samira Chen** · `/affiliates` → `/partner/tok_fastloans_demo` → `/analytics` | Switch to **Affiliate Ops**, click **`RatePulse Financial`** (`560px` slide-over) → **`Send Takedown Notice`**, open the standalone **Partner Portal** (`/partner/tok_fastloans_demo` showing live `v5` rates), then inspect **Reports → Audit Log** (`/analytics?tab=audit`) & **Print Examiner Certificate** (`/audit/certificate`). | Demonstrates continuous post-approval affiliate governance, zero-trust partner self-remediation, and cryptographic SHA-256 examiner readiness. |

> **Keyboard Ergonomics:** `⌘K` opens the Command Palette · `j` / `k` step through inbox & escalation lists · `?` opens Shortcuts & Guide · `Esc` closes modals and slide-overs.

---

## Explicit Reasonable Assumptions

1. **Non-Bank National Online Lender Entity Model:** ClearPath Financial, LLC (`NMLS #194820`, `nmlsconsumeraccess.org`) is modeled as a **non-bank national online lender & card program platform**—not an FDIC-insured depository. Accordingly, mortgage disclosures enforce **SAFE Act / Reg H (`12 CFR Part 1008`)** and **HUD Fair Housing *Equal Housing Opportunity* (`42 U.S.C. §§ 3604(c), 3605`)** rather than bank-only Reg G / FDIC / *Equal Housing Lender* rules. Statutory citations reflect late-2026 consumer finance law (`12 CFR Part 1026` Reg Z, `12 CFR Part 1014` Reg N / MAP Rule, `12 CFR § 1002.4(b)` Reg B, `12 CFR § 1022.54` FCRA, `12 U.S.C. § 2607` RESPA § 8 + active Feb 2023 CFPB Advisory Opinion, active CFPB Circular 2024-07, `16 CFR Parts 255 & 465` FTC Endorsement/Reviews, CAN-SPAM, and `47 CFR § 64.1200` + **FCC 26-67** eff. Nov 25, 2026).
2. **Human-in-the-Loop Governance:** AI never autonomously publishes, rewrites in place, or approves copy. Every submitted revision is stored immutably in `asset_versions` with a `content_sha256` digest, and every status transition is attributed to a human actor.
3. **2-Tier Approval Authority & Override Friction Gate:**
   - **Compliance Reviewer (`COMPLIANCE_REVIEWER`)** handles Tier-0 batch fast-tracking, Tier-1 Analyst reviews, and `HIGH`-severity dismissals (requiring a structured rationale code + `>=15`-character justification).
   - **Legal Approver (`LEGAL_APPROVER`)** is strictly required for Tier-2 escalations and `CRITICAL` finding overrides (`>=25`-character justification). Non-waivable hard-stops (`SEC-CLOAK-01` and `ECOA-FHA-01`) prohibit `RISK_ACCEPTED_LEGAL_COUNSEL` waivers entirely.
4. **25-Month Unified Federal Audit Retention Floor:** Every audit event sets `retain_until = created_at + 25 months`, covering **Reg N (`12 CFR § 1014.5`, 24 months)**, **Reg Z (`12 CFR § 1026.25`, 2 years)**, and **Reg B (`12 CFR § 1002.12`, 25 months)** in one retention regime. Broker-dealer **SEC Rule 17a-4(f)** is explicitly *excluded* as non-applicable to non-bank consumer lending.
5. **Zero-Login Multi-Workspace Demo Isolation:** Each browser session automatically receives a UUID cookie (`cp_ws_id`) scoping all 11 mutable domain tables via composite primary keys `(workspace_id, id)` with relative `Date.now()` seed timestamps and automatic 24-hour stale-workspace pruning—so multiple interviewers testing the live URL simultaneously never overwrite each other’s rate edits, approvals, or resets.

---

## The 7 Core Features & Throughput Mapping

| # | Core Feature | Excel & Email Failure Mode Replaced | Compliance Throughput Multiplier | Primary Routes |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **Shift-Left Structured Intake, Legacy CSV & Forwarded Email Migration** | Unstructured inbox threads missing product/channel/launch metadata; stuck Excel backlogs | `<50ms` live pre-flight deflects errors while marketers type; migrates legacy trackers & forwarded emails in 1 click | `/campaigns`, `/submit`, `/api/assets/import-csv`, `/api/assets/parse-email` |
| **2** | **Hybrid Deterministic (20 Rules) + Grounded OAuth LLM Engine** | Manual eyeballing against static PDFs & tribal knowledge | Instant span-anchored citations, exact rate-card math checks, and 1-click compliant disclosure insertion | `/api/analyze`, `src/lib/engine/*` |
| **3** | **Risk-Tiered Inbox, Supervisor Pipeline Board, Team OOO & Tier-0 Fast-Track** | FIFO spreadsheets where typo fixes wait behind mortgage pages; stalled queues when reviewers are OOO | Clears clean Tier-0 items in 1 click, gives supervisors a guardrail-enforced Kanban board, auto-reroutes OOO loads | `/queue`, `/board`, `/escalations`, `/api/assets/batch-approve`, `/api/reviewers/*` |
| **4** | **Master-Detail Redline Workbench, Channel Previews, `v1→v2` Delta Diff & Precedent Memory** | `LP_v3_FINAL_v4.docx` sprawl & 3–5 vague email revision rounds | Collapses unchanged `v1` paragraphs (`Verified in v1`), checks real Search/SMS/Email limits, reuses approved copy | `/queue`, `/escalations`, `/assets/[id]`, `/api/assets/[id]/versions` |
| **5** | **Policy & Truth Hub (Live Rate Card Cascade, Editable Rulebook & Live Disclosures)** | Scattered rate sheets; stale disclaimers across campaigns and partner pages | 1-click **Rate-Card Blast Radius Cascade** across live assets + live-interpolated disclosures + editable rules | `/rates`, `/policy`, `/library`, `/api/policy/*` |
| **6** | **Post-Approval Lifecycle: Expirations, Live Affiliate URL Re-Scan & Scoped Partner Portal** | "Approve & forget" spreadsheets; unmonitored affiliate rate/disclosure drift | Reliable live URL re-scan (`/mock-affiliates/*` + SSRF-guarded external URLs), cloaked HTML detection, `/partner/[token]` remediation | `/affiliates`, `/partner/[token]`, `/api/affiliates/rescan` |
| **7** | **SHA-256 Hash-Chained Audit Log, Reg N Certificate & Live Throughput Analytics** | Multi-day examiner email archaeology; zero bottleneck visibility | Cryptographically verified audit ledger, 1-click JSON + printable Certificate export, live DB-computed TAT/SLA/First-Pass KPIs | `/analytics`, `/audit/certificate`, `/api/audit/export` |

### System Architecture

```mermaid
flowchart LR
    Intake["1. Shift-Left Intake<br/>/submit · CSV · Email · /partner/[token]"] --> Pipeline["2. 5-Stage Hybrid Compliance Pipeline<br/>Cheerio Dual-Channel → 20 Rules + Rate Card → Optional Spotlighted OAuth LLM → Quote Gate"]
    Policy["5. Policy & Truth Hub<br/>Live Rate Cards · 20+ Rules · Live Disclosures"] -.->|"Validates & Cascades"| Pipeline
    Pipeline -->|"Tier 0: Clean"| Batch["3a. Tier-0 Batch Fast-Track<br/>1-Click Approve"]
    Pipeline -->|"Tier 1 / Tier 2"| Workbench["3b. Inbox, Escalations & Supervisor Board<br/>Delta Diff · Channel Preview · Precedents · Legal Gate"]
    Batch --> Live["4. Post-Approval Monitor<br/>Expiries · Live URL Drift · SSRF Guard"]
    Workbench --> Live
    Policy -.->|"Blast Radius Cascade"| Live
    Live --> Ledger["6. Turso / libSQL (12 Tables)<br/>Workspace-Isolated + SHA-256 Audit Chain + Live KPIs"]
    Workbench --> Ledger
```

---

## Hybrid Compliance Engine, 1-Click OpenRouter OAuth PKCE & Security

### Why OpenRouter OAuth PKCE (3-Tier Zero-Friction AI Model)
OpenAI, Anthropic, and Google Gemini do not offer zero-registration public third-party web OAuth for arbitrary web apps (commercial waitlists, consumer-OAuth prohibitions, or multi-week Google scope verification). **OpenRouter OAuth PKCE** (`src/lib/oauth/openrouter.ts`) solves this cleanly with standards-compliant `S256` PKCE + CSRF `state` and dynamic `localhost` / Vercel preview callbacks:

1. **Tier A — Zero-Setup Default:** The 20-rule deterministic compliance & rate-card engine (`<50ms`) **always runs locally** with zero API keys. If `OPENROUTER_API_KEY` is configured on the server, live Hybrid AI runs automatically on Click #1 (soft-capped at `30` AI scans/hour on `google/gemini-2.5-flash`).
2. **Tier B — 1-Click OpenRouter OAuth PKCE (or Optional Direct Session Key):** Opening **`AI Settings`** in the sidebar footer (or via `⌘K`) lets any evaluator connect OpenRouter via OAuth PKCE (`/api/oauth/openrouter/start`) to unlock **Gemini 2.5 Flash**, **OpenRouter `$0` Free Router (`openrouter/free` with automatic `json_object` fallback)**, **GPT-4.1 Mini**, **Claude Haiku 4.5**, or **Claude Sonnet 4**—or optionally enter a direct OpenRouter, OpenAI, or Anthropic session key. Credentials are sealed strictly inside an **AES-256-GCM encrypted `HttpOnly; SameSite=Lax` cookie** (`cp_llm_session`, 24h TTL)—never stored in `localStorage` or the database.
3. **Tier C — Fail-Closed Degradation:** Any `401/402/429`, `>15s` timeout, or schema failure transparently degrades to `DETERMINISTIC_FALLBACK`, keeping all 20 statutory & rate-card hard-stops 100% active while disabling Tier-0 auto-approval on degraded scans.

### Security & Adversarial Robustness
Marketing review pipelines ingest untrusted third-party HTML from affiliates and ad networks, creating both consumer deception risk (FTC *.com Disclosures* hidden fine print) and indirect prompt-injection risk against AI-assisted auditors. ClearPath Review neutralizes both inside a 5-stage defense-in-depth pipeline: `src/lib/security/html-sanitizer.ts` runs dual-channel `cheerio` DOM and Unicode sanitization to separate visible consumer copy from hidden CSS (`display:none`, `visibility:hidden`, `opacity:0`, `<8px` or low-contrast fine print), HTML comments, and invisible zero-width/Unicode tag sequences (`U+E0000–U+E007F`), quarantining adversarial payloads under `SEC-CLOAK-01` (risk floor `95`, blocking Tier-0 fast-track) before any model call; `src/lib/engine/llm.ts` wraps only visible copy inside a per-request 64-bit random XML spotlight delimiter (`<UNTRUSTED_COPY_${nonce}>`) sent to a strictly **tool-less, read-only, `temperature: 0`** model; server-side post-processing enforces a closed DB rule-ID allowlist, verbatim/fuzzy (`>= 0.88`) quote offset grounding, and **deterministic hard-stop dominance** so a prompt-injected LLM can never suppress or downgrade findings or auto-approve an asset; and `src/lib/security/ssrf.ts` enforces fail-closed DNS-rebinding, RFC1918, loopback, link-local/cloud metadata (`169.254.169.254`), and IPv6-mapped IPv4 SSRF blocks across up to 3 manual redirect hops (`8s` timeout, `512 KB` body cap) on external URL scans while short-circuiting first-party `/mock-affiliates/*` demo pages.

---

## Quick Start, Local Verification & Vercel + Turso Deployment

### Zero-Config Local Run
Requires **Node.js 20+** (no Docker, no external database, no `.env` file required):

```bash
npm install
npm run dev
```

Open **`http://localhost:3000`** (redirects immediately to `/queue`). On the first request, `src/lib/db/client.ts` automatically creates `./data/clearpath.db`, bootstraps all 12 Drizzle/libSQL tables via idempotent DDL, and seeds the workspace with relative `Date.now()` timestamps.

### Tests, Typecheck & Production Build

```bash
npm test          # Vitest: 5 suites, 42 tests (14 seed assets, 5 CSV rows, Blast Radius cascade, live disclosure sync, Friction Gate, Cloaking/SSRF/SHA-256/PKCE)
npm run typecheck # Strict TypeScript check (tsc --noEmit)
npm run build     # Next.js 15 production build
```

| Test Suite | Coverage |
| :--- | :--- |
| `tests/engine-seed-matrix.test.ts` | Deterministic engine accuracy across all 14 seed assets, anti-false-positive Reg Z pair, 5 legacy CSV rows, forwarded email parser, `v1→v2` Delta Diff, Precedent Memory, and live analytics KPIs |
| `tests/rate-cascade.test.ts` | Dry-run preview & atomic execution of Personal Loan `7.49% → 7.99%` Blast Radius cascade flipping `CP-2026-012` & `CP-2026-013` while preserving SHA-256 chain integrity |
| `src/lib/policy/__tests__/interpolate-disclosure.test.ts` | Live Rate-Card dynamic disclosure interpolation across Personal Loan, Credit Card, and Mortgage products with amortization math and non-rate disclosure preservation |
| `tests/state-machine-friction.test.ts` | Role transition guards, Legal-only `CRITICAL` dismissal, non-waivable `SEC-CLOAK-01`/`ECOA-FHA-01` bans, workspace isolation, and deterministic reset |
| `tests/security-audit-oauth.test.ts` | Dual-channel HTML cloaking/IPI sanitizer, DNS/IP SSRF blocklist, quote-grounding gate, SHA-256 chain tamper detection, and OpenRouter PKCE `S256`/cookie encryption |

### 5-Step Production Deployment (Vercel Hobby Fluid Compute + Turso)

1. **Provision a free-tier Turso database:**
   ```bash
   turso db create clearpath-review
   turso db show clearpath-review --url
   turso db tokens create clearpath-review
   ```
2. **Generate a 32-byte production cookie encryption key:**
   ```bash
   openssl rand -hex 32
   ```
3. **Import the GitHub repository into Vercel** (framework preset: **Next.js**; `next.config.ts` already configures `serverExternalPackages: ["@libsql/client"]` and AI/rescan routes export `maxDuration = 30` for Fluid Compute).
4. **Configure Environment Variables in Vercel** (see `.env.example`):

   | Variable | Required in Prod | Purpose |
   | :--- | :---: | :--- |
   | `DATABASE_URL` | **Yes** | Turso libSQL URL (`libsql://clearpath-review-<org>.turso.io`) |
   | `DATABASE_AUTH_TOKEN` | **Yes** | Turso read/write auth token |
   | `COOKIE_SECRET` | **Yes** | 64-char hex key for AES-256-GCM sealing of `cp_llm_session` & PKCE state cookies |
   | `APP_ORIGIN` | Optional | Explicit public origin for OAuth callback (auto-falls back to `https://${VERCEL_URL}`) |
   | `OPENROUTER_API_KEY` | Optional | Enables Tier-A live Hybrid AI out of the box (30 scans/hr soft cap); users can always link their own account via OAuth |

5. **Deploy & Verify:** No manual schema migration command is needed—the first production request atomically runs idempotent `CREATE TABLE IF NOT EXISTS` DDL across all 12 tables and seeds each visitor’s isolated workspace on demand. Verify `/queue`, `/board`, run a `7.49% → 7.99%` Rate-Card cascade, re-scan `FastLoansReview.io`, and open an incognito window to confirm zero cross-session collision.

---

## Trade-Offs & What I'd Build Next (Beyond 24 Hours)

To deliver maximum real-world compliance depth within a 24-hour scope, several enterprise infrastructure layers were intentionally traded off in favor of zero-friction evaluation:

| Deliberate 24-Hour Trade-Off | What I'd Build Next in Production |
| :--- | :--- |
| **4-Role Perspective Switcher** instead of an auth/login wall | **Enterprise SAML / Okta SSO & Server-Enforced RBAC:** IdP-backed role claims, approval delegation limits, and multi-entity workspace segregation. |
| **Text, HTML & Structured Ad Copy Analysis** | **Multimodal Image, Banner & PDF OCR Review:** Vision/OCR extraction for display banners, social video captions, and direct-mail PDFs measuring real visual contrast & disclaimer font ratios. |
| **In-App Remediation Preview & Scoped Partner Link** | **Outbound Slack, Transactional Email & CMS Webhooks:** Automated SLA-breach escalations in Slack, outbound partner remediation emails, and CI/CMS publish-locks blocking unapproved copy from deploying. |
| **On-Demand Live URL Re-Scan + Self-Hosted Mock Affiliates** | **Scheduled Cron Affiliate Crawlers with Visual Screenshot Diffs:** Headless Playwright renders on a cron schedule catching JS-injected rate tables, viewport-dependent truncation, and above-the-fold disclosure placement. |
| **Single Non-Bank Federal Policy Baseline (`NMLS #194820`)** | **Bank-Partner Sponsor Approval Gates & State Licensing Packs:** Configurable FBO/issuing-bank sponsor sign-off stages (adding Reg G / FDIC overlays for bank-sponsored cards) and state-specific mortgage/loan disclaimer packs. |
