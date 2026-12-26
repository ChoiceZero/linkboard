// Every shape is a radius per angle, sampled at the same angles. All polygons therefore
// have the same number of points, so CSS can morph any clip-path into any other.
const POINTS = 180;
const TAU = Math.PI * 2;

const polygon = (sides, sharpness, turn = 0) => (t) => {
  let sum = 0;
  for (let i = 0; i < sides; i++) sum += Math.max(0, Math.cos(t - turn - (i * TAU) / sides)) ** sharpness;
  return sum ** (-1 / sharpness);
};
const cookie = (lobes, depth, turn = 0) => (t) => 1 + depth * Math.cos(lobes * (t - turn));
const star = (tips, depth) => (t) => 1 + (depth * Math.asin(0.95 * Math.cos(tips * t))) / Math.asin(0.95);
const petals = (count, distance, radius, turn = 0) => (t) => {
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const a = t - turn - (i * TAU) / count;
    const d = radius ** 2 - (distance * Math.sin(a)) ** 2;
    if (d > 0) sum += Math.max(0, distance * Math.cos(a) + Math.sqrt(d)) ** 14;
  }
  return sum ** (1 / 14);
};
const capsule = (half, turn) => (t) => {
  const s = Math.abs(Math.sin(t - turn));
  const c = Math.abs(Math.cos(t - turn));
  const middle = 1 - half;
  if (c * half <= s * middle) return half / s;
  return middle * c + Math.sqrt(half ** 2 - (middle * s) ** 2);
};
const squircle = polygon(4, 7);

const RADII = {
  circle: () => 1,
  cookie9: cookie(9, 0.055),
  square: squircle,
  clover: petals(4, 0.52, 0.5, TAU / 8),
  arch: (t) => (Math.sin(t) < 0 ? 1 : squircle(t)),
  sunny: star(8, 0.09),
  pill: capsule(0.62, -TAU / 8),
  cookie4: cookie(4, 0.12, TAU / 8),
  pentagon: polygon(5, 14, TAU / 4),
  flower: petals(8, 0.72, 0.32),
  gem: polygon(6, 16),
  cookie6: cookie(6, 0.08, TAU / 12),
  burst: star(12, 0.08),
};

export const SHAPES = Object.keys(RADII);

export function polygonFor(shape) {
  const points = Array.from({ length: POINTS }, (_, i) => {
    const t = (i * TAU) / POINTS;
    const r = RADII[shape](t);
    return [r * Math.cos(t), r * Math.sin(t)];
  });
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const size = Math.max(right - left, bottom - top);
  const at = (value, low, high) => (50 + ((value - (low + high) / 2) / size) * 100).toFixed(2) + '%';
  return `polygon(${points.map(([x, y]) => `${at(x, left, right)} ${at(y, top, bottom)}`).join(',')})`;
}

// Each shape morphs into the next one in the list while it is hovered or pressed.
export function installShapes() {
  const css = SHAPES.map(
    (shape, i) =>
      `[data-shape=${shape}]{--shape:${polygonFor(shape)};--morph:${polygonFor(SHAPES[(i + 1) % SHAPES.length])}}`,
  );
  css.push(`:root{--circle:${polygonFor('circle')}}`);
  const style = document.createElement('style');
  style.textContent = css.join('\n');
  document.head.append(style);
}
