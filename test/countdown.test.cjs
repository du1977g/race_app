'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');
const source = readFileSync(join(__dirname, '..', 'race-engine.js'), 'utf8');

function setup() {
  // A deterministic seed keeps the combined sine waves reproducible.
  const values = [0, 4294967295, 2147483648, 2147483648, 2147483648];
  const context = vm.createContext({module: {exports: {}},
    crypto: {getRandomValues(array) { array.fill(values.shift() ?? 2147483648); return array; }}});
  vm.runInContext(source, context);
  const race = context.module.exports.createRace({});
  race.randomizeStartPositions();race.prepare(.75);
  return race;
}

function calm(format='A') {
 const {createRace}=require('../race-engine');
 const race=createRace({spatialSpeed:false,seed:42,windSettings:{amplitude:0,period:20,irregularity:0}});
 race.boats.forEach((boat,i)=>boat.x=.3+i*.1);race.prepare(.75,{format});
 race.boats.forEach((boat,i)=>Object.assign(boat,{x:[.5,.1,.2,.8,.9][i],y:.9,human:true}));
 Object.assign(race.boats[0],{x:.5,y:.92});
 return race;
}

test('A・Bの上りとバックは1秒で終了し、その後は漂流する', () => {
 for(const format of ['A','B']) {
  const race=calm(format),boat=race.boats[0];
  assert.equal(race.prestart(boat,'keep'),false);
  assert.ok(race.prestart(boat,'upwind'));
  race.advanceCountdown(.5);assert.ok(boat.y<.92);assert.ok(boat.prestartRemaining>0);
  race.advanceCountdown(1);assert.equal(boat.prestartRemaining,0);
  const x=boat.x,y=boat.y;race.advanceCountdown(2);
  assert.equal(boat.x,x);assert.ok(boat.y>y);
  for(const side of [1,-1]){
   boat.side=side;boat.x=.5;boat.y=.92;
   race.prestart(boat,'back');const from=race.windTime+race.countdownSeconds;
   race.advanceCountdown(from+1);
   const dx=(boat.x-.5)*640,dy=(boat.y-.92)*480;
   assert.ok(dx*side>0);assert.ok(Math.abs(dy)<1e-8);
   assert.equal(boat.prestartRemaining,0);
  }
  assert.ok(race.maneuver(boat));race.advanceCountdown(5.5);assert.equal(boat.turning,false);
  race.advanceCountdown(20);const position={x:boat.x,y:boat.y};
  race.step(0,0,640,480);assert.deepEqual({x:boat.x,y:boat.y},position);assert.equal(race.prestart(boat,'back'),false);
 }
});

test('漂流速度は直前の設定の半分で、上りはスタートラインを越えない',()=>{
 const race=calm(),boat=race.boats[0],y=boat.y;
 let expected=0;
 for(let i=1;i<=10;i++){race.advanceCountdown(i*.05);expected+=.0334*(race.speed/12)*.12*.05;}
 assert.ok(Math.abs(boat.y-y-expected)<1e-10);
 boat.y=.872;race.prestart(boat,'upwind');race.advanceCountdown(1.5);
 assert.ok(boat.y>=.872-1e-10);
});

test('艇の判定円の面積が約50％重なると接触する',()=>{
 const {prestartBoatScale}=require('../race-engine');
 const race=calm(),boat=race.boats[0],other=race.boats[1];
 const startX=boat.x;
 Object.assign(other,{x:boat.x+12/640,y:boat.y});
 race.prestart(boat,'back');
 const overlap=()=>{
  const gap=Math.hypot((boat.x-other.x)*640,(boat.y-other.y)*480);
  const ratio=gap/(26*prestartBoatScale);
  return 2*(Math.acos(ratio)-ratio*Math.sqrt(1-ratio*ratio))/Math.PI;
 };
 for(let i=1;i<=20;i++){
  race.advanceCountdown(i*.05);
  assert.ok(overlap()<.501);
 }
 assert.ok(overlap()>.499);
 assert.ok(boat.x>startX);
 assert.ok((other.x-boat.x)*640<12);
 assert.ok(boat.x<.51);
});

