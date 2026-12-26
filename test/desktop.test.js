import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

test('the desktop app keeps links, opens them outside and serves only its own files', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'linkboard-'));
  const launch = () => electron.launch({ args: ['.', `--user-data-dir=${profile}`, ...(process.env.CI ? ['--no-sandbox'] : [])] });

  let app = await launch();
  let page = await app.firstWindow();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.locator('#picker').setInputFiles({
    name: 'links.json',
    mimeType: 'application/json',
    buffer: Buffer.from('[{"url": "https://one.invalid", "name": "One", "icon": "star"}]'),
  });
  await expect(page.locator('#board a')).toHaveText('One');
  expect(await page.evaluate(() => navigator.userAgent)).not.toMatch(/electron|linkboard/i);
  expect(await page.evaluate(async () => (await fetch('/%2e%2e%2fpackage.json')).status)).toBe(404);

  await app.evaluate(({ shell }) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => globalThis.opened.push(url);
  });
  await page.locator('#board a').click();
  await expect.poll(() => app.evaluate(() => globalThis.opened)).toEqual(['https://one.invalid/']);
  expect(app.windows()).toHaveLength(1);

  await page.getByRole('button', { name: 'Files and backup' }).click();
  await expect(page.locator('#clouds')).toContainText('Only in the web version');
  await app.close();

  app = await launch();
  page = await app.firstWindow();
  await expect(page.locator('#board a')).toHaveText('One');
  await app.close();
});
