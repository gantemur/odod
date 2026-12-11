const PAD = 3;
const HEIGHT = 15;
const GAP = 7;

const placements = {
  fixed: [[0, 0]],
  offset: [[1, 0], [-1, 0], [0, 1], [0, -1]],
};

function overlaps(a, b) {
  return a.left < b.right + PAD && a.right + PAD > b.left &&
    a.top < b.bottom + PAD && a.bottom + PAD > b.top;
}

export function placeLabels(candidates, width, height, measure, limit = 24) {
  const accepted = [];
  const ordered = [...candidates].sort((a, b) => b.priority - a.priority);
  for (const item of ordered) {
    if (!item.text || accepted.length >= limit) continue;
    const w = measure(item);
    for (const [dx, dy] of placements[item.fixed ? 'fixed' : 'offset']) {
      const x = item.x + dx * (GAP + w / 2);
      const y = item.y + dy * (GAP + HEIGHT / 2);
      const rectangle = { left: x - w / 2, right: x + w / 2, top: y - HEIGHT / 2, bottom: y + HEIGHT / 2 };
      if (rectangle.left < PAD || rectangle.right > width - PAD ||
          rectangle.top < PAD || rectangle.bottom > height - PAD) continue;
      if (accepted.some(other => overlaps(other.rectangle, rectangle))) continue;
      accepted.push({ ...item, x, y, rectangle });
      break;
    }
  }
  return accepted;
}
