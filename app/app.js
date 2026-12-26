import { PROVIDERS } from './cloud.js';
import { ICONS, UI_ICONS } from './icons.js';
import { COLORS, ICON_NAMES, cleanLink, cleanUrl, parseFile, toBookmarks, toJson } from './links.js';
import { SHAPES, installShapes } from './shapes.js';

const KEY = 'linkboard';
const $ = (selector) => document.querySelector(selector);
const board = $('#board');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function el(tag, props = {}, ...children) {
  const { data, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  Object.assign(node.dataset, data);
  node.append(...children);
  return node;
}

function svg(path) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  node.setAttribute('viewBox', '0 -960 960 960');
  node.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute('d', path);
  node.append(shape);
  return node;
}

const count = (n) => `${n} ${n === 1 ? 'link' : 'links'}`;

// Links

let links = load();
let editing = false;

function load() {
  try {
    return parseFile(localStorage.getItem(KEY) ?? '[]').links;
  } catch {
    return [];
  }
}

function change(next, message) {
  const before = links;
  try {
    localStorage.setItem(KEY, toJson(next));
  } catch {
    snack('Not saved. This browser has no storage left for Linkboard.');
    return;
  }
  links = next;
  render();
  // An older undo would also throw away this change, so it goes away.
  if (message) snack(message, () => change(before));
  else $('#snack').classList.remove('open');
  // Asked on the first save because some browsers show a prompt for it.
  if (!before.length) navigator.storage?.persist?.();
}

addEventListener('storage', (event) => {
  applyLook();
  if (event.key !== KEY && event.key !== null) return;
  links = load();
  render();
});

// Board

function face(link) {
  const letter = () => el('span', { className: 'letter', textContent: [...link.name][0]?.toUpperCase() ?? '' });
  const shape = el('span', { className: 'shape', data: { shape: link.shape, color: link.color } });
  if (ICONS[link.icon]) {
    shape.append(svg(ICONS[link.icon]));
  } else if (link.icon === 'letter' || !link.url) {
    shape.append(letter());
  } else {
    // Ask the site itself, not an icon service, so no third party learns what is on the board.
    const sources = ['/apple-touch-icon.png', '/favicon.ico'].map((path) => new URL(path, link.url).href);
    const img = el('img', { alt: '', draggable: false, referrerPolicy: 'no-referrer' });
    img.onerror = () => (sources.length ? (img.src = sources.shift()) : img.replaceWith(letter()));
    img.src = sources.shift();
    shape.append(img);
  }
  return shape;
}

function tile(link) {
  const label = el('span', { className: 'label', textContent: link.name });
  const content = [face(link), label];
  if (!editing) {
    return el('li', {}, el('a', { href: link.url, target: '_blank', rel: 'noopener noreferrer' }, ...content));
  }
  const open = el('button', { onclick: () => dropped || openEditor(link) }, ...content);
  open.setAttribute('aria-label', `Edit ${link.name}. Arrow keys move it.`);
  open.onkeydown = (event) => moveWithKeys(event, link);
  const remove = el('button', { className: 'remove', onclick: () => removeLink(link) }, svg(UI_ICONS.close));
  remove.setAttribute('aria-label', `Remove ${link.name}`);
  return Object.assign(el('li', {}, open, remove), { link });
}

function render() {
  board.replaceChildren(...links.map(tile));
  board.classList.toggle('editing', editing);
  $('#empty').hidden = links.length > 0;
  $('#title').textContent = editing ? 'Drag to move, tap to edit' : 'Linkboard';
  const edit = $('#edit');
  edit.replaceChildren(svg(editing ? UI_ICONS.check : UI_ICONS.edit), editing ? 'Done' : 'Edit');
  edit.setAttribute('aria-pressed', editing);
  edit.disabled = !links.length && !editing;
}

function setEditing(on) {
  editing = on;
  board.classList.remove('intro');
  render();
}

function removeLink(link) {
  change(links.filter((other) => other !== link), `Removed ${link.name}`);
}

// Moving tiles

