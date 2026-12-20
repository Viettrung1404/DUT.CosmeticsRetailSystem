const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('../../../frontend/node_modules/playwright');

async function check(browser, port, physical) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.name));
    const url = 'http://127.0.0.1:' + port;
    const health = await (await page.request.get(url + '/healthz')).json();
    assert.equal(health.language, 'mock');
    assert.equal(health.backend, physical ? 'nest_test' : 'snapshot');
    await page.goto(url);
    await page.route('**/chat', async route => {
      await new Promise(resolve => setTimeout(resolve, 300));
      await route.continue();
    });
    const product = physical ? 'Contract Serum Full' : 'kem dưỡng';
    const order = physical ? 'CONTRACT-ORDER-A' : 'hôm qua';
    const input = page.getByRole('textbox', { name: 'Tin nhắn' });
    const button = page.getByRole('button', { name: 'Gửi' });
    const status = page.getByRole('status');
    const answer = page.locator('.assistant').last();
    async function send(message) {
      await input.fill(message);
      await button.click();
      assert.equal(await button.isDisabled(), true);
      assert.match(await status.textContent(), /Đang kiểm tra/);
      await button.waitFor({ state: 'visible' });
      await page.locator('form:not([aria-busy])').waitFor();
      return answer.innerText();
    }
    assert.match(await send('Tồn ' + product + ' 30 ml tại cửa hàng A?'), physical ? /10/ : /8/);
    assert.match(await send('Đổi sang 50 ml.'), physical ? /5/ : /6/);
    assert.match(await send('Đơn ' + order + ' ở trạng thái nào và dòng ' + product + ' đủ điều kiện trả không?'), /30 ml hay 50 ml/);
    assert.equal(await status.textContent(), 'Cần thêm thông tin');
    assert.match(await send('30 ml'), /30 ml.*đủ điều kiện trả/);
    assert.match(await send('Tồn ' + (physical ? 'Contract Serum Partial 30 ml tại cửa hàng A' : 'kem dưỡng 30 ml tại cửa hàng B') + '?'), /Chưa xác nhận/);
    assert.equal(await status.textContent(), 'Một phần dữ liệu chưa được xác nhận');
    assert.match(await send('Đặt mua giúp tôi.'), /chỉ hỗ trợ tra cứu/);
    assert.equal(await status.textContent(), 'Yêu cầu chưa hoàn tất');
    assert.deepEqual(pageErrors, []);
    return { ...health, turns: 6, pending: true, clarification: true, choice_update: true, partial: true, error: true };
  } finally {
    await context.close();
  }
}

async function main() {
  const [snapshotPort, contractPort, output] = process.argv.slice(2);
  assert.ok(snapshotPort && contractPort && output, 'Provide snapshot port, contract port and a new JSON output.');
  assert.ok(!fs.existsSync(output), 'Choose a new output to preserve previous evidence.');
  const executablePath = process.env.GLOWUP_M09_CHROME;
  const browser = await chromium.launch({ headless: true, ...(executablePath && { executablePath }) });
  try {
    const fixture = await check(browser, snapshotPort, false);
    const nestTest = await check(browser, contractPort, true);
    const data = { browser: browser.version(), fixture, nest_test: nestTest };
    fs.writeFileSync(output, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
    console.log(data);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
