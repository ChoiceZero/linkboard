import { readFile, readdir } from 'node:fs/promises';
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

async function openSetup(page) {
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Setup' }).click();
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
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('#empty')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.reload();
  expect(await names(page)).toEqual(['First']);
});

test('deleting asks first, unless the warning is turned off', async ({ page }) => {
  await open(page, ['a', 'b']);
  const press = (name) => page.getByRole('button', { name, exact: true }).click();
  await press('Edit');
  await press('Remove a');
  await expect(page.getByRole('heading', { name: 'Delete a?' })).toBeVisible();
  await press('Cancel');
  expect(await names(page)).toEqual(['a', 'b']);

  // The Remove button in the link's own sheet asks too.
  await page.getByRole('button', { name: /^Edit a\./ }).click();
  await press('Remove');
  await press('Delete');
  expect(await names(page)).toEqual(['b']);

  await openSetup(page);
  await page.locator('#delete-warning').getByRole('radio', { name: 'off' }).check();
  await page.locator('#look').getByRole('button', { name: 'Close' }).click();
  await press('Remove b');
  await expect(page.locator('#confirm-delete')).toBeHidden();
  await expect(page.locator('#empty')).toBeVisible();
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
  await openSetup(page);
  await page.getByRole('radio', { name: 'large' }).check();
  expect((await seen()).columns).toBe(2);
  await page.getByRole('radio', { name: 'small' }).check();
  await page.getByRole('radio', { name: 'blue' }).check();
  const after = await seen();
  expect(after.columns).toBe(4);
  expect(after.tile).not.toBe(before.tile);
  await page.reload();
  expect(await seen()).toEqual(after);

  await openSetup(page);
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

  await page.evaluate(() => (localStorage.linkboard = '[]'));
  await page.reload();
  await importFile(page, 'linkboard.json', json);
  await expect(snack(page)).toContainText('Imported 2 links');
  expect(JSON.parse(json)).toMatchObject({ app: 'Linkboard', formatVersion: 1 });
  expect(JSON.parse(await page.evaluate(() => localStorage.linkboard)).links).toEqual(JSON.parse(json).links);

  await page.evaluate(() => (localStorage.linkboard = '[]'));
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
  await expect(page.locator('#import-detail')).toHaveText(
    'bookmarks.html has 2 links. 1 of them is already on the board or in the file twice. 2 other entries are not web links and are left out.',
  );
  await page.getByRole('button', { name: 'Add 1 link' }).click();
  await expect(snack(page)).toContainText('Imported 1 link');
  await expect(page.locator('#board a').last()).toHaveAttribute('href', 'https://new.test/?x=1&y=2');
  for (const text of ['{"links": 3}', 'hello', 'null']) {
    await page.evaluate(() => document.querySelector('#snack').classList.remove('open'));
    await importFile(page, 'other.json', text);
    await expect(snack(page)).toContainText('Could not read other.json');
  }
  await importFile(page, 'future.json', '{"formatVersion": 2, "links": [{"url": "https://x.test"}]}');
  await expect(snack(page)).toContainText('a newer version of Linkboard made this file');
  expect(await names(page)).toEqual(['a', 'New']);

  await importFile(page, 'other.json', '[{"url": "https://b.test", "name": "b"}]');
  await page.getByRole('button', { name: 'Replace my 2 links' }).click();
  expect(await names(page)).toEqual(['b']);
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await names(page)).toEqual(['a', 'New']);
});

test('setup shows on the first visit only', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Set up your board' })).toBeVisible();
  await page.getByRole('radio', { name: 'large' }).check();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-size', 'large');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Setup' }).click();
  await expect(page.getByRole('heading', { name: 'Set up your board' })).toBeVisible();
});

