import { demoStorage } from '../../../../lib/demo-storage';
import { WORKSPACE_KEY } from '../../../../lib/operator-publication';
export { WORKSPACE_KEY };
import { normalizeExecutorTarget } from './executor-target';
import { PIPELINE_GROUPS, type PipelineDraft, type PipelineGroup } from './mock-pipelines';
import { useSyncExternalStore } from 'react';
import { PROJECTS, type ProjectRow } from './mock-projects';
import { BATCHES, type BatchRow } from './mock-batches';
import type { TrialInstance } from './trial-instances';
import type { ExecutorSettings } from './executor-settings';
import { normalizeProjectAssociations } from './workspace-projects';
import { withAsyncNoticeExamples, withMessageExamples, withNoticeHistory, type StoredNotice } from './message-center';
import type { DeliveryMode, ExportJob } from './delivery';
import type { StreamPolicy, StreamRun } from './executor-streaming';

export interface LocalExecutor {
  branchRun?: import('./executor-branch-run').BranchRun;
  links?: import('./executor-topology').WorkflowLink[];
  fieldMappings?: Record<string, Record<string, string>>;
  branchTargets?: Record<string, number>;
  totalTarget?: number;
  branchUnitLimits?: Record<string, number>;
  minimumCostSamples?: number;
  referenceUnitCost?: number;
  batchCostLimit?: number;
  speedHistory?: Record<string, number[]>;
  phase3Demo?: 'input' | 'branch' | 'pause' | 'total' | 'batch' | 'speed' | 'no-history' | 'unmatched' | 'quota' | 'round-robin';
  limitChanges?: { at: number; actor: string; previous: string; next: string }[];
  pmcBridge?: import('./pmc-bridge').PmcBridge;
  runMode?: 'batch' | 'stream';
  streamPolicy?: StreamPolicy;
  stream?: StreamRun;
  clonedFrom?: string;
  notification?: { baseline: number; reminder: number; stop: number; recipients: string };
  costFeedback?: { kind: 'accuracy' | 'missed'; eventId?: string; batchId?: number; text: string; at: number }[];
  deliveryMode?: Exclude<DeliveryMode, 'none'>;
  id: string; name: string; description: string; projectId?: number;
  purpose?: 'trial'; sourceDraftId?: string;
  source: 'selection' | 'canvas'; flowIds: string[]; flows: PipelineDraft[];
  input?: string; concurrency?: number; updatedAt?: string;
  inputCount?: number;
  cidSourceKind?: import('./executor-streaming').CidSourceKind;
  inputRowKeys?: string[];
  resourceType?: 'video' | 'image' | 'audio' | '3d' | 'other';
  settings?: ExecutorSettings;
  runtime?: {
    batchIds: number[];
    currentIndex: number;
    state: 'ready' | 'running' | 'paused' | 'waiting' | 'completed' | 'ended';
    phase: 'processing' | 'exporting' | 'retrying' | 'review';
    started: boolean;
    reason?: string;
    retryCounts?: Record<string, number>;
    retryRemaining?: number;
    urgent?: boolean;
  };
}
export interface LocalWorkspace { executorTemplates?: import('./executor-topology').ExecutorTemplate[]; noticeHistory?: StoredNotice[]; lastSimulationTick?: number; exportJobs?: ExportJob[]; trialRuns?: TrialInstance[]; groups: PipelineGroup[]; executors: LocalExecutor[]; projects: ProjectRow[]; batches: BatchRow[]; }
export const WORKSPACE_EVENT = 'hawk-workspace-change';
export const WORKSPACE_ERROR_EVENT = 'hawk-workspace-storage-error';
export const WORKSPACE_RESUME_EVENT = 'hawk-workspace-runtime-resume';
const initialWorkspace = (): LocalWorkspace => withNoticeHistory(
  withAsyncNoticeExamples(withMessageExamples({ groups: PIPELINE_GROUPS, executors: [], projects: PROJECTS, batches: BATCHES })),
);
function decodeWorkspace(raw: string): LocalWorkspace {
  const parsed = JSON.parse(raw) as Partial<LocalWorkspace> | null;
  parsed?.executors?.forEach(normalizeExecutorTarget);
  return normalizeProjectAssociations(parsed && Array.isArray(parsed.groups) && Array.isArray(parsed.executors)
    ? withNoticeHistory(withAsyncNoticeExamples(withMessageExamples({ groups: PIPELINE_GROUPS, executors: [], projects: PROJECTS, batches: BATCHES, ...parsed })))
    : initialWorkspace());
}
const serverSnapshot = initialWorkspace();
let workspaceCache: LocalWorkspace | undefined;
function announceChange() { window.dispatchEvent(new Event(WORKSPACE_EVENT)); }
function readBaseWorkspace() {
  try { return decodeWorkspace(demoStorage.getItem(WORKSPACE_KEY) ?? 'null'); }
  catch { return initialWorkspace(); }
}

