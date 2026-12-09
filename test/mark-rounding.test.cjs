'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');
const {markRadius,markStrokeWidth,boatDotRadius} = require('../race-engine');

const width = 640, height = 480, markX = 320, markY = .16 * height;
const source = readFileSync(join(__dirname, '..', 'race-engine.js'), 'utf8');
function setup(format='A') {
  const context = vm.createContext({module: {exports: {}},
    crypto: {getRandomValues(values) { values.fill(2147483648); return values; }}});
  vm.runInContext(source.replace('return {boats,markApproach,', 'return {advanceFleet,moveBoat,boats,markApproach,'), context);
  const race = context.module.exports.createRace({spatialSpeed:false});
  race.randomizeStartPositions();race.prepare(height / width,{format});
  Object.assign(race.markApproach, {left: .5, right: .54125, y: .16});
  race.boats.forEach(boat => { boat.retired = true; });
  const boat = race.boats[0];boat.retired = false;
  function step(time, dt = .05, speed = 12, wind = 0) {
    race.setViewState({time, wind, speed});race.advanceFleet(dt, width, height);
  }
  return {race, boat, step};
}

function startFromEastRay(race,boat,above=12,side=1){
  Object.assign(boat,{x:(markX+30)/width,y:(markY+2)/height,side,leg:'upwind'});
  race.moveBoat(boat,0,4/height,1,width,height);
  assert.equal(boat.markAssist,true);
  Object.assign(boat,{x:(markX+26)/width,y:(markY-above)/height});
}
function reachUpperRounding(boat,step,{speed=12,wind=0,start=0}={}){
  let tick=start;
  while(!boat.markRoute&&tick<start+700)step(++tick*.05,.05,speed,wind);
  assert.ok(boat.markRoute);
  return tick;
}

test('上マークの右水平線に達した瞬間だけ上りの艇が自動操舵に入る', () => {
  for(const [format,lap] of [['A',1],['B',1],['B',2]]){
    for(const offset of [9,26,130]){
      const {race,boat}=setup(format);
      Object.assign(boat,{x:(markX+offset)/width,y:(markY+10)/height,lap});
      race.moveBoat(boat,0,8/height,1,width,height);
      assert.equal(boat.markAssist,false);
      race.moveBoat(boat,0,30/height,1,width,height);
      assert.equal(boat.markAssist,true);
      assert.equal(boat.y,race.markApproach.y);
      assert.equal(boat.markRoute,null);
      assert.ok(Math.abs(boat.x*width-markX-offset)<1e-8);
    }
    const {race,boat}=setup(format);
    Object.assign(boat,{x:(markX-20)/width,y:(markY-10)/height,lap});
    race.moveBoat(boat,Math.PI,30/height,1,width,height);
    assert.equal(boat.markAssist,false);
    Object.assign(boat,{x:(markX+20)/width,y:(markY-10)/height,leg:'downwind'});
    race.moveBoat(boat,Math.PI,30/height,1,width,height);
    assert.equal(boat.markAssist,false);
  }
});

test('艇の中心は高速でも上マークの半径8pxの内側に入らない', () => {
  for(const side of [-1,1]){
    const {race,boat}=setup();
    Object.assign(boat,{x:(markX+side*30)/width,y:markY/height,leg:'downwind'});
    race.moveBoat(boat,-side*Math.PI/2,60/height,1,width,height);
    const distance=Math.hypot(boat.x*width-markX,boat.y*height-markY);
    assert.ok(distance>8&&distance<8.001);
    race.moveBoat(boat,-side*Math.PI/2,60/height,1,width,height);
    assert.ok(Math.abs(boat.x*width-markX)>=distance-1e-8);
    race.moveBoat(boat,side*Math.PI/2,12/height,1,width,height);
    assert.ok(Math.abs(boat.x*width-markX)>distance);
  }
});

test('6時から左への境界は風下からだけ遮断し、右側では上へ進める', () => {
  const lineY=markY+markRadius+markStrokeWidth/2;
  for(const format of ['A','B']){
    const {race,boat}=setup(format);
    Object.assign(boat,{x:(markX-70)/width,y:(lineY+25)/height,leg:'downwind'});
    race.moveBoat(boat,0,50/height,1,width,height);
    assert.ok(Math.abs(boat.y*height-lineY)<1e-8);
    race.moveBoat(boat,0,50/height,1,width,height);
    assert.ok(Math.abs(boat.y*height-lineY)<1e-8);
    Object.assign(boat,{y:(lineY-25)/height});
    race.moveBoat(boat,Math.PI,50/height,1,width,height);
    assert.ok(Math.abs(boat.y*height-(lineY+25))<1e-8);
    Object.assign(boat,{x:(markX+12)/width,y:(lineY+25)/height});
    race.moveBoat(boat,0,50/height,1,width,height);
    assert.ok(Math.abs(boat.y*height-(lineY-25))<1e-8);
  }
});

