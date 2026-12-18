'use client';

import { useEffect, useState } from 'react';
import { readWorkspace, writeWorkspace, WORKSPACE_RESUME_EVENT } from './local-workspace';
import { tickWorkspace } from './workspace-runtime';

/** One driver for every Hawk page in the current temporary demonstration. */
export function useWorkspaceRuntime() {
  const [error, setError] = useState('');
  useEffect(() => {
    const mountedAt = Date.now();
    let halted = false;
    const onStorageError = () => { halted = true; setError('演示状态更新失败，模拟进度已暂停，请重新打开演示。'); };
    const onExplicitResume = () => { halted = false; setError(''); };
    window.addEventListener(WORKSPACE_RESUME_EVENT, onExplicitResume);
    window.addEventListener('hawk-workspace-storage-error', onStorageError);
    const advance = async () => {
      if (halted || document.hidden) return;
      try {
        const current = readWorkspace(), now = Date.now();
        if (now - (current.lastSimulationTick ?? 0) < 1100) return;
        // Never attribute time before this driver mounted, or a suspended/offline gap, to processing.
        const gap = Math.min(now - mountedAt, now - (current.lastSimulationTick ?? now));
        const observedMs = gap > 0 && gap <= 3000 ? gap : 0;
        const next = tickWorkspace(current, now, observedMs);
        if (next !== current && !(await writeWorkspace({ ...next, lastSimulationTick: now }))) throw new Error('本地保存失败');
        setError('');
      } catch { halted = true; setError('演示状态更新失败，模拟进度已暂停，请重新打开演示。'); }
    };
    const timer = window.setInterval(() => {
      void advance();
    }, 1200);
    return () => { window.removeEventListener(WORKSPACE_RESUME_EVENT, onExplicitResume); window.clearInterval(timer); window.removeEventListener('hawk-workspace-storage-error', onStorageError); };
  }, []);
  return error;
}
