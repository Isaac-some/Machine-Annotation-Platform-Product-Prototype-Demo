import type { BatchRow } from './mock-batches';
import { exportCsv, type ExportJob } from './delivery';

export const ARTIFACT_GROUPS = [
  { id: 'delivery', label: '交付文件' },
  { id: 'failed', label: '失败记录' },
  { id: 'filtered', label: '被过滤记录' },
] as const;
export type ArtifactGroup = typeof ARTIFACT_GROUPS[number]['id'];

type CsvFile = { name: string; text: string };
export type BatchArtifact = {
  id: string;
  group: ArtifactGroup;
  name: string;
  resource?: string;
  read?: () => string;
};
export type DownloadableArtifact = BatchArtifact & { read: () => string };

export function isDownloadable(file: BatchArtifact): file is DownloadableArtifact {
  return Boolean(file.read);
}

export function batchArtifacts(batch: BatchRow, jobs: ExportJob[]): BatchArtifact[] {
  const files: BatchArtifact[] = jobs
    .filter(job => job.batchId === batch.id && job.status === 'succeeded')
    .toReversed()
    .map(job => ({
      id: job.id, group: 'delivery', name: `${job.id}-batch-${batch.id}.csv`,
      resource: job.resource, read: () => exportCsv(job),
    }));
  if (batch.deliveryResource && !files.some(file => file.resource === batch.deliveryResource)) {
    files.push({ id: 'delivery-resource', group: 'delivery', name: batch.deliveryResource, resource: batch.deliveryResource });
  }
  for (const group of ['failed', 'filtered'] as const) {
    const file: CsvFile | undefined = batch.demoArtifactFiles?.[group];
    if (file) files.push({ id: group, group, name: file.name, read: () => file.text });
  }
  return files;
}

export function saveBatchFile(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
