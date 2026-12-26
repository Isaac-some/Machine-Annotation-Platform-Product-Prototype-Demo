'use client';

import { CheckOutlined, CloseOutlined, InfoCircleOutlined } from '@ant-design/icons';
import { Input, Switch, Tooltip } from 'antd';
import './executor-creation-form.css';

type Props = {
  name: string;
  description: string;
  testCase: boolean;
  invalidName?: boolean;
  onNameChange: (name: string) => void;
  onDescriptionChange: (description: string) => void;
  onTestCaseChange: (testCase: boolean) => void;
};

export function ExecutorCreationForm({ name, description, testCase, invalidName, onNameChange, onDescriptionChange, onTestCaseChange }: Props) {
  return <div className="hawk-executor-creation-form">
    <label>
      <span><span className="hawk-required">*</span> 执行器名称</span>
      <Input aria-label="执行器名称" aria-required aria-invalid={invalidName} status={invalidName ? 'error' : undefined} value={name} onChange={event => onNameChange(event.target.value)} placeholder="请输入执行器名称" maxLength={120} />
      {invalidName && <span className="hawk-composer-field-error" role="alert">请输入执行器名称</span>}
    </label>
    <label>
      <span>执行器简介</span>
      <Input aria-label="执行器简介" value={description} onChange={event => onDescriptionChange(event.target.value)} placeholder="请输入执行器简介" maxLength={240} />
    </label>
    <div className="hawk-executor-test-case">
      <span>测试用例 <Tooltip title="演示开关。创建后可在执行器中配置本次输入和执行设置。"><InfoCircleOutlined aria-label="测试用例说明" /></Tooltip></span>
      <Switch aria-label="测试用例" checked={testCase} onChange={onTestCaseChange} checkedChildren={<CheckOutlined />} unCheckedChildren={<CloseOutlined />} />
    </div>
  </div>;
}
