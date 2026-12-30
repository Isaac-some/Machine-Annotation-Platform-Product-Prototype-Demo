'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import type { BatchRow } from './mock-batches';
import { beijingTime, serializeCsv } from './delivery';

// Simulated MAAS responses and platform records for the cost prototype.
export const MAAS_PROJECT_ID = 234;
export const MAAS_EXAMPLE = 'maas-cost';
export const MAAS_PROJECT_PATH = `/hawk/project/detail/?id=${MAAS_PROJECT_ID}&example=${MAAS_EXAMPLE}`;
export const MAAS_BATCH_ID = 5801;
const MAAS_REVIEW_BATCH_ID = 5799;
export const MAAS_PROJECT_BATCH_IDS: readonly number[] = [MAAS_BATCH_ID, MAAS_REVIEW_BATCH_ID];
export const maasBatchPath = (batchId = MAAS_BATCH_ID) => `/hawk/project/batch/?id=${MAAS_PROJECT_ID}&batchId=${batchId}&example=${MAAS_EXAMPLE}`;

export const MAAS_PRICE_LABEL = '按刊例价统计';
export const MAAS_KEY_LIMIT_ISSUE = {
  code: 'MAAS_KEY_LIMIT_REACHED',
  title: 'MAAS 租户的 Key 数量已达上限',
  message: '该租户已使用 500 / 500 个 Key，无法自动创建新的 Key，当前算子的模型调用未发出。请联系 MAAS 租户管理员处理。',
};

type Phase = 'idle' | 'preparing' | 'running' | 'paused' | 'ended' | 'failed';
export type BatchAction = '开始' | '暂停' | '启动' | '结束' | '重试';

export type MaasRun = {
  phase: Phase;
  phaseAt?: number;
  requestSentAt?: number;
  billingStartedAt?: number;
};

type Ledger = {
  tenantId?: string;
  runs: Record<number, MaasRun>;
};

const STORAGE = 'annotation-demo.maas-cost.v2';
const EVENT = 'annotation-demo:maas-cost';
const IDLE: MaasRun = { phase: 'idle' };
const PREPARATION_DELAY = 1_500;
const batchVolume = (id: number) => id === MAAS_REVIEW_BATCH_ID
  ? { dataRows: 40_000, secondRequests: 12_000, initiallyBilledRows: 40_000 }
  : { dataRows: 240_000, secondRequests: 88_416, initiallyBilledRows: 190_000 };
const BILLED_ROWS_PER_SECOND = 80;
const FEE_MICROS = 85_000;
const SECOND_FEE_MICROS = 165_000;
const ZERO_FEE_ROW = 3;
const rowkey = (index: number) => `ebook-${String(index).padStart(6, '0')}`;

const DEMO_REQUEST_TIME = Date.parse('2026-12-29T09:00:00+08:00');
const SAMPLE_LEDGER: Ledger = {
  tenantId: 'tenant-demo-234',
  runs: {
    [MAAS_BATCH_ID]: {
      phase: 'ended',
      phaseAt: DEMO_REQUEST_TIME + 32 * 60_000,
      requestSentAt: DEMO_REQUEST_TIME,
    },
    [MAAS_REVIEW_BATCH_ID]: {
      phase: 'ended',
      phaseAt: DEMO_REQUEST_TIME + 12 * 60_000,
      requestSentAt: DEMO_REQUEST_TIME,
    },
  },
};

export function maasRun(ledger: Ledger, id: number): MaasRun {
  return ledger.runs[id] ?? (id === MAAS_REVIEW_BATCH_ID ? SAMPLE_LEDGER.runs[id] : IDLE);
}

function startBilling(ledger: Ledger, id: number, now: number): Ledger {
  const run = maasRun(ledger, id);
  if (run.phase === 'preparing' && run.phaseAt !== undefined && now >= run.phaseAt + PREPARATION_DELAY) {
    const at = run.phaseAt + PREPARATION_DELAY;
    return {
      tenantId: ledger.tenantId ?? 'tenant-demo-234',
      runs: { ...ledger.runs, [id]: { phase: 'running', phaseAt: at, requestSentAt: at, billingStartedAt: at } },
    };
  }
  return ledger;
}

const ALLOWED_ACTIONS: Record<Phase, readonly BatchAction[]> = {
  idle: ['开始'],
  preparing: [],
  running: ['暂停', '结束'],
  paused: ['启动', '结束'],
  ended: [],
  failed: ['重试'],
};

export function canRunMaasAction(run: MaasRun, action: string): boolean {
  return ALLOWED_ACTIONS[run.phase].some(item => item === action);
}