function moveWithKeys(event, link) {
  const columns = getComputedStyle(board).gridTemplateColumns.split(' ').length;
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
  if (!step) return;
  event.preventDefault();
  const from = links.indexOf(link);
  const to = from + step;
  if (to < 0 || to >= links.length) return;
  change(links.toSpliced(from, 1).toSpliced(to, 0, link));
  board.children[to].firstChild.focus();
  snack(`${link.name} is now ${to + 1} of ${links.length}`);
}

let press = null; // pointer is down, not dragging yet
let drag = null;
let dropped = false; // swallows the click that follows a drop

board.addEventListener('pointerdown', (event) => {
  const item = event.target.closest('li');
  if (!editing || !item || event.button || press || drag || event.target.closest('.remove')) return;
  const { pointerId, pointerType, clientX: x, clientY: y } = event;
  press = { item, pointerId, x, y, touch: pointerType === 'touch' };
  // A finger has to rest first, otherwise the board could not be scrolled while editing.
  if (press.touch) press.timer = setTimeout(lift, 220);
});

function lift() {
  const { item, pointerId, x, y } = press;
  const box = item.getBoundingClientRect();
  const ghost = item.cloneNode(true);
  ghost.className = 'ghost';
  ghost.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
  ghost.inert = true;
  board.after(ghost);
  item.classList.add('held');
  drag = { item, ghost, pointerId, startX: x, startY: y, x, y, order: [...board.children] };
  press = null;
  navigator.vibrate?.(10);
  requestAnimationFrame(follow);
}

function follow() {
  if (!drag) return;
  const { ghost, item, order, x, y } = drag;
  const edge = 90;
  if (y < edge) scrollBy(0, -8);
  if (y > innerHeight - edge) scrollBy(0, 8);
  ghost.style.translate = `${x - drag.startX}px ${y - drag.startY}px`;

  // Offsets ignore running animations, so tiles that slide past do not count as targets.
  const area = board.getBoundingClientRect();
  const [left, top] = [x - area.left, y - area.top];
  const to = order.findIndex(
    (t) =>
      left >= t.offsetLeft && left < t.offsetLeft + t.offsetWidth &&
      top >= t.offsetTop && top < t.offsetTop + t.offsetHeight,
  );
  const from = order.indexOf(item);
  if (to >= 0 && to !== from) {
    const before = order.map((t) => [t, t.offsetLeft, t.offsetTop]);
    order.splice(to, 0, order.splice(from, 1)[0]);
    order.forEach((t, i) => (t.style.order = i));
    if (!calm.matches) {
      for (const [t, oldLeft, oldTop] of before) {
        const [dx, dy] = [oldLeft - t.offsetLeft, oldTop - t.offsetTop];
        if (dx || dy) t.animate({ translate: [`${dx}px ${dy}px`, '0 0'] }, { duration: 300, easing: 'cubic-bezier(.2,1.2,.3,1)' });
      }
    }
  }
  requestAnimationFrame(follow);
}

addEventListener('pointermove', (event) => {
  if (drag?.pointerId === event.pointerId) {
    drag.x = event.clientX;
    drag.y = event.clientY;
  } else if (press?.pointerId === event.pointerId) {
    const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (distance < 6) return;
    if (press.touch) cancelPress();
    else lift();
  }
});

function cancelPress() {
  clearTimeout(press?.timer);
  press = null;
}

function drop(event) {
  if (press?.pointerId === event.pointerId) cancelPress();
  if (drag?.pointerId !== event.pointerId) return;
  const { ghost, order } = drag;
  drag = null;
  ghost.remove();
  dropped = true;
  setTimeout(() => (dropped = false));
  const next = order.map((item) => item.link);
  if (event.type === 'pointerup' && next.some((link, i) => link !== links[i])) change(next);
  else render();
}
addEventListener('pointerup', drop);
addEventListener('pointercancel', drop);
board.addEventListener('touchmove', (event) => drag && event.preventDefault(), { passive: false });
board.addEventListener('contextmenu', (event) => editing && event.preventDefault());

// Add and edit