test('風下の左側からでも右側を経由して上マークを回航し、左側から下れる', () => {
  const boundary=markRadius+markStrokeWidth/2;
  for(const [format,lap] of [['A',1],['B',1],['B',2]]){
    const {boat,step}=setup(format);
    Object.assign(boat,{x:(markX-84)/width,y:(markY+24)/height,side:1,lap});
    let stepNumber=0;
    for(;stepNumber<1200&&boat.leg==='upwind';stepNumber++)step((stepNumber+1)*.05);
    assert.equal(boat.leg,'downwind');
    for(let i=0;i<40;i++)step((++stepNumber)*.05);
    const trail=boat.trail.map(point=>({x:point.x*width-markX,y:point.y*height-markY}));
    let northbound=false,southbound=false;
    for(let i=1;i<trail.length;i++){
      const from=trail[i-1],to=trail[i];
      const dx=to.x-from.x,dy=to.y-from.y,lengthSquared=dx*dx+dy*dy;
      if(lengthSquared===0)continue;
      const nearest=Math.max(0,Math.min(1,-(from.x*dx+from.y*dy)/lengthSquared));
      assert.ok(Math.hypot(from.x+nearest*dx,from.y+nearest*dy)>8-1e-8);
      if(from.y>=boundary&&to.y<boundary-1e-8){
        assert.ok(from.x+dx*(boundary-from.y)/dy>0);
        northbound=true;
      }
      if(from.y<boundary&&to.y>=boundary&&from.x+dx*(boundary-from.y)/dy<0)southbound=true;
    }
    assert.ok(northbound&&southbound);
  }
});

test('上マークの12時を左へ横切る際にスターボードタックで回航を開始する', () => {
  for (const side of [-1, 1]) for (const distance of [12, 20]) {
    const {race, boat, step} = setup();
    startFromEastRay(race,boat,distance,side);
    step(.05);
    if(side===-1){
      assert.equal(boat.markRoute,null);
      assert.equal(boat.turning,true);
      assert.equal(boat.autoTackUntil,race.time+1);
    }
    reachUpperRounding(boat,step,{start:1});
    assert.equal(boat.leg, 'upwind');
    assert.equal(boat.side, 1);
    assert.equal(boat.turning,false);
    assert.equal(race.maneuverBlocked(boat), true);
  }
});

test('風向に応じた風上側を反時計回りに回航する', () => {
  for(const wind of [-60,-30,0,30,60]){
    const {race,boat,step}=setup();
    const bearing=wind*Math.PI/180;
    startFromEastRay(race,boat,18);
    let tick=reachUpperRounding(boat,step,{wind});
    const points=boat.markRoute.points;
    assert.equal(points[0].x,0);
    let previous=points[0];
    for(const point of points.slice(1)){
      assert.ok(previous.x*point.y-previous.y*point.x<=1e-8, '反時計回り');
      assert.ok(point.x*Math.sin(bearing)-point.y*Math.cos(bearing)>=-1e-8, '風上側');
      previous=point;
    }
    const endTick=tick+140;
    while(boat.markRoute&&tick<endTick)step(++tick*.05,.05,12,-wind);
    assert.equal(boat.leg,'downwind');
    assert.equal(boat.side,1);
  }
});

test('レースAとBの各回航で、黒点全体が12時方向の輪郭から1px以上離れて通過する', () => {
  const clearance=markRadius+markStrokeWidth/2+boatDotRadius+1;
  for(const [format,lap] of [['A',1],['B',1],['B',2]]){
    for(const [x,y,speed] of [[-18,-2,12],[-2.1,-8,12],[-3,-23,240]]){
      const {race,boat,step}=setup(format);
      startFromEastRay(race,boat);
      Object.assign(boat,{x:(markX+x)/width,y:(markY+y)/height,side:1,lap});
      for(let i=1;i<=700&&boat.leg==='upwind';i++)step(i*.05,.05,speed);
      assert.equal(boat.leg,'downwind');
      assert.equal(boat.lap,lap);
      assert.ok(boat.trail.some(point=>Math.abs(point.x*width-markX)<1e-8&&
        point.y*height<=markY-clearance));
    }
  }
});

test('12pxの高さで真上を左へ通過すると、上へ進まずそのまま風下側へ回る', () => {
  for(const [format,lap] of [['A',1],['B',1],['B',2]]){
    for(const y of [-12,-16,-23]){
      const {race,boat,step}=setup(format);
      startFromEastRay(race,boat,-y);
      boat.lap=lap;
      const tick=reachUpperRounding(boat,step,{wind:-35});
      const {points}=boat.markRoute;
      assert.equal(points[0].x,0);
      assert.ok(Math.abs(points[0].y-y)<1e-8);
      let last=points[0];
      for(const next of points.slice(1)){
        assert.ok(next.x<last.x);
        assert.ok(next.y>=last.y);
        last=next;
      }
      for(let i=tick+1;i<=700&&boat.leg==='upwind';i++)step(i*.05);
      assert.equal(boat.leg,'downwind');
    }
  }
});