function maasPullStatus(id: number, run: MaasRun, now: number) {
  const volume = batchVolume(id);
  const dataRows = run.requestSentAt === undefined ? 0 : volume.dataRows;
  const completedRows = Math.min(dataRows, run.billingStartedAt === undefined ? volume.initiallyBilledRows
    : Math.max(0, Math.floor((now - run.billingStartedAt) / 1_000 * BILLED_ROWS_PER_SECOND)));
  const completedSecondRequests = Math.min(completedRows, volume.secondRequests);
  const total = dataRows ? dataRows + volume.secondRequests : 0;
  const completed = completedRows + completedSecondRequests;
  const remainingRows = dataRows - completedRows;
  return {
    total,
    completed,
    completedRows,
    remainingRows,
    percent: total ? Math.floor(completed / total * 100) : 0,
    remainingSeconds: Math.ceil(remainingRows / BILLED_ROWS_PER_SECOND),
    amountMicros: (completedRows - Number(completedRows >= ZERO_FEE_ROW)) * FEE_MICROS
      + completedSecondRequests * SECOND_FEE_MICROS,
  };
}

export const maasMoney = (micros: number) => '¥ ' + (micros / 1_000_000).toLocaleString('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});

type MaasExportBatch = {
  batch: Pick<BatchRow, 'id' | 'projectId' | 'name'>;
  costs: ReturnType<typeof readMaasCostSnapshot>;
};

export async function maasCostDetailsCsv(batches: MaasExportBatch[], includeBatchName = false) {
  const header = ['项目 ID', '批次 ID', ...(includeBatchName ? ['批次名称'] : []), 'PCID', '数据主键', 'Request ID', '调用时间', '出账状态', '刊例价费用', '币种'];
  const parts = [serializeCsv([header])];
  for (const { batch, costs: { requestSentAt, status } } of batches) {
    if (requestSentAt === undefined) continue;
    const { dataRows, secondRequests } = batchVolume(batch.id);
    const rows: Array<Array<string | number>> = [];
    const pcid = `PCID-DEMO-${batch.id}`;
    const appendRow = (dataKey: string, requestNumber: number, time: string, billed: boolean, fee: number) => {
      rows.push([batch.projectId, batch.id, ...(includeBatchName ? [batch.name] : []), pcid, dataKey, `req-demo-${batch.id}-${requestNumber}`, time,
        billed ? '已出账' : '待出账', billed ? fee / 1_000_000 : '', 'CNY']);
    };
    let sentAt = '';
    let secondSentAt = '';
    // Serialize in chunks so a full batch can be exported without retaining every row in memory.
    for (let index = 1; index <= dataRows; index++) {
      if (index % 200 === 1) {
        const at = requestSentAt + Math.floor(index / 200) * 1_000;
        sentAt = beijingTime(at);
        secondSentAt = beijingTime(at + 3_000);
      }
      const billed = index <= status.completedRows;
      const dataKey = rowkey(index);
      appendRow(dataKey, index, sentAt, billed, index === ZERO_FEE_ROW ? 0 : FEE_MICROS);
      if (index <= secondRequests) appendRow(dataKey, dataRows + index, secondSentAt, billed, SECOND_FEE_MICROS);
      if (rows.length >= 5_000 || index === dataRows) {
        parts.push('\r\n', serializeCsv(rows).slice(1));
        rows.length = 0;
        if (index < dataRows) await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
    }
  }
  return new Blob(parts, { type: 'text/csv;charset=utf-8' });
}

function snapshot() {
  try { return localStorage.getItem(STORAGE) ?? ''; }
  catch { return ''; }
}

function decode(json: string): Ledger {
  try { return json ? JSON.parse(json) as Ledger : SAMPLE_LEDGER; }
  catch { return SAMPLE_LEDGER; }
}

function replaceLedger(recipe: (previous: Ledger) => Ledger) {
  const previous = decode(snapshot());
  const next = recipe(previous);
  if (next === previous) return;
  localStorage.setItem(STORAGE, JSON.stringify(next));
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE || event.key === null) listener();
  };
  window.addEventListener(EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function readMaasCostSnapshot(id: number, scenario?: 'complete' | 'key-limit', pendingSince?: number) {
  const now = Date.now();
  const volume = batchVolume(id);
  if (scenario === 'key-limit') return { requestSentAt: undefined, status: maasPullStatus(id, IDLE, now) };
  if (scenario === 'complete' || pendingSince !== undefined) {
    const run = maasRun(SAMPLE_LEDGER, id);
    const matched = scenario === 'complete' ? volume.dataRows : volume.initiallyBilledRows;
    const billingStartedAt = (pendingSince ?? now) - matched / BILLED_ROWS_PER_SECOND * 1_000;
    return { requestSentAt: run.requestSentAt, status: maasPullStatus(id, { ...run, billingStartedAt }, now) };
  }
  replaceLedger(current => {
    const ledger = startBilling(current, id, now);
    const run = maasRun(ledger, id);
    if (run.requestSentAt === undefined || run.billingStartedAt !== undefined) return ledger;
    const billingStartedAt = now - volume.initiallyBilledRows / BILLED_ROWS_PER_SECOND * 1_000;
    return { ...ledger, runs: { ...ledger.runs, [id]: { ...run, billingStartedAt } } };
  });
  const run = maasRun(decode(snapshot()), id);
  return { requestSentAt: run.requestSentAt, status: maasPullStatus(id, run, now) };
}

export function useMaasLedger(enabled: boolean) {
  const json = useSyncExternalStore(subscribe, enabled ? snapshot : () => '', () => '');
  const ledger = decode(json);
  const preparingAt = enabled && maasRun(ledger, MAAS_BATCH_ID).phase === 'preparing'
    ? maasRun(ledger, MAAS_BATCH_ID).phaseAt : undefined;
  useEffect(() => {
    if (preparingAt === undefined) return;
    const timer = window.setTimeout(
      () => replaceLedger(current => startBilling(current, MAAS_BATCH_ID, Date.now())),
      Math.max(0, preparingAt + PREPARATION_DELAY - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [preparingAt]);
  const [openedAt] = useState(Date.now);
  const costs = MAAS_PROJECT_BATCH_IDS.reduce((total, id) => {
    const batch = maasPullStatus(id, maasRun(ledger, id), openedAt);
    return { total: total.total + batch.total, completed: total.completed + batch.completed, amountMicros: total.amountMicros + batch.amountMicros };
  }, { total: 0, completed: 0, amountMicros: 0 });
  return { ledger, costs };
}

export function runMaasBatchAction(id: number, action: string) {
  replaceLedger(current => {
    const run = maasRun(current, id);
    if (!canRunMaasAction(run, action)) return current;
    const phases = { 开始: 'preparing', 重试: 'preparing', 暂停: 'paused', 启动: 'running', 结束: 'ended' } as const;
    const next = { ...run, phase: phases[action as BatchAction], phaseAt: Date.now() };
    return { ...current, runs: { ...current.runs, [id]: next } };
  });
}

export function maasDemoBatch(run: MaasRun, batch: BatchRow): BatchRow {
  const status: Record<Phase, BatchRow['status']> = {
    idle: '初始化', preparing: '运行中', running: '运行中', paused: '已暂停', ended: '已结束', failed: '运行中',
  };
  const terminalFailures = [
    { nodeSeq: 3, errorCode: 'OUTPUT_COMPOSE_FAILED', rowkey: rowkey(2), message: '正文结果整理失败' },
    { nodeSeq: 3, errorCode: 'OUTPUT_FIELD_MISSING', rowkey: rowkey(3), message: '正文输出字段缺失' },
  ];
  const { dataRows } = batchVolume(batch.id);
  const processed = run.requestSentAt === undefined ? 0 : dataRows;
  const failureDetails = processed ? terminalFailures : [];
  const success = processed - failureDetails.length;
  const date = '2026-12-29 09:00:00';
  return {
    ...batch,
    projectId: MAAS_PROJECT_ID, workflow: '电子书正文提取',
    status: status[run.phase], total: dataRows, success, failed: failureDetails.length, filtered: 0, batchIssues: undefined,
    progress: Math.round(processed / dataRows * 100),
    cost: '¥ 28.20',
    costResources: [
      { name: 'NAS 下载 / 下载量', usage: '2.74 TB', price: '0.000006 µ¥/byte', cost: '¥ 16.44' },
      { name: 'Redis', usage: '588 MB', price: '0.02 µ¥/byte', cost: '¥ 11.76' },
    ],
    createdAt: batch.createdAt || date, updatedAt: run.phaseAt ? new Date(run.phaseAt).toISOString() : date,
    material: '电子书', notice: '飞书消息', inputResource: `PCID-DEMO-${batch.id}`,
    deliveryResource: success > 0 ? `tos://demo/batch-${batch.id}/delivery.csv` : undefined,
    outputFields: ['rowkey', '正文'],
    nodes: [
      { seq: 1, name: '读取电子书', status: run.phase === 'idle' ? '待处理' : '已完成', cost: '—' },
      { seq: 2, name: 'MAAS 正文提取', status: processed ? '已完成' : run.phase === 'preparing' ? '处理中' : '待处理', cost: '—' },
      { seq: 3, name: '整理提取结果', status: processed ? '失败' : '待处理', cost: '—' },
    ],
    failureDetails,
  };
}

export function maasDemoDeliveryCsv(batch: BatchRow) {
  const failures = new Set(batch.failureDetails?.map(row => row.rowkey));
  const rows: string[][] = [['rowkey', '正文']];
  for (let index = 1; index <= batch.total; index++) {
    const key = rowkey(index);
    if (!failures.has(key)) rows.push([key, `模拟正文 ${index}`]);
  }
  return serializeCsv(rows);
}