test('他艇の風下4艇身以内では上り角度が20度悪化する',()=>{
 for(const side of [1,-1]){
  const race=calm(),boat=race.boats[0],other=race.boats[1];boat.side=side;boat.y=.96;
  Object.assign(other,{x:boat.x,y:boat.y-40/480});
  race.prestart(boat,'upwind');race.advanceCountdown(.05);
  assert.ok(Math.abs(boat.heading*180/Math.PI+side*75)<1e-8);
  other.x=.9;race.advanceCountdown(.1);
  assert.ok(Math.abs(boat.heading*180/Math.PI+side*55)<1e-8);
 }
});

test('スタート時はカウントダウン中の風を引き継ぎ、レース時間は0秒から始まる', () => {
  const race = setup(), reference = setup();
  race.advanceCountdown(20);
  const startingWind = race.wind;
  race.step(0, 0, 640, 480);
  assert.equal(race.wind, startingWind);
  race.step(.05, .05, 640, 480);
  reference.advanceCountdown(20);
  reference.step(.05, 0, 640, 480);
  assert.equal(race.wind, reference.wind);
  assert.equal(race.speed, reference.speed);
  assert.equal(race.time, .05);
});

test('再戦の準備でカウントダウンの風の経過時間をリセットする', () => {
  const race = setup();
  race.advanceCountdown(20);race.step(10, .05, 640, 480);
  race.prepare(.75);
  assert.equal(race.time, 0);
  assert.ok(race.boats.every(boat => boat.side === 1 && boat.y > .87));
  const initial = race.wind;
  race.advanceCountdown(0);
  assert.equal(race.wind, initial);
});


test('接して並ぶ5艇すべてが同時に風下へ流れ、更新順によらず間隔を保つ（A・B）',()=>{
 const {createRace}=require('../race-engine');
 for(const format of ['A','B'])for(const width of [360,640]){
  const race=createRace({seed:42,spatialSpeed:false,windSettings:{amplitude:40,period:30,irregularity:0}});
  race.randomizeStartPositions();race.prepare(.75,{format,width,height:width*.75});
  race.boats.forEach(boat=>{boat.human=true;boat.y=.99;});
  const initial=race.boats.map(boat=>({x:boat.x,y:boat.y}));
  for(let i=1;i<=400;i++){
   race.advanceCountdown(i*.05);
   for(let a=0;a<5;a++)for(let b=a+1;b<5;b++)assert.ok(Math.hypot((race.boats[a].x-race.boats[b].x)*width,(race.boats[a].y-race.boats[b].y)*width*.75)>=26-1e-8);
  }
  const dx=race.boats[0].x-initial[0].x,dy=race.boats[0].y-initial[0].y;
  for(let i=0;i<5;i++){
   assert.ok(race.boats[i].y>1);
   assert.ok(Math.abs(race.boats[i].x-initial[i].x-dx)<1e-10);
   assert.ok(Math.abs(race.boats[i].y-initial[i].y-dy)<1e-10);
  }
 }
});

test('CPU艇は上りとバックを使い、スタート時にライン付近へ並ぶ（A・B）',()=>{
 const {createRace,startLineLeft,startLineRight,startLineY}=require('../race-engine');
 for(const format of ['A','B']){
  const race=createRace({seed:1});
  race.boats.forEach((boat,i)=>{boat.x=.42+.04*i;});
  race.prepare(.75,{format,countdownSeconds:20});
  const actions=race.boats.map(()=>new Set());
  for(let i=1;i<=400;i++){
   race.advanceCountdown(i/20);
   race.boats.forEach((boat,index)=>actions[index].add(boat.prestartMode));
  }
  assert.ok(race.boats[0].y>startLineY+.08);
  const cpuBoats=race.boats.slice(1);
  assert.ok(cpuBoats.filter(boat=>boat.y<startLineY+.035).length>=2);
  cpuBoats.forEach((boat,index)=>{
   assert.ok(actions[index+1].has('upwind')&&actions[index+1].has('back'));
   assert.ok(boat.y>=startLineY&&boat.y<startLineY+.07);
   assert.ok(boat.x>startLineLeft&&boat.x<startLineRight);
  });
 }
});

