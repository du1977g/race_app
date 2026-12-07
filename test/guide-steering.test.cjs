'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');
const {markGuideLines, hullOutline} = require('../race-engine');

const width = 640, height = 480, dt = .05;
const source = readFileSync(join(__dirname, '..', 'race-engine.js'), 'utf8');
function setup(wind = 0, leg = 'upwind') {
  const context = vm.createContext({module: {exports: {}},
    crypto: {getRandomValues(values) { values.fill(2147483648); return values; }}});
  // Expose the real fleet step in this test only, so boundary cases can use a
  // fixed wind without the random wind sequence changing it during a turn.
  vm.runInContext(source.replace('return {boats,markApproach,', 'return {advanceFleet,boats,markApproach,'), context);
  const race = context.module.exports.createRace({spatialSpeed:false});
  race.randomizeStartPositions();
  race.prepare(height / width);
  Object.assign(race.markApproach, {left: .5, right: .54125, y: .16});
  race.boats.forEach(boat => { boat.retired = true; });
  const boat = race.boats[0];
  Object.assign(boat, {retired: false, human: true, leg});
  let time = 0;
  function step() {
    time += dt;
    race.setViewState({time, wind, speed: 12});
    race.advanceFleet(dt, width, height);
  }
  return {race, boat, step};
}
function placeOnRay(race, boat, side, offset = 150, gap = 0) {
  const line = markGuideLines(race.markApproach, width, height).find(line => line.side === side);
  boat.x = (line.x + side * offset) / width;
  boat.y = (line.y + offset * line.dy / Math.abs(line.dx) + gap) / height;
  return line;
}
function gapToRay(boat, line) {
  return boat.y * height - line.y - (boat.x * width - line.x) * line.dy / line.dx;
}

test('描画と操舵は左右70度・左側5px下・右側10px上の同じ境界を使う', () => {
  const lines = markGuideLines({left: .5, y: .16}, width, height);
  const hullLength = hullOutline[1][1] - hullOutline[0][1];
  assert.equal(lines[0].y, .16 * height + 5);
  assert.equal(lines[1].y, .16 * height - hullLength + 10);
  for (const line of lines) assert.ok(Math.abs(Math.atan2(line.dx, line.dy) * 180 / Math.PI - line.side * 70) < 1e-9);
});

test('プレイヤー艇とCPU艇は初回・再戦とも全艇スターボードで待機する', () => {
  const {race} = setup();
  for (let round = 0; round < 2; round++) {
    race.boats.forEach((boat, slot) => {
      boat.human = slot % 2 === 0;
      boat.side = -1;boat.startTack = -1;boat.turning = true;
    });
    race.prepare(height / width);
    for (const boat of race.boats) {
      assert.equal(boat.side, 1);
      assert.equal(boat.startTack, 1);
      assert.equal(boat.turning, false);
    }
  }
});

test('上りは両側とも角度を落とし、黒線に沿って上マークに近づく', () => {
  for (const side of [-1, 1]) {
    const {race, boat, step} = setup();
    boat.side = side;
    const line = placeOnRay(race, boat, side);
    const start = Math.hypot((boat.x - .5) * width, (boat.y - .16) * height);
    for (let i = 0; i < 80; i++) {
      step();
      assert.ok(gapToRay(boat, line) >= -1e-6);
      assert.ok(Math.abs(boat.heading * 180 / Math.PI + side * 70) < 1e-9);
      assert.equal(boat.turning, false);
    }
    assert.ok(Math.hypot((boat.x - .5) * width, (boat.y - .16) * height) < start);
  }
});

test('線沿いに目標へ進めないタックでは自動タックし、旋回中も越境しない', () => {
  for (const side of [-1, 1]) {
    const {race, boat, step} = setup(-side * 30);
    boat.side = -side;
    const line = placeOnRay(race, boat, side, 150, .01);
    step();
    assert.equal(boat.side, side);
    assert.equal(boat.turning, true);
    for (let i = 0; i < 80; i++) {
      step();
      assert.ok(gapToRay(boat, line) >= -1e-6);
    }
    assert.equal(boat.turning, false);
    assert.ok(gapToRay(boat, line) > 1);
  }
});

test('反対タックから線に達すると、タック後に線に沿って帆走する', () => {
  for (const side of [-1, 1]) {
    const {race, boat, step} = setup();
    boat.side = -side;
    const line = placeOnRay(race, boat, side);
    for (let i = 0; i < 80; i++) {
      step();
      assert.ok(gapToRay(boat, line) >= -1e-6);
    }
    assert.equal(boat.side, side);
    assert.equal(boat.turning, false);
    assert.ok(Math.abs(boat.heading * 180 / Math.PI + side * 70) < 1e-9);
  }
});