export function compactWorkspace(workspace: LocalWorkspace): LocalWorkspace {
  return { ...workspace, batches: workspace.batches.map(batch => Object.fromEntries(Object.entries(batch).filter(([key]) => key !== 'results')) as BatchRow) };
}

export function mergeWorkspaceResults(workspace: LocalWorkspace, records: { batchId: number; results: NonNullable<BatchRow['results']> }[]): LocalWorkspace {
  const byBatch = new Map(records.map(record => [record.batchId, record.results]));
  return { ...workspace, batches: workspace.batches.map(batch => byBatch.has(batch.id) ? { ...batch, results: byBatch.get(batch.id)! } : batch) };
}

function mergeMissingResults(workspace: LocalWorkspace, previous: LocalWorkspace) {
  const existing = new Map(previous.batches.filter(batch => batch.results !== undefined).map(batch => [batch.id, batch.results!]));
  return { ...workspace, batches: workspace.batches.map(batch => batch.results === undefined && existing.has(batch.id) ? { ...batch, results: existing.get(batch.id) } : batch) };
}

const subscribe = (listener: () => void) => {
  const onStorage = (event: StorageEvent) => {
    // The embedded editor can update compact metadata in the same temporary tab.
    if (event.key !== WORKSPACE_KEY) return;
    workspaceCache = mergeMissingResults(readBaseWorkspace(), workspaceCache ?? initialWorkspace());
    listener();
  };
  window.addEventListener(WORKSPACE_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(WORKSPACE_EVENT, listener); window.removeEventListener('storage', onStorage); };
};
const snapshot = () => {
  if (typeof window === 'undefined') return serverSnapshot;
  return workspaceCache ??= readBaseWorkspace();
};
export function useWorkspace(): LocalWorkspace {
  return useSyncExternalStore(subscribe, snapshot, () => serverSnapshot);
}

export function readWorkspace(): LocalWorkspace {
  if (typeof window === 'undefined') return initialWorkspace();
  return workspaceCache ??= readBaseWorkspace();
}
export function writeWorkspace(next: LocalWorkspace): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  const previous = readWorkspace();
  const normalized = withNoticeHistory(normalizeProjectAssociations(next), previous);
  // Results remain in memory; only compact metadata is shared with the editor iframe.
  workspaceCache = mergeMissingResults(normalized, previous);
  demoStorage.setItem(WORKSPACE_KEY, JSON.stringify(compactWorkspace(workspaceCache)));
  announceChange();
  return Promise.resolve(true);
}
export function saveExecutor(executor: LocalExecutor) {
  const current = readWorkspace();
  writeWorkspace({ ...current, executors: [{ ...executor, updatedAt: new Date().toISOString() }, ...current.executors.filter(item => item.id !== executor.id)] });
}
export function publishedFlows() {
  return readWorkspace().groups.flatMap(group => group.drafts.filter(flow => flow.status === 'published'));
}

export function matchesCreatedAt(value: string, filter: string): boolean {
  if (filter === '所有时间') return true;
  const date = new Date(value.replace(' ', 'T'));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const from = filter === '今天' ? today : filter.includes('7') ? new Date(today.getTime() - 7 * 86400000) : filter.includes('30') ? new Date(today.getTime() - 30 * 86400000) : new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
  return date >= from && date <= now;
}
