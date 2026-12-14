'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');
const {markRadius,markStrokeWidth} = require('../race-engine');

const width = 640, height = 480, markX = 320, markY = .16 * height;
const source = readFileSync(join(__dirname, '..', 'race-engine.js'), 'utf8');
function setup(format='A') {
  const context = vm.createContext({module: {exports: {}},
    crypto: {getRandomValues(values) { values.fill(2147483648); return values; }}});
  vm.runInContext(source.replace('return {boats,markApproach,', 'return {startMarkRounding,advanceMarkRounding,advanceFleet,moveBoat,boats,markApproach,'), context);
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

const edge=markRadius+markStrokeWidth/2;
const cases=[['A',1],['B',1],['B',2]];
function place(boat,x,y,side=1,lap=1){
  Object.assign(boat,{x:(markX+x)/width,y:(markY+y)/height,side,lap,leg:'upwind',turning:false,markAssist:false,markRoute:null});
}
function near(actual,expected){assert.ok(Math.abs(actual-expected)<1e-7,`${actual} != ${expected}`);}

test('赤線は下からの接触でスターボードを強制タック、ポートを右へ誘導する',()=>{
  for(const [format,lap] of cases)for(const side of [1,-1]){
    const {race,boat}=setup(format);place(boat,-60,10,side,lap);
    race.moveBoat(boat,0,30/height,1,width,height);
    near(boat.y*height,markY+4);assert.equal(boat.markAssist,'red');
    if(side===1){assert.equal(boat.side,-1);assert.equal(boat.turning,true);near(boat.x*width,markX-60);}
    else{assert.equal(boat.turning,false);near(boat.x*width,markX-36);}
  }
});

test('赤線の東端を越えたポート艇は局所風向に対する通常の上りに戻る',()=>{
  for(const [format,lap] of cases){
    const {race,boat,step}=setup(format);place(boat,-10,0,-1,lap);boat.markAssist='red';
    race.moveBoat(boat,Math.PI/2,40/height,1,width,height);
    assert.equal(boat.markAssist,false);assert.ok(boat.x*width>markX+edge);assert.ok(boat.y*height<markY);
    step(.05,.05,12,20);near(boat.heading,75*Math.PI/180);
  }
});

test('濃紺線は20px上にあり、ポートを強制タック、スターボードを左へ誘導する',()=>{
  for(const [format,lap] of cases)for(const side of [1,-1]){
    const {race,boat}=setup(format);place(boat,80,-10,side,lap);
    race.moveBoat(boat,0,30/height,1,width,height);
    near(boat.y*height,markY-16);assert.equal(boat.markAssist,'blue');
    if(side===-1){assert.equal(boat.side,1);assert.equal(boat.turning,true);near(boat.x*width,markX+80);}
    else{assert.equal(boat.turning,false);near(boat.x*width,markX+56);}
  }
});

test('赤線と濃紺線は上から下への通過、下りの艇には作用しない',()=>{
  for(const [x,lineY] of [[-60,0],[60,-20]])for(const side of [1,-1]){
    const {race,boat}=setup();place(boat,x,lineY-10,side);
    race.moveBoat(boat,Math.PI,30/height,1,width,height);
    near(boat.y*height,markY+lineY+20);assert.equal(boat.markAssist,false);assert.equal(boat.side,side);
    place(boat,x,lineY+10,side);boat.leg='downwind';
    race.moveBoat(boat,0,30/height,1,width,height);
    assert.equal(boat.markAssist,false);assert.equal(boat.turning,false);
  }
});

test('緑線は右から到達した上り艇だけ回航させ、到達位置を円弧の始点にする',()=>{
  for(const [format,lap] of cases)for(const y of [0,-10,-20,-65])for(const side of [1,-1]){
    const {race,boat}=setup(format);place(boat,edge+10,y,side,lap);
    race.moveBoat(boat,-Math.PI/2,20/height,1,width,height);
    assert.ok(boat.markRoute);assert.equal(boat.markAssist,false);assert.equal(race.maneuver(boat),false);
    const points=boat.markRoute.points;near(points[0].x,edge);near(points[0].y,y);
    for(let i=1;i<points.length;i++){
      near(Math.hypot(points[i].x,points[i].y),Math.hypot(edge,y));
      assert.ok(points[i-1].x*points[i].y-points[i-1].y*points[i].x<0);
    }
    assert.equal(boat.lap,lap);
  }
  for(const [x,y,heading,leg] of [[edge-10,-10,Math.PI/2,'upwind'],[edge+10,10,-Math.PI/2,'upwind'],[edge+10,-10,-Math.PI/2,'downwind']]){
    const {race,boat}=setup();place(boat,x,y);boat.leg=leg;
    race.moveBoat(boat,heading,20/height,1,width,height);assert.equal(boat.markRoute,null);
  }
});

test('濃紺線に沿って緑線へ進み、回航終了後はスターボードの下りになりジャイブできる',()=>{
  for(const [format,lap] of cases){
    const {race,boat,step}=setup(format);place(boat,25,-15,-1,lap);
    race.moveBoat(boat,0,2/height,1,width,height);
    let rounded=false;
    for(let i=1;i<500&&boat.leg==='upwind';i++){
      step(i*.05);if(boat.markRoute)rounded=true;
    }
    assert.ok(rounded);assert.equal(boat.leg,'downwind');assert.equal(boat.side,1);
    assert.equal(boat.markRoute,null);assert.equal(boat.lap,lap);assert.equal(race.maneuver(boat),true);
  }
});

test('回航距離は通常の上り速度で進み、強制タック中は停止する',()=>{
  for(const speed of [6,12,18]){
    const {race,boat,step}=setup();place(boat,edge+1,-20);
    race.moveBoat(boat,-Math.PI/2,2/height,1,width,height);
    const route=boat.markRoute,total=route.points.at(-1).distance;
    const before=route.distance;step(.05,.05,speed);
    near(route.distance,Math.min(total,before+.0334*speed/12*height*.05));
  }
  const {race,boat,step}=setup();place(boat,-60,5);
  race.moveBoat(boat,0,2/height,1,width,height);
  const x=boat.x,y=boat.y;
  step(.05);near(boat.x,x);near(boat.y,y);assert.equal(boat.turning,true);
  for(let i=2;i<=22;i++)step(i*.05);
  assert.equal(boat.turning,false);assert.ok(boat.x>x);near(boat.y,y);
});

test('旧8px侵入禁止円と旧6時位置の遮断線は下り艇を遮らない',()=>{
  const {race,boat}=setup();place(boat,-30,0);boat.leg='downwind';
  race.moveBoat(boat,Math.PI/2,30/height,1,width,height);near(boat.x*width,markX);
  place(boat,-50,15);boat.leg='downwind';
  race.moveBoat(boat,0,30/height,1,width,height);near(boat.y*height,markY-15);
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


test('上マークは風向によらず中心から左の水平線で自動操舵を終了する（A・B）',()=>{
  for(const [format,lap] of cases)for(const wind of [-40,0,35]){
    const {race,boat}=setup(format);
    place(boat,edge,-20,1,lap);
    race.setViewState({time:1,wind,speed:12});
    race.startMarkRounding(boat,0,.05,width,height);
    const route=boat.markRoute,total=route.points.at(-1).distance;
    race.advanceMarkRounding(boat,total-1e-4,width,height);
    assert.ok(boat.markRoute);assert.equal(boat.leg,'upwind');
    assert.ok(boat.y<markY/height);
    race.advanceMarkRounding(boat,1e-4,width,height);
    assert.equal(boat.markRoute,null);assert.equal(boat.leg,'downwind');
    near(boat.y*height,markY);assert.ok(boat.x*width<markX);
    assert.ok(Math.cos(boat.heading)<0);
  }
});
