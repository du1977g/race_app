'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const vm=require('node:vm');
const {readFileSync}=require('node:fs');
const source=readFileSync(require('node:path').join(__dirname,'../race-engine.js'),'utf8');
function setup(format){
 const context=vm.createContext({module:{exports:{}}});
 vm.runInContext(source.replace('return {boats,markApproach,','return {prestartMove,boats,markApproach,'),context);
 const race=context.module.exports.createRace({spatialSpeed:false,seed:42});
 race.prepare(.75,{format,seed:42,windSettings:{amplitude:0,period:20,irregularity:0}});
 race.boats.forEach((b,i)=>Object.assign(b,{human:true,x:.1+i*.15,y:.95,prestartRemaining:0}));
 return race;
}
test('優先艇の移動は相手艇の位置を変更しない（A・B）',()=>{
 for(const format of ['A','B'])for(const otherSide of [-1,1]){
  const race=setup(format),[boat,other]=race.boats;
  Object.assign(boat,{x:.5,y:.95,side:1});
  Object.assign(other,{x:.502,y:.949,side:otherSide});
  const x=other.x,y=other.y;
  race.prestartMove(boat,.001,-.001);
  assert.equal(other.x,x);assert.equal(other.y,y);
  assert.ok(boat.x>.5);assert.ok(boat.y<.95);
 }
});
test('ポート艇は1秒かけて風下へ1/4艇身回避し、横へ押されない（A・B）',()=>{
 for(const format of ['A','B']){
  const race=setup(format),[port,starboard]=race.boats;
  Object.assign(port,{x:.5,y:.95,side:-1});
  Object.assign(starboard,{x:.504,y:.95,side:1});
  race.prestart(starboard,'upwind');
  race.advanceCountdown(.05);
  assert.ok(port.prestartYieldRemaining>0);
  const quarter=5*contextScale();
  assert.ok(Math.abs(port.prestartYieldY*480-quarter)<1e-8);
  const x=port.x,y=port.y;
  race.advanceCountdown(.5);
  assert.equal(port.x,x);assert.ok(port.y>y);
  assert.ok(port.prestartYieldRemaining<.6);
 }
});
function contextScale(){const {startLineLeft,startLineRight}=require('../race-engine');return (startLineRight-startLineLeft)*640/200;}
