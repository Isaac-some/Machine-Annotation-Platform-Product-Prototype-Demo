/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

const base = process.env.DEMO_URL || 'http://127.0.0.1:3076';
const workspaceKey = 'annotation-demo.local-workspace.v2';

async function checkStageMap(page) {
  const detail = page.getByRole('main', { name: '详情' });
  const operators = page.getByRole('complementary', { name: '算子列表' });
  await page.goto(base + '/hawk/stage-map/?id=297');
  await detail.getByRole('heading', { name: '纹理层提取上传' }).waitFor();
  const rates = detail.locator('dl').first();
  assert.deepEqual(await rates.locator('dd').allTextContents(), ['—', '—']);

  async function checkCard(card) {
    const description = card.locator('span[class*="itemDescription"]');
    const title = card.locator('strong').first();
    const tooltip = page.getByRole('tooltip');
    const descriptionText = await description.textContent();
    assert.ok(await description.evaluate(el => el.scrollWidth > el.clientWidth));
    assert.ok((await card.boundingBox()).height >= 86);
    assert.ok((await description.boundingBox()).y - (await title.boundingBox()).y - (await title.boundingBox()).height >= 10);
    await title.hover();
    await page.waitForTimeout(600);
    assert.equal(await tooltip.count(), 0);
    await description.evaluate(el => {
      el.addEventListener('mouseenter', () => {
        const start = performance.now();
        const observer = new MutationObserver(() => {
          const tip = [...document.querySelectorAll('[role="tooltip"]')].find(node =>
            node.textContent === el.textContent && node.checkVisibility());
          if (tip) {
            el.dataset.testTooltipDelay = String(performance.now() - start);
            observer.disconnect();
          }
        });
        observer.observe(document.body, { subtree: true, childList: true, attributes: true });
      }, { once: true });
    });
    await description.hover();
    await tooltip.getByText(descriptionText, { exact: true }).waitFor();
    await page.waitForFunction(el => Boolean(el.dataset.testTooltipDelay), await description.elementHandle());
    assert.ok(Number(await description.getAttribute('data-test-tooltip-delay')) >= 490);
    await title.hover();
    await tooltip.waitFor({ state: 'hidden' });
    await description.hover();
    await tooltip.getByText(descriptionText, { exact: true }).waitFor();
    await description.click();
    assert.equal(await card.getAttribute('aria-pressed'), 'true');
    await tooltip.waitFor({ state: 'hidden' });
    await page.waitForTimeout(600);
    assert.equal(await tooltip.count(), 0);
  }

  const storage = operators.locator('[data-operator-code="storage.copy_between"]');
  await checkCard(storage);
  await detail.getByRole('heading', { name: '对象存储间传输' }).waitFor();
  assert.deepEqual(await rates.locator('dd').allTextContents(), ['32', '32']);
  const short = operators.locator('button[data-operator-code]').filter({
    has: page.getByText('按领域并行汇总统计结果。', { exact: true }),
  }).locator('span[class*="itemDescription"]');
  assert.ok(await short.evaluate(el => el.scrollWidth <= el.clientWidth));
  await short.hover();
  await page.waitForTimeout(600);
  assert.equal(await page.getByRole('tooltip').count(), 0);

  await page.goto(base + '/hawk/pipeline/?operatorDemo=copy');
  await page.locator('[data-workflow-id="demo-1208-copy-source"]').waitFor();
  await page.waitForFunction(key => (localStorage.getItem(key) ?? '').includes('demo-1208-copy-source'), workspaceKey);
  await page.evaluate(key => {
    const workspace = JSON.parse(localStorage.getItem(key));
    const flow = workspace.groups.flatMap(group => group.drafts).find(item => item.id === 'demo-1208-copy-source');
    flow.description = '统一合成图片的尺寸和比例，供下游批次继续处理。'.repeat(4);
    localStorage.setItem(key, JSON.stringify(workspace));
  }, workspaceKey);
  await page.goto(base + '/hawk/stage-map/flows/');
  const flows = page.getByRole('complementary', { name: '工作流列表' });
  await checkCard(flows.getByRole('button', { name: /图片尺寸统一/ }));
  console.log('Operator and workflow card height, delayed tooltip, selection and rate defaults passed.');
}

