const test = require('node:test');
const assert = require('node:assert/strict');

test('masks selected profanity without changing ordinary words', async () => {
  const { sanitizeCommunityText } = await import('../community-content.mjs');
  assert.equal(sanitizeCommunityText('That was FUCKing fun'), 'That was *** fun');
  assert.equal(sanitizeCommunityText('That was shit!'), 'That was ***!');
  assert.equal(sanitizeCommunityText('A classic puzzle'), 'A classic puzzle');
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
    communityErrorMessage({ code: 'storage/unauthorized', message: 'bucket denied' }),
    'GIF uploads are unavailable right now. You can still send a text message.'
  );
  assert.equal(
    communityErrorMessage({ code: 'unknown', message: 'private backend detail' }, 'load chat messages'),
    "We couldn't load chat messages right now. Please try again later."
  );
});

test('accepts only HTTPS direct GIF URLs from the approved media hosts', async () => {
  const { isAllowedGifUrl } = await import('../community-content.mjs');
  assert.equal(isAllowedGifUrl('https://media.tenor.com/abc/tenor.gif'), true);
  assert.equal(isAllowedGifUrl('https://i.giphy.com/xyz.gif'), true);
  assert.equal(isAllowedGifUrl('https://tenor.com/view/abc'), false);
  assert.equal(isAllowedGifUrl('http://media.tenor.com/abc/tenor.gif'), false);
  assert.equal(isAllowedGifUrl('https://media.tenor.com.evil.test/abc/tenor.gif'), false);
  assert.equal(isAllowedGifUrl('https://media.giphy.com/abc/image.png'), false);
  assert.equal(isAllowedGifUrl('https://user@media.tenor.com/abc/tenor.gif'), false);
});

test('creates Firestore-safe room IDs from root and nested game paths', async () => {
  const { communityGameId } = await import('../community-content.mjs');
  assert.equal(communityGameId('/games/moto-x3m.html'), 'games_moto-x3m.html');
  assert.equal(communityGameId('/moto-road-rash.html'), 'moto-road-rash.html');
  assert.equal(communityGameId('/'), 'game');
});

test('accepts only small GIF image files for chat uploads', async () => {
  const { isAllowedGifFile } = await import('../community-content.mjs');
  const gif = { type: 'image/gif', size: 1024, name: 'reaction.gif' };
  assert.equal(isAllowedGifFile(gif), true);
  assert.equal(isAllowedGifFile({ ...gif, type: 'image/png' }), false);
  assert.equal(isAllowedGifFile({ ...gif, name: 'reaction.png' }), false);
  assert.equal(isAllowedGifFile({ ...gif, size: 5 * 1024 * 1024 + 1 }), false);
});
