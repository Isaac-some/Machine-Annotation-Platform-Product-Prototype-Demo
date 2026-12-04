import { useState } from 'react';
import { Button, Checkbox, Drawer, Empty, Popover, Space, Tooltip, message } from 'antd';
import { CopyOutlined, DownOutlined, DownloadOutlined } from '@ant-design/icons';
import { strToU8, zipSync } from 'fflate';
import { ARTIFACT_GROUPS, isDownloadable, saveBatchFile, type BatchArtifact, type DownloadableArtifact } from '../data/batch-artifacts';
import './batch-downloads.css';

export function BatchArtifactMenu({ batchName, files, initialOpen = false }: { batchName: string; files: BatchArtifact[]; initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  const [msg, holder] = message.useMessage();
  if (!files.length) return null;
  const copy = async (resource: string) => {
    try {
      await navigator.clipboard.writeText(resource);
      msg.success('已复制');
    } catch {
      msg.error('复制失败，请手动复制资源地址');
    }
  };
  return <>{holder}<Popover open={open} onOpenChange={setOpen} trigger="click" placement="bottomRight" autoAdjustOverflow
    classNames={{ root: 'hawk-artifact-menu' }} content={
      <div className="hawk-artifact-menu-body" aria-label="批次产物">
        {ARTIFACT_GROUPS.map(group => {
          const groupFiles = files.filter(file => file.group === group.id);
          return groupFiles.length > 0 && <section key={group.id}>
            <div className="hawk-artifact-menu-label">{group.label}</div>
            {groupFiles.map(file => <div className="hawk-artifact-menu-item" key={file.id}>
              <Tooltip title={file.name}><span className="hawk-artifact-file-name" tabIndex={0}>{file.name}</span></Tooltip>
              <Space size={2}>
                {file.resource && <Tooltip title="复制资源地址"><Button size="small" type="text" icon={<CopyOutlined />}
                  aria-label={`复制 ${file.name}`} onClick={() => void copy(file.resource!)} /></Tooltip>}
                {isDownloadable(file) && <Tooltip title="下载文件"><Button size="small" type="text" icon={<DownloadOutlined />}
                  aria-label={`下载 ${file.name}`} onClick={() => {
                    try { saveBatchFile(file.name, new Blob([file.read()], { type: 'text/csv;charset=utf-8' })); }
                    catch { msg.error('下载失败，请重试'); }
                  }} /></Tooltip>}
              </Space>
            </div>)}
          </section>;
        })}
      </div>
    }>
      <Button type="link" size="small" className="hawk-artifact-trigger" aria-label={`下载 · ${batchName}`}>下载 <DownOutlined /></Button>
    </Popover></>;
}

type DownloadRow = { id: number; name: string; files: BatchArtifact[] };
type DownloadChoice = { key: string; row: DownloadRow; file: DownloadableArtifact };

export function BatchDownloadDrawer({ rows, onClose }: { rows: DownloadRow[]; onClose: () => void }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [msg, holder] = message.useMessage();
  const choices: DownloadChoice[] = rows.flatMap(row => row.files.filter(isDownloadable)
    .map(file => ({ key: `${row.id}:${file.id}`, row, file })));
  const selectedChoices = choices.filter(item => selected.has(item.key));
  const filesForBatch = (row: DownloadRow) => choices.filter(item => item.row.id === row.id);

  const toggle = (items: DownloadChoice[], checked: boolean) => {
    setSelected(previous => {
      const next = new Set(previous);
      for (const item of items) {
        if (checked) next.add(item.key);
        else next.delete(item.key);
      }
      return next;
    });
  };

  const checkGroup = (items: DownloadChoice[], label: string) => {
    const count = items.filter(item => selected.has(item.key)).length;
    return <Checkbox aria-label={label} disabled={!items.length} indeterminate={count > 0 && count < items.length}
      checked={items.length > 0 && count === items.length} onChange={event => toggle(items, event.target.checked)} />;
  };

  const download = () => {
    if (!selectedChoices.length) return;
    try {
      const entries: Record<string, Uint8Array> = {};
      for (const { row, file } of selectedChoices) {
        const folder = ARTIFACT_GROUPS.find(group => group.id === file.group)!.label;
        entries[`批次-${row.id}/${folder}/${file.name}`] = strToU8(file.read());
      }
      const zip = zipSync(entries, { level: 0 });
      saveBatchFile('批次产物.zip', new Blob([new Uint8Array(zip)], { type: 'application/zip' }));
      msg.success('已发起 ZIP 下载');
    } catch {
      msg.error('打包失败，请重试');
    }
  };

  return <Drawer title="批量下载" open width="min(960px, 100vw)" onClose={onClose}
    footer={<div className="hawk-download-footer">
      <span aria-live="polite">已选 <strong>{selectedChoices.length}</strong> 个文件</span>
      <Space><Button aria-label="取消" onClick={onClose}>取消</Button><Button type="primary" icon={<DownloadOutlined />}
        disabled={!selectedChoices.length} onClick={download}>下载 ZIP</Button></Space>
    </div>}>
    {holder}
    <p className="hawk-download-intro">已选 {rows.length} 个批次。按批次、文件类型或单个文件勾选。</p>
    {!choices.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="所选批次暂无可下载文件" /> :
      <div className="hawk-download-table-scroll"><table className="hawk-download-table">
        <thead><tr><th scope="col">{checkGroup(choices, '全选所有可下载文件')} 批次</th>
          {ARTIFACT_GROUPS.map(group => <th key={group.id} scope="col">
            {checkGroup(choices.filter(item => item.file.group === group.id), `全选${group.label}`)} {group.label}
          </th>)}</tr></thead>
        <tbody>{rows.map(row => {
          const rowChoices = filesForBatch(row);
          return <tr key={row.id}>
            <th scope="row"><div className="hawk-download-batch">
              {checkGroup(rowChoices, `全选批次 ${row.id} 的文件`)}
              <span><strong>{row.name}</strong><small>批次 ID {row.id}</small></span>
            </div></th>
            {ARTIFACT_GROUPS.map(group => {
              const items = rowChoices.filter(item => item.file.group === group.id);
              return <td key={group.id}>
                {!items.length && <span className="hawk-download-unavailable">暂无文件</span>}
                {items.map(item => <Checkbox key={item.key} className="hawk-download-file"
                  aria-label={`批次 ${row.id} · ${item.file.name}`} checked={selected.has(item.key)}
                  onChange={event => toggle([item], event.target.checked)}>
                  <Tooltip title={item.file.name}><span className="hawk-download-file-name">{item.file.name}</span></Tooltip>
                </Checkbox>)}
              </td>;
            })}
          </tr>;
        })}</tbody>
      </table></div>}
  </Drawer>;
}
