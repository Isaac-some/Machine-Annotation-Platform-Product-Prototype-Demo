'use client';

import { useState } from 'react';
import { Alert, Form, Input, InputNumber, Modal, Radio, Select, Switch, Tabs, Typography } from 'antd';
import { BellOutlined, CheckCircleOutlined, SafetyOutlined, AimOutlined, ClockCircleOutlined, DatabaseOutlined, DollarCircleOutlined } from '@ant-design/icons';
import { executorSettings, type ExecutorSettings } from '../data/executor-settings';
import { validateStreamInput, type CidSourceKind, type StreamPolicy } from '../data/executor-streaming';
import { BranchConfigurationFields, initialBranchConfiguration, type BranchConfiguration } from './executor-branch-settings';
import { mappingIssue, outputTargetIssue, terminalTotalIsComparable } from '../data/executor-topology';
import type { LocalExecutor } from '../data/local-workspace';
import '../project/settings-dialog.css';
import './executor-configuration.css';

export type ExecutorConfigurationValues = { resource: string; count: number; resourceType: NonNullable<LocalExecutor['resourceType']>; settings: ExecutorSettings; runMode?: 'batch' | 'stream'; streamPolicy?: StreamPolicy; deliveryMode: 'sorted' | 'unsorted'; cidSourceKind?: CidSourceKind };
const modeHelp = {
  default: '无失败数据时自动结束并继续；有失败时等待人工处理。',
  rigorous: '每个工作流计算完毕后都等待人工确认结束，即使全部成功。',
  target: '达到目标成功率即放行；未达标只重试失败数据。',
};

export type ExecutorConfigurationSection = 'input' | 'execution' | 'reminders' | 'advanced';

