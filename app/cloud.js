import { GOOGLE_CLIENT_ID, MICROSOFT_CLIENT_ID } from './config.js';

const FILE = 'linkboard-backup.json';
const JSON_TYPE = { 'Content-Type': 'application/json' };

async function call(url, token, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw Object.assign(new Error(`the server answered ${response.status}`), { status: response.status });
  }
  return response;
}

// Tokens stay in memory only, so nothing that can reach the user's drive is written to disk.
function remember(signIn) {
  let token;
  let expires = 0;
  return async () => {
    if (Date.now() > expires) {
      const reply = await signIn();
      token = reply.access_token;
      expires = Date.now() + (reply.expires_in - 60) * 1000;
    }
    return token;
  };
}

const googleToken = remember(async () => {
  if (!window.google?.accounts) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Google sign-in could not load'));
      document.head.append(script);
    });
  }
  return new Promise((resolve, reject) => {
    google.accounts.oauth2
      .initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: (reply) => (reply.access_token ? resolve(reply) : reject(new Error('sign-in was refused'))),
        error_callback: (error) =>
          reject(new Error(error.type === 'popup_closed' ? 'sign-in was closed' : 'the sign-in window was blocked')),
      })
      .requestAccessToken();
  });
});

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

const microsoftToken = remember(async () => {
  const endpoint = 'https://login.microsoftonline.com/common/oauth2/v2.0';
  const verifier = random();
  const state = random();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const common = { client_id: MICROSOFT_CLIENT_ID, redirect_uri: new URL('auth.html', location.href).href };
  const query = new URLSearchParams({
    ...common,
    response_type: 'code',
    scope: 'Files.ReadWrite.AppFolder',
    state,
    code_challenge: base64url(new Uint8Array(digest)),
    code_challenge_method: 'S256',
  });
  // auth.html answers over a BroadcastChannel because sign-in pages can cut window.opener.
  const channel = new BroadcastChannel('linkboard-auth');
  const answer = new Promise((resolve) => {
    channel.onmessage = ({ data }) => {
      const params = new URLSearchParams(data);
      if (params.get('state') === state) resolve(params);
    };
  });
  try {
    if (!window.open(`${endpoint}/authorize?${query}`, '_blank', 'popup,width=480,height=640')) {
      throw new Error('the sign-in window was blocked');
    }
    const params = await answer;
    if (!params.get('code')) throw new Error('sign-in was refused');
    const response = await fetch(`${endpoint}/token`, {
      method: 'POST',
      body: new URLSearchParams({
        ...common,
        grant_type: 'authorization_code',
        code: params.get('code'),
        code_verifier: verifier,
      }),
    });
    if (!response.ok) throw new Error('sign-in did not finish');
    return await response.json();
  } finally {
    channel.close();
  }
});

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const APP_FOLDER = `https://graph.microsoft.com/v1.0/me/drive/special/approot:/${FILE}`;

async function findInDrive(token) {
  const query = new URLSearchParams({
    q: `name='${FILE}' and trashed=false`,
    orderBy: 'modifiedTime desc',
    fields: 'files(id)',
  });
  const { files } = await (await call(`${DRIVE}?${query}`, token)).json();
  return files[0]?.id;
}

/** `load` resolves to the backup's text, or null when there is no backup yet. */
export const PROVIDERS = {
  google: {
    name: 'Google Drive',
    ready: Boolean(GOOGLE_CLIENT_ID),
    async save(text) {
      const token = await googleToken();
      let id = await findInDrive(token);
      if (!id) {
        const body = JSON.stringify({ name: FILE, mimeType: 'application/json' });
        ({ id } = await (await call(DRIVE, token, { method: 'POST', headers: JSON_TYPE, body })).json());
      }
      await call(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, token, {
        method: 'PATCH',
        headers: JSON_TYPE,
        body: text,
      });
    },
    async load() {
      const token = await googleToken();
      const id = await findInDrive(token);
      return id ? (await call(`${DRIVE}/${id}?alt=media`, token)).text() : null;
    },
  },
  microsoft: {
    name: 'OneDrive',
    ready: Boolean(MICROSOFT_CLIENT_ID),
    async save(text) {
      const token = await microsoftToken();
      await call(`${APP_FOLDER}:/content`, token, { method: 'PUT', headers: JSON_TYPE, body: text });
    },
    async load() {
      const token = await microsoftToken();
      try {
        const item = await (await call(APP_FOLDER, token)).json();
        // Browsers block the redirect that /content answers with, so fetch the signed URL directly.
        const response = await fetch(item['@microsoft.graph.downloadUrl']);
        if (!response.ok) throw new Error(`the server answered ${response.status}`);
        return await response.text();
      } catch (error) {
        if (error.status === 404) return null;
        throw error;
      }
    },
  },
};