test('12時を左へ横切るまで回航に入らない', () => {
  for (const angle of [0,45,90,135,180,225,270]) {
    const {boat, step} = setup();
    const radians=angle*Math.PI/180;
    Object.assign(boat,{x:(markX+18*Math.sin(radians))/width,
      y:(markY-18*Math.cos(radians))/height,side:-1});
    step(.05,.05,12,80);
    assert.equal(boat.markRoute,null,`angle ${angle}`);
  }
});

test('上マークから離れた位置では回航を開始しない', () => {
  for (const [x, y] of [[markX - 80, .199 * height], [markX + 80, .179 * height], [markX, markY + 50]]) {
    const {boat, step} = setup();
    boat.x = x / width;boat.y = y / height;
    step(.05);
    assert.equal(boat.markRoute, null);
    assert.equal(boat.leg, 'upwind');
  }
});

test('風下側から近づく艇は真上に誘導され、スターボードで下る', () => {
  for (const boosted of [false, true]) {
    const {race, boat, step} = setup();
    Object.assign(boat, {x: (markX + 20) / width, y: (markY + 20) / height, side: 1});
    step(.05);
    assert.equal(boat.markRoute,null);
    if (boosted) assert.equal(race.pump(boat), true);
    let i = 1;
    while (!boat.markRoute && i < 400) step(++i * .05);
    assert.ok(boat.markRoute);
    const entry = boat.markRoute.points[0];
    assert.equal(entry.x,0);
    assert.ok(entry.y<=-12+1e-6);
    const north=boat.trail.findIndex(point=>point.x===race.markApproach.left&&
      Math.abs((point.y-race.markApproach.y)*height-entry.y)<1e-8);
    assert.ok(north>0);
    assert.ok(boat.trail.slice(0,north).some(point=>(point.x-race.markApproach.left)*width>25));
    assert.ok(boat.trail[north-1].x>race.markApproach.left);
    assert.ok(Math.abs(boat.trail[north-1].y-boat.trail[north].y)<1e-8);
    while (boat.markRoute && i < 700) {
      assert.equal(race.maneuver(boat), false);
      assert.equal(boat.side, 1);
      step(++i * .05);
    }
    assert.equal(boat.leg, 'downwind');
    assert.ok(boat.x * width < markX && boat.y * height >= markY);
  }
});

test('大きな移動でも12時を横切る時刻を捉える', () => {
  const {race,boat,step}=setup();
  startFromEastRay(race,boat,20);
  step(.05,.05,600);
  assert.ok(boat.markRoute);
  assert.ok(boat.markRoute.startedAt > 0 && boat.markRoute.startedAt < .05);
  const entry=boat.markRoute.points[0];
  assert.equal(entry.x,0);
  assert.ok(entry.y<=-12);
  assert.ok(boat.markRoute.points.slice(1).every(point=>point.x<=0&&point.y>=entry.y));
});

test('回航時間ではなく、マークと同じ高さを越えた直後からジャイブできる', () => {
  const {race, boat, step} = setup();
  startFromEastRay(race,boat);
  const tick=reachUpperRounding(boat,step);
  assert.ok(boat.markRoute);assert.equal(boat.leg, 'upwind');
  assert.equal(race.maneuverBlocked(boat), true);
  let previousY = boat.y;
  for (let i = tick+1; i < 1000 && boat.markRoute; i++) {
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
  startFromEastRay(race,boat);
  const tick=reachUpperRounding(boat,step);
  let previous = {x: boat.x * width, y: boat.y * height}, maxStep = 0;
  for (let i = tick+1; i < 1000 && boat.markRoute; i++) {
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
    const {race,boat,step}=setup();
    startFromEastRay(race,boat,distanceAboveMark);
    const tick=reachUpperRounding(boat,step,{speed});
    const route = boat.markRoute,total = route.points.at(-1).distance;
    let time = tick*.05;
    for (let i = tick+1; i < 2000 && boat.markRoute; i++) {
      const previousDistance = route.distance;
      time = i * .05;step(time, .05, speed);
      assert.ok(Math.abs(route.distance - Math.min(total, previousDistance + .0334 * speed / 12 * height * .05)) < 1e-8);
    }
    assert.equal(boat.markRoute, null);
    const expected = route.startedAt+total / (.0334 * speed / 12 * height);
    assert.ok(time >= expected - 1e-6 && time <= expected + .05 + 1e-6);
    return time;
  }
  assert.ok(run(6, 12) > run(12, 12));
  assert.notEqual(run(12, 24),run(12, 12));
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
