"use client";
import { demoStorage } from '../../../lib/demo-storage';

import { createContext, useContext, useState, useSyncExternalStore } from 'react';
import { BellOutlined, EllipsisOutlined, RightOutlined } from '@ant-design/icons';
import { Badge, Button, Dropdown, Empty, Popover, Segmented, Select, Tag, message } from 'antd';
import { demoRoute, publicAsset, useRouter } from '@/lib/demo-navigation';
import { useWorkspace } from './data/local-workspace';
import { DEFAULT_ACCOUNT, DEMO_ACCOUNTS, noticeDetailPath, visibleNotices, type AccountId } from './data/message-center';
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
  demoStorage.setItem(key, value);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
const Account = createContext<AccountId>(DEFAULT_ACCOUNT);
export const useDemoAccount = () => useContext(Account);

export function DemoAccountProvider({ children }: { children: React.ReactNode }) {
  const account = useSyncExternalStore(subscribe, () => {
    const stored = demoStorage.getItem(ACCOUNT_KEY);
    return DEMO_ACCOUNTS.find(user => user.account === stored)?.account ?? DEFAULT_ACCOUNT;
  }, () => DEFAULT_ACCOUNT);
  return <Account.Provider value={account}>{children}</Account.Provider>;
}

export function DemoAccountSelect({ className, size = 'small' }: { className?: string; size?: 'small' | 'middle' }) {
  const account = useDemoAccount();
  return <Select aria-label="演示账号" className={className} size={size} value={account} popupMatchSelectWidth={false}
    options={DEMO_ACCOUNTS.map(user => ({ value: user.account, label: user.label }))}
    onChange={value => savePreference(ACCOUNT_KEY, value)} />;
}

const FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'batch', label: '批次消息' },
  { value: 'platform', label: '平台公告' },
] as const;
type Filter = typeof FILTERS[number]['value'];

export function MessageCenter() {
  const account = useDemoAccount();
  return <AccountMessages key={account} account={account} />;
}

function AccountMessages({ account }: { account: AccountId }) {
  const workspace = useWorkspace();
  const router = useRouter();
  const [feedback, feedbackHolder] = message.useMessage();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const key = `${READ_KEY}.${account}`;
  const read = new Set(useSyncExternalStore(subscribe, () => demoStorage.getItem(key) ?? '', () => '').split(',').filter(Boolean));
  const messages = visibleNotices(workspace, account);
  const unread = messages.filter(({ notice }) => !read.has(notice.id)).length;
  const rows = messages.filter(({ notice }) => filter === 'all' || (filter === 'platform' ? notice.scope === 'platform' : notice.scope !== 'platform'));
  const dates = Map.groupBy(rows, ({ notice }) => beijingTime(notice.at).slice(0, 10));

  function setRead(ids: string[], isRead: boolean) {
    try {
      const current = new Set((demoStorage.getItem(key) ?? '').split(',').filter(Boolean));
      ids.forEach(id => isRead ? current.add(id) : current.delete(id));
      savePreference(key, [...current].join(','));
    } catch {
      feedback.error('未能保存已读状态，请重试');
    }
  }

  function closeMessages() {
    setOpen(false);
    setFilter('all');
  }

  return <>{feedbackHolder}<Popover trigger="click" placement="bottomRight" open={open} classNames={{ root: 'hawk-message-popover' }}
    onOpenChange={next => next ? setOpen(true) : closeMessages()}
    content={<section className="hawk-message-center" aria-label="消息盒子">
      <div className="hawk-message-title">
        <strong>消息盒子</strong>
        <div><span>{unread} 条未读</span><Button type="link" size="small" disabled={rows.every(({ notice }) => read.has(notice.id))}
          onClick={() => setRead(rows.map(({ notice }) => notice.id), true)}>全部已读</Button></div>
      </div>
      <Segmented block aria-label="消息类型" value={filter} options={FILTERS.map(item => ({ ...item }))} onChange={setFilter} />
      <div className="hawk-message-list" key={filter}>
        {!dates.size && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无消息" />}
        {[...dates].map(([day, entries]) => <section key={day} aria-label={day}>
          <h3 className="hawk-message-date"><time dateTime={day}>{day}</time></h3>
          {entries.map(({ notice, links, unavailable }) => {
            const isUnread = !read.has(notice.id);
            const href = links.length === 1 ? links[0].href : noticeDetailPath(notice.id);
            const external = href.startsWith('https://');
            return <article className="hawk-message-card" key={notice.id}>
              <a className="hawk-message-row" href={external ? href : publicAsset(demoRoute(href))}
                target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined}
                onClick={event => {
                  if (isUnread) setRead([notice.id], true);
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  closeMessages();
                  if (!external) {
                    event.preventDefault();
                    router.push(href);
                  }
                }}>
                <span className="hawk-message-subject">
                  <span className="hawk-message-indicator">{isUnread && <Badge status="processing" text={<span className="hawk-message-sr">未读</span>} />}</span>
                  <strong title={notice.title}>{notice.title}</strong>
                  <RightOutlined aria-hidden="true" />
                </span>
                <span className="hawk-message-meta">
                  <span title={notice.context}>{notice.context}</span>
                  <time dateTime={new Date(notice.at).toISOString()} title={beijingTime(notice.at) + '（北京时间）'}>{beijingTime(notice.at).slice(11, 16)}</time>
                </span>
                <span className="hawk-message-detail" title={unavailable ?? notice.detail}>
                  {unavailable ?? <>{notice.status && <Tag color={notice.status === '已恢复' ? 'success' : 'default'}>{notice.status}</Tag>}{notice.detail}</>}
                </span>
              </a>
              <Dropdown placement="bottomRight" trigger={['click']} menu={{ items: [{
                key: 'read', label: isUnread ? '标为已读' : '设为未读', onClick: () => setRead([notice.id], isUnread),
              }] }}>
                <Button className="hawk-message-menu" size="small" type="text" icon={<EllipsisOutlined />} aria-label={'消息操作 · ' + notice.title} />
              </Dropdown>
            </article>;
          })}
        </section>)}
      </div>
    </section>}>
    <Badge count={unread} size="small" offset={[-3, 3]}>
      <Button type="text" icon={<BellOutlined />} aria-label={`消息盒子，${unread} 条未读`} aria-expanded={open} title="消息盒子" />
    </Badge>
  </Popover></>;
}