async function checkMessages(page) {
  const bell = page.getByRole('button', { name: /^消息盒子，\d+ 条未读$/ });
  const panel = page.getByRole('region', { name: '消息盒子' });
  const message = name => panel.getByRole('link', { name });
  const filter = name => panel.locator('.ant-segmented-item-label').getByText(name, { exact: true });
  const card = name => panel.locator('article').filter({ has: page.getByRole('link', { name }) });
  const noticeDetail = page.getByRole('main', { name: '消息详情' });
  const issue = page.getByRole('dialog', { name: '失败&被过滤记录' });
  const exportHistory = page.getByRole('dialog', { name: '批次导出记录' });
  const unread = async () => Number((await bell.getAttribute('aria-label')).match(/\d+/)[0]);
  const alarmName = /达到 80% 告警档/;
  const exportName = /批次导出失败/;
  const initialError = '生成交付文件时有输出字段读不到。请核对输出字段和节点产出，再重试导出。';

  async function choose(name) {
    await page.getByRole('combobox', { name: '演示账号' }).locator('xpath=ancestor::div[contains(@class,"ant-select")][last()]').click();
    await page.getByRole('option', { name }).click();
  }
  async function openMessages() {
    await bell.click();
    await panel.waitFor();
  }

  await page.goto(base + '/hawk/project/');
  await openMessages();
  await message(exportName).waitFor();
  const initialUnread = await unread();
  const groups = await panel.locator('.hawk-message-date time').allTextContents();
  assert.deepEqual(groups, ['2026-12-08', '2026-12-04', '2026-12-03', '2026-12-02']);
  assert.equal(await message(/达到 (20|50)% 告警档/).count(), 0);
  assert.equal(await message(/缺少 rowkey|条数据处理失败|详细记录整理中/).count(), 0);
  const times = await panel.locator('a time').evaluateAll(elements => elements.map(el => el.dateTime));
  assert.deepEqual(times, [...times].sort().reverse());

  await filter('平台公告').click();
  assert.equal(await message(/算子地图更新/).getAttribute('href'), '/hawk/stage-map/?operatorDemo=map');
  assert.equal(await message(exportName).count(), 0);
  const platformCount = await panel.locator('article').count();
  await panel.getByRole('button', { name: '全部已读', exact: true }).click();
  assert.equal(await unread(), initialUnread - platformCount);
  await card(/算子地图更新/).getByRole('button', { name: /消息操作/ }).click();
  await page.getByRole('menuitem', { name: '设为未读' }).click();
  assert.match(page.url(), /\/hawk\/project\/$/);
  assert.equal(await unread(), initialUnread - platformCount + 1);

  await filter('批次消息').click();
  assert.equal(await message(/算子地图更新/).count(), 0);
  await message(/项目有批次运行耗时待核查/).getByText(/近期有批次运行时间/).click();
  await page.waitForURL(/detail.*id=234/);

  await openMessages();
  await message(alarmName).focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(/batchId=5801/);
  await issue.getByText('失败记录整理中', { exact: true }).waitFor();
  await issue.locator('button.ant-modal-close').click();
  await issue.waitFor({ state: 'hidden' });

  await openMessages();
  await message(exportName).getByText(initialError, { exact: false }).click();
  await page.waitForURL(/executor.*batchId=5887.*panel=export-record/);
  await exportHistory.getByText(initialError, { exact: true }).waitFor();
  assert.equal(await exportHistory.locator('.hawk-export-record').count(), 1);
  await exportHistory.getByRole('button', { name: '重试导出', exact: true }).click();
  await exportHistory.getByText('导出成功', { exact: true }).waitFor();
  await page.reload();
  await exportHistory.getByRole('button', { name: '下载文件', exact: true }).waitFor();
  await exportHistory.locator('.ant-drawer-close').click();
  await exportHistory.waitFor({ state: 'hidden' });

  await openMessages();
  await card(exportName).getByText('已恢复', { exact: true }).waitFor();
  assert.ok((await message(exportName).textContent()).includes(initialError));
  assert.equal(await message(exportName).locator('time').getAttribute('datetime'), '2026-12-03T02:24:00.000Z');
  assert.equal(await message(exportName).getByText('未读', { exact: true }).count(), 0);
  await message(exportName).click();
  await exportHistory.getByRole('button', { name: '下载文件', exact: true }).waitFor();
  await exportHistory.locator('.ant-drawer-close').click();
  await exportHistory.waitFor({ state: 'hidden' });
  assert.equal(await page.getByRole('button', { name: /查看第2步/ }).getAttribute('aria-current'), 'step');

  await choose(/关羽/);
  await page.getByRole('button', { name: '失败详情', exact: true }).click();
  await issue.getByText('demo-format-3', { exact: true }).waitFor();
  await issue.locator('button.ant-modal-close').click();
  await openMessages();
  await message(/项目有批次运行耗时待核查/).waitFor();
  assert.equal(await message(exportName).count(), 0);
  assert.equal(await unread(), platformCount + 1);

  await page.goto(base + '/hawk/project/');
  await choose(/张飞/);
  await openMessages();
  await message(/文件互传服务暂不可用/).waitFor();
  assert.equal(await unread(), platformCount);
  assert.equal(await message(exportName).count(), 0);
  await message(/算子地图更新/).click();
  await page.waitForURL(/stage-map.*operatorDemo=map/);
  await page.getByRole('main', { name: '详情' }).getByRole('heading', { name: 'demo.field.normalize' }).waitFor();
  for (const path of [
    '/hawk/project/detail/?id=234',
    '/hawk/project/batch/?id=234&batchId=5799&panel=issue',
    '/hawk/pipeline/executor/?id=notification-demo&batchId=5887&panel=issue',
  ]) {
    await page.goto(base + path);
    await page.getByText('内容已失效或你没有查看权限', { exact: true }).waitFor();
    assert.equal(await issue.count(), 0);
  }

  await page.goto(base + '/hawk/project/');
  await choose(/刘备/);
  await page.setViewportSize({ width: 390, height: 844 });
  await openMessages();
  const box = await panel.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, JSON.stringify(box));
  const heights = await panel.locator('article').evaluateAll(cards => cards.map(card => card.offsetHeight));
  assert.equal(new Set(heights).size, 1);
  const list = panel.locator('.hawk-message-list');
  assert.ok(await list.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth));
  await filter('平台公告').click();
  assert.equal(await message(/算子地图更新/).getByText('未读', { exact: true }).count(), 1);
  await message(/文件互传服务维护/).click();
  await page.waitForURL(/notice.*id=platform-maintenance-demo/);
  await noticeDetail.getByText(/演示维护时段/).waitFor();
  await page.reload();
  await noticeDetail.getByText(/演示维护时段/).waitFor();

  // The prototype has no batch-delete button. Remove the related batch from the
  // saved browser workspace and reopen it through the normal application entry.
  await page.evaluate(key => {
    const workspace = JSON.parse(localStorage.getItem(key));
    workspace.batches = workspace.batches.filter(row => row.id !== 5887);
    localStorage.setItem(key, JSON.stringify(workspace));
  }, workspaceKey);
  await page.reload();
  await openMessages();
  await message(exportName).click();
  await page.waitForURL(/notice.*id=export-failed/);
  await noticeDetail.getByText('关联批次已删除', { exact: true }).waitFor();
  await noticeDetail.getByText(initialError, { exact: true }).waitFor();
  assert.equal(await noticeDetail.getByRole('link', { name: '查看导出记录' }).count(), 0);
  assert.equal(await noticeDetail.locator('time').getAttribute('datetime'), '2026-12-03T02:24:00.000Z');
  await page.evaluate(key => {
    const workspace = JSON.parse(localStorage.getItem(key));
    workspace.projects = workspace.projects.map(project => project.id === 234 ? { ...project, participants: [] } : project);
    localStorage.setItem(key, JSON.stringify(workspace));
  }, workspaceKey);
  await page.reload();
  await choose(/关羽/);
  await page.getByText('内容已失效或你没有查看权限', { exact: true }).waitFor();
  await openMessages();
  await message(/文件互传服务暂不可用/).waitFor();
  assert.equal(await message(/项目有批次运行耗时待核查/).count(), 0);

  console.log('Date groups, message activation, links, export recovery, history, accounts and mobile panel passed.');
}

async function check() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const settings = { viewport: { width: 1440, height: 900 } };
    const stage = await browser.newPage(settings);
    const messages = await browser.newPage(settings);
    stage.setDefaultTimeout(15000);
    messages.setDefaultTimeout(15000);
    const results = await Promise.allSettled([checkStageMap(stage), checkMessages(messages)]);
    const errors = results.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
    if (errors.length) throw new AggregateError(errors, 'Browser checks failed');
  } finally {
    await browser.close();
  }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
