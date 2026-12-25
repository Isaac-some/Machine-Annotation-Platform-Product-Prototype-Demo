// The model returns one displayable body. Handoff metadata is consumed by the
// service for a separately authorized action, not rendered as a second answer.
export type DiagnosisHandoff = {
  recipient: 'delivery_rnd' | 'platform_rnd';
  summary: string;
};

export type DiagnosisModelOutput = {
  answer: string;
  handoff: DiagnosisHandoff | null;
};
