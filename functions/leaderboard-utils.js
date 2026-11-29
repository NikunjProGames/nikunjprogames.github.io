function safeCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function playerScore(profile = {}) {
  return Math.max(
    safeCount(profile.pleyzScore),
    safeCount(profile.score),
    safeCount(profile.points)
  );
}

function playerGamesPlayed(profile = {}) {
  return Math.max(safeCount(profile.gamesPlayed), safeCount(profile.games));
}

function mergeLeaderboardDocuments(documents) {
  const entries = new Map();
  for (const document of documents) {
    const data = document.data() || {};
    const uid = String(document.id);
    const existing = entries.get(uid);
    const username = data.username || data.displayName || data.name || existing?.username || 'Player';
    entries.set(uid, {
      uid,
      username: String(username).trim().slice(0, 40) || 'Player',
      pleyzScore: Math.max(existing?.pleyzScore || 0, playerScore(data)),
      gamesPlayed: Math.max(existing?.gamesPlayed || 0, playerGamesPlayed(data))
    });
  }
  return [...entries.values()].sort((first, second) =>
    second.pleyzScore - first.pleyzScore
    || second.gamesPlayed - first.gamesPlayed
    || first.uid.localeCompare(second.uid)
  );
}

module.exports = { mergeLeaderboardDocuments, playerGamesPlayed, playerScore };
