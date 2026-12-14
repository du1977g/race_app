'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');
const {createRace, createVectorWindField, startLineY, startLineLeft, startLineRight} = require('../race-engine');

const width=640,height=480,dt=.05;
function setup(format){
  const race=createRace({spatialSpeed:false});
  race.prepare(height/width,{format,seed:14,windSettings:{amplitude:0,period:20,irregularity:0}});
  const [boat,...otherBoats]=race.boats;
  otherBoats.forEach(other=>{other.retired=true;});
  let tick=0;
  return {race,boat,step:()=>race.step(++tick*dt,dt,width,height)};
}

test('レースBは各下マークの真下の線を越えた時点で上りに移行し、2周目で完走する',()=>{
  for(const side of [-1,1]){
    const {race,boat,step}=setup('B');
    Object.assign(boat,{x:.5+side*.025,y:startLineY-.001,leg:'downwind',side});
    step();
    assert.equal(boat.markRoute.lowerSide,side);
    assert.equal(boat.side,-side,'ライン到達時点でタックを切り替える');
    assert.equal(boat.startTack,-side);
    const points=boat.markRoute.points;
    assert.ok(points.slice(0,-1).every(point=>side*point.x<=0));
    assert.ok(Math.abs(points.at(-1).x)<1e-6);
    assert.equal(points.at(-1).y,8);
    assert.equal(boat.finishAt,null);
    assert.equal(boat.lap,1);
    assert.equal(race.maneuver(boat),false);
    const markX=side<0?startLineLeft:startLineRight;
    for(let i=0;i<100&&boat.markRoute;i++)step();
    assert.equal(boat.markRoute,null);
    assert.equal(boat.lap,2);
    assert.equal(boat.leg,'upwind');
    assert.equal(boat.side,-side,'左マーク後はスターボード、右マーク後はポートで上る');
    assert.equal(boat.startTack,-side);
    assert.ok(side*Math.sin(boat.heading)>0);
    assert.ok(Math.cos(boat.heading)>0);
    assert.ok(side*(boat.x-markX)>0);
    assert.ok(Math.abs(boat.y-(startLineY+8/height))<1e-8);
    step();
    assert.ok(boat.y<startLineY+8/height);
    Object.assign(boat,{x:.5,y:startLineY-.001,leg:'downwind'});
    step();
    assert.equal(race.raceEnded(boat),true);
    assert.ok(Number.isFinite(boat.finishAt));
    assert.equal(boat.markRoute,null);
  }
});

test('各下りの最後の5分の1に入ってから自動ジャイブし、ライン内を通過する',()=>{
  for(const [format,lap] of [['A',1],['B',1],['B',2]]) for(const side of [-1,1]){
    const {race,boat,step}=setup(format);
    const approachY=startLineY-(startLineY-race.markApproach.y)/5;
    Object.assign(boat,{x:.5+side*.3,y:approachY-.001,leg:'downwind',side:-side,lap});
    step();
    assert.equal(boat.finishAssist,false);
    assert.equal(boat.autoJibeUntil,0);
    assert.equal(boat.side,-side);
    boat.y=approachY+.001;
    step();
    assert.equal(boat.finishAssist,true);
    assert.equal(boat.side,side);
    assert.equal(boat.autoJibeUntil,race.time+1);
    assert.equal(boat.turning,true);
    for(let i=0;i<500&&!boat.markRoute&&!race.raceEnded(boat);i++)step();
    assert.equal(boat.missedFinish,false);
    if(format==='B'&&lap===1){
      assert.equal(boat.markRoute?.lowerSide,side);
      assert.equal(race.raceEnded(boat),false);
      const rival=race.boats[1];
      Object.assign(rival,{retired:false,lap:1,leg:'downwind',y:startLineY-.0001});
      assert.equal(race.rankedBoats()[0],boat);
    }else{
      assert.ok(Number.isFinite(boat.finishAt));
      assert.ok(boat.x>=startLineLeft&&boat.x<=startLineRight);
    }
  }
});

test('ライン直前でジャイブを始めてもライン外を横切らない',()=>{
  const {race,boat,step}=setup('A');
  Object.assign(boat,{x:.22,y:startLineY-.001,leg:'downwind',side:1});
  for(let i=0;i<500&&!race.raceEnded(boat);i++)step();
  assert.ok(Number.isFinite(boat.finishAt));
  assert.equal(boat.missedFinish,false);
  assert.ok(boat.x>=startLineLeft&&boat.x<=startLineRight);
});

test('レースAは最初の通過で完走し、次のレースで周回を初期化する',()=>{
  const {race,boat,step}=setup();
  assert.equal(race.format,'A');
  Object.assign(boat,{x:.5,y:startLineY-.001,leg:'downwind',lap:2});
  step();
  assert.ok(Number.isFinite(boat.finishAt));
  race.prepare(height/width,{format:'B',seed:14});
  assert.equal(boat.lap,1);
  assert.equal(boat.finishAt,null);
});

test('最初の完走から30秒で未完走艇をDNFにし、締切直前のフィニッシュは記録する',()=>{
  for(const format of ['A','B']){
    const {race,boat,step}=setup(format);
    const [,inTime,late,out,retired]=race.boats;
    const lap=format==='B'?2:1;
    Object.assign(boat,{x:.5,y:startLineY-.001,leg:'downwind',lap});
    Object.assign(inTime,{retired:false,human:true,x:.1,y:2,lap});
    Object.assign(late,{retired:false,human:true,x:.9,y:2,lap});
    Object.assign(out,{retired:false,missedFinish:true});
    step();
    const deadline=boat.finishAt+30;
    assert.ok(boat.finishAt>0 && boat.finishAt<dt);
    race.step(deadline-.02,dt,width,height);
    assert.equal(race.raceEnded(late),false);
    Object.assign(inTime,{x:.5,y:startLineY-.0001,leg:'downwind'});
    Object.assign(late,{x:.5,y:startLineY-.002,leg:'downwind'});
    race.step(deadline+.03,dt,width,height);
    assert.equal(race.time,deadline);
    assert.ok(inTime.finishAt<=deadline&&inTime.finishAt>boat.finishAt);
    assert.equal(late.finishAt,null);
    assert.equal(late.dnf,true);
    assert.equal(late.retired,false);
    assert.equal(out.missedFinish,true);
    assert.equal(out.dnf,false);
    assert.equal(retired.retired,true);
    assert.equal(retired.dnf,false);
    assert.ok(race.boats.every(race.raceEnded));
    race.prepare(height/width,{format,seed:14});
    assert.equal(late.dnf,false);
  }
});

test('600秒を過ぎても平均風が変化し、巻き戻し時の風を再現する',()=>{
  const field=createVectorWindField(14);
  const earlier=field.sample(120,80,601);
  assert.notDeepEqual(field.mean(620),field.mean(650));
  const later=field.sample(120,80,650);
  assert.deepEqual(field.sample(120,80,601),earlier);
  assert.deepEqual(createVectorWindField(14).sample(120,80,650),later);
});
