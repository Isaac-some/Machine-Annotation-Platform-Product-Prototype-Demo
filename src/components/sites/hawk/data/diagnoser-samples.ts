// Readable synthetic attachments for the existing notification and validation
// demo rows. These fixtures exercise the successful file-preparation path.
export type DiagnosisSampleEvidence =
  | { status: 'available'; name: string; content: string; expectedFormat: 'CSV'; actualFormat: 'JSON' | 'CSV'; requiredColumns?: string[] }
  | { status: 'path_error'; error: string };

export function diagnosisSample(batchId: number, rowkey: string, errorCode: string): DiagnosisSampleEvidence | undefined {
  if (batchId === 5887 && errorCode === 'INVALID_FORMAT' && /^demo-format-[123]$/.test(rowkey)) {
    const content = JSON.stringify([{ id: rowkey, label: '合成示例' }]);
    // The fixture contains JSON data; the demo format-review node expects CSV.
    JSON.parse(content);
    return { status: 'available', name: rowkey + '.json', content, expectedFormat: 'CSV', actualFormat: 'JSON' };
  }
  if (batchId === 5799 && errorCode === 'NODE_CONFIG' && rowkey === 'demo-rowkey-5799') {
    return { status: 'available', name: 'demo-input.csv', content: 'title,source_video\n合成示例,example.mp4\n', expectedFormat: 'CSV', actualFormat: 'CSV', requiredColumns: ['rowkey'] };
  }
  return undefined;
}
