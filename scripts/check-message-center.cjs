/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

async function check() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(15000);
    const base = process.env.DEMO_URL || 'http://127.0.0.1:3076';
    const bell = count => page.getByRole('button', { name: `消息盒子，${count} 条未读`, exact: true });
    const message = name => page.getByRole('button', { name });
    const filter = name => page.locator('.hawk-message-center .ant-segmented-item-label').getByText(name, { exact: true });
    const issue = page.getByRole('region', { name: '批次异常' });
    const choose = async name => {
      await page.getByRole('combobox', { name: '演示账号' }).locator('xpath=ancestor::div[contains(@class,"ant-select")][last()]').click();
      await page.getByRole('option', { name }).click();
    };

    await page.goto(base + '/hawk/project/');
    await bell(5).click();
    await page.getByText('部分批次的导出等待时间延长', { exact: true }).waitFor();
    await filter('平台').click();
    await message(/导出等待时间延长/).click();
    await page.getByText(/已提交的导出仍在排队/).waitFor();
    await filter('项目').click();
    await message(/项目有批次待复核/).click();
    await page.waitForURL(/detail.*id=234/);
    await bell(3).click();
    await filter('批次').click();
    await message(/详细记录整理中/).click();
    await page.waitForURL(/batchId=5801/);
    await issue.getByText(/失败记录整理中/).waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '批次异常');
    await page.getByRole('button', { name: '失败详情', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('失败记录整理中', { exact: true }).waitFor();
    await dialog.locator('button.ant-modal-close').click();
    await dialog.waitFor({ state: 'hidden' });

    await page.reload();
    await bell(2).click();
    await message(/执行器批次有 3 条数据处理失败/).click();
    await page.waitForURL(/executor.*batchId=5887/);
    await issue.getByText(/失败记录已就绪/).waitFor();
    assert.equal(await page.getByRole('button', { name: /查看第2步/ }).getAttribute('aria-current'), 'step');
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '批次异常');
    await page.getByRole('button', { name: '失败详情', exact: true }).click();
    await dialog.getByText('demo-format-3', { exact: true }).waitFor();
    await dialog.locator('button.ant-modal-close').click();
    await dialog.waitFor({ state: 'hidden' });

    await choose(/关羽/);
    await issue.getByText(/失败记录已就绪/).waitFor();
    await bell(2).click();
    await message(/项目有批次待复核/).waitFor();
    assert.equal(await message(/执行器批次有 3 条数据处理失败/).count(), 0);

    await page.goto(base + '/hawk/project/');
    await choose(/张飞/);
    await bell(1).click();
    await message(/导出等待时间延长/).waitFor();
    assert.equal(await message(/批次无法开始/).count(), 0);
    const restrictedPaths = [
      '/hawk/project/detail/?id=234',
      '/hawk/project/batch/?id=234&batchId=5799&panel=issue',
      '/hawk/pipeline/executor/?id=notification-demo&batchId=5887&panel=issue',
    ];
    for (const path of restrictedPaths) {
      await page.goto(base + path);
      await page.getByText('内容已失效或你没有查看权限', { exact: true }).waitFor();
      assert.equal(await issue.count(), 0);
    }

    await page.goto(base + '/hawk/project/');
    await choose(/刘备/);
    await bell(1).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await bell(1).click();
    const panel = page.getByRole('region', { name: '消息盒子' });
    await panel.waitFor();
    const box = await panel.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
    await message(/批次无法开始/).click();
    await issue.getByText('输入资源缺少必需表头', { exact: true }).waitFor();
    console.log('Message levels, deep links, audience isolation, read state and mobile panel passed.');
  } finally {
    await browser.close();
  }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
