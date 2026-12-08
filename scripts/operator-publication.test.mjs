import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { blockedOnlineNodes, operatorIsOnline, PREVIEW_OPERATOR } = require('../src/lib/operator-publication.ts');

const handler = (id, operatorId) => ({ id, data: { operatorId } });
const reference = (id, flowId, flowVersion) => ({ id, data: { flowId, flowVersion } });

test('deployed sample starts out of the editor until explicitly listed', () => {
  assert.equal(operatorIsOnline(PREVIEW_OPERATOR, {}), false);
  assert.equal(operatorIsOnline(PREVIEW_OPERATOR, { operatorByCode: { [PREVIEW_OPERATOR]: { online: true } } }), true);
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
