import { WorkbenchClient } from '@/components/workbench/WorkbenchClient';

export default async function AssetWorkbenchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <WorkbenchClient assetId={decodeURIComponent(id)} />;
}
