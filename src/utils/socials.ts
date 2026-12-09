export interface NormalizedSocialResult {
  valid: boolean;
  /** Canonical safe https:// URL, or empty string when cleared */
  url: string;
  /** Clean username without leading @ */
  handle: string;
  /** Username formatted with leading @ (empty if cleared) */
  displayHandle: string;
  error?: string;
}

export interface SafeSocialLink {
  handle: string;
  displayHandle: string;
  url: string;
}

const TELEGRAM_HOSTS = new Set([
  't.me',
  'www.t.me',
  'telegram.me',
  'www.telegram.me',
  'telegram.dog',
  'www.telegram.dog',
]);

const TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
]);

const TELEGRAM_HANDLE_RE = /^[a-zA-Z0-9_]{3,32}$/;
const TIKTOK_HANDLE_RE = /^[a-zA-Z0-9._]{2,24}$/;
const DANGEROUS_SCHEME_RE = /^(?:javascript|data|vbscript|file|blob|mailto|tel):/i;
const RESERVED_BARE_HOSTS = new Set([
  't.me',
  'www.t.me',
  'telegram.me',
  'www.telegram.me',
  'telegram.dog',
  'www.telegram.dog',
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
]);

function hasDisallowedChars(value: string): boolean {
  // Reject ASCII control characters, whitespace inside value, angle brackets, quotes, backslashes
  return /[\u0000-\u001f\u007f\s<>'"\\]/.test(value);
}

/**
 * Normalizes and validates a Telegram username or t.me link.
 * Accepts: "", "@username", "username", "t.me/username", "https://t.me/username"
 * Strictly outputs either "" (unlinked) or "https://t.me/<handle>".
 */
export function normalizeTelegramInput(rawInput: unknown): NormalizedSocialResult {
  if (rawInput === null || rawInput === undefined) {
    return { valid: true, url: '', handle: '', displayHandle: '' };
  }
  const raw = String(rawInput).trim();
  if (!raw) {
    return { valid: true, url: '', handle: '', displayHandle: '' };
  }
  if (raw.length > 200 || hasDisallowedChars(raw) || DANGEROUS_SCHEME_RE.test(raw)) {
    return {
      valid: false,
      url: '',
      handle: '',
      displayHandle: '',
      error: 'Укажите корректный Telegram: @username или ссылку t.me/username',
    };
  }

  let candidate = raw;

  if (raw.includes('://') || raw.includes('/') || raw.includes('.')) {
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    let parsed: URL;
    try {
      parsed = new URL(withProtocol);
    } catch {
      return {
        valid: false,
        url: '',
        handle: '',
        displayHandle: '',
        error: 'Укажите корректный Telegram: @username или ссылку t.me/username',
      };
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        valid: false,
        url: '',
        handle: '',
        displayHandle: '',
        error: 'Разрешены только безопасные ссылки t.me/username',
      };
    }

    const host = parsed.hostname.toLowerCase();
    if (!TELEGRAM_HOSTS.has(host)) {
      return {
        valid: false,
        url: '',
        handle: '',
        displayHandle: '',
        error: 'Допустимы только ссылки на Telegram (t.me/username) или @username',
      };
    }

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length !== 1) {
      return {
        valid: false,
        url: '',
        handle: '',
        displayHandle: '',
        error: 'Укажите ссылку на профиль Telegram вида t.me/username',
      };
    }

    candidate = segments[0];
  } else if (raw.includes(':')) {
    return {
      valid: false,
      url: '',
      handle: '',
      displayHandle: '',
      error: 'Укажите корректный Telegram: @username или ссылку t.me/username',
    };
  }

  const handle = candidate.startsWith('@') ? candidate.slice(1) : candidate;
  if (!TELEGRAM_HANDLE_RE.test(handle) || handle.startsWith('_') || handle.endsWith('_') || handle.includes('__')) {
    return {
      valid: false,
      url: '',
      handle: '',
      displayHandle: '',
      error: 'Ник в Telegram: 3–32 символа (латиница, цифры, _), без _ в начале и конце',
    };
  }

  return {
    valid: true,
    handle,
    displayHandle: `@${handle}`,
    url: `https://t.me/${handle}`,
  };
}

