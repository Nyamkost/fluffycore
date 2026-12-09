export function copyTextSafe(text: string): void {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
      return;
    }
  } catch {
    // fall through to legacy copy
  }
  fallbackCopy(text);
}

function fallbackCopy(text: string): void {
  if (typeof document === 'undefined' || !document.body) return;
  const prevFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.setAttribute('aria-hidden', 'true');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  ta.style.top = '0';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  try {
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    document.execCommand('copy');
  } catch {
    // ignore
  } finally {
    if (ta.parentNode) ta.parentNode.removeChild(ta);
    try {
      prevFocus?.focus({ preventScroll: true });
    } catch {
      // ignore
    }
  }
}
