import { localName, searchCatalogue } from './catalogue.js';
import { projections } from './geometry/projection.js';
import { DEG, toHorizon } from './geometry/sphere.js';
import { centreDirection, changeProjection, focusBody, formatAngle, viewport, zoom } from './geometry/view.js';
import { attachInteraction } from './interaction.js';
import { Navigation } from './navigation.js';
import { PhonePointing } from './pointing.js';
import { createSyntheticSkyProvider } from './provider.js';
import { pickPoint, Renderer } from './renderer.js';
import { parseUTC, readObserver, Simulation, STEP_MS, UPDATE_MS } from './simulation.js';

const copy = {
  mn: {
    title: 'Одот тэнгэр', viewer: 'Тэнгэрийн бөмбөрцөг', language: 'Хэл',
    demo: 'Зохиомол тэнгэр · Бодит байрлал биш',
    time: 'Цаг', utcTime: 'Цаг (UTC)', date: 'Огноо', clock: 'Цаг (UTC)',
    apply: 'Хэрэглэх', now: 'Одоо', play: 'Тоглуулах', pause: 'Түр зогсоох', reverse: 'Ухраах',
    speedHint: '×3600 үед 1 секундэд 1 цаг өнгөрнө.', cameraMode: 'Удирдлага',
    groundMode: 'Газраас харах', freeMode: 'Чөлөөтэй эргүүлэх',
    speed: 'Хурд', stepBack: '15 минут ухрах', stepForward: '15 минут урагшлах', minute: 'мин',
    observer: 'Байршил', latitude: 'Өргөрөг (°)', longitude: 'Уртраг (°)',
    observerHint: 'Өргөрөг −90°–90°. Зүүн уртраг эерэг.',
    observerError: 'Өргөрөг, уртрагаа аравтын бутархайгаар зөв оруулна уу.',
    timeError: '1900–2100 оны хооронд хүчинтэй UTC огноо, цаг оруулна уу.',
    view: 'Харагдац', projection: 'Тусгал', fov: 'Харах өнцөг', grid: 'Хаяалбарын тор',
    layers: 'Давхаргууд', lines: 'Дүрсийн шугам', skyNames: 'Нэрс', starColours: 'Оддын өнгө',
    referenceGrid: 'Жишээ экваторын тор', referencePlane: 'Жишээ налуу хавтгай',
    magnitude: 'Одны гэрэлтэлтийн хязгаар', filtered: 'Шүүлтээр нуугдсан', occluded: 'Биетийн цаана',
    search: 'Хайх', searchTitle: 'Тэнгэрийн жагсаалт', searchField: 'Нэр эсвэл дугаар',
    searchResults: 'Хайлтын үр дүн', noMatches: 'Тохирох биет олдсонгүй.', centreResult: 'Сонгосныг төвлөрүүлэх',
    allSky: 'Бүтэн тэнгэр', reset: 'Эхлэл', centre: 'Төв', altitude: 'Өндөр', azimuth: 'Азимут',
    zoomIn: 'Ойртуулах', zoomOut: 'Холдуулах', close: 'Хаах',
    fullWindow: 'Цонх дүүргэх', exitFull: 'Цонх дүүргэх горимоос гарах',
    visible: 'Харагдаж байна', below: 'Хаяанаас доор', outside: 'Дүрсний гадна',
    partial: 'Хэсэгчлэн харагдана', bodies: 'Биет', body: 'Биет', syntheticBodies: 'Зохиомол биетүүд',
    demoBody: 'Жишээ биет', pickBody: 'Биет сонгох', centreBody: 'Төвлөрүүлэх', zoomBody: 'Ойроос харах',
    diameter: 'Өнцгийн диаметр', illumination: 'Гэрэлтсэн хувь', luminous: 'Өөрөө гэрэлтэнэ',
    phaseUnavailable: 'Фаз тодорхойгүй', limbUnavailable: 'Гэрэлт ирмэгийн чиглэл тодорхойгүй',
    bodyHint: 'Ромб нь жижиг биетийн байрлалыг заана.',
    clearSelection: 'Сонголтыг цуцлах',
    hints: 'Чирж харна. Дугуй эсвэл хоёр хуруугаар томруулна. Сум, +, − товч ажиллана. Enter төвд ойр биетийг сонгоно.',
    pointing: 'Чиглүүлэх', pointingLabel: 'Утсаар чиглүүлэх', pointingStart: 'Асаах',
    pointingStop: 'Гар горимд шилжих', pointingCancel: 'Цуцлах',
    pointingReference: 'Лавлах хүрээ', pointingSample: 'Мэдрэгчийн өгөгдөл', pointingCompass: 'Луужингийн мэдээлэл',
    pointingEarth: 'Дэлхийн лавлах · хойд зүг баталгаагүй',
    pointingRelative: 'Харьцангуй лавлах', pointingAligned: 'Харагдацад тааруулсан',
    pointingUnaligned: 'Тааруулаагүй', pointingUnknown: 'Лавлах хүрээ тодорхойгүй',
    pointingScreenUnknown: 'Дэлгэцийн өнцөг тодорхойгүй · үндсэн тэнхлэг ашиглаж байна',
    pointingSmooth: 'Хөдөлгөөн жигдрүүлэх', pointingClear: 'Тааруулалтыг арилгах',
    pointingAlign: 'Харагдац тааруулах', pointingApply: 'Тааруулалтыг батлах',
    pointingHint: 'Утасны ар талаа харах зүг рүү чиглүүлнэ. Нэг хуруугаар чирэхэд гар горимд шилжинэ.',
    pointingAlignHint: 'Таних чиглэл рүү утасныхаа ар талыг чиглүүлээд, зураг дээрх харагдацыг тааруулж батална.',
    pointingNarrow: 'Нарийн харах өнцөгт мэдрэгчийн хэлбэлзэл илүү мэдэгдэнэ.',
    pointingChanged: 'Лавлах хүрээ солигдсон. Дахин тааруулах эсвэл тааруулалтыг арилгана уу.',
    pointingStates: {
      idle: 'Гар горим', manual: 'Гар горим', permission: 'Зөвшөөрөл хүлээж байна',
      permissionPending: 'Зөвшөөрлийн хариу хүлээгдэж байна', waiting: 'Мэдрэгчийн өгөгдөл хүлээж байна',
      live: 'Шинэ өгөгдөл байна', stale: 'Шинэ хэмжилт алга · Сүүлийн харагдацыг барьж байна',
      denied: 'Зөвшөөрөлгүй · Гар горим', insecure: 'HTTPS эсвэл localhost шаардлагатай',
      unavailable: 'Чиглэлийн мэдрэгч боломжгүй · Гар горим', hidden: 'Хуудас далдрахад зогссон · Гар горим',
      timeout: 'Өгөгдөл ирээгүй · Гар горим', noValues: 'Өгөгдөл дутуу · Гар горим',
    },
    pointingDeniedHint: 'Хөтчийн зөвшөөрлийг шалгаад хуудсыг дахин ачаална уу.',
    pointingActive: 'Чиглүүлж байна', pointingHold: 'Харагдац тааруулж байна', pointingNorthUnknown: 'Хойд зүг баталгаагүй',
    north: 'Х', east: 'З', south: 'Ө', west: 'Б',
    gnomonic: 'Гномон', stereographic: 'Стереограф', equidistant: 'Тэнцүү зайт',
    orthographic: 'Ортограф', 'equal-area': 'Тэнцүү талбайт',
  },
  en: {
    title: 'Odod', viewer: 'Celestial sphere', language: 'Language',
    demo: 'Synthetic sky · Demonstration only',
    time: 'Time', utcTime: 'Time (UTC)', date: 'Date', clock: 'Time (UTC)',
    apply: 'Apply', now: 'Now', play: 'Play', pause: 'Pause', reverse: 'Reverse',
    speedHint: '×3600 advances one simulated hour per second.', cameraMode: 'Navigation',
    groundMode: 'Ground observer', freeMode: 'Free rotation',
    speed: 'Speed', stepBack: 'Step back 15 minutes', stepForward: 'Step forward 15 minutes', minute: 'min',
    observer: 'Observer', latitude: 'Latitude (°)', longitude: 'Longitude (°)',
    observerHint: 'Latitude −90° to 90°. Longitude is positive east.',
    observerError: 'Enter a valid latitude and longitude in decimal degrees.',
    timeError: 'Enter a valid UTC date and time from 1900 through 2100.',
    view: 'View', projection: 'Projection', fov: 'Field of view', grid: 'Horizon grid',
    layers: 'Layers', lines: 'Figure lines', skyNames: 'Names', starColours: 'Star colours',
    referenceGrid: 'Mock equatorial grid', referencePlane: 'Mock tilted plane',
    magnitude: 'Limiting magnitude', filtered: 'Filtered by magnitude', occluded: 'Behind a body',
    search: 'Find', searchTitle: 'Sky catalogue', searchField: 'Name or ID',
    searchResults: 'Search results', noMatches: 'No matches.', centreResult: 'Centre selection',
    allSky: 'All sky', reset: 'Reset view', centre: 'Centre', altitude: 'Altitude', azimuth: 'Azimuth',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out', close: 'Close',
    fullWindow: 'Fill window', exitFull: 'Exit full-window view',
    visible: 'In view', below: 'Below horizon', outside: 'Outside view',
    partial: 'Partly visible', bodies: 'Bodies', body: 'Body', syntheticBodies: 'Synthetic bodies',
    demoBody: 'Demo body', pickBody: 'Choose a body', centreBody: 'Centre', zoomBody: 'Zoom to body',
    diameter: 'Angular diameter', illumination: 'Illuminated', luminous: 'Self-luminous',
    phaseUnavailable: 'Phase unavailable', limbUnavailable: 'Bright-limb direction unavailable',
    bodyHint: 'Diamonds mark the position of small bodies.',
    clearSelection: 'Clear selection',
    hints: 'Drag to look around. Scroll or pinch to zoom. Use arrow keys and + / − on the chart. Enter selects near the centre.',
    pointing: 'Pointing', pointingLabel: 'Phone pointing', pointingStart: 'Enable',
    pointingStop: 'Use manual view', pointingCancel: 'Cancel',
    pointingReference: 'Reference', pointingSample: 'Sensor samples', pointingCompass: 'Compass report',
    pointingEarth: 'Earth-referenced · north unverified',
    pointingRelative: 'Relative reference', pointingAligned: 'Aligned to view',
    pointingUnaligned: 'Unaligned', pointingUnknown: 'Reference unavailable',
    pointingScreenUnknown: 'Screen angle unavailable · using natural axes',
    pointingSmooth: 'Smooth movement', pointingClear: 'Clear alignment',
    pointingAlign: 'Align view', pointingApply: 'Apply alignment',
    pointingHint: 'Aim the back of the phone at the sky. Drag with one finger to return to manual control.',
    pointingAlignHint: 'Aim the back of the phone at a known direction. Adjust the chart to that view, then apply alignment.',
    pointingNarrow: 'Sensor jitter is more visible at narrow fields.',
    pointingChanged: 'Reference changed. Align again or clear alignment to use the new reference.',
    pointingStates: {
      idle: 'Manual view', manual: 'Manual view', permission: 'Waiting for permission',
      permissionPending: 'Permission reply pending', waiting: 'Waiting for sensor samples',
      live: 'Recent samples', stale: 'No recent samples · Holding last view',
      denied: 'Permission denied · Manual view', insecure: 'HTTPS or localhost required',
      unavailable: 'Orientation unavailable · Manual view', hidden: 'Stopped when hidden · Manual view',
      timeout: 'No samples · Manual view', noValues: 'Incomplete samples · Manual view',
    },
    pointingDeniedHint: 'Check browser permissions, then reload this page.',
    pointingActive: 'Pointing active', pointingHold: 'Aligning view', pointingNorthUnknown: 'North unverified',
    north: 'N', east: 'E', south: 'S', west: 'W',
    gnomonic: 'Gnomonic', stereographic: 'Stereographic', equidistant: 'Equidistant',
    orthographic: 'Orthographic', 'equal-area': 'Equal-area',
  },
};

