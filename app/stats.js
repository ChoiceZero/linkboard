import { el } from './dom.js';

const KEY = 'linkboard-opens';

// Swedish dates are written 2026-12-31, in local time. toISOString would use UTC and shift evenings.
const day = (daysAgo = 0) => {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return date.toLocaleDateString('sv');
};
const lastWeek = () => Array.from({ length: 7 }, (_, i) => day(6 - i));

const sum = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);

function read() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(KEY));
  } catch {
    // Unreadable counts start again from zero.
  }
  const { since = null, urls = {}, days = {}, hours = Array(24).fill(0) } = saved ?? {};
  // Earlier versions saved no total. Removed links are missing from urls, so days can add up to more.
  return { since, urls, days, hours, total: saved?.total ?? Math.max(sum(urls), sum(days)) };
}

export function recordOpen(url, links) {
  const { since, urls, days, hours, total } = read();
  urls[url] = (urls[url] ?? 0) + 1;
  days[day()] = (days[day()] ?? 0) + 1;
  hours[new Date().getHours()]++;
  // Links that left the board and days older than a week are forgotten here.
  const known = new Set(links.map((link) => link.url));
  const keep = (counts, wanted) => Object.fromEntries(Object.entries(counts).filter(([key]) => wanted(key)));
  const week = lastWeek();
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        since: since ?? day(),
        total: total + 1,
        urls: keep(urls, (u) => known.has(u)),
        days: keep(days, (d) => week.includes(d)),
        hours,
      }),
    );
  } catch {
    // Storage is full. Opening the link matters more than counting it.
  }
}

const heading = (textContent) => el('h3', { className: 'stat-heading', textContent });
const text = (textContent) => el('p', { textContent });
const local = (date, options) => new Date(`${date}T12:00`).toLocaleDateString('en-GB', options);

const badge = (shape, color, value, label) =>
  el(
    'div',
    { className: 'badge', data: { shape, color } },
    el('strong', { textContent: value.toLocaleString('en-GB', { notation: 'compact' }) }),
    el('span', { textContent: label }),
  );

function columns(className, items) {
  const most = Math.max(1, ...items.map(({ value }) => value));
  return el(
    'div',
    { className: `columns ${className}` },
    ...items.map(({ name, tick, value }) => {
      const column = el(
        'div',
        { title: `${name}: ${value}` },
        el('span', { className: 'value', textContent: value || '' }),
        el('span', { className: value ? 'column' : 'column none', style: `--share: ${value / most}` }),
        el('span', { className: 'tick', textContent: tick }),
      );
      column.role = 'img';
      column.ariaLabel = column.title;
      return column;
    }),
  );
}

function ranking(rows) {
  const most = Math.max(...rows.map(({ value }) => value));
  return el(
    'ol',
    { className: 'ranking' },
    ...rows.map(({ icon, name, value }) =>
      el(
        'li',
        {},
        icon,
        el('span', { className: 'name', textContent: name }),
        el('span', { className: 'track' }, el('span', { style: `width: ${(value / most) * 100}%` })),
        el('span', { className: 'value', textContent: value.toLocaleString('en-GB') }),
      ),
    ),
  );
}

/** `face` draws the icon of a link, as on the board. */
export function statistics(links, face) {
  if (!links.length) return [text('Nothing to count yet. Add a link and open it, then come back.')];
  const { since, urls, days, hours, total } = read();
  const sites = Object.entries(Object.groupBy(links, (link) => new URL(link.url).hostname.replace(/^www\./, '')))
    .map(([name, group]) => ({ icon: face(group[0]), name, value: group.length }))
    .sort((a, b) => b.value - a.value);
  const nodes = [
    el(
      'div',
      { className: 'badges' },
      badge('cookie9', 'sun', total, 'Opened'),
      badge('sunny', 'ink', days[day()] ?? 0, 'Today'),
      badge('clover', 'leaf', links.length, links.length === 1 ? 'Link' : 'Links'),
    ),
  ];
  if (since) {
    const opened = links.filter((link) => urls[link.url]).sort((a, b) => urls[b.url] - urls[a.url]);
    const never = links.filter((link) => !urls[link.url]);
    nodes.push(
      heading('Last 7 days'),
      columns('week', lastWeek().map((date) => ({
        name: local(date, { weekday: 'long' }),
        tick: local(date, { weekday: 'narrow' }),
        value: days[date] ?? 0,
      }))),
      heading('By hour of day'),
      // Earlier versions did not count hours.
      hours.some(Boolean)
        ? columns('hours', hours.map((value, hour) => {
            const tick = String(hour).padStart(2, '0');
            return { name: `${tick}:00 to ${tick}:59`, tick: hour % 6 ? '' : tick, value };
          }))
        : text('This chart starts with the next link you open.'),
      heading('Most opened'),
      opened.length
        ? ranking(opened.slice(0, 10).map((link) => ({ icon: face(link), name: link.name, value: urls[link.url] })))
        : text('None of the links on the board yet.'),
      heading('Never opened'),
      text(
        never.length
          ? never.slice(0, 10).map((link) => link.name).join(', ') + (never.length > 10 ? `, and ${never.length - 10} more` : '')
          : 'You have opened every link at least once.',
      ),
    );
  }
  return [
    ...nodes,
    heading('Links per website'),
    ranking(sites.slice(0, 5)),
    text(
      since
        ? `Openings are counted on this device since ${local(since, { dateStyle: 'long' })}.`
        : 'Counting starts with the next link you open, and stays on this device.',
    ),
  ];
}
