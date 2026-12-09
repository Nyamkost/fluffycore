export function safeExternalUrl(raw: string | null | undefined, fallback = '#'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
    return fallback;
  } catch {
    return fallback;
  }
}
