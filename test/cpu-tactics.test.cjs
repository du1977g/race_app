'use strict';
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const {test}=require('node:test');
const {createRace,cpuProfiles,automaticYellowProfile,windPresets,averageObservedWind,predictObservedWind}=require('../race-engine');
function controlled(){
 const source=readFileSync(join(__dirname,'../race-engine.js'),'utf8').replace('return {boats,markApproach,','return {observeWind,tacticalHeading,sailingHeading,advanceFleet,boats,markApproach,');
 const context=vm.createContext({module:{exports:{}}});vm.runInContext(source,context);
 const race=context.module.exports.createRace({cpuProfiles:true,seed:42,spatialSpeed:false});race.boats.forEach(b=>b.x=.5);race.prepare(.75);Object.assign(race.markApproach,{left:.5,right:.54125,y:.16});
 return race;
}
function observe(race,time,wind){race.setViewState({time,wind,speed:12});race.observeWind();}
function decide(race,index,lastTackAt=0){
 const boat=race.boats[index];Object.assign(boat,{x:.5,y:.8,side:1,heading:null,turning:false,cpuState:{reference:0,lastTackAt,tacticalTacks:0,forcedTacks:0}});
 race.tacticalHeading(boat,race.sailingHeading(boat),.75);return boat;
}
test('CPU対戦だけで艇名と指定の戦術パラメータを割り当てる',()=>{
 assert.deepEqual(createRace({cpuProfiles:true}).boats.slice(1).map(b=>b.name),['HAWK','CRUISER','GUARDIAN','GAMBLER']);
 assert.deepEqual(cpuProfiles.map(p=>[p.header,p.averageSeconds,p.minTackSeconds]),[[2,1,2],[7,3,9],[6,4,7],[5,5,6]]);
 assert.equal(createRace({cpuProfiles:true}).boats[0].cpuProfile,automaticYellowProfile);
 assert.equal(createRace().boats[0].cpuProfile,undefined);
 assert.deepEqual(createRace().boats.slice(1).map(b=>b.name),['BLUE','PURPLE','ORANGE','GREEN']);
});
test('6度のヘダーにHAWKが反応し、最短間隔内は待ち、CRUISERは許容する',()=>{
 const r=controlled();for(let t=0;t<=10;t++)observe(r,t,-6);
 assert.equal(decide(r,1).turning,true);
 assert.equal(decide(r,1,9).turning,false);
 assert.equal(decide(r,2).turning,false);
 for(let t=11;t<=40;t++)observe(r,t,-20);
 assert.equal(decide(r,2).turning,true);
 assert.equal(decide(r,2,35).turning,false);
});
test('GUARDIANは中央から離れて外向きなら戻り、戻る途中はヘダーより中央を優先する',()=>{
 const r=controlled();for(let t=0;t<=20;t++)observe(r,t,0);
 const b=decide(r,3);Object.assign(b,{x:.35,y:.8,side:1});r.tacticalHeading(b,r.sailingHeading(b),.75);
 assert.equal(b.side,-1);assert.equal(b.cpuState.tacticalTacks,1);
});
test('レイラインによるタックはCRUISERの9秒制限よりも優先する',()=>{
 const r=controlled();observe(r,1,0);const b=decide(r,2,1);Object.assign(b,{x:.1,y:.5,side:1});
 r.tacticalHeading(b,r.sailingHeading(b),.75);
 assert.equal(b.side,-1);assert.equal(b.cpuState.forcedTacks,1);assert.equal(b.cpuState.lastTackAt,1);
});
test('平均風向はゲーム時間で重み付けし、北をまたぐ観測を連続した角度にする',()=>{
 assert.equal(averageObservedWind([{time:0,value:0},{time:1,value:10},{time:3,value:10}],3),25/3);
 const r=controlled();observe(r,0,358);observe(r,1,2);
 const b=decide(r,1);assert.ok(Math.abs(b.cpuState.reference)<1e-9);
});
test('GAMBLERは過去の傾向から30秒先を推定し、観測が少ない序盤は平均風向を使う',()=>{
 const p=cpuProfiles[3],history=Array.from({length:61},(_,t)=>({time:t,value:t*.2}));
 assert.ok(Math.abs(predictObservedWind(history,p)-18)<1e-9);
 assert.equal(predictObservedWind(history.slice(0,11),p),averageObservedWind(history.slice(0,11),p.averageSeconds));
});
test('GAMBLERは回復予測なら現在のヘダーを許容し、悪化予測なら現在有利でもタックする',()=>{
 for(const [direction,expected] of [[1,false],[-1,true]]){
  const r=controlled();for(let t=0;t<=30;t++)observe(r,t,direction*(t-35));
  assert.equal(decide(r,4).turning,expected);
 }
});
test('平水面・同一風なら黄色い艇を含む5艇の艇速・上り角度・タック所要時間が等しい',()=>{
 const distances=[];
 for(let index=0;index<=4;index++){
  const r=controlled();r.boats.forEach(b=>b.retired=true);const b=r.boats[index];b.retired=false;b.human=false;b.y=.8;observe(r,1,0);
  const x=b.x,y=b.y;r.advanceFleet(.05,640,480);
  distances.push(Math.hypot((b.x-x)*640,(b.y-y)*480));
  assert.equal(b.heading,-55*Math.PI/180);
  assert.equal(r.maneuver(b),true);
  for(let i=1;i<=20;i++){r.setViewState({time:1+i*.05,wind:0,speed:12});r.advanceFleet(.05,640,480);}
  assert.equal(b.turning,false);assert.ok(Math.abs(b.heading-55*Math.PI/180)<1e-9);
 }
 for(const distance of distances)assert.ok(Math.abs(distance-distances[0])<1e-10);
});
test('ポーズ中はCPUの判断・履歴・タック状態も進まず、再準備で履歴をリセットする',()=>{
 const r=controlled();observe(r,1,0);const b=decide(r,1);const before=JSON.stringify(b);
 r.setViewState({time:1,wind:340,speed:12});r.advanceFleet(0,640,480);assert.equal(JSON.stringify(b),before);
 r.prepare(.75,{seed:42});assert.equal(b.cpuState,null);
});
test('同じ風・開始位置の60レースで戦術に応じたタック頻度・中央への距離が異なり全艇完走する',()=>{
 // Keep the wind conditions of the original tactical comparison fixed when UI presets change.
 const comparisonWinds=[{amplitude:10,period:15,irregularity:25},windPresets.standard,{amplitude:30,period:25,irregularity:75}];
 for(const preset of comparisonWinds){
  const metrics=cpuProfiles.map(()=>({tacks:0,offset:0,samples:0}));
  for(let seed=1;seed<=20;seed++){
   const r=createRace({cpuProfiles:true,windSettings:preset,seed,spatialSpeed:false});r.boats.forEach((b,i)=>b.x=.46+((i+seed)%5)*.02);r.prepare(.75);Object.assign(r.markApproach,{left:.5,right:.54125,y:.16});r.boats[0].retired=true;
   const sides=r.boats.map(b=>b.side);
   for(let i=1;i<=6000&&!r.boats.every(r.raceEnded);i++){
    r.step(i*.05,.05,640,480);
    r.boats.slice(1).forEach((b,j)=>{
     if(b.leg==='upwind'&&!b.markRoute&&!r.raceEnded(b)){if(b.side!==sides[j+1])metrics[j].tacks++;metrics[j].offset+=Math.abs(b.x-.5);metrics[j].samples++;}
     sides[j+1]=b.side;
    });
   }
   for(const b of r.boats.slice(1))assert.ok(b.finishAt!=null,`${b.name} seed=${seed}`);
  }
  assert.ok(metrics.every(m=>m.tacks>0));
  const offsets=metrics.map(m=>m.offset/m.samples);
  assert.ok(offsets[2]<offsets[1]*.85&&offsets[2]<offsets[3]);
  console.log('CPU試走',preset,metrics.map((m,i)=>({name:cpuProfiles[i].name,tacks:m.tacks/20,centerDistance:Number((offsets[i]*640).toFixed(1))})));
 }
});