const byId = id => document.getElementById(id);
const canvas = byId('sky');
const renderer = new Renderer(canvas);
const simulation = new Simulation(createSyntheticSkyProvider());
const navigation = new Navigation();
const pointing = new PhonePointing(window, pointingChanged);
const languageSelect = byId('language');
const projectionSelect = byId('projection');
const layerControls = {
  grid: byId('grid'), lines: byId('lines'), names: byId('sky-names'), coloured: byId('star-colours'),
  equatorial: byId('reference-grid'), tilted: byId('reference-plane'),
};
const magnitudeInput = byId('magnitude-limit');
const searchInput = byId('object-search');
const searchResults = byId('search-results');
const centreResult = byId('centre-result');
const searchPanel = byId('search-panel');
const bodySelect = byId('body-select');
const allSkyButton = byId('all-sky');
const fullWindowButton = byId('full-window');
const toggles = [...document.querySelectorAll('[aria-controls]')];
const dateInput = byId('date');
const clockInput = byId('clock');
const latitude = byId('latitude');
const longitude = byId('longitude');
let view = navigation.view;
let labels = copy.mn;
let frame = 0;
let timer;
let activeToggle;
let dirtyTime = false;
let direction = 1;
let bodyOptionsKey;
let pointingReadoutKey;
let searchKey;
let resultRows = [];

