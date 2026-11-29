const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeLeaderboardDocuments, playerGamesPlayed, playerScore } = require('../functions/leaderboard-utils');

function document(id, data) {
  return { id, data: () => data };
}

test('merges current and legacy scores for the same player without losing the highest values', () => {
  const entries = mergeLeaderboardDocuments([
    document('player-a', { uid: 'player-a', username: 'Current Name', pleyzScore: 8, gamesPlayed: 4 }),
    document('player-a', { score: 19, games: 12 }),
    document('player-b', { displayName: 'Legacy Player', points: 15, games: 3 })
  ]);

  assert.deepEqual(entries, [
    { uid: 'player-a', username: 'Current Name', pleyzScore: 19, gamesPlayed: 12 },
    { uid: 'player-b', username: 'Legacy Player', pleyzScore: 15, gamesPlayed: 3 }
  ]);
});

test('normalizes invalid legacy score fields to zero', () => {
  assert.equal(playerScore({ pleyzScore: -1, score: '42', points: 6 }), 6);
  assert.equal(playerGamesPlayed({ gamesPlayed: 2.5, games: 7 }), 7);
});
