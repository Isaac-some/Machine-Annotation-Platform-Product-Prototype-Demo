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

async function verifyTemplateLibrary(page) {
  await page.goto(`${base}/hawk/project/detail/?id=234&tab=executors`);
  await page.waitForTimeout(1000);
  const newExecutor = page.getByRole('button', { name: '新建执行器' });
  const manual = page.getByRole('dialog', { name: '创建执行器' });
  const library = page.getByRole('dialog', { name: '执行器模板库' });
  const preview = library.getByRole('region', { name: '执行顺序' });
  const openLibrary = manual.getByRole('button', { name: '从模板库创建' });
  const useTemplate = library.getByRole('button', { name: '使用此模板' });
  const savedTab = library.getByRole('tab', { name: '我保存的' });
  const search = library.getByRole('textbox', { name: '搜索模板名称或简介' });
  const create = manual.getByRole('button', { name: '创建执行器', exact: true });
  const returnToProject = page.getByRole('button', { name: '返回项目' });
  const row = name => page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });
  const checkOrder = async (region, names) => {
    const flows = region.locator('li');
    assert.equal(await flows.count(), names.length);
    for (const [index, name] of names.entries()) {
      assert.match(await flows.nth(index).innerText(), name);
      assert.match(await flows.nth(index).innerText(), /flow\.p-10[23]@1/);
    }
  };

  await newExecutor.waitFor();
  const listedExecutors = page.locator('tr[data-row-key]');
  const initialCount = await listedExecutors.count();
  await newExecutor.click();
  assert.equal(await manual.getByRole('switch', { name: '测试用例' }).getAttribute('aria-checked'), 'false');
  await manual.getByRole('switch', { name: '测试用例' }).click();
  await manual.getByRole('textbox', { name: '执行器简介' }).fill('端到端验收简介');
  const archive = manual.locator('.hawk-composer-candidates .ant-list-item').filter({ hasText: '结义名册归档' });
  await archive.getByRole('button', { name: '添加' }).click();
  await openLibrary.click();
  assert.equal(await useTemplate.isDisabled(), true);
  await preview.getByText('0 个工作流').waitFor();
  await preview.getByText('从左侧选择模板').waitFor();
  await savedTab.click();
  await library.getByText('还没有保存的模板').waitFor();
  await library.getByRole('tab', { name: '推荐模板' }).click();
  await search.fill('没有这个模板');
  await library.getByText('没有匹配的模板').waitFor();
  await search.fill('名册归档');
  await library.getByRole('button', { name: /^名册归档/ }).click();
  await preview.getByText('1 个工作流').waitFor();
  await checkOrder(preview, [/结义名册归档/]);
  await search.fill('先统计桃园来客');
  const chain = library.getByRole('button', { name: /^基础串行处理/ });
  await chain.click();
  assert.equal(await chain.getAttribute('aria-pressed'), 'true');
  assert.equal(await useTemplate.isEnabled(), true);
  await checkOrder(preview, [/桃园来客统计/, /结义名册归档/]);
  await shot(page, '模板库-推荐模板');
  await library.getByRole('button', { name: '返回手动创建' }).click();
  assert.equal(await manual.getByRole('textbox', { name: '执行器简介' }).inputValue(), '端到端验收简介');
  assert.equal(await manual.getByRole('switch', { name: '测试用例' }).getAttribute('aria-checked'), 'true');
  await manual.getByRole('region', { name: '执行顺序（必填）' }).getByText('结义名册归档').waitFor();
  await openLibrary.click();
  await library.getByRole('button', { name: /^名册归档/ }).click();
  await library.getByRole('button', { name: /^取\s*消$/ }).click();
  await library.waitFor({ state: 'hidden' });
  assert.equal(await listedExecutors.count(), initialCount);

  await newExecutor.click();
  await openLibrary.click();
  await chain.click();
  await useTemplate.click();
  await create.click();
  await manual.getByRole('alert').filter({ hasText: '请输入执行器名称' }).waitFor();
  const recommendedName = '推荐模板验收样例';
  await manual.getByRole('textbox', { name: '执行器名称' }).fill(recommendedName);
  await create.click();
  await page.getByRole('heading', { name: recommendedName }).waitFor();
  await returnToProject.click();
  const recommendedRow = row(recommendedName);
  await recommendedRow.getByText('待执行').waitFor();
  await recommendedRow.getByText('0 / 2 已完成').waitFor();
  assert.equal(await recommendedRow.count(), 1);
  await recommendedRow.getByText('桃园来客统计 → 结义名册归档').waitFor();

  const sourceName = '模板验收样例';
  await newExecutor.click();
  await manual.getByRole('textbox', { name: '执行器名称' }).fill(sourceName);
  await manual.getByRole('textbox', { name: '执行器简介' }).fill('个人模板复用验收');
  for (const name of ['结义名册归档', '桃园来客统计']) {
    await manual.locator('.hawk-composer-candidates .ant-list-item').filter({ hasText: name }).getByRole('button', { name: '添加' }).click();
  }
  await create.click();
  await page.getByRole('heading', { name: sourceName }).waitFor();
  await returnToProject.click();
  const sourceRow = row(sourceName);
  await sourceRow.getByRole('button', { name: '进入执行器' }).waitFor();
  assert.deepEqual((await sourceRow.getByRole('button').allTextContents()).map(text => text.trim()), ['进入执行器', '保存为模板', '克隆']);
  await sourceRow.getByRole('button', { name: '克隆', exact: true }).click();
  const cloneDialog = page.getByRole('dialog', { name: '克隆配置预览' });
  await cloneDialog.getByRole('button', { name: /^取\s*消$/ }).click();

  const save = sourceRow.getByRole('button', { name: '保存为模板', exact: true });
  await save.click();
  await page.getByText('确认将此执行器保存为模板？', { exact: true }).waitFor();
  await page.locator('.ant-popconfirm:visible').getByRole('button', { name: /^取\s*消$/ }).click();
  await save.waitFor();
  await save.click();
  await page.getByRole('button', { name: '确认保存' }).click();
  await page.getByText('已保存为模板', { exact: true }).waitFor();

  await newExecutor.click();
  await openLibrary.click();
  await savedTab.click();
  await preview.getByText('0 个工作流').waitFor();
  await search.fill('个人模板复用验收');
  const savedCard = library.getByRole('button', { name: /^模板验收样例/ });
  assert.equal(await savedCard.count(), 1);
  await savedCard.click();
  await checkOrder(preview, [/结义名册归档/, /桃园来客统计/]);
  await shot(page, '模板库-我保存的');
  await useTemplate.click();
  const copyName = '模板复用副本';
  await manual.getByRole('textbox', { name: '执行器名称' }).fill(copyName);
  await create.click();
  await page.getByRole('heading', { name: copyName }).waitFor();
  await returnToProject.click();
  const copyRow = row(copyName);
  await copyRow.getByText('0 / 2 已完成').waitFor();
  await copyRow.getByText('结义名册归档 → 桃园来客统计').waitFor();
  await sourceRow.getByRole('button', { name: '取消此模板', exact: true }).click();
  await page.getByRole('button', { name: '确认取消' }).click();
  await save.waitFor();
  await sourceRow.getByText('待执行').waitFor();
  await copyRow.getByText('待执行').waitFor();

  await newExecutor.click();
  await openLibrary.click();
  await savedTab.click();
  await library.getByText('还没有保存的模板').waitFor();
  await page.reload();
  await newExecutor.click();
  await openLibrary.click();
  await chain.waitFor();
}

