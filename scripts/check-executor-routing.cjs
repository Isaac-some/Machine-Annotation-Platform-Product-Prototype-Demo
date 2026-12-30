/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const base = (process.env.DEMO_URL || 'http://127.0.0.1:3076') + '/hawk/pipeline/';
const out = process.env.EXECUTOR_SCREENSHOTS;
const byButton = (view, name) => view.getByRole('button', {name, exact:typeof name === 'string'});
const settle = page => page.waitForTimeout(400);

async function capture(page, name, controls) {
  if (!out) return;
  await settle(page);
  await page.screenshot({path:path.join(out,'原图', name + '.png')});
  const boxes = await Promise.all(controls.map(async ([locator, label, side]) => {
    const box = await locator.boundingBox();
    assert.ok(box, label);
    return { ...box, label, side };
  }));
  await page.evaluate(items => {
    for (const { x, y, width, height, label, side } of items) {
      const marker = document.createElement('div');
      marker.className = 'review-mark';
      const color = '#ac371c';
      Object.assign(marker.style, {
        position:'fixed', left:x - 4 + 'px', top:y - 4 + 'px', width:width + 8 + 'px', height:height + 8 + 'px',
        border:'2px solid ' + color, borderRadius:'9px', pointerEvents:'none', zIndex:'2147483646',
      });
      const caption = document.createElement('span');
      caption.textContent = label;
      Object.assign(caption.style, {position:'absolute', font:'600 13px/22px system-ui', whiteSpace:'nowrap',
        borderRadius:'5px', padding:'1px 8px', background:color, color:'#fff',
        ...(side === 'right' ? {left:'calc(100% + 7px)',top:'calc(50% - 12px)'} :
          side === 'left' ? {right:'calc(100% + 7px)',top:'calc(50% - 12px)'} :
          side === 'below' ? {top:'calc(100% + 5px)',left:'0'} : {top:'-27px',left:'0'})});
      marker.append(caption);
      document.body.append(marker);
    }
  }, boxes);
  await page.screenshot({path:path.join(out,name + '.png')});
  await page.locator('.review-mark').evaluateAll(elements => elements.forEach(e => e.remove()));
}

async function verifyInputs(page) {
  await page.goto(base + 'executor/?example=phase3&id=phase3-input');
  const config = byButton(page,'输入及执行器配置');
  await config.waitFor();
  await capture(page, '01-工作台', [[config, '1 统一配置','right'],[page.locator('.hawk-branch-relay'),'2 查看分流条件','right']]);
  await config.click();
  const panel = page.getByRole('dialog',{name:/执行器配置/});
  const csv = panel.getByPlaceholder('要以 .csv 结尾，本地上传后自动填充');
  await csv.waitFor();
  assert.equal(await panel.getByRole('tab').count(),0);
  assert.equal(await panel.getByText('字段映射').count(),0);
  await capture(page, '02-输入资源', [[panel.locator('.hawk-config-method'), '3 四种输入方式','right'], [panel.getByText('流式运行',{exact:true}), '4 切换运行方式','right']]);
  await csv.fill('tos://test/draft.csv');
  const stream = panel.getByText('流式运行',{exact:true});
  const cid = panel.getByPlaceholder('请输入圈选 ID');
  const confirm = page.getByRole('dialog',{name:'切换到流式运行？'});
  await stream.click();
  await confirm.waitFor();
  await capture(page, '03a-确认切换流式', []);
  await byButton(confirm,'取消').click();
  await confirm.waitFor({state:'hidden'});
  assert.ok(await panel.getByRole('radio',{name:'整批运行'}).isChecked());
  assert.equal(await csv.inputValue(),'tos://test/draft.csv');
  await stream.click();
  await byButton(confirm,'取消').focus();
  await page.keyboard.press('Escape');
  await confirm.waitFor({state:'hidden'});
  assert.ok(await panel.getByRole('radio',{name:'整批运行'}).isChecked());
  assert.equal(await csv.inputValue(),'tos://test/draft.csv');
  await stream.click();
  await byButton(confirm,'切换并填写圈选 ID').click();
  await cid.waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('placeholder') === '请输入圈选 ID');
  await capture(page, '03-流式联动', [[panel.locator('.hawk-config-input-hint'),'5 自动定位圈选 ID','right']]);
  await cid.fill('demo/files');
  await panel.getByText('整批运行',{exact:true}).click();
  await stream.click();
  assert.ok(await panel.getByRole('radio',{name:'流式运行'}).isChecked());
  assert.equal(await confirm.count(),0);
  assert.equal(await cid.inputValue(),'demo/files');
  await panel.getByText('上传 CSV',{exact:true}).click();
  assert.ok(await panel.getByRole('radio',{name:'整批运行'}).isChecked());
  assert.equal(await confirm.count(),0);
  assert.equal(await csv.inputValue(),'tos://test/draft.csv');
  await stream.click();
  await byButton(confirm,'切换并填写圈选 ID').click();
  assert.equal(await cid.inputValue(),'demo/files');
  await panel.locator('.hawk-config-flow').evaluate(el => el.scrollIntoView({block:'center'}));
  await capture(page, '04-分支目标', [[panel.locator('.hawk-config-flow'),'6 按终点配置','right'], [panel.locator('.hawk-executor-reminder-row'),'7 暂停提醒','right']]);
  await byButton(panel,'保存配置').click();
  await panel.waitFor({state:'hidden'});
  await config.click();
  assert.equal(await cid.inputValue(),'demo/files');
  await page.keyboard.press('Escape');
}