export function ExecutorConfiguration({ executor, initialSection, summary, onCancel, onSave }: {
  executor: LocalExecutor;
  initialSection: ExecutorConfigurationSection;
  summary?: string;
  onCancel: () => void;
  onSave: (values: ExecutorConfigurationValues | undefined, branch?: BranchConfiguration) => Promise<void>;
}) {
  const [form] = Form.useForm<ExecutorConfigurationValues>();
  const [error, setError] = useState('');
  const [section, setSection] = useState(initialSection);
  const [saving, setSaving] = useState(false);
  const [branch, setBranch] = useState(() => initialBranchConfiguration(executor));
  const mode = Form.useWatch(['settings', 'mode'], form) ?? executorSettings(executor.settings).mode;
  const rule = Form.useWatch(['settings', 'filterRule'], form) ?? executorSettings(executor.settings).filterRule;
  const after = Form.useWatch(['settings', 'afterRetries'], form) ?? executorSettings(executor.settings).afterRetries;
  const runMode = Form.useWatch('runMode', form) ?? executor.runMode ?? 'batch';
  const waitingReminderEnabled = Form.useWatch(['streamPolicy', 'waitingReminderEnabled'], form) ?? executor.streamPolicy?.waitingReminderEnabled ?? true;
  const locked = Boolean(executor.runtime?.started);
  const limitsEditable = locked && executor.runMode === 'stream' && executor.stream?.phase !== 'completed' && !executor.stream?.endedIntake;
  const save = async () => {
    setError('');
    setSaving(true);
    try {
      const values = locked && executor.links ? undefined : await form.validateFields();
      if (executor.links) {
        const updated = { ...executor, ...branch };
        const invalidMapping = !locked && mappingIssue(updated, true);
        if (invalidMapping) { setSection('advanced'); setError(invalidMapping); return; }
        if (branch.totalTarget && !terminalTotalIsComparable(updated)) {
          setSection('execution');
          setError(outputTargetIssue(updated) ?? '无法保存合计目标');
          return;
        }
      }
      await onSave(values && {
        ...values,
        count: !executor.links && runMode === 'batch' ? executor.inputCount ?? 1 : values.count,
        streamPolicy: {
          maxRetries: 0, ...executor.streamPolicy, ...values.streamPolicy,
          targetOutputMode: 'count', targetOutputPercent: undefined, legacyTargetUnresolved: undefined, costLimitAction: 'drain',
          ...(executor.links && runMode === 'stream' ? { costLimitCents: branch.costLimit, inputLimit: branch.inputLimit, targetOutputCount: undefined } : {}),
        },
        settings: executorSettings(values.settings),
      }, executor.links ? branch : undefined);
    } catch (issue) {
      if (issue instanceof Error) setError(issue.message);
      else if (issue && typeof issue === 'object' && 'errorFields' in issue) {
        const fields = issue.errorFields as { name: (string | number)[] }[];
        const name = fields[0]?.name;
        if (name) {
          setSection(['resource', 'resourceType', 'count', 'cidSourceKind'].includes(String(name[0])) ? 'input'
            : String(name[1]).startsWith('waiting') ? 'reminders' : 'execution');
          requestAnimationFrame(() => form.scrollToField(name, { focus: true }));
        }
      }
    } finally { setSaving(false); }
  };

  const inputPanel = <section className="hawk-settings-section">
        <div className="hawk-settings-section-heading"><h3>本次输入资源</h3><p>{locked ? '执行已开始，输入资源已锁定。' : '设置执行器启动时读取的资源。'}</p></div>
        <div className="hawk-executor-settings-fields">
          <Form.Item name="resource" dependencies={['runMode']} label="资源路径 / 圈选 ID" rules={[{ required: true, whitespace: true, message: '请填写输入资源' }, { pattern: /^(tos|cid|local|https?):\/\/.+/i, message: '请填写 tos://、CID:// 或有效的资源路径' }, ({ getFieldValue }) => ({ validator(_, value) { try { if (getFieldValue('runMode') === 'stream') validateStreamInput(value ?? ''); return Promise.resolve(); } catch (issue) { return Promise.reject(issue); } } })]}><Input disabled={locked} placeholder={runMode === 'stream' ? 'CID://资源ID（本期流式仅支持 CID）' : 'tos://目录/input.csv 或 CID://资源ID'} /></Form.Item>
          {runMode === 'stream' && <><Alert type="info" showIcon message="本期流式仅支持 CID，CSV 请先入库或改用整批运行。" /><Form.Item name="cidSourceKind" label="CID 来源"><Select disabled={locked} placeholder="选择来源类型，核对是否支持持续灌入" allowClear options={[{ value: 'ingestion', label: '入库流程 CID · 可持续灌入' }, { value: 'batch-output', label: '批次输出 CID · 可持续灌入' }, { value: 'selection', label: '平台圈选 CID · 仅现有数据，不支持灌入' }]} /></Form.Item></>}
          <div className="hawk-executor-config-grid">
            <Form.Item name="resourceType" label="输入资源类型" rules={[{ required: true }]}><Select disabled={locked} options={[{ value: 'video', label: '视频' }, { value: 'image', label: '图片' }, { value: 'audio', label: '音频' }, { value: 'other', label: '其他' }]} /></Form.Item>
            {(runMode === 'stream' || executor.links) && <Form.Item name="count" label="原始输入资源总量（条，原型模拟）" rules={[{ required: true, type: 'integer', min: 1, max: 10000, message: '原型支持 1–10,000 条模拟输入' }]}><InputNumber disabled={locked} min={1} max={10000} precision={0} style={{ width: '100%' }} /></Form.Item>}
          </div>
        </div>
      </section>;

  const executionPanel = <>
      <section className="hawk-settings-section">
        <div className="hawk-settings-section-heading"><h3>执行设置</h3><p>决定每个环节的结束与接续方式。</p></div>
        <Form.Item name="runMode" label="运行方式"><Radio.Group disabled={locked} options={[{ value: 'batch', label: '整批运行' }, { value: 'stream', label: '流式运行' }]} /></Form.Item>
        {executor.links ? <Alert type="info" showIcon message={runMode === 'stream' ? '符合准入的记录逐条进入下游。' : '上游批次处理完成后派发对应下游。'} /> : runMode === 'stream' ? <div className="hawk-executor-target-settings hawk-stream-settings">
          <Alert type="info" showIcon message="达到任一运行限制后全部批次暂停，不再自动收尾；保存配置不会自动继续。" />
          <section className="hawk-stream-config-group">
            <div className="hawk-stream-config-heading"><DatabaseOutlined aria-hidden="true" /><div><strong>输入与目标成品</strong><p>目标与取入上限可择一或同时填写；预计所需输入仅供参考。</p></div></div>
            <div className="hawk-executor-config-grid">
              <Form.Item name={['streamPolicy', 'targetOutputCount']} label="最终可交付成品目标（选填，份）" getValueFromEvent={value => value ?? undefined}><InputNumber disabled={locked && !limitsEditable} min={1} precision={0} placeholder="留空表示不设成品目标" style={{ width: '100%' }} /></Form.Item>
              <Form.Item name={['streamPolicy', 'inputLimit']} label="原始数据取入上限（选填，条）" getValueFromEvent={value => value ?? undefined}><InputNumber disabled={locked && !limitsEditable} min={1} precision={0} placeholder="留空持续处理来源可用数据" style={{ width: '100%' }} /></Form.Item>
            </div>
          </section>
          <section className="hawk-stream-config-group">
            <div className="hawk-stream-config-heading"><DollarCircleOutlined aria-hidden="true" /><div><strong>成本控制</strong><p>费用预测只作参考；只有真实费用触顶时才按此设置处理。</p></div></div>
            <div className="hawk-executor-config-grid">
              <Form.Item name={['streamPolicy', 'costLimitCents']} label="总成本上限（选填，元）" getValueProps={value => ({ value: value === undefined ? undefined : value / 100 })} getValueFromEvent={value => value === null || value === undefined ? undefined : Math.round(value * 100)}><InputNumber disabled={locked && !limitsEditable} min={0.01} precision={2} placeholder="留空表示不设上限" style={{ width: '100%' }} /></Form.Item>
            </div>
            <Typography.Paragraph className="hawk-executor-config-note">触顶后全部暂停，未完成队列与已有结果保留；在途请求的实际结算仍需核对，不承诺严格封顶。</Typography.Paragraph>
          </section>
        </div> : <><div className="hawk-settings-row">
          <div className="hawk-settings-row-label"><strong>执行模式</strong><p>应用于本次执行器的所有环节。</p></div>
          <div>
            <Form.Item name={['settings', 'mode']}><Radio.Group aria-label="执行模式" optionType="button" className="hawk-executor-mode" options={[{ value: 'default', label: <><CheckCircleOutlined aria-hidden="true" />默认</> }, { value: 'rigorous', label: <><SafetyOutlined aria-hidden="true" />严谨</> }, { value: 'target', label: <><AimOutlined aria-hidden="true" />目标模式</> }]} /></Form.Item>
            <p className="hawk-executor-mode-help">{modeHelp[mode as ExecutorSettings['mode']]}</p>
          </div>
        </div>
        {mode === 'target' && <div className="hawk-executor-target-settings">
          <div className="hawk-executor-config-grid">
            <Form.Item name={['settings', 'targetRate']} label="成功率达到多少即可放行" rules={[{ required: true, type: 'number', min: 0, max: 100, message: '请输入 0–100 之间的成功率' }]}><InputNumber min={0} max={100} precision={1} suffix="%" style={{ width: '100%' }} /></Form.Item>
            <Form.Item name={['settings', 'filterRule']} label="成功率计算规则"><Select options={[{ value: 'exclude', label: '排除过滤数据' }, { value: 'include', label: '包含过滤数据（计为失败）' }]} /></Form.Item>
          </div>
          <p className="hawk-executor-rate-formula">{rule === 'exclude' ? '成功率 = 成功 ÷（总量 − 过滤）' : '成功率 = 成功 ÷ 总量；过滤计为失败'}</p>
          <div className="hawk-executor-config-grid">
            <Form.Item name={['settings', 'maxRetries']} label="未达标，最多重试" rules={[{ required: true, type: 'integer', min: 0, max: 100, message: '请输入 0–100 之间的整数' }]}><InputNumber min={0} max={100} precision={0} suffix="次" style={{ width: '100%' }} /></Form.Item>
            <Form.Item name={['settings', 'afterRetries']} label="重试次数用完后"><Select options={[{ value: 'wait', label: '仍未达标则停止，等待人工处理' }, { value: 'continue', label: '无论是否达标均放行' }]} /></Form.Item>
          </div>
          <Typography.Paragraph className="hawk-executor-config-note">只重试失败数据，保留成功与正常过滤的数据；次数不含首次运行，0 表示不自动重试。</Typography.Paragraph>
          {after === 'continue' && <Alert type="warning" showIcon message="未达标也会放行，仅成功结果进入下一步，数据损失可能累积。" />}
        </div>}
        </>}
      </section>
      {executor.links && <BranchConfigurationFields executor={{ ...executor, runMode }} section="execution" config={branch} setConfig={setBranch} />}
      <section className="hawk-settings-section" hidden={runMode === 'stream'}>
        <div className="hawk-settings-section-heading"><h3>交付文件</h3><p>只影响输出文件的行顺序，不改变批次或处理顺序。</p></div>
        <Form.Item name="deliveryMode" label="交付文件排序"><Radio.Group disabled={locked} aria-label="执行器交付文件排序" optionType="button" options={[{ value: 'sorted', label: '按输入顺序排序' }, { value: 'unsorted', label: '不排序，更快生成' }]} /></Form.Item>
      </section>
  </>;

  const remindersPanel = <>
    {runMode === 'stream' && !executor.links && <section className="hawk-stream-config-group">
            <div className="hawk-stream-config-heading"><ClockCircleOutlined aria-hidden="true" /><div><strong>等待新数据提醒</strong><p>整个执行器暂无数据可处理时开始计时；提醒不会暂停运行。</p></div></div>
            <Form.Item name={['streamPolicy', 'waitingReminderEnabled']} label="等待提醒" valuePropName="checked"><Switch disabled={locked && !limitsEditable} checkedChildren="开启" unCheckedChildren="关闭" /></Form.Item>
            {waitingReminderEnabled && <div className="hawk-executor-config-grid">
              <Form.Item name={['streamPolicy', 'waitingNormalMinutes']} label="普通通知（等待分钟数）" rules={[{ required: true, type: 'integer', min: 1, message: '请填写正整数分钟' }]}><InputNumber disabled={locked && !limitsEditable} min={1} precision={0} style={{ width: '100%' }} /></Form.Item>
              <Form.Item name={['streamPolicy', 'waitingUrgentMinutes']} label="加急通知（等待分钟数）" rules={[{ required: true, type: 'integer', min: 1, message: '请填写正整数分钟' }, ({ getFieldValue }) => ({ validator(_, value) { return value > getFieldValue(['streamPolicy', 'waitingNormalMinutes']) ? Promise.resolve() : Promise.reject(new Error('加急时间须晚于普通通知')); } })]} dependencies={[['streamPolicy', 'waitingNormalMinutes']]}><InputNumber disabled={locked && !limitsEditable} min={1} precision={0} style={{ width: '100%' }} /></Form.Item>
            </div>}
            <Typography.Paragraph className="hawk-executor-config-note">默认等待30分钟普通通知、60分钟加急，均从本段等待开始计算，每级各提醒一次。恢复处理或人工暂停后结束本段等待；复用现有通知体系。</Typography.Paragraph>
          </section>}
      <section className="hawk-settings-section">
        <div className="hawk-settings-section-heading"><h3><BellOutlined aria-hidden="true" /> 待处理提醒</h3></div>
        <div className="hawk-settings-row hawk-executor-reminder-row">
          <div className="hawk-settings-row-label"><strong>加急提醒</strong><p>停止且需人工处理时，是否加急提醒？</p></div>
          <div>
            <Form.Item name={['settings', 'urgentReminder']}><Radio.Group disabled={locked} aria-label="停止且需人工处理时加急提醒" optionType="button" className="hawk-executor-reminder" options={[{ value: true, label: '是，开启提醒' }, { value: false, label: '否，不加急' }]} /></Form.Item>
            <p className="hawk-executor-config-note">开启后突出显示待处理提醒。当前为本地演示，不发送真实消息。</p>
          </div>
        </div>
      </section>
  </>;

  return <Modal title={<div className="hawk-settings-heading"><span>执行器配置</span>
      <p>{locked ? '执行已开始，输入和运行方式已锁定。' : '配置本次执行的输入、运行方式和提醒。'}</p></div>}
    open centered width={780} className="hawk-settings-modal hawk-executor-configuration"
    okText="保存配置" confirmLoading={saving} okButtonProps={{ disabled: locked && !limitsEditable && !executor.links }}
    cancelText={locked && !limitsEditable && !executor.links ? '关闭' : '取消'} onCancel={onCancel} onOk={save}>
    <Form form={form} disabled={locked && !limitsEditable && !executor.links} layout="vertical" initialValues={{
      deliveryMode: executor.deliveryMode ?? 'sorted', resource: executor.input ?? '', count: executor.inputCount ?? 1,
      resourceType: executor.resourceType ?? 'video', cidSourceKind: executor.cidSourceKind,
      settings: executorSettings(executor.settings), runMode: executor.runMode ?? 'batch',
      streamPolicy: { waitingReminderEnabled: true, waitingNormalMinutes: 30, waitingUrgentMinutes: 60,
        costLimitAction: 'drain', maxRetries: 0, observationSize: 1000, ...executor.streamPolicy },
    }}>
      {summary && <Alert className="hawk-executor-config-alert" type="info" showIcon message="刚才的试算（仅供参考）" description={summary} />}
      {executor.streamPolicy?.legacyTargetUnresolved && <Alert className="hawk-executor-config-alert" type="warning" showIcon message="旧目标缺少输入基准，请重新确认成品数量后保存" />}
      {error && <Alert className="hawk-executor-config-alert" type="error" role="alert" showIcon message={error} />}
      <Tabs activeKey={section} onChange={key => setSection(key as ExecutorConfigurationSection)} items={[
        { key: 'input', label: '输入资源', children: inputPanel, forceRender: true },
        { key: 'execution', label: '执行设置', children: executionPanel, forceRender: true },
        { key: 'reminders', label: '提醒配置', children: remindersPanel, forceRender: true },
        ...(executor.links ? [{ key: 'advanced', label: '高级配置', children: <BranchConfigurationFields executor={executor} section="advanced" config={branch} setConfig={setBranch} />, forceRender: true }] : []),
      ]} />
    </Form>
  </Modal>;
}
