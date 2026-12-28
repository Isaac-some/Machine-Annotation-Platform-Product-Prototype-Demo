/** Temporary prototype state. A full page reload starts a fresh demonstration. */
type DemoMemory = {
  strings: Map<string, string>;
  objects: Map<string, unknown>;
};
type DemoWindow = Window & { __hawkDemoMemory?: DemoMemory };

function rootWindow(): DemoWindow | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const root = window.top;
    if (root && root.location.origin === window.location.origin) return root as DemoWindow;
  } catch { /* A cross-origin host cannot share this demonstration state. */ }
  return window as DemoWindow;
}

function memory(): DemoMemory | undefined {
  const root = rootWindow();
  if (!root) return undefined;
  return root.__hawkDemoMemory ??= { strings: new Map(), objects: new Map() };
}

function notifyOtherFrames(key: string, oldValue: string | null, newValue: string | null) {
  const root = rootWindow();
  if (!root || oldValue === newValue) return;
  const recipients: Window[] = [root];
  for (let index = 0; index < (root.frames?.length ?? 0); index++) recipients.push(root.frames[index]);
  for (const recipient of recipients) {
    if (recipient === window) continue;
    try {
      if (recipient.location.origin === window.location.origin) {
        queueMicrotask(() => {
          try { recipient.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, url: window.location.href })); } catch {}
        });
      }
    } catch { /* Skip unrelated frames. */ }
  }
}

export const demoStorage = {
  get length() {
    try { return window.localStorage.length; } catch { return memory()?.strings.size ?? 0; }
  },
  key(index: number) {
    try { return window.localStorage.key(index); } catch { return [...(memory()?.strings.keys() ?? [])][index] ?? null; }
  },
  getItem(key: string) {
    try { return window.localStorage.getItem(key) ?? memory()?.strings.get(key) ?? null; } catch { return memory()?.strings.get(key) ?? null; }
  },
  setItem(key: string, value: string) {
    const values = memory()?.strings;
    if (!values) return;
    const previous = values.get(key) ?? null;
    values.set(key, String(value));
    try { window.localStorage.setItem(key, String(value)); } catch { /* Keep the in-memory fallback. */ }
    notifyOtherFrames(key, previous, String(value));
  },
  removeItem(key: string) {
    const values = memory()?.strings;
    if (!values) return;
    const previous = values.get(key) ?? null;
    values.delete(key);
    try { window.localStorage.removeItem(key); } catch { /* Keep the in-memory fallback. */ }
    notifyOtherFrames(key, previous, null);
  },
};

/** Larger demo objects and sample blobs are also kept in the current tab only. */
export function demoObjectStore<T>(name: string): Map<string, T> {
  const objects = memory()?.objects;
  if (!objects) return new Map();
  if (!objects.has(name)) objects.set(name, new Map<string, T>());
  return objects.get(name) as Map<string, T>;
}