async function verifyBranchBatches(page) {
  await page.goto(base + 'executor/?example=phase3&id=phase3-branch');
  const select = byButton(page,/查看第2步/);
  await select.click();
  await page.mouse.move(750,180);
  const node = byButton(page,'查看节点配置：视频切片');
  assert.equal(await byButton(page,'字段映射').count(), 0);
  await capture(page,'05-下游批次', [[select,'选择接收批次','right'],[node,'查看节点配置']]);
  await node.click();
  await page.getByRole('tab',{name:'高级配置'}).click();
  assert.equal(await page.locator('.hawk-node-mapping').count(),0);
  await page.keyboard.press('Escape');
  await byButton(page,'一键运行').click();
  await byButton(page,'确认一键运行').click();
  await byButton(page,'暂停运行').waitFor();
  await byButton(page,/查看第2步/).click();
  await page.mouse.move(740,175);
  await page.locator('.hawk-batch-heading').getByText('已暂停', {exact:true}).waitFor({timeout:30000});
  await capture(page,'07-批次进度',[[page.locator('.hawk-executor-queue-body ol'),'12 各批次独立计数','below'],[page.locator('.hawk-batch-heading'),'13 查看选中批次的状态','right']]);
  await page.locator('.hawk-branch-relay').click();
  await page.getByRole('dialog').getByText('只读',{exact:true}).waitFor();
  await capture(page,'08-中继回看',[[page.locator('.hawk-relay-destinations'),'14 条件、目标和流入数量','right']]);
}

async function verifyRepeatNotification(page) {
  await page.goto(base + 'executor/?example=phase3&id=phase3-speed');
  await byButton(page,'一键运行').click();
  await byButton(page,'确认一键运行').click();
  const drawer = page.getByRole('dialog', {name:'节点运行详情'});
  for (let visit = 0; visit < 2; visit++) {
    await byButton(page,/消息盒子/).click();
    const link = page.locator('.hawk-message-row').filter({hasText:'工作流处理速度低于历史范围'}).first();
    await link.waitFor({timeout:45000});
    assert.equal(await link.locator('.hawk-message-indicator .ant-badge').count(), visit === 0 ? 1 : 0);
    const batch = new URL(await link.getAttribute('href'),base).searchParams.get('batchId');
    await link.click();
    await drawer.waitFor();
    assert.ok(batch);
    assert.equal(new URL(page.url()).searchParams.get('batchId'),batch);
    assert.match(await drawer.innerText(),/B · 片段处理/);
    await drawer.locator('.ant-drawer-footer button').first().click();
    await drawer.waitFor({state:'hidden'});
    await page.waitForURL(url => !url.searchParams.has('panel') && url.searchParams.get('batchId') === batch);
    assert.match(await page.locator('.hawk-executor-batch-caption').innerText(),/B · 片段处理/);
  }
}

