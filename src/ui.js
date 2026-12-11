import { projections } from './geometry/projection.js';
import { DEG, toHorizon } from './geometry/sphere.js';
import { allSkyView, changeProjection, initialView, zoom } from './geometry/view.js';
import { attachInteraction } from './interaction.js';
import { Renderer } from './renderer.js';
import { syntheticScene } from './scene.js';

const copy = {
  mn: {
    title: 'Одот тэнгэр', viewer: 'Тэнгэрийн бөмбөрцөг', language: 'Хэл',
    demo: 'Зохиомол өгөгдөл · Бодит тэнгэрийн зураг биш',
    controls: 'Тохиргоо', projection: 'Тусгал', fov: 'Харах өнцөг', grid: 'Хаяалбарын тор',
    allSky: 'Бүтэн тэнгэр', reset: 'Эхлэл', centre: 'Төв', altitude: 'Өндөр', azimuth: 'Азимут',
    zoomIn: 'Ойртуулах', zoomOut: 'Холдуулах',
    hints: 'Чирж харна. Дугуйгаар эсвэл хоёр хуруугаар ойртуулна. Сум, +, − товч ажиллана.',
    north: 'Х', east: 'З', south: 'Ө', west: 'Б',
    gnomonic: 'Гномон', stereographic: 'Стереограф', equidistant: 'Тэнцүү зайт',
    orthographic: 'Ортограф', 'equal-area': 'Тэнцүү талбайт',
  },
  en: {
    title: 'Odod', viewer: 'Celestial sphere', language: 'Language',
    demo: 'Synthetic demonstration data · Illustrative sky',
    controls: 'View controls', projection: 'Projection', fov: 'Field of view', grid: 'Horizon grid',
    allSky: 'All sky', reset: 'Reset', centre: 'Centre', altitude: 'Altitude', azimuth: 'Azimuth',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out',
    hints: 'Drag to look around. Scroll or pinch to zoom. Arrow keys and + / − work on the chart.',
    north: 'N', east: 'E', south: 'S', west: 'W',
    gnomonic: 'Gnomonic', stereographic: 'Stereographic', equidistant: 'Equidistant',
    orthographic: 'Orthographic', 'equal-area': 'Equal-area',
  },
};

const byId = id => document.getElementById(id);
const canvas = byId('sky');
const renderer = new Renderer(canvas, syntheticScene());
const languageSelect = byId('language');
const projectionSelect = byId('projection');
const gridCheckbox = byId('grid');
const allSkyButton = byId('all-sky');
let view = initialView();
let selected;
let language = 'mn';
let frame = 0;

function degrees(angle, digits = 1) {
  return angle === null ? '—' : `${(angle / DEG).toFixed(digits)}°`;
}

function coordinates(direction) {
  const { altitude, azimuth } = toHorizon(direction);
  return `${copy[language].altitude} ${degrees(altitude)} · ${copy[language].azimuth} ${degrees(azimuth)}`;
}

function redraw() {
  frame = 0;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  renderer.resize(rect.width, rect.height, window.devicePixelRatio);
  renderer.draw(view, { grid: gridCheckbox.checked, labels: copy[language], selected: selected?.id });
  projectionSelect.value = view.projectionId;
  byId('angle').value = degrees(view.fov, 0);
  allSkyButton.setAttribute('aria-pressed', view.allSky);
  byId('center-value').textContent = coordinates(view.camera.f);
  const selection = byId('selection');
  selection.hidden = !selected;
  const description = selected ? `${selected.id} · ${coordinates(selected.direction)}` : '';
  if (selection.value !== description) selection.value = description;
}

function invalidate() {
  if (!frame) frame = requestAnimationFrame(redraw);
}

function setView(next) {
  if (view === next) return;
  view = next;
  invalidate();
}

function reset() {
  selected = undefined;
  setView(initialView());
}

function allSky() {
  setView(view.allSky ? initialView() : allSkyView());
}

function localize() {
  language = languageSelect.value;
  const labels = copy[language];
  document.documentElement.lang = language;
  document.title = language === 'mn' ? 'Одот тэнгэр · Odod' : 'Odod · Celestial sphere';
  for (const element of document.querySelectorAll('[data-text]')) {
    element.textContent = labels[element.dataset.text];
  }
  for (const element of document.querySelectorAll('[data-label]')) {
    element.setAttribute('aria-label', labels[element.dataset.label]);
  }
  for (const option of projectionSelect.options) option.textContent = labels[option.value];
  invalidate();
}

for (const id of Object.keys(projections)) projectionSelect.add(new Option('', id));
languageSelect.value = 'mn';
languageSelect.addEventListener('change', localize);
projectionSelect.addEventListener('change', () => setView(changeProjection(view, projectionSelect.value)));
gridCheckbox.addEventListener('change', invalidate);
allSkyButton.addEventListener('click', allSky);
byId('reset').addEventListener('click', reset);
for (const [id, factor] of [['zoom-in', 0.82], ['zoom-out', 1 / 0.82]]) {
  byId(id).addEventListener('click', () => {
    const { width, height } = canvas.getBoundingClientRect();
    setView(zoom(view, width, height, factor));
  });
}
attachInteraction(canvas, {
  readView: () => view, setView, reset, allSky,
  pick: (x, y) => { selected = renderer.pick(x, y); invalidate(); },
});
new ResizeObserver(invalidate).observe(canvas);
window.addEventListener('resize', invalidate);
localize();
