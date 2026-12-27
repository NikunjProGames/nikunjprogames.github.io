const test = require('node:test');
const assert = require('node:assert/strict');
const {
  groupSurveyMoodVotes,
  normalizeSurveyAnswers,
  normalizeSurveyGames
} = require('../functions/mood-survey-utils');

const games = Array.from({ length: 20 }, (_, index) => ({
  id: String(index + 1),
  name: `Game ${index + 1}`
}));

test('requires 20 unique survey games', () => {
  assert.equal(normalizeSurveyGames(games).length, 20);
  assert.throws(() => normalizeSurveyGames(games.slice(0, 19)));
  assert.throws(() => normalizeSurveyGames([...games.slice(0, 19), games[0]]));
});

test('accepts a complete set of valid moods only', () => {
  const answers = games.map((game, index) => ({
    gameId: game.id,
    moods: index % 2 ? ['quick'] : ['think']
  }));
  assert.equal(normalizeSurveyAnswers(answers, games).length, 20);
  assert.throws(() => normalizeSurveyAnswers(answers.slice(0, 19), games));
  assert.throws(() => normalizeSurveyAnswers(
    answers.map((answer, index) => index ? answer : { ...answer, moods: ['unsafe'] }),
    games
  ));
  assert.throws(() => normalizeSurveyAnswers(
    answers.map((answer, index) => index ? answer : { ...answer, categories: ['puzzle'] }),
    games
  ));
});

test('groups mood votes by game for public recommendation aggregates', () => {
  const answers = games.map(game => ({
    gameId: game.id,
    moods: game.id === '1' ? ['think', 'quick'] : ['think']
  }));
  const normalized = normalizeSurveyAnswers(answers, games);
  assert.equal(normalized.length, 20);
  assert.deepEqual(normalized[0].moods, ['think', 'quick']);
  assert.deepEqual(groupSurveyMoodVotes(normalized), {
    think: games.map(game => game.id),
    quick: ['1']
  });
});

test('builds ordered Firestore survey data from all 20 valid answers', async () => {
  const { buildSurveySubmission } = await import('../mood-survey-data.mjs');
  const answers = Object.fromEntries(games.map((game, index) => [
    game.id,
    { moods: index % 2 ? ['quick'] : ['think'] }
  ]));
  const result = buildSurveySubmission(games, answers);
  assert.deepEqual(result.gameIds, games.map(game => game.id));
  assert.deepEqual(result.classifications, games.map((game, index) =>
    `${game.id}:${index % 2 ? 'quick' : 'think'}`
  ));
});

test('rejects incomplete or invalid client-side survey answers', async () => {
  const { buildSurveySubmission } = await import('../mood-survey-data.mjs');
  const answers = Object.fromEntries(games.map(game => [game.id, { moods: ['think'] }]));
  assert.throws(() => buildSurveySubmission(games.slice(0, 19), answers));
  assert.throws(() => buildSurveySubmission(games, { ...answers, '20': { type: 'mood', value: 'unknown' } }));
  assert.throws(() => buildSurveySubmission(games, {
    ...answers,
    '1': { moods: ['think'], categories: ['puzzle'] }
  }));
  assert.throws(() => buildSurveySubmission([...games.slice(0, 19), games[0]], answers));
});
