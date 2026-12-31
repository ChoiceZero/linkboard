import { PROVIDERS } from './cloud.js';
import { el, markdown, svg } from './dom.js';
import { ICONS, UI_ICONS } from './icons.js';
import { COLORS, ICON_NAMES, cleanLink, cleanUrl, parseFile, toBookmarks, toJson } from './links.js';
import { NATIVE, handleBackButton, saveFile } from './native.js';
import { SHAPES, installShapes } from './shapes.js';
import { recordOpen, statistics } from './stats.js';
import { VERSION } from './version.js';

const KEY = 'linkboard';
const $ = (selector) => document.querySelector(selector);
const board = $('#board');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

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
    localStorage.setItem(KEY, JSON.stringify({ links: next }));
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
  // Everything was deleted in another tab. Start over, so no undo or restore here brings the links back.
  if (event.key === KEY && event.newValue === null) return location.reload();
  if (event.key !== null && (!event.key.startsWith(KEY) || event.key === 'linkboard-opens')) return;
  applyLook();
  links = load();
  render();
  // Undo here would also throw away what the other tab changed.
  if (event.key === KEY) $('#snack').classList.remove('open');
});

/** Another tab may have replaced the list with equal copies since `link` was picked. -1 when it is gone. */
function position(link) {
  const at = links.indexOf(link);
  return at < 0 ? links.findIndex((other) => JSON.stringify(other) === JSON.stringify(link)) : at;
}

// Board

function face(link) {
  const letter = () => el('span', { className: 'letter', textContent: [...link.name][0]?.toUpperCase() ?? '' });
  const shape = el('span', { className: 'shape', data: { shape: link.shape, color: link.color } });
  if (ICONS[link.icon]) {
    shape.append(svg(ICONS[link.icon]));
  } else if (link.icon === 'letter' || !link.url || document.documentElement.dataset.icons === 'off') {
    shape.append(letter());
  } else {
    // Ask the site itself, not an icon service, so no third party learns what is on the board.
    const sources = ['/apple-touch-icon.png', '/favicon.ico'].map((path) => new URL(path, link.url).href);
    const img = el('img', { alt: '', loading: 'lazy', draggable: false, referrerPolicy: 'no-referrer' });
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
  // The tiles are replaced, so a drag of an old one would bring back the old list.
  cancelPress();
  drag?.ghost.remove();
  drag = null;
  board.replaceChildren(...links.map(tile));
  board.classList.toggle('editing', editing);
  $('#empty').hidden = links.length > 0;
  $('#title').textContent = editing ? 'Drag to move, tap to edit' : 'Linkboard';
  const edit = $('#edit');
  edit.replaceChildren(svg(editing ? UI_ICONS.check : UI_ICONS.edit));
  edit.title = editing ? 'Done' : 'Edit';
  edit.setAttribute('aria-label', edit.title);
  edit.setAttribute('aria-pressed', editing);
  edit.disabled = !links.length && !editing;
}

function setEditing(on) {
  editing = on;
  board.classList.remove('intro');
  render();
}

function removeLink(link) {
  const remove = () => {
    const at = position(link);
    if (at < 0) return snack(`${link.name} was already changed or removed in another tab`);
    change(links.toSpliced(at, 1), `Removed ${link.name}`);
  };
  if (document.documentElement.dataset.warn === 'off') return remove();
  $('#confirm-delete-title').textContent = `Delete ${link.name}?`;
  $('#delete-now').onclick = () => {
    $('#confirm-delete').close();
    remove();
  };
  $('#confirm-delete').showModal();
}

for (const type of ['click', 'auxclick']) {
  board.addEventListener(type, (event) => {
    const link = event.target.closest('a');
    if (link && event.button < 2) recordOpen(link.href, links);
  });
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
  // If another tab changed or removed it meanwhile, the edited link is added, not lost.
  const at = position(current);
  change(at < 0 ? [...links, link] : links.with(at, link));
});
$('#remove').onclick = () => {
  editor.close();
  removeLink(current);
};

