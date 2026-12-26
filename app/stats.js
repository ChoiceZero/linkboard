import { el } from './dom.js';

const KEY = 'linkboard-opens';

// Swedish dates are written 2026-12-31, in local time. toISOString would use UTC and shift evenings.
const day = (daysAgo = 0) => {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return date.toLocaleDateString('sv');
};
const lastWeek = () => Array.from({ length: 7 }, (_, i) => day(6 - i));

function read() {
  try {
    const { since, urls, days } = JSON.parse(localStorage.getItem(KEY));
    return { since, urls: { ...urls }, days: { ...days } };
  } catch {
    return { since: null, urls: {}, days: {} };
  }
}

export function recordOpen(url, links) {
  const { since, urls, days } = read();
  urls[url] = (urls[url] ?? 0) + 1;
  days[day()] = (days[day()] ?? 0) + 1;
  // Links that left the board and days older than a week are forgotten here.
  const known = new Set(links.map((link) => link.url));
  const keep = (counts, wanted) => Object.fromEntries(Object.entries(counts).filter(([key]) => wanted(key)));
  const week = lastWeek();
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ since: since ?? day(), urls: keep(urls, (u) => known.has(u)), days: keep(days, (d) => week.includes(d)) }),
    );
  } catch {
    // Storage is full. Opening the link matters more than counting it.
  }
}

function bars(rows) {
  const most = Math.max(1, ...rows.map(([, value]) => value));
  return el(
    'table',
    { className: 'bars' },
    el(
      'tbody',
      {},
      ...rows.map(([label, value]) =>
        el(
          'tr',
          {},
          el('th', { scope: 'row', textContent: label }),
          el('td', {}, el('div', { className: 'bar', style: `width: ${(value / most) * 100}%` })),
          el('td', { textContent: value.toLocaleString('en-GB') }),
        ),
      ),
    ),
  );
}

const heading = (textContent) => el('h3', { textContent });
const text = (textContent) => el('p', { textContent });
const local = (date, options) => new Date(`${date}T12:00`).toLocaleDateString('en-GB', options);

export function statistics(links) {
  if (!links.length) return [text('Nothing to count yet. Add a link and open it, then come back.')];
  const { since, urls, days } = read();
  const sites = Object.entries(Object.groupBy(links, (link) => new URL(link.url).hostname.replace(/^www\./, '')))
    .map(([site, group]) => [site, group.length])
    .sort((a, b) => b[1] - a[1]);
  const nodes = [
    text(`Your board has ${links.length} ${links.length === 1 ? 'link' : 'links'} from ${sites.length} ${sites.length === 1 ? 'website' : 'websites'}.`),
  ];
  if (since) {
    const opened = links.filter((link) => urls[link.url]).sort((a, b) => urls[b.url] - urls[a.url]);
    const never = links.filter((link) => !urls[link.url]);
    nodes.push(
      text(`Openings are counted on this device since ${local(since, { dateStyle: 'long' })}.`),
      heading('Opened in the last 7 days'),
      bars(lastWeek().map((date) => [local(date, { weekday: 'long' }), days[date] ?? 0])),
      heading('Most opened'),
      opened.length ? bars(opened.slice(0, 5).map((link) => [link.name, urls[link.url]])) : text('None of the links on the board yet.'),
      heading('Never opened'),
      text(
        never.length
          ? never.slice(0, 10).map((link) => link.name).join(', ') + (never.length > 10 ? `, and ${never.length - 10} more` : '')
          : 'You have opened every link at least once.',
      ),
    );
  } else {
    nodes.push(text('Counting starts with the next link you open, and stays on this device.'));
  }
  return [...nodes, heading('Links per website'), bars(sites.slice(0, 5))];
}
