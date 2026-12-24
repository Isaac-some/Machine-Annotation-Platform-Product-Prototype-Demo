import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import ts from 'typescript';

const load = createRequire(import.meta.url);
load.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
const { initialExecutorInput, resolveExecutorInput, normalizeCid, normalizeCsv } = load('../src/components/sites/hawk/data/executor-input.ts');
const { executorSettings } = load('../src/components/sites/hawk/data/executor-settings.ts');
const { configureExecutor, cloneExecutor, changeExecutorState, executorBatches } = load('../src/components/sites/hawk/data/executor-runtime.ts');
const { withPhase3Example } = load('../src/components/sites/hawk/data/phase3-examples.ts');

const id = 'phase3-input';
const fixture = () => withPhase3Example({ groups: [], batches: [], executors: [], projects: [] }, id);
const defaults = { resourceType: '3d', settings: executorSettings(), runMode: 'batch' };
const get = w => w.executors.find(e => e.id === id);
const input = (w, fields) => resolveExecutorInput(get(w), { ...initialExecutorInput(get(w)), ...fields }, w.batches);
const save = (w, fields) => configureExecutor(w, id, { ...defaults, ...input(w, fields) });

test('input selection serializes only active fields and preserves the original CID syntax', () => {
  const w = fixture();
  const drafts = { csv: 'tos://demo/path.csv', cid: 'CID://select/123', rowKeys: 'key1\nkey2', count: 37 };
  assert.equal(initialExecutorInput(get(w)).method, 'csv');
  assert.deepEqual(input(w, { ...drafts, method: 'csv' }), { resource: drafts.csv, count: 37 });
  const candidate = input(w, { ...drafts, method: 'cid', runMode: 'stream', cidSourceKind: 'ingestion' });
  assert.deepEqual(candidate, { resource: drafts.cid, count: 37, cidSourceKind: 'ingestion' });
  const next = configureExecutor(w, id, { ...defaults, ...candidate, runMode: 'stream', streamPolicy: { maxRetries: 0 } });
  assert.equal(initialExecutorInput(get(next)).cid, 'select/123');
  assert.equal(get(next).inputRowKeys, undefined);
  assert.equal(executorBatches(next, get(next))[0].material, '3D模型');
  assert.deepEqual(get(next).fieldMappings, get(w).fieldMappings);
  for (const method of ['keys', 'batch', 'csv']) {
    assert.throws(() => input(w, { ...drafts, method, runMode: 'stream' }), /仅支持导入圈选 ID/);
  }
  for (const cid of ['', ' CID:// ', 'CID://CID://x', 'tos://a/input.csv', 'input.csv']) {
    assert.throws(() => normalizeCid(cid), /圈选 ID/);
  }
  for (const csv of ['', 'CID://a.csv', 'local://a.json']) assert.throws(() => normalizeCsv(csv), /CSV/);
  assert.equal(normalizeCsv('local://样本.CSV'), 'local://样本.CSV');
  assert.equal(normalizeCsv('tos://demo/legacy', 'tos://demo/legacy'), 'tos://demo/legacy');
});

test('row keys keep their order across save and clone, and are discarded with their source', () => {
  const w = save(fixture(), { method: 'keys', rowKeys: ' k3 \r\nk1\n \nk2' });
  const e = get(w);
  assert.equal(e.inputCount, 3);
  assert.deepEqual(e.inputRowKeys, ['k3', 'k1', 'k2']);
  assert.match(e.input, /^local:\/\/rowkeys-\d+\.csv$/);
  assert.equal(initialExecutorInput(e).method, 'keys');
  assert.equal(input(w, {}).resource, e.input);
  assert.throws(() => input(w, { method: 'keys', rowKeys: '  \n ' }), /填写主键/);
  for (const includeInput of [true, false]) {
    const cloned = cloneExecutor(w, id, { name: '副本', includeConfiguration: true, includeInput, id: 'clone' });
    const copy = cloned.executors.find(item => item.id === 'clone');
    assert.deepEqual(copy.inputRowKeys, includeInput ? e.inputRowKeys : undefined);
    assert.equal(executorBatches(cloned, copy)[0].material, includeInput ? '3D模型' : '其他');
  }
  assert.equal(get(save(w, { method: 'csv', csv: 'local://input.csv' })).inputRowKeys, undefined);
});

test('inheriting results rechecks project, status and ownership at save time', () => {
  const w = fixture();
  const source = { id: 11, projectId: 234, status: '已导出', success: 19 };
  w.batches.push(source);
  const candidate = input(w, { method: 'batch', batchId: source.id });
  assert.deepEqual(candidate, { resource: 'BATCH://11', count: 19 });
  const next = configureExecutor(w, id, { ...defaults, ...candidate });
  assert.equal(initialExecutorInput(get(next)).batchId, source.id);
  assert.equal(executorBatches(next, get(next))[0].inputResource, 'BATCH://11');
  for (const change of [{ status: '运行中' }, { projectId: 1 }, { executorId: id }, { success: 0 }]) {
    const stale = { ...w, batches: [...w.batches.slice(0, -1), { ...source, ...change }] };
    assert.throws(() => configureExecutor(stale, id, { ...defaults, ...candidate }), /已完成或已导出/);
    assert.equal(get(stale).input, undefined);
  }
});

test('once started, a branch cannot replace its source through input configuration', () => {
  const w = changeExecutorState(save(fixture(), { method: 'cid', cid: 'current' }), id, 'start');
  assert.equal(input(w, { method: 'cid', cid: 'replacement' }).resource, 'CID://current');
  assert.throws(() => configureExecutor(w, id, { ...defaults, resource: 'CID://replacement', count: 11 }), /首次启动/);
  assert.equal(get(w).input, 'CID://current');
});
