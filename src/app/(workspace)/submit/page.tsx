'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { FilePlus2, FileSpreadsheet, Mail } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui';
import { PreFlightStudio } from '@/components/submit/PreFlightStudio';
import { CsvImportPanel } from '@/components/submit/CsvImportPanel';
import { ForwardedEmailPanel } from '@/components/submit/ForwardedEmailPanel';

type SubmitTab = 'studio' | 'csv' | 'email';

function resolveTab(param: string | null): SubmitTab {
  if (param === 'csv') return 'csv';
  if (param === 'email') return 'email';
  return 'studio';
}

function SubmitPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const tabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = React.useState<SubmitTab>(() =>
    resolveTab(tabParam),
  );

  React.useEffect(() => {
    setActiveTab(resolveTab(tabParam));
  }, [tabParam]);

  const handleTabChange = (next: string) => {
    const resolved = resolveTab(next);
    setActiveTab(resolved);
    const url = resolved === 'studio' ? '/submit' : `/submit?tab=${resolved}`;
    router.replace(url, { scroll: false });
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-5 space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
            New Submission &amp; Shift-Left Pre-Flight
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            Deflect Reg Z, Reg N, UDAAP, and rate-card errors in &lt;50ms while
            drafting — or bridge ClearPath&apos;s legacy Excel trackers and
            forwarded emails straight into structured review.
          </p>
        </div>
      </div>

      {/* 3-Mode Intake Tabs */}
      <Tabs value={activeTab} onValueChange={handleTabChange} variant="underline">
        <TabsList>
          <TabsTrigger value="studio">
            <FilePlus2 className="h-3.5 w-3.5" />
            Single Asset Studio
          </TabsTrigger>
          <TabsTrigger value="csv">
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Import Legacy Excel / CSV Tracker
          </TabsTrigger>
          <TabsTrigger value="email">
            <Mail className="h-3.5 w-3.5" />
            Simulate Forwarded Email
          </TabsTrigger>
        </TabsList>

        <TabsContent value="studio" className="pt-4">
          <PreFlightStudio />
        </TabsContent>

        <TabsContent value="csv" className="pt-4">
          <CsvImportPanel />
        </TabsContent>

        <TabsContent value="email" className="pt-4">
          <ForwardedEmailPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function SubmitPage() {
  return (
    <React.Suspense
      fallback={
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-8 text-xs text-[#64748B]">
          Loading Shift-Left Pre-Flight Studio...
        </div>
      }
    >
      <SubmitPageInner />
    </React.Suspense>
  );
}
