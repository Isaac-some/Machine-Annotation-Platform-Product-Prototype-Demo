'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Card, Empty, Tag, Typography } from 'antd';
import { demoRoute, publicAsset } from '@/lib/demo-navigation';
import { useWorkspace } from '@/components/sites/hawk/data/local-workspace';
import { beijingTime } from '@/components/sites/hawk/data/delivery';
import { UNAVAILABLE, visibleNotices } from '@/components/sites/hawk/data/message-center';
import { useDemoAccount } from '@/components/sites/hawk/message-center';

function NoticeDetail() {
  const id = useSearchParams().get('id');
  const workspace = useWorkspace();
  const account = useDemoAccount();
  const entry = visibleNotices(workspace, account).find(({ notice }) => notice.id === id);
  if (!entry) return <Empty description={UNAVAILABLE} />;
  const { notice, unavailable, links } = entry;

  return <main aria-label="消息详情" className="hawk-notice-detail">
    <Card>
      <Typography.Title level={2}>{notice.title}</Typography.Title>
      <p className="hawk-notice-detail-meta">{notice.context} · <time dateTime={new Date(notice.at).toISOString()}>{beijingTime(notice.at).slice(0, 16)}（北京时间）</time></p>
      {notice.status && <Tag color={notice.status === '已恢复' ? 'success' : 'default'}>{notice.status}</Tag>}
      <Typography.Paragraph className="hawk-notice-detail-body">{notice.detail}</Typography.Paragraph>
      {unavailable && <Typography.Paragraph type="secondary">{unavailable}</Typography.Paragraph>}
      {links.length > 0 && <div className="hawk-notice-detail-links">{links.map(({ label, href }) => href.startsWith('https://')
        ? <a key={href} href={href} target="_blank" rel="noreferrer">{label}</a>
        : <a key={href} href={publicAsset(demoRoute(href))}>{label}</a>)}</div>}
    </Card>
  </main>;
}

export default function Page() {
  return <Suspense><NoticeDetail /></Suspense>;
}
