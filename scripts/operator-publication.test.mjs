import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import ts from 'typescript';

const require = createRequire(import.meta.url);
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { blockedOnlineNodes, operatorComposeRestriction, operatorIsOnline, OFFLINE_CATALOGUE_OPERATOR, PREVIEW_OPERATOR } = require('../src/lib/operator-publication.ts');

const handler = (id, operatorId) => ({ id, data: { operatorId } });
const reference = (id, flowId, flowVersion) => ({ id, data: { flowId, flowVersion } });

test('deployed sample starts out of the editor until explicitly listed', () => {
  assert.equal(operatorIsOnline(PREVIEW_OPERATOR, {}), false);
  assert.equal(operatorIsOnline(PREVIEW_OPERATOR, { operatorByCode: { [PREVIEW_OPERATOR]: { online: true } } }), true);
});

test('high-risk storage transfer remains restricted even when listed', () => {
  for (const code of ['storage.copy_between', 'demo.object_storage.transfer']) {
    const map = { operatorByCode: { [code]: { online: true } } };
    assert.equal(operatorIsOnline(code, map), true);
    assert.match(operatorComposeRestriction(code), /高风险/);
    const issues = blockedOnlineNodes({ nodes: [handler('transfer', code)] }, map, () => undefined);
    assert.equal(issues[0]?.nodeId, 'transfer');
    assert.match(issues[0].message, /高风险/);
  }
  assert.equal(operatorIsOnline(OFFLINE_CATALOGUE_OPERATOR, {}), false);
  assert.equal(operatorComposeRestriction('texture.extract_layers'), undefined);
  assert.deepEqual(blockedOnlineNodes({ nodes: [handler('texture', 'texture.extract_layers')] }, {}, () => undefined), []);
});

test('a direct and a nested offline operator are reported at their respective canvas nodes', () => {
  const graph = { nodes: [handler('direct', PREVIEW_OPERATOR), reference('parent', 'outer', 'V2')] };
  const resolve = (id, version) => {
    if (id === 'outer' && version === 'V2') return { nodes: [reference('child', 'inner', 'V1')] };
    if (id === 'inner' && version === 'V1') return { nodes: [handler('inner-step', PREVIEW_OPERATOR)] };
  };
  const issues = blockedOnlineNodes(graph, {}, resolve);
  assert.deepEqual(issues.map(issue => issue.nodeId), ['direct', 'parent']);
  assert.ok(issues.every(issue => issue.message.includes(PREVIEW_OPERATOR)));
  assert.deepEqual(blockedOnlineNodes(graph, { operatorByCode: { [PREVIEW_OPERATOR]: { online: true } } }, resolve), []);
});

test('an unknown frozen version or recursive reference prevents publication', () => {
  const unresolved = reference('node', 'flow', 'V3');
  assert.deepEqual(blockedOnlineNodes({ nodes: [unresolved] }, {}, () => undefined).map(issue => issue.nodeId), ['node']);
  assert.deepEqual(blockedOnlineNodes({ nodes: [unresolved] }, {}, () => ({ nodes: [unresolved] })).map(issue => issue.nodeId), ['node']);
});
