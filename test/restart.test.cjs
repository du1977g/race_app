'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {createRace}=require('../race-engine');
const html=readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const prepare=html.slice(html.indexOf('function prepareLocalRace('),html.indexOf('function startRace('));
const restart=html.slice(html.indexOf('function restartRace(){'),html.indexOf('function toggleSpectate(){'));
test('通常・自動レース・カウント中・リプレイからリスタートすると開始待機画面へ戻る（A・B）',()=>{
 for(const format of ['A','B'])for(const mode of ['racing','spectating','countdown','replay']){
  const race=createRace({seed:42});race.randomizeStartPositions();race.prepare(.75,{format});
  race.step(3,.05,640,480);
  const cleared=[],series={races:[{id:'saved'}]},buttons={toast:{classList:{remove(){}}}};
  const context=vm.createContext({race,online:null,playMode:'solo',running:mode==='racing'||mode==='spectating',countingDown:mode==='countdown',spectating:mode==='spectating',replaying:mode==='replay',replayPaused:true,replayTrails:[1],raceFrames:[1],finishPlace:1,finished:true,localSimulationTime:3,localStep:60,
   interval:11,replayTimer:12,showToastTimer:13,soloSeries:series,
   ownBoat:()=>race.boats[0],$:id=>buttons[id],canvas:{clientWidth:640,clientHeight:480},soloCourse:{width:640,height:480},
   localAspect:()=>.75,pendingWindSettings:race.windSettings,pendingBoatSettings:race.boatSettings,pendingRaceFormat:format,pendingStartLineAngle:0,pendingStartLineAngleMode:'manual',pendingUpperMark:{mode:'random',position:50},pendingCountdownSeconds:10,
   clearInterval:id=>cleared.push(id),clearTimeout:id=>cleared.push(id),resetView(){},syncLocalRace(){},updateRaceButton(){},draw(){}
  });
  vm.runInContext(prepare+restart,context);context.restartRace();
  for(const key of ['running','countingDown','spectating','replaying','replayPaused','finished'])assert.equal(context[key],false,key);
  assert.equal(context.localSimulationTime,0);assert.equal(context.localStep,0);assert.equal(context.raceFrames.length,0);
  assert.equal(race.time,0);assert.equal(race.boats[0].human,true);assert.equal(race.format,format);
  assert.ok(race.boats.every(boat=>!boat.turning&&!race.raceEnded(boat)&&boat.prestartRemaining===0));
  assert.deepEqual(cleared,[11,12,13]);assert.equal(series.races.length,1);
 }
});
test('オンラインではリスタート要求を送信し、接続中の部屋を維持する',()=>{
 const requests=[],online={raceId:7},context=vm.createContext({online,$:()=>({disabled:false}),roomClient:{restart:id=>requests.push(id)}});
 vm.runInContext(restart,context);context.restartRace();assert.deepEqual(requests,[7]);assert.equal(context.online,online);
});
