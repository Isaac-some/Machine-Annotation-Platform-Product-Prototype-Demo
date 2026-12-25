/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const base = process.env.DEMO_URL || 'http://127.0.0.1:3076';
const screenshotDir = process.env.EXECUTOR_SCREENSHOTS;
const store = 'annotation-demo.local-workspace.v2';
const path = (scenario) => `${base}/hawk/pipeline/executor/?example=phase3&id=phase3-${scenario}`;
const shot = async (page, name) => {
  if (screenshotDir) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${screenshotDir}/${name}.png` });
  }
};

async function annotated(page, name, controls) {
  if (!screenshotDir) return;
  const marks = [];
  for (const [locator, label] of controls) {
    const bounds = await locator.evaluate(element => {
      const box = element.getBoundingClientRect();
      let left = Math.max(0, box.left), top = Math.max(0, box.top), right = Math.min(innerWidth, box.right), bottom = Math.min(innerHeight, box.bottom);
      for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const style = getComputedStyle(ancestor), parent = ancestor.getBoundingClientRect();
        if (/(auto|scroll|hidden)/.test(style.overflowY)) { top = Math.max(top, parent.top); bottom = Math.min(bottom, parent.bottom); }
        if (/(auto|scroll|hidden)/.test(style.overflowX)) { left = Math.max(left, parent.left); right = Math.min(right, parent.right); }
      }
      return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    });
    if (bounds) marks.push({ ...bounds, label });
  }
  await page.evaluate(items => {
    for (const { x, y, width, height, label } of items) {
      const mark = document.createElement('div');
      mark.dataset.prdCallout = 'true';
      Object.assign(mark.style, { position: 'fixed', left: `${x - 3}px`, top: `${y - 3}px`, width: `${width + 6}px`, height: `${height + 6}px`, border: '2px solid #d4380d', borderRadius: '8px', pointerEvents: 'none', zIndex: '99999' });
      const caption = document.createElement('span');
      caption.textContent = label;
      Object.assign(caption.style, { position: 'absolute', left: '0', top: y < 40 ? '100%' : '-23px', whiteSpace: 'nowrap', font: '12px system-ui', lineHeight: '20px', color: '#fff', background: '#ad290a', padding: '0 5px', borderRadius: '3px' });
      mark.append(caption);
      document.body.append(mark);
    }
  }, marks);
  await shot(page, name + '-标注');
  await page.evaluate(() => document.querySelectorAll('[data-prd-callout]').forEach(mark => mark.remove()));
}

async function start(page) {
  await page.getByRole('button', { name: '一键运行', exact: true }).click();
  await page.getByRole('button', { name: '确认一键运行' }).click();
}

async function verifyCreation(page) {
  await page.goto(`${base}/hawk/project/detail/?id=234&tab=executors`);
  await page.getByRole('heading', { name: '项目详情' }).waitFor();
  await page.getByRole('button', { name: '新建执行器' }).click();
  await page.getByRole('button', { name: '从模板库创建' }).click();
  await page.getByRole('heading', { name: '执行器模板库' }).waitFor();
  await page.getByRole('tab', { name: '推荐模板' }).click();
  const recommendedCard = page.getByRole('button', { name: /基础串行处理/ });
  await recommendedCard.click();
  await page.getByRole('button', { name: '使用此模板' }).waitFor();
  await page.getByRole('button', { name: '使用此模板' }).click();
  await page.getByRole('textbox', { name: '执行器名称' }).fill('推荐模板验收样例');
  await page.getByRole('button', { name: '创建执行器', exact: true }).click();
  await page.getByRole('heading', { name: '推荐模板验收样例' }).waitFor();
  await page.getByRole('button', { name: '返回项目' }).click();

  await page.goto(path('branch'));
  await page.getByRole('heading', { name: '执行器三期 · 分支目标' }).waitFor();
  await page.getByRole('button', { name: '保存为模板', exact: true }).click();
  await page.getByRole('button', { name: '确认保存' }).click();
  await page.getByText('已保存为模板', { exact: true }).waitFor();
  await page.getByRole('button', { name: '返回项目' }).click();
  await page.getByRole('button', { name: '新建执行器' }).waitFor();
  await shot(page, '00-项目入口');
  await annotated(page, '00-项目入口', [[page.getByRole('button', { name: '新建执行器' }), '0 从已有项目入口创建']]);
  await page.getByRole('button', { name: '新建执行器' }).click();
  await page.getByRole('button', { name: '从模板库创建' }).click();
  await page.getByRole('tab', { name: '我保存的' }).click();
  await page.getByRole('button', { name: /执行器三期 · 分支目标/ }).click();
  await page.getByRole('button', { name: '使用此模板' }).click();
  await page.getByRole('textbox', { name: '执行器名称' }).fill('模板保存复用验收样例');
  const branchEditor = page.getByRole('button', { name: '设置 A · 视频预处理 的分支' });
  for (const name of ['演示工作流 1', '演示工作流 2', '演示工作流 3', '演示工作流 4']) {
    await branchEditor.click();
    await page.getByRole('combobox', { name: '选择新分支工作流' }).click();
    await page.locator('.ant-select-dropdown:visible .ant-select-item-option').getByText(name, { exact: true }).click();
  }
  await page.getByRole('alert').filter({ hasText: '每个分叉点最多 5 条分支' }).waitFor();
  await page.locator('.hawk-executor-composer .ant-modal-title').click();
  await page.locator('.hawk-executor-composer .ant-modal-body').evaluate(el => { el.scrollTop = 0; });
  await page.locator('.hawk-composer-graph-layout').evaluate(el => { el.scrollTop = 0; });
  await page.waitForTimeout(400);
  await shot(page, '01-创建分支');
  await annotated(page, '01-创建分支', [[branchEditor, '1 分支关系编辑'], [page.locator('.hawk-composer-graph-rail'), '2 关系随编辑更新']]);
  await page.getByRole('dialog').getByRole('button', { name: '创建执行器', exact: true }).click();
  await page.getByRole('button', { name: /查看第2步/ }).click();
  await page.getByRole('button', { name: '字段映射', exact: true }).click();
  await page.getByRole('combobox', { name: 'B · 片段处理 tos_path 来源' }).waitFor();
  const loaded = await page.evaluate(key => {
    const w = JSON.parse(window.__hawkDemoMemory.strings.get(key));
    return w.executors.find(executor => executor.id.startsWith('executor-') && executor.flows[0]?.id === 'phase3-a');
  }, store);
  assert.equal(loaded.links.length, 5);
  assert.equal(loaded.fieldMappings['phase3-b'].tos_path, 'tos_path');
  await page.keyboard.press('Escape');
}

async function verifyWorkbench(page) {
  await page.goto(path('branch'));
  await page.getByRole('heading', { name: '执行器三期 · 分支目标' }).waitFor();
  const point = page.getByRole('button', { name: '定位 C · 视频质量复核' });
  await page.getByRole('button', { name: '输入及执行器配置' }).click();
  const config = page.getByRole('dialog', { name: /^执行器配置/ });
  assert.equal(await config.getByRole('tab').count(), 0);
  assert.equal(await config.getByText('字段映射').count(), 0);
  await config.getByLabel('合计成品目标', { exact: true }).scrollIntoViewIfNeeded();
  await shot(page, '02b-目标与成本配置');
  await annotated(page, '02b-目标与成本配置', [[config.getByLabel('合计成品目标', { exact: true }), '4 总目标选填']]);
  await config.locator('.ant-modal-close').click();
  await page.getByRole('button', { name: /查看第2步/ }).click();
  await page.getByRole('button', { name: '查看节点配置：视频切片' }).click();
  await page.getByRole('tab', {name:'高级配置'}).click();
  await page.getByRole('combobox', { name: 'B · 片段处理 tos_path 来源' }).waitFor();
  await shot(page, '02-字段映射');
  await annotated(page, '02-字段映射', [[page.locator('.hawk-node-mapping'), '3 兼容字段原值映射']]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name:/分支中继 A/}).click();
  await page.getByLabel('样本字段值').fill('1');
  await page.getByRole('button',{name:'预览去向'}).click();
  await page.getByText('命中 → C · 视频质量复核').waitFor();
  await page.keyboard.press('Escape');
  await point.hover();
  await page.getByRole('tooltip').getByText('C · 视频质量复核').waitFor();
  await point.click();
  await page.locator('.hawk-executor-batch-caption').getByText('C · 视频质量复核').waitFor();
  await page.mouse.move(700, 100);
  await shot(page, '03-工作台');
  await annotated(page, '03-工作台', [[page.getByRole('button', { name: '输入及执行器配置' }), '5 输入、目标与控制线'], [page.getByRole('button', { name: '节点运行详情' }), '6 对应工作流控制'], [point, '7 悬浮名称、点击定位']]);
  await page.getByRole('button', { name: '节点运行详情' }).click();
  await page.getByRole('dialog', { name: '节点运行详情' }).waitFor();
  await page.locator('.ant-drawer-open .hawk-branch-runtime').waitFor();
  await page.waitForTimeout(350);

  await page.locator('.ant-drawer-open .ant-drawer-footer button').first().click();
  await page.getByRole('button', { name: '查看成本详情' }).click();
  await page.getByRole('dialog', { name: /批次成本详情/ }).waitFor();
  await page.getByRole('button', { name: '知道了' }).click();
  await page.getByRole('button', { name: '批次信息' }).click();
  await page.locator('.hawk-batch-info').getByText('批次 ID').waitFor();
  assert.equal(await page.getByRole('button', { name: '展开执行器信息' }).count(),0);
  await page.getByRole('button', { name: '批次信息' }).click();
  await shot(page, '03b-执行器信息');
  await annotated(page, '03b-执行器信息', [[page.getByRole('button', { name: /查看执行器成本详情/ }), '9 执行器级成本入口'], [page.getByRole('button', { name: /保存为模板|取消此模板/ }), '11 显式保存组合与映射']]);
  await page.getByRole('button', { name: /查看执行器成本详情/ }).click();
  await page.getByRole('dialog', { name: '执行器成本详情' }).waitFor();
  await shot(page, '05-执行器成本');
  await annotated(page, '05-执行器成本', [[page.getByRole('dialog', { name: '执行器成本详情' }).locator('.ant-modal-body'), '12 成本口径、样本与修改记录']]);
  await page.getByRole('dialog', { name: '执行器成本详情' }).locator('.ant-modal-footer button').first().click();
  await start(page);
  await point.click();
  await page.getByRole('button', { name: '节点运行详情' }).click();
  const pauseBranch = page.getByRole('button', { name: '暂停此工作流', exact: true });
  await pauseBranch.waitFor();
  await shot(page, '04-运行详情');
  await annotated(page, '04-运行详情', [[pauseBranch, '8 独立暂停当前工作流']]);
  await pauseBranch.click();
  const before = await page.evaluate(key => JSON.parse(window.__hawkDemoMemory.strings.get(key)).executors.find(e => e.id === 'phase3-branch').branchRun.stages[2].processed, store);
  await page.waitForTimeout(2600);
  const after = await page.evaluate(key => JSON.parse(window.__hawkDemoMemory.strings.get(key)).executors.find(e => e.id === 'phase3-branch').branchRun.stages[2].processed, store);
  assert.equal(after, before);
  await page.getByRole('button', { name: '恢复此工作流', exact: true }).click();
  await page.locator('.ant-drawer-open .ant-drawer-footer button').first().click();
  await page.waitForFunction(key => {
    const e = JSON.parse(window.__hawkDemoMemory.strings.get(key))?.executors.find(item => item.id === 'phase3-branch');
    return e?.branchRun?.stages[1].targetReached && e.branchRun.stages[2].products > 8;
  }, store, { timeout: 35_000 });
  await shot(page, '06-分支达标');
  await annotated(page, '06-分支达标', [[page.locator('.hawk-executor-queue'), '10 B 达标后 C 持续生产']]);
}

(async () => {
  if (screenshotDir) fs.mkdirSync(screenshotDir, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await verifyCreation(page);
    await verifyWorkbench(page);
    assert.deepEqual(errors, []);
    console.log('Project composer, sixth-branch validation, template mapping, graph navigation, dialogs and independent branch stopping passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
