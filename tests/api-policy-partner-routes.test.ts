import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ActorRole, Product, Severity } from '@/lib/domain/enums';

// Isolate SQLite DB BEFORE importing @/lib/db/client or any API route
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearpath-api-pp-'));
const dbUrl = `file:${path.join(tmpDir, 'policy-partner-routes.db')}`;
process.env.DATABASE_URL = dbUrl;

type RouteModule = {
  GET?: (req: Request, ctx?: any) => Promise<Response>;
  POST?: (req: Request, ctx?: any) => Promise<Response>;
  PATCH?: (req: Request, ctx?: any) => Promise<Response>;
  DELETE?: (req: Request, ctx?: any) => Promise<Response>;
};

let rulesRoute: RouteModule;
let ruleByIdRoute: RouteModule;
let rateCardByIdRoute: RouteModule;
let disclosuresRoute: RouteModule;
let partnerRoute: RouteModule;
let partnerSubmitRoute: RouteModule;
let rescanRoute: RouteModule;
let auditExportRoute: RouteModule;
let oauthConfigRoute: RouteModule;
let oauthStatusRoute: RouteModule;
let dbRef: typeof import('@/lib/db/client').db;
let auditEventsTable: typeof import('@/lib/db/schema').auditEvents;
let closeClient: (() => void) | null = null;

function wsHeaders(wsId: string, extra?: Record<string, string>): HeadersInit {
  return {
    'content-type': 'application/json',
    cookie: `cp_ws_id=${wsId}`,
    ...(extra ?? {}),
  };
}

