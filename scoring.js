(function(exports) {
'use strict';

function createSeries() { return {entries: [], races: []}; }

function recordRace(series, id, entrants, boats) {
  if (series.races.some(race => race.id === id)) return false;
  // Rule 90.3(a): at least one boat must sail the course to score the race.
  if (!boats.some(boat => boat.finishAt != null && !boat.retired && !boat.missedFinish)) return false;
  for (const entrant of entrants) {
    if (!series.entries.some(entry => entry.id === entrant.id)) series.entries.push({...entrant});
  }
  series.races.push({id, results: entrants.map((entrant, slot) => {
    const boat = boats[slot];
    return {id: entrant.id, finishAt: boat.finishAt ?? null,
      ...(boat.finishedUnderTemporaryHelm && {finishedUnderTemporaryHelm: true}),
      status: boat.retired ? 'RET' : boat.missedFinish || boat.finishAt == null ? 'DNF' : ''};
  })});
  return true;
}

function standings(series) {
  const penalty = series.entries.length + 1;
  const races = series.races.map(race => {
    const finishers = race.results.filter(result => !result.status && result.finishAt != null)
      .sort((a, b) => a.finishAt - b.finishAt);
    return new Map(series.entries.map(entry => {
      const result = race.results.find(result => result.id === entry.id);
      if (!result || result.status) return [entry.id, {points: penalty, status: result?.status || 'DNC'}];
      const first = finishers.findIndex(other => other.finishAt === result.finishAt);
      const tied = finishers.filter(other => other.finishAt === result.finishAt).length;
      return [entry.id, {points: first + (tied + 1) / 2, status: '',
        ...(result.finishedUnderTemporaryHelm && {finishedUnderTemporaryHelm: true})}];
    }));
  });
  const rows = series.entries.map(entry => {
    const scores = races.map(race => ({...race.get(entry.id), excluded: false}));
    // Series arrangement under A2.1: one discard per five scored races.
    // For equal worst scores, discard the earlier race first.
    const discardCount = Math.floor(scores.length / 5);
    const worstFirst = scores.map((score, index) => ({score, index}))
      .sort((a, b) => b.score.points - a.score.points || a.index - b.index);
    for (const {score} of worstFirst.slice(0, discardCount)) {
      score.excluded = true;
    }
    return {...entry, scores, gross: scores.reduce((sum, score) => sum + score.points, 0),
      total: scores.reduce((sum, score) => sum + (score.excluded ? 0 : score.points), 0)};
  });
  function compare(a, b) {
    if (a.total !== b.total) return a.total - b.total;
    const best = row => row.scores.filter(score => !score.excluded).map(score => score.points).sort((x, y) => x - y);
    const left = best(a), right = best(b);
    for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return left[i] - right[i];
    for (let i = a.scores.length - 1; i >= 0; i--) {
      if (a.scores[i].points !== b.scores[i].points) return a.scores[i].points - b.scores[i].points;
    }
    return 0;
  }
  rows.sort(compare);
  rows.forEach((row, index) => { row.rank = index && compare(rows[index - 1], row) === 0 ? rows[index - 1].rank : index + 1; });
  return rows;
}

Object.assign(exports, {createSeries, recordRace, standings});
})(typeof module === 'object' ? module.exports : (globalThis.RaceScoring = {}));
