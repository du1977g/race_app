'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');
const {createSeries, recordRace, standings} = require('../scoring');
const entries = ['a', 'b', 'c', 'd', 'e'].map(id => ({id, name: id}));
const finish = finishAt => ({finishAt});

test('A4/A5/A7: 順位点・同着平均・DNF・RETを採点する', () => {
  const series = createSeries();
  recordRace(series, 1, entries, [finish(10), finish(10), finish(12), {missedFinish: true}, {retired: true}]);
  const rows = new Map(standings(series).map(row => [row.id, row]));
  assert.equal(rows.get('a').gross, 1.5);
  assert.equal(rows.get('b').gross, 1.5);
  assert.equal(rows.get('c').gross, 3);
  assert.deepEqual(rows.get('d').scores[0], {points: 6, status: 'DNF', excluded: false});
  assert.equal(rows.get('a').total, 1.5);
  assert.equal(rows.get('e').scores[0].status, 'RET');
  assert.equal(rows.get('a').rank, rows.get('b').rank);
});

test('5レース成立で最悪点を1件除外し、同点なら先のレースを除外する', () => {
  const series = createSeries();
  for (const [id, times] of [[1, [30, 10, 20, 40, 50]], [2, [30, 10, 20, 40, 50]], [3, [10, 20, 30, 40, 50]]]) {
    recordRace(series, id, entries, times.map(finish));
  }
  for (const id of [4, 5]) recordRace(series, id, entries, [10, 20, 30, 40, 50].map(finish));
  const row = standings(series).find(row => row.id === 'a');
  assert.equal(row.gross, 9);
  assert.equal(row.total, 6);
  assert.deepEqual(row.scores.map(score => score.excluded), [true, false, false, false, false]);
});

test('成立レース数の境界で0・1・2・3カットへ切り替わり、最悪点から除外する', () => {
  const series = createSeries();
  const points = [];
  for (let count = 1; count <= 20; count++) {
    const place = (count - 1) % 5 + 1;
    const times = [place * 10, ...[10, 20, 30, 40, 50].filter(time => time !== place * 10)];
    recordRace(series, count, entries, times.map(finish));
    points.push(place);
    const row = standings(series).find(row => row.id === 'a');
    const cuts = Math.floor(count / 5);
    assert.equal(row.scores.filter(score => score.excluded).length, cuts, count + ' races');
    const gross = points.reduce((sum, point) => sum + point, 0);
    const removed = [...points].sort((a, b) => b - a).slice(0, cuts).reduce((sum, point) => sum + point, 0);
    assert.equal(row.gross, gross);
    assert.equal(row.total, gross - removed, count + ' races');
  }
});

test('複数カットでも同じ最悪点は先のレースから除外する', () => {
  const series = createSeries();
  for (let id = 1; id <= 15; id++) recordRace(series, id, entries, [50, 10, 20, 30, 40].map(finish));
  const row = standings(series).find(row => row.id === 'a');
  assert.deepEqual(row.scores.map((score, index) => score.excluded ? index : null).filter(index => index !== null), [0, 1, 2]);
  assert.equal(row.total, 60);
});

test('A8.1: 合計同点は除外後の成績を良い順に比較する', () => {
  const series = createSeries();
  recordRace(series, 1, entries, [10, 20, 30, 40, 50].map(finish));
  recordRace(series, 2, entries, [30, 20, 10, 40, 50].map(finish));
  recordRace(series, 3, entries, [50, 40, 30, 20, 10].map(finish));
  for (const id of [4, 5]) recordRace(series, id, entries, [10, 10, 30, 40, 50].map(finish));
  const rows = standings(series);
  const a = rows.find(row => row.id === 'a'), b = rows.find(row => row.id === 'b');
  assert.equal(a.total, b.total);
  assert.ok(a.rank < b.rank);
});

test('A8.2: 同じ成績の組合せなら除外レースも含め最終レースから比較する', () => {
  const series = createSeries();
  recordRace(series, 1, entries, [10, 20, 30, 40, 50].map(finish));
  recordRace(series, 2, entries, [20, 10, 30, 40, 50].map(finish));
  for (const id of [3, 4, 5]) recordRace(series, id, entries, [50, 50, 10, 20, 30].map(finish));
  const rows = standings(series).filter(row => row.id === 'a' || row.id === 'b');
  assert.equal(rows[0].id, 'b');
  assert.equal(rows[1].id, 'a');
});

test('A2.2/A5: 途中参加・欠場はシリーズ参加艇数＋1点になる', () => {
  const series = createSeries();
  recordRace(series, 1, entries, [10, 20, 30, 40, 50].map(finish));
  recordRace(series, 2, [entries[0], {id: 'new', name: 'new'}], [finish(20), finish(10)]);
  const rows = standings(series);
  const joined = rows.find(row => row.id === 'new');
  const absent = rows.find(row => row.id === 'b');
  assert.equal(joined.scores[0].status, 'DNC');
  assert.equal(joined.scores[0].points, 7);
  assert.equal(absent.scores[1].points, 7);
});

test('完走艇のないレースと同じレースの再受信は追加しない', () => {
  const series = createSeries();
  assert.equal(recordRace(series, 1, entries, entries.map(() => ({retired: true}))), false);
  assert.equal(series.races.length, 0);
  assert.equal(recordRace(series, 2, entries, [10, 20, 30, 40, 50].map(finish)), true);
  assert.equal(recordRace(series, 2, entries, [10, 20, 30, 40, 50].map(finish)), false);
  assert.equal(series.races.length, 1);
  assert.deepEqual(standings(createSeries()), []);
});

test('不成立レース・同じレースの再受信でカット数を増やさない', () => {
  const series = createSeries();
  for (let id = 1; id <= 4; id++) recordRace(series, id, entries, [10, 20, 30, 40, 50].map(finish));
  recordRace(series, 5, entries, entries.map(() => ({retired: true})));
  recordRace(series, 4, entries, [10, 20, 30, 40, 50].map(finish));
  assert.equal(series.races.length, 4);
  assert.equal(standings(series)[0].scores.filter(score => score.excluded).length, 0);
});
