'use client';
import { demoStorage } from '../../../../lib/demo-storage';

import { useState } from 'react';
import { Form, Input, Modal, Select, message } from 'antd';
import { createNode, getOperator } from '../../../../../openhandle/app/lib/workflow';
import { canViewProject } from '../data/message-center';
import { readWorkspace, useWorkspace, writeWorkspace } from '../data/local-workspace';
import type { PipelineDraft } from '../data/mock-pipelines';
import { groupProjectId } from '../data/workspace-projects';
import { useDemoAccount } from '../message-center';

interface WorkflowCreateDialogProps {
  open: boolean;
  existingDraft?: { id: string; title: string };
  onClose: () => void;
  onCreated: (id: string) => void;
}

export function WorkflowCreateDialog({ open, existingDraft, onClose, onCreated }: WorkflowCreateDialogProps) {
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
      const draft: PipelineDraft = {
        id: existingDraft?.id ?? 'new-' + crypto.randomUUID(),
        name: values.title.trim(),
        status: 'draft',
        description: values.intro?.trim() || null,
        outputs: [],
      };
      if (existingDraft) {
        if (!demoStorage.getItem('annotation-demo.graph.' + draft.id)) throw new Error('工作流画布尚未保存');
      } else {
        const start = createNode(getOperator('control.start')!, 'start', { x: 60, y: 180 });
        start.data.config['工作流输入字段'] = '[]';
        const end = createNode(getOperator('control.result')!, 'end', { x: 410, y: 180 });
        const edges = [{ id: 'start-end', source: 'start', target: 'end', type: 'phase2' }];
        key = 'annotation-demo.graph.' + draft.id;
        demoStorage.setItem(key, JSON.stringify({ revision: 1, nodes: [start, end].map(node => ({ ...node, type: 'phase2' })), edges }));
      }
      if (current.groups.some(group => group.drafts.some(item => item.id === draft.id))) throw new Error('此工作流已保存');
      const target = current.groups.find(group => groupProjectId(current, group) === project.id);
      const groups = target
        ? current.groups.map(group => group === target ? { ...group, projectId: project.id, drafts: [draft, ...group.drafts] } : group)
        : [{ project: project.name, projectId: project.id, drafts: [draft] }, ...current.groups];
      if (!await writeWorkspace({ ...current, groups })) throw new Error('新工作流保存失败');
      key = undefined;
      onClose();
      onCreated(draft.id);
    } catch (error) {
      if (key) demoStorage.removeItem(key);
      if (!error || typeof error !== 'object' || !('errorFields' in error)) msg.error('新工作流保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  return <>
    {holder}
    <Modal open={open} title={existingDraft ? '保存工作流到项目' : '新建 Pipeline'}
      width={600} okText={existingDraft ? '保存' : '创建 Pipeline'} cancelText="取消"
      onCancel={onClose} onOk={() => void createWorkflow()} confirmLoading={saving}
      cancelButtonProps={{ disabled: saving }} closable={!saving} maskClosable={!saving} keyboard={!saving}
      afterOpenChange={visible => { if (!visible) form.resetFields(); }}>
      <Form form={form} layout="vertical" initialValues={{ title: existingDraft?.title }}>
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
