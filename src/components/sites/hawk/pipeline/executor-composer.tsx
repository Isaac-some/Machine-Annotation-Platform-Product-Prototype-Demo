"use client";

import { useMemo, useRef, useState } from "react";
import { Button, Empty, Input, List, Modal, Select, Space, Switch, Tabs, Typography } from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  PlusOutlined,
  SearchOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { publishedFlowId, type PipelineDraft } from "../data/mock-pipelines";

import { incompatibleInput, topologyIssue, workflowDisplayOrder, workflowTopology, workflowLinks, type ExecutorTemplate, type WorkflowLink, type RelayRule } from '../data/executor-topology';
import { ExecutorBranchMap } from './executor-branch-map';
import { conditionLabel, ExecutorRelay } from './executor-relay';
import type { LocalExecutor } from '../data/local-workspace';
import './executor-composer.css';
export type ExecutorDraft = LocalExecutor;

export type SplitPublication = { name: string; parts: { name: string; description: string }[] };
export type SplitComposer = {
  purpose?: 'trial';
  requestId: string;
  title: string;
  projectName?: string;
  parts: { name: string; description: string; labels: string[]; parentIndex?: number; relay?: RelayRule }[];
  error?: string;
  onPublish: (publication: SplitPublication) => void;
};

function ExecutorComposerDialog({
  open,
  initialFlowId,
  flows,
  onCancel,
  onCreated,
  split,
  templates = [],
  recommendedTemplates = [],
}: {
  open: boolean;
  initialFlowId?: string;
  flows: PipelineDraft[];
  onCancel: () => void;
  onCreated: (executor: ExecutorDraft) => void;
  split?: SplitComposer;
  templates?: ExecutorTemplate[];
  recommendedTemplates?: ExecutorTemplate[];
}) {
  const [name, setName] = useState(split ? `${split.title}执行器` : '');
  const [parts, setParts] = useState(split?.parts ?? []);
  const isForked = parts.some(part => part.relay);
  const [description, setDescription] = useState("");
  const [keyword, setKeyword] = useState("");
  const [error, setError] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [testCaseEnabled, setTestCaseEnabled] = useState(false);
  const [mode, setMode] = useState<'manual' | 'library'>('manual');
  const [libraryTab, setLibraryTab] = useState<'recommended' | 'saved'>('recommended');
  const [libraryTemplate, setLibraryTemplate] = useState<ExecutorTemplate>();
  const submitted = useRef(false);
  const [executorId] = useState(() => 'executor-' + Date.now());
  const [selectedIds, setSelectedIds] = useState<string[]>(
    initialFlowId && flows.some((flow) => flow.id === initialFlowId) ? [initialFlowId] : [],
  );

  const selected = useMemo(
    () => selectedIds.map((id) => flows.find((flow) => flow.id === id)).filter((flow): flow is PipelineDraft => Boolean(flow)),
    [flows, selectedIds],
  );
  const available = flows.filter((flow) => !selectedIds.includes(flow.id) && `${flow.name} ${publishedFlowId(flow)} ${flow.description ?? ''}`.toLowerCase().includes(keyword.trim().toLowerCase()));

  const [customLinks, updateLinks] = useState<WorkflowLink[]>();
  const [relaySource, setRelaySource] = useState<string>();
  const setCustomLinks = (list: WorkflowLink[]) => {
    // Removing or re-parenting the penultimate sibling restores a plain connection.
    const counts = new Map<string, number>();
    list.forEach(({from}) => counts.set(from, (counts.get(from) ?? 0) + 1));
    updateLinks(list.map(link => counts.get(link.from) === 1 && link.relay ? {from:link.from, to:link.to} : link));
  };
  const [selection, setSelection] = useState<string>();
  const [relation, setRelation] = useState<'add' | 'connect'>();
  const [template, setTemplate] = useState<ExecutorTemplate>();
  const libraryTemplates = libraryTab === 'recommended' ? recommendedTemplates : templates;
  const filteredLibraryTemplates = libraryTemplates.filter(item => `${item.name} ${item.description ?? ''}`.toLowerCase().includes(keyword.trim().toLowerCase()));
  const links = customLinks ?? workflowLinks({ flows: selected });
  const topology = workflowTopology({ flows: selected, links });
  const ordered = workflowDisplayOrder(topology).map(index => selected[index]);
  const pathIsLinear = topology.children.every(next => next.length <= 1);
  const siblings = (id: string) => {
    if (pathIsLinear) return ordered.map(flow => flow.id);
    const parent = links.find(edge => edge.to === id)?.from;
    return parent ? links.filter(edge => edge.from === parent).map(edge => edge.to) : [id];
  };
  const focusRow = (id: string) => {
    setSelection(id);
    setRelation(undefined);
    requestAnimationFrame(() => document.getElementById(`executor-composition-${id}`)?.focus());
  };
  const add = (id: string, from?: string) => {
    if (selectedIds.includes(id)) return;
    const added = flows.find(flow => flow.id === id);
    if (!added) return;
    const parent = from ?? ordered.at(-1)?.id;
    const proposed = parent ? [...links, { from: parent, to: id }] : [];
    const issue = topologyIssue([...selected, added], proposed);
    if (issue) { setError(issue); return; }
    if (from || customLinks) setCustomLinks(proposed);
    setSelectedIds(current => [...current, id]);
    setRelation(undefined);
    setError('');
  };
  const connect = (from: string, to: string) => {
    if (links.some(edge => edge.from === from && edge.to === to)) { setRelation(undefined); return; }
    const next = [...links.filter(edge => edge.to !== to), { from, to }];
    const issue = topologyIssue(selected, next);
    if (issue) { setError(issue); return; }
    setCustomLinks(next);
    setError('');
    setRelation(undefined);
  };
  const remove = (id: string) => {
    const descendants = links.filter(edge => edge.from === id);
    const parent = links.find(edge => edge.to === id)?.from;
    if (customLinks && descendants.length && !parent) { setError('请先移除入口工作流的下游'); return; }
    const next = links.filter(edge => edge.from !== id && edge.to !== id);
    if (parent) next.push(...descendants.map(edge => ({ from: parent, to: edge.to })));
    const kept = selected.filter(flow => flow.id !== id);
    const issue = kept.length ? topologyIssue(kept, next) : undefined;
    if (issue) { setError(issue); return; }
    if (customLinks) setCustomLinks(next);
    setSelectedIds(kept.map(flow => flow.id));
    if (id === selection) { setSelection(undefined); setRelation(undefined); }
    setError('');
  };
  const canMove = (id: string, direction: -1 | 1) => {
    const group = siblings(id);
    const index = group.indexOf(id) + direction;
    return index >= 0 && index < group.length;
  };
  const move = (id: string, direction: -1 | 1) => {
    if (!canMove(id, direction)) return;
    const group = siblings(id);
    const index = group.indexOf(id);
    const target = index + direction;
    if (!pathIsLinear) {
      // Move a branch together with its descendants and the condition on its incoming link.
      const next = [...links];
      const a = next.findIndex(edge => edge.to === id);
      const b = next.findIndex(edge => edge.to === group[target]);
      [next[a], next[b]] = [next[b], next[a]];
      setCustomLinks(next);
    } else {
      [group[index], group[target]] = [group[target], group[index]];
      if (customLinks) setCustomLinks(group.slice(1).map((to, i) => ({ from: group[i], to })));
      setSelectedIds(group);
    }
    setError('');
  };
  const openTemplateLibrary = () => {
    setMode('library');
    setLibraryTab('recommended');
    setLibraryTemplate(undefined);
    setKeyword('');
    setError('');
  };
  const useLibraryTemplate = () => {
    if (!libraryTemplate) return;
    if (libraryTemplate.flows.some(item => !flows.some(flow => flow.id === item.id && publishedFlowId(flow) === publishedFlowId(item)))) {
      setError('模板引用的发布版本不可用，请重新选择工作流');
      return;
    }
    setTemplate(libraryTemplate);
    setSelectedIds(libraryTemplate.flows.map(flow => flow.id));
    setCustomLinks(workflowLinks(libraryTemplate));
    setMode('manual');
    setKeyword('');
    setError('');
  };

  return (
    <Modal
      title={
        <Space>
          <ThunderboltOutlined style={{ color: "#1677ff" }} />
          <span>{split ? '发布并创建执行器' : '创建执行器'}</span>
        </Space>
      }
      open={open}
      width={split ? 640 : 920}
      centered
      className={`hawk-executor-composer${split ? ' is-split' : ''}`}
      destroyOnHidden
      okText={split ? '发布工作流并创建执行器' : '创建执行器'}
      okButtonProps={{ disabled: !split && mode === 'library' }}
      cancelText="取 消"
      onCancel={onCancel}
      onOk={() => {
        setAttempted(true);
        if (split) {
          if (!name.trim() || parts.some(part => !part.name.trim())) return;
          split.onPublish({ name: name.trim(), parts: parts.map(part => ({ name: part.name.trim(), description: part.description.trim() })) });
          return;
        }
        if (!name.trim() || selected.length === 0 || submitted.current) return;
        const issue = topologyIssue(selected, links) ?? incompatibleInput(selected, links);
        if (issue) { setError(issue); return; }
        const inherited = template?.fieldMappings && Object.fromEntries(links.flatMap(link => {
          const original = template.links?.some(edge => edge.from === link.from && edge.to === link.to);
          return original && template.fieldMappings?.[link.to] ? [[link.to, template.fieldMappings[link.to]]] : [];
        }));
        submitted.current = true;
        try { onCreated({
          id: executorId,
          name: name.trim(),
          source: 'selection',
          description: description.trim(),
          flowIds: ordered.map(flow => flow.id),
          flows: ordered,
          // Plain chains retain serial pause/retry, alarms, and streaming semantics.
          links: pathIsLinear && !ordered.slice(1).some(flow => flow.inputs?.length) ? undefined : links,
          fieldMappings: inherited,
        }); } catch { submitted.current = false; setError('未能应用于本次演示，请重试。已填内容会保留。'); }
      }}
    >
      <Typography.Paragraph type="secondary" style={{ marginBottom: 14 }}>
        {split ? (isForked ? '画布将生成 ' + parts.length + ' 个批次。分支中继按条件分流，不单独生成批次。' : '当前画布需拆成 ' + parts.length + ' 条工作流。拆分算子会产生多条后续输入，只有通过执行器才能按顺序串联运行。') + (split.purpose === 'trial' ? '本次创建试跑执行器，用于验证完整链路。' : '') + (split.projectName ? '创建后可在「' + split.projectName + '」的' + (split.purpose === 'trial' ? '其他批次' : '执行器') + '页签查看。' : '') : '选择已发布的工作流并设置串联或分支。创建后在详情中配置字段和运行规则。'}
      </Typography.Paragraph>
      {(error || split?.error) && <Typography.Paragraph type="danger" role="alert">{error || split?.error}</Typography.Paragraph>}
      {split ? <div className="hawk-split-composer">
        <label><span><span className="hawk-required">*</span> 执行器名称</span><Input aria-label="执行器名称" aria-required aria-invalid={attempted && !name.trim()} status={attempted && !name.trim() ? 'error' : undefined} value={name} maxLength={120} onChange={event => setName(event.target.value)} />{attempted && !name.trim() && <span className="hawk-composer-field-error" role="alert">请输入执行器名称</span>}</label>
        <div className="hawk-split-heading"><Typography.Text strong>{isForked ? '分支关系与工作流名称' : '执行顺序与工作流名称'}</Typography.Text><Typography.Text type="secondary">由画布确定</Typography.Text></div>
        <ol>{parts.map((part, index) => <li key={index}>
          <span className="hawk-composer-sequence">{index + 1}</span>
          <div>{isForked && part.parentIndex !== undefined && <span className="hawk-split-relation">
            来自 {parts[part.parentIndex]?.name || '上游工作流'}{part.relay && <> · {conditionLabel(part.relay)}</>}
          </span>}<Input aria-label={`第${index + 1}段名称`} aria-required aria-invalid={attempted && !part.name.trim()} status={attempted && !part.name.trim() ? 'error' : undefined} value={part.name} maxLength={120} onChange={event => setParts(current => current.map((item, row) => row === index ? { ...item, name: event.target.value } : item))} />{attempted && !part.name.trim() && <span className="hawk-composer-field-error" role="alert">请输入第 {index + 1} 条工作流名称</span>}<Typography.Text type="secondary">{part.labels.join(' → ')}</Typography.Text>
            <details><summary>工作流简介（可选）</summary><Input.TextArea rows={2} aria-label={`第${index + 1}段简介`} value={part.description} maxLength={240} onChange={event => setParts(current => current.map((item, row) => row === index ? { ...item, description: event.target.value } : item))} /></details>
          </div>
        </li>)}</ol>
      </div> : <>
        <div className="hawk-composer-information">
          <label><span><span className="hawk-required">*</span> 执行器名称</span><Input aria-label="执行器名称" aria-required aria-invalid={attempted && !name.trim()} status={attempted && !name.trim() ? 'error' : undefined} value={name} onChange={(event) => setName(event.target.value)} placeholder="执行器名称" maxLength={120} />{attempted && !name.trim() && <span className="hawk-composer-field-error" role="alert">请输入执行器名称</span>}</label>
          <label><span>执行器简介（可选）</span><Input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={240} placeholder="执行器简介（可选）" /></label>
          <label className="hawk-composer-switch"><span>测试用例</span><Switch aria-label="测试用例" checked={testCaseEnabled} onChange={setTestCaseEnabled} /></label>
        </div>
        {mode === 'manual' ? <>
        <Button className="hawk-template-library-entry" onClick={openTemplateLibrary}>从模板库创建</Button>
        <div className="hawk-composer-columns">
        <section className="hawk-composer-available">
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <Typography.Text strong>已发布工作流</Typography.Text>
            <Input prefix={<SearchOutlined />} value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="搜索名称、Flow ID 或简介" allowClear />
            <List
              size="small"
              className="hawk-composer-candidates"
              dataSource={available.slice(0, 50)}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有可添加的工作流" /> }}
              renderItem={(flow) => (
                <List.Item actions={[<Button key="add" type="link" icon={<PlusOutlined />} onClick={() => add(flow.id)}>添加</Button>]}>
                  <List.Item.Meta title={<span>{flow.name} <Typography.Text type="secondary" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>({publishedFlowId(flow)})</Typography.Text></span>} description={flow.description || '暂无描述'} />
                </List.Item>
              )}
            />
            {available.length > 50 && <Typography.Text type="secondary">显示前 50 条，请搜索缩小范围</Typography.Text>}
          </Space>
        </section>
        <section className={`hawk-composer-selected${attempted && !selected.length ? ' is-invalid' : ''}`} aria-label="执行顺序（必填）">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <Typography.Text strong><span className="hawk-required">*</span> 执行顺序</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>上游和分支关系</Typography.Text>
          </div>
          {attempted && !selected.length && <span className="hawk-composer-field-error" role="alert">请从左侧至少添加一条工作流</span>}
          {selected.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="从左侧添加工作流" style={{ marginTop: 90 }} />
          ) : (
            <div className="hawk-composer-graph-layout"><div className="hawk-composer-graph-rail"><ExecutorBranchMap flows={ordered} links={links} rowStep={104} rowOffset={48} active={selection} onSelect={focusRow} onRelay={setRelaySource} /></div><Space direction="vertical" className="hawk-composer-selection" style={{ width: "100%" }} size={8}>
              {ordered.map((flow, index) => (
                <div key={flow.id} id={`executor-composition-${flow.id}`} tabIndex={-1} className={selection === flow.id ? 'hawk-composer-flow is-selected' : 'hawk-composer-flow'} >
                  <span style={{ width: 24, height: 24, borderRadius: 6, background: "#e6f4ff", color: "#1677ff", display: "grid", placeItems: "center", fontWeight: 600 }}>{index + 1}</span>
                  <div className="hawk-composer-flow-copy"><Typography.Text strong>{flow.name}</Typography.Text><div><Typography.Text type="secondary" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>{publishedFlowId(flow)}</Typography.Text></div>{flow.description && <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>{flow.description}</Typography.Text></div>}</div>
                  <Space size={0}><Button type="link" size="small" aria-label={`设置 ${flow.name} 的分支`} onClick={() => { setSelection(flow.id); setRelation('add'); }}>分支</Button><Button type="text" aria-label={'上移 ' + flow.name} icon={<ArrowUpOutlined />} disabled={!canMove(flow.id, -1)} onClick={() => move(flow.id, -1)} /><Button type="text" aria-label={'下移 ' + flow.name} icon={<ArrowDownOutlined />} disabled={!canMove(flow.id, 1)} onClick={() => move(flow.id, 1)} /><Button type="text" aria-label={'移除 ' + flow.name} danger icon={<DeleteOutlined />} onClick={() => remove(flow.id)} /></Space>
                </div>
              ))}
            </Space></div>
          )}
          {selection && relation && <div className="hawk-composer-relation">
            <Space><Button size="small" type={relation === 'add' ? 'primary' : 'default'} onClick={() => setRelation('add')}>添加分支</Button><Button size="small" type={relation === 'connect' ? 'primary' : 'default'} onClick={() => setRelation('connect')}>连接已有工作流</Button></Space>
            <Select key={selection + relation} aria-label={relation === 'add' ? '选择新分支工作流' : '选择已选工作流'} placeholder={relation === 'add' ? '选择新分支工作流' : '选择已选工作流作为下游'} showSearch optionFilterProp="label"
              options={(relation === 'add' ? flows.filter(flow => !selectedIds.includes(flow.id)) : selected.filter(flow => flow.id !== selection)).map(flow => ({ value: flow.id, label: flow.name }))}
              onChange={id => relation === 'add' ? add(id, selection) : connect(selection, id)} />
            {relation === 'connect' && <Typography.Text type="secondary">连接会替换所选工作流当前的直接上游。</Typography.Text>}
          </div>}
        </section>
        </div></> : <div className="hawk-template-library">
          <div className="hawk-template-library-header">
            <Button type="link" onClick={() => { setMode('manual'); setKeyword(''); }}>返回手动创建</Button>
            <Typography.Title level={5} style={{ margin: 0 }}>执行器模板库</Typography.Title>
            <span />
          </div>
          <Tabs activeKey={libraryTab} onChange={key => { setLibraryTab(key as 'recommended' | 'saved'); setLibraryTemplate(undefined); setKeyword(''); }} items={[{ key: 'recommended', label: '推荐模板' }, { key: 'saved', label: '我保存的' }]} />
          <Input prefix={<SearchOutlined />} value={keyword} onChange={event => setKeyword(event.target.value)} placeholder="搜索模板名称或简介" allowClear />
          <div className="hawk-template-library-columns">
            <div className="hawk-template-library-list">
              {filteredLibraryTemplates.length ? filteredLibraryTemplates.map(item => <button type="button" key={item.id} className={`hawk-template-card${libraryTemplate?.id === item.id ? ' is-selected' : ''}`} onClick={() => setLibraryTemplate(item)}>
                <strong>{item.name}</strong>
                <span>{item.description || '暂无简介'}</span>
                <small>{item.flows.length} 个工作流</small>
              </button>) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={libraryTab === 'saved' ? '还没有保存的模板' : '暂无推荐模板'} />}
            </div>
            <div className="hawk-template-library-preview">
              {libraryTemplate ? <>
                <div className="hawk-template-preview-heading"><Typography.Text strong>{libraryTemplate.name}</Typography.Text><Typography.Text type="secondary">{libraryTemplate.flows.length} 个工作流</Typography.Text></div>
                <Typography.Paragraph type="secondary">{libraryTemplate.description || '暂无简介'}</Typography.Paragraph>
                <ol>{libraryTemplate.flows.map((flow, index) => <li key={flow.id}><span>{index + 1}</span><div><Typography.Text strong>{flow.name}</Typography.Text><Typography.Text type="secondary">{publishedFlowId(flow)}</Typography.Text><Typography.Text type="secondary">{flow.description || '暂无简介'}</Typography.Text></div></li>)}</ol>
                <Button type="primary" block onClick={useLibraryTemplate}>使用此模板</Button>
              </> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="从左侧选择模板" />}
            </div>
          </div>
        </div>}
      </>}
      {relaySource && <ExecutorRelay from={relaySource} flows={selected} links={links}
        onClose={() => setRelaySource(undefined)} onSave={setCustomLinks} />}
    </Modal>
  );
}

export function ExecutorComposer(props: {
  open: boolean;
  initialFlowId?: string;
  flows: PipelineDraft[];
  onCancel: () => void;
  onCreated: (executor: ExecutorDraft) => void;
  split?: SplitComposer;
  templates?: ExecutorTemplate[];
  recommendedTemplates?: ExecutorTemplate[];
}) {
  if (!props.open) return null;
  return <ExecutorComposerDialog key={props.split?.requestId ?? props.initialFlowId ?? 'all'} {...props} />;
}