async function verifyCanvas(page) {
  const canvas = page.frameLocator('iframe[title="工作流手动编排"]');
  await page.goto(base + 'editor/?draft=p-101');
  const from = canvas.locator('.react-flow__node').filter({hasText:'视频转存'}).first();
  const add = byButton(canvas,'在视频转存后添加分支');
  await from.hover();
  await capture(page,'09-画布加号', [[add,'15 新增同级分支']]);
  await add.click();
  const library = canvas.locator('.p2-basic-library');
  await library.getByText('添加分支',{exact:true}).waitFor();
  await capture(page,'10-添加分支', [[library.locator('header'),'16 选择分支去向','right']]);
  const before = await canvas.locator('.react-flow__node').count();
  await library.locator('[data-candidate-id]').first().click();
  await byButton(canvas,'确认分支').waitFor();
  await byButton(canvas,'取消').click();
  assert.equal(await canvas.locator('.react-flow__node').count(),before);

  await page.goto(base + 'editor/?draft=phase3-files');
  const inspector = canvas.locator('.p2-route-relay-inspector');
  const sample = inspector.getByLabel('样本字段值');
  for (const [value, result] of [['A.PDF','PDF 文档解析'], ['a.csv','CSV 表格去重'], ['readme.txt','TXT 文本提取'],['notes.epub','未命中'],['','未命中']]) {
    await sample.fill(value);
    await byButton(inspector,'预览去向').click();
    await inspector.getByRole('status').filter({hasText:result}).waitFor();
    if (value === 'A.PDF') await capture(page,'11-文件规则',[[inspector.getByRole('status'),'17 样本预览','left'],[byButton(canvas,'发布'),'18 按出口拆分','left']]);
  }
  await byButton(canvas,'发布').click();
  const publish = page.getByRole('dialog',{name:/发布并创建执行器/});
  await publish.waitFor();
  assert.equal(await publish.locator('.hawk-split-relation').count(),3);
  await capture(page,'12-拆分发布',[[publish.locator('.hawk-split-composer ol'),'19 各出口独立成批','right']]);
  await byButton(publish,'发布工作流并创建执行器').click();
  await page.locator('.hawk-branch-relay').waitFor();
  assert.equal(await page.locator('.hawk-executor-queue li').count(),4);
  await byButton(page,'输入及执行器配置').click();
  await page.getByText('其他',{exact:true}).click();
  await page.getByPlaceholder('要以 .csv 结尾，本地上传后自动填充').fill('tos://demo/files.csv');
  await page.getByLabel('模拟输入量').fill('12');
  await byButton(page,'保存配置').click();
  await byButton(page,'一键运行').click();
  await byButton(page,'确认一键运行').click();
  await page.locator('.hawk-executor-sidebar-footer').getByText(/仍有分流未处理记录/).waitFor({timeout:40000});
  await page.locator('.hawk-branch-relay').click();
  const rules = page.locator('.hawk-relay-body');
  await rules.getByText('未命中 3 条',{exact:true}).waitFor();
  assert.equal(await rules.getByLabel('选择未处理记录').count(), 0);
  assert.equal(await rules.getByText('流入 3 条',{exact:true}).count(),3);
  assert.equal(await rules.getByText('样例：', { exact: false }).count(), 0);
  await capture(page,'13-分流核对',[[rules.locator('.hawk-relay-unmatched'),'未命中数量','right']]);
}

(async () => {
  if (out) fs.mkdirSync(path.join(out,'原图'),{recursive:true});
  const browser = await chromium.launch({headless:true,channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1512,height:960}, deviceScaleFactor:out ? 1.5 : 1,locale:'zh-CN'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    for (const test of [verifyInputs, verifyBranchBatches, verifyCanvas, verifyRepeatNotification]) {
      await test(page);
      console.log(test.name, 'passed');
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
