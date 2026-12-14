'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const {defaultWindSettings,defaultVectorWind,vectorWindParameters,validateVectorWind,validateWindSettings}=require('../race-engine');
const html=readFileSync(join(__dirname,'../index.html'),'utf8');
const source=html.slice(html.indexOf('function vectorPreset('),html.indexOf('function canEditWindSettings('));
test('風の設定画面は編集可能な項目を読み書きし、旧設定に固定値を適用する',()=>{
 const controls={};for(const [key,p] of Object.entries(vectorWindParameters)){
  controls['vector-'+key]={value:String(p.value),min:String(p.min),max:String(p.max),style:{setProperty(){}}};
  controls['vector-'+key+'-value']={};
 }
 const context=vm.createContext({defaultWindSettings,defaultVectorWind,vectorWindParameters,validateVectorWind,validateWindSettings,$:id=>controls[id],document:{querySelectorAll:()=>[]}});
 vm.runInContext(source,context);
 assert.deepEqual(JSON.parse(JSON.stringify(context.readWindControls().vector)),defaultVectorWind);
 assert.deepEqual(['practice','standard','difficult'].map(name=>context.vectorPreset(name).meanSpeed),[6,9,12]);
 const custom={...defaultVectorWind,meanSpeed:8,directionVariation:20,speedVariation:40,spatialScale:150,timeScale:90,meanDirection:10,ouSigma:4};
 context.setWindControls({vector:{...custom,advectionSpeed:3,updateHz:5,ouReturnTime:120}});
 assert.deepEqual(JSON.parse(JSON.stringify(context.readWindControls().vector)),custom);
 context.setWindControls({amplitude:20,period:20,irregularity:50,minSpeed:6,maxSpeed:18});
 assert.equal(context.readWindControls().vector.meanSpeed,9);
 for(const [key,min,max] of [['meanSpeed',1,15],['spatialScale',50,500],['timeScale',10,200],['ouSigma',0,30]]){
  assert.equal(controls['vector-'+key].min,String(min));
  assert.equal(controls['vector-'+key].max,String(max));
  for(const value of [min,max]){
   controls['vector-'+key].value=String(value);
   assert.equal(context.readWindControls().vector[key],value);
  }
  controls['vector-'+key].value=String(max+1);assert.throws(()=>context.readWindControls(),RangeError);
  controls['vector-'+key].value=String(max);
 }
});
test('風の設定タブは入力を保ったまま切り替え',()=>{
 const controls={},focused=[];
 const windSettingsTabs=['Race','Nature','Display','Boat'];
 for(const name of windSettingsTabs){
  controls['wind'+name+'Tab']={attributes:{},setAttribute(key,value){this.attributes[key]=value;},focus(){focused.push(name);}};
  controls['wind'+name+'Panel']={hidden:false};
 }
 controls['vector-meanSpeed']={value:'8'};
 const context=vm.createContext({$:id=>controls[id],windSettingsTabs});
 vm.runInContext(html.slice(html.indexOf('function selectWindSettingsTab('),html.indexOf('function canEditWindSettings(')),context);
 context.selectWindSettingsTab('Display',true);
 assert.equal(controls.windNaturePanel.hidden,true);assert.equal(controls.windDisplayPanel.hidden,false);
 assert.equal(controls.windDisplayTab.attributes['aria-selected'],'true');assert.equal(controls.windDisplayTab.tabIndex,0);
 assert.equal(controls['vector-meanSpeed'].value,'8');
 assert.deepEqual(focused,['Display']);
 context.selectWindSettingsTab('Boat',true);
 assert.equal(controls.windBoatPanel.hidden,false);assert.equal(controls.windDisplayPanel.hidden,true);
 assert.deepEqual(focused,['Display','Boat']);
 context.selectWindSettingsTab('Nature');assert.equal(controls.windNaturePanel.hidden,false);assert.equal(controls.windDisplayPanel.hidden,true);
 context.selectWindSettingsTab('Race');assert.equal(controls.windRacePanel.hidden,false);assert.equal(controls.windNaturePanel.hidden,true);
});

