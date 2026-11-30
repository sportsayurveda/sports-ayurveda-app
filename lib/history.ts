// Remembers recently typed venues / events / sports on this phone to offer as suggestions.
const key = (k: string) => `sa_recent_${k}`;

export function getRecent(k: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(key(k)) || '[]');
  } catch {
    return [];
  }
}

export function pushRecent(k: string, value: string) {
  const v = value.trim();
  if (!v) return;
  try {
    const list = [v, ...getRecent(k).filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 20);
    localStorage.setItem(key(k), JSON.stringify(list));
  } catch {}
}
