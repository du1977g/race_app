'use strict';
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const {test}=require('node:test');
const {createRace}=require('../race-engine');
const RaceScoring=require('../scoring');
const html=readFileSync(join(__dirname,'../index.html'),'utf8');
const source=html.slice(html.indexOf('function frame(now){'),html.indexOf('function prepareLocalRace('));
function setup(rate=1,spectating=true){
 const race=createRace({cpuProfiles:true,seed:42});race.boats.forEach((b,i)=>b.x=.46+.02*i);race.prepare(.75);Object.assign(race.markApproach,{left:.5,right:.54125,y:.16});
 const frames=[],steps=[];
 const step=race.step;race.step=(time,dt,...dimensions)=>{steps.push({time,dt});step(time,dt,...dimensions);};
 const context=vm.createContext({race,boats:race.boats,ownBoat:()=>race.boats[0],raceEnded:race.raceEnded,spectating,spectateRate:rate,countingDown:false,running:true,finished:false,last:0,startAt:0,t:0,localSimulationTime:0,localStep:0,soloCourse:{width:640,height:480},finishPlace:null,interval:0,
  RaceScoring,soloSeries:RaceScoring.createSeries(),saveCount:0,
  saveSoloSeries(){context.saveCount++;},renderResults(){},
  syncLocalRace(){context.t=race.time;},recordRaceFrame(){frames.push(race.time);},draw(){},updateRaceButton(){},toast(){},clearInterval(){}});
 vm.runInContext(source,context);return {race,context,frames,steps};
}
function advance(context,from,to,interval=50){for(let now=from+interval;now<=to;now+=interval)context.frame(now);}
test('自動レース1倍・2倍・4倍でゲーム時間が進み、物理刻みは常に50msに保つ',()=>{
 for(const rate of [1,2,4]){
  const {race,context,steps,frames}=setup(rate);advance(context,0,2000);
  assert.equal(race.time,2*rate);assert.equal(steps.length,40*rate);assert.ok(steps.every(s=>s.dt===.05));assert.equal(frames.length,steps.length);
 }
});
test('速度を途中で変えてもゲーム時間が飛ばず、同じ時刻なら風向・艇位置が一致する',()=>{
 const normal=setup(),mixed=setup(2);advance(normal.context,0,10000);
 advance(mixed.context,0,1000);assert.equal(mixed.race.time,2);
 mixed.context.spectateRate=4;advance(mixed.context,1000,3000);assert.equal(mixed.race.time,10);
 assert.equal(mixed.race.wind,normal.race.wind);assert.equal(mixed.race.speed,normal.race.speed);
 assert.deepEqual(mixed.race.boats.map(b=>[b.x,b.y,b.side]),normal.race.boats.map(b=>[b.x,b.y,b.side]));
});
test('CPU対戦も設定した1〜4倍の速度で進む',()=>{
 for(const rate of [1,1.5,2,2.5,3,3.5,4]){
  const {race,context}=setup(rate,false);advance(context,0,2000);assert.equal(race.time,2*rate);
 }
});
test('描画間隔200ms・自動レース4倍でも小刻みに計算し、描画50msの場合と同じ位置になる',()=>{
 const slow=setup(4),fast=setup(4);advance(slow.context,0,2000,200);advance(fast.context,0,2000,50);
 assert.equal(slow.race.time,8);assert.deepEqual(slow.race.boats.map(b=>[b.x,b.y,b.side]),fast.race.boats.map(b=>[b.x,b.y,b.side]));
});
test('自動レースは5艇の成績を保存してから、同じ速度で5秒後に次のレースを再開する',()=>{
 for(const rate of [1,2,4]){
  const {race,context}=setup(rate);const timers=[];
  Object.assign(context,{clock:0,canvas:{clientWidth:640,clientHeight:480},localAspect:()=>.75,
   pendingWindSettings:race.windSettings,pendingBoatSettings:race.boatSettings,pendingRaceFormat:'B',raceFrames:[],pendingStartLineAngle:0,pendingStartLineAngleMode:'manual',pendingUpperMark:{mode:'random',position:50},pendingCountdownSeconds:5,
   resetView(){},stopReplay(){},performance:{now:()=>context.clock},
   setInterval(callback,ms){timers.push({callback,ms});return timers.length;},
  });
  vm.runInContext(html.slice(html.indexOf('function prepareLocalRace('),html.indexOf('function toggleSpectate(){')),context);
  for(let round=0;round<3;round++){
   // Completion includes a DNF; every ended boat counts towards the next race.
   race.boats.forEach((b,i)=>{b.finishAt=i===4?null:context.t+i;b.missedFinish=i===4;});
   context.frame(context.clock);
   assert.equal(context.soloSeries.races.length,round+1);assert.equal(context.saveCount,round+1);
   assert.equal(context.soloSeries.entries.length,5);assert.equal(context.soloSeries.entries[0].name,'YOU');
   assert.equal(context.soloSeries.races[round].results[4].status,'DNF');
   assert.equal(RaceScoring.standings(context.soloSeries).find(row=>row.id==='solo-0').total,round+1);
   assert.equal(context.spectating,true);assert.equal(context.spectateRate,rate);
   assert.equal(context.countingDown,true);assert.equal(context.running,false);assert.equal(context.finished,false);
   assert.equal(race.time,0);assert.equal(context.raceFrames.length,0);
   assert.equal(race.format,'B');
   assert.ok(race.boats.every(b=>[1,-1].includes(b.side)&&!race.raceEnded(b)));assert.equal(race.boats[0].human,false);
   const start=context.clock;
   context.clock=start+4999;context.frame(context.clock);assert.equal(race.time,0);assert.equal(context.countingDown,true);
   context.clock=start+5000;context.frame(context.clock);assert.equal(context.running,true);
   for(let i=1;i<=20;i++){context.clock=start+5000+i*50;context.frame(context.clock);}
   assert.equal(race.time,rate);assert.equal(context.spectateRate,rate);
  }
  assert.equal(timers.length,3);assert.ok(timers.every(timer=>timer.ms===50));
 }
});
