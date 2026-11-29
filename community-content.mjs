const selectedProfanity = /\b(fuck(?:ing|ed|er|s)?|shit(?:ty|ting|s)?|bitch(?:es)?|assholes?|bastards?|dicks?)\b/gi;
const allowedGifHosts = new Set(['media.tenor.com', 'media.giphy.com', 'i.giphy.com']);

export function communityGameId(pathname) {
  const gameId = String(pathname ?? '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .slice(0, 128);
  return gameId || 'game';
}

export function isValidCommunityAlias(value) {
  return /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,23}$/.test(String(value ?? '').trim());
}

export function isAllowedGifFile(file) {
  return Boolean(file)
    && file.type === 'image/gif'
    && file.size > 0
    && file.size <= 5 * 1024 * 1024
    && /\.gif$/i.test(file.name);
}

export function sanitizeCommunityText(value) {
  return String(value ?? '').replace(selectedProfanity, '***');
}

export function isAllowedGifUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    return url.protocol === 'https:'
      && !url.username
      && !url.password
      && allowedGifHosts.has(url.hostname.toLowerCase())
      && url.pathname.toLowerCase().endsWith('.gif');
  } catch {
    return false;
  }
}
