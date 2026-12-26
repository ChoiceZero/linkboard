import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow, Menu, app, net, protocol, shell } from 'electron';

const ROOT = path.join(import.meta.dirname, '..', 'app');
const HOME = 'app://linkboard/';

// A scheme of its own gives the app a stable origin, so links survive updates and moves of the app.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
// Websites that are asked for their icon should not learn which app asked.
app.userAgentFallback = app.userAgentFallback.replace(/ (linkboard|electron)\/\S+/gi, '');

function serve(request) {
  const { pathname } = new URL(request.url);
  const file = path.join(ROOT, decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(ROOT + path.sep)) return new Response(null, { status: 404 });
  return net.fetch(pathToFileURL(file).href);
}

let window;
function createWindow() {
  window = new BrowserWindow({ width: 1100, height: 760, minWidth: 360, minHeight: 480, show: false });
  window.once('ready-to-show', () => window.show());
  const { webContents } = window;
  webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (event) => {
    if (!event.url.startsWith(HOME)) event.preventDefault();
  });
  webContents.session.setPermissionRequestHandler((_, permission, answer) =>
    answer(permission === 'clipboard-sanitized-write'),
  );
  window.loadURL(HOME);
}

// Two copies at once would fight over the same storage.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    protocol.handle('app', serve);
    // macOS needs its menu for copy and paste, elsewhere the shortcuts work without one.
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    createWindow();
  });
} else {
  app.quit();
}
