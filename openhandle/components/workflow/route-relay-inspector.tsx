import { useState } from "react";
import { ArrowRight, GitBranch, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { routeRelayInput, type WorkflowNodeData } from "@/app/lib/workflow";
import { allocationMode, fieldModes, matchesRoute, nextAllocation, type RouteMode } from "@/app/lib/route-rules";
import { portLabel, portLimit, relayPorts, ruleIssue, supportsMode, type RelaySource } from "@/app/lib/relay-ports";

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
  const allocation = allocationMode(mode);
  const quota = mode === "quota";
  const problem = ruleIssue(ports, selected?.type);
  const stamp = JSON.stringify([sourceIndex, ports, sample, targets]);
  const quantity = Number(sample);
  const validSample = !allocation || (Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 100);
  const previewCounts = ports.map(() => 0);
  let cursor = 0;
  let remaining = 0;
  if (allocation && validSample && !problem) {
    const limits = ports.map(port => quota ? Number(port.value) : Infinity);
    for (let row = 0; row < quantity; row++) {
      const index = nextAllocation(limits, previewCounts, cursor);
      if (index === undefined) { remaining = quantity - row; break; }
      previewCounts[index]++;
      cursor = (index + 1) % ports.length;
    }
  }
  const match = ports.find(port => matchesRoute(port, sample));
  const removed = Object.keys(targets).filter(id => !ports.some(port => port.id === id));
  const sourceId = nodeId + "-relay-source";
  const updatePorts = (relayPorts: typeof ports) => onChange({ ...data, relayPorts });
  const setMode = (next: RouteMode) => updatePorts(ports.map(port => ({
    ...port, mode: next, value: allocationMode(next) !== allocation || (allocation && mode !== next) ? "" : port.value,
  })));
  return <aside className={creating ? "p2-relay-dialog" : "p2-inspector"} aria-label="分支中继配置">
    {!creating && <header><button type="button" onClick={onClose} aria-label="关闭节点配置"><X size={18} /></button>
      <GitBranch size={19} aria-hidden="true" /><div><strong>分支中继</strong><small>配置分流方式和去向</small></div>
    </header>}
    <div className="p2-inspector-scroll p2-route-relay-inspector">
      <section>
        <h3>分流方式</h3>
        <div className="p2-relay-modes">
          <button type="button" disabled={readOnly} aria-pressed={!allocation} onClick={() => allocation && setMode("equals")}>按字段条件</button>
          <button type="button" disabled={readOnly} aria-pressed={mode === "round-robin"} onClick={() => setMode("round-robin")}>均分</button>
          <button type="button" disabled={readOnly} aria-pressed={quota} onClick={() => setMode("quota")}>按数量分配</button>
        </div>
      </section>
      {!allocation && <section>
        <h3><label htmlFor={sourceId}>读取字段</label></h3>
        <select id={sourceId} value={sourceIndex} disabled={readOnly} onChange={event => {
          const source = event.target.value === "" ? undefined : sources[Number(event.target.value)];
          const mappings = { ...data.mappings };
          if (source) mappings[routeRelayInput] = { sourceType: "upstream", sourceNodeId: source.nodeId, sourceField: source.field };
          else delete mappings[routeRelayInput];
          onChange({ ...data, mappings, relayPorts: source && !supportsMode(mode, source.type)
            ? ports.map(port => ({ ...port, mode: "equals" })) : ports });
        }}>
          <option value="">选择一个上游输出字段</option>
          {sources.map((source, index) => <option key={JSON.stringify([source.nodeId, source.field])} value={index}>
            {source.nodeName} · {source.field} ({source.type})
          </option>)}
        </select>
        {binding && !selected && <small className="p2-error">上游字段已失效，请重新选择。</small>}
        {!sources.length && <small>请先连接输出数字或文本字段的上游节点。</small>}
        <h3><label htmlFor={sourceId + "-mode"}>判断方式</label></h3>
        <select id={sourceId + "-mode"} disabled={readOnly} value={mode} onChange={event => setMode(event.target.value as RouteMode)}>
          {fieldModes.map(item => <option key={item.value} value={item.value}
            disabled={Boolean(selected && !supportsMode(item.value, selected.type))}>{item.label}</option>)}
        </select>
      </section>}
      <section>
        <h3>{quota ? "出口配额" : allocation ? "分配顺序" : "分支条件"}</h3>
        <div className="p2-rule-rows">
          {ports.map((port, index) => <div key={port.id}>
            {mode === "round-robin" ? <span>第 {index + 1} 个出口</span> : <Input value={port.value} disabled={readOnly} aria-label={"第 " + (index + 1) + (quota ? " 个出口配额" : " 条分支条件")}
              placeholder={quota ? "填写正整数" : suffix ? "如 csv" : "填写值"}
              onChange={event => updatePorts(ports.map(item => item.id === port.id ? { ...item, value: event.target.value } : item))} />}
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
        <p className="p2-relay-help">{quota ? "按到达顺序轮流分配，跳过已满出口。配额用完时停止分配，已取入的剩余记录进入未处理。"
          : allocation ? "按到达顺序依次分给各出口，分到末尾后回到第一个出口。"
          : (suffix ? "后缀不区分大小写，可省略开头的点。" : "") + "进入首个命中的分支。未命中或字段为空时进入 Else → 未处理。"}</p>
      </section>
      <section>
        <h3><label htmlFor={sourceId + "-sample"}>路由预览</label></h3>
        <div className="p2-relay-preview">
          <Input id={sourceId + "-sample"} aria-label={allocation ? "样本条数" : "样本字段值"} placeholder={allocation ? "输入 1–100 条" : suffix ? "如 报告.PDF" : "输入样本值，可留空"} value={sample}
            onChange={event => { setSample(event.target.value); setPreview(""); }} />
          <Button variant="outline" disabled={(!allocation && !selected) || !!problem || !validSample} onClick={() => setPreview(stamp)}>预览去向</Button>
        </div>
        {preview === stamp && <p className="p2-relay-result" role="status">{allocation ? ports.map((port, i) => (targets[port.id] ?? "待连接") + " " + previewCounts[i] + " 条").concat(remaining ? ["配额已用完 · 未处理 " + remaining + " 条"] : []).join(" · ") : match
          ? "出口 " + portLabel(match) + " → " + (targets[match.id] ?? "待连接")
          : "未命中 · 未继续处理"}</p>}
      </section>
    </div>
    <footer>{creating ? <Button variant="outline" onClick={onClose}>取消</Button> :
      <span>{readOnly ? "只读" : dirty ? "配置未保存" : "配置已保存"}</span>}
      {!readOnly && <Button disabled={!dirty || (!allocation && !selected) || !!problem} onClick={onSave}>{creating ? "确认分支" : "保存配置"}</Button>}
    </footer>
  </aside>;
}
