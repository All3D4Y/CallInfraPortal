export function normalizeExternalUrl(raw?: string | null): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    return /^https?:/i.test(s) ? s : '';
  }
  return `http://${s}`;
}

export function openExternalUrl(raw?: string | null): boolean {
  const target = normalizeExternalUrl(raw);
  if (!target) return false;
  window.open(target, '_blank', 'noopener,noreferrer');
  return true;
}
