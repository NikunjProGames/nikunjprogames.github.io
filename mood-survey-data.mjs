const allowedMoods = new Set([
  'intense', 'think', 'tired', 'challenge', 'weird', 'quick', 'together'
]);

export function buildSurveySubmission(games, answers) {
  if (!Array.isArray(games) || games.length !== 20 || !answers || typeof answers !== 'object') {
    throw new Error('Complete all 20 survey questions before submitting.');
  }

  const gameIds = [];
  const classifications = [];
  const seen = new Set();
  for (const game of games) {
    const gameId = String(game?.id ?? '').trim();
    const answer = answers[gameId];
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(gameId) || seen.has(gameId)) {
      throw new Error('A valid game ID is required for every survey answer.');
    }
    if (answer && Array.isArray(answer.moods)) {
      if (answer.categories !== undefined || !answer.moods.length) {
        throw new Error('Choose moods only, with at least one mood for every game.');
      }
      const moodValues = [...new Set(answer.moods.map(value => String(value)))];
      moodValues.forEach(value => {
        if (!allowedMoods.has(value)) throw new Error('Choose valid moods for every game.');
        classifications.push(`${gameId}:${value}`);
      });
    } else {
      if (answer?.type !== 'mood' || !allowedMoods.has(String(answer?.value))) {
        throw new Error('Choose a valid mood for every game.');
      }
      classifications.push(`${gameId}:${answer.value}`);
    }
    seen.add(gameId);
    gameIds.push(gameId);
  }

  return { gameIds, classifications };
}
