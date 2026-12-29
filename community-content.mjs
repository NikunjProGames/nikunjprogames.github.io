const selectedProfanity = /\b(fuck(?:ing|ed|er|s)?|shit(?:ty|ting|s)?|bitch(?:es)?|assholes?|bastards?|dicks?)\b/gi;

export function communityGameId(pathname) {
  const gameId = String(pathname ?? '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .slice(0, 128);
  return gameId || 'game';
}

export function isValidCommunityAlias(value) {
  return /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/.test(String(value ?? '').trim());
}

export function sanitizeCommunityText(value) {
  return String(value ?? '').replace(selectedProfanity, '***');
}

export function communityErrorMessage(error, operation = 'complete this action') {
  const code = String(error?.code ?? '').split('/').pop();
  if (code === 'operation-not-allowed' || code === 'admin-restricted-operation') {
    return 'Guest access is temporarily unavailable. Please try again later.';
  }
  if (code === 'permission-denied' || code === 'failed-precondition') {
    return 'This feature is temporarily unavailable. Please try again later.';
  }
  if (code === 'unavailable' || code === 'network-request-failed' || code === 'deadline-exceeded') {
    return 'A connection issue stopped this action. Check your connection and try again.';
  }
  return `We couldn't ${operation} right now. Please try again later.`;
}
