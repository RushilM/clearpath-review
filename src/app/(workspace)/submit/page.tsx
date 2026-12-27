'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { PreFlightStudio } from '@/components/submit/PreFlightStudio';

function resolveImportModal(
  importParam: string | null,
  tabParam: string | null,
): 'csv' | 'email' | null {
  const value = importParam || tabParam;
  if (value === 'csv') return 'csv';
  if (value === 'email') return 'email';
  return null;
}

function SubmitPageInner() {
  const searchParams = useSearchParams();
  const reviseId = searchParams.get('revise');
  const templateId = searchParams.get('template');
  const initialImportModal = resolveImportModal(
    searchParams.get('import'),
    searchParams.get('tab'),
  );

  return (
    <PreFlightStudio
      reviseId={reviseId}
      templateId={templateId}
      initialImportModal={initialImportModal}
    />
  );
}

export default function SubmitPage() {
  return (
    <React.Suspense
      fallback={
        <div className="max-w-6xl mx-auto px-6 sm:px-8 py-6 grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-8">
          <div className="space-y-4">
            <div className="h-8 w-64 rounded bg-surface-subtle" />
            <div className="h-9 w-80 rounded bg-surface-subtle" />
            <div className="h-64 rounded-lg border border-line bg-canvas" />
          </div>
          <div className="h-44 rounded-lg border border-line bg-canvas" />
        </div>
      }
    >
      <SubmitPageInner />
    </React.Suspense>
  );
}
