const surveyMoods = new Set([
  'intense', 'think', 'tired', 'challenge', 'weird', 'quick', 'together'
]);
const surveyCategories = new Set([
  'action', 'adventure', 'arcade', 'casual', 'horror',
  'multiplayer', 'puzzle', 'racing', 'sports', 'strategy'
]);

function normalizeSurveyGames(input) {
  if (!Array.isArray(input) || input.length !== 20) {
    throw new Error('Choose exactly 20 games for the survey.');
  }
  const seen = new Set();
  return input.map(game => {
    if (!game || typeof game !== 'object') throw new Error('A survey game is invalid.');
    const id = String(game.id || '').trim();
    const name = String(game.name || '').trim().slice(0, 100);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id) || !name || seen.has(id)) {
      throw new Error('Survey games must have unique ids and names.');
    }
    seen.add(id);
    return { id, name };
  });
}

function normalizeSurveyAnswers(input, games) {
  if (!Array.isArray(input) || input.length !== games.length) {
    throw new Error('Answer every survey question.');
  }
  const allowedIds = new Set(games.map(game => game.id));
  const seen = new Set();
  return input.map(answer => {
    if (!answer || typeof answer !== 'object') throw new Error('A survey answer is invalid.');
    const gameId = String(answer.gameId || '');
    if (!allowedIds.has(gameId) || seen.has(gameId)) {
      throw new Error('A survey answer has an invalid or duplicate game.');
    }
    if (Array.isArray(answer.moods) && Array.isArray(answer.categories)) {
      if (!answer.moods.length || answer.moods.some(value => !surveyMoods.has(String(value)))) {
        throw new Error('Choose at least one valid mood for every game.');
      }
      if (answer.categories.some(value => !surveyCategories.has(String(value)))) {
        throw new Error('Choose only valid categories.');
      }
      seen.add(gameId);
      return {
        gameId,
        moods: [...new Set(answer.moods.map(String))],
        categories: [...new Set(answer.categories.map(String))]
      };
    }
    const type = answer.type;
    const value = String(answer.value || '');
    if ((type === 'mood' && !surveyMoods.has(value))
      || (type === 'category' && !surveyCategories.has(value))
      || !['mood', 'category'].includes(type)) {
      throw new Error('Choose a valid mood or category for every game.');
    }
    seen.add(gameId);
    return { gameId, type, value };
  });
}

module.exports = { normalizeSurveyAnswers, normalizeSurveyGames };
