import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(path.join(process.env.PUNCHLIST_QA_DIR, 'package.json'));
const appRequire = createRequire(path.resolve('package.json'));
const { chromium, expect: baseExpect } = require('@playwright/test');
const expect = baseExpect.configure({ timeout: 30_000 });
const { PDFDocument } = appRequire('pdf-lib');
const base = process.env.PUNCHLIST_QA_URL || 'http://127.0.0.1:5180';
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.PUNCHLIST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
});
const report = { checks: [], errors: [] };
await mkdir('verification', { recursive: true });
async function login(page, email = 'dana.whitfield@umbc.test') {
  await page.goto(`${base}/login`);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Retrievers2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'Dashboard', level: 1 }).waitFor({ timeout: 60000 });
}
async function read(page, url) {
  return page.evaluate(async (url) => {
    const { api } = await import('/src/lib/apiClient.ts');
    return api(url);
  }, url);
}
async function ready(page) {
  await expect(page.getByText('Rendering drawing…', { exact: true })).toHaveCount(0, {
    timeout: 60000,
  });
  await expect(page.getByLabel(/^Drawing page/)).toBeVisible({ timeout: 60000 });
}
async function alignment(page, number, x, y) {
  const b = await page.getByRole('button', { name: new RegExp(`^Item ${number},`) }).boundingBox();
  const d = await page.getByTestId('drawing-content').boundingBox();
  assert.ok(b && d);
  assert.ok(Math.abs(b.x + b.width / 2 - d.x - d.width * x) < 2);
  assert.ok(Math.abs(b.y + b.height - d.y - d.height * y) < 2);
}
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(e.message));
  await login(page);
  const project = (await read(page, '/projects')).find(
    (p) => p.my_role === 'admin' && !p.is_archived,
  );
  assert.ok(project);
  const name = `Pin QA ${Date.now()}`;
  await page.goto(`${base}/projects/${project.id}/items`);
  await page.getByRole('button', { name: 'Create Punch Item', exact: true }).click();
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Create Item', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const items = await read(page, `/projects/${project.id}/punch-items?limit=500`);
  const item = items.items.find((i) => i.title === name);
  assert.ok(item && !item.pin);
  await page.goto(`${base}/projects/${project.id}/items/${item.id}`);
  await expect(page.getByRole('button', { name: 'Create Punch Item' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'View on Drawing' })).toHaveCount(0);
  await page.goto(`${base}/projects/${project.id}/drawings`);
  await page.getByRole('button', { name: 'Upload Drawing', exact: true }).click();
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 2; i++) {
    const p = pdf.addPage([1000, 700]);
    p.drawText(`Pin placement verification - page ${i + 1}`, { x: 40, y: 650, size: 20 });
    p.drawRectangle({ x: 40, y: 40, width: 920, height: 560, borderWidth: 2 });
  }
  await page.getByLabel('Choose drawing files').setInputFiles({
    name: `${name}.pdf`,
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  });
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .getByRole('listitem')
    .filter({ hasText: name })
    .getByRole('link', { name: 'Open Drawing' })
    .click();
  await ready(page);
  const drawingId = new URL(page.url()).pathname.split('/')[4];
  await page.getByRole('button', { name: 'Next drawing page' }).click();
  await ready(page);
  await page.getByRole('button', { name: 'Place Pin', exact: true }).click();
  await page.getByRole('button', { name: 'Choose center location' }).click();
  await expect(page.getByLabel('Temporary pin location')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByLabel('Temporary pin location')).toHaveCount(0);
  await page.getByRole('button', { name: 'Place Pin', exact: true }).click();
  await page.getByRole('button', { name: 'Choose center location' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  report.checks.push(
    'Existing item created independently; Cancel/Escape remove previews without writes',
  );
  await page.getByRole('button', { name: 'Place Pin', exact: true }).click();
  const world = await page.getByTestId('drawing-content').boundingBox();
  await page.mouse.click(world.x + world.width * 0.42, world.y + world.height * 0.68);
  const dialog = page.getByRole('dialog', { name: 'Link Pin to Punch Item' });
  await dialog.getByLabel('Search punch items').fill(name);
  await dialog.getByLabel('Punch item', { exact: true }).selectOption(item.id);
  let attempts = 0;
  await page.route(`**/drawings/${drawingId}/pins`, async (route) => {
    attempts++;
    if (attempts === 1)
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ detail: { code: 'test_failure' } }),
      });
    else await route.continue();
  });
  await dialog.getByRole('button', { name: 'Save Pin' }).evaluate((button) => {
    button.click();
    button.click();
  });
  await expect(dialog.getByRole('alert')).toContainText('temporary location is preserved');
  assert.equal(attempts, 1);
  await expect(page.getByLabel('Temporary pin location')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save Pin' }).evaluate((button) => {
    button.click();
    button.click();
  });
  await expect(dialog).toHaveCount(0);
  assert.equal(attempts, 2);
  await page.unroute(`**/drawings/${drawingId}/pins`);
  let saved = await read(page, `/punch-items/${item.id}`);
  const pinId = saved.pin.id;
  assert.equal(saved.pin.page_number, 2);
  assert.ok(Math.abs(saved.pin.x - 0.42) < 0.001);
  assert.equal(
    (await read(page, `/projects/${project.id}/punch-items?limit=500`)).total,
    items.total,
  );
  await page.getByRole('button', { name: 'Close pin details' }).click();
  await ready(page);
  await alignment(page, item.item_number, 0.42, 0.68);
  await page.reload();
  await ready(page);
  await page.getByRole('button', { name: 'Next drawing page' }).click();
  await ready(page);
  await alignment(page, item.item_number, 0.42, 0.68);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await ready(page);
  await alignment(page, item.item_number, 0.42, 0.68);
  const canvas = page.getByRole('region', { name: 'Interactive drawing canvas' });
  await canvas.focus();
  await page.keyboard.press('ArrowRight');
  await alignment(page, item.item_number, 0.42, 0.68);
  await page.setViewportSize({ width: 800, height: 1000 });
  await ready(page);
  await alignment(page, item.item_number, 0.42, 0.68);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await ready(page);
  await page.getByRole('button', { name: 'Previous drawing page' }).click();
  await ready(page);
  await expect(
    page.getByRole('button', { name: new RegExp(`^Item ${item.item_number},`) }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Next drawing page' }).click();
  await ready(page);
  report.checks.push(
    'Real POST persistence after reload; duplicate guard, retry, page isolation, zoom/pan/tablet alignment',
  );
  await page.goto(`${base}/projects/${project.id}/items/${item.id}`);
  await page.getByRole('link', { name: 'View on Drawing', exact: true }).click();
  await ready(page);
  const selected = page.getByRole('button', { name: new RegExp(`^Item ${item.item_number},`) });
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name, exact: true, level: 3 })).toBeVisible();
  await page.waitForTimeout(300);
  const vb = await canvas.boundingBox();
  const pb = await selected.boundingBox();
  assert.ok(
    Math.abs(pb.x + pb.width / 2 - vb.x - vb.width / 2) < 3,
    'Deep link centers pin after panel resize',
  );
  await page.getByRole('button', { name: 'Move Pin', exact: true }).click();
  await page.getByRole('button', { name: 'Choose center location' }).click();
  const move = page.getByRole('dialog', { name: 'Move Pin' });
  await move.getByLabel('Across (%)').fill('34');
  await move.getByLabel('Down (%)').fill('61');
  await move.getByRole('button', { name: 'Save Pin' }).click();
  await expect(move).toHaveCount(0);
  saved = await read(page, `/punch-items/${item.id}`);
  assert.equal(saved.pin.x, 0.34);
  assert.equal(saved.pin.y, 0.61);
  assert.equal(saved.pin.id, pinId);
  await page.getByRole('button', { name: 'Remove Pin', exact: true }).click();
  let removal = page.getByRole('dialog', { name: 'Remove Pin?' });
  await removal.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.ok((await read(page, `/punch-items/${item.id}`)).pin);
  await page.getByRole('button', { name: 'Remove Pin', exact: true }).click();
  removal = page.getByRole('dialog', { name: 'Remove Pin?' });
  await removal.getByRole('button', { name: 'Remove Pin', exact: true }).click();
  await expect(removal).toHaveCount(0);
  saved = await read(page, `/punch-items/${item.id}`);
  assert.equal(saved.pin, null);
  assert.equal(saved.title, name);
  await page.goto(`${base}/projects/${project.id}/items/${item.id}`);
  await expect(page.getByRole('link', { name: 'View on Drawing' })).toHaveCount(0);
  report.checks.push(
    'View on Drawing selects page, centers/highlights pin, opens details; PATCH moves; confirmed DELETE preserves item',
  );
  await context.close();
  const memberContext = await browser.newContext();
  const member = await memberContext.newPage();
  await login(member, 'marcus.lee@chesapeakemech.test');
  await member.goto(`${base}/projects/${project.id}/drawings/${drawingId}`);
  await ready(member);
  await expect(member.getByRole('button', { name: 'Place Pin', exact: true })).toHaveCount(0);
  await expect(
    member.getByRole('button', { name: new RegExp(`^Item ${item.item_number},`) }),
  ).toHaveCount(0);
  await memberContext.close();
  report.checks.push(
    'Collaborator cannot place or see another person’s pin; backend permission matrix verified separately',
  );
  assert.deepEqual(report.errors, []);
  console.log(JSON.stringify(report, null, 2));
} finally {
  await writeFile('verification/pin-placement-report.json', JSON.stringify(report, null, 2));
  await browser.close();
}
