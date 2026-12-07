'use strict';

const assert=require('node:assert/strict');
const {test}=require('node:test');
const {createRace: createRaceEngine,defaultWindSettings,windPresets,validateWindSettings,calculateWindDirection,
  windSequenceForSeed,normalizeDirection,signedDirection}=require('../race-engine');
const createRace=(options={})=>createRaceEngine({...options,spatialSpeed:false});
const phases={phi1:.7,phi2:2.1};

test('風の初期値・プリセットと入力範囲をUIと同じ条件で検証する',()=>{
  assert.deepEqual(defaultWindSettings,{amplitude:20,period:20,irregularity:50});
  assert.deepEqual(windPresets.practice,{amplitude:10,period:25,irregularity:25});
  assert.deepEqual(windPresets.standard,defaultWindSettings);
  assert.deepEqual(windPresets.difficult,{amplitude:30,period:15,irregularity:75});
  for(const settings of [{amplitude:0,period:10,irregularity:0},{amplitude:40,period:30,irregularity:100}]){
    assert.deepEqual(validateWindSettings(settings),settings);
  }
  for(const [key,values] of Object.entries({amplitude:[-1,41,NaN,Infinity,'15'],period:[0,9,31,Infinity],irregularity:[-1,101,NaN]})){
    for(const value of values)assert.throws(()=>validateWindSettings({...defaultWindSettings,[key]:value}),RangeError);
  }
  assert.throws(()=>validateWindSettings(null),RangeError);
  assert.throws(()=>createRace({windSettings:{amplitude:41,period:20,irregularity:50}}),RangeError);
  assert.throws(()=>createRace().prepare(.75,{seed:-1}),RangeError);
});

test('A=0なら時刻・位相・不規則さによらず中心風向で一定になる',()=>{
  for(const time of [-3,0,.05,10,99,300])for(const center of [0,350,359]){
    assert.equal(calculateWindDirection(time,{amplitude:0,period:20,irregularity:100},phases,center),center);
  }
});

test('I=0なら周期Tの単一正弦波になり、I>0では指定の2周期を合成する',()=>{
  for(const time of [-3,0,.1,4,18,50]){
    const settings={amplitude:20,period:10,irregularity:0};
    assert.ok(Math.abs(calculateWindDirection(time,settings,phases)-normalizeDirection(20*Math.sin(2*Math.PI*time/10+phases.phi1)))<1e-10);
    assert.ok(Math.abs(calculateWindDirection(time,settings,phases)-calculateWindDirection(time+10,settings,phases))<1e-10);
    const mixed={...settings,irregularity:100},r=.4;
    const expected=normalizeDirection(20*((1-r)*Math.sin(2*Math.PI*time/10+phases.phi1)+r*Math.sin(2*Math.PI*time/(.31*10)+phases.phi2)));
    assert.equal(calculateWindDirection(time,mixed,phases),expected);
  }
});

test('正規化前の偏差は最大振れ幅を超えず、北をまたいでも0以上360未満になる',()=>{
  for(const amplitude of [0,10,30,40])for(const irregularity of [0,50,100]){
    for(let i=-30;i<=3000;i++){
      const angle=calculateWindDirection(i/10,{amplitude,period:20,irregularity},phases,359);
      assert.ok(angle>=0&&angle<360);
      assert.ok(Math.abs(signedDirection(angle-359))<=amplitude+1e-10);
    }
  }
});

test('同じ経過時間・設定・シードならフレームレートによらず同じ風になる',()=>{
  const settings={amplitude:30,period:13,irregularity:75};
  const slow=createRace({windSettings:settings,seed:123456}),fast=createRace({windSettings:settings,seed:123456});
  slow.prepare(.75);fast.prepare(.75);
  for(let i=1;i<=120;i++)slow.step(i/10,.1,640,480);
  for(let i=1;i<=720;i++)fast.step(i/60,1/60,640,480);
  assert.deepEqual(slow.windPhases,fast.windPhases);
  assert.equal(slow.wind,fast.wind);assert.equal(slow.speed,fast.speed);
  assert.notDeepEqual(windSequenceForSeed(0).phases,windSequenceForSeed(1).phases);
  assert.equal(slow.wind,calculateWindDirection(12,settings,slow.windPhases));
});

