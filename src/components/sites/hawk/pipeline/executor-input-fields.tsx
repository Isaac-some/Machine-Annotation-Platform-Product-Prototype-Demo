'use client';

import { DownOutlined, InboxOutlined, InfoCircleOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { Form, Input, InputNumber, Radio, Select, Tooltip, Upload } from 'antd';
import { canInheritBatch, MATERIALS, normalizeCid, normalizeCsv, parseRowKeys, type InputMethod } from '../data/executor-input';
import { MAX_DEMO_INPUTS } from '../data/executor-observation';
import type { LocalExecutor } from '../data/local-workspace';
import type { BatchRow } from '../data/mock-batches';

const methods = [
  { key: 'csv', label: '上传 CSV', help: '填写 CSV 路径，或选择本机 CSV 文件。' },
  { key: 'keys', label: '填写主键生成 CSV', help: '每行填写一个主键，将按填写顺序生成资源清单。' },
  { key: 'cid', label: '导入圈选 ID', help: '可用于整批和流式运行，支持直接填写 ID 或 CID:// 开头的资源地址。' },
  { key: 'batch', label: '继承批次结果', help: '使用同一项目内已完成或已导出批次的成功结果。' },
] as const;

export function ExecutorInputFields({ executor, batches, method, streaming, notice, open, onToggle }: {
  executor: LocalExecutor;
  batches: BatchRow[];
  method: InputMethod;
  streaming: boolean;
  notice: string;
  open: boolean;
  onToggle: () => void;
}) {
  const form = Form.useFormInstance();
  const locked = Boolean(executor.runtime?.started);
  const batchId = Form.useWatch('batchId', form);
  const batch = batches.find(row => row.id === batchId);
  const showCount = (streaming || Boolean(executor.links)) && (method === 'cid' || method === 'csv');
  const hint = streaming ? '流式运行仅支持导入圈选 ID。使用其他输入方式将切换为整批运行。' : notice;

  return <section className="hawk-settings-section hawk-config-input">
    <div className="hawk-settings-section-heading">
      <h3><button type="button" className="hawk-config-toggle" aria-expanded={open} onClick={onToggle}><DownOutlined />本次输入资源</button></h3>
      {!open && <span>{methods.find(item => item.key === method)?.label}</span>}
    </div>
    <div hidden={!open}>
      <Form.Item name="resourceType" label="素材类型" rules={[{ required: true, message: '请选择素材类型' }]}>
        <Radio.Group disabled={locked} options={Object.entries(MATERIALS).map(([value, label]) => ({ value, label }))} />
      </Form.Item>
      <Form.Item name="method" label="选择文件上传方式" className="hawk-config-method" rules={[{ required: true }]}>
        <Radio.Group disabled={locked} aria-label="选择文件上传方式">
          {methods.map(({ key, label, help }) => <Radio value={key} key={key}>
            {label}<Tooltip title={help}><QuestionCircleOutlined aria-hidden="true" /></Tooltip>
          </Radio>)}
        </Radio.Group>
      </Form.Item>
      {!locked && hint && <p className="hawk-config-input-hint" role="status"><InfoCircleOutlined aria-hidden="true" />{hint}</p>}

      {method === 'csv' && <>
        <Form.Item name="csv" label="CSV 的 TOS 路径" validateFirst rules={[
          { required: true, whitespace: true, message: '请上传 CSV 文件或填写路径' },
          { validator: async (_, value) => { normalizeCsv(value, executor.input); } },
        ]}>
          <Input disabled={locked} allowClear placeholder="要以 .csv 结尾，本地上传后自动填充" />
        </Form.Item>
        {!locked && <Upload.Dragger accept=".csv,text/csv" disabled={locked} maxCount={1} showUploadList={false}
          beforeUpload={file => {
            if (!/\.csv$/i.test(file.name) || file.size > 1024 ** 3) {
              form.setFields([{ name: 'csv', errors: ['请选择不超过 1 GB 的 CSV 文件'] }]);
            } else {
              form.setFieldsValue({ csv: 'local://' + file.name });
            }
            return Upload.LIST_IGNORE;
          }}>
          <InboxOutlined aria-hidden="true" />
          <p>点击或拖拽上传</p><small>仅限 CSV 文件，最高 1 GB · 仅在本地模拟</small>
        </Upload.Dragger>}
      </>}

      {method === 'keys' && <Form.Item name="rowKeys" label="主键" rules={[
        { required: true, whitespace: true, message: '请填写主键，每行一个' },
        { validator: async (_, value) => { if (parseRowKeys(value).length > MAX_DEMO_INPUTS) throw new Error('本地模拟最多支持 10,000 条主键'); } },
      ]} extra="每行一个主键，保存时按行生成 CSV，空行将忽略。">
        <Input.TextArea disabled={locked} autoSize={{ minRows: 3, maxRows: 6 }} placeholder="请输入主键，每行一个" />
      </Form.Item>}

      {method === 'cid' && <div className={streaming ? 'hawk-executor-config-grid' : undefined}>
        <Form.Item name="cid" label="圈选 ID" validateFirst rules={[
          { required: true, whitespace: true, message: '请输入圈选 ID' },
          { validator: async (_, value) => { normalizeCid(value); } },
        ]}>
          <Input disabled={locked} allowClear placeholder="请输入圈选 ID" />
        </Form.Item>
        {streaming && <Form.Item name="cidSourceKind" label="CID 来源">
          <Select disabled={locked} placeholder={executor.links ? '请选择圈选 ID 的来源' : '选择来源，确认能否持续灌入'} allowClear options={[
            { value: 'ingestion', label: executor.links ? '入库流程 CID' : '入库流程 CID · 可持续灌入' },
            { value: 'batch-output', label: executor.links ? '批次输出 CID' : '批次输出 CID · 可持续灌入' },
            { value: 'selection', label: '平台圈选 CID · 仅现有数据' },
          ]} />
        </Form.Item>}
      </div>}

      {method === 'batch' && <Form.Item name="batchId" label="继承批次" rules={[
        { required: true, message: '请选择要继承的批次' },
        { validator: async (_, value) => {
          if (!locked && value && !batches.some(row => row.id === value && canInheritBatch(executor, row))) throw new Error('该批次已不可用，请重新选择');
        } },
      ]} extra={batch && canInheritBatch(executor, batch)
        ? '将继承成功结果 ' + batch.success.toLocaleString() + ' 条' + (batch.success > MAX_DEMO_INPUTS ? '，本地仅模拟前 10,000 条。' : '。')
        : '仅可继承本项目中已完成或已导出的批次成功结果。'}>
        <Select disabled={locked} showSearch optionFilterProp="label" placeholder="搜索批次 ID 或名称" notFoundContent="未找到可继承的批次"
          options={batches.filter(row => row.projectId === executor.projectId && row.executorId !== executor.id).map(row => ({
            value: row.id, label: row.id + ' · ' + row.name + '（' + row.status + '）', disabled: !canInheritBatch(executor, row),
          }))} />
      </Form.Item>}

      {showCount && <Form.Item name="count" className="hawk-config-input-count" label="模拟输入量" rules={[
        { required: true, type: 'integer', min: 1, max: MAX_DEMO_INPUTS, message: '请输入 1–10,000 之间的整数' },
      ]}>
        <InputNumber disabled={locked} min={1} max={MAX_DEMO_INPUTS} precision={0} suffix="条" />
      </Form.Item>}
    </div>
  </section>;
}
