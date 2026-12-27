const key = 'krikbuzz:scorecard:v1';

export function loadScorecard() {
  try {
    const snapshot = JSON.parse(globalThis.localStorage.getItem(key));
    if (snapshot && Number.isFinite(snapshot.savedAt) && Number.isSafeInteger(snapshot.card?.lastSeq) &&
        Array.isArray(snapshot.teams) && snapshot.teams.every(team => typeof team?.name === 'string') &&
        Array.isArray(snapshot.card.innings) && snapshot.card.innings.length &&
        snapshot.card.innings.every(innings => Array.isArray(innings?.players) &&
          innings.players.every(player => typeof player?.name === 'string'))) return snapshot;
  } catch {
    // Offline storage is optional when the browser blocks persistence.
  }
  return null;
}

export function saveScorecard(match, card) {
  if (!card?.innings.length || !Number.isSafeInteger(card.lastSeq) || card.cycleId !== match.cycleId) return;
  try {
    const previous = loadScorecard();
    if (previous?.matchId === match.id && previous.card.lastSeq >= card.lastSeq) return;
    globalThis.localStorage.setItem(key, JSON.stringify({
      matchId: match.id,
      teams: match.teams.map(({ id, name, shortName }) => ({ id, name, shortName })),
      card,
      savedAt: Date.now(),
    }));
  } catch {
    // A storage error must not interrupt the live scorecard.
  }
}
