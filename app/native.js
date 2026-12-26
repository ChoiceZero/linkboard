// The desktop app (Electron, app://) and the Android app (Capacitor) wrap these same files.
const plugins = window.Capacitor?.Plugins;
export const NATIVE = location.protocol === 'app:' || Boolean(plugins);

export async function saveFile(name, type, text) {
  if (plugins) {
    // Android's web view cannot download, so hand the file to the share sheet, which can also save it.
    const { uri } = await plugins.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
    await plugins.Share.share({ files: [uri] }).catch((error) => {
      if (!/cancel/i.test(error.message)) throw error;
    });
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Android's back button closes the open sheet first, and only then leaves the app. */
export function handleBackButton() {
  plugins?.App.addListener('backButton', () => {
    const open = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (open) open.close();
    else plugins.App.minimizeApp();
  });
}
