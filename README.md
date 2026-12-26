<img src="assets/icon.svg" width="64" height="64" alt="">

# Linkboard

Your links as a board of Material 3 Expressive shapes, one tap away. Linkboard runs in the browser, where you can
install it on any device, and as an app for Windows, macOS, Linux and Android. It works offline and keeps your
links on your device.

- Add, edit, remove and drag links. Pick a shape, color and icon for each one.
- Choose the grid size, and mixed colors or a theme built from one hue.
- Import and export JSON, or the bookmarks HTML file that Chrome, Edge, Firefox, Safari, Brave and Opera use.
- Back up to Google Drive or OneDrive (web version only).
- See which links you open most, and which never. The counts stay on your device.

The app explains itself under Menu: help, tutorials and the [privacy page](app/docs/privacy.md).

## Download

Each release on the Releases page has these files. `x64` fits most PCs, `arm64` fits Apple Silicon Macs, ARM laptops
and the Raspberry Pi. Some Linux formats say `amd64` or `x86_64` for `x64`, and `aarch64` for `arm64`.

| System | File |
|---|---|
| Windows | `win-<arch>-setup.exe` to install, `win-<arch>.zip` to run without installing |
| macOS | `mac-<arch>.dmg` or `.zip` |
| Debian, Ubuntu | `.deb`, install with `sudo apt install ./<file>.deb` |
| Fedora | `.rpm`, install with `sudo dnf install ./<file>.rpm` |
| openSUSE | `.rpm`, install with `sudo zypper install --allow-unsigned-rpm ./<file>.rpm` |
| Other Linux | `.AppImage` or `.tar.gz` |
| Android 8 or newer | `android.apk` |
| Your own web server | `web.zip`, or the Docker image below |

The Windows and macOS apps are not signed with a paid certificate, so both systems warn the first time. On Windows
choose More info, then Run anyway. On macOS open System Settings, Privacy & Security, and choose Open Anyway.

```sh
docker run -p 8080:80 ghcr.io/choicezero/linkboard   # http://localhost:8080
```

## Run it

The web version has no build step. The desktop app (Electron) and the Android app (Capacitor) wrap the same `app` folder.

```sh
npm start                 # web version on http://localhost:4173
npm ci
npm test                  # needs Google Chrome
npm run desktop           # desktop app
npm run build:desktop     # packages for this system, in dist/
npm run build:android     # unsigned APK, needs Java 21 and ANDROID_HOME
```

The cached version is shown first, so a code change appears on the second reload.

## JSON format

Only `url` is required, and only `http` and `https` links are accepted.

```json
{
  "formatVersion": 1,
  "links": [
    { "url": "https://github.com", "name": "GitHub", "shape": "cookie9", "color": "sky", "icon": "code" }
  ]
}
```

- `shape`: a name from `RADII` in `app/shapes.js`
- `color`: `sky`, `sun`, `orchid`, `leaf`, `coral` or `ink`. In a theme these show as primary, soft primary,
  secondary, soft secondary, tertiary and soft tertiary, in the order sky, sun, orchid, leaf, coral, ink
- `icon`: `site` (the website's own icon), `letter`, or a name from `app/icons.js`

## Release

Both workflows are started by hand and only run on `main`: open Actions, choose **Release** or **Prerelease**, then Run workflow. They test
the app, build every package, push the Docker image and publish a GitHub release. Versions come from the git tags:
`0.0.1`, `0.0.2`, and `0.0.2-beta.1` for prereleases. Notes list the pull requests merged since the last one.

A stable release also publishes the web version to GitHub Pages. For that, set the source to GitHub Actions under
Settings, Pages. Private repositories need a paid GitHub plan for Pages. Without it, only that last step fails. Any
other static host with HTTPS works too: upload the `app` folder.

The APK is signed with the repository secrets `ANDROID_KEYSTORE` (a PKCS12 keystore as base64) and
`ANDROID_KEY_PASSWORD`. Android only accepts updates signed with the same key, so never replace it.

## Turn on cloud backup

Each service needs a client ID, which is public and goes in `app/config.js`. Linkboard can only reach
the backup file it creates, not the rest of the drive.

**Google Drive**

1. In [Google Cloud Console](https://console.cloud.google.com), create a project and enable the Google Drive API.
2. Set up the OAuth consent screen with the scope `https://www.googleapis.com/auth/drive.file`.
   While it is in testing, add yourself as a test user.
3. Create an OAuth client ID of type Web application. Add your site's origin, such as
   `https://name.github.io`, and `http://localhost:4173` to the authorized JavaScript origins.

**OneDrive**

1. In [Microsoft Entra](https://entra.microsoft.com), register an application that accepts personal
   and organizational accounts.
2. Add a redirect URI of type Single-page application: your site's address followed by `auth.html`, such as
   `https://name.github.io/linkboard/auth.html`. Add `http://localhost:4173/auth.html` for local use.
3. Under API permissions, add the delegated Microsoft Graph permission `Files.ReadWrite.AppFolder`.

## Credits

Icons: Material Symbols (Apache License 2.0). Typeface: Google Sans Flex (SIL Open Font License 1.1).
