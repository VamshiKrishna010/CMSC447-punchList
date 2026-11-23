import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(path.join(process.env.PUNCHLIST_QA_DIR, 'package.json'));
const { chromium, expect } = require('@playwright/test');
const base = process.env.PUNCHLIST_QA_URL || 'http://127.0.0.1:5180';
const output = path.resolve('verification');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.PUNCHLIST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
});
const report = { checks: [], screenshots: [], errors: [] };
async function login(page, email = 'dana.whitfield@umbc.test') {
  await page.goto(`${base}/login`);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Retrievers2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: 'Dashboard' }).waitFor({ timeout: 60000 });
}
async function ready(page) {
  await page
    .getByRole('region', { name: 'Interactive drawing canvas' })
    .waitFor({ timeout: 60000 });
  await expect(page.getByText('Rendering drawing…', { exact: true })).toHaveCount(0, {
    timeout: 60000,
  });
  await expect(page.getByLabel(/^Drawing page/)).toBeVisible({ timeout: 60000 });
}
async function alignment(page, x, y, itemNumber = 14) {
  const pin = page.getByRole('button', { name: new RegExp(`^Item ${itemNumber},`) });
  const actual = await pin.boundingBox();
  const content = await page.getByTestId('drawing-content').boundingBox();
  assert.ok(actual && content, 'Pin and drawing must be visible');
  assert.ok(
    Math.abs(actual.x + actual.width / 2 - (content.x + content.width * x)) < 1.5,
    'Horizontal pin tip alignment',
  );
  assert.ok(
    Math.abs(actual.y + actual.height - (content.y + content.height * y)) < 1.5,
    'Vertical pin tip alignment',
  );
}
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.on('pageerror', (error) => report.errors.push(error.message));
  await login(page);
  await page.goto(`${base}/projects/P1/drawings/d-a101`);
  await ready(page);
  await alignment(page, 0.56, 0.3);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await ready(page);
  await alignment(page, 0.56, 0.3);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await ready(page);
  const canvas = await page
    .getByRole('region', { name: 'Interactive drawing canvas' })
    .boundingBox();
  await page.mouse.move(canvas.x + 70, canvas.y + 180);
  await page.mouse.down();
  await page.mouse.move(canvas.x + 150, canvas.y + 230, { steps: 10 });
  await page.mouse.up();
  await alignment(page, 0.56, 0.3);
  await page.setViewportSize({ width: 800, height: 1000 });
  await ready(page);
  await alignment(page, 0.56, 0.3);
  report.checks.push(
    'Real PDF rendering and normalized pin alignment through zoom, pan and tablet resize',
  );

  await page.getByRole('button', { name: 'Fit to Screen' }).click();
  await ready(page);
  // Every item keeps its one pin (BR-01): relocate item 14's pin with Move Pin.
  await page.getByRole('button', { name: /^Item 14,/ }).click();
  await page.getByRole('button', { name: 'Move Pin', exact: true }).click();
  const world = await page.getByTestId('drawing-content').boundingBox();
  await page.mouse.click(world.x + world.width * 0.42, world.y + world.height * 0.68);
  const dialog = page.getByRole('dialog', { name: 'Move Pin', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Save Pin' }).click();
  await expect(dialog).toHaveCount(0, { timeout: 15000 });
  await page.getByRole('button', { name: 'Close pin details' }).click();
  await ready(page);
  await alignment(page, 0.42, 0.68);
  await page.reload();
  await ready(page);
  await alignment(page, 0.42, 0.68);
  report.checks.push('Moving an existing pin saves through PATCH and survives browser reload');
  await page.getByRole('button', { name: /^Item 14,/ }).click();
  await expect(page.getByRole('link', { name: 'View Full Punch Item' })).toHaveAttribute(
    'href',
    '/projects/P1/items/i14',
  );
  await expect(
    page.getByRole('heading', { name: 'Leaking sink trap under lab sink' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Close pin details' }).click();
  await page.getByRole('button', { name: 'Next drawing page' }).click();
  await ready(page);
  await expect(page.getByRole('button', { name: /^Item 14,/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Item 7,/ })).toBeVisible();
  report.checks.push('Page-specific pin isolation and item details');
  await page.getByRole('button', { name: 'Previous drawing page' }).click();
  await ready(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await ready(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(output, 'drawing-viewer-desktop.png'), fullPage: true });
  report.screenshots.push('drawing-viewer-desktop.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'No horizontal overflow on mobile',
  );
  await alignment(page, 0.42, 0.68);
  await page.screenshot({ path: path.join(output, 'drawing-viewer-mobile.png'), fullPage: true });
  report.screenshots.push('drawing-viewer-mobile.png');
  report.checks.push('Mobile viewing and pin alignment without page overflow');

  await page.goto(`${base}/projects/P1/drawings`);
  await page.getByRole('button', { name: 'Upload Drawing', exact: true }).click();
  await page.getByLabel('Choose drawing files').setInputFiles({
    name: 'Image drawing.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30000 });
  const uploaded = page.getByRole('listitem').filter({ hasText: 'Image drawing' });
  await uploaded.getByRole('link', { name: 'Open Drawing' }).click();
  await ready(page);
  await page.reload();
  await ready(page);
  report.checks.push('PNG conversion to PDF, upload, open and persistence through reload');
  await context.close();

  const collaborator = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const member = await collaborator.newPage();
  await login(member, 'marcus.lee@chesapeakemech.test');
  await member.goto(`${base}/projects/P1/drawings/d-a101`);
  await ready(member);
  await expect(member.getByRole('button', { name: '+ Add Item', exact: true })).toHaveCount(0);
  await expect(member.getByRole('button', { name: /^Item 14,/ })).toHaveCount(0);
  await member.getByRole('button', { name: 'Next drawing page' }).click();
  await ready(member);
  await member.getByRole('button', { name: /^Item 9,/ }).click();
  await expect(
    member.getByRole('heading', { name: 'Loose diffuser grille in mechanical room' }),
  ).toBeVisible();
  await expect(member.getByRole('button', { name: 'Move Pin' })).toHaveCount(0);
  await member.goto(`${base}/projects/P2/drawings/d-a301`);
  await expect(
    member.getByRole('heading', { level: 1, name: 'Drawing unavailable' }),
  ).toBeVisible();
  await expect(member.getByRole('region', { name: 'Interactive drawing canvas' })).toHaveCount(0);
  report.checks.push('Collaborator pin filtering, read-only controls and forbidden-drawing route');
  await collaborator.close();
  assert.deepEqual(report.errors, []);
  console.log(JSON.stringify(report, null, 2));
} finally {
  await writeFile(path.join(output, 'drawing-viewer-report.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
