import { clamp } from './geometry/sphere.js';

export function localName(name, language) {
  if (typeof name === 'string') return name.trim();
  if (!name) return '';
  return [name[language], name.en, ...Object.values(name)].find(value =>
    typeof value === 'string' && value.trim())?.trim() ?? '';
}

export function pointIndex(catalogue) {
  return new Map(catalogue.map((object, index) => [object.id, index]));
}

export function pointDirection(directions, index) {
  if (!Number.isInteger(index) || index < 0 || index * 3 + 2 >= directions.length) return null;
  return directions.subarray(3 * index, 3 * index + 3);
}

export function passesMagnitude(object, limit) {
  return object.magnitude <= limit;
}

// The palette is illustrative. NaN and null use the existing neutral star colour.
export function starColour(bv) {
  if (!Number.isFinite(bv)) return null;
  const blend = clamp((bv + 0.35) / 2.15, 0, 1);
  const cool = [169, 204, 255];
  const warm = [255, 199, 149];
  return `rgb(${cool.map((channel, i) => Math.round(channel + blend * (warm[i] - channel))).join(',')})`;
}

const key = (value, locale) => value.normalize('NFKC').trim().toLocaleLowerCase(locale).replace(/\s+/g, ' ');
const collators = new Map();

function score(entry, query, locale, preferred) {
  const id = key(entry.id, locale);
  if (!query) return preferred ? 0 : Infinity;
  if (id === query) return 0;
  const names = (typeof entry.name === 'string' ? [entry.name] : Object.values(entry.name ?? {}))
    .filter(name => typeof name === 'string').map(name => key(name, locale));
  if (names.includes(query)) return 1;
  if (id.startsWith(query) || names.some(name => name.startsWith(query))) return 2;
  if (id.includes(query) || names.some(name => name.includes(query))) return 3;
  return Infinity;
}

export function searchCatalogue(catalogue, bodies, text, locale, bodyLabel, limit = 10) {
  const query = key(text, locale);
  if (!collators.has(locale)) collators.set(locale, new Intl.Collator(locale, { sensitivity: 'base', numeric: true }));
  const compare = collators.get(locale).compare;
  const matches = [];
  function add(object, isBody) {
    const name = localName(object.name, locale) || (isBody ? `${bodyLabel} ${object.id}` : '');
    const relevance = score({ id: object.id, name: object.name ?? name }, query, locale, Boolean(name));
    if (Number.isFinite(relevance)) matches.push({ id: object.id, name: name || object.id, relevance });
  }
  for (const object of catalogue) add(object, false);
  for (const body of bodies) add(body, true);
  return matches.sort((a, b) => a.relevance - b.relevance || compare(a.name, b.name) || compare(a.id, b.id))
    .slice(0, limit);
}
