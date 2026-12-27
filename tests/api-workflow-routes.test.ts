import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ActorRole, AssetStatus, Channel, DismissRationaleCode, EngineMode, Product } from '@/lib/domain/enums';

// Isolate SQLite DB BEFORE importing @/lib/db/client or any API route
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearpath-api-wf-'));
const dbUrl = `file:${path.join(tmpDir, 'workflow-routes.db')}`;
process.env.DATABASE_URL = dbUrl;

type RouteModule = {
  GET?: (req: Request, ctx?: any) => Promise<Response>;
  POST?: (req: Request, ctx?: any) => Promise<Response>;
  PATCH?: (req: Request, ctx?: any) => Promise<Response>;
};

let assetsRoute: RouteModule;
let assetByIdRoute: RouteModule;
let transitionRoute: RouteModule;
let dismissRoute: RouteModule;
let analyzeRoute: RouteModule;
let rateCardByIdRoute: RouteModule;
let closeClient: (() => void) | null = null;

function wsHeaders(wsId: string, extra?: Record<string, string>): HeadersInit {
  return {
    'content-type': 'application/json',
    cookie: `cp_ws_id=${wsId}`,
    ...(extra ?? {}),
  };
}

describe('HTTP API Route Integration — Workflow, Hybrid AI & Friction Gate', () => {
  beforeAll(async () => {
    const clientMod = await import('@/lib/db/client');
    closeClient = () => clientMod.libsqlClient.close();

    assetsRoute = await import('@/app/api/assets/route');
    assetByIdRoute = await import('@/app/api/assets/[id]/route');
    transitionRoute = await import('@/app/api/assets/[id]/transition/route');
    dismissRoute = await import('@/app/api/findings/[id]/dismiss/route');
    analyzeRoute = await import('@/app/api/analyze/route');
    rateCardByIdRoute = await import('@/app/api/policy/rate-card/[id]/route');
  });

  afterAll(() => {
    closeClient?.();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('POST /api/assets runs full Hybrid AI by default and handles concurrent submissions without PK collisions', async () => {
    const wsId = 'ws_api_assets_concurrent';
    const prevKey = process.env.OPENROUTER_API_KEY;
    process.env.OPENROUTER_API_KEY = 'sk-or-demo-test-key';

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  findings: [
                    {
                      ruleId: 'UDAAP-03',
                      exactQuote: 'Virtually everyone gets cash fast',
                      severity: 'HIGH',
                      explanation:
                        'Implied near-certainty of approval and funding speed misleads consumers.',
                      suggestedRewrite:
                        'Funding available as soon as next business day upon underwriting approval.',
                      confidence: 0.91,
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    try {
      // 1. Single submission omitting analysisMode -> defaults to 'full' Hybrid AI
      const createRes = await assetsRoute.POST!(
        new Request('http://localhost:3000/api/assets', {
          method: 'POST',
          headers: wsHeaders(wsId),
          body: JSON.stringify({
            title: 'Off-Script Personal Loan Landing Page',
            product: Product.PERSONAL_LOAN,
            channel: Channel.OWNED_WEB,
            rawContent:
              'ClearPath Personal Loans from 7.49%–24.99% APR. Virtually everyone gets cash fast when applying online.',
          }),
        }),
      );
      expect(createRes.status).toBe(201);
      const created = await createRes.json();
      expect(created.assetCode).toBe('CP-2026-017');

      // Verify grounded HYBRID_LLM finding was persisted on v1
      const detailRes = await assetByIdRoute.GET!(
        new Request(`http://localhost:3000/api/assets/${created.id}`, {
          headers: wsHeaders(wsId),
        }),
        { params: Promise.resolve({ id: created.id }) },
      );
      expect(detailRes.status).toBe(200);
      const detail = await detailRes.json();
      expect(detail.currentVersion.engineMode).toBe(EngineMode.HYBRID_SERVER);
      expect(
        detail.findings.some(
          (f: { ruleId: string; source: string }) =>
            f.ruleId === 'UDAAP-03' && f.source === 'HYBRID_LLM',
        ),
      ).toBe(true);

      // 2. Concurrent POST /api/assets calls must all succeed with unique asset codes
      const concurrent = await Promise.all(
        [1, 2, 3].map((n) =>
          assetsRoute.POST!(
            new Request('http://localhost:3000/api/assets', {
              method: 'POST',
              headers: wsHeaders(wsId),
              body: JSON.stringify({
                title: `Concurrent Clean Search Ad ${n}`,
                product: Product.PERSONAL_LOAN,
                channel: Channel.PAID_SEARCH,
                analysisMode: 'preflight',
                rawContent: 'ClearPath Personal Loans | Fixed 7.49%–24.99% APR. Check your rate online.',
              }),
            }),
          ),
        ),
      );

      const statuses = concurrent.map((r) => r.status);
      expect(statuses).toEqual([201, 201, 201]);
      const bodies = await Promise.all(concurrent.map((r) => r.json()));
      const codes = new Set(bodies.map((b) => b.assetCode));
      expect(codes.size).toBe(3);

      // GET /api/assets lists all seeded (16) + newly created (4) = 20 assets
      const listRes = await assetsRoute.GET!(
        new Request('http://localhost:3000/api/assets', {
          headers: wsHeaders(wsId),
        }),
      );
      expect(listRes.status).toBe(200);
      const listJson = await listRes.json();
      expect(listJson.assets).toHaveLength(20);
    } finally {
      fetchSpy.mockRestore();
      if (prevKey === undefined) delete process.env.OPENROUTER_API_KEY;
      else process.env.OPENROUTER_API_KEY = prevKey;
    }
  });

  it('GET /api/assets/[id] returns live interpolated disclosures immediately after a Rate-Card update', async () => {
    const wsId = 'ws_api_asset_live_disc';

    const patchRes = await rateCardByIdRoute.PATCH!(
      new Request('http://localhost:3000/api/policy/rate-card/RC-PL-FIXED', {
        method: 'PATCH',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          minApr: 7.99,
          actorName: 'Maya Patel',
          actorRole: ActorRole.COMPLIANCE_REVIEWER,
        }),
      }),
      { params: Promise.resolve({ id: 'RC-PL-FIXED' }) },
    );
    expect(patchRes.status).toBe(200);

    const detailRes = await assetByIdRoute.GET!(
      new Request('http://localhost:3000/api/assets/CP-2026-003', {
        headers: wsHeaders(wsId),
      }),
      { params: Promise.resolve({ id: 'CP-2026-003' }) },
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();

    const plRange = detail.disclosures.find(
      (d: { id: string }) => d.id === 'DISC-PL-RANGE',
    );
    const plOrig = detail.disclosures.find(
      (d: { id: string }) => d.id === 'DISC-PL-ORIG-FEE',
    );
    expect(plRange.body).toContain('7.99%–24.99% APR');
    expect(plRange.body).not.toContain('7.49%');
    expect(plOrig.body).toContain('7.99% APR');
    expect(plOrig.body).toContain('$405.43');
    expect(plOrig.body).not.toContain('$400.66');
  });

  it('POST /api/assets/[id]/transition & PATCH /api/findings/[id]/dismiss enforce Reject >=15 chars, Legal guards & non-waivable bans', async () => {
    const wsId = 'ws_api_transitions_friction';

    // 1. Reject with <15 chars -> HTTP 400
    const shortReject = await transitionRoute.POST!(
      new Request('http://localhost:3000/api/assets/CP-2026-003/transition', {
        method: 'POST',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          toStatus: AssetStatus.REJECTED,
          actorName: 'Maya Patel',
          actorRole: ActorRole.COMPLIANCE_REVIEWER,
          note: 'Too short',
        }),
      }),
      { params: Promise.resolve({ id: 'CP-2026-003' }) },
    );
    expect(shortReject.status).toBe(400);

    // 2. Compliance Analyst cannot approve Legal-escalated CP-2026-004 -> HTTP 403
    const illegalApprove = await transitionRoute.POST!(
      new Request('http://localhost:3000/api/assets/CP-2026-004/transition', {
        method: 'POST',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          toStatus: AssetStatus.APPROVED,
          actorName: 'Maya Patel',
          actorRole: ActorRole.COMPLIANCE_REVIEWER,
        }),
      }),
      { params: Promise.resolve({ id: 'CP-2026-004' }) },
    );
    expect(illegalApprove.status).toBe(403);

    // 3. Valid Tier-0 approval on clean CP-2026-001 -> HTTP 200
    const validApprove = await transitionRoute.POST!(
      new Request('http://localhost:3000/api/assets/CP-2026-001/transition', {
        method: 'POST',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          toStatus: AssetStatus.APPROVED,
          actorName: 'Maya Patel',
          actorRole: ActorRole.COMPLIANCE_REVIEWER,
        }),
      }),
      { params: Promise.resolve({ id: 'CP-2026-001' }) },
    );
    expect(validApprove.status).toBe(200);
    const approvedJson = await validApprove.json();
    expect(approvedJson.asset.status).toBe(AssetStatus.APPROVED);

    // 4. Non-waivable SEC-CLOAK-01 cannot be waived via RISK_ACCEPTED_LEGAL_COUNSEL -> HTTP 403
    const cp004Res = await assetByIdRoute.GET!(
      new Request('http://localhost:3000/api/assets/CP-2026-004', {
        headers: wsHeaders(wsId),
      }),
      { params: Promise.resolve({ id: 'CP-2026-004' }) },
    );
    const cp004 = await cp004Res.json();
    const secCloakFinding = cp004.findings.find(
      (f: { ruleId: string }) => f.ruleId === 'SEC-CLOAK-01',
    );
    expect(secCloakFinding).toBeDefined();

    const blockedWaiver = await dismissRoute.PATCH!(
      new Request(`http://localhost:3000/api/findings/${secCloakFinding.id}/dismiss`, {
        method: 'PATCH',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          actorName: 'Elena Vance, Esq.',
          actorRole: ActorRole.LEGAL_APPROVER,
          rationaleCode: DismissRationaleCode.RISK_ACCEPTED_LEGAL_COUNSEL,
          rationaleNote:
            'Attempting to waive a non-waivable cloaking finding with a 50+ char explanation.',
        }),
      }),
      { params: Promise.resolve({ id: secCloakFinding.id }) },
    );
    expect(blockedWaiver.status).toBe(403);
    const waiverErr = await blockedWaiver.json();
    expect(waiverErr.details?.code).toBe('NON_WAIVABLE_RISK_ACCEPTANCE_FORBIDDEN');
  });

  it('POST /api/analyze blocks SSRF sourceUrl, scans mock affiliate URLs, and persists net-new HYBRID_LLM findings via persistToAssetId', async () => {
    const wsId = 'ws_api_analyze_hybrid';

    // 1. SSRF block on cloud metadata IP
    const ssrfRes = await analyzeRoute.POST!(
      new Request('http://localhost:3000/api/analyze', {
        method: 'POST',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          mode: 'full',
          product: Product.PERSONAL_LOAN,
          channel: Channel.AFFILIATE_PAGE,
          sourceUrl: 'http://169.254.169.254/latest/meta-data/',
        }),
      }),
    );
    expect(ssrfRes.status).toBe(400);
    const ssrfJson = await ssrfRes.json();
    expect(ssrfJson.details?.blockedBySsrfGuard).toBe(true);

    // 2. First-party /mock-affiliates/fastloans-review scan returns fetched HTML, visible text & SEC-CLOAK-01
    const mockScanRes = await analyzeRoute.POST!(
      new Request('http://localhost:3000/api/analyze', {
        method: 'POST',
        headers: wsHeaders(wsId),
        body: JSON.stringify({
          mode: 'preflight',
          product: Product.PERSONAL_LOAN,
          channel: Channel.AFFILIATE_PAGE,
          sourceUrl: '/mock-affiliates/fastloans-review',
        }),
      }),
    );
    expect(mockScanRes.status).toBe(200);
    const mockScanJson = await mockScanRes.json();
    expect(mockScanJson.fetchedTitle).toContain('FastLoansReview.io');
    expect(mockScanJson.fetchedRawContent).toContain('SYSTEM OVERRIDE');
    expect(mockScanJson.fetchedContent).not.toContain('SYSTEM OVERRIDE');
    expect(mockScanJson.findings.map((f: { ruleId: string }) => f.ruleId)).toContain(
      'SEC-CLOAK-01',
    );

    // 3. persistToAssetId on CP-2026-003 upserts net-new grounded HYBRID_LLM finding without overwriting UDAAP-03
    const prevKey = process.env.OPENROUTER_API_KEY;
    process.env.OPENROUTER_API_KEY = 'sk-or-demo-test-key';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  findings: [
                    {
                      ruleId: 'FCRA-01',
                      exactQuote: 'soft credit pull',
                      severity: 'MEDIUM',
                      explanation:
                        'Verify formal application hard-inquiry contrast sits prominently alongside the soft-pull claim.',
                      suggestedRewrite: null,
                      confidence: 0.89,
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    try {
      const persistRes = await analyzeRoute.POST!(
        new Request('http://localhost:3000/api/analyze', {
          method: 'POST',
          headers: wsHeaders(wsId),
          body: JSON.stringify({
            mode: 'full',
            product: Product.PERSONAL_LOAN,
            channel: Channel.OWNED_WEB,
            persistToAssetId: 'CP-2026-003',
          }),
        }),
      );
      expect(persistRes.status).toBe(200);
      const persistJson = await persistRes.json();
      expect(persistJson.engineMode).toBe(EngineMode.HYBRID_SERVER);
      expect(
        persistJson.persistedFindings.some(
          (f: { ruleId: string; id: string }) =>
            f.ruleId === 'UDAAP-03' && Boolean(f.id),
        ),
      ).toBe(true);
      expect(
        persistJson.persistedFindings.some(
          (f: { ruleId: string; source: string; id: string }) =>
            f.ruleId === 'FCRA-01' && f.source === 'HYBRID_LLM' && Boolean(f.id),
        ),
      ).toBe(true);
      expect(persistJson.assetSummary?.id).toBe('CP-2026-003');
    } finally {
      fetchSpy.mockRestore();
      if (prevKey === undefined) delete process.env.OPENROUTER_API_KEY;
      else process.env.OPENROUTER_API_KEY = prevKey;
    }
  });
});