test('最初のスタートは両ブイの間を通り、レースBの2周目は制限しない',()=>{
 const {startLineLeft,startLineRight,startLineY}=require('../race-engine');
 for(const {format,lap,x,side,assisted} of [
  {format:'A',lap:1,x:.405,side:-1,assisted:true},
  {format:'A',lap:1,x:.595,side:1,assisted:true},
  {format:'B',lap:1,x:.405,side:-1,assisted:true},
  {format:'B',lap:1,x:.595,side:1,assisted:true},
  {format:'B',lap:1,x:.5,side:1,assisted:false},
  {format:'B',lap:2,x:.405,side:-1,assisted:false}
 ]){
  const race=calm(format),boat=race.boats[0];
  race.boats.slice(1).forEach(entry=>{entry.retired=true;});
  Object.assign(boat,{x,y:startLineY+.004,lap,side});
  let sawAssist=false;
  for(let i=1;i<=200&&boat.y>=startLineY;i++){
   race.step(i*.05,.05,640,480);
   sawAssist||=boat.startAssist!=null;
   if(boat.y<startLineY&&lap===1)assert.ok(boat.x>=startLineLeft&&boat.x<=startLineRight);
  }
  assert.ok(boat.y<startLineY);
  assert.equal(sawAssist,assisted);
  if(lap===2)assert.ok(boat.x<startLineLeft);
 }
});

test('カウントダウンは既定10秒で、A・Bともに5秒刻みで設定できる',()=>{
 const {createRace,validateCountdownSeconds}=require('../race-engine');
 assert.equal(validateCountdownSeconds(),10);
 for(const value of [0,7,35,'10',null])assert.throws(()=>validateCountdownSeconds(value),RangeError);
 const race=createRace({seed:42});
 for(const format of ['A','B'])for(const countdownSeconds of [5,10,15,20,25,30]){
  race.prepare(.75,{format,countdownSeconds});
  assert.equal(race.windTime,-countdownSeconds);
  race.advanceCountdown(countdownSeconds-.05);
  assert.ok(race.windTime<0);
  race.advanceCountdown(countdownSeconds+.05);
  assert.equal(race.windTime,0);
  assert.equal(race.prestart(race.boats[0],'back'),false);
 }
});

test('残り5秒から英語で読み上げ、同じ秒は繰り返さずリスタートで停止する',()=>{
 const html=readFileSync(join(__dirname,'..','index.html'),'utf8');
 const voiceSource=html.slice(html.indexOf('const countdownWords='),html.indexOf('function countdownRemaining()'));
 const spoken=[];
 let stops=0;
 let voices=[{name:'Daniel',lang:'en-GB'},{name:'Samantha',lang:'en-US'}];
 const context=vm.createContext({
  SpeechSynthesisUtterance:class{constructor(text){this.text=text;}},
  speechSynthesis:{getVoices:()=>voices,speak(message){spoken.push(message);},cancel(){stops++;}},
 });
 vm.runInContext(voiceSource,context);
 for(const seconds of [10,6,5,5,4,3,4,2,1,0,5])context.updateCountdownVoice(seconds);
 assert.deepEqual(spoken.map(message=>message.text),['Five','Four','Three','Two','One','Five']);
 assert.ok(spoken.every(message=>message.voice===voices[1]&&message.lang==='en-US'&&message.rate===.9));
 voices=[];
 context.updateCountdownVoice(4);
 assert.equal(spoken.at(-1).voice,undefined);
 assert.equal(spoken.at(-1).lang,'en-US');
 assert.equal(stops,6);
});
