import { demoStorage } from './demo-storage';
export const DEMO_ACCOUNT_KEY = 'hawk.demo-account';
export const DEMO_ACCOUNT_NAMES = { liubei: '刘备', guanyu: '关羽', zhangfei: '张飞' } as const;
export function currentPrototypePublisher() {
  const account = demoStorage.getItem(DEMO_ACCOUNT_KEY);
  return account && Object.hasOwn(DEMO_ACCOUNT_NAMES, account) ? DEMO_ACCOUNT_NAMES[account as keyof typeof DEMO_ACCOUNT_NAMES] : DEMO_ACCOUNT_NAMES.liubei;
}
export type WorkflowPublication = { publisher: string; at: string };
