import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CopyOutlined } from '@ant-design/icons';
import { Button, Drawer, Empty, Input, InputNumber, Slider, Space, Tabs, Tag, Tooltip, message } from 'antd';
import operators from '../../../../../openhandle/app/data/operators.json';
import type { BatchNode, BatchRow, NodeSpeedConfig } from '../data/mock-batches';
import './node-throughput.css';
import { NodeInputMapping, type NodeMapping } from './node-input-mapping';

const DEMO_RATES = [82, 26, 23, 22, 21, 20];
const LONG_DEMO_RATES = [82, 78, 75, 77, 68, 66, 63, 61, 73, 66, 59, 61, 64, 58, 56, 53, 49, 18, 17, 16];
const EXTRA_NODE_NAMES = [
  '提取图像尺寸', '统一文件格式', '校验图像质量', '读取标注规则', '匹配标注模板', '提取主体信息',
  '识别画面元素', '补全描述字段', '过滤低质量结果', '匹配已有标签', '整理候选标签', '合并标注结果',
  '校验输出结构', '图像语义复核', '生成交付索引', '写入交付结果',
];
const NODE_WIDTH = 148;

type ThroughputNode = { seq: number; name: string; rate?: number; waiting?: number };

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
}

function ribbonPath(nodes: ThroughputNode[], max: number) {
  const widths = nodes.map(node => (node.rate ?? 0) / max * 46);
  const top = [`M ${NODE_WIDTH / 2} ${60 - widths[0]}`];
  const bottom: string[] = [];
  for (let index = 0; index < widths.length - 1; index++) {
    const x = (index + 0.5) * NODE_WIDTH;
    const end = x + NODE_WIDTH;
    const midpoint = (x + end) / 2;
    top.push(`C ${midpoint} ${60 - widths[index]}, ${midpoint} ${60 - widths[index + 1]}, ${end} ${60 - widths[index + 1]}`);
    bottom.unshift(`C ${midpoint} ${60 + widths[index + 1]}, ${midpoint} ${60 + widths[index]}, ${x} ${60 + widths[index]}`);
  }
  return [...top, `L ${(widths.length - 0.5) * NODE_WIDTH} ${60 + widths.at(-1)!}`, ...bottom, 'Z'].join(' ');
}

