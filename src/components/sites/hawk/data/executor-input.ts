import type { LocalExecutor } from './local-workspace';
import type { BatchRow } from './mock-batches';
import { MAX_DEMO_INPUTS, validateDemoCount } from './executor-observation';

export const MATERIALS = {
  image: '图片', video: '视频', audio: '音频', '3d': '3D模型', other: '其他',
} satisfies Record<NonNullable<LocalExecutor['resourceType']>, string>;

export type InputMethod = 'csv' | 'keys' | 'cid' | 'batch';
export type InputDraft = {
  method: InputMethod;
  csv?: string;
  rowKeys?: string;
  cid?: string;
  batchId?: number;
  count?: number;
  cidSourceKind?: LocalExecutor['cidSourceKind'];
  runMode: NonNullable<LocalExecutor['runMode']>;
};

export function initialExecutorInput(executor: LocalExecutor): InputDraft {
  const input = executor.input ?? '';
  const runMode = executor.runMode ?? 'batch';
  const cid = /^cid:\/\//i.test(input);
  const batch = /^batch:\/\/(\d+)$/i.exec(input);
  const method = cid || runMode === 'stream' ? 'cid' : batch ? 'batch' : executor.inputRowKeys ? 'keys' : 'csv';
  return {
    method, runMode,
    csv: method === 'csv' ? input : undefined,
    rowKeys: executor.inputRowKeys?.join('\n'),
    cid: cid ? input.slice(6) : undefined,
    batchId: batch ? Number(batch[1]) : undefined,
    count: executor.inputCount ?? 1,
    cidSourceKind: executor.cidSourceKind,
  };
}

export function canInheritBatch(executor: LocalExecutor, batch: BatchRow) {
  return batch.projectId === executor.projectId && batch.executorId !== executor.id &&
    (batch.status === '已完成' || batch.status === '已导出') && batch.success > 0;
}

export function parseRowKeys(text = '') {
  return text.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
}

export function normalizeCid(raw = '') {
  const id = raw.trim().replace(/^cid:\/\//i, '');
  if (!id || /\s|:\/\/|\.csv$/i.test(id)) throw new Error('请输入有效的圈选 ID');
  return 'CID://' + id;
}

export function normalizeCsv(raw = '', previous?: string) {
  const resource = raw.trim();
  if (!/^(?:tos|local|https?):\/\/.+/i.test(resource) || (resource !== previous && !/\.csv$/i.test(resource))) {
    throw new Error('请上传 CSV 文件，或填写以 .csv 结尾的资源路径，例如 tos://目录/input.csv');
  }
  return resource;
}

/** Inactive input drafts live in the form only. Persist just the current source. */
export function resolveExecutorInput(executor: LocalExecutor, draft: InputDraft, batches: BatchRow[]) {
  if (executor.runtime?.started) {
    return { resource: executor.input!, count: executor.inputCount!, cidSourceKind: executor.cidSourceKind, inputRowKeys: executor.inputRowKeys };
  }
  if (draft.runMode === 'stream' && draft.method !== 'cid') throw new Error('流式运行仅支持导入圈选 ID');
  if (draft.method === 'batch') {
    const batch = batches.find(row => row.id === draft.batchId && canInheritBatch(executor, row));
    if (!batch) throw new Error('请选择本项目已完成或已导出且有成功结果的批次');
    return { resource: 'BATCH://' + batch.id, count: Math.min(batch.success, MAX_DEMO_INPUTS) };
  }
  if (draft.method === 'keys') {
    const inputRowKeys = parseRowKeys(draft.rowKeys);
    if (!inputRowKeys.length) throw new Error('请填写主键，每行一个');
    validateDemoCount(inputRowKeys.length);
    const unchanged = executor.input && executor.inputRowKeys?.join('\n') === inputRowKeys.join('\n');
    return { resource: unchanged ? executor.input! : 'local://rowkeys-' + Date.now() + '.csv', count: inputRowKeys.length, inputRowKeys };
  }
  const count = draft.count ?? executor.inputCount ?? 1;
  if (draft.method === 'cid') return { resource: normalizeCid(draft.cid), count, cidSourceKind: draft.cidSourceKind };
  return { resource: normalizeCsv(draft.csv, executor.input), count };
}
