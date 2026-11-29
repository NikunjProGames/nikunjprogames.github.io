const allowedClassifications = new Set([
  'mood:intense',
  'mood:think',
  'mood:tired',
  'mood:challenge',
  'mood:weird',
  'mood:quick',
  'mood:together',
  'category:action',
  'category:adventure',
  'category:arcade',
  'category:casual',
  'category:horror',
  'category:multiplayer',
  'category:puzzle',
  'category:racing',
  'category:sports',
  'category:strategy'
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
    if (answer && Array.isArray(answer.moods) && Array.isArray(answer.categories)) {
      if (!answer.moods.length) throw new Error('Choose at least one mood for every game.');
      const moodValues = [...new Set(answer.moods.map(value => String(value)))];
      const categoryValues = [...new Set(answer.categories.map(value => String(value)))];
      moodValues.forEach(value => {
        const classification = `mood:${value}`;
        if (!allowedClassifications.has(classification)) throw new Error('Choose valid moods for every game.');
        classifications.push(classification);
      });
      categoryValues.forEach(value => {
        const classification = `category:${value}`;
        if (!allowedClassifications.has(classification)) throw new Error('Choose valid categories for every game.');
        classifications.push(classification);
      });
    } else {
      const classification = `${answer?.type}:${answer?.value}`;
      if (!allowedClassifications.has(classification)) {
        throw new Error('Choose a valid mood for every game.');
      }
      classifications.push(classification);
    }
    seen.add(gameId);
    gameIds.push(gameId);
  }

  return { gameIds, classifications };
}
