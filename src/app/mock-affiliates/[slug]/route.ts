import { NextResponse } from 'next/server';
import {
  isMockAffiliateSlug,
  renderMockAffiliateHtml,
} from '@/lib/engine/mock-affiliates';

export const runtime = 'nodejs';

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const normalized = slug.trim().toLowerCase();

  if (!isMockAffiliateSlug(normalized)) {
    return new NextResponse('Mock affiliate page not found.', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  const html = renderMockAffiliateHtml(normalized);
  return new NextResponse(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
