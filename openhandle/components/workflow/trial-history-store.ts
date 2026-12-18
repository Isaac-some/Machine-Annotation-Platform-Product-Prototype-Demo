import { demoObjectStore } from "../../../src/lib/demo-storage";
import { activeTrials, type TrialRetention } from "./trial-history";
import type { TrialSample } from "./trial-run";

type StoredRun = TrialRetention & { sample: TrialSample };
type Bucket = { runs: StoredRun[]; sequence: number; media: Record<string, Blob> };
let writes: Promise<unknown> = Promise.resolve();
function readBucket(key: string): Bucket | undefined {
  return demoObjectStore<Bucket>('trial-history').get(key);
}
export async function loadTrialHistory<T extends StoredRun>(key: string, onUrl: (url: string) => void): Promise<{ runs: T[]; sequence: number }> {
  const bucket = readBucket(key);
  const runs = activeTrials((bucket?.runs ?? []) as T[]).map((run) => {
    const blob = bucket?.media[run.sample.id];
    const sample = blob ? { ...run.sample, previewUrl: URL.createObjectURL(blob) } : run.sample;
    if (blob) onUrl(sample.previewUrl);
    // Returning to an interrupted preview cannot resume an earlier simulation.
    if (run.phase === "running") {
      const record = run as T & { records?: Record<string, { status: string; error?: string }>; failureReason?: string };
      return { ...record, sample, phase: "failed" as const, failureReason: "页面关闭或刷新，本轮模拟已中断", records: Object.fromEntries(Object.entries(record.records ?? {}).map(([id, value]) => [id, ["queued", "running"].includes(value.status) ? { ...value, status: "unexecuted", error: "页面刷新，本节点未完成" } : value])) };
    }
    return { ...run, sample };
  });
  return { runs, sequence: bucket?.sequence ?? 0 };
}
/** Serial writes prevent a slower media save from resurrecting a deleted round. */
export function saveTrialHistory(key: string, runs: StoredRun[], sequence: number): Promise<void> {
  const detached = JSON.parse(JSON.stringify(activeTrials(runs))) as StoredRun[];
  const operation = writes.catch(() => {}).then(async () => {
    const previous = readBucket(key);
    const media: Record<string, Blob> = {};
    for (const run of detached) {
      if (run.sample.source !== "local" || media[run.sample.id]) continue;
      const existing = previous?.media[run.sample.id];
      if (existing) media[run.sample.id] = existing;
      else if (run.sample.previewUrl.startsWith("blob:")) media[run.sample.id] = await (await fetch(run.sample.previewUrl)).blob();
    }
    demoObjectStore<Bucket>('trial-history').set(key, { runs: detached, sequence, media });
  });
  writes = operation;
  return operation;
}
