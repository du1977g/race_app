'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');
const {createRace, defaultWindSettings} = require('../race-engine');

const width = 640, height = 480, dt = .05;
const source = readFileSync(join(__dirname, '../race-engine.js'), 'utf8');
function setup(format = 'A', cpuProfiles = false) {
  const context = vm.createContext({module: {exports: {}}, crypto: globalThis.crypto});
  vm.runInContext(source.replace('return {boats,markApproach,', 'return {advanceFleet,boats,markApproach,'), context);
  const race = context.module.exports.createRace({spatialSpeed:false,cpuProfiles});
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

test('プレイヤー艇とCPU艇は再戦で初期タックを選び、自動タック表示を消す', () => {
  const {race} = setup();
  for (const format of ['A', 'B']) {
    race.boats.forEach((boat, slot) => {
      Object.assign(boat, {human:slot%2===0, side:-1, startTack:-1, turning:true, autoTackUntil:10});
    });
    race.prepare(height / width, {format});
    for (const boat of race.boats) {
      assert.ok([1,-1].includes(boat.side));
      assert.equal(boat.startTack, boat.side);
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

test('上マーク接近だけではプレイヤーを自動タックさせない',()=>{
  for(const [format,lap] of [['A',1],['B',1],['B',2]])for(const side of [1,-1]){
    const {race,boat,step}=setup(format);
    Object.assign(boat,{x:.5+side*60/width,y:race.markApproach.y+30/height,side,lap});
    step();assert.equal(boat.side,side);assert.equal(boat.autoTackUntil,0);assert.equal(boat.markAssist,false);
  }
});

test('海面幅は上下間距離の2倍で、両端で強制タックする', () => {
  const {courseBounds,startLineY}=require('../race-engine');
  for(const format of ['A','B'])for(const aspect of [.5,.75,1.2]){
    const bounds=courseBounds(aspect);
    assert.ok(Math.abs((bounds.right-bounds.left)-2*(startLineY-.16)*aspect)<1e-10);
    assert.ok(Math.abs((bounds.left+bounds.right)/2-.5)<1e-10);
  }
  for(const format of ['A','B'])for(const side of [1,-1]){
    const {race,boat,step}=setup(format);
    const bounds=courseBounds(height/width,race.markApproach.y);
    Object.assign(boat,{x:side===1?bounds.left+.0001:bounds.right-.0001,side});
    step();
    assert.equal(boat.side,-side);
    assert.equal(boat.turning,true);
    assert.ok(boat.autoTackUntil>0);
  }
});

test('手動タックでは自動タック表示を出さない', () => {
  const {race, boat, step} = setup();
  assert.equal(race.maneuver(boat), true);
  step();
  assert.equal(boat.turning, true);
  assert.equal(boat.autoTackUntil, 0);
});

test('CPUはポートから緑線へ届く時点で最後のタックを始め、タックし直さず回航する',()=>{
  for(const [format,lap] of [['A',1],['B',1],['B',2]])for(const profiles of [false,true])for(const wind of [-20,0,20]){
    const {race,boat,step}=setup(format,profiles);
    const starboard=(wind-55)*Math.PI/180;
    const edge=6+1.5/2,y=5;
    const x=edge-Math.tan(starboard)*(y+8)+1;
    Object.assign(boat,{human:false,side:-1,lap,x:.5+x/width,y:race.markApproach.y+y/height,tackCooldown:100});
    if(boat.cpuProfile)boat.cpuState={reference:wind,lastTackAt:0,tacticalTacks:0,forcedTacks:0};
    step(wind);
    assert.equal(boat.side,1,`${format}/${lap}, profiles=${profiles}, wind=${wind}`);
    assert.equal(boat.turning,true);
    assert.equal(boat.markAssist,false,'濃紺線に触れる前にタックする');
    for(let i=0;i<300&&boat.leg==='upwind';i++){
      step(wind);assert.equal(boat.side,1,'最後のタックを取り消さない');
    }
    assert.equal(boat.leg,'downwind');assert.equal(boat.lap,lap);
  }
});

test('同じ進入位置でもプレイヤーの最後のタックは自動化しない',()=>{
  const {race,boat,step}=setup();
  Object.assign(boat,{human:true,side:-1,x:.5+20/width,y:race.markApproach.y+5/height});
  step();assert.equal(boat.side,-1);assert.equal(boat.turning,false);
});

test('CPUは左右の制限線へ向かう進路を早めに変え、接触せず上マークを回航する',()=>{
  for(const [format,lap] of [['A',1],['B',1],['B',2]])for(const profiles of [false,true])for(const wind of [-20,0,20]){
    for(const [x,y,side] of [[-60,20,1],[-60,15,-1],[70,-10,-1],[70,20,1]]){
      const {race,boat,step}=setup(format,profiles);
      Object.assign(boat,{human:false,side,lap,x:.5+x/width,y:race.markApproach.y+y/height,tackCooldown:100});
      for(let i=0;i<600&&boat.leg==='upwind';i++){
        step(wind);
        assert.equal(boat.markAssist,false,`${format}/${lap}, profiles=${profiles}, wind=${wind}, start=${x},${y},${side}`);
      }
      assert.equal(boat.leg,'downwind');assert.equal(boat.lap,lap);
    }
  }
});

test('最後のタック中に風が振れても、緑線へ届く間はタックを取り消さない',()=>{
  const {race,boat,step}=setup('B',true);
  Object.assign(boat,{human:false,side:-1,x:.5+27/width,y:race.markApproach.y+5/height,lap:2});
  step(0);assert.equal(boat.side,1);assert.equal(boat.turning,true);
  for(let i=0;i<100&&boat.leg==='upwind';i++){
    step(-10);assert.equal(boat.side,1);assert.equal(boat.markAssist,false);
  }
  assert.equal(boat.leg,'downwind');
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
    race.boats.forEach((boat,i)=>{boat.retired=i!==slot;boat.x=.456+i*.022;boat.y=.87; /* Isolate routing from pre-start positioning. */});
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
