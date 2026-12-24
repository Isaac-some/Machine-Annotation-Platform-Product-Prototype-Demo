import { useState } from "react";
import { ArrowRight, GitBranch, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { routeRelayInput, type WorkflowNodeData } from "@/app/lib/workflow";
import { matchesRoute } from "@/app/lib/route-rules";
import { numberField, portLabel, portLimit, relayPorts, ruleIssue, type RelaySource } from "@/app/lib/relay-ports";

type Props = {
  nodeId: string;
  sources: RelaySource[];
  targets: Record<string, string>;
  data: WorkflowNodeData;
  dirty: boolean;
  creating?: boolean;
  onChange: (data: WorkflowNodeData) => void;
  onClose: () => void;
  onSave: () => void;
  onAdd?: () => void;
};

export function RouteRelayInspector({ nodeId, sources, targets, data, dirty, creating, onChange, onClose, onSave, onAdd }: Props) {
  const [sample, setSample] = useState("");
  const [preview, setPreview] = useState("");
  const binding = data.mappings[routeRelayInput];
  const ports = relayPorts(data);
  const readOnly = Boolean(data.readOnly);
  const selected = sources.find(source => source.nodeId === binding?.sourceNodeId && source.field === binding.sourceField);
  const sourceIndex = selected ? String(sources.indexOf(selected)) : "";
  const mode = ports[0].mode;
  const suffix = mode === "suffix";
  const problem = ruleIssue(ports, selected?.type);
  const stamp = JSON.stringify([sourceIndex, ports, sample, targets]);
  const match = ports.find(port => matchesRoute(port, sample));
  const removed = Object.keys(targets).filter(id => !ports.some(port => port.id === id));
  const sourceId = nodeId + "-relay-source";
  const numeric = !!selected && numberField(selected.type);
  const updatePorts = (relayPorts: typeof ports) => onChange({ ...data, relayPorts });
  return <aside className={creating ? "p2-relay-dialog" : "p2-inspector"} aria-label="分支中继配置">
    {!creating && <header><button type="button" onClick={onClose} aria-label="关闭节点配置"><X size={18} /></button>
      <GitBranch size={19} aria-hidden="true" /><div><strong>分支中继</strong><small>按上游字段值分流</small></div>
    </header>}
    <div className="p2-inspector-scroll p2-route-relay-inspector">
      <section>
        <h3><label htmlFor={sourceId}>读取字段</label></h3>
        <select id={sourceId} value={sourceIndex} disabled={readOnly} onChange={event => {
          const source = event.target.value === "" ? undefined : sources[Number(event.target.value)];
          const mappings = { ...data.mappings };
          if (source) mappings[routeRelayInput] = { sourceType: "upstream", sourceNodeId: source.nodeId, sourceField: source.field };
          else delete mappings[routeRelayInput];
          onChange({ ...data, mappings, relayPorts: source && numberField(source.type)
            ? ports.map(port => ({ ...port, mode: "equals" })) : ports });
        }}>
          <option value="">选择一个上游输出字段</option>
          {sources.map((source, index) => <option key={JSON.stringify([source.nodeId, source.field])} value={index}>
            {source.nodeName} · {source.field} ({source.type})
          </option>)}
        </select>
        {binding && !selected && <small className="p2-error">上游字段已失效，请重新选择。</small>}
        {!sources.length && <small>请先连接输出数字或文本字段的上游节点。</small>}
      </section>
      <section>
        <h3>分支条件</h3>
        <div className="p2-relay-modes">
          <button type="button" disabled={readOnly} aria-pressed={!suffix}
            onClick={() => updatePorts(ports.map(port => ({ ...port, mode: "equals" })))}>字段值等于</button>
          <button type="button" disabled={readOnly || numeric} title={numeric ? "文件后缀需要文本字段" : undefined}
            aria-pressed={suffix} onClick={() => updatePorts(ports.map(port => ({ ...port, mode: "suffix" })))}>文件后缀</button>
        </div>
        <div className="p2-rule-rows">
          {ports.map((port, index) => <div key={port.id}>
            <Input value={port.value} disabled={readOnly} aria-label={"第 " + (index + 1) + " 条分支条件"}
              placeholder={suffix ? "如 csv" : "填写值"}
              onChange={event => updatePorts(ports.map(item => item.id === port.id ? { ...item, value: event.target.value } : item))} />
            <ArrowRight size={15} />
            <span title={targets[port.id]}>{targets[port.id] ?? "待连接"}</span>
            {!creating && !readOnly && ports.length > 2 && <button type="button" aria-label={"删除第 " + (index + 1) + " 条分支"}
              onClick={() => updatePorts(ports.filter(item => item.id !== port.id))}><Trash2 size={15} /></button>}
          </div>)}
        </div>
        {!creating && !readOnly && onAdd && (ports.length < portLimit || ports.some(port => !targets[port.id])) &&
          <button type="button" className="p2-dashed-add p2-relay-add" onClick={onAdd} disabled={dirty}><Plus size={15} />
            {ports.some(port => !targets[port.id]) ? "为未连接出口选择节点" : "添加分支"}</button>}
        {problem && <small role="alert" className="p2-error">{problem}</small>}
        {!!removed.length && <p className="p2-relay-help">保存后将断开与「{removed.map(id => targets[id]).join("、")}」的连线，保留节点。</p>}
        <p className="p2-relay-help">{suffix && "后缀不区分大小写，可省略开头的点。"}按顺序进入首个命中的分支。未命中或字段为空时，停止处理该条数据。</p>
      </section>
      <section>
        <h3><label htmlFor={sourceId + "-sample"}>路由预览</label></h3>
        <div className="p2-relay-preview">
          <Input id={sourceId + "-sample"} aria-label="样本字段值" placeholder={suffix ? "如 报告.PDF" : "输入样本值，可留空"} value={sample}
            onChange={event => { setSample(event.target.value); setPreview(""); }} />
          <Button variant="outline" disabled={!selected || !!problem} onClick={() => setPreview(stamp)}>预览去向</Button>
        </div>
        {preview === stamp && <p className="p2-relay-result" role="status">{match
          ? "出口 " + portLabel(match) + " → " + (targets[match.id] ?? "待连接")
          : "未命中 · 未继续处理"}</p>}
      </section>
    </div>
    <footer>{creating ? <Button variant="outline" onClick={onClose}>取消</Button> :
      <span>{readOnly ? "只读" : dirty ? "配置未保存" : "配置已保存"}</span>}
      {!readOnly && <Button disabled={!dirty || !selected || !!problem} onClick={onSave}>{creating ? "确认分支" : "保存配置"}</Button>}
    </footer>
  </aside>;
}
