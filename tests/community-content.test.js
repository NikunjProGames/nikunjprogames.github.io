const test = require('node:test');
const assert = require('node:assert/strict');

test('masks selected profanity without changing ordinary words', async () => {
  const { sanitizeCommunityText } = await import('../community-content.mjs');
  assert.equal(sanitizeCommunityText('That was FUCKing fun'), 'That was *** fun');
  assert.equal(sanitizeCommunityText('That was shit!'), 'That was ***!');
  assert.equal(sanitizeCommunityText('A classic puzzle'), 'A classic puzzle');
});

test('accepts account display names up to the profile username limit', async () => {
  const { isValidCommunityAlias } = await import('../community-content.mjs');
  assert.equal(isValidCommunityAlias('A'.repeat(40)), true);
  assert.equal(isValidCommunityAlias('A'.repeat(41)), false);
  assert.equal(isValidCommunityAlias('Name!'), false);
});

test('shows friendly community errors without exposing backend details', async () => {
  const { communityErrorMessage } = await import('../community-content.mjs');
  assert.equal(
    communityErrorMessage({ code: 'permission-denied', message: 'Firestore internal error' }, 'post your review'),
    'This feature is temporarily unavailable. Please try again later.'
  );
  assert.equal(
    communityErrorMessage({ code: 'auth/operation-not-allowed' }),
    'Guest access is temporarily unavailable. Please try again later.'
  );
  assert.equal(
    communityErrorMessage({ code: 'unknown', message: 'private backend detail' }, 'load chat messages'),
    "We couldn't load chat messages right now. Please try again later."
  );
});

test('creates Firestore-safe room IDs from root and nested game paths', async () => {
  const { communityGameId } = await import('../community-content.mjs');
  assert.equal(communityGameId('/games/moto-x3m.html'), 'games_moto-x3m.html');
  assert.equal(communityGameId('/moto-road-rash.html'), 'moto-road-rash.html');
  assert.equal(communityGameId('/'), 'game');
});
