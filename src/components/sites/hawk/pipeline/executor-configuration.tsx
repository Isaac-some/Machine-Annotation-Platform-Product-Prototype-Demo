'use client';

import { useRef, useState } from 'react';
import { Alert, Form, InputNumber, Modal, Radio, Select, Switch, Typography } from 'antd';
import { BellOutlined, CheckCircleOutlined, SafetyOutlined, AimOutlined, ClockCircleOutlined, DatabaseOutlined, DollarCircleOutlined } from '@ant-design/icons';
import { executorSettings, type ExecutorSettings } from '../data/executor-settings';
import type { CidSourceKind, StreamPolicy } from '../data/executor-streaming';
import { BranchConfigurationFields, initialBranchConfiguration, type BranchConfiguration } from './executor-branch-settings';
import { outputTargetIssue, terminalTotalIsComparable } from '../data/executor-topology';
import { useWorkspace, type LocalExecutor } from '../data/local-workspace';
import { initialExecutorInput, resolveExecutorInput, type InputDraft } from '../data/executor-input';
import { ExecutorInputFields } from './executor-input-fields';
import '../project/settings-dialog.css';
import './executor-configuration.css';

export type ExecutorConfigurationValues = { resource: string; count: number; inputRowKeys?: string[]; resourceType: NonNullable<LocalExecutor['resourceType']>; settings: ExecutorSettings; runMode?: 'batch' | 'stream'; streamPolicy?: StreamPolicy; deliveryMode: 'sorted' | 'unsorted'; cidSourceKind?: CidSourceKind };
const modeHelp = {
  default: '无失败数据时自动结束并继续；有失败时等待人工处理。',
  rigorous: '每个工作流计算完毕后都等待人工确认结束，即使全部成功。',
  target: '达到目标成功率即放行；未达标只重试失败数据。',
};

export type ExecutorConfigurationSection = 'input' | 'execution';
type ConfigurationDraft = InputDraft & Pick<ExecutorConfigurationValues, 'resourceType' | 'settings' | 'streamPolicy' | 'deliveryMode'>;

export function isExecutionFinished(executor: LocalExecutor) {
  return executor.runtime?.state === 'completed' || executor.runtime?.state === 'ended' || executor.branchRun?.stop === '人工结束';
}

