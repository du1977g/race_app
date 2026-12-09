'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');
const {createRace, defaultWindSettings} = require('../race-engine');

const width = 640, height = 480, dt = .05;
const source = readFileSync(join(__dirname, '../race-engine.js'), 'utf8');
function setup(format = 'A') {
  const context = vm.createContext({module: {exports: {}}, crypto: globalThis.crypto});
  vm.runInContext(source.replace('return {boats,markApproach,', 'return {advanceFleet,boats,markApproach,'), context);
  const race = context.module.exports.createRace({spatialSpeed:false});
  race.randomizeStartPositions();
  race.prepare(height / width, {format, seed:14});
  race.markApproach.left = .5;
  const [boat, ...otherBoats] = race.boats;
  otherBoats.forEach(other => { other.retired = true; });
  let time = 0;
  function step(wind = 0) {
    time += dt;
    race.setViewState({time, wind, speed:12});
    race.advanceFleet(dt, width, height);
  }
  return {race, boat, step};
}

test('プレイヤー艇とCPU艇は再戦でもスターボードで待機し、自動タック表示を消す', () => {
  const {race} = setup();
  for (const format of ['A', 'B']) {
    race.boats.forEach((boat, slot) => {
      Object.assign(boat, {human:slot%2===0, side:-1, startTack:-1, turning:true, autoTackUntil:10});
    });
    race.prepare(height / width, {format});
    for (const boat of race.boats) {
      assert.equal(boat.side, 1);
      assert.equal(boat.startTack, 1);
      assert.equal(boat.turning, false);
      assert.equal(boat.autoTackUntil, 0);
    }
  }
});

test('上マーク側の5分の1に達する前は、以前の制限線を越えても通常の角度で帆走する', () => {
  for (const side of [-1, 1]) {
    const {race, boat, step} = setup();
    const slope = Math.tan(20 * Math.PI / 180);
    const lineY = race.markApproach.y * height + (side<0?5:-10);
    const offset = 235;
    Object.assign(boat, {side, x:.5+side*offset/width, y:(lineY+offset*slope+.1)/height});
    step();
    assert.ok(boat.y*height < lineY+Math.abs(boat.x-.5)*width*slope);
    assert.ok(Math.abs(boat.heading*180/Math.PI+side*55)<1e-9);
    assert.equal(boat.autoTackUntil, 0);
  }
});

test('レースAとBの各上りで、左右から自動タックして上マークを回航する', () => {
  for (const [format,lap] of [['A',1],['B',1],['B',2]]) for (const side of [-1, 1]) {
    const {race, boat, step} = setup(format);
    const y = (.87-race.markApproach.y)*height/5;
    const x = side*(y+15)*Math.tan(55*Math.PI/180);
    Object.assign(boat, {x:.5+x/width, y:race.markApproach.y+y/height+.001, side:-side, lap});
    step();
    assert.equal(boat.side, -side);
    assert.equal(boat.autoTackUntil, 0);
    boat.y=race.markApproach.y+y/height-.001;
    let rounded=false,reachedEastRay=false;
    for(let i=0;i<700&&boat.leg==='upwind';i++){
      step();
      if(boat.markAssist&&!reachedEastRay){
        reachedEastRay=true;
        assert.equal(boat.y,race.markApproach.y);
        assert.ok((boat.x-race.markApproach.left)*width>=8);
      }
      if(boat.markRoute){
        rounded=true;
        assert.equal(boat.side,1);
        assert.equal(boat.turning,false);
      }
    }
    assert.ok(reachedEastRay&&rounded);
    assert.equal(boat.leg, 'downwind');
    assert.equal(boat.lap, lap);
    assert.equal(boat.markAssist, false);
  }
});

test('上りの序盤は横のコース境界でもプレイヤー艇を強制タックさせない', () => {
  const {boat,step}=setup();
  Object.assign(boat,{x:.051,side:1});
  for(let i=0;i<10;i++)step();
  assert.equal(boat.x,.05);
  assert.equal(boat.side,1);
  assert.equal(boat.autoTackUntil,0);
});

test('風向が振れてレイラインを通り過ぎた場合も、上マーク付近の補助で回航できる', () => {
  const {race, boat, step} = setup('B');
  Object.assign(boat, {x:.5+100/width, y:race.markApproach.y+20/height, side:-1, lap:2});
  step();
  assert.equal(boat.markAssist,false);
  for (let i=0; i<700 && boat.leg==='upwind'; i++) step(i%2===0?40:-35);
  assert.equal(boat.leg, 'downwind');
  assert.equal(boat.lap, 2);
  assert.equal(boat.markAssist, false);
});

test('手動タックでは自動タック表示を出さない', () => {
  const {race, boat, step} = setup();
  assert.equal(race.maneuver(boat), true);
  step();
  assert.equal(boat.turning, true);
  assert.equal(boat.autoTackUntil, 0);
});

test('複数の画面幅でCPU艇がレースAとBを完走する', () => {
  for (const [w,h] of [[362,360],[640,480],[1100,500]]) for (const format of ['A','B']) {
    const race = createRace({cpuProfiles: format==='B'});
    race.boats.forEach((boat,i) => {boat.x=.46+i*.02;boat.human=false;});
    race.prepare(h/w, {format,seed:10,width:w,height:h});
    race.markApproach.left=.47;
    for (let i=1; i<=6000 && !race.boats.every(race.raceEnded); i++) race.step(i*dt,dt,w,h);
    assert.ok(race.boats.every(boat=>Number.isFinite(boat.finishAt)), `${w}x${h}, レース${format}`);
  }
});

test('強い風向変化でも各CPU艇が2周とも上マークを回航できる', () => {
  // Run each profile alone so the leader's finish window cannot end this routing exercise.
  for(let slot=0;slot<5;slot++){
    const race = createRace({cpuProfiles:true});
    race.boats.forEach((boat,i) => {boat.x=.46+i*.02;boat.human=false;});
    race.prepare(height/width, {format:'B',seed:4,boatSettings:{upwindAngle:75,tackSeconds:5},
      windSettings:{...defaultWindSettings, vector:{directionVariation:45,meanDirection:30,speedVariation:90}}});
    race.markApproach.left=.5;
    race.boats.forEach((boat,i)=>{boat.retired=i!==slot;});
    const boat=race.boats[slot];
    let upperRoundings=0;
    for(let i=1;i<=12000&&!race.raceEnded(boat);i++){
      const leg=boat.leg;
      race.step(i*dt,dt,width,height);
      if(leg==='upwind'&&boat.leg==='downwind')upperRoundings++;
    }
    assert.equal(upperRoundings,2,boat.name);
  }
});
