'use client';
import { demoStorage } from '../../../../lib/demo-storage';

import { useMemo, useSyncExternalStore } from 'react';
import type { AccountId } from './message-center';

const KEY_PREFIX = 'hawk.workflow-favorites.v1.';
const CHANGE_EVENT = 'hawk-workflow-favorites-change';
const EMPTY = '[]';

function subscribe(notify: () => void) {
  window.addEventListener(CHANGE_EVENT, notify);
  window.addEventListener('storage', notify);
  return () => {
    window.removeEventListener(CHANGE_EVENT, notify);
    window.removeEventListener('storage', notify);
  };
}

function snapshot(account: AccountId) {
  try { return demoStorage.getItem(KEY_PREFIX + account) ?? EMPTY; }
  catch { return EMPTY; }
}

function parseFavorites(raw: string): string[] {
  try {
    const values: unknown = JSON.parse(raw);
    return Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string') : [];
  } catch { return []; }
}

export function useWorkflowFavorites(account: AccountId) {
  const raw = useSyncExternalStore(subscribe, () => snapshot(account), () => EMPTY);
  return useMemo(() => parseFavorites(raw), [raw]);
}

export function setWorkflowFavorite(account: AccountId, versionId: string, favorite: boolean) {
  const others = parseFavorites(snapshot(account)).filter(value => value !== versionId);
  demoStorage.setItem(KEY_PREFIX + account, JSON.stringify(favorite ? [versionId, ...others] : others));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