async function verifyCreation(page) {
  await page.goto(path('branch'));
  await page.getByRole('heading', { name: '执行器三期 · 分支目标' }).waitFor();
  await page.getByRole('button', { name: '保存为模板', exact: true }).click();
  await page.getByRole('button', { name: '取消此模板', exact: true }).waitFor();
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
  await page.getByRole('dialog', { name: '创建执行器' }).getByRole('button', { name: '创建执行器', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: '请在手动编排中配置分支条件' }).waitFor();
  for (const i of [1, 2, 3]) await page.getByRole('button', { name: '移除 演示工作流 ' + i, exact: true }).click();
  const chooserRelay = page.locator('.hawk-composer-graph-rail').getByRole('button', {name:/分支中继 A/});
  await chooserRelay.click();
  const ruleDialog = page.getByRole('dialog', { name: '分支中继' });
  assert.ok(await ruleDialog.getByRole('combobox', {name:'读取字段'}).isDisabled());
  assert.equal(await ruleDialog.getByRole('button', {name:'保存分支条件'}).count(), 0);
  await ruleDialog.getByRole('button', {name:'关闭',exact:true}).click();
  await page.getByRole('dialog', { name: '创建执行器' }).getByRole('button', { name: '创建执行器', exact: true }).click();
  await page.getByRole('button', { name: /查看第2步/ }).click();
  await page.getByRole('button', { name: '查看节点配置：视频切片' }).click();
  await page.getByRole('tab', { name: '高级配置' }).click();
  assert.equal(await page.locator('.hawk-node-mapping').count(), 0);
  assert.equal(await page.getByRole('button', { name: '字段映射', exact: true }).count(), 0);
  await page.keyboard.press('Escape');
}

