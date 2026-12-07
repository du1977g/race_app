'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');
const source = readFileSync(join(__dirname, '..', 'race-engine.js'), 'utf8');

function setup() {
  // A deterministic seed keeps the combined sine waves reproducible.
  const values = [0, 4294967295, 2147483648, 2147483648, 2147483648];
  const context = vm.createContext({module: {exports: {}},
    crypto: {getRandomValues(array) { array.fill(values.shift() ?? 2147483648); return array; }}});
  vm.runInContext(source, context);
  const race = context.module.exports.createRace({});
  race.randomizeStartPositions();race.prepare(.75);
  return race;
}

test('カウントダウン中は風だけが通常どおり変化し、艇はスターボードで停止する', () => {
  const race = setup();
  const positions = race.boats.map(boat => [boat.x, boat.y, boat.trail.length]);
  const initialWind = race.wind;
  for (const elapsed of [0, 1, 2, 2.999, 3]) {
    race.advanceCountdown(elapsed);
    assert.equal(race.time, 0);
    assert.deepEqual(race.boats.map(boat => [boat.x, boat.y, boat.trail.length]), positions);
    for (const boat of race.boats) {
      assert.equal(boat.side, 1);assert.equal(boat.turning, false);
      const local=boat.localWind?((boat.localWind.direction+180)%360)-180:race.wind;
      const difference=boat.heading-(local-55)*Math.PI/180;
      assert.ok(Math.abs(Math.atan2(Math.sin(difference),Math.cos(difference)))<1e-12);
    }
  }
  assert.notEqual(race.wind, initialWind);
});

test('スタート時はカウントダウン中の風を引き継ぎ、レース時間は0秒から始まる', () => {
  const race = setup(), reference = setup();
  race.advanceCountdown(3);
  const startingWind = race.wind;
  race.step(0, 0, 640, 480);
  assert.equal(race.wind, startingWind);
  race.step(.05, .05, 640, 480);
  reference.advanceCountdown(3);
  reference.step(.05, 0, 640, 480);
  assert.equal(race.wind, reference.wind);
  assert.equal(race.speed, reference.speed);
  assert.equal(race.time, .05);
});

test('再戦の準備でカウントダウンの風の経過時間をリセットする', () => {
  const race = setup();
  race.advanceCountdown(3);race.step(10, .05, 640, 480);
  race.prepare(.75);
  assert.equal(race.time, 0);
  assert.ok(race.boats.every(boat => boat.side === 1 && boat.y === .87));
  const initial = race.wind;
  race.advanceCountdown(0);
  assert.equal(race.wind, initial);
});