test('下りで線を越える進路になった場合はフィニッシュへ向けてジャイブする', () => {
  // A larger wind shift exercises the crossing condition on a downwind leg.
  for (const side of [-1, 1]) {
    const {race, boat, step} = setup(-side * 60, 'downwind');
    boat.side = -side;
    const line = placeOnRay(race, boat, side, 150, .01);
    const previousY = boat.y;
    const previousDistance = Math.hypot((boat.x - .5) * width, (boat.y - .87) * height);
    step();
    assert.equal(boat.side, side);
    for (let i = 0; i < 80; i++) {
      step();
      assert.ok(gapToRay(boat, line) >= -1e-6);
    }
    assert.equal(boat.turning, false);
    assert.ok(boat.y > previousY);
    assert.ok(Math.hypot((boat.x - .5) * width, (boat.y - .87) * height) < previousDistance);
  }
});

test('風上側にいる艇の航路と、点線の延長上だけの航路は制限しない', () => {
  const {race, boat, step} = setup();
  boat.side = 1;
  placeOnRay(race, boat, 1, 150, -10);
  step();
  assert.ok(Math.abs(boat.heading * 180 / Math.PI + 55) < 1e-9);
  boat.x = .5;
  boat.y = .5;
  step();
  assert.ok(Math.abs(boat.heading * 180 / Math.PI + 55) < 1e-9);
});

test('線に沿って航行した後も上マークを回航できる', () => {
  for (const side of [-1, 1]) {
    const {race, boat, step} = setup();
    boat.side = side;
    placeOnRay(race, boat, side, 150);
    for (let i = 0; i < 2000 && boat.leg === 'upwind'; i++) step();
    assert.equal(boat.leg, 'downwind');
    assert.equal(boat.markRoute, null);
    for (let i = 0; i < 2500 && !race.raceEnded(boat); i++) step();
    assert.ok(boat.finishAt != null);
  }
});

for (const profiled of [false, true]) test('風向変化・CPU操舵・回航中も線を越えず、異なる画面サイズで完走する（個性あり: ' + profiled + '）', () => {
  for (const [w, h] of [[640, 480], [362, 360], [1100, 500]]) {
    for (const seed of [7, 8, 10]) {
      let state = seed;
      const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
      const math = Object.create(Math);
      math.random = random;
      const context = vm.createContext({module: {exports: {}}, Math: math,
        crypto: {getRandomValues(values) {
          for (let i = 0; i < values.length; i++) values[i] = Math.floor(random() * 4294967296);
          return values;
        }}});
      vm.runInContext(source, context);
      const race = context.module.exports.createRace({cpuProfiles: profiled});
      race.randomizeStartPositions();
      race.prepare(h / w);
      race.boats[0].human = false;
      const lines = markGuideLines(race.markApproach, w, h);
      for (let step = 1; step <= 6000 && !race.boats.every(race.raceEnded); step++) {
        const previous = race.boats.map(boat => ({x: boat.x * w, y: boat.y * h, trailLength: boat.trail.length}));
        race.step(step * dt, dt, w, h);
        race.boats.forEach((boat, index) => {
          let before = previous[index];
          const x = boat.x * w, y = boat.y * h;
          assert.ok(Number.isFinite(x) && Number.isFinite(y));
          if (boat.leg === 'upwind' && !boat.markRoute) {
            const boundary = x < lines[0].x ? lines[0] : lines[1];
            const boundaryY = boundary.y + (x - boundary.x) * boundary.dy / boundary.dx;
            assert.ok(y >= boundaryY - 1e-6,
              `${w}x${h}, seed ${seed}, ${boat.name}, step ${step}: bypassed rounding at a guide endpoint`);
          }
          // A rounding tick can pass multiple curve corners; check every actual
          // subsegment, including the guide endpoint, rather than its shortcut.
          for (const point of boat.trail.slice(before.trailLength)) {
            const x = point.x * w, y = point.y * h;
            for (const line of lines) {
              const slope = line.dy / line.dx;
              const from = before.y - line.y - (before.x - line.x) * slope;
              const to = y - line.y - (x - line.x) * slope;
              if (from >= -1e-6 && to < -1e-6) {
                const hitX = before.x + (x - before.x) * Math.max(0, from) / (from - to);
                assert.ok(line.side * (hitX - line.x) < -1e-6,
                  `${w}x${h}, seed ${seed}, ${boat.name}, step ${step}: crossed a guide`);
              }
            }
            before = {x, y};
          }
        });
      }
      assert.ok(race.boats.every(boat => boat.finishAt != null), `${w}x${h}, seed ${seed}: fleet must finish`);
    }
  }
});
