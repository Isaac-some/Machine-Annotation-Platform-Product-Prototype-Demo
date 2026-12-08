import { WORKFLOW_OPTIONS } from './mock-batches';
import { publishedFlowId, type PipelineGroup } from './mock-pipelines';

export function batchWorkflowOptions(groups: PipelineGroup[], extra: string[] = []) {
  const published = groups.flatMap(group => group.drafts
    .filter(flow => flow.status === 'published' && !flow.internalGroup)
    .map(flow => ({ value: publishedFlowId(flow), label: flow.name, flow })));
  const options = [...new Set([...extra, ...WORKFLOW_OPTIONS])]
    .filter(value => !published.some(option => option.value === value))
    .map(value => ({ value, label: value, flow: undefined }));
  return [...options, ...published];
}

export function workflowVersionLabel(value: string) {
  const revision = value.match(/@([0-9]+)$/);
  return revision ? '@' + revision[1] : '';
}

export function sortByWorkflowFavorites<T>(items: T[], favorites: readonly string[], identify: (item: T) => string) {
  const ranks = new Map(favorites.map((id, index) => [id, index]));
  return [...items].sort((left, right) =>
    (ranks.get(identify(left)) ?? favorites.length) - (ranks.get(identify(right)) ?? favorites.length),
  );
}