test('delete everything clears Linkboard and nothing else', async ({ page }) => {
  await open(page, ['a', 'b']);
  await page.evaluate(() => Object.assign(localStorage, { 'linkboard-theme': 'blue', 'other-app': 'keep' }));
  await page.getByRole('button', { name: 'Files and backup' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.locator('#clear-detail')).toContainText('This deletes 2 links');
  await page.locator('#clear').getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByRole('heading', { name: 'Set up your board' })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['other-app']);
});

test('statistics count opened links and forget removed ones', async ({ page, context }) => {
  await context.route(/\.test\//, (route) => route.fulfill({ body: 'site' }));
  await open(page, ['a', 'b', 'c']);
  const openLink = (name, options) =>
    Promise.all([context.waitForEvent('page'), page.locator('#board a', { hasText: name }).click(options)]).then(([tab]) => tab.close());
  await openLink('a');
  await openLink('a', { button: 'middle' });
  await openLink('b');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Statistics' }).click();
  const texts = (selector) => page.locator(`#page ${selector}`).allTextContents();
  expect(await texts('.badge')).toEqual(['3Opened', '3Today', '3Links']);
  expect((await texts('.week .value')).at(-1)).toBe('3');
  const hours = await page.locator('#page .hours > div').evaluateAll((all) => all.map((column) => Number(column.title.split(': ')[1])));
  expect(hours).toHaveLength(24);
  expect(hours.reduce((a, b) => a + b)).toBe(3);
  const opened = page.locator('#page .ranking').first();
  expect(await opened.locator('.name').allTextContents()).toEqual(['a', 'b']);
  expect(await opened.locator('.value').allTextContents()).toEqual(['2', '1']);
  await expect(page.locator('#page')).toContainText('Never openedcLinks per website');

  await page.evaluate(() => {
    localStorage.linkboard = JSON.stringify(JSON.parse(localStorage.linkboard).links.slice(1));
  });
  await page.reload();
  await openLink('b');
  const saved = await page.evaluate(() => JSON.parse(localStorage['linkboard-opens']));
  expect(Object.keys(saved.urls)).toEqual(['https://b.test/']);
  expect(saved.total).toBe(4);
});

test('statistics from before hours and totals were counted still show', async ({ page }) => {
  await open(page, ['a']);
  await page.evaluate(() => {
    localStorage['linkboard-opens'] = JSON.stringify({ since: '2026-01-01', urls: { 'https://a.test/': 5 }, days: {} });
  });
  await page.goto('/#statistics');
  await page.reload();
  await expect(page.locator('#page .badge').first()).toHaveText('5Opened');
  await expect(page.locator('#page')).toContainText('This chart starts with the next link you open.');
});

test('every page opens, also by address', async ({ page }) => {
  await open(page, ['a']);
  for (const [name, content] of [['Help', 'Arrow keys'], ['Tutorials', 'Add your first link'], ['Privacy', 'no analytics'], ['About', 'Version dev']]) {
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name }).click();
    await expect(page.locator('#page-body')).toContainText(content);
    await expect(page.locator('#page-body')).not.toContainText('**');
    if (name !== 'About') await page.locator('#page').getByRole('button', { name: 'Close' }).click();
  }
  for (const [button, content] of [['Google Sans', 'SIL OPEN FONT LICENSE'], ['Material', 'Apache License'], ['Capacitor', 'Drifty Co']]) {
    await page.goto('/#about');
    await page.reload();
    await page.getByRole('button', { name: button }).click();
    await expect(page.locator('#page-body')).toContainText(content);
  }
});

test('website icons can be turned off', async ({ page }) => {
  await open(page, ['a']);
  await openSetup(page);
  await page.locator('#site-icons').getByRole('radio', { name: 'off' }).check();
  const asked = [];
  page.on('request', (request) => request.url().includes('.test') && asked.push(request.url()));
  await page.reload();
  await expect(page.locator('#board .letter')).toHaveText('A');
  expect(asked).toEqual([]);
});

