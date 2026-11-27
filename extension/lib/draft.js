// Draft records for Base form mode: built up from several clips, saved automatically
// (closing the popup or side panel never loses them), sent with one click.
const key = (destId) => `draft:${destId}`;

export const newDraft = (page = {}) => ({
  values: {}, images: [], page: { title: page.title || '', url: page.url || '' }, createdAt: Date.now(), updatedAt: Date.now(),
});

export async function getDraft(destId) {
  return (await chrome.storage.local.get(key(destId)))[key(destId)] || null;
}

export async function saveDraft(destId, draft) {
  draft.updatedAt = Date.now();
  await chrome.storage.local.set({ [key(destId)]: draft });
  return draft;
}

export async function clearDraft(destId) {
  await chrome.storage.local.remove(key(destId));
}

export function onDraftChange(cb) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [k, ch] of Object.entries(changes)) if (k.startsWith('draft:')) cb(k.slice(6), ch.newValue || null);
  });
}

export async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(bin)}`;
}