export function ExecutorConfiguration({ executor, initialSection, summary, onCancel, onSave }: {
  executor: LocalExecutor;
  initialSection: ExecutorConfigurationSection;
  summary?: string;
  onCancel: () => void;
  onSave: (values: ExecutorConfigurationValues | undefined, branch?: BranchConfiguration) => Promise<void>;
}) {
  const { batches } = useWorkspace();
  const [form] = Form.useForm<ConfigurationDraft>();
  const initialInput = initialExecutorInput(executor);
  const method = Form.useWatch('method', form) ?? initialInput.method;
  const executionRef = useRef<HTMLElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [inputOpen, setInputOpen] = useState(true);
  const [confirmStreaming, setConfirmStreaming] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [branch, setBranch] = useState(() => initialBranchConfiguration(executor));
  const mode = Form.useWatch(['settings', 'mode'], form) ?? executorSettings(executor.settings).mode;
  const rule = Form.useWatch(['settings', 'filterRule'], form) ?? executorSettings(executor.settings).filterRule;
  const after = Form.useWatch(['settings', 'afterRetries'], form) ?? executorSettings(executor.settings).afterRetries;
  const runMode = Form.useWatch('runMode', form) ?? executor.runMode ?? 'batch';
  const waitingReminderEnabled = Form.useWatch(['streamPolicy', 'waitingReminderEnabled'], form) ?? executor.streamPolicy?.waitingReminderEnabled ?? true;
  const finished = isExecutionFinished(executor);
  const locked = finished || Boolean(executor.runtime?.started);
  const limitsEditable = !finished && locked && executor.runMode === 'stream' && executor.stream?.phase !== 'completed' && !executor.stream?.endedIntake;
  const readOnly = finished || (locked && !limitsEditable && !executor.links);
  const onChange = (change: Partial<ConfigurationDraft>, draft: ConfigurationDraft) => {
    if (locked) return;
    if (change.runMode === 'stream' && draft.method !== 'cid') {
      form.setFieldValue('runMode', 'batch');
      setConfirmStreaming(true);
    } else if (change.method && change.method !== 'cid' && draft.runMode === 'stream') {
      form.setFieldsValue({ runMode: 'batch' });
      setNotice('已切换为整批运行。流式运行仅支持导入圈选 ID。');
    } else if (change.method || change.runMode) setNotice('');
  };
  const save = async () => {
    if (readOnly || saving) return;
    setError('');
    setSaving(true);
    try {
      const values = locked && executor.links ? undefined : await form.validateFields();
      if (executor.links && branch.totalTarget && !terminalTotalIsComparable(executor)) {
        throw new Error(outputTargetIssue({ ...executor, ...branch }) ?? '无法保存合计目标');
      }
      await onSave(values && {
        ...resolveExecutorInput(executor, values, batches),
        resourceType: values.resourceType,
        deliveryMode: values.deliveryMode,
        runMode: values.runMode,
        streamPolicy: {
          maxRetries: 0, ...executor.streamPolicy, ...values.streamPolicy,
          targetOutputMode: 'count', targetOutputPercent: undefined, legacyTargetUnresolved: undefined, costLimitAction: 'drain',
          ...(executor.links && runMode === 'stream' ? { costLimitCents: branch.costLimit, inputLimit: branch.inputLimit, targetOutputCount: undefined } : {}),
        },
        settings: executorSettings(locked ? executor.settings : { ...executor.settings, ...values.settings }),
      }, executor.links ? branch : undefined);
    } catch (issue) {
      if (issue instanceof Error) {
        setError(issue.message);
        requestAnimationFrame(() => errorRef.current?.scrollIntoView({ block: 'nearest' }));
      }
      else if (issue && typeof issue === 'object' && 'errorFields' in issue) {
        const fields = issue.errorFields as { name: (string | number)[] }[];
        const name = fields[0]?.name;
        if (name) {
          if (!['settings', 'streamPolicy', 'deliveryMode'].includes(String(name[0]))) setInputOpen(true);
          requestAnimationFrame(() => form.scrollToField(name, { focus: true }));
        }
      }
    } finally { setSaving(false); }
  };

  const executionPanel = <>
      <section ref={executionRef} className="hawk-settings-section">
        <div className="hawk-settings-section-heading"><h3>执行设置</h3></div>
        <Form.Item name="runMode" label="运行方式" required extra={executor.links ? runMode === 'stream' ? '按条件逐条分发，处理完本轮输入后结束。' : '上游批次处理完成后派发到对应下游。' : undefined}><Radio.Group disabled={locked} options={[{ value: 'batch', label: '整批运行' }, { value: 'stream', label: '流式运行' }]} /></Form.Item>
        {executor.links ? null : runMode === 'stream' ? <div className="hawk-executor-target-settings hawk-stream-settings">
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
      {executor.links && <BranchConfigurationFields executor={{ ...executor, runMode }} config={branch} setConfig={setBranch} />}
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
      {(executor.links || runMode === 'batch') && <section className="hawk-settings-section">
        <div className="hawk-settings-section-heading"><h3><BellOutlined aria-hidden="true" /> 待处理提醒</h3></div>
        <div className="hawk-settings-row hawk-executor-reminder-row">
          <div className="hawk-settings-row-label"><strong>加急提醒</strong><p>需要人工处理时提醒</p></div>
          <div>
            <Form.Item name={['settings', 'urgentReminder']}><Radio.Group disabled={locked} aria-label="停止且需人工处理时加急提醒" optionType="button" className="hawk-executor-reminder" options={[{ value: true, label: '是，开启提醒' }, { value: false, label: '否，不加急' }]} /></Form.Item>
            <p className="hawk-executor-config-note">{executor.links
              ? (runMode === 'stream' ? '成本或取入达到上限、批次异常导致暂停时加急。' : '成本达到上限、批次异常导致暂停时加急。') + '手动暂停和达标不触发。'
              : '批次需要人工确认才能继续时加急。'}仅在页面内提示。</p>
          </div>
        </div>
      </section>}
  </>;

  const switchToStreaming = () => {
    form.setFieldsValue({ method: 'cid', runMode: 'stream' });
    setInputOpen(true);
    setNotice('');
    setConfirmStreaming(false);
    requestAnimationFrame(() => form.scrollToField('cid', { block: 'center', focus: true, behavior: 'instant' }));
  };

  return <><Modal title={<div className="hawk-settings-heading"><span>执行器配置</span>
      {locked && <p>{readOnly ? '当前配置仅供查看。' : '执行已开始，输入和运行方式已锁定。保存配置不会自动继续运行。'}</p>}</div>}
    open centered width={800} className="hawk-settings-modal hawk-executor-configuration"
    afterOpenChange={open => { if (open && initialSection === 'execution') executionRef.current?.scrollIntoView({ block: 'start' }); }}
    okText="保存配置" confirmLoading={saving} okButtonProps={{ disabled: readOnly }}
    cancelText={readOnly ? '关闭' : '取消'} keyboard={!confirmStreaming} maskClosable={!confirmStreaming}
    onCancel={() => { if (!confirmStreaming) onCancel(); }} onOk={save}>
    <Form form={form} disabled={readOnly} layout="vertical" onValuesChange={onChange} initialValues={{
      ...initialInput, deliveryMode: executor.deliveryMode ?? 'sorted',
      resourceType: executor.resourceType, settings: executorSettings(executor.settings),
      streamPolicy: { waitingReminderEnabled: true, waitingNormalMinutes: 30, waitingUrgentMinutes: 60,
        costLimitAction: 'drain', maxRetries: 0, observationSize: 1000, ...executor.streamPolicy },
    }}>
      {summary && <Alert className="hawk-executor-config-alert" type="info" showIcon message="刚才的试算（仅供参考）" description={summary} />}
      {executor.streamPolicy?.legacyTargetUnresolved && <Alert className="hawk-executor-config-alert" type="warning" showIcon message="旧目标缺少输入基准，请重新确认成品数量后保存" />}
      {error && <div ref={errorRef}><Alert className="hawk-executor-config-alert" type="error" role="alert" showIcon message={error} /></div>}
      <ExecutorInputFields executor={executor} batches={batches} method={method} streaming={runMode === 'stream'}
        notice={notice} open={inputOpen} onToggle={() => setInputOpen(value => !value)} />
      {executionPanel}
      {remindersPanel}
    </Form>
  </Modal>
    <Modal title="切换到流式运行？" open={confirmStreaming && !locked} centered
      okText="切换并填写圈选 ID" cancelText="取消" cancelButtonProps={{ autoInsertSpace: false }}
      onOk={switchToStreaming} onCancel={() => setConfirmStreaming(false)}>
      流式运行仅支持圈选 ID（CID）。确认后将切换输入方式，当前输入草稿会保留。
    </Modal>
  </>;
}