test('the service worker caches every file of the app', async () => {
  const source = await readFile('app/sw.js', 'utf8');
  const cached = [...source.match(/SHELL = \[([^\]]+)/)[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  const files = (await readdir('app', { recursive: true })).filter((name) => /\.\w+$/.test(name));
  expect(cached.map((name) => (name === './' ? 'index.html' : name)).sort()).toEqual(
    files.map((name) => name.replaceAll('\\', '/')).filter((name) => !['auth.html', 'sw.js'].includes(name)).sort(),
  );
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
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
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

test('the Android app shares exports, closes sheets with the back button and has no cloud', async ({ page }) => {
  await page.addInitScript(() => {
    window.calls = [];
    const call = (name, result) => async (options) => (calls.push([name, options]), result);
    window.Capacitor = {
      Plugins: {
        Filesystem: { writeFile: call('write', { uri: 'file:///cache/linkboard.json' }) },
        Share: { share: call('share') },
        App: { addListener: (_, listener) => (window.back = listener), minimizeApp: call('minimize') },
      },
    };
  });
  await open(page, ['a']);
  await page.getByRole('button', { name: 'Files and backup' }).click();
  await expect(page.locator('#clouds')).toContainText('Only in the web version');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  await expect.poll(() => page.evaluate(() => calls.map(([name]) => name))).toEqual(['write', 'share']);
  expect(await page.evaluate(() => [calls[0][1].path, JSON.parse(calls[0][1].data).links.length, calls[1][1].files[0]])).toEqual([
    'linkboard.json',
    1,
    'file:///cache/linkboard.json',
  ]);
  await page.evaluate(() => back());
  await expect(page.locator('#files')).toBeHidden();
  await page.evaluate(() => back());
  expect(await page.evaluate(() => calls.at(-1)[0])).toBe('minimize');
});

test('deleting everything leaves no website icon behind, not even a late one', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  const png = { contentType: 'image/png', body: await readFile('app/icon-192.png') };
  let release;
  const late = new Promise((resolve) => (release = resolve));
  let answered;
  const done = new Promise((resolve) => (answered = resolve));
  await context.route('**/apple-touch-icon.png', async (route) => {
    if (route.request().url().includes('late')) await late;
    await route.fulfill(png).catch(() => {});
    if (route.request().url().includes('late')) answered();
  });
  const page = await context.newPage();
  const cachedIcons = () =>
    page.evaluate(async () => {
      const found = [];
      for (const name of await caches.keys()) {
        for (const { url } of await (await caches.open(name)).keys()) if (url.includes('touch-icon')) found.push(url);
      }
      return found;
    });
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The first website is the one that hosts Linkboard itself.
  await page.evaluate((links) => (localStorage.linkboard = JSON.stringify({ links })), [{ url: page.url(), name: 'own' }, site('late')]);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(cachedIcons).toEqual(['http://localhost:4173/apple-touch-icon.png']);

  await page.getByRole('button', { name: 'Files and backup' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await page.locator('#clear').getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByRole('heading', { name: 'Set up your board' })).toBeVisible();
  release();
  await done;
  await page.waitForTimeout(500);
  expect(await cachedIcons()).toEqual([]);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Set up your board' })).toBeVisible();
  await context.close();
});

test('deleting everything also stops undo in other tabs', async ({ page, context }) => {
  await open(page, ['a', 'b']);
  const other = await context.newPage();
  await other.goto('/');
  await other.getByRole('button', { name: 'Edit', exact: true }).click();
  await other.getByRole('button', { name: 'Remove a' }).click();
  await other.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(other.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.getByRole('button', { name: 'Files and backup' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await page.locator('#clear').getByRole('button', { name: 'Delete everything' }).click();
  await expect(other.getByRole('heading', { name: 'Set up your board' })).toBeVisible();
  await expect(snack(other)).toHaveCount(0);
});

test('a slow page does not replace the one opened after it', async ({ page }) => {
  await open(page, ['a']);
  let release;
  const late = new Promise((resolve) => (release = resolve));
  await page.route('**/help.md', async (route) => {
    await late;
    await route.continue();
  });
  const choose = async (name) => {
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name }).click();
  };
  await choose('Help');
  await choose('Statistics');
  await expect(page.locator('#page-title')).toHaveText('Statistics');
  const help = page.waitForResponse('**/help.md');
  release();
  await (await help).finished();
  await page.waitForTimeout(200);
  await expect(page.locator('#page-title')).toHaveText('Statistics');
});

test('a failed import during setup closes the sheet that would hide the message', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#look')).toBeVisible();
  await importFile(page, 'broken.json', '{');
  await expect(snack(page)).toContainText('Could not read broken.json');
  await expect(page.locator('#look')).toBeHidden();
});

test('a change in another tab is not lost by undo, delete, edit or a drag here', async ({ page, context }) => {
  await open(page, ['a', 'b', 'c']);
  const other = await context.newPage();
  await other.goto('/');
  await page.bringToFront();
  // Written the way another tab of Linkboard would write it.
  const addElsewhere = async (name) => {
    await other.evaluate((link) => {
      const { links } = JSON.parse(localStorage.linkboard);
      localStorage.linkboard = JSON.stringify({ links: [...links, link] });
    }, site(name));
    await expect(page.locator('#board .label').last()).toHaveText(name);
  };
  const press = (name) => page.getByRole('button', { name, exact: true }).click();
  await press('Edit');
  await press('Remove a');
  await press('Delete');
  await expect(snack(page)).toContainText('Removed a');
  await addElsewhere('d');
  await expect(snack(page)).toHaveCount(0);

  await press('Remove b');
  await addElsewhere('e');
  await press('Delete');
  expect(await names(page)).toEqual(['c', 'd', 'e']);

  await page.getByRole('button', { name: /^Edit c\./ }).click();
  await addElsewhere('f');
  await page.getByLabel('Name').fill('C');
  await press('Save');
  expect(await names(page)).toEqual(['C', 'd', 'e', 'f']);

  const [from, to] = [await page.locator('#board li').nth(0).boundingBox(), await page.locator('#board li').nth(2).boundingBox()];
  await page.mouse.move(from.x + 60, from.y + 60);
  await page.mouse.down();
  await page.mouse.move(to.x + 50, to.y + 50, { steps: 12 });
  await expect(page.locator('.ghost')).toBeVisible();
  await addElsewhere('g');
  await page.mouse.up();
  await expect(page.locator('.ghost')).toHaveCount(0);
  expect(await names(page)).toEqual(['C', 'd', 'e', 'f', 'g']);
});

test('a failed export before deleting everything says so', async ({ page }) => {
  await page.addInitScript(() => {
    const fail = async () => {
      throw new Error('disk full');
    };
    window.Capacitor = { Plugins: { Filesystem: { writeFile: fail }, App: { addListener() {} } } };
  });
  await open(page, ['a']);
  await page.getByRole('button', { name: 'Files and backup' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await page.getByRole('button', { name: 'Export JSON first' }).click();
  await expect(snack(page)).toContainText('The file could not be saved');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('copying the version says so when the browser has no clipboard', async ({ page }) => {
  // Browsers offer none on http addresses, such as the Docker image in a home network.
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await open(page, ['a']);
  await page.goto('/#about');
  await page.reload();
  await page.getByRole('button', { name: 'Copy version' }).click();
  await expect(page.getByRole('button', { name: /^Not copied/ })).toBeVisible();
});

test('a long board asks only the websites near the screen for icons', async ({ page }) => {
  const asked = new Set();
  page.on('request', (request) => request.url().includes('.test') && asked.add(new URL(request.url()).hostname));
  await open(page, Array.from({ length: 1000 }, (_, i) => `s${i}`));
  await page.waitForLoadState('networkidle');
  expect(asked.size).toBeGreaterThan(0);
  expect(asked.size).toBeLessThan(500);
});
