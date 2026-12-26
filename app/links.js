import { ICONS } from './icons.js';
import { SHAPES } from './shapes.js';

export const COLORS = ['sky', 'sun', 'orchid', 'leaf', 'coral', 'ink'];
// "site" shows the website's own icon, "letter" the first letter of the name.
export const ICON_NAMES = ['site', 'letter', ...Object.keys(ICONS)];

// Links come from files anyone can write, so only http(s) gets through: a stored
// javascript: link would run inside the app.
export function cleanUrl(input) {
  const text = String(input ?? '').trim();
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:(?!\d)/i.test(text) ? text : `https://${text}`);
    // Chrome turns "two words" into the host two%20words instead of rejecting it.
    return /^https?:$/.test(url.protocol) && !url.hostname.includes('%') ? url.href : null;
  } catch {
    return null;
  }
}

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

export function cleanLink(raw, position = 0) {
  const url = cleanUrl(raw?.url);
  if (!url) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  return {
    url,
    name: name || new URL(url).hostname.replace(/^www\./, ''),
    shape: pick(raw.shape, SHAPES, SHAPES[position % SHAPES.length]),
    color: pick(raw.color, COLORS, COLORS[position % COLORS.length]),
    icon: pick(raw.icon, ICON_NAMES, 'site'),
  };
}

const FORMAT = 1;

/** Reads a Linkboard JSON file or a bookmarks HTML file. Throws if it is neither. */
export function parseFile(text, offset = 0) {
  let raw;
  if (text.trimStart().startsWith('<')) {
    const anchors = new DOMParser().parseFromString(text, 'text/html').querySelectorAll('a[href]');
    raw = [...anchors].map((a) => ({ url: a.getAttribute('href'), name: a.textContent }));
  } else {
    const data = JSON.parse(text);
    if (data?.formatVersion > FORMAT) {
      throw Object.assign(new Error('a newer version of Linkboard made this file. Update Linkboard first'), { newer: true });
    }
    raw = Array.isArray(data) ? data : data?.links;
    if (!Array.isArray(raw)) throw new Error('No list of links in this file');
  }
  const links = raw.map((item, i) => cleanLink(item, offset + i)).filter(Boolean);
  return { links, skipped: raw.length - links.length };
}

export const toJson = (links) =>
  JSON.stringify({ app: 'Linkboard', formatVersion: FORMAT, exportedAt: new Date().toISOString(), links }, null, 2);

const escape = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The Netscape bookmark format, which Chrome, Edge, Firefox, Safari, Brave and Opera all import. */
export const toBookmarks = (links) => `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3>Linkboard</H3>
    <DL><p>
${links.map((link) => `        <DT><A HREF="${escape(link.url)}">${escape(link.name)}</A>`).join('\n')}
    </DL><p>
</DL><p>
`;
