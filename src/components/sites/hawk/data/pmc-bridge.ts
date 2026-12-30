/** Explicit, user-triggered prototype handoff. Never sends production requests. */
export type PmcBridge = { projectId: string; nodeId: string; requestId: string; returnUrl: string };
export function allowedPmcReturn(value: string): URL | null {
  try {
    const url = new URL(value);
    const local = ['127.0.0.1', 'localhost'].includes(url.hostname) && ['http:', 'https:'].includes(url.protocol);
    const published = url.origin === 'https://isaac-some.github.io' && url.pathname.startsWith('/pmc-production-orchestration-demo/');
    return (local || published) && !url.username && !url.password ? url : null;
  } catch { return null; }
}
export function readPmcBridge(query: Pick<URLSearchParams, 'get'>): PmcBridge | undefined {
  const projectId = query.get('pmcProject'), nodeId = query.get('pmcNode'), requestId = query.get('pmcRequest'), returnUrl = query.get('pmcReturn');
  if (!projectId || !nodeId || !requestId || !returnUrl || !allowedPmcReturn(returnUrl)) return;
  if ([projectId, nodeId, requestId].some(value => value.length > 200)) return;
  return { projectId, nodeId, requestId, returnUrl };
}
export function pmcReturnUrl(bridge: PmcBridge, result: { executorId?: string; batchIds?: number[]; status: string; completed?: number; failed?: number; outputCids?: string[]; pendingCid?: string }): string {
  const url = allowedPmcReturn(bridge.returnUrl);
  if (!url) throw new Error('项目中枢返回地址无效，请从编排重新发起');
  const [route, search = ''] = url.hash.slice(1).split('?');
  const query = new URLSearchParams(search);
  query.set('pmcRequest', bridge.requestId); query.set('pmcNode', bridge.nodeId);
  query.set('executorId', result.executorId ?? ''); query.set('batchIds', (result.batchIds ?? []).join(',')); query.set('status', result.status);
  if (result.completed !== undefined) query.set('completed', String(result.completed));
  if (result.failed !== undefined) query.set('failed', String(result.failed));
  if (result.outputCids?.length) query.set('outputCids', JSON.stringify(result.outputCids));
  if (result.pendingCid) query.set('pendingCid', result.pendingCid);
  url.hash = `${route || '/projects'}?${query}`;
  return url.href;
}