const editor = $('#editor');
const form = editor.querySelector('form');
let current = null;

function choices(container, name, values, draw) {
  container.append(
    ...values.map((value) => {
      const input = el('input', { type: 'radio', name, value });
      const label = { site: 'Website icon', letter: 'First letter' }[value] ?? value.replaceAll('_', ' ');
      input.setAttribute('aria-label', label);
      return el('label', { title: label }, input, draw(value));
    }),
  );
}
choices($('#shapes'), 'shape', SHAPES, (shape) => el('span', { className: 'swatch', data: { shape } }));
choices($('#colors'), 'color', COLORS, (color) => el('span', { className: 'swatch', data: { shape: 'circle', color } }));
choices($('#icons'), 'icon', ICON_NAMES, (icon) =>
  ICONS[icon] ? svg(ICONS[icon]) : el('span', { className: 'word', textContent: icon === 'site' ? 'Website' : 'Letter' }),
);

const draft = () => Object.fromEntries(new FormData(form));

function preview() {
  const values = draft();
  const link = cleanLink(values);
  $('#preview').replaceChildren(face(link ?? { ...values, url: null }));
}

function openEditor(link) {
  current = link;
  const values = link ?? {
    url: '',
    name: '',
    shape: SHAPES[links.length % SHAPES.length],
    color: COLORS[links.length % COLORS.length],
    icon: 'site',
  };
  for (const [name, value] of Object.entries(values)) form.elements[name].value = value;
  $('#editor-title').textContent = link ? 'Edit link' : 'Add a link';
  $('#save').textContent = link ? 'Save' : 'Add link';
  $('#remove').hidden = !link;
  $('#url-error').textContent = '';
  form.elements.url.removeAttribute('aria-invalid');
  preview();
  editor.showModal();
  editor.scrollTop = 0;
  // Not when editing: on phones the keyboard would cover the shapes.
  if (!link) form.elements.url.focus();
}

// The website icon is fetched on "change", not on every letter typed into the address.
form.addEventListener('change', preview);
form.addEventListener('submit', (event) => {
  const values = draft();
  if (!cleanUrl(values.url)) {
    event.preventDefault();
    $('#url-error').textContent = 'Enter a web address, like example.com';
    form.elements.url.setAttribute('aria-invalid', 'true');
    form.elements.url.focus();
    return;
  }
  const link = cleanLink(values);
  // Another tab may have replaced the list meanwhile. Then the edited link is added, not lost.
  const at = links.indexOf(current);
  change(at < 0 ? [...links, link] : links.with(at, link));
});
$('#remove').onclick = () => {
  editor.close();
  removeLink(current);
};

// Appearance: kept per device, so it is not part of exports and backups

const LOOK = {
  size: ['medium', 'small', 'large'],
  theme: ['mixed', 'blue', 'teal', 'green', 'amber', 'rose', 'violet'],
};
// In a theme, the six tile colors turn into the roles of that theme, in the order of COLORS.
const ROLES = ['primary', 'soft primary', 'secondary', 'soft secondary', 'tertiary', 'soft tertiary'];
const look = $('#look form');

choices($('#sizes'), 'size', ['small', 'medium', 'large'], (size) =>
  el('span', { className: 'word', textContent: size[0].toUpperCase() + size.slice(1) }),
);
choices($('#themes'), 'theme', LOOK.theme, (theme) =>
  el('span', { className: 'swatch theme', data: { shape: 'circle', ...(theme !== 'mixed' && { theme }) } }),
);

