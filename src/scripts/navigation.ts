/** Browsers may throttle history writes; optional URL state must not break UI. */
export function replaceUrl(url: URL) {
  try { history.replaceState(null, '', url); } catch {}
}
