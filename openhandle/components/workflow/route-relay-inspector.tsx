import { useState } from "react";
import { GitBranch, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FieldMapping, OperatorField } from "@/app/lib/workflow";

type Source = { nodeId: string; nodeName: string; field: string; type: string };

export function relaySupportsField(field: OperatorField) {
  return field.cardinality === "one" && /^(int|integer|long|number|float|double|string|str|text|any)$/i.test(field.type);
}

export function RouteRelayInspector({ nodeId, sources, routes, binding, dirty, readOnly, onChange, onClose, onSave }: {
  nodeId: string;
  sources: Source[];
  routes: { value: string; target?: string }[];
  binding?: FieldMapping;
  dirty: boolean;
  readOnly?: boolean;
  onChange: (binding?: FieldMapping) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const [sample, setSample] = useState("");
  const [preview, setPreview] = useState<{ field: string; sample: string }>();
  const selected = sources.find(source => source.nodeId === binding?.sourceNodeId && source.field === binding.sourceField);
  const sourceIndex = selected ? String(sources.indexOf(selected)) : "";
  const result = preview && preview.field === sourceIndex && preview.sample === sample;
  const match = result && routes.find(route => route.value === sample);
  const sourceId = `${nodeId}-relay-source`;

  return <aside className="p2-inspector" aria-label="分支中继配置">
    <header><button type="button" onClick={onClose} aria-label="关闭节点配置"><X size={18} /></button>
      <GitBranch size={19} aria-hidden="true" /><div><strong>分支中继</strong><small>按上游字段值分流</small></div>
    </header>
    <div className="p2-inspector-scroll p2-route-relay-inspector">
      <section>
        <h3><label htmlFor={sourceId}>读取字段</label></h3>
        <select id={sourceId} value={sourceIndex} disabled={readOnly} onChange={event => {
          const source = event.target.value === "" ? undefined : sources[Number(event.target.value)];
          setPreview(undefined);
          onChange(source ? { sourceType: "upstream", sourceNodeId: source.nodeId, sourceField: source.field } : undefined);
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
        <h3>分支出口</h3>
        <div className="p2-relay-routes">
          {routes.map(route => <div key={route.value}><b>{route.value}</b><span>{route.target ?? "待连接"}</span><small>字段值等于 {route.value}</small></div>)}
        </div>
        <p className="p2-relay-help">从画布上的 0、1 端口分别接线。其他值或空值记为未命中，停止处理该条数据。</p>
      </section>
      <section>
        <h3><label htmlFor={`${sourceId}-sample`}>路由预览</label></h3>
        <div className="p2-relay-preview">
          <Input id={`${sourceId}-sample`} aria-label="样本字段值" placeholder="输入 0、1 或其他值" value={sample}
            onChange={event => { setSample(event.target.value); setPreview(undefined); }} />
          <Button variant="outline" disabled={!selected} onClick={() => setPreview({ field: sourceIndex, sample })}>预览去向</Button>
        </div>
        {result && <p className="p2-relay-result" role="status">{match
          ? `出口 ${match.value} → ${match.target ?? "待连接"}`
          : "未命中 · 未继续处理"}</p>}
      </section>
    </div>
    <footer><span>{readOnly ? "只读" : dirty ? "配置未保存" : "配置已保存"}</span>
      {!readOnly && <Button disabled={!dirty || !selected} onClick={onSave}>保存配置</Button>}
    </footer>
  </aside>;
}