test('戻るで設定を保存・送信し、参加者もレース画面へ戻れる',()=>{
 const start=html.indexOf("$('windSettingsBack').addEventListener('click',()=>{");
 const handler=html.slice(start,html.indexOf('\n});',start)+4);
 function setup(editable,dirty,invalid=false,boatDirty=false,raceDirty=false,countdownDirty=false,angleDirty=false,angleMode='manual',upperMarkDirty=false){
  let back;const writes=[],sent=[],modes=[],notices={},settings={vector:{meanSpeed:8}},boatSettings={pumpCount:8};
  const controls={windSettingsBack:{addEventListener:(_,fn)=>back=fn},windSettingsNotice:notices,startLineAngleOptions:{querySelector:()=>({value:angleMode})},startLineAngle:{value:"12"},upperMarkPosition:{value:'65'},upperMarkOptions:{querySelector:()=>({value:'manual'})},countdownSeconds:{value:"25"},raceFormatOptions:{querySelector:()=>({value:'B'})}};
  const context=vm.createContext({$:id=>controls[id]??{focus(){}},
   localStorage:{setItem:(...args)=>writes.push(args)},displayStorageKey:'display',displaySettings:{count:200},windStorageKey:'nature',boatStorageKey:'boat',
   upperMarkDirty,upperMarkStorageKey:'upper-mark',validateUpperMark:require('../race-engine').validateUpperMark,
   startLineAngleModeStorageKey:'angle-mode',pendingStartLineAngleMode:'manual',validateStartLineAngleMode:require('../race-engine').validateStartLineAngleMode,
   startLineAngleStorageKey:'angle',startLineAngleDirty:angleDirty,pendingStartLineAngle:0,validateStartLineAngle:require('../race-engine').validateStartLineAngle,
   countdownStorageKey:'countdown',countdownDirty,pendingCountdownSeconds:10,validateCountdownSeconds:require('../race-engine').validateCountdownSeconds,
   raceFormatStorageKey:'format',validateRaceFormat:require('../race-engine').validateRaceFormat,pendingRaceFormat:'A',raceFormatDirty:raceDirty,
   canEditWindSettings:()=>editable,readWindControls:()=>{if(invalid)throw new Error();return settings;},readBoatControls:()=>boatSettings,
   online:{windSettings:settings},roomClient:{setWindSettings:(...values)=>sent.push(values)},showMode:mode=>modes.push(mode),playMode:'online',toast(){},
   windSettingsOpen:true,windSettingsDirty:dirty,boatSettingsDirty:boatDirty,windStorageError:false,pendingWindSettings:null,pendingBoatSettings:null});
  vm.runInContext(handler,context);back();return {context,writes,sent,modes,notices,settings,boatSettings};
 }
 const host=setup(true,true);assert.equal(host.context.windSettingsOpen,false);assert.equal(host.context.windSettingsDirty,false);
 assert.equal(host.context.pendingWindSettings,host.settings);assert.deepEqual(host.sent,[[host.settings,undefined,undefined,undefined,undefined,undefined,undefined]]);assert.deepEqual(host.modes,['online']);assert.deepEqual(host.writes.map(x=>x[0]),['display','nature']);
 const boatOnly=setup(true,false,false,true);
 assert.equal(boatOnly.context.pendingBoatSettings,boatOnly.boatSettings);
 assert.deepEqual(boatOnly.sent,[[boatOnly.settings,boatOnly.boatSettings,undefined,undefined,undefined,undefined,undefined]]);
 assert.deepEqual(boatOnly.writes.map(x=>x[0]),['display','boat']);
 const formatOnly=setup(true,false,false,false,true);
 assert.equal(formatOnly.context.pendingRaceFormat,'B');
 assert.deepEqual(formatOnly.sent,[[formatOnly.settings,undefined,'B',undefined,undefined,undefined,undefined]]);
 assert.deepEqual(formatOnly.writes.at(-1),['format','B']);
 const countdownOnly=setup(true,false,false,false,false,true);
 assert.equal(countdownOnly.context.pendingCountdownSeconds,25);
 assert.deepEqual(countdownOnly.sent,[[countdownOnly.settings,undefined,undefined,25,undefined,undefined,undefined]]);
 assert.deepEqual(countdownOnly.writes.at(-1),['countdown',25]);
 const angleOnly=setup(true,false,false,false,false,false,true);
 assert.equal(angleOnly.context.pendingStartLineAngle,12);
 assert.deepEqual(angleOnly.sent,[[angleOnly.settings,undefined,undefined,undefined,12,'manual',undefined]]);
 assert.deepEqual(angleOnly.writes.slice(-2),[['angle',12],['angle-mode','manual']]);
 const randomOnly=setup(true,false,false,false,false,false,true,'random');
 assert.equal(randomOnly.context.pendingStartLineAngleMode,'random');
 assert.equal(randomOnly.context.pendingStartLineAngle,12);
 assert.deepEqual(randomOnly.sent,[[randomOnly.settings,undefined,undefined,undefined,12,'random',undefined]]);
 assert.deepEqual(randomOnly.writes.at(-1),['angle-mode','random']);
 const invalidMode=setup(true,false,false,false,false,false,true,'invalid');
 assert.equal(invalidMode.context.windSettingsOpen,true);assert.equal(invalidMode.sent.length,0);
 const guest=setup(false,true,false,false,true);assert.equal(guest.context.windSettingsOpen,false);assert.equal(guest.sent.length,0);assert.deepEqual(guest.modes,['online']);assert.equal(guest.context.pendingRaceFormat,'A');
 const unchanged=setup(true,false);assert.equal(unchanged.sent.length,0);assert.equal(unchanged.context.windSettingsOpen,false);
 const mark=setup(true,false,false,false,false,false,false,'manual',true);
 assert.deepEqual(mark.sent,[[mark.settings,undefined,undefined,undefined,undefined,undefined,{mode:'manual',position:65}]]);
 assert.deepEqual(mark.writes.at(-1),['upper-mark','{"mode":"manual","position":65}']);
 const invalid=setup(true,true,true);assert.equal(invalid.context.windSettingsOpen,true);assert.equal(invalid.sent.length,0);assert.match(invalid.notices.textContent,/範囲外/);
 assert.doesNotMatch(html,/id="saveWindSettings"/);
});
