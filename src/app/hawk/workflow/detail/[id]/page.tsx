import { ExecutorWorkbench } from '@/components/sites/hawk/pipeline/executor-workbench';

export function generateStaticParams() {
  return [{ id: '357' }];
}

export default async function WorkflowDetailRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The source environment's workflow 357 has no corresponding local record yet.
  // Keep the source-compatible route usable in the prototype with the existing phase-two fixture.
  return <ExecutorWorkbench initialId={id === '357' ? 'phase2-live' : id} />;
}
