'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const width = 640, height = 480, markX = 320, markY = .16 * height;
const source = readFileSync(join(__dirname, '..', 'race-engine.js'), 'utf8');
function setup() {
  const context = vm.createContext({module: {exports: {}},
    crypto: {getRandomValues(values) { values.fill(2147483648); return values; }}});
  vm.runInContext(source.replace('return {boats,markApproach,', 'return {advanceFleet,boats,markApproach,'), context);
  const race = context.module.exports.createRace({spatialSpeed:false});
  race.randomizeStartPositions();race.prepare(height / width);
  Object.assign(race.markApproach, {left: .5, right: .54125, y: .16});
  race.boats.forEach(boat => { boat.retired = true; });
  const boat = race.boats[0];boat.retired = false;
  function step(time, dt = .05, speed = 12) {
    race.setViewState({time, wind: 0, speed});race.advanceFleet(dt, width, height);
  }
  return {race, boat, step};
}

test('左右どちらからでも上マークの真上の線に接触すると回航を開始する', () => {
  for (const side of [-1, 1]) for (const distance of [10, 40]) {
    const {race, boat, step} = setup();
    boat.x = (markX + side * 2.1) / width;boat.y = (markY - distance) / height;boat.side = side;
    step(.05);
    assert.ok(boat.markRoute);
    assert.equal(boat.leg, 'upwind');
    assert.equal(boat.side, 1, '進入時のタックにかかわらずスターボードで回航する');
    assert.equal(race.maneuverBlocked(boat), true);
    assert.equal(race.maneuver(boat), false);
  }
});

test('以前の20％・18％の開始位置やマークより下の縦線では開始しない', () => {
  for (const [x, y] of [[markX - 80, .199 * height], [markX + 80, .179 * height], [markX, markY + 15]]) {
    const {boat, step} = setup();
    boat.x = x / width;boat.y = y / height;
    step(.05);
    assert.equal(boat.markRoute, null);
    assert.equal(boat.leg, 'upwind');
  }
});

test('制限線の始点の間を右から左へ進んでも回航に入り、スターボードで下る', () => {
  for (const boosted of [false, true]) {
    const {race, boat, step} = setup();
    Object.assign(boat, {x: (markX + 4) / width, y: (markY + 7) / height, side: 1});
    step(.05);
    if (boosted) assert.equal(race.pump(boat), true);
    let i = 1;
    while (!boat.markRoute && i < 15) step(++i * .05);
    assert.ok(boat.markRoute);
    assert.equal(boat.side, 1);
    const entry = boat.markRoute.points[0];
    assert.ok(Math.abs(entry.x) < 1e-8);
    assert.ok(entry.y > 2 && entry.y <= 5);
    while (boat.markRoute && i < 300) {
      assert.equal(race.maneuver(boat), false);
      assert.equal(boat.side, 1);
      step(++i * .05);
    }
    assert.equal(boat.leg, 'downwind');
    assert.ok(boat.x * width < markX && boat.y * height >= markY);
    assert.equal(boat.side, 1);
  }
});

test('大きな移動でも見えない線を飛び越して回航判定を逃さない', () => {
  const {boat, step} = setup();
  boat.x = (markX + 10) / width;boat.y = (markY - 40) / height;boat.side = 1;
  step(.05, .05, 600);
  assert.ok(boat.markRoute);
  assert.ok(boat.markRoute.startedAt >= 0 && boat.markRoute.startedAt <= .05);
});

test('回航時間ではなく、マークと同じ高さを越えた直後からジャイブできる', () => {
  const {race, boat, step} = setup();
  boat.x = (markX + 2.1) / width;boat.y = (markY - 10) / height;boat.side = 1;
  step(.05);
  assert.ok(boat.markRoute);assert.equal(boat.leg, 'upwind');
  assert.equal(race.maneuverBlocked(boat), true);
  let previousY = boat.y;
  for (let i = 2; i < 1000 && boat.markRoute; i++) {
    previousY = boat.y;step(i * .05);
    if (boat.markRoute) assert.equal(race.maneuverBlocked(boat), true);
  }
  assert.equal(boat.markRoute, null);assert.equal(boat.leg, 'downwind');
  assert.ok(previousY < markY / height);
  assert.ok(boat.y >= markY / height);
  assert.ok(boat.x < markX / width);
  assert.ok(Math.cos(boat.heading) < 0);
  assert.equal(boat.side, 1, '回航後はスターボードで下る');
  assert.ok(Math.abs(boat.heading-210*Math.PI/180)<1e-9);
  assert.equal(race.maneuverBlocked(boat), false);
  assert.equal(race.maneuver(boat), true);
  assert.equal(boat.side, -1, '手動ジャイブでポートへ切り替える');
  assert.equal(boat.turning, true);
});

test('回航中は通常の上りと同じ距離だけ連続して移動し、追加待機はない', () => {
  const {race, boat, step} = setup();
  boat.x = (markX + 2.1) / width;boat.y = (markY - 10) / height;boat.side = 1;
  step(.05);
  let previous = {x: boat.x * width, y: boat.y * height}, maxStep = 0;
  for (let i = 2; i < 1000 && boat.markRoute; i++) {
    step(i * .05);
    const next = {x: boat.x * width, y: boat.y * height};
    maxStep = Math.max(maxStep, Math.hypot(next.x - previous.x, next.y - previous.y));
    previous = next;
  }
  assert.ok(maxStep > 0 && maxStep <= .0334 * height * .05 + 1e-6);
  assert.equal(boat.leg, 'downwind');assert.equal(boat.markRoute, null);
  assert.equal(race.maneuverBlocked(boat), false);
  race.prepare(height / width);
  assert.equal(boat.markRoute, null);assert.equal(boat.leg, 'upwind');
});

test('回航距離と風速に応じて所要時間が変わり、固定時間の加速をしない', () => {
  function run(speed, distanceAboveMark) {
    const {boat, step} = setup();
    boat.x = (markX + 2) / width;boat.y = (markY - distanceAboveMark) / height;boat.side = 1;
    step(.05, .05, speed);
    const route = boat.markRoute,total = route.points.at(-1).distance;
    let time = .05;
    for (let i = 2; i < 2000 && boat.markRoute; i++) {
      const previousDistance = route.distance;
      time = i * .05;step(time, .05, speed);
      assert.ok(Math.abs(route.distance - Math.min(total, previousDistance + .0334 * speed / 12 * height * .05)) < 1e-8);
    }
    assert.equal(boat.markRoute, null);
    const expected = total / (.0334 * speed / 12 * height);
    assert.ok(time >= expected - 1e-6 && time <= expected + .05 + 1e-6);
    return time;
  }
  assert.ok(run(6, 10) > run(12, 10));
  assert.ok(run(12, 40) > run(12, 10));
});

test('上り・下りの移動距離は従来の2倍で、下りと上りの比率は1.5倍', () => {
  const distances = [];
  for (const leg of ['upwind', 'downwind']) {
    const {boat, step} = setup();
    boat.x = .5;boat.y = .5;boat.leg = leg;boat.side = 1;
    step(.05);
    const travelled = Math.hypot((boat.x - .5) * width, (boat.y - .5) * height);
    const previousSpeed = .0167 * height * (leg === 'downwind' ? 1.5 : 1);
    assert.ok(Math.abs(travelled - previousSpeed * 2 * .05) < 1e-8);
    distances.push(travelled);
  }
  assert.ok(Math.abs(distances[1] / distances[0] - 1.5) < 1e-8);
});
