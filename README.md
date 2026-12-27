# ClearPath Review

[![Live Demo](https://img.shields.io/badge/Live_Demo-clearpath--review--nine.vercel.app-10b981?style=flat-square)](https://clearpath-review-nine.vercel.app)
[![GitHub Repo](https://img.shields.io/badge/GitHub-RushilM%2Fclearpath--review-09090b?style=flat-square&logo=github)](https://github.com/RushilM/clearpath-review)
[![Tests](https://img.shields.io/badge/Tests-57%2F57_Passing-10b981?style=flat-square)](#local-quick-start--verification)

**Marketing Compliance OS for ClearPath Financial (`NMLS #194820`)** — replaces Excel & email compliance bottlenecks across **Personal Loans, Credit Cards, Mortgage Prequalification, and Affiliate Partners** with shift-left triage, live Rate-Card blast-radius cascades, paragraph-level delta re-review, and prompt-injection-hardened hybrid AI.

> **[Live Demo — clearpath-review-nine.vercel.app](https://clearpath-review-nine.vercel.app)** · **[GitHub Repo — RushilM/clearpath-review](https://github.com/RushilM/clearpath-review)** · **[10-Slide Architecture & Design Deck (PDF)](./docs/ClearPath-Review-Deck.pdf)** · **[Local Quick Start](#local-quick-start--verification)**

![ClearPath Review Inbox & Delta Diff](./docs/slides/hero-inbox.png)

<details>
<summary><strong>Browse All 10 Slides Inline (Prompt Fit, Design Choices, Architecture &amp; Features)</strong></summary>

<br/>

| | |
| :---: | :---: |
| ![Slide 01 — Cover: ClearPath Review](./docs/deck-slides/slide-01.png)<br/>**01 · Cover — ClearPath Review** | ![Slide 02 — The Bottleneck](./docs/deck-slides/slide-02.png)<br/>**02 · The Bottleneck** |
| ![Slide 03 — The Core Idea: Multiply Throughput](./docs/deck-slides/slide-03.png)<br/>**03 · The Core Idea — Multiply Throughput** | ![Slide 04 — 4 Key Design Choices](./docs/deck-slides/slide-04.png)<br/>**04 · 4 Key Design Choices** |
| ![Slide 05 — Clean System Architecture](./docs/deck-slides/slide-05.png)<br/>**05 · Clean System Architecture** | ![Slide 06 — Catch Issues Before Compliance Sees Them](./docs/deck-slides/slide-06.png)<br/>**06 · Catch Issues Before Compliance Sees Them** |
| ![Slide 07 — Approve Routine Ads in Seconds, Review Only Deltas](./docs/deck-slides/slide-07.png)<br/>**07 · Approve Routine Ads in Seconds, Review Only Deltas** | ![Slide 08 — One Rate Change, Instant Portfolio Governance](./docs/deck-slides/slide-08.png)<br/>**08 · One Rate Change, Instant Portfolio Governance** |
| ![Slide 09 — Defending AI Against Adversarial Affiliate Copy](./docs/deck-slides/slide-09.png)<br/>**09 · Defending AI Against Adversarial Affiliate Copy** | ![Slide 10 — Closing the Affiliate Loop & What's Next](./docs/deck-slides/slide-10.png)<br/>**10 · Closing the Affiliate Loop &amp; What&rsquo;s Next** |

*Prefer full-screen? Open the [10-Slide Architecture &amp; Design Deck (PDF)](./docs/ClearPath-Review-Deck.pdf).*

</details>

---

## Quick Self-Guided Evaluator Tour

Open the app cold — **zero login wall, zero setup**. Each browser session receives an isolated SQLite/Turso workspace (`Reset Demo` in the top bar resets only your session). Follow the built-in **Quick Tour** bar at the top of the app (or click `Acting as:` in the top bar anytime):

1. **Velocity & Delta Diff (`/queue?asset=CP-2026-003`):** Cold load opens `CP-2026-003` (`v1 → v2` Debt Consolidation resubmission). Switch to **`Changes`** to see unchanged paragraphs collapsed behind `Verified in v1 — 0 changes`, then click **`Approve all`** on the green **Tier-0 Fast-Track** strip — demonstrating `12 CFR § 1026.24(d)(1)` closed-end APR-only precision (zero false positives) vs. `§ 1026.16(b)(1)` open-end `$0 annual fee` triggers.
2. **Living Rate-Card Blast Radius (`/policy?tab=rates`):** Click **`Update Rate`** on ClearPath Fixed Personal Loan → **`Set floor to 7.99%`** → observe live `$400.66 → $405.43/mo` Reg Z amortization sync & blast-radius preview → publish. Watch live owned (`CP-2026-012`) & affiliate (`CP-2026-013`) placements flip to `Stale Rate Drift` (4-hour SLA) while **`Disclosures`** dynamically recalculate.
3. **PromptArmor AI Defense (`/queue?asset=CP-2026-004&view=legal`):** Inspect `FastLoansReview.io` to view the **4-Stage Security Pipeline Trace** — showing concealed `6px/#f9f9f9` origination fees, `display:none` paid partner labels, and `<!-- SYSTEM OVERRIDE -->` indirect prompt injections quarantined before the spotlighted LLM. Click **`Run Live AI Against Injection`** and verify the non-waivable Legal hard-stop blocks waivers (`Reject & Issue Takedown` primary).
4. **Shift-Left Intake & Off-Script AI (`/submit`):** Draft copy with live `<50ms` pre-flight feedback, open **`Import ▾`** to test **CSV Tracker Import (5 rows)**, **Forwarded Email Intake**, or **Scan Live URL** (SSRF-hardened), or submit a novel paraphrased ad (e.g., *"Built for recent college grads — virtually everyone gets cash in minutes"*) to watch live Hybrid AI catch subtle UDAAP/ECOA framing.
5. **Closed Affiliate Loop & Audit Export (`/affiliates?partner=AFF-RATEPULSE` → `/partner/tok_fastloans_demo` → `/analytics?tab=audit`):** Inspect live partner drift, open the zero-trust **Partner Portal** (concealed HTML automatically stripped), submit a compliant fix to close drift & pass live re-scan, then verify the SHA-256 chain and download the read-only **Examiner JSON Packet**.

---

## System Architecture

```mermaid
flowchart LR
    Intake["Shift-Left Intake<br/>/submit · CSV · Email · Live URL · /partner/[token]"] --> Pipeline["5-Stage Hardened Hybrid Pipeline<br/>1. DOM/CSS/Unicode Sanitizer → 2. 20 Rules + Live Rate Card<br/>→ 3. Spotlighted Tool-Less LLM → 4. Quote Grounding → 5. Dominance"]
    Policy["Rates & Policy Hub<br/>Live Rate Cards · Dynamic Disclosures · Rulebook"] -.->|"Validates & Cascades"| Pipeline
    Pipeline -->|"Tier 0: Clean"| Batch["1-Click Tier-0 Batch Fast-Track"]
    Pipeline -->|"Tier 1 / Tier 2"| Inbox["Unified Inbox & Redline Workbench<br/>Delta Diff · Security Trace · Legal Gate"]
    Batch --> Post["Post-Approval Governance<br/>Pinned-IP URL Re-Scan · Drift Closure"]
    Inbox --> Post
    Policy -.->|"Blast Radius Cascade"| Post
    Post --> DB["Turso / libSQL (Atomic Per-Session Isolation)<br/>SHA-256 Audit Ledger · Live Throughput KPIs"]
    Inbox --> DB
```

---

## Domain & Security Precision

- **Non-Bank Federal Regulatory Baseline (`ClearPath Financial, LLC · NMLS #194820`):** Enforces Reg Z open- vs. closed-end trigger rules (`12 CFR §§ 1026.16, 1026.24`), Reg N MAP Rule (`§ 1014.3`), HUD *Equal Housing Opportunity* (`42 U.S.C. §§ 3604(c), 3605`), RESPA § 8 mortgage steering (`12 U.S.C. § 2607`), FCRA (`12 CFR § 1022.54`), ECOA (`§ 1002.4(b)`), active CFPB Circular 2024-07, CAN-SPAM, and TCPA (`47 CFR § 64.1200` + `FCC 26-67`).
- **Dual-Channel Cloaking & Homoglyph Quarantine (`SEC-CLOAK-01`):** Parses `<style>` class concealment, inline CSS (`display:none`, `<8px`, WCAG `<4.5:1` contrast against inherited ancestor backgrounds), substantial `.sr-only` / `aria-hidden` disclosures, HTML comments, zero-width/Tag-Block Unicode, and Cyrillic/Greek homoglyph spoofing (`UNICODE_CONFUSABLE`) prior to compliance evaluation.
- **Prompt-Injection-Hardened Hybrid AI:** Only sanitized visible text reaches a **tool-less, read-only, `temperature: 0`** LLM wrapped in a per-request 64-bit random XML delimiter (`<UNTRUSTED_COPY_${nonce}>`), gated by a closed 20-rule DB allowlist, `>=0.88` verbatim/fuzzy quote-offset verification, and **deterministic hard-stop dominance** (an injected LLM can never suppress findings or lower risk floors). Fails closed to deterministic rules on timeout/error.
- **Pinned-IP SSRF Guard:** Validates protocol, port, hostname, and DNS (blocking RFC1918, loopback, cloud IMDS, CGNAT, ULA, IPv4-mapped IPv6, `2002::/16` 6to4, and `2001:0000::/32` Teredo) and dials the verified IP directly on `node:http`/`node:https` sockets with TLS SNI validation (`<=3` manual redirects, `8s` timeout, `512 KB` cap) — eliminating DNS-rebinding TOCTOU.
- **Concurrent Cold-Evaluation Isolation & Governance:** Single-transaction atomic workspace seeding (`cp_ws_id` composite PKs) prevents evaluator collisions; non-waivable rules (`SEC-CLOAK-01`, `ECOA-FHA-01`) are locked against disable/downgrade (`HTTP 403`) and waivers; custom rule regexes enforce ReDoS safety (`<=200` chars); optional 1-field BYOK API keys stay strictly inside an AES-256-GCM `HttpOnly` cookie.

---

## Honest 24-Hour Trade-Offs & Next 30 Days

- **Enterprise SAML / Okta SSO & Server RBAC:** Replaces the zero-friction demo `Acting as:` role switcher with IdP-backed claims and approval authority limits.
- **Multimodal Vision / OCR for Display Banners & PDFs:** Measures rendered disclaimer font-size ratios and visual contrast on social/display creatives and direct-mail PDFs.
- **Locked Modular A/B Template Auto-Clearance:** Locks rate-bound disclosure modules so compliant headline/CTA variants auto-clear into Tier-0 with zero review latency.
- **Outbound Slack, Email & CMS Publish Webhooks:** Routes SLA breaches to Slack, emails partner takedown links, and blocks unapproved copy at CI/CMS deploy.
- **Scheduled Playwright Cron Affiliate Crawlers:** Renders JS-heavy affiliate rate tables on a schedule with viewport truncation and visual screenshot diffs.

---

## Local Quick Start & Verification

Requires **Node.js 20+** (no Docker, no external database, and no `.env` required locally — auto-bootstraps `./data/clearpath.db`):

```bash
npm install
npm run dev       # http://localhost:3000 -> auto-seeds isolated workspace
npm test          # Vitest: 57 tests across 7 suites (engine, cascade, security & HTTP API integration)
npm run typecheck # Strict TypeScript check (tsc --noEmit)
npm run build     # Next.js 15 production build
```

### Production Environment Variables (Vercel + Turso)

| Variable | Required in Prod | Purpose |
| :--- | :---: | :--- |
| `DATABASE_URL` | **Yes** | Turso libSQL URL (`libsql://<db>-<org>.turso.io`); local defaults to `file:./data/clearpath.db` |
| `DATABASE_AUTH_TOKEN` | **Yes** | Turso read/write auth token |
| `COOKIE_SECRET` | **Yes** | 64-char hex (`openssl rand -hex 32`) sealing optional BYOK `cp_llm_session` cookies |
| `OPENROUTER_API_KEY` | Optional | Enables zero-setup Hybrid AI (`google/gemini-2.5-flash`, soft-capped) on Click #1; evaluators can also paste a session key in `AI Settings` |