async function verifyWorkbench(page) {
  await page.goto(path('branch'));
  await page.getByRole('heading', { name: '执行器三期 · 分支目标' }).waitFor();
  const progressTools = page.locator('.hawk-batch-progress-tools');
  assert.equal(await progressTools.getByRole('button', { name: '导出', exact: true }).count(), 0);
  assert.equal(await progressTools.getByRole('button', { name: /^记录（\d+）$/ }).count(), 0);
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
  assert.equal(await page.locator('.hawk-node-mapping').count(), 0);
  assert.equal(await page.getByRole('button', { name: '字段映射', exact: true }).count(), 0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name:/分支中继 A/}).click();
  assert.ok(await page.getByRole('combobox', {name:'读取字段'}).isDisabled());
  assert.equal(await page.getByRole('button', {name:'保存分支条件'}).count(), 0);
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
  await annotated(page, '03-工作台', [[page.getByRole('button', { name: '输入及执行器配置' }), '5 输入、目标与控制线'], [page.getByRole('button', { name: '节点运行详情' }), '6 查看工作流运行详情'], [point, '7 悬浮名称、点击定位']]);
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
  await page.getByRole('dialog', { name: '累计费用与运行详情' }).waitFor();
  await shot(page, '05-执行器成本');
  await annotated(page, '05-执行器成本', [[page.getByRole('dialog', { name: '累计费用与运行详情' }).locator('.ant-modal-body'), '12 成本口径、样本与修改记录']]);
  await page.getByRole('dialog', { name: '累计费用与运行详情' }).locator('.ant-modal-footer button').first().click();
  await start(page);
  await point.click();
  const pauseBranch = page.getByRole('button', { name: '暂停', exact: true });
  await pauseBranch.waitFor();
  await shot(page, '04-运行详情');
  await annotated(page, '04-运行详情', [[pauseBranch, '8 独立暂停当前批次']]);
  await pauseBranch.click();
  const before = await page.evaluate(key => JSON.parse(window.__hawkDemoMemory.strings.get(key)).executors.find(e => e.id === 'phase3-branch').branchRun.stages[2].processed, store);
  await page.waitForTimeout(2600);
  const after = await page.evaluate(key => JSON.parse(window.__hawkDemoMemory.strings.get(key)).executors.find(e => e.id === 'phase3-branch').branchRun.stages[2].processed, store);
  assert.equal(after, before);
  await page.getByRole('button', { name: '恢复此批次', exact: true }).click();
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
    await verifyTemplateLibrary(page);
    if (process.env.EXECUTOR_TEMPLATE_ONLY !== '1') {
      await verifyCreation(page);
      await verifyWorkbench(page);
    }
    assert.deepEqual(errors, []);
    console.log(process.env.EXECUTOR_TEMPLATE_ONLY === '1' ? 'Executor template library passed.' : 'Executor template library, sixth-branch validation, template mapping, graph navigation, dialogs and independent branch stopping passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
