// Browser QA tooling is kept outside the app's dependency list.
// Set PUNCHLIST_QA_DIR to a folder containing @playwright/test, @axe-core/playwright,
// lighthouse, and puppeteer-core, then run this script with the Vite dev server running.
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(path.join(process.env.PUNCHLIST_QA_DIR, 'package.json'));
const { chromium, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const output = path.resolve('verification');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const base = process.env.PUNCHLIST_QA_URL || 'http://127.0.0.1:5173';
const report = { screens: [], interactions: [], console: [], lighthouse: {} };

async function ready(page) {
  await page.locator('h1').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page
    .locator('.animate-pin-drop')
    .evaluateAll((pins) =>
      Promise.all(
        pins.flatMap((pin) => pin.getAnimations().map((animation) => animation.finished)),
      ),
    );
}
async function login(page, email = 'dana.whitfield@umbc.test') {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Retrievers2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page
    .getByRole('heading', { level: 1, name: /items need you|Nothing is assigned/ })
    .waitFor();
  await page.getByRole('heading', { name: /^Projects / }).waitFor();
  await page
    .getByRole('link', { name: /Your role/ })
    .first()
    .waitFor();
  if (email === 'dana.whitfield@umbc.test')
    await page.getByRole('slider', { name: 'Inspect work history' }).waitFor();
}
async function checkScreen(page, screen, viewport) {
  const dimensions = await page.evaluate(() => ({
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  assert.ok(dimensions.scrollWidth <= dimensions.width, `${screen}: horizontal overflow`);
  const targets = await page.locator('a,button,input,[role="menuitem"]').evaluateAll((elements) =>
    elements.flatMap((element) => {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return [];
      return rect.width < 43.9 || rect.height < 43.9
        ? [
            {
              name: element.getAttribute('aria-label') || element.textContent,
              width: rect.width,
              height: rect.height,
            },
          ]
        : [];
    }),
  );
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  await page.screenshot({
    path: path.join(output, `${screen}-${viewport.width}x${viewport.height}.png`),
    fullPage: true,
  });
  report.screens.push({
    screen,
    viewport,
    ...dimensions,
    smallTargets: targets,
    violations: axe.violations.map(({ id, impact, nodes }) => ({
      id,
      impact,
      nodes: nodes.map((node) => ({ target: node.target, summary: node.failureSummary })),
    })),
  });
  console.log(JSON.stringify(report.screens.at(-1)));
}

try {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
  ]) {
    const context = await browser.newContext({ viewport, timezoneId: 'America/New_York' });
    const page = await context.newPage();
    page.on('pageerror', (error) => report.console.push(error.message));
    page.on('console', (message) => {
      if (
        ['warning', 'error'].includes(message.type()) &&
        !message.text().includes('401 (Unauthorized)')
      )
        report.console.push(message.text());
    });
    await page.goto(`${base}/login`);
    await ready(page);
    await checkScreen(page, 'login', viewport);
    await login(page);
    await checkScreen(page, 'dashboard', viewport);
    const chart = page.getByRole('slider', { name: 'Inspect work history' });
    await chart.focus();
    await page.keyboard.press('Home');
    await expect(chart).toHaveAttribute('aria-valuenow', '0');
    await page.keyboard.press('ArrowRight');
    await expect(chart).toHaveAttribute('aria-valuenow', '1');
    await page.keyboard.press('End');
    await expect(chart).toHaveAttribute('aria-valuenow', '13');
    await expect(chart).toHaveAttribute('aria-valuetext', /1 added, 5 pending/);
    await page.getByRole('button', { name: 'Previous chart day' }).click();
    await expect(chart).toHaveAttribute('aria-valuenow', '12');
    report.interactions.push(`Added/pending chart keyboard and day buttons at ${viewport.width}px`);
    const visibleRows = await page.getByRole('link', { name: /^Item / }).count();
    const displayedRows = await page
      .getByRole('link', { name: /^Item / })
      .evaluateAll(
        (elements) =>
          elements.filter((element) => element.getBoundingClientRect().height > 0).length,
      );
    assert.equal(displayedRows, viewport.width < 640 ? 3 : 5);
    assert.equal(visibleRows, viewport.width < 640 ? 3 : 5);
    await context.close();
  }

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    timezoneId: 'America/New_York',
  });
  const page = await context.newPage();
  await page.goto(`${base}/login?next=/my-items`);
  await ready(page);
  // Keyboard-only sign-in, with desktop autofocus on email.
  await page.keyboard.type('dana.whitfield@umbc.test');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Retrievers2026');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { level: 1, name: 'My items' }).waitFor();
  report.interactions.push('Keyboard sign-in preserves next=/my-items');
  await page.goto(`${base}/`);
  await page.getByRole('heading', { name: '5 items need you. 2 are overdue.' }).waitFor();

  // Reach the bell from the beginning of the document using only Tab.
  await page.keyboard.press('Control+Home');
  await page.evaluate(() => document.activeElement?.blur());
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    if ((await page.locator(':focus').getAttribute('aria-label'))?.startsWith('Notifications'))
      break;
  }
  assert.match(await page.locator(':focus').getAttribute('aria-label'), /^Notifications/);
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
  for (let i = 0; i < 3; i++) {
    if ((await page.locator(':focus').textContent())?.includes('#14')) break;
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { level: 1, name: 'Punch item' }).waitFor();
  await page.getByRole('button', { name: 'Notifications, 2 unread' }).waitFor();
  report.interactions.push('Keyboard notification marks read and opens its item');
  await page.getByRole('button', { name: 'Help for this page' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Help: punch item' }).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(':focus').getAttribute('aria-label'), 'Help for this page');
  report.interactions.push('Help closes with Escape and returns focus');
  await page.getByRole('button', { name: 'Account menu for Dana Whitfield' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menu').waitFor();
  await expect(page.getByRole('menuitem', { name: 'Manage account' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByText('You signed out.', { exact: true }).waitFor();
  report.interactions.push('Keyboard account menu signs out');

  await page.goto(`${base}/forgot-password?email=unknown%40umbc.test`);
  await ready(page);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await page.getByRole('heading', { name: 'Check your email' }).waitFor();
  report.interactions.push('Forgot-password accepts an unknown account without disclosure');
  await page.goto(`${base}/reset-password?token=expired-reset`);
  await ready(page);
  await page.getByLabel('New password', { exact: true }).fill('Newpassword2026');
  await page.getByLabel('Confirm new password', { exact: true }).fill('Newpassword2026');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await page
    .getByText('This reset link has expired or was already used.', { exact: true })
    .waitFor();
  report.interactions.push('Expired reset link offers a replacement');
  await page.goto(`${base}/set-password?token=valid-invite`);
  await ready(page);
  await page.getByLabel('New password', { exact: true }).fill('Newpassword2026');
  await page.getByLabel('Confirm new password', { exact: true }).fill('Newpassword2026');
  await page.getByRole('button', { name: 'Set password and sign in' }).click();
  await page.getByRole('heading', { name: '3 items need you. 1 is overdue.' }).waitFor();
  await page.getByRole('button', { name: 'Account menu for Marcus Lee' }).waitFor();
  report.interactions.push('Valid invitation signs in Marcus');
  await context.close();

  const reducedContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const reduced = await reducedContext.newPage();
  await reduced.goto(`${base}/login`);
  await ready(reduced);
  const durations = await reduced
    .locator('.animate-pin-drop')
    .evaluateAll((pins) => pins.map((pin) => getComputedStyle(pin).animationDuration));
  assert.ok(durations.every((duration) => parseFloat(duration) <= 0.00001));
  report.interactions.push('Reduced motion removes pin animation');
  await reducedContext.close();

  // Lighthouse snapshots use the same real browser tab so the in-memory app session survives.
  const puppeteer = require('puppeteer-core');
  console.log('Starting Lighthouse accessibility snapshots');
  const puppeteerBrowser = await puppeteer.launch({
    executablePath: chromium.executablePath(),
    headless: true,
  });
  const lighthouse = await import(pathToFileURL(require.resolve('lighthouse')).href);
  const auditPage = await puppeteerBrowser.newPage();
  await auditPage.setViewport({ width: 1440, height: 900 });
  await auditPage.goto(`${base}/login`);
  await auditPage.waitForSelector('input[type=email]');
  const flow = await lighthouse.startFlow(auditPage, {
    name: 'PunchList accessibility',
    configContext: { settingsOverrides: { onlyCategories: ['accessibility'] } },
  });
  await flow.snapshot({ name: 'Sign in' });
  await auditPage.locator('input[type=email]').fill('dana.whitfield@umbc.test');
  await auditPage.locator('input[autocomplete=current-password]').fill('Retrievers2026');
  await auditPage.locator('button[type=submit]').click();
  await auditPage.waitForFunction(
    () => document.querySelector('h1')?.textContent === '5 items need you. 2 are overdue.',
  );
  await auditPage.waitForSelector('a[href="/projects/P1"]');
  await auditPage.waitForSelector('[role="slider"][aria-label="Inspect work history"]');
  await flow.snapshot({ name: 'Dashboard' });
  const flowResult = await flow.createFlowResult();
  for (const step of flowResult.steps)
    report.lighthouse[step.name] = step.lhr.categories.accessibility.score * 100;
  await writeFile(path.join(output, 'lighthouse.html'), await flow.generateReport());
  await puppeteerBrowser.close();
  assert.ok(Object.values(report.lighthouse).every((score) => score >= 95));
  assert.ok(
    report.screens.every((screen) => !screen.smallTargets.length && !screen.violations.length),
  );
  assert.deepEqual(report.console, []);
} finally {
  await writeFile(path.join(output, 'browser-report.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(
  JSON.stringify(
    { interactions: report.interactions, lighthouse: report.lighthouse, console: report.console },
    null,
    2,
  ),
);
