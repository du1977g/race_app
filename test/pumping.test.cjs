'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {createRace,signedDirection,validateBoatSettings}=require('../race-engine');
function setup(boatSettings){
 const race=createRace({seed:42,windSettings:{amplitude:0,period:20,irregularity:0,vector:{meanSpeed:6,speedVariation:0,directionVariation:0,meanDirection:0}}});
 race.randomizeStartPositions();race.prepare(.75,{boatSettings});
 const boat=race.boats[0];
 race.boats.slice(1).forEach(b=>b.retired=true);
 Object.assign(boat,{x:.5,y:.7,human:true,side:1});
 race.step(0,0,640,480);
 return {race,boat};
}
test('パンピングは上り・下りに設定した増加率を適用し、上りだけ風上へ5度向く',()=>{
 for(const [boatSettings,expected] of [[{},[1.2,1.1]],[{upwindPumpSpeedIncrease:10,downwindPumpSpeedIncrease:50},[1.1,1.5]]]){
  for(const leg of ['upwind','downwind']){
   const normal=setup(),boost=setup(boatSettings);
   for(const {boat} of [normal,boost])boat.leg=leg;
   assert.equal(boost.race.pump(boost.boat),true);
   for(const {race} of [normal,boost])race.step(.05,.05,640,480);
   const distance=b=>Math.hypot((b.x-.5)*640,(b.y-.7)*480);
   assert.ok(Math.abs(distance(boost.boat)/distance(normal.boat)-expected[leg==='upwind'?0:1])<1e-8);
   const difference=Math.abs(boost.boat.heading-normal.boat.heading)*180/Math.PI;
   assert.ok(Math.abs(difference-(leg==='upwind'?5:0))<1e-8);
  }
 }
});
test('艇速増加率は10〜50の整数を受け付ける',()=>{
 for(const key of ['upwindPumpSpeedIncrease','downwindPumpSpeedIncrease','pumpSpeedIncrease']){
  for(const speedIncrease of [9,50.5,51,20.5]){
   assert.throws(()=>validateBoatSettings({[key]:speedIncrease}),RangeError);
  }
 }
});
test('旧設定の共通増加率は両方に適用し、個別に指定した値を優先する',()=>{
 const migrated=validateBoatSettings({pumpSpeedIncrease:31,jibeSeconds:2});
 assert.equal(migrated.upwindPumpSpeedIncrease,31);
 assert.equal(migrated.downwindPumpSpeedIncrease,31);
 assert.equal(migrated.jibeSeconds,2);
 assert.equal(validateBoatSettings({pumpSpeedIncrease:31,downwindPumpSpeedIncrease:12}).downwindPumpSpeedIncrease,12);
});
test('3秒で終了し重複発動不可、3回制限と次レースのリセット',()=>{
 const {race,boat}=setup();
 let time=0;
 for(let use=0;use<3;use++){
  assert.equal(race.pump(boat),true);assert.equal(boat.pumpsLeft,2-use);
  assert.equal(race.pump(boat),false);
  // Freeze position while allowing game time and effect duration to advance.
  for(let i=0;i<60;i++){Object.assign(boat,{x:.5,y:.7});time+=.05;race.step(time,.05,640,480);}
  assert.equal(boat.pumpRemaining,0);
 }
 assert.equal(race.pump(boat),false);
 race.prepare(.75);assert.equal(boat.pumpsLeft,3);assert.equal(boat.pumpRemaining,0);
 assert.equal(race.pump(boat),false,'countdown cannot pump');
 race.step(0,0,640,480);boat.retired=true;assert.equal(race.pump(boat),false);
});
test('効果の終了をまたぐ時間刻みでも3秒で戻る',()=>{
 const {race,boat}=setup();race.pump(boat);boat.pumpRemaining=.02;
 race.step(.05,.05,640,480);
 assert.equal(boat.pumpRemaining,0);
 const relative=signedDirection(boat.heading*180/Math.PI-boat.localWind.direction);
 assert.ok(Math.abs(Math.abs(relative)-55)<1e-8);
});

