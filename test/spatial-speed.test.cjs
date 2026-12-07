'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {createSimplexNoise,createVectorWindField,createRace,defaultVectorWind,vectorWindParameters,validateWindSettings,signedDirection}=require('../race-engine');
const settings=vector=>({amplitude:20,period:20,irregularity:50,vector});

test('初期値と各設定の範囲・型を検証する',()=>{
 assert.equal(defaultVectorWind.meanSpeed,6);assert.equal(defaultVectorWind.directionVariation,30);assert.equal(defaultVectorWind.speedVariation,30);
 assert.equal(defaultVectorWind.spatialScale,200);assert.equal(defaultVectorWind.timeScale,60);assert.equal(defaultVectorWind.advectionSpeed,2);assert.equal(defaultVectorWind.updateHz,10);
 for(const [key,p] of Object.entries(vectorWindParameters))for(const value of [NaN,Infinity,'1',null,p.min-1,p.max+1])assert.throws(()=>validateWindSettings(settings({[key]:value})),RangeError);
 assert.throws(()=>validateWindSettings(settings({updateHz:2.5})),RangeError);
 assert.throws(()=>validateWindSettings(settings(null)),RangeError);
 assert.throws(()=>createVectorWindField(-1),RangeError);
});

test('Simplexベクトル場は空間・時間に連続し、風速と局所偏角の範囲を守る',()=>{
 const noise=createSimplexNoise(42),field=createVectorWindField(42),replica=createVectorWindField(42);
 assert.notEqual(noise(.2,.3,.4),createSimplexNoise(43)(.2,.3,.4));
 for(let t=-3;t<=300;t+=.5)for(const x of [10,200,500]){
  const a=field.sample(x,300,t),b=field.sample(x+1e-5,300,t+1e-5);
  assert.ok(a.speed>=4.2-1e-9&&a.speed<=7.8+1e-9);
  assert.ok(Math.abs(signedDirection(a.direction-field.mean(t).direction))<=30.01);
  assert.ok(Math.abs(a.speed-b.speed)<.001);assert.ok(Math.abs(signedDirection(a.direction-b.direction))<.01);
  assert.ok(Math.abs(Math.hypot(a.vx,a.vy)-a.speed)<1e-10);
  assert.deepEqual(a,replica.sample(x,300,t));
 }
 assert.notDeepEqual(field.sample(100,100,10),field.sample(300,300,10));
});

test('一定の平均風向では模様が風下へ指定したm/sで移流する',()=>{
 // A huge evolution time is not needed: compare z at the same instant after
 // compensating advection against an otherwise identical zero-advection field.
 const moving=createVectorWindField(42,{ouSigma:0,meanDirection:0,advectionSpeed:2});
 const fixed=createVectorWindField(42,{ouSigma:0,meanDirection:0,advectionSpeed:0});
 for(const time of [0,10,60]){
  const distance=(time+3)*2;
  const a=moving.sample(250,200+distance,time),b=fixed.sample(250,200,time);
  assert.ok(Math.abs(a.speed-b.speed)<1e-10);assert.ok(Math.abs(signedDirection(a.direction-b.direction))<1e-9);
 }
 const east=createVectorWindField(42,{ouSigma:0,meanDirection:30,advectionSpeed:2});
 const still=createVectorWindField(42,{ouSigma:0,meanDirection:30,advectionSpeed:0});
 const d=26,rad=Math.PI/6;
 const a=east.sample(250-Math.sin(rad)*d,200+Math.cos(rad)*d,10),b=still.sample(250,200,10);
 assert.ok(Math.abs(a.speed-b.speed)<1e-10);
});

test('OUは同じシードで再現でき、無変動設定では一定のベクトルになる',()=>{
 const fixed=createVectorWindField(42,{ouSigma:0,directionVariation:0,speedVariation:0,meanDirection:0});
 for(const time of [-3,0,1,50,300])assert.deepEqual(fixed.sample(100,200,time),{direction:0,speed:6,vx:-0,vy:6});
 const a=createVectorWindField(42),b=createVectorWindField(42);
 for(const time of [300,0,12.5,-3,0])assert.deepEqual(a.mean(time),b.mean(time));
 assert.notEqual(a.mean(0).direction,a.mean(60).direction);
 const calm=createVectorWindField(42,{meanSpeed:0});assert.equal(calm.sample(100,200,20).speed,0);
});

test('各艇は同じ場の局所風に対して55度で進み、局所風速が艇速へ反映される',()=>{
 const race=createRace({seed:42});race.randomizeStartPositions();race.prepare(.75,{width:640,height:480});
 race.boats.forEach(b=>{b.human=true;b.retired=true;});
 const a=race.boats[0],b=race.boats[1];Object.assign(a,{retired:false,x:.3,y:.7});Object.assign(b,{retired:false,x:.7,y:.7});
 const before=[a,b].map(boat=>({x:boat.x,y:boat.y}));race.step(.05,.05,640,480);
 assert.notDeepEqual(a.localWind,b.localWind);
 for(const [i,boat] of [a,b].entries()){
  assert.deepEqual(boat.localWind,race.windAt(before[i].x,before[i].y));
  assert.ok(Math.abs(boat.heading-(signedDirection(boat.localWind.direction)-55)*Math.PI/180)<1e-10);
  const distance=Math.hypot((boat.x-before[i].x)*640,(boat.y-before[i].y)*480);
  assert.ok(Math.abs(distance-.0334*boat.localWind.speed/6*480*.05)<1e-10);
 }
});

test('物理座標・設定・シード・時刻の配信でオンラインとリプレイの場を復元する',()=>{
 const server=createRace({seed:123,windSettings:settings({meanSpeed:8,updateHz:5})}),client=createRace();
 server.prepare(.75,{width:1000,height:750});client.setWindDescriptor(JSON.parse(JSON.stringify(server.windDescriptor)));
 for(const time of [-3,-1,0,10,120,4]){
  if(time<0)server.advanceCountdown(time+3);else server.step(time,0,1000,750);
  client.setViewState({time:server.time,wind:server.wind,speed:server.speed,windTime:server.windTime});
  for(const x of [.1,.5,.9])assert.deepEqual(client.windAt(x,.7),server.windAt(x,.7));
 }
 const saved=server.windSettings;saved.vector.meanSpeed=1;assert.equal(server.windSettings.vector.meanSpeed,8);
});