// Setup choices: kept per device, so it is not part of exports and backups

const LOOK = {
  size: ['medium', 'small', 'large'],
  theme: ['mixed', 'blue', 'teal', 'green', 'amber', 'rose', 'violet'],
  icons: ['on', 'off'],
  warn: ['on', 'off'],
};
// In a theme, the six tile colors turn into the roles of that theme, in the order of COLORS.
const ROLES = ['primary', 'soft primary', 'secondary', 'soft secondary', 'tertiary', 'soft tertiary'];
const look = $('#look form');

const word = (value) => el('span', { className: 'word', textContent: value[0].toUpperCase() + value.slice(1) });

choices($('#sizes'), 'size', ['small', 'medium', 'large'], word);
choices($('#site-icons'), 'icons', LOOK.icons, word);
choices($('#delete-warning'), 'warn', LOOK.warn, word);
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
  if (target.name === 'icons') render();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyLook);

const openSetup = () => $('#look').showModal();
$('#look').addEventListener('close', () => localStorage.setItem(`${KEY}-setup`, 'done'));

// Files and backup

const exportFile = (...file) =>
  saveFile(...file).catch((error) => {
    console.error(error);
    // The open sheet would cover the message, and "Delete everything" is one of them.
    document.querySelector('dialog[open]')?.close();
    snack('The file could not be saved.');
  });

const picker = $('#picker');
picker.onchange = async () => {
  const [file] = picker.files;
  if (!file) return;
  try {
    // Setup would cover the messages below. Its choices are already saved.
    $('#look').close();
    if (file.size > 20_000_000) return snack(`${file.name} is too large. Linkboard reads files up to 20 MB.`);
    const { links: found, skipped } = parseFile(await file.text(), links.length);
    if (!found.length) return snack(`No web links in ${file.name}`);
    const known = new Set(links.map((link) => link.url));
    const added = found.filter((link) => !known.has(link.url) && known.add(link.url));
    const add = () => change([...links, ...added], `Imported ${count(added.length)}`);
    if (!links.length && !skipped) return add();
    askImport({ name: file.name, found, added, skipped, add });
  } catch (error) {
    snack(
      error.newer
        ? `${file.name} was not imported: ${error.message}.`
        : `Could not read ${file.name}. Choose a Linkboard JSON or a bookmarks HTML file.`,
    );
  } finally {
    picker.value = '';
  }
};

function askImport({ name, found, added, skipped, add }) {
  const dialog = $('#import');
  const same = found.length - added.length;
  const notes = [`${name} has ${count(found.length)}.`];
  if (same) notes.push(`${same} of them ${same === 1 ? 'is' : 'are'} already on the board or in the file twice.`);
  if (skipped) notes.push(`${skipped} other ${skipped === 1 ? 'entry is not a web link and is' : 'entries are not web links and are'} left out.`);
  $('#import-title').textContent = 'Import links';
  $('#import-detail').textContent = notes.join(' ');
  const choose = (button, label, run) => {
    button.textContent = label;
    button.onclick = () => {
      dialog.close();
      run();
    };
  };
  choose($('#import-add'), `Add ${count(added.length)}`, add);
  $('#import-add').disabled = !added.length;
  choose($('#import-replace'), `Replace my ${count(links.length)}`, () => change(found, `Board replaced with ${count(found.length)}`));
  $('#import-replace').hidden = !links.length;
  dialog.showModal();
}

$('#clear-now').onclick = () => {
  // Other projects can share this address, so touch nothing but Linkboard's own keys.
  for (const key of Object.keys(localStorage)) if (key.startsWith(KEY)) localStorage.removeItem(key);
  location.reload();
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
        disabled: NATIVE || !provider.ready,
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
        textContent: NATIVE
          ? 'Only in the web version. Export a JSON file here instead.'
          : provider.ready
          ? 'Backing up replaces the last backup. Restoring replaces this board.'
          : 'Not set up. Add a client ID to config.js, as the README explains.',
      }),
      el('div', { className: 'actions' }, button('Back up', backUp), button('Restore', restore)),
    );
  }),
);

