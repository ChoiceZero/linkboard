import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

const site = (name) => ({ url: `https://${name}.test/`, name });
const names = (page) => page.locator('#board .label').allTextContents();
const snack = (page) => page.locator('#snack.open');

async function open(page, sites = []) {
  await page.route(/\.test\//, (route) => route.abort());
  await page.goto('/');
  await page.evaluate((links) => localStorage.setItem('linkboard', JSON.stringify({ links })), sites.map(site));
  await page.reload();
}

const importFile = (page, name, text) =>
  page.locator('#picker').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

test('add, edit, remove and undo survive a reload', async ({ page }) => {
  await open(page);
  await page.getByRole('main').getByRole('button', { name: 'Add a link' }).click();
  await page.getByLabel('Link', { exact: true }).fill('not a link');
  await page.getByRole('button', { name: 'Add link' }).click();
  await expect(page.getByRole('alert')).toHaveText(/web address/);
  await page.getByLabel('Link', { exact: true }).fill('www.one.test/a?b=1');
  await page.getByRole('radio', { name: 'clover' }).check();
  await page.getByRole('radio', { name: 'star', exact: true }).check();
  await page.getByRole('button', { name: 'Add link' }).click();

  const link = page.locator('#board a');
  await expect(link).toHaveAttribute('href', 'https://www.one.test/a?b=1');
  await expect(link).toHaveText('one.test');
  await expect(link.locator('.shape')).toHaveAttribute('data-shape', 'clover');

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: /^Edit one.test/ }).click();
  await page.getByLabel('Name').fill('First');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.reload();
  expect(await names(page)).toEqual(['First']);

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Remove First' }).click();
  await expect(page.locator('#empty')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.reload();
  expect(await names(page)).toEqual(['First']);
});

test('tiles move by mouse and by keyboard', async ({ page }) => {
  await open(page, ['a', 'b', 'c', 'd']);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const [from, to] = [await page.locator('#board li').nth(0).boundingBox(), await page.locator('#board li').nth(2).boundingBox()];
  await page.mouse.move(from.x + 60, from.y + 60);
  await page.mouse.down();
  await page.mouse.move(to.x + 50, to.y + 50, { steps: 12 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect.poll(() => names(page)).toEqual(['b', 'c', 'a', 'd']);
  await expect(page.locator('#editor')).toBeHidden();

  await page.getByRole('button', { name: /^Edit d\./ }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.reload();
  expect(await names(page)).toEqual(['b', 'd', 'c', 'a']);
});

test('a resting finger drags a tile, a swipe does not', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  await open(page, [...'abcdefghijklmnopqrstuvwxyz']);
  await page.getByRole('button', { name: 'Edit', exact: true }).tap();
  const cdp = await context.newCDPSession(page);
  const touch = (type, x, y) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  for (let i = 0; i <= 10; i++) await touch(i ? 'touchMove' : 'touchStart', 80, 500 - i * 15);
  await touch('touchEnd');
  // A touch during the scroll's momentum belongs to the browser, so wait until the board rests.
  await page.evaluate(async () => {
    for (let last = -1, still = 0; still < 20; last = scrollY) {
      await new Promise(requestAnimationFrame);
      still = scrollY === last ? still + 1 : 0;
    }
  });
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(50);
  expect((await names(page)).join('')).toBe('abcdefghijklmnopqrstuvwxyz');

  const box = await page.locator('#board li').nth(6).boundingBox();
  const [x, y] = [box.x + 50, box.y + 50];
  await touch('touchStart', x, y);
  await expect(page.locator('.ghost')).toBeVisible();
  for (let i = 1; i <= 10; i++) await touch('touchMove', x + i * 12, y);
  await page.waitForTimeout(100);
  await touch('touchEnd');
  await expect.poll(async () => (await names(page)).join('')).toBe('abcdefhgijklmnopqrstuvwxyz');
  await context.close();
});

test('grid size and theme apply at once and survive a reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, ['a', 'b', 'c', 'd', 'e']);
  const seen = () =>
    page.evaluate(() => ({
      columns: getComputedStyle(document.querySelector('#board')).gridTemplateColumns.split(' ').length,
      tile: getComputedStyle(document.querySelector('#board .shape')).backgroundColor,
    }));
  const before = await seen();
  expect(before.columns).toBe(3);
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByRole('radio', { name: 'large' }).check();
  expect((await seen()).columns).toBe(2);
  await page.getByRole('radio', { name: 'small' }).check();
  await page.getByRole('radio', { name: 'blue' }).check();
  const after = await seen();
  expect(after.columns).toBe(4);
  expect(after.tile).not.toBe(before.tile);
  await page.reload();
  expect(await seen()).toEqual(after);

  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByRole('radio', { name: 'mixed' }).check();
  await page.getByRole('radio', { name: 'medium' }).check();
  expect(await seen()).toEqual(before);
});

test('JSON and bookmarks go out and come back', async ({ page }) => {
  await open(page, ['a', 'b']);
  await page.evaluate(() => {
    const { links } = JSON.parse(localStorage.linkboard);
    Object.assign(links[0], { name: 'A & <b>"B"</b>', shape: 'gem', color: 'ink', icon: 'mail' });
    localStorage.linkboard = JSON.stringify({ links });
  });
  await page.reload();
  const save = async (button) => {
    await page.getByRole('button', { name: 'Files and backup' }).click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()]);
    await page.locator('#files').getByRole('button', { name: 'Close' }).click();
    return readFile(await file.path(), 'utf8');
  };
  const json = await save('Export JSON');
  const bookmarks = await save('Export bookmarks');
  expect(bookmarks).toMatch(/^<!DOCTYPE NETSCAPE-Bookmark-file-1>/);

  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await importFile(page, 'linkboard.json', json);
  await expect(snack(page)).toContainText('Imported 2 links');
  expect(JSON.parse(await page.evaluate(() => localStorage.linkboard))).toEqual(JSON.parse(json));

  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await importFile(page, 'bookmarks.html', bookmarks);
  await expect.poll(() => names(page)).toEqual(['A & <b>"B"</b>', 'b']);
});

