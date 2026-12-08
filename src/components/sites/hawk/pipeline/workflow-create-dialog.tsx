'use client';

import { useState } from 'react';
import { Form, Input, Modal, Select, message } from 'antd';
import { operatorIsOnline, readCurrentOperatorMap } from '@/lib/operator-publication';
import { createNode, getOperator } from '../../../../../openhandle/app/lib/workflow';
import { canViewProject } from '../data/message-center';
import { readWorkspace, useWorkspace, writeWorkspace } from '../data/local-workspace';
import type { PipelineDraft } from '../data/mock-pipelines';
import { groupProjectId } from '../data/workspace-projects';
import { useDemoAccount } from '../message-center';

interface WorkflowCreateDialogProps {
  open: boolean;
  operator?: { code: string; name: string };
  onClose: () => void;
  onCreated: (id: string) => void;
}

export function WorkflowCreateDialog({ open, operator, onClose, onCreated }: WorkflowCreateDialogProps) {
  const workspace = useWorkspace();
  const account = useDemoAccount();
  const [form] = Form.useForm<{ project: number; title: string; intro?: string }>();
  const [msg, holder] = message.useMessage();
  const [saving, setSaving] = useState(false);
  const projects = workspace.projects.filter(project => canViewProject(account, project));

  async function createWorkflow() {
    if (saving) return;
    setSaving(true);
    let key: string | undefined;
    try {
      const values = await form.validateFields();
      const current = readWorkspace();
      const project = current.projects.find(item => item.id === values.project);
      if (!project || !canViewProject(account, project)) {
        form.setFields([{ name: 'project', errors: ['请选择有效项目'] }]);
        return;
      }
      const definition = operator && getOperator(operator.code);
      if (operator && (definition?.kind !== 'handler' || !operatorIsOnline(operator.code, readCurrentOperatorMap()))) {
        msg.error('该算子当前不可编排，请返回算子地图确认状态');
        return;
      }

      const draft: PipelineDraft = {
        id: 'new-' + crypto.randomUUID(),
        name: values.title.trim(),
        status: 'draft',
        description: values.intro?.trim() || null,
        outputs: [],
      };
      const start = createNode(getOperator('control.start')!, 'start', { x: 60, y: 180 });
      start.data.config['工作流输入字段'] = '[]';
      const end = createNode(getOperator('control.result')!, 'end', { x: definition ? 540 : 410, y: 180 });
      const nodes = [start];
      if (definition) {
        const node = createNode(definition, 'seed', { x: 300, y: 180 });
        node.data.label = operator?.name || definition.name;
        nodes.push(node);
      }
      nodes.push(end);
      const edges = definition ? [] : [{ id: 'start-end', source: 'start', target: 'end', type: 'phase2' }];

      key = 'annotation-demo.graph.' + draft.id;
      localStorage.setItem(key, JSON.stringify({ revision: 1, nodes: nodes.map(node => ({ ...node, type: 'phase2' })), edges }));
      const target = current.groups.find(group => groupProjectId(current, group) === project.id);
      const groups = target
        ? current.groups.map(group => group === target ? { ...group, projectId: project.id, drafts: [draft, ...group.drafts] } : group)
        : [{ project: project.name, projectId: project.id, drafts: [draft] }, ...current.groups];
      if (!await writeWorkspace({ ...current, groups })) throw new Error('新工作流保存失败');
      key = undefined;
      onClose();
      onCreated(draft.id);
    } catch (error) {
      if (key) localStorage.removeItem(key);
      if (!error || typeof error !== 'object' || !('errorFields' in error)) msg.error('新工作流保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  return <>
    {holder}
    <Modal open={open} title={operator ? '用算子新建工作流' : '新建 Pipeline'}
      width={600} okText={operator ? '创建并去编排' : '创建 Pipeline'} cancelText="取 消"
      onCancel={onClose} onOk={() => void createWorkflow()} confirmLoading={saving}
      cancelButtonProps={{ disabled: saving }} closable={!saving} maskClosable={!saving} keyboard={!saving}
      afterOpenChange={visible => { if (!visible) form.resetFields(); }}>
      <Form form={form} layout="vertical">
        {operator && <Form.Item label="起始算子"><Input readOnly value={operator.name || operator.code} /></Form.Item>}
        <Form.Item name="project" label="创建到（项目）" rules={[{ required: true, message: '请选择所属项目' }]}>
          <Select showSearch allowClear optionFilterProp="label" placeholder="请选择所属项目"
            options={projects.map(project => ({ value: project.id, label: project.name }))} />
        </Form.Item>
        <Form.Item name="title" label="标题" rules={[{ required: true, whitespace: true, message: '请输入标题' }]}>
          <Input placeholder="请输入 Pipeline 标题" />
        </Form.Item>
        <Form.Item name="intro" label="编排内容简介">
          <Input.TextArea rows={4} maxLength={500} showCount placeholder="请输入编排内容简介（选填）" />
        </Form.Item>
      </Form>
    </Modal>
  </>;
}
