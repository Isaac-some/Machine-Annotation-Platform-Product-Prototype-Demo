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
    const issue = page.getByRole('dialog', { name: '失败&被过滤记录' });
    const choose = async name => {
      await page.getByRole('combobox', { name: '演示账号' }).locator('xpath=ancestor::div[contains(@class,"ant-select")][last()]').click();
      await page.getByRole('option', { name }).click();
    };

    await page.goto(base + '/hawk/project/');
    await bell(4).click();
    await message(/文件互传服务暂不可用/).waitFor();
    assert.equal(await message(/缺少 rowkey|条数据处理失败|详细记录整理中/).count(), 0);
    await filter('平台').click();
    await message(/文件互传服务暂不可用/).click();
    await page.getByText(/请等服务恢复/).waitFor();
    await filter('项目').click();
    await message(/项目有批次运行耗时待核查/).click();
    await page.waitForURL(/detail.*id=234/);
    await bell(2).click();
    await filter('批次').click();
    await message(/达到 80% 告警档/).waitFor();
    assert.equal(await message(/达到 (20|50)% 告警档/).count(), 0);
    await message(/达到 80% 告警档/).click();
    await page.waitForURL(/batchId=5801/);
    await issue.getByText(/失败记录整理中/).waitFor();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('失败记录整理中', { exact: true }).waitFor();
    await dialog.locator('button.ant-modal-close').click();
    await dialog.waitFor({ state: 'hidden' });

    await page.reload();
    await issue.locator('button.ant-modal-close').click();
    await bell(1).click();
    await message(/批次导出失败/).click();
    await page.waitForURL(/executor.*batchId=5887.*panel=export-record/);
    const exportHistory = page.getByRole('dialog', { name: '批次导出记录' });
    await exportHistory.getByText('生成交付文件时有输出字段读不到。请核对输出字段和节点产出，再重试导出。', { exact: true }).waitFor();
    assert.equal(await exportHistory.locator('.hawk-export-record').count(), 1);
    await exportHistory.getByRole('button', { name: '重试导出', exact: true }).click();
    await exportHistory.getByText('导出成功', { exact: true }).waitFor();
    await page.reload();
    await exportHistory.getByRole('button', { name: '下载文件', exact: true }).waitFor();
    await exportHistory.locator('.ant-drawer-close').click();
    await exportHistory.waitFor({ state: 'hidden' });
    await bell(0).click();
    await page.getByText('已恢复', { exact: true }).waitFor();
    assert.equal(await message(/批次导出失败/).locator('time').getAttribute('datetime'), '2026-12-03T02:24:00.000Z');
    await message(/批次导出失败/).click();
    await exportHistory.getByRole('button', { name: '下载文件', exact: true }).waitFor();
    await exportHistory.locator('.ant-drawer-close').click();
    await exportHistory.waitFor({ state: 'hidden' });
    assert.equal(await page.getByRole('button', { name: /查看第2步/ }).getAttribute('aria-current'), 'step');
    await page.getByRole('button', { name: '失败详情', exact: true }).click();
    await dialog.getByText('demo-format-3', { exact: true }).waitFor();
    await dialog.locator('button.ant-modal-close').click();
    await dialog.waitFor({ state: 'hidden' });

    await choose(/关羽/);
    await page.getByRole('button', { name: '失败详情', exact: true }).click();
    await issue.getByText('demo-format-3', { exact: true }).waitFor();
    await issue.locator('button.ant-modal-close').click();
    await bell(2).click();
    await message(/项目有批次运行耗时待核查/).waitFor();
    assert.equal(await message(/批次导出失败/).count(), 0);

    await page.goto(base + '/hawk/project/');
    await choose(/张飞/);
    await bell(1).click();
    await message(/文件互传服务暂不可用/).waitFor();
    assert.equal(await message(/批次导出失败/).count(), 0);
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
    await bell(0).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await bell(0).click();
    const panel = page.getByRole('region', { name: '消息盒子' });
    await panel.waitFor();
    const box = await panel.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
    await page.goto(base + '/hawk/project/batch/?id=234&batchId=5799');
    await page.getByRole('button', { name: '失败详情', exact: true }).click();
    await issue.getByText('输入资源缺少必需表头', { exact: true }).waitFor();
    console.log('Message levels, deep links, audience isolation, read state and mobile panel passed.');
  } finally {
    await browser.close();
  }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
