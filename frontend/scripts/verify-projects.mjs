import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(path.join(process.env.PUNCHLIST_QA_DIR, 'package.json'));
const { chromium, expect: baseExpect } = require('@playwright/test');
const expect = baseExpect.configure({ timeout: 30_000 });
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
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(e.message));
  await login(page);
  await page.goto(`${base}/projects`);
  await page
    .getByRole('link', { name: /ENG first floor lab renovation, Engineering/ })
    .waitFor({ timeout: 60000 });
  await page.getByRole('textbox', { name: 'Search projects' }).fill('Kuhn');
  await expect(
    page.getByRole('link', { name: /ENG first floor lab renovation, Engineering/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: /Kuhn Library study room refresh, Albin/ }),
  ).toBeVisible();
  await page.getByRole('textbox', { name: 'Search projects' }).fill('');
  await page.getByRole('combobox', { name: 'Project status' }).selectOption('archived');
  await expect(page.getByRole('link', { name: /RAC locker room closeout/ })).toBeVisible();
  await page.getByRole('combobox', { name: 'Project status' }).selectOption('all');
  await page.getByRole('combobox', { name: 'Sort projects' }).selectOption('name');
  await expect(page.locator('.project-card > a')).toHaveCount(5);
  const sortedNames = await page.locator('.project-card h3').allTextContents();
  assert.deepEqual(
    sortedNames,
    [...sortedNames].sort((a, b) => a.localeCompare(b)),
  );
  report.checks.push('Project search, archive filter and name sorting');
  await page.getByRole('link', { name: 'Create Project', exact: true }).click();
  await page.getByRole('textbox', { name: 'Project Name' }).fill('North Wing browser check');
  await page
    .getByRole('textbox', { name: 'Description', exact: true })
    .fill('Drawing and project integration verification.');
  await page.getByRole('textbox', { name: 'Location', exact: true }).fill('Building 6');
  await page.getByRole('button', { name: 'Create Project', exact: true }).click();
  await page.getByRole('heading', { name: 'Project Overview', level: 1 }).waitFor();
  const projectId = new URL(page.url()).pathname.split('/')[2];
  assert.ok(projectId && projectId !== 'new');
  await expect(page.getByRole('link', { name: 'Open Drawings & Pins' })).toHaveAttribute(
    'href',
    `/projects/${projectId}/drawings`,
  );
  await expect(page.getByRole('link', { name: 'View Project Members' })).toHaveAttribute(
    'href',
    `/projects/${projectId}/members`,
  );
  await page.reload();
  await expect(
    page.getByText('Drawing and project integration verification.', { exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Project Settings', exact: true }).click();
  await page.getByRole('textbox', { name: 'Project Name' }).fill('North Wing updated');
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await expect(page.getByText('Project changes saved.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Project Name' })).toHaveValue(
    'North Wing updated',
  );
  report.checks.push('Create/edit/reload persistence and returned project ID in child links');
  await page.goto(`${base}/projects/${projectId}/drawings`);
  await page.getByRole('button', { name: 'Upload Drawing', exact: true }).click();
  await page.getByLabel('Choose drawing files').setInputFiles({
    name: 'North wing plan.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30000 });
  await page.getByRole('link', { name: 'Open Drawing', exact: true }).click();
  const drawingId = new URL(page.url()).pathname.split('/')[4];
  assert.equal(new URL(page.url()).pathname.split('/')[2], projectId);
  await expect(page.getByLabel('Drawing page 1', { exact: true })).toBeVisible({ timeout: 60000 });
  await page.reload();
  await expect(page.getByLabel('Drawing page 1', { exact: true })).toBeVisible({ timeout: 60000 });
  await expect(page.getByRole('button', { name: /^Item 14,/ })).toHaveCount(0);
  await page.goto(`${base}/projects/P1/drawings/${drawingId}`);
  await expect(page.getByRole('alert')).toContainText("Couldn't load the drawing");
  await expect(page.getByRole('region', { name: 'Interactive drawing canvas' })).toHaveCount(0);
  await page.goto(`${base}/projects/${projectId}/drawings/d-a101`);
  await expect(page.getByRole('alert')).toContainText("Couldn't load the drawing");
  await page.goto(`${base}/projects/${projectId}`);
  await expect(page.getByRole('link', { name: 'North wing plan', exact: true })).toHaveAttribute(
    'href',
    `/projects/${projectId}/drawings/${drawingId}`,
  );
  report.checks.push(
    'Drawing upload/open/reload uses created project ID; mismatched project/drawing routes are blocked',
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'verification/projects-overview-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
  const nav = page.getByRole('dialog', { name: 'Navigation', exact: true });
  await expect(nav.getByRole('link', { name: 'Drawings & Pins', exact: true })).toHaveAttribute(
    'href',
    `/projects/${projectId}/drawings`,
  );
  await nav.getByRole('link', { name: 'Project Overview', exact: true }).click();
  await expect(nav).toHaveCount(0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: 'verification/projects-overview-mobile.png', fullPage: true });
  report.checks.push(
    'Desktop project sidebar and mobile drawer preserve project context without overflow',
  );
  await context.close();
  for (const email of ['priya.shah@umbc.test', 'marcus.lee@chesapeakemech.test']) {
    const restricted = await browser.newContext();
    const member = await restricted.newPage();
    await login(member, email);
    await member.goto(`${base}/projects/new`);
    await expect(
      member.getByRole('heading', { name: 'Access restricted', level: 1 }),
    ).toBeVisible();
    await member.goto(`${base}/projects/${projectId}`);
    await expect(
      member.getByRole('heading', { name: 'Project unavailable', level: 1 }),
    ).toBeVisible();
    await member.goto(`${base}/projects/P1/settings`);
    await expect(
      member.getByRole('heading', { name: 'Access restricted', level: 1 }),
    ).toBeVisible();
    await restricted.close();
  }
  report.checks.push(
    'Power Collaborator and Collaborator cannot create, edit settings, or read another project',
  );
  assert.deepEqual(report.errors, []);
  console.log(JSON.stringify(report, null, 2));
} finally {
  await writeFile('verification/projects-report.json', JSON.stringify(report, null, 2));
  await browser.close();
}
