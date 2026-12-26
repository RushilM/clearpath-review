import { NextResponse } from 'next/server';
import { getLlmStatusDTO } from '@/lib/oauth/openrouter';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const status = getLlmStatusDTO(request.headers.get('cookie'));
    return NextResponse.json(status, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    console.error(
      '[GET /api/oauth/status] error:',
      err instanceof Error ? err.message : 'Unexpected error',
    );
    return NextResponse.json(
      { error: 'Failed to read LLM engine status.' },
      { status: 500 },
    );
  }
}
