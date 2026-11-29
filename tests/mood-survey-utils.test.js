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
