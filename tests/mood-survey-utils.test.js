const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSurveyAnswers, normalizeSurveyGames } = require('../functions/mood-survey-utils');

const games = Array.from({ length: 20 }, (_, index) => ({
  id: String(index + 1),
  name: `Game ${index + 1}`
}));

test('requires 20 unique survey games', () => {
  assert.equal(normalizeSurveyGames(games).length, 20);
  assert.throws(() => normalizeSurveyGames(games.slice(0, 19)));
  assert.throws(() => normalizeSurveyGames([...games.slice(0, 19), games[0]]));
});

test('accepts a complete set of allowed classifications only', () => {
  const answers = games.map((game, index) => ({
    gameId: game.id,
    type: index % 2 ? 'category' : 'mood',
    value: index % 2 ? 'puzzle' : 'think'
  }));
  assert.equal(normalizeSurveyAnswers(answers, games).length, 20);
  assert.throws(() => normalizeSurveyAnswers(answers.slice(0, 19), games));
  assert.throws(() => normalizeSurveyAnswers(
    answers.map((answer, index) => index ? answer : { ...answer, value: 'unsafe' }),
    games
  ));
});

test('keeps optional categories separate from required moods', () => {
  const answers = games.map(game => ({
    gameId: game.id,
    moods: ['think', 'quick'],
    categories: game.id === '20' ? [] : ['puzzle']
  }));
  const normalized = normalizeSurveyAnswers(answers, games);
  assert.equal(normalized.length, 20);
  assert.deepEqual(normalized[0].moods, ['think', 'quick']);
  assert.deepEqual(normalized[19].categories, []);
});

test('builds ordered Firestore survey data from all 20 valid answers', async () => {
  const { buildSurveySubmission } = await import('../mood-survey-data.mjs');
  const answers = Object.fromEntries(games.map((game, index) => [
    game.id,
    { type: index % 2 ? 'category' : 'mood', value: index % 2 ? 'puzzle' : 'think' }
  ]));
  const result = buildSurveySubmission(games, answers);
  assert.deepEqual(result.gameIds, games.map(game => game.id));
  assert.deepEqual(result.classifications, games.map((game, index) =>
    index % 2 ? 'category:puzzle' : 'mood:think'
  ));
});

test('rejects incomplete or invalid client-side survey answers', async () => {
  const { buildSurveySubmission } = await import('../mood-survey-data.mjs');
  const answers = Object.fromEntries(games.map(game => [game.id, { type: 'mood', value: 'think' }]));
  assert.throws(() => buildSurveySubmission(games.slice(0, 19), answers));
  assert.throws(() => buildSurveySubmission(games, { ...answers, '20': { type: 'mood', value: 'unknown' } }));
  assert.throws(() => buildSurveySubmission([...games.slice(0, 19), games[0]], answers));
});