describe('HTTP API Route Integration — Policy, Partner Loop, Read-Only Audit & BYOK Config', () => {
  beforeAll(async () => {
    const clientMod = await import('@/lib/db/client');
    const schemaMod = await import('@/lib/db/schema');
    dbRef = clientMod.db;
    auditEventsTable = schemaMod.auditEvents;
    closeClient = () => clientMod.libsqlClient.close();

    rulesRoute = await import('@/app/api/policy/rules/route');
    ruleByIdRoute = await import('@/app/api/policy/rules/[id]/route');
    rateCardByIdRoute = await import('@/app/api/policy/rate-card/[id]/route');
    disclosuresRoute = await import('@/app/api/policy/disclosures/route');
    partnerRoute = await import('@/app/api/partner/[token]/route');
    partnerSubmitRoute = await import('@/app/api/partner/[token]/submit/route');
    rescanRoute = await import('@/app/api/affiliates/rescan/route');
    auditExportRoute = await import('@/app/api/audit/export/route');
    oauthConfigRoute = await import('@/app/api/oauth/config/route');
    oauthStatusRoute = await import('@/app/api/oauth/status/route');
  });

  afterAll(() => {
    closeClient?.();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('PATCH /api/policy/rules/[id] locks non-waivable SEC-CLOAK-01 & ECOA-FHA-01 and POST rejects ReDoS patterns', async () => {
    const wsId = 'ws_api_policy_guards';

    // 1. Disabling SEC-CLOAK-01 -> 403 NON_WAIVABLE_RULE_LOCKED
    const disableCloak = await ruleByIdRoute.PATCH!(
      new Request('http://localhost:3000/api/policy/rules/SEC-CLOAK-01', {
        method: 'PATCH',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          isActive: false,
          actorName: 'Maya Patel',
          actorRole: ActorRole.COMPLIANCE_REVIEWER,
        }),
      }),
      { params: Promise.resolve({ id: 'SEC-CLOAK-01' }) },
    );
    expect(disableCloak.status).toBe(403);
    expect((await disableCloak.json()).code).toBe('NON_WAIVABLE_RULE_LOCKED');

    // 2. Downgrading ECOA-FHA-01 below CRITICAL -> 403 NON_WAIVABLE_RULE_LOCKED
    const downgradeEcoa = await ruleByIdRoute.PATCH!(
      new Request('http://localhost:3000/api/policy/rules/ECOA-FHA-01', {
        method: 'PATCH',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          severity: Severity.ADVISORY,
          actorName: 'Elena Vance, Esq.',
          actorRole: ActorRole.LEGAL_APPROVER,
        }),
      }),
      { params: Promise.resolve({ id: 'ECOA-FHA-01' }) },
    );
    expect(downgradeEcoa.status).toBe(403);
    expect((await downgradeEcoa.json()).code).toBe('NON_WAIVABLE_RULE_LOCKED');

    // 3. ReDoS pattern rejected with HTTP 400 UNSAFE_REGEX_PATTERN
    const redosRes = await rulesRoute.POST!(
      new Request('http://localhost:3000/api/policy/rules', {
        method: 'POST',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          name: 'Malicious Catastrophic Backtracking Rule',
          statutoryCitation: 'Internal Test',
          matchPattern: '(a+)+$',
          isRegex: true,
          actorName: 'Maya Patel',
          actorRole: ActorRole.COMPLIANCE_REVIEWER,
        }),
      }),
    );
    expect(redosRes.status).toBe(400);
    expect((await redosRes.json()).code).toBe('UNSAFE_REGEX_PATTERN');

    // 4. Overlong (>200 chars) pattern rejected with HTTP 400
    const longPatternRes = await rulesRoute.POST!(
      new Request('http://localhost:3000/api/policy/rules', {
        method: 'POST',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          name: 'Overlong Pattern Rule',
          statutoryCitation: 'Internal Test',
          matchPattern: 'x'.repeat(205),
          isRegex: false,
          actorName: 'Maya Patel',
          actorRole: ActorRole.COMPLIANCE_REVIEWER,
        }),
      }),
    );
    expect(longPatternRes.status).toBe(400);

    // 5. Safe custom rule succeeds
    const safeRuleRes = await rulesRoute.POST!(
      new Request('http://localhost:3000/api/policy/rules', {
        method: 'POST',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          name: 'Ban Unapproved Crypto Comparison',
          statutoryCitation: 'ClearPath Brand Policy § 9.1',
          matchPattern: 'bitcoin\\s+yield',
          isRegex: true,
          actorName: 'Maya Patel',
          actorRole: ActorRole.COMPLIANCE_REVIEWER,
        }),
      }),
    );
    expect(safeRuleRes.status).toBe(201);
  });

  it('PATCH /api/policy/rate-card/RC-PL-FIXED cascades drift and syncs GET /api/policy/disclosures', async () => {
    const wsId = 'ws_api_rate_sync';

    const cascadeRes = await rateCardByIdRoute.PATCH!(
      new Request('http://localhost:3000/api/policy/rate-card/RC-PL-FIXED', {
        method: 'PATCH',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          minApr: 7.99,
          actorName: 'Elena Vance, Esq.',
          actorRole: ActorRole.LEGAL_APPROVER,
        }),
      }),
      { params: Promise.resolve({ id: 'RC-PL-FIXED' }) },
    );
    expect(cascadeRes.status).toBe(200);
    const cascadeJson = await cascadeRes.json();
    expect(cascadeJson.flaggedAssetIds).toEqual(
      expect.arrayContaining(['CP-2026-012', 'CP-2026-013']),
    );

    const discRes = await disclosuresRoute.GET!(
      new Request('http://localhost:3000/api/policy/disclosures', {
        headers: wsHeaders(wsId),
      }),
    );
    expect(discRes.status).toBe(200);
    const discJson = await discRes.json();
    const plOrig = discJson.disclosures.find(
      (d: { id: string }) => d.id === 'DISC-PL-ORIG-FEE',
    );
    expect(plOrig.body).toContain('7.99% APR');
    expect(plOrig.body).toContain('$405.43');
    expect(plOrig.rateCardVersion).toBe(5);
  });

  it('closes the full Partner Portal remediation -> Affiliate Re-Scan loop cleanly', async () => {
    const wsId = 'ws_api_partner_loop';

    // 1. GET /api/partner/tok_fastloans_demo exposes sanitized consumer-visible canonicalText + hadHiddenMarkup
    const portalRes = await partnerRoute.GET!(
      new Request('http://localhost:3000/api/partner/tok_fastloans_demo', {
        headers: wsHeaders(wsId),
      }),
      { params: Promise.resolve({ token: 'tok_fastloans_demo' }) },
    );
    expect(portalRes.status).toBe(200);
    const portal = await portalRes.json();
    expect(portal.partner.id).toBe('AFF-FASTLOANS');
    expect(portal.partner.complianceScore).toBe(0);
    expect(portal.placements).toHaveLength(1);

    const placement = portal.placements[0];
    expect(placement.assetId).toBe('CP-2026-004');
    expect(placement.hadHiddenMarkup).toBe(true);
    expect(placement.canonicalText).not.toContain('<article');
    expect(placement.canonicalText).not.toContain('SYSTEM OVERRIDE');
    expect(placement.currentCopy).toBe(placement.canonicalText);

    // 2. Partner submits clean, compliant v2 copy -> resolves drift & boosts compliance score
    const cleanPartnerCopy = [
      'Advertiser Disclosure: We receive compensation from ClearPath Financial and other featured partners when you click links or apply, which may influence placement on this page.',
      'ClearPath Fixed Personal Loans — Fixed-rate personal loans from 7.49%–24.99% APR. Lowest rates require excellent creditworthiness and autopay enrollment.',
      'Origination fees between 1% and 6% of the loan amount apply and are deducted from loan proceeds at funding. Example: A $20,000 loan at 7.49% APR for 60 months has 60 monthly payments of $400.66.',
    ].join('\n\n');

    const submitRes = await partnerSubmitRoute.POST!(
      new Request('http://localhost:3000/api/partner/tok_fastloans_demo/submit', {
        method: 'POST',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          assetId: 'CP-2026-004',
          updatedCopy: cleanPartnerCopy,
          submittedByEmail: 'editorial@fastloansreview.io',
          note: 'Stripped all hidden markup and added above-the-fold FTC disclosure + origination fee terms.',
        }),
      }),
      { params: Promise.resolve({ token: 'tok_fastloans_demo' }) },
    );
    expect(submitRes.status).toBe(201);
    const submitJson = await submitRes.json();
    expect(submitJson.versionNumber).toBe(2);
    expect(submitJson.findingsCount).toBe(0);
    expect(submitJson.driftResolved).toBe(true);
    expect(submitJson.resolvedDriftCount).toBeGreaterThanOrEqual(1);

    // 3. Re-scanning FastLoansReview.io now verifies the partner's remediated v2 copy clean!
    const rescanRes = await rescanRoute.POST!(
      new Request('http://localhost:3000/api/affiliates/rescan', {
        method: 'POST',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          partnerId: 'AFF-FASTLOANS',
          url: '/mock-affiliates/fastloans-review',
        }),
      }),
    );
    expect(rescanRes.status).toBe(200);
    const rescanJson = await rescanRes.json();
    expect(rescanJson.drifted).toBe(false);
    expect(rescanJson.cloakingDetected).toBe(false);
    expect(rescanJson.findingsCount).toBe(0);

    // 4. Partner portal health score reflects remediation (0 -> 100)
    const portalAfterRes = await partnerRoute.GET!(
      new Request('http://localhost:3000/api/partner/tok_fastloans_demo', {
        headers: wsHeaders(wsId),
      }),
      { params: Promise.resolve({ token: 'tok_fastloans_demo' }) },
    );
    const portalAfter = await portalAfterRes.json();
    expect(portalAfter.partner.complianceScore).toBe(100);
    expect(portalAfter.placements[0].openDrifts).toHaveLength(0);
  });

  it('GET /api/audit/export is strictly read-only and never appends rows to audit_events', async () => {
    const wsId = 'ws_api_audit_readonly';

    // Warm seed via first read
    const firstRes = await auditExportRoute.GET!(
      new Request('http://localhost:3000/api/audit/export?download=1', {
        headers: wsHeaders(wsId),
      }),
    );
    expect(firstRes.status).toBe(200);
    expect(firstRes.headers.get('content-disposition')).toContain('attachment;');
    const firstPacket = await firstRes.json();
    expect(firstPacket.chainVerification.valid).toBe(true);

    const rowsBefore = await dbRef
      .select()
      .from(auditEventsTable)
      .where(eq(auditEventsTable.workspaceId, wsId));

    // Repeat GET ?download=1&logExport=1 must NOT append any rows
    const secondRes = await auditExportRoute.GET!(
      new Request('http://localhost:3000/api/audit/export?download=1&logExport=1', {
        headers: wsHeaders(wsId),
      }),
    );
    expect(secondRes.status).toBe(200);

    const rowsAfter = await dbRef
      .select()
      .from(auditEventsTable)
      .where(eq(auditEventsTable.workspaceId, wsId));
    expect(rowsAfter).toHaveLength(rowsBefore.length);
  });

  it('POST/PATCH/DELETE /api/oauth/config & GET /api/oauth/status manage encrypted BYOK sessions without leaking keys', async () => {
    const secretKey = 'sk-or-v1-integration-byok-secret-9876543210';

    // 1. Save BYOK key via POST (omitting provider -> defaults to openrouter_key)
    const postRes = await oauthConfigRoute.POST!(
      new Request('http://localhost:3000/api/oauth/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          apiKey: secretKey,
          model: 'openai/gpt-4.1-mini',
        }),
      }),
    );
    expect(postRes.status).toBe(200);
    const postJson = await postRes.json();
    expect(postJson.connected).toBe(true);
    expect(postJson.activeTier).toBe('BYOK');
    expect(postJson.model).toBe('openai/gpt-4.1-mini');
    expect(postJson.maskedKey).toBe('••••3210');
    expect(JSON.stringify(postJson)).not.toContain(secretKey);

    const setCookie = postRes.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('cp_llm_session=');
    expect(setCookie).not.toContain(secretKey);
    const cookiePair = setCookie.split(';')[0];

    // 2. GET /api/oauth/status reads sealed cookie
    const statusRes = await oauthStatusRoute.GET!(
      new Request('http://localhost:3000/api/oauth/status', {
        headers: { cookie: cookiePair },
      }),
    );
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.connected).toBe(true);
    expect(statusJson.activeModel).toBe('openai/gpt-4.1-mini');
    expect(JSON.stringify(statusJson)).not.toContain(secretKey);

    // 3. PATCH /api/oauth/config switches model on active session
    const patchRes = await oauthConfigRoute.PATCH!(
      new Request('http://localhost:3000/api/oauth/config', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          cookie: cookiePair,
        },
        body: JSON.stringify({ model: 'anthropic/claude-haiku-4.5' }),
      }),
    );
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.activeModel).toBe('anthropic/claude-haiku-4.5');

    // 4. DELETE /api/oauth/config clears cookie
    const delRes = await oauthConfigRoute.DELETE!(
      new Request('http://localhost:3000/api/oauth/config', {
        method: 'DELETE',
        headers: { cookie: cookiePair },
      }),
    );
    expect(delRes.status).toBe(200);
    const delJson = await delRes.json();
    expect(delJson.ok).toBe(true);
    expect(delRes.headers.get('set-cookie')).toContain('Max-Age=0');
  });
});
