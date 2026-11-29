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
    const classification = `${answer?.type}:${answer?.value}`;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(gameId)
      || seen.has(gameId)
      || !allowedClassifications.has(classification)) {
      throw new Error('Choose a valid mood or category for every game.');
    }
    seen.add(gameId);
    gameIds.push(gameId);
    classifications.push(classification);
  }

  return { gameIds, classifications };
}