// Pages

const page = $('#page');
const file = async (path) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.text();
};
const doc = (name) => async () => markdown(await file(`docs/${name}.md`));
const license = (title, path) => ({ title, content: async () => [el('pre', { textContent: await file(`licenses/${path}.txt`) })] });
const LICENSES = [
  license('Google Sans Flex: Open Font License', 'google-sans-flex'),
  license('Material Symbols: Apache License', 'material-symbols'),
  license('Capacitor in the Android app: MIT License', 'capacitor'),
];
const PAGES = {
  help: { title: 'Help', content: doc('help') },
  tutorials: { title: 'Tutorials', content: doc('tutorials') },
  statistics: { title: 'Statistics', content: () => statistics(links, face) },
  privacy: { title: 'Privacy', content: doc('privacy') },
  about: { title: 'About Linkboard', content: about },
};

function about() {
  const copy = el('button', { className: 'tonal', textContent: 'Copy version' });
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(`Linkboard ${VERSION}`);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Not copied: the browser refused';
    }
  };
  return [
    el('img', { className: 'app-icon', src: 'icon.svg', alt: '' }),
    el('p', { textContent: 'Your links as a board of shapes, one tap away.' }),
    el('p', { textContent: `Version ${VERSION}` }),
    copy,
    el('h3', { textContent: 'Licenses' }),
    el('p', { textContent: 'Linkboard ships with work by others, under these licenses:' }),
    el(
      'div',
      { className: 'licenses' },
      ...LICENSES.map((item) => el('button', { className: 'tonal', textContent: item.title, onclick: () => openPage(item) })),
    ),
  ];
}

let latestPage;
async function openPage(wanted) {
  latestPage = wanted;
  const { title, content } = wanted;
  let nodes;
  try {
    nodes = await content();
  } catch (error) {
    console.error(error);
    nodes = [el('p', { textContent: 'This page could not load. Connect to the internet and open it again.' })];
  }
  if (latestPage !== wanted) return;
  $('#page-title').textContent = title;
  $('#page-body').replaceChildren(...nodes);
  if (!page.open) page.showModal();
  page.scrollTop = 0;
}

for (const button of document.querySelectorAll('[data-page]')) {
  button.onclick = () => {
    $('#menu').close();
    openPage(PAGES[button.dataset.page]);
  };
}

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
  menu: () => $('#menu').showModal(),
  setup: () => {
    $('#menu').close();
    openSetup();
  },
  clear: () => {
    $('#files').close();
    $('#clear-detail').textContent = `This deletes ${count(links.length)}, your statistics, settings and saved website icons from this device.`;
    $('#clear').showModal();
  },
  import: () => {
    $('#files').close();
    picker.click();
  },
  'export-json': () => exportFile('linkboard.json', 'application/json', toJson(links)),
  'export-bookmarks': () => exportFile('linkboard-bookmarks.html', 'text/html', toBookmarks(links)),
};
for (const button of document.querySelectorAll('[data-do]')) button.onclick = actions[button.dataset.do];
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close();
for (const button of document.querySelectorAll('[data-icon]')) button.prepend(svg(UI_ICONS[button.dataset.icon]));
$('#edit').onclick = () => setEditing(!editing);

installShapes();
applyLook();
render();
handleBackButton();
if (!NATIVE) navigator.serviceWorker?.register('sw.js');

// #privacy and the other page names work as addresses, for example in an app store listing.
const linked = PAGES[location.hash.slice(1)];
if (linked) openPage(linked);
// Any saved data means this is not the first visit.
else if (!Object.keys(localStorage).some((key) => key.startsWith(KEY))) openSetup();
// No board, so no icons either. After "Delete everything" this runs once the old page can request no more.
if (localStorage.getItem(KEY) === null) {
  navigator.serviceWorker?.ready.then(({ active }) => active.postMessage('delete-icons'));
}
