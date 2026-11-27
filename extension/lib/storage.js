// Destinations live in chrome.storage.sync so they follow you across Chrome profiles/devices.
const KEY = 'dests';

export async function getState() {
  const s = (await chrome.storage.sync.get(KEY))[KEY] || {};
  return { destinations: s.destinations || [], activeId: s.activeId || null };
}

async function save(state) {
  await chrome.storage.sync.set({ [KEY]: state });
  return state;
}

export async function getActive() {
  const s = await getState();
  return s.destinations.find((d) => d.id === s.activeId) || s.destinations[0] || null;
}

export async function addDestination(dest) {
  const s = await getState();
  s.destinations.push(dest);
  s.activeId = dest.id;
  return save(s);
}

export async function updateDestination(dest) {
  const s = await getState();
  s.destinations = s.destinations.map((d) => (d.id === dest.id ? dest : d));
  return save(s);
}

export async function removeDestination(id) {
  const s = await getState();
  s.destinations = s.destinations.filter((d) => d.id !== id);
  if (s.activeId === id) s.activeId = s.destinations[0]?.id || null;
  return save(s);
}

export async function setActive(id) {
  const s = await getState();
  if (s.destinations.some((d) => d.id === id)) s.activeId = id;
  return save(s);
}

export async function renameDestination(id, name) {
  const s = await getState();
  const d = s.destinations.find((x) => x.id === id);
  if (d && name.trim()) d.name = name.trim();
  return save(s);
}

export function onChange(cb) {
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'sync' && changes[KEY]) cb(); });
}
