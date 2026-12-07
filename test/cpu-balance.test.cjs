'use strict';
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const Module=require('node:module');
const {test}=require('node:test');
const scoring=require('../scoring');
const baseline=require('./fixtures/cpu-series-v1.2.11.json');
function seededEngine(){
 // Give the actual engine a repeatable course/start randomizer without changing global Math.
 const filename=join(__dirname,'../race-engine.js');
 const source=readFileSync(filename,'utf8').replace('const startLineY=',
  'let state=1;const Math=Object.create(globalThis.Math);Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);exports.seedCourse=value=>{state=value;};\nconst startLineY=');
 const compiled=new Module(filename,module);compiled._compile(source,filename);return compiled.exports;
}
test('5艇の31レースシリーズは、旧設定より合計点差を縮め、全艇が完走する',()=>{
 const engine=seededEngine();let previousSum=0,currentSum=0;
 for(const fixture of baseline.cases){
  const series=scoring.createSeries();
  for(let round=0;round<baseline.raceCount;round++){
   const seed=fixture.seedBase+round*baseline.seedStride;engine.seedCourse(seed);
   const race=engine.createRace({cpuProfiles:true,windSettings:fixture.windSettings,seed,spatialSpeed:false});
   race.boats.forEach(boat=>{boat.human=false;});race.randomizeStartPositions();race.prepare(fixture.height/fixture.width);race.advanceCountdown(3);
   for(let step=1;step<=6000&&!race.boats.every(race.raceEnded);step++)race.step(step*.05,.05,fixture.width,fixture.height);
   for(const boat of race.boats)assert.ok(boat.finishAt!=null,`${fixture.preset} ${fixture.width}px seed ${seed}: ${boat.name}`);
   scoring.recordRace(series,round,race.boats.map((boat,index)=>({id:String(index),name:index===0?'YOU':boat.name})),race.boats);
  }
  const rows=scoring.standings(series),points=rows.map(row=>row.gross);
  const spread=Math.max(...points)-Math.min(...points);
  assert.equal(rows.length,5);assert.equal(series.races.length,31);assert.equal(points.reduce((a,b)=>a+b,0),465);
  previousSum+=fixture.spread;currentSum+=spread;
  // Three-second stationary tacks change individual course outcomes; compare the full set below.
  console.log('成績比較',fixture.preset,fixture.width,{before:fixture.spread,after:spread,points:rows.map(row=>[row.name,row.gross])});
 }
 assert.ok(currentSum<previousSum*.8,'Combined score gap should improve by at least 20%');
});