function text(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function degrees(angle) {
  return angle === null ? '—' : `${(angle / DEG).toFixed(view.fov < DEG ? 4 : 1)}°`;
}

function coordinates({ altitude, azimuth }) {
  return `${labels.altitude} ${degrees(altitude)} · ${labels.azimuth} ${degrees(azimuth)}`;
}

function timeReadout() {
  const iso = new Date(simulation.timeMs).toISOString();
  const [date, dateTime] = iso.split('T');
  const clock = dateTime.slice(0, 8);
  byId('utc').dateTime = iso;
  text(byId('utc'), `${date} ${clock} UTC`);
  if (!dirtyTime) {
    if (dateInput.value !== date) dateInput.value = date;
    if (clockInput.value !== clock) clockInput.value = clock;
  }
  const play = byId('play');
  const action = simulation.rate ? labels.pause : labels.play;
  text(play, simulation.rate ? 'Ⅱ' : '▶');
  play.setAttribute('aria-label', action);
  play.title = action;
  byId('speed').title = labels.speedHint;
  byId('reverse').setAttribute('aria-pressed', direction < 0);
}

function bodyName(body) {
  return localName(body.name, languageSelect.value) || `${labels.demoBody} ${body.id}`;
}

function bodyControls() {
  const bodies = [...simulation.bodyIndex.values()].sort((a, b) => a.id.localeCompare(b.id));
  const key = JSON.stringify([labels.pickBody, ...bodies.map(body => [body.id, bodyName(body)])]);
  if (key !== bodyOptionsKey) {
    bodySelect.replaceChildren(new Option(labels.pickBody, ''));
    for (const body of bodies) bodySelect.add(new Option(bodyName(body), body.id));
    bodyOptionsKey = key;
  }
  const body = simulation.bodyIndex.get(simulation.selected);
  bodySelect.value = body?.id ?? '';
  const canCentre = body && body.direction[2] > -body.sinRadius;
  byId('centre-body').disabled = !canCentre;
  byId('zoom-body').disabled = !canCentre;
}

function bodyDetails(body) {
  const details = [`${labels.diameter} ${formatAngle(body.radius * 2)}`];
  if (body.selfLuminous) details.push(labels.luminous);
  else {
    if (body.illuminatedFraction !== null) {
      details.push(`${labels.illumination} ${Number((100 * body.illuminatedFraction).toFixed(1))}%`);
    }
    if (body.phaseAngleDeg === null && body.illuminatedFraction === null) details.push(labels.phaseUnavailable);
    else if (body.phaseAngleDeg !== null && body.phaseAngleDeg > 0 && body.phaseAngleDeg < 180 && !body.brightLimb) {
      details.push(labels.limbUnavailable);
    }
  }
  return details.join(' · ');
}

const magnitudeLimit = () => Number(magnitudeInput.value);

function visibilityLabel(selection) {
  if (selection.filtered && selection.status !== 'filtered') return `${labels[selection.status]} · ${labels.filtered}`;
  return labels[selection.status];
}

function searchControls(port) {
  const { catalogue, bodies } = simulation.snapshot;
  const key = JSON.stringify([languageSelect.value, searchInput.value, ...bodies.map(body => bodyName(body))]);
  if (key !== searchKey) {
    searchKey = key;
    searchResults.replaceChildren();
    resultRows = searchCatalogue(catalogue, bodies, searchInput.value, languageSelect.value, labels.demoBody)
      .map(match => {
        const row = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.id = match.id;
        const name = document.createElement('span');
        name.textContent = match.name === match.id ? match.name : `${match.name} · ${match.id}`;
        const state = document.createElement('span');
        state.className = 'search-state';
        button.append(name, state);
        row.append(button);
        searchResults.append(row);
        return { button, state, id: match.id };
      });
  }
  byId('search-empty').hidden = resultRows.length > 0;
  centreResult.disabled = true;
  for (const { button, state, id } of resultRows) {
    const item = simulation.inspect(id, view, port, magnitudeLimit());
    if (!item) continue;
    const selected = id === simulation.selected;
    button.setAttribute('aria-pressed', selected);
    text(state, visibilityLabel(item));
    if (selected && item.status !== 'below') centreResult.disabled = false;
  }
}

function pointingReadout() {
  const { phase, enabled, aligning, alignment, changedReference, screen, compass, filter } = pointing;
  const fresh = pointing.fresh;
  const narrow = enabled && view.fov < 5 * DEG;
  const key = JSON.stringify([languageSelect.value, phase, enabled, aligning, Boolean(alignment), changedReference,
    screen?.source, compass, filter.source, pointing.denied, pointing.permissionPending, narrow, fresh]);
  if (key === pointingReadoutKey) return;
  pointingReadoutKey = key;
  const freshness = labels.pointingStates[phase];
  const reference = filter.source === 'relative' ? labels.pointingRelative
    : filter.source ? labels.pointingEarth : labels.pointingUnknown;
  const alignmentStatus = alignment ? labels.pointingAligned : labels.pointingUnaligned;
  const active = phase === 'live' ? (aligning ? labels.pointingHold : labels.pointingActive) : freshness;
  const shortReference = alignment ? alignmentStatus : filter.source === 'relative'
    ? labels.pointingRelative : labels.pointingNorthUnknown;
  const summary = phase === 'live' ? `${active} · ${shortReference}` : active;
  const start = byId('pointing-enable');
  text(start, enabled ? (phase === 'permission' ? labels.pointingCancel : labels.pointingStop) : labels.pointingStart);
  if (pointing.denied || pointing.permissionPending && !enabled) start.setAttribute('aria-disabled', 'true');
  else start.removeAttribute('aria-disabled');
  text(byId('pointing-info'), active);
  text(byId('pointing-source'), filter.source ? `${reference} · ${alignmentStatus}` : reference);
  text(byId('pointing-freshness'), freshness);
  byId('pointing-compass-row').hidden = !compass;
  if (compass) text(byId('pointing-compass'), [`${compass.heading}°`,
    compass.accuracy === null ? null : `±${compass.accuracy}°`].filter(Boolean).join(' · '));
  const align = byId('pointing-align');
  text(align, aligning ? labels.pointingApply : labels.pointingAlign);
  align.disabled = !fresh;
  byId('pointing-clear').disabled = !fresh || (!alignment && !(aligning && filter.source !== 'relative'));
  const hint = phase === 'denied' ? labels.pointingDeniedHint : screen?.source === 'unknown'
    ? labels.pointingScreenUnknown : labels.pointingHint;
  text(byId('pointing-hint'), hint);
  byId('pointing-align-hint').hidden = !aligning;
  text(byId('pointing-align-hint'), changedReference ? labels.pointingChanged : labels.pointingAlignHint);
  byId('pointing-narrow').hidden = !narrow;
  const status = byId('pointing-summary');
  status.hidden = phase === 'idle';
  text(status, summary);
  byId('pointing-toggle').dataset.active = enabled;
}

function redraw() {
  frame = 0;
  const camera = pointing.consumeCamera();
  if (camera) {
    navigation.point(camera);
    view = navigation.view;
  }
  const { width, height } = canvas.getBoundingClientRect();
  if (width <= 0 || height <= 0) return;
  renderer.resize(width, height, window.devicePixelRatio);
  const layers = Object.fromEntries(Object.entries(layerControls).map(([key, control]) => [key, control.checked]));
  const port = viewport(view, width, height);
  renderer.draw(view, simulation.snapshot, {
    ...layers, labels, language: languageSelect.value, selected: simulation.selected, magnitudeLimit: magnitudeLimit(),
  });
  projectionSelect.value = view.projectionId;
  text(byId('angle'), formatAngle(view.fov));
  allSkyButton.setAttribute('aria-pressed', view.allSky);
  text(byId('center-value'), coordinates(toHorizon(view.camera.f)));
  const selection = simulation.selection(view, port, magnitudeLimit());
  byId('selection').hidden = !selection;
  if (selection) {
    const { object, kind } = selection;
    const isBody = kind === 'body';
    const label = localName(object.name, languageSelect.value);
    const name = isBody ? bodyName(object) : label || object.id;
    const extra = isBody ? ` · ${bodyDetails(object)}` : '';
    text(byId('selection-id'), `${name} · ${visibilityLabel(selection)}`);
    text(byId('selection-coordinates'), ` · ${coordinates(selection)}${extra}`);
  }
  if (!byId('bodies-panel').hidden) bodyControls();
  if (!searchPanel.hidden) searchControls(port);
  pointingReadout();
}

function invalidate() {
  if (!frame) frame = requestAnimationFrame(redraw);
}

function refreshTime(tick = performance.now()) {
  clearTimeout(timer);
  timeReadout();
  invalidate();
  if (simulation.rate) {
    timer = setTimeout(() => {
      const now = performance.now();
      simulation.advance(now);
      refreshTime(now);
    }, Math.max(0, tick + UPDATE_MS - performance.now()));
  }
}

function syncView() {
  view = navigation.view;
  invalidate();
}

function setView(next) {
  if (view === next) return;
  navigation.replace(next);
  syncView();
}

function pointingChanged() {
  if (!pointing.enabled || pointing.aligning) navigation.resumeManual(pointing.aligning);
  syncView();
}

function manualNavigation() {
  pointing.manualNavigation();
}

function manualFocus(getView) {
  const next = getView(view);
  if (next === view) return false;
  manualNavigation();
  navigation.focus(getView(view));
  syncView();
  return true;
}

function reset() {
  manualNavigation();
  navigation.reset();
  syncView();
}

function allSky() {
  if (pointing.enabled) pointing.disable();
  navigation.toggleOverview();
  syncView();
}

function showPanel(toggle, restoreFocus = false) {
  if (activeToggle) {
    activeToggle.setAttribute('aria-expanded', 'false');
    byId(activeToggle.getAttribute('aria-controls')).hidden = true;
    if (restoreFocus) activeToggle.focus({ preventScroll: true });
  }
  activeToggle = toggle;
  if (toggle) {
    const panel = byId(toggle.getAttribute('aria-controls'));
    toggle.setAttribute('aria-expanded', 'true');
    panel.hidden = false;
    if (toggle.id === 'bodies-toggle') bodyControls();
    if (panel === searchPanel) {
      searchInput.focus({ preventScroll: true });
      invalidate();
    } else panel.querySelector('h3').focus({ preventScroll: true });
  }
}

function showFullWindow(enabled) {
  document.body.classList.toggle('is-full', enabled);
  fullWindowButton.setAttribute('aria-pressed', enabled);
  fullWindowButton.setAttribute('aria-label', enabled ? labels.exitFull : labels.fullWindow);
  fullWindowButton.title = enabled ? labels.exitFull : labels.fullWindow;
  invalidate();
}

function setObserverFields() {
  const { latDeg, lonDeg } = simulation.observer;
  latitude.value = latDeg;
  longitude.value = lonDeg;
  text(byId('observer-summary'), `${latDeg}°, ${lonDeg}°`);
}

function showError(id, key, fields, active) {
  const element = byId(id);
  element.hidden = !active;
  text(element, active ? labels[key] : '');
  for (const field of fields) {
    if (active) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  }
}

function localize() {
  const language = languageSelect.value;
  labels = copy[language];
  document.documentElement.lang = language;
  document.title = language === 'mn' ? 'Одот тэнгэр · Odod' : 'Odod · Celestial sphere';
  for (const element of document.querySelectorAll('[data-text]')) text(element, labels[element.dataset.text]);
  for (const element of document.querySelectorAll('[data-label]')) {
    element.setAttribute('aria-label', labels[element.dataset.label]);
  }
  for (const option of projectionSelect.options) text(option, labels[option.value]);
  for (const [id, sign] of [['step-back', '−'], ['step-forward', '+']]) {
    text(byId(id), `${sign}15 ${labels.minute}`);
  }
  if (!byId('time-error').hidden) text(byId('time-error'), labels.timeError);
  if (!byId('observer-error').hidden) text(byId('observer-error'), labels.observerError);
  showFullWindow(document.body.classList.contains('is-full'));
  timeReadout();
}

function editTime() {
  dirtyTime = true;
  simulation.setRate(0, performance.now());
  refreshTime();
}

function timeAction(action) {
  dirtyTime = false;
  action();
  showError('time-error', 'timeError', [dateInput, clockInput], false);
  refreshTime();
}

function playbackRate() {
  return direction * Number(byId('speed').value);
}

for (const id of Object.keys(projections)) projectionSelect.add(new Option('', id));
languageSelect.value = 'mn';
languageSelect.addEventListener('change', localize);
for (const toggle of toggles) {
  toggle.addEventListener('click', () => {
    if (activeToggle === toggle) showPanel(null, true);
    else showPanel(toggle);
  });
}
for (const button of document.querySelectorAll('.close-panel')) {
  button.addEventListener('click', () => showPanel(null, true));
}
fullWindowButton.addEventListener('click', () => showFullWindow(!document.body.classList.contains('is-full')));
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (activeToggle) showPanel(null, true);
  else if (document.body.classList.contains('is-full')) {
    showFullWindow(false);
    fullWindowButton.focus({ preventScroll: true });
  } else return;
  event.preventDefault();
});
dateInput.addEventListener('input', editTime);
clockInput.addEventListener('input', editTime);
byId('time-form').addEventListener('submit', event => {
  event.preventDefault();
  const timeMs = parseUTC(dateInput.value, clockInput.value);
  if (timeMs === null) showError('time-error', 'timeError', [dateInput, clockInput], true);
  else timeAction(() => simulation.setTime(timeMs));
});
byId('now').addEventListener('click', () => timeAction(() => simulation.setNow(Date.now())));
for (const [id, delta] of [['step-back', -STEP_MS], ['step-forward', STEP_MS]]) {
  byId(id).addEventListener('click', () => timeAction(() => simulation.step(delta, performance.now())));
}
byId('play').addEventListener('click', () => timeAction(() => {
  simulation.setRate(simulation.rate ? 0 : playbackRate(), performance.now());
}));
byId('reverse').addEventListener('click', () => {
  direction *= -1;
  if (simulation.rate) simulation.setRate(playbackRate(), performance.now());
  refreshTime();
});
byId('speed').addEventListener('change', () => {
  if (simulation.rate) simulation.setRate(playbackRate(), performance.now());
  refreshTime();
});
byId('observer-form').addEventListener('submit', event => {
  event.preventDefault();
  let observer;
  try {
    observer = readObserver(latitude.value, longitude.value, simulation.observer.heightM);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    showError('observer-error', 'observerError', [latitude, longitude], true);
    return;
  }
  simulation.setObserver(observer, performance.now());
  showError('observer-error', 'observerError', [latitude, longitude], false);
  setObserverFields();
  refreshTime();
});
bodySelect.addEventListener('change', () => {
  simulation.select(bodySelect.value);
  invalidate();
});
for (const [id, fit] of [['centre-body', false], ['zoom-body', true]]) {
  byId(id).addEventListener('click', () => {
    const body = simulation.bodyIndex.get(simulation.selected);
    if (manualFocus(current => focusBody(current, body, fit))) {
      showPanel(null, true);
    }
  });
}
byId('camera-mode').addEventListener('change', event => {
  navigation.select(event.target.value);
  syncView();
});
projectionSelect.addEventListener('change', () => setView(changeProjection(view, projectionSelect.value)));
for (const control of Object.values(layerControls)) control.addEventListener('change', invalidate);
function updateMagnitude() {
  text(byId('magnitude-value'), magnitudeLimit().toFixed(1));
  invalidate();
}
magnitudeInput.addEventListener('input', updateMagnitude);
searchInput.addEventListener('input', () => {
  const { width, height } = canvas.getBoundingClientRect();
  if (width > 0 && height > 0) searchControls(viewport(view, width, height));
});
searchInput.addEventListener('keydown', event => {
  if (event.isComposing || (event.key !== 'Enter' && event.key !== 'ArrowDown')) return;
  event.preventDefault();
  const first = searchResults.querySelector('button');
  if (event.key === 'Enter') first?.click();
  else first?.focus({ preventScroll: true });
});
searchResults.addEventListener('click', event => {
  const button = event.target.closest('button[data-id]');
  if (!button) return;
  simulation.select(button.dataset.id);
  invalidate();
});
centreResult.addEventListener('click', () => {
  const id = simulation.selected;
  const body = simulation.bodyIndex.get(id);
  const direction = simulation.directionFor(id);
  if (!direction) return;
  if (manualFocus(current => body ? focusBody(current, body)
    : direction[2] >= 0 ? centreDirection(current, direction) : current)) showPanel(null, true);
});
byId('pointing-enable').addEventListener('click', () => {
  if (pointing.enabled) pointing.disable();
  else pointing.enable();
});
byId('pointing-align').addEventListener('click', () => pointing.align(view.camera));
byId('pointing-clear').addEventListener('click', () => pointing.clearAlignment());
byId('pointing-smooth').addEventListener('change', event => pointing.setSmoothing(event.target.checked));
allSkyButton.addEventListener('click', allSky);
byId('reset').addEventListener('click', reset);
for (const [id, factor] of [['zoom-in', 0.82], ['zoom-out', 1 / 0.82]]) {
  byId(id).addEventListener('click', () => {
    const { width, height } = canvas.getBoundingClientRect();
    setView(zoom(view, width, height, factor));
  });
}
byId('clear-selection').addEventListener('click', () => {
  simulation.select(null);
  canvas.focus({ preventScroll: true });
  invalidate();
});
attachInteraction(canvas, {
  readView: () => view, setView, reset, allSky,
  manualNavigation,
  groundMode: () => navigation.ground,
  panView: (...args) => navigation.pan(...args),
  holdsZoomCentre: () => pointing.holdsZoomCentre,
  pick: (x, y) => {
    const { width, height } = canvas.getBoundingClientRect();
    simulation.select(pickPoint(simulation.snapshot, view, viewport(view, width, height), x, y, magnitudeLimit()));
    invalidate();
  },
});
new ResizeObserver(invalidate).observe(canvas);
window.addEventListener('resize', invalidate);
setObserverFields();
updateMagnitude();
localize();
