"use client";

import { useRef, useState, type PointerEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AiAssistantCard } from "@/components/ui/ai-assistant-card";
import { createDiagnosisResult, type DiagnosisContext } from "./prototype-diagnosis";
import type { DiagnosisModelOutput } from "../../../src/lib/diagnoser-output";
import type { NodeReference } from "./node-reference";
import type { NodeTrialRecord, TrialSample } from "./trial-run";
import { createConfigurationPlan, type ConfigurationPlan, type RepairOutcome } from "./diagnosis-repair";

type VerificationRun = { id: string; revision: number; phase: string; sample: TrialSample; records: Record<string, NodeTrialRecord> };
const sourceName = (context: DiagnosisContext) => context.source === "trial" ? "试跑" : context.source === "sample" ? "样本准备" : context.source === "draft" ? "当前草稿" : "配置校验";

export function DiagnosisPanel({ context, records, visible, draftRevision, onSelectRecord, onMinimize, onViewErrors, onFocus, onNotice, onViewSample }: {
  context: DiagnosisContext; records: DiagnosisContext[]; visible: boolean; draftRevision: number; references: NodeReference[]; liveNodeIds: string[];
  onAddReferences: (references: NodeReference[]) => void; onSelectRecord: (id: string) => void; onRemoveReference: (id: string) => void;
  onMinimize: () => void; onViewErrors: (nodeId?: string) => void; onFocus: (id: string, field?: string, direction?: NonNullable<NodeReference["field"]>["direction"]) => void; onNotice: (message: string) => void;
  onApply: (plan: ConfigurationPlan, sample?: TrialSample) => RepairOutcome;
  onRetry: (plan: ConfigurationPlan, sample: TrialSample) => RepairOutcome;
  onUndo: (plan: ConfigurationPlan) => RepairOutcome;
  trialRuns: VerificationRun[];
  onViewTrial: (id: string, nodeId?: string) => void; onViewSample: (sample: TrialSample) => void;
}) {
  const [result] = useState(() => ({ ...createDiagnosisResult(context), configuration_plan: createConfigurationPlan(context) }));
  const [position, setPosition] = useState(() => ({ x: typeof window === "undefined" ? 72 : Math.max(72, window.innerWidth - 510), y: 150 }));
  const [helpPreview, setHelpPreview] = useState(false);
  const [sent, setSent] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);
  const plan = result.configuration_plan;
  const stale = draftRevision !== context.revision;
  const targetLabel = context.nodes.find((node) => node.id === context.targetNodeId)?.label;
  const selectedNode = context.nodes.find((node) => node.id === context.targetNodeId);
  const owner = selectedNode?.readOnly || (!plan.changes.length && context.source === "trial") ? "交付研发" : "项目经理";
  const hasIssue = context.issues.length > 0;
  const changeText = plan.changes.map(change =>
    `${change.nodeLabel} 的 ${change.key}：将「${change.beforeLabel || "无"}」改为「${change.afterLabel}」。${change.reason}`
  ).join("\n");
  const issueText = context.issues.map(issue =>
    `${context.nodes.find(node=>node.id===issue.nodeId)?.label ?? targetLabel ?? "所选节点"} · ${issue.message}`
  ).join("；");
  const scopeText = context.sample ? `本次使用样本「${context.sample.name}」。` : "";
  const explain = `${sourceName(context)}记录（草稿版本 ${context.revision}）确认：${issueText}。${scopeText}`;
  const action = plan.changes.length
    ? `请项目经理核对当前草稿权限后手动修改：\n${changeText}\n修改后保存草稿。历史记录应保留原配置。`
    : owner === "交付研发"
      ? "现有记录可以确认所选异常，但不能进一步判断算子根因。请交付研发核对当次生效算子、实际输入输出及配置，若查出共享服务或资源异常，再交平台研发处理。"
      : "请项目经理按本次校验提示核对所选字段、输入配置与样本要求。如权限允许，在原页面人工调整并保存；若配置锁定，请交付研发协助。";
  const verification = context.source === "trial"
    ? "修改后用同一条样本重新试跑。确认所选节点不再出现原报错、实际输出与业务标准一致，才算解决。"
    : "修改后重新校验，确认原报错消失；有必要时用相同样本单条试跑，核对实际产物。";
  const output: DiagnosisModelOutput = {
    answer: hasIssue ? [explain,action,verification].join("\n\n") : "当前没有选中的报错。请从校验错误或试跑失败记录发起诊断。",
    handoff: hasIssue && owner === "交付研发" ? { recipient:"delivery_rnd", summary:"请核对所选报错对应的当次算子、实际输入输出与生效配置。" } : null,
  };
  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, startX: position.x, startY: position.y };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || !panel.current) return;
    const rect = panel.current.getBoundingClientRect();
    setPosition({ x: Math.max(48, Math.min(window.innerWidth - rect.width - 8, drag.current.startX + event.clientX - drag.current.x)), y: Math.max(134, Math.min(window.innerHeight - rect.height - 8, drag.current.startY + event.clientY - drag.current.y)) });
  };
  return <section ref={panel} className="p2-diagnoser p2-diagnoser-floating" aria-label="Diagnoser 一次性诊断" hidden={!visible} style={{ left: position.x, top: position.y }}>
    <AiAssistantCard feedRef={feed} empty={false}
      header={<div className="p2-diagnoser-window-bar" onPointerDown={startDrag} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}><strong>Diagnoser</strong><button aria-label="关闭 Diagnoser" title="关闭并保留结果" onClick={onMinimize}><X size={18} /></button></div>}
      context={<div className="p2-chat-context"><span>{sourceName(context)} · 版本 {context.revision}{context.attempt ? ` · 第 ${context.attempt} 次` : ""}{targetLabel ? ` · ${targetLabel}` : ""}</span>{stale && <small>草稿已变化，保留本次原记录</small>}</div>}
      composer={null}>
      <div className="p2-chat-answer p2-once-result">
        <strong>一次性报错诊断 · 本地演示</strong>
        {records.length > 1 && <label>最近排查<select aria-label="最近排查" value={context.id} onChange={event=>onSelectRecord(event.target.value)}>{records.map(r=><option key={r.id} value={r.id}>{sourceName(r)} · 版本 {r.revision} · {r.recordedAt}</option>)}</select></label>}
        <div className="p2-diagnosis-object">
          <h3>所选报错</h3><p>{issueText || "暂无"}</p>
          {context.sample && <p>样本：{context.sample.name}　<button className="p2-evidence-link" onClick={()=>onViewSample(context.sample!)}>查看本次样本</button></p>}
        </div>
        <article className="p2-diagnosis-body" aria-label="诊断正文"><h3>诊断答复</h3><p>{output.answer}</p></article>
        <div className="p2-repair-actions">
          <Button size="sm" variant="outline" onClick={()=>onViewErrors(context.targetNodeId)}>定位对应记录</Button>
          {plan.changes.length > 0 && <Button size="sm" variant="outline" onClick={()=>onFocus(plan.changes[0].nodeId,plan.changes[0].key)}>定位配置</Button>}
          {output.handoff && <Button size="sm" disabled={sent} onClick={()=>setHelpPreview(true)}>{sent?"已模拟送达":"请研发协助"}</Button>}
        </div>
        {sent && <p className="p2-once-muted">已模拟送达，研发是否接手、恢复尚未确认。</p>}
        {helpPreview && output.handoff && <section className="p2-help-preview"><h3>确认发送研发求助</h3><p>接收方：交付研发</p><p>范围：{context.workflowTitle ?? "当前工作流"} · 版本 {context.revision}{context.attempt ? ` · 第 ${context.attempt} 次` : ""}</p><p>求助摘要：{output.handoff.summary}</p><p className="p2-once-muted">受控定位记录仅供接收方按权限查看。原型仅模拟发送。</p><div className="p2-repair-actions"><Button size="sm" variant="outline" onClick={()=>setHelpPreview(false)}>取消</Button><Button size="sm" onClick={()=>{setHelpPreview(false);setSent(true);onNotice("求助已模拟送达");}}>确认发送</Button></div></section>}
      </div>
    </AiAssistantCard>
  </section>;
}
