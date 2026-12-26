'use client';

import { CheckOutlined, SearchOutlined } from '@ant-design/icons';
import { Empty, Input, Tabs } from 'antd';
import './executor-template-library.css';

export type TemplateTab = 'recommended' | 'saved';
type TemplateCard = {
  id: string;
  name: string;
  description?: string;
  flows: { id: string; name: string; versionLabel: string; description: string | null }[];
};
type Props = {
  tab: TemplateTab;
  onTabChange: (tab: TemplateTab) => void;
  keyword: string;
  onKeywordChange: (keyword: string) => void;
  templates: TemplateCard[];
  selectedId?: string;
  onSelect: (id: string) => void;
};

export function ExecutorTemplateLibrary({ tab, onTabChange, keyword, onKeywordChange, templates, selectedId, onSelect }: Props) {
  const query = keyword.trim().toLowerCase();
  const visible = templates.filter(template => [template.name, template.description].some(value => value?.toLowerCase().includes(query)));
  const selected = visible.find(template => template.id === selectedId);
  const emptyLabel = query ? '没有匹配的模板' : tab === 'saved' ? '还没有保存的模板' : '暂无推荐模板';

  return <div className="hawk-template-library">
    <section className="hawk-template-browser" aria-label="模板库">
      <Input
        prefix={<SearchOutlined />}
        value={keyword}
        onChange={event => onKeywordChange(event.target.value)}
        placeholder="搜索模板名称或简介"
        aria-label="搜索模板名称或简介"
        allowClear
      />
      <Tabs activeKey={tab} onChange={key => onTabChange(key === 'saved' ? 'saved' : 'recommended')} items={[
        { key: 'recommended', label: '推荐模板' },
        { key: 'saved', label: '我保存的' },
      ]} />
      <div className="hawk-template-cards" role="group" aria-label="模板列表">
        {visible.map(template => <button
          type="button"
          key={template.id}
          className="hawk-template-card"
          aria-pressed={selected?.id === template.id}
          onClick={() => onSelect(template.id)}
        >
          <span className="hawk-template-card-title"><strong>{template.name}</strong>{selected?.id === template.id && <CheckOutlined aria-hidden />}</span>
          {template.description && <span className="hawk-template-description">{template.description}</span>}
          <span className="hawk-template-count">{template.flows.length} 个工作流</span>
        </button>)}
        {visible.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyLabel} />}
      </div>
    </section>
    <section className="hawk-template-preview" aria-label="执行顺序">
      <header><h3><span className="hawk-template-required">*</span> 执行顺序</h3><span>{selected?.flows.length ?? 0} 个工作流</span></header>
      {selected ? <ol aria-label="模板工作流顺序">{selected.flows.map((flow, index) => <li key={flow.id}>
        <span className="hawk-template-position">{index + 1}</span>
        <div><strong>{flow.name}</strong><span>{flow.versionLabel}</span>{flow.description && <span>{flow.description}</span>}</div>
      </li>)}</ol> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="从左侧选择模板" />}
    </section>
  </div>;
}