test('imports skip duplicates and unsafe links, and reject other files', async ({ page }) => {
  await open(page, ['a']);
  await importFile(
    page,
    'bookmarks.html',
    `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>
      <DT><H3>Folder</H3><DL><p>
        <DT><A HREF="https://a.test/" ICON="data:image/png;base64,AA==">Again</A>
        <DT><A HREF="https://new.test/?x=1&amp;y=2" ADD_DATE="1">New</A>
        <DT><A HREF="javascript:alert(1)">Script</A>
        <DT><A HREF="place:sort=8">Firefox query</A>
      </DL><p></DL><p>`,
  );
  await expect(snack(page)).toContainText('Imported 1 link (1 already on the board, 2 not web links)');
  await expect(page.locator('#board a').last()).toHaveAttribute('href', 'https://new.test/?x=1&y=2');
  for (const text of ['{"links": 3}', 'hello', 'null']) {
    await page.evaluate(() => document.querySelector('#snack').classList.remove('open'));
    await importFile(page, 'other.json', text);
    await expect(snack(page)).toContainText('Could not read other.json');
  }
  expect(await names(page)).toEqual(['a', 'New']);
});

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const configure = (page) =>
  page.route('**/config.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "export const GOOGLE_CLIENT_ID = 'g-id'; export const MICROSOFT_CLIENT_ID = 'm-id';",
    }),
  );

async function backUpWipeRestore(page, provider) {
  const run = async (button) => {
    await page.getByRole('button', { name: 'Files and backup' }).click();
    await page.locator('#clouds section', { hasText: provider }).getByRole('button', { name: button }).click();
  };
  await run('Restore');
  await expect(snack(page)).toContainText(`No Linkboard backup in ${provider} yet`);
  await run('Back up');
  await expect(snack(page)).toContainText(`Backed up 2 links to ${provider}`);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Remove a' }).click();
  await run('Restore');
  await expect(snack(page)).toContainText(`Restored 2 links from ${provider}`);
  expect(await names(page)).toEqual(['a', 'b']);
}

test('Google Drive backup and restore', async ({ page }) => {
  await configure(page);
  await page.route('https://accounts.google.com/gsi/client', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.google = { accounts: { oauth2: { initTokenClient: (o) => ({
        requestAccessToken: () => o.callback({ access_token: 'token', expires_in: 3600 }) }) } } };`,
    }),
  );
  let stored = null;
  await page.route('https://www.googleapis.com/**', (route) => {
    const request = route.request();
    const url = request.url();
    if (request.method() === 'OPTIONS') return route.fulfill({ headers: cors });
    expect(request.headers().authorization).toBe('Bearer token');
    if (request.method() === 'POST') return route.fulfill({ headers: cors, json: { id: 'f1' } });
    if (request.method() === 'PATCH') {
      expect(url).toContain('/upload/drive/v3/files/f1?uploadType=media');
      stored = request.postData();
      return route.fulfill({ headers: cors, json: {} });
    }
    if (url.includes('alt=media')) return route.fulfill({ headers: cors, body: stored });
    return route.fulfill({ headers: cors, json: { files: stored ? [{ id: 'f1' }] : [] } });
  });
  await open(page, ['a', 'b']);
  await backUpWipeRestore(page, 'Google Drive');
});

test('OneDrive backup and restore', async ({ page, context }) => {
  await configure(page);
  let stored = null;
  await context.route('https://login.microsoftonline.com/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/token')) {
      const body = new URLSearchParams(route.request().postData());
      expect(body.get('code')).toBe('the-code');
      expect(body.get('code_verifier')).toHaveLength(43);
      return route.fulfill({ headers: cors, json: { access_token: 'token', expires_in: 3600 } });
    }
    const back = `${url.searchParams.get('redirect_uri')}?code=the-code&state=${url.searchParams.get('state')}`;
    return route.fulfill({ contentType: 'text/html', body: `<script>location = ${JSON.stringify(back)}</script>` });
  });
  await context.route('https://graph.microsoft.com/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ headers: cors });
    if (request.method() === 'PUT') {
      stored = request.postData();
      return route.fulfill({ headers: cors, json: {} });
    }
    if (!stored) return route.fulfill({ status: 404, headers: cors, json: {} });
    return route.fulfill({ headers: cors, json: { '@microsoft.graph.downloadUrl': 'https://files.example/backup' } });
  });
  await context.route('https://files.example/**', (route) => route.fulfill({ headers: cors, body: stored }));
  await open(page, ['a', 'b']);
  await backUpWipeRestore(page, 'OneDrive');
});

test('the board opens offline', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  const page = await context.newPage();
  await open(page, ['a']);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  expect(await names(page)).toEqual(['a']);
  expect(await page.evaluate(() => document.fonts.load('1rem "Google Sans Flex"').then((f) => f.length))).toBe(1);
  await context.close();
});