function applyLook() {
  const root = document.documentElement;
  for (const [name, allowed] of Object.entries(LOOK)) {
    const saved = localStorage.getItem(`${KEY}-${name}`);
    const value = allowed.includes(saved) ? saved : allowed[0];
    look.elements[name].value = value;
    if (value === allowed[0]) delete root.dataset[name];
    else root.dataset[name] = value;
  }
  form.elements.color.forEach((input, i) => {
    const label = root.dataset.theme ? ROLES[i] : COLORS[i];
    input.setAttribute('aria-label', label);
    input.parentElement.title = label;
  });
  const { backgroundColor } = getComputedStyle(document.body);
  for (const meta of document.querySelectorAll('meta[name=theme-color]')) meta.content = backgroundColor;
}
look.addEventListener('change', ({ target }) => {
  localStorage.setItem(`${KEY}-${target.name}`, target.value);
  applyLook();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyLook);

// Files and backup

function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const picker = $('#picker');
picker.onchange = async () => {
  const [file] = picker.files;
  if (!file) return;
  try {
    const { links: found, skipped } = parseFile(await file.text(), links.length);
    const known = new Set(links.map((link) => link.url));
    const added = found.filter((link) => !known.has(link.url) && known.add(link.url));
    const notes = [];
    if (found.length > added.length) notes.push(`${found.length - added.length} already on the board`);
    if (skipped) notes.push(`${skipped} not web links`);
    const detail = notes.length ? ` (${notes.join(', ')})` : '';
    if (added.length) change([...links, ...added], `Imported ${count(added.length)}${detail}`);
    else snack(`No new links in ${file.name}${detail}`);
  } catch {
    snack(`Could not read ${file.name}. Choose a Linkboard JSON or a bookmarks HTML file.`);
  } finally {
    picker.value = '';
  }
};

async function backUp(provider) {
  if (!links.length) return snack('Nothing to back up yet. Add a link first.');
  snack(`Backing up to ${provider.name}…`);
  try {
    const saved = links;
    await provider.save(toJson(saved));
    snack(`Backed up ${count(saved.length)} to ${provider.name}`);
  } catch (error) {
    snack(`Not backed up to ${provider.name}: ${error.message}`);
  }
}

async function restore(provider) {
  snack(`Restoring from ${provider.name}…`);
  try {
    const text = await provider.load();
    if (text === null) return snack(`No Linkboard backup in ${provider.name} yet`);
    const { links: found } = parseFile(text);
    if (!found.length) return snack(`The backup in ${provider.name} has no links. Your board is unchanged.`);
    change(found, `Restored ${count(found.length)} from ${provider.name}`);
  } catch (error) {
    snack(`Not restored from ${provider.name}: ${error.message}`);
  }
}

$('#clouds').append(
  ...Object.values(PROVIDERS).map((provider) => {
    const button = (text, run) =>
      el('button', {
        className: 'tonal',
        textContent: text,
        disabled: !provider.ready,
        onclick: () => {
          $('#files').close();
          run(provider);
        },
      });
    return el(
      'section',
      {},
      el('h3', { textContent: provider.name }),
      el('p', {
        textContent: provider.ready
          ? 'Backing up replaces the last backup. Restoring replaces this board.'
          : 'Not set up. Add a client ID to config.js, as the README explains.',
      }),
      el('div', { className: 'actions' }, button('Back up', backUp), button('Restore', restore)),
    );
  }),
);

// Snackbar

let snackTimer;
function snack(message, undo) {
  const bar = $('#snack');
  const button = bar.querySelector('button');
  bar.querySelector('span').textContent = message;
  button.hidden = !undo;
  button.onclick = () => {
    bar.classList.remove('open');
    undo();
  };
  bar.classList.add('open');
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => bar.classList.remove('open'), undo ? 10_000 : 6_000);
}

// Start

const actions = {
  add: () => openEditor(null),
  files: () => $('#files').showModal(),
  look: () => $('#look').showModal(),
  import: () => {
    $('#files').close();
    picker.click();
  },
  'export-json': () => download('linkboard.json', 'application/json', toJson(links)),
  'export-bookmarks': () => download('linkboard-bookmarks.html', 'text/html', toBookmarks(links)),
};
for (const button of document.querySelectorAll('[data-do]')) button.onclick = actions[button.dataset.do];
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close();
for (const button of document.querySelectorAll('[data-icon]')) button.prepend(svg(UI_ICONS[button.dataset.icon]));
$('#edit').onclick = () => setEditing(!editing);

installShapes();
applyLook();
render();
navigator.serviceWorker?.register('sw.js');
