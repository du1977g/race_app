'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createRace, validateBoatSettings, defaultBoatSettings} = require('../race-engine');

test('タックは1秒間位置を保ち、完了後に移動を再開する', () => {
  const race = createRace({spatialSpeed: false, seed: 42, windSettings: {amplitude: 0, period: 20, irregularity: 0}});
  race.randomizeStartPositions(); race.prepare(.75);
  race.boats.forEach(b => {b.human = true;});
  const boat = race.boats[0], x = boat.x, y = boat.y;
  assert.equal(race.maneuver(boat), true);
  for (let i = 1; i <= 20; i++) {
    race.step(i * .05, .05, 640, 480);
    assert.equal(boat.x, x); assert.equal(boat.y, y);
    assert.equal(boat.turning, i < 20);
  }
  race.step(1.05, .05, 640, 480);
  assert.notEqual(boat.y, y);
});

test('初期設定のジャイブは1秒間、通常の半分の速さで前進する', () => {
  const race = createRace({spatialSpeed: false, seed: 42, windSettings: {amplitude: 0, period: 20, irregularity: 0}});
  race.randomizeStartPositions(); race.prepare(.75);
  race.boats.forEach(b => {b.retired = true;});
  const boat = race.boats[0];
  Object.assign(boat, {retired: false, human: true, leg: 'downwind', x: .5, y: .45, heading: null});
  assert.equal(race.maneuver(boat), true);
  let distance = 0, normalDistance = 0;
  for (let i = 1; i <= 20; i++) {
    const x = boat.x, y = boat.y;
    race.step(i * .05, .05, 640, 480);
    const moved = Math.hypot((boat.x-x)*640, (boat.y-y)*480);
    assert.ok(moved > 0);
    distance += moved;
    normalDistance += .0334 * (race.speed/12) * 1.5 * 480 * .05;
    assert.equal(boat.turning, i < 20);
  }
  assert.ok(Math.abs(distance-normalDistance*.5) < 1e-9);
  const x = boat.x, y = boat.y;
  race.step(1.05, .05, 640, 480);
  assert.ok(Math.abs(Math.hypot((boat.x-x)*640,(boat.y-y)*480)-.0334*(race.speed/12)*1.5*480*.05)<1e-9);
});

test('設定した上り・下り角度と旋回時間を使用する', () => {
  const race = createRace({spatialSpeed: false, seed: 42, windSettings: {amplitude: 0, period: 20, irregularity: 0}});
  const boatSettings = {upwindAngle: 45, downwindAngle: 20, tackSeconds: .3, jibeSeconds: .7};
  for (const [leg, angle, steps] of [['upwind', -45, 6], ['downwind', 200, 14]]) {
    race.prepare(.75, {boatSettings});
    const boat = race.boats[0];
    race.boats.slice(1).forEach(other => { other.retired = true; });
    Object.assign(boat, {x: .5, y: .45, side:1, leg});
    race.advanceCountdown(0);
    assert.ok(Math.abs(boat.heading * 180 / Math.PI - angle) < 1e-9);
    assert.equal(race.maneuver(boat), true);
    for (let i = 1; i <= steps; i++) {
      race.step(i * .05, .05, 640, 480);
      assert.equal(boat.turning, i < steps);
    }
    const target = leg === 'upwind' ? 45 : 160;
    assert.ok(Math.abs(boat.heading * 180 / Math.PI - target) < 1e-9);
  }
});

test('艇の設定は初期値を補い、範囲外と刻み外の値を拒否する', () => {
  assert.deepEqual(validateBoatSettings(), defaultBoatSettings);
  for (const settings of [{pumpCount: 0}, {pumpCount: 9}, {pumpCount: 1.5}, {upwindAngle: 90},
    {downwindAngle: -1}, {tackSeconds: .15}, {jibeSeconds: 0}, {jibeSeconds: '2'}, null]) {
    assert.throws(() => validateBoatSettings(settings), RangeError);
  }
});