test('各レースに設定した1回または8回までパンピングできる',()=>{
 const {race,boat}=setup();
 for(const pumpCount of [1,8]){
  race.prepare(.75,{boatSettings:{pumpCount}});
  race.boats.slice(1).forEach(other=>{other.retired=true;});
  race.step(0,0,640,480);
  for(let use=0;use<pumpCount;use++){
   Object.assign(boat,{x:.5,y:.7});
   assert.equal(race.pump(boat),true);
   assert.equal(boat.pumpsLeft,pumpCount-use-1);
   race.step((use+1)*3,3,0,0);
  }
  assert.equal(race.pump(boat),false);
 }
});

test('CPU対戦の画面同期後もクリックで発動し、3秒後に再使用できる',()=>{
 const vm=require('node:vm');
 const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 const {race,boat}=setup();
 let click,rendered=0;
 const button={disabled:false,addEventListener(type,handler){click=handler;}};
 const context=vm.createContext({race,ownBoat:()=>boat,$:()=>button,online:null,onlineOrder:null,
  resultsOpen:false,windSettingsOpen:false,boatProfilesOpen:false,playMode:'solo',
  t:0,wind:0,speed:0,updateRaceButton(){rendered++;},draw(){}});
 vm.runInContext(html.slice(html.indexOf('function updateViewState(state){'),html.indexOf('function localAspect(){')),context);
 vm.runInContext(html.slice(html.indexOf("$('pump').addEventListener('click'"),html.indexOf("$('replayBack').addEventListener('click'")),context);
 race.step(.05,.05,640,480);context.syncLocalRace();click();
 assert.equal(boat.pumpsLeft,2);assert.equal(boat.pumpRemaining,3);assert.equal(rendered,1);
 for(let i=1;i<=60;i++){
  Object.assign(boat,{x:.5,y:.7});race.step(.05+i*.05,.05,640,480);context.syncLocalRace();
 }
 assert.equal(boat.pumpRemaining,0);click();
 assert.equal(boat.pumpsLeft,1);assert.equal(boat.pumpRemaining,3);
 race.prepare(.75);race.advanceCountdown(1);context.syncLocalRace();
 assert.equal(race.windTime,-14);assert.equal(race.pump(boat),false);
});

test('CPUはスタート・上り中盤・下りで3回使い、人間の艇は自動発動しない',()=>{
 const {race,boat}=setup();
 let time=0;
 function advance(seconds,y=.7,leg='upwind'){
  for(let i=0;i<Math.round(seconds/.05);i++){
   Object.assign(boat,{x:.5,y,leg,turning:false,markRoute:null,finishAssist:false});
   time+=.05;race.step(time,.05,640,480);
  }
 }
 advance(1.1);assert.equal(boat.pumpsLeft,3);
 boat.human=false;advance(.05);assert.equal(boat.pumpsLeft,2);assert.ok(boat.pumpRemaining>0);
 advance(3);assert.equal(boat.pumpsLeft,2);assert.equal(boat.pumpRemaining,0);
 advance(.05,(.87+race.markApproach.y)/2-.01);assert.equal(boat.pumpsLeft,1);
 advance(3);assert.equal(boat.pumpRemaining,0);
 advance(.05,.4,'downwind');assert.equal(boat.pumpsLeft,0);assert.ok(boat.pumpRemaining>0);
 advance(4,.4,'downwind');assert.equal(boat.pumpsLeft,0);assert.equal(boat.pumpRemaining,0);
 race.prepare(.75);assert.equal(boat.pumpsLeft,3);
});


test('パンピング時間は1〜8秒の整数で設定でき、指定時間で効果が終了する',()=>{
 assert.equal(validateBoatSettings().pumpSeconds,3);
 for(const pumpSeconds of [0,9,1.5,NaN]){
  assert.throws(()=>validateBoatSettings({pumpSeconds}),RangeError);
 }
 for(let pumpSeconds=1;pumpSeconds<=8;pumpSeconds++){
  const {race,boat}=setup({pumpSeconds});
  assert.equal(race.pump(boat),true);
  assert.equal(boat.pumpRemaining,pumpSeconds);
  race.step(pumpSeconds-.05,pumpSeconds-.05,0,0);
  assert.ok(Math.abs(boat.pumpRemaining-.05)<1e-9);
  race.step(pumpSeconds,.05,0,0);
  assert.equal(boat.pumpRemaining,0);
  assert.equal(race.pump(boat),true);
 }
});
