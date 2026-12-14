'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {createSimplexNoise,createVectorWindField,createRace,defaultVectorWind,vectorWindParameters,validateWindSettings,signedDirection}=require('../race-engine');
const settings=vector=>({amplitude:20,period:20,irregularity:50,vector});

test('初期値と各設定の範囲・型を検証する',()=>{
 assert.equal(defaultVectorWind.meanSpeed,9);assert.equal(defaultVectorWind.directionVariation,30);assert.equal(defaultVectorWind.speedVariation,30);
 assert.equal(defaultVectorWind.spatialScale,200);assert.equal(defaultVectorWind.timeScale,60);
 assert.equal(defaultVectorWind.ouSigma,8);
 const fixed={advectionSpeed:4,updateHz:10,ouReturnTime:60};
 for(const [key,value] of Object.entries(fixed))assert.equal(defaultVectorWind[key],value);
 for(const [key,p] of Object.entries(vectorWindParameters))for(const value of [NaN,Infinity,'1',null,p.min-1,p.max+1])assert.throws(()=>validateWindSettings(settings({[key]:value})),RangeError);
 const saved={meanSpeed:8,advectionSpeed:0,updateHz:2.5,ouSigma:0,ouReturnTime:100};
 assert.deepEqual(validateWindSettings(settings(saved)).vector,{...defaultVectorWind,meanSpeed:8,ouSigma:0,...fixed});
 assert.deepEqual(createVectorWindField(42,saved).config,{...defaultVectorWind,meanSpeed:8,ouSigma:0,...fixed});
 assert.throws(()=>validateWindSettings(settings(null)),RangeError);
 assert.throws(()=>createVectorWindField(-1),RangeError);
});

test('Simplexベクトル場は空間・時間に連続し、風速と局所偏角の範囲を守る',()=>{
 const noise=createSimplexNoise(42),field=createVectorWindField(42),replica=createVectorWindField(42);
 assert.notEqual(noise(.2,.3,.4),createSimplexNoise(43)(.2,.3,.4));
 for(let t=-3;t<=300;t+=.5)for(const x of [10,200,500]){
  const a=field.sample(x,300,t),b=field.sample(x+1e-5,300,t+1e-5);
  assert.ok(a.speed>=6.3-1e-9&&a.speed<=11.7+1e-9);
  assert.ok(Math.abs(signedDirection(a.direction-field.mean(t).direction))<=30.01);
  assert.ok(Math.abs(a.speed-b.speed)<.001);assert.ok(Math.abs(signedDirection(a.direction-b.direction))<.01);
  assert.ok(Math.abs(Math.hypot(a.vx,a.vy)-a.speed)<1e-10);
  assert.deepEqual(a,replica.sample(x,300,t));
 }
 assert.notDeepEqual(field.sample(100,100,10),field.sample(300,300,10));
});

test('模様は各更新間隔で平均風向の風下へ4 m/sで移流する',()=>{
 const field=createVectorWindField(42,{meanDirection:30});
 for(const time of [-3,0,10,60]){
  const a=field.mean(time),b=field.mean(time+.1);
  const radians=(a.direction+b.direction)*Math.PI/360;
  assert.ok(Math.abs(b.x-a.x+Math.sin(radians)*.4)<1e-9);
  assert.ok(Math.abs(b.y-a.y-Math.cos(radians)*.4)<1e-9);
 }
});

test('OUは同じシードで再現でき、局所変動を0にすると場の風向・風速が位置によらない',()=>{
 const uniform=createVectorWindField(42,{directionVariation:0,speedVariation:0});
 for(const time of [-3,0,1,50,300]){
  const sample=uniform.sample(100,200,time);
  assert.deepEqual(sample,uniform.sample(300,400,time));
  assert.equal(sample.speed,9);
  assert.ok(Math.abs(signedDirection(sample.direction-uniform.mean(time).direction))<1e-9);
 }
 const a=createVectorWindField(42),b=createVectorWindField(42);
 for(const time of [300,0,12.5,-3,0])assert.deepEqual(a.mean(time),b.mean(time));
 assert.notEqual(a.mean(0).direction,a.mean(60).direction);
 const minimumWind=createVectorWindField(42,{meanSpeed:1,speedVariation:0});
 assert.equal(minimumWind.sample(100,200,20).speed,1);
});

test('レースA・Bで全体と局所の風向変動を0にすると真北からの風向に固定する',()=>{
 for(const format of ['A','B']){
  const windSettings=settings({meanDirection:0,directionVariation:0,ouSigma:0});
  const race=createRace({seed:42});
  race.prepare(.75,{format,windSettings});
  const remote=createRace();
  remote.setWindDescriptor(race.windDescriptor);
  assert.equal(race.format,format);
  assert.equal(remote.windDescriptor.settings.vector.ouSigma,0);
  for(const time of [-3,0,1,60,300])for(const [x,y] of [[.1,.2],[.8,.7]]){
   assert.equal(race.windAt(x,y,time).direction,0);
   assert.deepEqual(remote.windAt(x,y,time),race.windAt(x,y,time));
  }
 }
});

test('各艇は同じ場の局所風に対して55度で進み、局所風速が艇速へ反映される',()=>{
 const race=createRace({seed:42});race.randomizeStartPositions();race.prepare(.75,{width:640,height:480});
 race.boats.forEach(b=>{b.human=true;b.retired=true;});
 const a=race.boats[0],b=race.boats[1];Object.assign(a,{retired:false,x:.3,y:.7});Object.assign(b,{retired:false,x:.7,y:.7});
 const before=[a,b].map(boat=>({x:boat.x,y:boat.y}));race.step(.05,.05,640,480);
 assert.notDeepEqual(a.localWind,b.localWind);
 for(const [i,boat] of [a,b].entries()){
  assert.deepEqual(boat.localWind,race.windAt(before[i].x,before[i].y));
  assert.ok(Math.abs(boat.heading-(signedDirection(boat.localWind.direction)-boat.side*55)*Math.PI/180)<1e-10);
  const distance=Math.hypot((boat.x-before[i].x)*640,(boat.y-before[i].y)*480);
  assert.ok(Math.abs(distance-.0334*boat.localWind.speed/6*480*.05)<1e-10);
 }
});

test('物理座標・設定・シード・時刻の配信でオンラインとリプレイの場を復元する',()=>{
 const server=createRace({seed:123,windSettings:settings({meanSpeed:8,updateHz:5})}),client=createRace();
 server.prepare(.75,{width:1000,height:750});client.setWindDescriptor(JSON.parse(JSON.stringify(server.windDescriptor)));
 assert.equal(server.windDescriptor.settings.vector.updateHz,10);
 for(const time of [-3,-1,0,10,120,4]){
  if(time<0)server.advanceCountdown(time+3);else server.step(time,0,1000,750);
  client.setViewState({time:server.time,wind:server.wind,speed:server.speed,windTime:server.windTime});
  for(const x of [.1,.5,.9])assert.deepEqual(client.windAt(x,.7),server.windAt(x,.7));
 }
 const saved=server.windSettings;saved.vector.meanSpeed=1;assert.equal(server.windSettings.vector.meanSpeed,8);
});