/**
 * Normalizes and validates a TikTok username or tiktok.com/@username link.
 * Accepts: "", "@username", "username", "tiktok.com/@username", "https://www.tiktok.com/@username"
 * Strictly outputs either "" (unlinked) or "https://www.tiktok.com/@<handle>".
 */
export function normalizeTikTokInput(rawInput: unknown): NormalizedSocialResult {
  if (rawInput === null || rawInput === undefined) {
    return { valid: true, url: '', handle: '', displayHandle: '' };
  }
  const raw = String(rawInput).trim();
  if (!raw) {
    return { valid: true, url: '', handle: '', displayHandle: '' };
  }
  if (raw.length > 200 || hasDisallowedChars(raw) || DANGEROUS_SCHEME_RE.test(raw)) {
    return {
      valid: false,
      url: '',
      handle: '',
      displayHandle: '',
      error: 'Укажите корректный TikTok: @username или ссылку tiktok.com/@username',
    };
  }

  let candidate = raw;

  if (raw.includes('://') || raw.includes('/')) {
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    let parsed: URL;
    try {
      parsed = new URL(withProtocol);
    } catch {
      return {
        valid: false,
        url: '',
        handle: '',
        displayHandle: '',
        error: 'Укажите корректный TikTok: @username или ссылку tiktok.com/@username',
      };
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        valid: false,
        url: '',
        handle: '',
        displayHandle: '',
        error: 'Разрешены только безопасные ссылки tiktok.com/@username',
      };
    }

    const host = parsed.hostname.toLowerCase();
    if (!TIKTOK_HOSTS.has(host)) {
      return {
        valid: false,
        url: '',
        handle: '',
        displayHandle: '',
        error: 'Допустимы только ссылки на TikTok (tiktok.com/@username) или @username',
      };
    }

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length !== 1) {
      return {
        valid: false,
        url: '',
        handle: '',
        displayHandle: '',
        error: 'Укажите ссылку на профиль TikTok вида tiktok.com/@username',
      };
    }

    candidate = segments[0];
  } else if (raw.includes(':')) {
    return {
      valid: false,
      url: '',
      handle: '',
      displayHandle: '',
      error: 'Укажите корректный TikTok: @username или ссылку tiktok.com/@username',
    };
  } else if (RESERVED_BARE_HOSTS.has(raw.toLowerCase())) {
    return {
      valid: false,
      url: '',
      handle: '',
      displayHandle: '',
      error: 'Укажите ваш никнейм после tiktok.com/@',
    };
  }

  const handle = candidate.startsWith('@') ? candidate.slice(1) : candidate;
  if (
    !TIKTOK_HANDLE_RE.test(handle) ||
    handle.startsWith('.') ||
    handle.endsWith('.') ||
    handle.includes('..') ||
    RESERVED_BARE_HOSTS.has(handle.toLowerCase())
  ) {
    return {
      valid: false,
      url: '',
      handle: '',
      displayHandle: '',
      error: 'Ник в TikTok: 2–24 символа (латиница, цифры, точки и _), без точки в начале/конце',
    };
  }

  return {
    valid: true,
    handle,
    displayHandle: `@${handle}`,
    url: `https://www.tiktok.com/@${handle}`,
  };
}

/**
 * Safely resolves a stored Telegram value for rendering or API serialization.
 * Guarantees either a verified https://t.me/<handle> object or null.
 */
export function getSafeTelegramLink(rawValue: unknown): SafeSocialLink | null {
  const result = normalizeTelegramInput(rawValue);
  if (!result.valid || !result.url || !result.url.startsWith('https://t.me/')) {
    return null;
  }
  return {
    handle: result.handle,
    displayHandle: result.displayHandle,
    url: result.url,
  };
}

/**
 * Safely resolves a stored TikTok value for rendering or API serialization.
 * Guarantees either a verified https://www.tiktok.com/@<handle> object or null.
 */
export function getSafeTikTokLink(rawValue: unknown): SafeSocialLink | null {
  const result = normalizeTikTokInput(rawValue);
  if (!result.valid || !result.url || !result.url.startsWith('https://www.tiktok.com/@')) {
    return null;
  }
  return {
    handle: result.handle,
    displayHandle: result.displayHandle,
    url: result.url,
  };
}
