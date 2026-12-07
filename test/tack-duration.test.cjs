'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createRace} = require('../race-engine');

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

test('ジャイブは2秒間前進し、航走距離は通常の1秒分少なくなる', () => {
  const race = createRace({spatialSpeed: false, seed: 42, windSettings: {amplitude: 0, period: 20, irregularity: 0}});
  race.randomizeStartPositions(); race.prepare(.75);
  race.boats.forEach(b => {b.retired = true;});
  const boat = race.boats[0];
  Object.assign(boat, {retired: false, human: true, leg: 'downwind', x: .5, y: .45, heading: null});
  assert.equal(race.maneuver(boat), true);
  let distance = 0, normalDistance = 0;
  for (let i = 1; i <= 40; i++) {
    const x = boat.x, y = boat.y;
    race.step(i * .05, .05, 640, 480);
    const moved = Math.hypot((boat.x-x)*640, (boat.y-y)*480);
    assert.ok(moved > 0);
    distance += moved;
    normalDistance += .0334 * (race.speed/12) * 1.5 * 480 * .05;
    assert.equal(boat.turning, i < 40);
  }
  assert.ok(Math.abs(distance-normalDistance*.5) < 1e-9);
  const x = boat.x, y = boat.y;
  race.step(2.05, .05, 640, 480);
  assert.ok(Math.abs(Math.hypot((boat.x-x)*640,(boat.y-y)*480)-.0334*(race.speed/12)*1.5*480*.05)<1e-9);
});