test('ゲーム時間を止めれば風向・風速も止まり、時間倍率はゲーム時間に追従する',()=>{
  const race=createRace({seed:42});race.prepare(.75);race.step(5,.05,640,480);
  const state={wind:race.wind,speed:race.speed};
  for(let i=0;i<100;i++)race.step(5,0,640,480);
  assert.deepEqual({wind:race.wind,speed:race.speed},state);
  race.step(20,.05,640,480);
  assert.ok(Math.abs(signedDirection(race.wind-calculateWindDirection(20,defaultWindSettings,race.windPhases)))<1e-10);
});

test('レース中の設定オブジェクト変更は風に影響せず、次のprepareで反映する',()=>{
  const settings={amplitude:10,period:10,irregularity:0};
  const race=createRace();race.prepare(.75,{windSettings:settings,seed:7});
  settings.amplitude=0;race.step(2,.05,640,480);
  assert.equal(race.windSettings.amplitude,10);
  assert.equal(race.wind,calculateWindDirection(2,{amplitude:10,period:10,irregularity:0},race.windPhases));
  race.prepare(.75,{windSettings:settings,seed:7});race.step(2,.05,640,480);
  assert.equal(race.wind,0);
});

test('北をまたぐ正規化角を操舵用の符号付き角に変換して艇を動かす',()=>{
  for(const publicWind of [359,0,1,350]){
    const race=createRace({seed:1});race.randomizeStartPositions();race.prepare(.75);
    race.boats.forEach(b=>{b.retired=true;});const boat=race.boats[0];
    Object.assign(boat,{retired:false,x:.5,y:.5,human:true,side:1});
    // Calling maneuver uses the signed wind loaded by replay/network snapshots.
    race.setViewState({time:1,wind:publicWind,speed:12});race.maneuver(boat);
    const expected=(signedDirection(publicWind)-55)*Math.PI/180;
    assert.ok(Math.abs(boat.turnFrom-expected)<1e-10);
    assert.equal(race.wind,publicWind);
  }
});

test('359度側・0度側のどちらでも、表示と同じ風向に基づいて物理移動する',()=>{
  const seed=42,settings={amplitude:30,period:10,irregularity:100};
  const phases=windSequenceForSeed(seed).phases;
  for(const select of [angle=>angle>359,angle=>angle<1]){
    let time=null;
    for(let i=0;i<6000;i++)if(select(calculateWindDirection(i/100,settings,phases))){time=i/100;break;}
    assert.notEqual(time,null);
    const race=createRace({seed,windSettings:settings});race.randomizeStartPositions();race.prepare(.75);
    race.boats.forEach(boat=>{boat.retired=true;});
    const boat=race.boats[0];Object.assign(boat,{x:.5,y:.5,retired:false,human:true,side:1});
    race.step(time,.05,640,480);
    const heading=(signedDirection(race.wind)-55)*Math.PI/180,velocity=.0334*race.speed/12;
    assert.ok(Math.abs(boat.x-(.5+Math.sin(heading)*velocity*.75*.05))<1e-12);
    assert.ok(Math.abs(boat.y-(.5-Math.cos(heading)*velocity*.05))<1e-12);
  }
});

test('風速の式・位相・変化率は従来の計算を維持する',()=>{
  const seed=123,sequence=windSequenceForSeed(seed),race=createRace({seed});race.prepare(.75);
  for(const time of [0,1,3,10,60]){
    race.step(time,0,640,480);
    const expected=11.5+1.3*Math.sin(time*sequence.speedRate+sequence.speedPhase)+.4*Math.sin(time*.55+sequence.speedPhase);
    assert.equal(race.speed,expected);
  }
});

test('レースの更新中は乱数を生成せず、開始時に決めた位相を保持する',context=>{
  const race=createRace({seed:123});race.prepare(.75);
  const original=race.windPhases;
  context.mock.method(globalThis.crypto,'getRandomValues',()=>{throw new Error('Unexpected random call');});
  context.mock.method(Math,'random',()=>{throw new Error('Unexpected random call');});
  for(let i=0;i<=1000;i++)race.step(i/10,0,640,480);
  assert.deepEqual(race.windPhases,original);
});
