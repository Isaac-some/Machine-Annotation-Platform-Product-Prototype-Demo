"use client";

import { createContext, useContext, useState, useSyncExternalStore } from 'react';
import { BellOutlined, RightOutlined } from '@ant-design/icons';
import { Badge, Button, Empty, Popover, Segmented, Select, Tag } from 'antd';
import { useRouter } from '@/lib/demo-navigation';
import { useWorkspace } from './data/local-workspace';
import { DEFAULT_ACCOUNT, DEMO_ACCOUNTS, visibleNotices, type AccountId } from './data/message-center';
import { beijingTime } from './data/delivery';
import './message-center.css';

import { DEMO_ACCOUNT_KEY as ACCOUNT_KEY } from '@/lib/prototype-account';
const READ_KEY = 'hawk.message-read';
const CHANGE_EVENT = 'hawk-message-preferences';
const subscribe = (notify: () => void) => {
  window.addEventListener(CHANGE_EVENT, notify);
  window.addEventListener('storage', notify);
  return () => {
    window.removeEventListener(CHANGE_EVENT, notify);
    window.removeEventListener('storage', notify);
  };
};
function savePreference(key: string, value: string) {
  localStorage.setItem(key, value);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
const Account = createContext<AccountId>(DEFAULT_ACCOUNT);
export const useDemoAccount = () => useContext(Account);

export function DemoAccountProvider({ children }: { children: React.ReactNode }) {
  const account = useSyncExternalStore(subscribe, () => {
    const stored = localStorage.getItem(ACCOUNT_KEY);
    return DEMO_ACCOUNTS.find(user => user.account === stored)?.account ?? DEFAULT_ACCOUNT;
  }, () => DEFAULT_ACCOUNT);
  return <Account.Provider value={account}>{children}</Account.Provider>;
}

export function DemoAccountSelect() {
  const account = useDemoAccount();
  return <Select aria-label="演示账号" size="small" value={account} popupMatchSelectWidth={false}
    options={DEMO_ACCOUNTS.map(user => ({ value: user.account, label: user.label }))}
    onChange={value => savePreference(ACCOUNT_KEY, value)} />;
}

const FILTERS = [
  { value: 'all', label: '全部' }, { value: 'platform', label: '平台' },
  { value: 'project', label: '项目' }, { value: 'batch', label: '批次' },
] as const;
type Filter = typeof FILTERS[number]['value'];

export function MessageCenter() {
  const account = useDemoAccount();
  const workspace = useWorkspace();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const key = `${READ_KEY}.${account}`;
  const read = new Set(useSyncExternalStore(subscribe, () => localStorage.getItem(key) ?? '', () => '').split(',').filter(Boolean));
  const messages = visibleNotices(workspace, account);
  const unread = messages.filter(({ notice }) => !read.has(notice.id)).length;
  const rows = filter === 'all' ? messages : messages.filter(({ notice }) => notice.scope === filter);

  return <Popover trigger="click" placement="bottomRight" open={open} classNames={{ root: 'hawk-message-popover' }}
    onOpenChange={next => { setOpen(next); if (!next) { setFilter('all'); setExpanded(null); } }}
    content={<section className="hawk-message-center" aria-label="消息盒子">
      <div className="hawk-message-title"><strong>消息盒子</strong><span>{unread} 条未读</span></div>
      <Segmented block aria-label="消息层级" value={filter} options={FILTERS.map(item => ({ ...item }))} onChange={setFilter} />
      <div className="hawk-message-list">
        {rows.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无消息" />}
        {rows.map(({ notice, context, href }) => <article key={notice.id}>
          <button type="button" className="hawk-message-row" aria-expanded={href ? undefined : expanded === notice.id} onClick={() => {
            if (!read.has(notice.id)) savePreference(key, [...read, notice.id].join(','));
            if (href) { setOpen(false); setFilter('all'); setExpanded(null); router.push(href); }
            else setExpanded(expanded === notice.id ? null : notice.id);
          }}>
            <span className="hawk-message-meta">
              <Tag color={notice.scope === 'batch' ? 'gold' : notice.scope === 'project' ? 'cyan' : 'default'}>{FILTERS.find(item => item.value === notice.scope)?.label}</Tag>
              <span>{context}</span><time dateTime={new Date(notice.at).toISOString()} title={beijingTime(notice.at) + '（北京时间）'}>{beijingTime(notice.at).slice(0, 16)}</time>
            </span>
            <span className="hawk-message-subject">
              {!read.has(notice.id) && <Badge status="processing" text={<span className="hawk-message-sr">未读</span>} />}
              <strong>{notice.title}</strong><RightOutlined rotate={expanded === notice.id ? 90 : 0} />
            </span>
          </button>
          <p className="hawk-message-detail">{notice.status && <Tag color={notice.status === '已恢复' ? 'success' : 'default'}>{notice.status}</Tag>}{href || expanded === notice.id ? notice.detail : null}</p>
        </article>)}
      </div>
    </section>}>
    <Badge count={unread} size="small" offset={[-3, 3]}>
      <Button type="text" icon={<BellOutlined />} aria-label={`消息盒子，${unread} 条未读`} aria-expanded={open} title="消息盒子" />
    </Badge>
  </Popover>;
}