function ThroughputChart({ nodes, active, onSelect, rowId }: {
  nodes: ThroughputNode[];
  active?: number;
  onSelect: (seq: number) => void;
  rowId: (seq: number) => string;
}) {
  const id = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, width: 0, total: 0 });
  const activeIndex = nodes.findIndex(node => node.seq === active);
  const chartWidth = nodes.length * NODE_WIDTH;
  const max = Math.max(1, ...nodes.map(node => node.rate ?? 0));

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const update = () => setView({ left: element.scrollLeft, width: element.clientWidth, total: element.scrollWidth });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', update);
    };
  }, [chartWidth]);

  const revealNode = useCallback((index: number) => {
    const element = viewport.current;
    if (!element || index < 0) return;
    const step = element.scrollWidth / nodes.length;
    const left = index * step;
    const right = left + step;
    if (left >= element.scrollLeft - 1 && right <= element.scrollLeft + element.clientWidth + 1) return;
    element.scrollTo({ left: left + step / 2 - element.clientWidth / 2, behavior: scrollBehavior() });
  }, [nodes.length]);

  useEffect(() => revealNode(activeIndex), [activeIndex, revealNode]);

  const hasOverflow = view.total - view.width > 2;
  const fadeLeft = hasOverflow && view.left > 2;
  const fadeRight = hasOverflow && view.left + view.width < view.total - 2;
  const visibleStart = Math.floor(view.left / Math.max(1, view.total) * nodes.length) + 1;
  const visibleEnd = Math.min(nodes.length, Math.ceil((view.left + view.width) / Math.max(1, view.total) * nodes.length));
  const scale = chartWidth / Math.max(1, view.total);
  const fade = Math.min(0.34, 54 / Math.max(1, view.width));

  const selectNode = (index: number) => {
    if (index === activeIndex) revealNode(index);
    onSelect(nodes[index].seq);
  };

  const navigate = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = Math.max(0, index - 1); break;
      case 'ArrowRight': next = Math.min(nodes.length - 1, index + 1); break;
      case 'Home': next = 0; break;
      case 'End': next = nodes.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const group = event.currentTarget.parentElement;
    group?.querySelectorAll('button')[next]?.focus({ preventScroll: true });
    selectNode(next);
  };

  return <div className="hawk-throughput-chart-panel">
    <div className="hawk-throughput-chart-scroll" ref={viewport} data-fade-left={fadeLeft} data-fade-right={fadeRight}>
      <div className="hawk-throughput-track" style={{ minWidth: chartWidth }}>
        <svg className="hawk-throughput-chart" viewBox={`0 0 ${chartWidth} 120`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={`${id}-blue`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#69b1ff" stopOpacity=".78" />
              <stop offset="52%" stopColor="#69b1ff" stopOpacity=".56" />
              <stop offset="100%" stopColor="#1677ff" stopOpacity=".29" />
            </linearGradient>
            <linearGradient id={`${id}-edge`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0" stopColor="white" stopOpacity={fadeLeft ? 0 : 1} />
              <stop offset={fade} stopColor="white" />
              <stop offset={1 - fade} stopColor="white" />
              <stop offset="1" stopColor="white" stopOpacity={fadeRight ? 0 : 1} />
            </linearGradient>
            <mask id={`${id}-viewport`} maskUnits="userSpaceOnUse" x="0" y="0" width={chartWidth} height="120">
              <rect x={view.left * scale} width={view.width * scale} height="120" fill={`url(#${id}-edge)`} />
            </mask>
          </defs>
          <path d={`M 0 60 H ${chartWidth}`} stroke="#e3edf9" strokeDasharray="4 4" />
          <g mask={hasOverflow ? `url(#${id}-viewport)` : undefined}>
            <path d={ribbonPath(nodes, max)} fill={`url(#${id}-blue)`} />
            {nodes.map((node, index) => {
              const height = Math.max(4, (node.rate ?? 0) / max * 92);
              return <rect key={node.seq} x={(index + 0.5) * NODE_WIDTH - 5} y={60 - height / 2} width="10" height={height}
                rx="5" className={active === node.seq ? 'is-current' : node.waiting ? 'has-queue' : undefined} />;
            })}
          </g>
        </svg>
        <div className="hawk-throughput-labels" role="group" aria-label="按算子查看吞吐量"
          style={{ gridTemplateColumns: `repeat(${nodes.length}, minmax(0, 1fr))` }}>
          {nodes.map((node, index) => <button key={node.seq} type="button" aria-pressed={active === node.seq}
            aria-controls={rowId(node.seq)} tabIndex={index === Math.max(0, activeIndex) ? 0 : -1}
            onKeyDown={event => navigate(event, index)} onClick={() => selectNode(index)}>
            <span className="hawk-throughput-node-label">
              <Tooltip title={node.name}><span>{node.seq} · {node.name}</span></Tooltip>
              <strong>{node.rate} 条/分钟</strong>
              <small>{node.waiting ? `${node.waiting} 条待处理` : '无积压'}</small>
            </span>
          </button>)}
        </div>
      </div>
    </div>
    {hasOverflow && <div className="hawk-throughput-overview">
      <div className="hawk-throughput-overview-caption"><span>全链路</span><span>可见节点 {visibleStart}–{visibleEnd} / 共 {nodes.length} 个</span></div>
      <div className="hawk-throughput-overview-track">
        <span className="hawk-throughput-window" aria-hidden="true"
          style={{ left: `${view.left / view.total * 100}%`, width: `${view.width / view.total * 100}%` }} />
        <div className="hawk-throughput-overview-nodes" role="group" aria-label="全链路跳转">
          {nodes.map((node, index) => <Tooltip key={node.seq} title={`${node.seq} · ${node.name}`}>
            <button type="button" aria-label={`跳转到节点 ${node.seq} · ${node.name}`} aria-pressed={active === node.seq}
              tabIndex={index === Math.max(0, activeIndex) ? 0 : -1}
              onKeyDown={event => navigate(event, index)} onClick={() => selectNode(index)}>
              <span style={{ height: `${5 + (node.rate ?? 0) / max * 13}px` }} />
              <small>{node.seq}</small>
            </button>
          </Tooltip>)}
        </div>
      </div>
    </div>}
  </div>;
}

function nodeOperator(node: BatchNode | undefined) {
  if (!node) return undefined;
  if (node.operatorId) return operators.find(operator => operator.id === node.operatorId);
  const matches = operators.filter(operator => operator.name === node.name);
  return matches.length === 1 ? matches[0] : undefined;
}

const SPEED_FIELDS = [
  { key: 'qps', label: 'QPS 上限', configKey: '阶段QPS' },
  { key: 'concurrency', label: '并发', configKey: '阶段并发' },
] as const;

function speedValue(settings: NodeSpeedConfig, snapshot: BatchNode['config'], field: typeof SPEED_FIELDS[number]) {
  if (Object.hasOwn(settings, field.key)) return settings[field.key];
  const value = snapshot?.[field.configKey];
  return typeof value === 'number' ? value : undefined;
}

function invalidSpeed(settings: NodeSpeedConfig, demo: boolean) {
  return Object.values(settings).some(value => value !== undefined && (!Number.isInteger(value) || value < 1 || (demo && value > 128)));
}

export function BatchNodeConfigDrawer({ node, settings, editable, demo, onSave, onClose, mapping, openAdvanced, onMap }: {
  mapping?: NodeMapping;
  openAdvanced?: boolean;
  onMap?: (values: Record<string, string>, speed?: NodeSpeedConfig) => Promise<boolean>;
  node: BatchNode;
  settings?: NodeSpeedConfig;
  editable: boolean;
  demo: boolean;
  onSave: (settings: NodeSpeedConfig) => boolean;
  onClose: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<NodeSpeedConfig>(settings ?? {});
  const [fields, setFields] = useState(mapping?.values ?? {});
  const [saving, setSaving] = useState(false);
  const operator = nodeOperator(node);
  const [fieldMessage, messageHolder] = message.useMessage();
  const copyField = async (key: string) => {
    try { await navigator.clipboard.writeText(key); fieldMessage.success("已复制字段名"); }
    catch { fieldMessage.error("复制失败，请选择字段名后复制"); }
  };
  const advancedFields = Object.entries(node.config ?? {}).filter(([key, value]) =>
    value !== undefined && value !== '' && !/qps|并发|concurrency/i.test(key) && !/^(输入字段|输出字段|工作流输入字段)$/.test(key),
  );
  const changed = JSON.stringify(draft) !== JSON.stringify(settings ?? {});

  const fieldChanged = mapping && !mapping.locked && JSON.stringify(mapping.values) !== JSON.stringify(fields);
  const save = async () => {
    if (fieldChanged && onMap) {
      setSaving(true);
      try { if (await onMap(fields, changed && editable ? draft : undefined)) onClose(); }
      finally { setSaving(false); }
    } else if (editable && changed && onSave(draft)) onClose();
  };
  return <Drawer title={`${node.name} · 节点配置`} open mask={false} width="min(440px, 100vw)" onClose={onClose}
    footer={<div className="hawk-node-config-footer">
      <Button onClick={onClose}>关闭</Button>
      {(editable || (mapping && !mapping.locked)) && <Button type="primary" loading={saving}
        disabled={(!fieldChanged && !changed) || (changed && invalidSpeed(draft, demo))}
        onClick={() => void save()}>保存配置</Button>}
    </div>}>
    {messageHolder}
    <Tabs defaultActiveKey={openAdvanced ? "advanced" : "basic"} items={[
      { key: 'basic', label: '基础配置', children: <div className="hawk-node-config-content">
        {(['inputs', 'outputs'] as const).map(direction => {
          const label = direction === 'inputs' ? '输入字段' : '输出字段';
          const keys = (direction === 'inputs' ? node.inputFields : node.outputFields) ??
            operator?.[direction]?.map(field => field.key);
          return <section key={direction} className="hawk-node-fields" aria-label={label}>
            <h4>{label}{keys && <small>{keys.length} 项</small>}</h4>
            {keys?.length ? keys.map((key, index) => <div className="hawk-node-field-row" key={`${key}-${index}`}>
              <Input aria-label={`${label}名 ${index + 1}`} value={key} readOnly />
              <Button type="text" aria-label={`复制${label} ${key}`} icon={<CopyOutlined />}
                onClick={() => { void copyField(key); }} />
            </div>) : <p>{keys ? '无声明字段' : '此节点快照未包含字段定义'}</p>}
          </section>;
        })}
        <div className="hawk-node-config-speed">
          {SPEED_FIELDS.map(field => <div key={field.key}>
            <label htmlFor={`${id}-${field.key}`}>{field.label}</label>
            <InputNumber id={`${id}-${field.key}`} disabled={!editable} min={1} max={demo ? 128 : undefined}
              precision={0} placeholder="未记录" value={speedValue(draft, node.config, field) ?? null}
              onChange={value => setDraft(previous => ({ ...previous, [field.key]: value ?? undefined }))} />
          </div>)}
        </div>
      </div> },
      { key: 'advanced', label: '高级配置', children: <div className="hawk-throughput-fields">
        {mapping && <NodeInputMapping mapping={mapping} values={fields} onChange={setFields} />}
        {advancedFields.length ? <dl>{advancedFields.map(([key, value]) =>
          <div key={key}><dt>{key}</dt><dd>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd></div>,
        )}</dl> : !mapping && <span>此节点快照未包含高级配置</span>}
        {operator?.description && <section><h4>算子简介</h4><span>{operator.description}</span></section>}
      </div> },
    ]} />
  </Drawer>;
}

export function NodeThroughputDrawer({ batch, demo, longDemo, overview, onSave, onClose }: {
  batch: BatchRow;
  demo: boolean;
  longDemo: boolean;
  overview?: ReactNode;
  onSave: (settings: Record<number, NodeSpeedConfig>) => boolean;
  onClose: () => void;
}) {
  const id = useId();
  const tableViewport = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<number, HTMLTableRowElement>());
  const [draft, setDraft] = useState(batch.nodeSpeedSettings ?? {});
  const [active, setActive] = useState<number>();
  const editable = demo || Boolean(batch.nodeSpeedSettings);
  const source = longDemo ? [...batch.nodes.slice(0, 4), ...EXTRA_NODE_NAMES.map((name, index) => ({ seq: index + 5, name }))] : batch.nodes;
  const nodes = source.map((node, index) => ({
    ...node, rate: demo ? (longDemo ? LONG_DEMO_RATES[index] : DEMO_RATES[index % DEMO_RATES.length]) : undefined,
    waiting: demo ? (index === (longDemo ? 17 : 1) ? 128 : 0) : undefined,
  }));
  const rowId = (seq: number) => `${id}-node-${seq}`;

  function selectFromChart(seq: number) {
    setActive(seq);
    const viewport = tableViewport.current;
    const row = rows.current.get(seq);
    if (!viewport || !row) return;
    const headerHeight = viewport.querySelector('thead')?.getBoundingClientRect().height ?? 0;
    const bounds = viewport.getBoundingClientRect();
    const target = row.getBoundingClientRect();
    if (target.top >= bounds.top + headerHeight && target.bottom <= bounds.bottom) return;
    const offset = target.top - bounds.top - headerHeight - 8;
    viewport.scrollTo({ top: viewport.scrollTop + offset, behavior: scrollBehavior() });
  }

  const change = (seq: number, key: keyof NodeSpeedConfig, value: number | null) => {
    setDraft(previous => ({ ...previous, [seq]: { ...previous[seq], [key]: value ?? undefined } }));
  };
  const invalid = Object.values(draft).some(row => invalidSpeed(row, demo));
  const changed = JSON.stringify(draft) !== JSON.stringify(batch.nodeSpeedSettings ?? {});

  return <Drawer title="节点运行详情" open width="min(1000px, 100vw)" onClose={onClose}
    classNames={{ body: 'hawk-throughput-drawer-body' }}
    footer={<div className="hawk-throughput-footer">
      <span>{longDemo ? '演示数据 · 配置仅在当前页面保留' : demo ? '演示数据 · 应用后应用于本次演示' : ''}</span>
      <Space><Button onClick={onClose}>关闭</Button><Button type="primary" disabled={!editable || !changed || invalid}
        onClick={() => { if (onSave(draft)) onClose(); }}>应用配置</Button></Space>
    </div>}>
    {overview}
    {!nodes.length ? <Empty description="此批次暂无节点快照" /> : <>
      <div className="hawk-throughput-heading"><div><strong>算子吞吐量</strong><p>最近 1 分钟完成条数，按节点顺序排列</p></div>{demo && <Tag>演示数据</Tag>}</div>
      {demo ? <ThroughputChart nodes={nodes} active={active} onSelect={selectFromChart} rowId={rowId} /> :
        <div className="hawk-throughput-empty">暂无节点吞吐数据</div>}
      <div className="hawk-throughput-heading hawk-throughput-settings-heading"><div><strong>节点配置</strong><p>修改各节点的 QPS 上限和并发，完成后统一应用。</p></div></div>
      <div className="hawk-throughput-table-scroll" ref={tableViewport}><table className="hawk-throughput-table">
        <thead><tr><th scope="col">算子</th><th scope="col">QPS 上限</th><th scope="col">并发</th></tr></thead>
        <tbody>{nodes.map(node => <tr key={node.seq} id={rowId(node.seq)}
          ref={row => { if (row) rows.current.set(node.seq, row); else rows.current.delete(node.seq); }}
          onFocusCapture={() => setActive(node.seq)} className={active === node.seq ? 'is-active' : undefined}>
          <th scope="row"><button type="button" className="hawk-throughput-row-node"
            aria-pressed={active === node.seq} onClick={() => setActive(node.seq)}>{node.seq} · {node.name}</button></th>
          {SPEED_FIELDS.map(field => {
            const { key } = field;
            const snapshot = batch.nodes.find(item => item.seq === node.seq)?.config;
            const value = speedValue(draft[node.seq] ?? {}, snapshot, field);
            const label = `节点 ${node.seq} ${field.label}`;
            return <td key={key}><div className="hawk-throughput-control">
              {demo && <Slider min={1} max={128} value={Math.min(128, value ?? 1)}
                ariaLabelForHandle={`${label}滑块`} onChange={next => change(node.seq, key, next)} />}
              <InputNumber aria-label={label} disabled={!editable} min={1} max={demo ? 128 : undefined} precision={0} placeholder="—"
                value={value ?? null} onChange={next => change(node.seq, key, next)} />
            </div></td>;
          })}
        </tr>)}</tbody>
      </table></div>
    </>}
  </Drawer>;
}
