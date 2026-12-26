export function el(tag, props = {}, ...children) {
  const { data, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  Object.assign(node.dataset, data);
  node.append(...children);
  return node;
}

export function svg(path) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  node.setAttribute('viewBox', '0 -960 960 960');
  node.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute('d', path);
  node.append(shape);
  return node;
}

const inline = (text) =>
  text.replace(/\s+/g, ' ').split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? el('strong', { textContent: part }) : part));

// shortcut: knows only what app/docs uses (##, lists, bold), switch to a library if the docs need more.
export function markdown(text) {
  return text.trim().split(/\n{2,}/).slice(1).map((block) => {
    if (block.startsWith('## ')) return el('h3', {}, ...inline(block.slice(3)));
    const list = /^(- |\d+\. )/.exec(block);
    if (!list) return el('p', {}, ...inline(block));
    const items = block.split(/^(?:- |\d+\. )/m).slice(1);
    return el(list[0] === '- ' ? 'ul' : 'ol', {}, ...items.map((item) => el('li', {}, ...inline(item.trim()))));
  });
}
