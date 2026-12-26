<img src="assets/icon.svg" width="64" height="64" alt="">

# Linkboard

Your links as a board of Material 3 Expressive shapes, one tap away. Linkboard is a web app you can
install on Android, iOS and desktop. It opens from its cache, also offline, and keeps your links in the browser.

- Add, edit, remove and drag links. Pick a shape, color and icon for each one.
- Choose the grid size, and mixed colors or a theme built from one hue.
- Import and export JSON, or the bookmarks HTML file that Chrome, Edge, Firefox, Safari, Brave and Opera use.
- Back up to Google Drive or OneDrive.

## Run it

There is no build step.

```sh
npm start        # http://localhost:4173
npm ci && npm test   # browser tests, needs Google Chrome
```

The cached version is shown first, so a code change appears on the second reload.

## JSON format

Only `url` is required, and only `http` and `https` links are accepted.

```json
{
  "links": [
    { "url": "https://github.com", "name": "GitHub", "shape": "cookie9", "color": "sky", "icon": "code" }
  ]
}
```

- `shape`: a name from `RADII` in `app/shapes.js`
- `color`: `sky`, `sun`, `orchid`, `leaf`, `coral` or `ink`. In a theme these show as primary, soft primary,
  secondary, soft secondary, tertiary and soft tertiary, in the order sky, sun, orchid, leaf, coral, ink
- `icon`: `site` (the website's own icon), `letter`, or a name from `app/icons.js`

## Put it online

The CI workflow tests every push and pull request. To publish the `app` folder to GitHub Pages:

1. In the repository settings, open Pages and set the source to GitHub Actions.
2. Open Actions, choose CI, and select Run workflow on `main`.

Any other static host with HTTPS works too: upload the `app` folder.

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
