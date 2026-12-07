'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const {defaultWindSettings,defaultVectorWind,vectorWindParameters,validateVectorWind,validateWindSettings}=require('../race-engine');
const html=readFileSync(join(__dirname,'../index.html'),'utf8');
const source=html.slice(html.indexOf('function vectorPreset('),html.indexOf('function canEditWindSettings('));
test('風の設定画面は全ベクトル項目を読み書きし、旧設定にはm/sの初期値を補う',()=>{
 const controls={};for(const [key,p] of Object.entries(vectorWindParameters)){
  controls['vector-'+key]={value:String(p.value),min:String(p.min),max:String(p.max),style:{setProperty(){}}};
  controls['vector-'+key+'-value']={};
 }
 const context=vm.createContext({defaultWindSettings,defaultVectorWind,vectorWindParameters,validateVectorWind,validateWindSettings,$:id=>controls[id],document:{querySelectorAll:()=>[]}});
 vm.runInContext(source,context);
 assert.deepEqual(JSON.parse(JSON.stringify(context.readWindControls().vector)),defaultVectorWind);
 const custom={...defaultVectorWind,meanSpeed:8,directionVariation:20,speedVariation:40,spatialScale:150,timeScale:90,advectionSpeed:3,updateHz:5,meanDirection:10,ouSigma:4,ouReturnTime:120};
 context.setWindControls({vector:custom});assert.deepEqual(JSON.parse(JSON.stringify(context.readWindControls().vector)),custom);
 context.setWindControls({amplitude:20,period:20,irregularity:50,minSpeed:6,maxSpeed:18});
 assert.equal(context.readWindControls().vector.meanSpeed,6);
 controls['vector-updateHz'].value='2.5';assert.throws(()=>context.readWindControls(),RangeError);
});
test('風の設定タブは入力を保ったまま切り替え',()=>{
 const controls={},focused=[];
 for(const name of ['Nature','Display']){
  controls['wind'+name+'Tab']={attributes:{},setAttribute(key,value){this.attributes[key]=value;},focus(){focused.push(name);}};
  controls['wind'+name+'Panel']={hidden:false};
 }
 controls['vector-meanSpeed']={value:'8'};
 const context=vm.createContext({$:id=>controls[id]});
 vm.runInContext(html.slice(html.indexOf('function selectWindSettingsTab('),html.indexOf('function canEditWindSettings(')),context);
 context.selectWindSettingsTab('Display',true);
 assert.equal(controls.windNaturePanel.hidden,true);assert.equal(controls.windDisplayPanel.hidden,false);
 assert.equal(controls.windDisplayTab.attributes['aria-selected'],'true');assert.equal(controls.windDisplayTab.tabIndex,0);
 assert.equal(controls['vector-meanSpeed'].value,'8');
 assert.deepEqual(focused,['Display']);
 context.selectWindSettingsTab('Nature');assert.equal(controls.windNaturePanel.hidden,false);assert.equal(controls.windDisplayPanel.hidden,true);
});

test('戻るで設定を保存・送信し、参加者もレース画面へ戻れる',()=>{
 const start=html.indexOf("$('windSettingsBack').addEventListener('click',()=>{");
 const handler=html.slice(start,html.indexOf('\n});',start)+4);
 function setup(editable,dirty,invalid=false){
  let back;const writes=[],sent=[],modes=[],notices={},settings={vector:{meanSpeed:8}};
  const context=vm.createContext({$:id=>id==='windSettingsBack'?{addEventListener:(_,fn)=>back=fn}:id==='windSettingsNotice'?notices:{focus(){}},
   localStorage:{setItem:(...args)=>writes.push(args)},displayStorageKey:'display',displaySettings:{count:200},windStorageKey:'nature',
   canEditWindSettings:()=>editable,readWindControls:()=>{if(invalid)throw new Error();return settings;},
   online:{},roomClient:{setWindSettings:value=>sent.push(value)},showMode:mode=>modes.push(mode),playMode:'online',toast(){},
   windSettingsOpen:true,windSettingsDirty:dirty,windStorageError:false,pendingWindSettings:null});
  vm.runInContext(handler,context);back();return {context,writes,sent,modes,notices,settings};
 }
 const host=setup(true,true);assert.equal(host.context.windSettingsOpen,false);assert.equal(host.context.windSettingsDirty,false);
 assert.equal(host.context.pendingWindSettings,host.settings);assert.deepEqual(host.sent,[host.settings]);assert.deepEqual(host.modes,['online']);assert.deepEqual(host.writes.map(x=>x[0]),['display','nature']);
 const guest=setup(false,true);assert.equal(guest.context.windSettingsOpen,false);assert.equal(guest.sent.length,0);assert.deepEqual(guest.modes,['online']);
 const unchanged=setup(true,false);assert.equal(unchanged.sent.length,0);assert.equal(unchanged.context.windSettingsOpen,false);
 const invalid=setup(true,true,true);assert.equal(invalid.context.windSettingsOpen,true);assert.equal(invalid.sent.length,0);assert.match(invalid.notices.textContent,/範囲外/);
 assert.doesNotMatch(html,/id="saveWindSettings"/);
});
