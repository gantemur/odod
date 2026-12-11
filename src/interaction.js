import { pan, zoom } from './geometry/view.js';

function pair(points) {
  const [a, b] = points.values();
  return {
    center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    distance: Math.max(8, Math.hypot(a[0] - b[0], a[1] - b[1])),
  };
}

export function attachInteraction(canvas, {
  readView, setView, pick, reset, allSky, manualNavigation = () => {}, holdsZoomCentre = () => false,
  panView = pan, groundMode = () => false,
}) {
  const pointers = new Map();
  let moved = false;
  let centredPinch = false;
  const bounds = () => canvas.getBoundingClientRect();
  const position = (event, rect) => [event.clientX - rect.left, event.clientY - rect.top];

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    if (!pointers.size) {
      moved = false;
      centredPinch = false;
    }
    canvas.focus({ preventScroll: true });
    pointers.set(event.pointerId, position(event, bounds()));
    canvas.setPointerCapture(event.pointerId);
    if (pointers.size === 2) {
      moved = true;
      centredPinch = holdsZoomCentre() || groundMode();
    }
  });

  canvas.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return;
    const rect = bounds();
    const before = pointers.get(event.pointerId);
    const after = position(event, rect);
    if (pointers.size === 2) {
      const view = readView();
      const previous = pair(pointers);
      pointers.set(event.pointerId, after);
      const next = pair(pointers);
      const factor = previous.distance / next.distance;
      if (holdsZoomCentre()) setView(zoom(view, rect.width, rect.height, factor));
      else {
        const translated = panView(view, rect.width, rect.height, previous.center, next.center);
        setView(zoom(translated, rect.width, rect.height, factor, groundMode() ? undefined : next.center));
      }
    } else if (!centredPinch) {
      if (!moved && Math.hypot(after[0] - before[0], after[1] - before[1]) < 4) return;
      moved = true;
      pointers.set(event.pointerId, after);
      manualNavigation();
      setView(panView(readView(), rect.width, rect.height, before, after));
    }
  });

  function remove(event) {
    if (!pointers.delete(event.pointerId)) return;
    if (event.type === 'pointerup' && !moved && !pointers.size) pick(...position(event, bounds()));
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, remove);
  }

  canvas.addEventListener('wheel', event => {
    if (!event.deltaY) return;
    event.preventDefault();
    const rect = bounds();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
    const factor = Math.exp(Math.max(-1, Math.min(1, pixels * 0.0018)));
    const anchor = holdsZoomCentre() || groundMode() ? undefined : position(event, rect);
    setView(zoom(readView(), rect.width, rect.height, factor, anchor));
  }, { passive: false });

  canvas.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const rect = bounds();
    const { width, height } = rect;
    const center = [width / 2, height / 2];
    const offsets = { ArrowLeft: [28, 0], ArrowRight: [-28, 0], ArrowUp: [0, 28], ArrowDown: [0, -28] };
    if (Object.hasOwn(offsets, event.key)) {
      const [dx, dy] = offsets[event.key];
      manualNavigation();
      setView(panView(readView(), width, height, center, [center[0] + dx, center[1] + dy]));
    } else if (event.key === '+' || event.key === '=') {
      setView(zoom(readView(), width, height, 0.82));
    } else if (event.key === '-') {
      setView(zoom(readView(), width, height, 1 / 0.82));
    } else if (event.key === 'Enter') {
      pick(...center);
    } else if (event.key === 'Home') {
      reset();
    } else if (event.key.toLowerCase() === 'a') {
      allSky();
    } else {
      return;
    }
    event.preventDefault();
  });
}
