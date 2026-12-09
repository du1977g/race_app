(function(exports){
'use strict';

const startLineY=.87,startLineLeft=.445,startLineRight=.555;
const startLineCenter=(startLineLeft+startLineRight)/2;
function validateRaceFormat(value='A'){
if(value!=='A'&&value!=='B')throw new RangeError('Invalid race format');
return value;
}
const gridSize=34,gridMeters=50;
const hullOutline=[[0,-12],[7,8],[0,5],[-7,8]];
const boatDotRadius=2;
const hullStrokeWidth=1.2;
const hullLength=hullOutline[1][1]-hullOutline[0][1];
const leftCourseEdge=.05,rightCourseEdge=.95;
function limit(value,min,max){
return Math.max(min,Math.min(max,value));
}
const markRadius=6,markStrokeWidth=1.5;
const markCaptureRadius=markRadius+hullLength;
const upperMarkExclusionRadius=8;
const upperMarkBoundaryY=markRadius+markStrokeWidth/2;
const upperMarkPassHeight=12;
const onlineCourse={width:640,height:480};
const countdownSeconds=3;
const defaultWindSettings=Object.freeze({amplitude:20,period:20,irregularity:50});
const defaultWindSpeedRange=Object.freeze({minSpeed:6,maxSpeed:18});
function validateWindSpeedRange(value={}){
const minSpeed=value.minSpeed===undefined?6:value.minSpeed,maxSpeed=value.maxSpeed===undefined?18:value.maxSpeed;
if(!Number.isFinite(minSpeed)||!Number.isFinite(maxSpeed)||minSpeed<0||maxSpeed>40||minSpeed>maxSpeed)throw new RangeError('Invalid wind speed range');
return {minSpeed,maxSpeed};
}
const windPresets=Object.freeze({practice:Object.freeze({amplitude:10,period:25,irregularity:25}),
  standard:defaultWindSettings,difficult:Object.freeze({amplitude:30,period:15,irregularity:75})});
function validateWindSettings(value){
if(!value||typeof value!=='object')throw new RangeError('Invalid wind settings');
const {amplitude,period,irregularity}=value;
if(!Number.isFinite(amplitude)||amplitude<0||amplitude>40||
   !Number.isFinite(period)||period<10||period>30||
   !Number.isFinite(irregularity)||irregularity<0||irregularity>100)throw new RangeError('Invalid wind settings');
return {amplitude,period,irregularity,...(value.minSpeed===undefined&&value.maxSpeed===undefined?{}:validateWindSpeedRange(value)),...(value.vector===undefined?{}:{vector:validateVectorWind(value.vector)})};
}
function normalizeDirection(angle){return ((angle%360)+360)%360;}
function signedDirection(angle){return normalizeDirection(angle+180)-180;}
const vectorWindParameters=Object.freeze({
 meanSpeed:{label:'平均風速',unit:'m/s',min:1,max:15,step:.1,value:9},
 directionVariation:{label:'局所的な風向変動（±）',unit:'度',min:0,max:45,step:1,value:30},
 speedVariation:{label:'局所的な風速変動（±）',unit:'%',min:0,max:90,step:1,value:30},
 spatialScale:{label:'空間変動スケール',unit:'m',min:50,max:500,step:5,value:200},
 timeScale:{label:'時間変動スケール',unit:'秒',min:10,max:200,step:5,value:60},
 meanDirection:{label:'平均風向（北から）',unit:'度',min:-30,max:30,step:1,value:0},
});
const defaultVectorWind=Object.freeze({
 ...Object.fromEntries(Object.entries(vectorWindParameters).map(([key,p])=>[key,p.value])),
 advectionSpeed:4,updateHz:10,ouSigma:8,ouReturnTime:60
});
function validateVectorWind(value={}){
if(!value||typeof value!=='object'||Array.isArray(value))throw new RangeError('Invalid vector wind');
const result={...defaultVectorWind};
for(const [key,p] of Object.entries(vectorWindParameters)){
 const v=value[key]===undefined?p.value:value[key];
 if(!Number.isFinite(v)||v<p.min||v>p.max)throw new RangeError('Invalid vector wind: '+key);
 result[key]=v;
}
return result;
}
function seededWindRandom(seed){
let state=seed>>>0;
return ()=>{state=(state+0x6d2b79f5)>>>0;let v=state;v=Math.imul(v^(v>>>15),v|1);v^=v+Math.imul(v^(v>>>7),v|61);return ((v^(v>>>14))>>>0)/4294967296;};
}
// Tetrahedral 3D simplex gradient noise, not cubic-lattice Perlin noise.
function createSimplexNoise(seed){
const random=seededWindRandom(seed),table=Array.from({length:256},(_,i)=>i);
for(let i=255;i>0;i--){const j=Math.floor(random()*(i+1));[table[i],table[j]]=[table[j],table[i]];}
const p=[...table,...table],g=[[1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],[1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],[0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]];
return (x,y,z)=>{
 const skew=(x+y+z)/3,i=Math.floor(x+skew),j=Math.floor(y+skew),k=Math.floor(z+skew),unskew=(i+j+k)/6;
 const a=x-i+unskew,b=y-j+unskew,c=z-k+unskew;
 let i1,j1,k1,i2,j2,k2;
 if(a>=b){if(b>=c){[i1,j1,k1,i2,j2,k2]=[1,0,0,1,1,0];}else if(a>=c){[i1,j1,k1,i2,j2,k2]=[1,0,0,1,0,1];}else{[i1,j1,k1,i2,j2,k2]=[0,0,1,1,0,1];}}
 else if(b<c){[i1,j1,k1,i2,j2,k2]=[0,0,1,0,1,1];}else if(a<c){[i1,j1,k1,i2,j2,k2]=[0,1,0,0,1,1];}else{[i1,j1,k1,i2,j2,k2]=[0,1,0,1,1,0];}
 const corner=(di,dj,dk,offset)=>{
  const xx=a-di+offset,yy=b-dj+offset,zz=c-dk+offset,q=.6-xx*xx-yy*yy-zz*zz;
  if(q<=0)return 0;const grad=g[p[(i+di&255)+p[(j+dj&255)+p[k+dk&255]]]%12];
  return q*q*q*q*(grad[0]*xx+grad[1]*yy+grad[2]*zz);
 };
 return limit(32*(corner(0,0,0,0)+corner(i1,j1,k1,1/6)+corner(i2,j2,k2,1/3)+corner(1,1,1,.5)),-1,1);
};
}
function createVectorWindField(seed,settings={}){
if(!Number.isInteger(seed)||seed<0||seed>4294967295)throw new RangeError('Invalid wind seed');
const config=validateVectorWind(settings),noise=createSimplexNoise(seed^0x93ab731f),random=seededWindRandom(seed^0xad124fa3);
const normal=()=>Math.sqrt(-2*Math.log(Math.max(1e-12,random())))*Math.cos(2*Math.PI*random());
// Generate the fixed 100ms OU grid as needed, independently of frame cadence.
const start=-3,dt=.1,angles=[config.meanDirection+config.ouSigma*normal()],dx=[0],dy=[0];
const decay=Math.exp(-dt/config.ouReturnTime),innovation=config.ouSigma*Math.sqrt(1-decay*decay);
function mean(time){
 const s=Math.max(0,(time-start)/dt),index=Math.floor(s),f=s-index;
 for(let i=angles.length;i<=index+1;i++){
 angles[i]=config.meanDirection+(angles[i-1]-config.meanDirection)*decay+innovation*normal();
 const rad=(angles[i-1]+angles[i])/2*Math.PI/180;
 dx[i]=dx[i-1]-Math.sin(rad)*config.advectionSpeed*dt;
 dy[i]=dy[i-1]+Math.cos(rad)*config.advectionSpeed*dt;
 }
 const lerp=a=>a[index]+(a[index+1]-a[index])*f;
 return {direction:lerp(angles),x:lerp(dx),y:lerp(dy)};
}
let cachedTime=null,fromMean,toMean;
function sample(xMeters,yMeters,time){
 const tick=Math.floor(time*config.updateHz),from=tick/config.updateHz,to=(tick+1)/config.updateHz,blend=(time-from)*config.updateHz;
 if(cachedTime!==tick){cachedTime=tick;fromMean=mean(from);toMean=mean(to);}
 function at(m,t){
  const x=(xMeters-m.x)/config.spatialScale+17.3,y=(yMeters-m.y)/config.spatialScale+41.7,z=t/config.timeScale+9.1;
  return {direction:m.direction+config.directionVariation*noise(x,y,z),speed:config.meanSpeed*(1+config.speedVariation/100*noise(x+31.7,y-23.2,z+17.8))};
 }
 const a=at(fromMean,from),b=at(toMean,to),direction=normalizeDirection(a.direction+signedDirection(b.direction-a.direction)*blend),speed=a.speed+(b.speed-a.speed)*blend,rad=direction*Math.PI/180;
 return {direction,speed,vx:-Math.sin(rad)*speed,vy:Math.cos(rad)*speed};
}
return {sample,mean,config};
}
function windSequenceForSeed(seed){
if(!Number.isInteger(seed)||seed<0||seed>4294967295)throw new RangeError('Invalid wind seed');
let state=seed;
function random(){
let value=state=(state+0x6D2B79F5)>>>0;
value=Math.imul(value^(value>>>15),value|1);
value^=value+Math.imul(value^(value>>>7),value|61);
return ((value^(value>>>14))>>>0)/4294967296;
}
return {phases:{phi1:random()*Math.PI*2,phi2:random()*Math.PI*2},
  speedPhase:random()*Math.PI*2,speedRate:.12+random()*.1};
}
function calculateWindDirection(time,settings,phases,center=0){
const {amplitude,period,irregularity}=validateWindSettings(settings);
if(!Number.isFinite(time)||!Number.isFinite(center)||!phases||
   !Number.isFinite(phases.phi1)||!Number.isFinite(phases.phi2))throw new RangeError('Invalid wind calculation');
const r=.4*irregularity/100;
return normalizeDirection(center+amplitude*((1-r)*Math.sin(2*Math.PI*time/period+phases.phi1)+
  r*Math.sin(2*Math.PI*time/(.31*period)+phases.phi2)));
}
const boatParameters=Object.freeze({
  pumpCount:Object.freeze({label:'パンピング回数',min:1,max:8,step:1,value:3,unit:'回'}),
  pumpSeconds:Object.freeze({label:'パンピング時間',min:1,max:8,step:1,value:3,unit:'秒'}),
  upwindPumpSpeedIncrease:Object.freeze({label:'パンピング時の艇速増加率（上り）',min:10,max:50,step:1,value:20,unit:'%'}),
  downwindPumpSpeedIncrease:Object.freeze({label:'パンピング時の艇速増加率（下り）',min:10,max:50,step:1,value:10,unit:'%'}),
  upwindAngle:Object.freeze({label:'上りの角度（風上から）',min:30,max:75,step:1,value:55,unit:'度'}),
  downwindAngle:Object.freeze({label:'下りの角度（風下から）',min:5,max:60,step:1,value:30,unit:'度'}),
  tackSeconds:Object.freeze({label:'タックの所要時間',min:.1,max:5,step:.1,value:1,unit:'秒'}),
  jibeSeconds:Object.freeze({label:'ジャイブの所要時間',min:.1,max:5,step:.1,value:1,unit:'秒'})
});
const defaultBoatSettings=Object.freeze(Object.fromEntries(Object.entries(boatParameters).map(([key,p])=>[key,p.value])));
function validateBoatSettings(value={}){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new RangeError('Invalid boat settings');
  const settings={...defaultBoatSettings};
  for(const [key,p] of Object.entries(boatParameters)){
    const speedIncrease=key==='upwindPumpSpeedIncrease'||key==='downwindPumpSpeedIncrease';
    const sourceKey=speedIncrease&&!Object.hasOwn(value,key)?'pumpSpeedIncrease':key;
    if(!Object.hasOwn(value,sourceKey))continue;
    const number=value[sourceKey];
    if(!Number.isFinite(number)||number<p.min||number>p.max||Math.abs(number/p.step-Math.round(number/p.step))>1e-9){
      throw new RangeError('Invalid boat setting: '+key);
    }
    settings[key]=number;
  }
  return settings;
}
const downwindSpeedMultiplier=1.5,automaticManeuverNoticeSeconds=1;
const markApproachFraction=1/5,finishApproachFraction=1/5;
const finishWindowSeconds=30;
// CPU-only tactical differences. Sailing speed, angles and turn duration stay shared.
const cpuProfiles=Object.freeze([
  Object.freeze({name:'HAWK',type:'風向変化敏感型',header:2,averageSeconds:1,minTackSeconds:2}),
  Object.freeze({name:'CRUISER',type:'タック最小化型',header:7,averageSeconds:3,minTackSeconds:9}),
  Object.freeze({name:'GUARDIAN',type:'中央キープ型',header:6,averageSeconds:4,minTackSeconds:7,centerWidth:.075}),
  Object.freeze({name:'GAMBLER',type:'風向予測型',header:5,averageSeconds:5,minTackSeconds:6,historySeconds:60,predictSeconds:30,minHistorySeconds:15})
]);
const automaticYellowProfile=Object.freeze({name:'YOU',type:'バランス型・自動レース時',header:6,averageSeconds:3,minTackSeconds:6});
function averageObservedWind(history,seconds){
  if(!history.length)return 0;
  const end=history[history.length-1],start=Math.max(history[0].time,end.time-seconds);
  let total=0,duration=0;
  for(let i=1;i<history.length;i++){
    const a=history[i-1],b=history[i],from=Math.max(start,a.time),dt=b.time-from;
    if(dt<=0)continue;
    const first=a.value+(b.value-a.value)*(from-a.time)/(b.time-a.time);
    total+=(first+b.value)*.5*dt;duration+=dt;
  }
  return duration?total/duration:end.value;
}
function predictObservedWind(history,profile){
  const current=averageObservedWind(history,profile.averageSeconds),end=history.at(-1);
  if(!end||end.time-history[0].time<profile.minHistorySeconds)return current;
  const start=Math.max(history[0].time,end.time-profile.historySeconds);
  let weight=0,tx=0,wy=0,xx=0,xy=0;
  // Time-weighted linear regression of observed bearings; no wind generator access.
  for(let i=1;i<history.length;i++){
    const a=history[i-1],b=history[i],from=Math.max(start,a.time),dt=b.time-from;
    if(dt<=0)continue;
    const first=a.value+(b.value-a.value)*(from-a.time)/(b.time-a.time);
    const x=(from+b.time)/2-end.time,y=(first+b.value)/2;
    weight+=dt;tx+=x*dt;wy+=y*dt;xx+=x*x*dt;xy+=x*y*dt;
  }
  const variance=xx-tx*tx/weight,slope=variance>1e-9?(xy-tx*wy/weight)/variance:0;
  return current+limit(wy/weight+slope*(profile.predictSeconds-tx/weight)-current,-40,40);
}
function createRace(options={}){
const initialWindSettings=validateWindSettings(options.windSettings??defaultWindSettings);
const initialBoatSettings=validateBoatSettings(options.boatSettings);
const initialFormat=validateRaceFormat(options.format);
let boatSettings=initialBoatSettings,format=initialFormat;
const boats=[{name:'YELLOW',color:'#f5d328',sail:'JPN 07',y:startLineY,side:1,dist:0,human:true},{name:'BLUE',color:'#529dff',sail:'USA 21',y:startLineY,side:1,dist:0},{name:'PURPLE',color:'#a855f7',sail:'NZL 03',y:startLineY,side:1,dist:0},{name:'ORANGE',color:'#f49332',sail:'AUS 14',y:startLineY,side:1,dist:0},{name:'GREEN',color:'#47b963',sail:'AUS 26',y:startLineY,side:1,dist:0}];
if(options.cpuProfiles){
  boats[0].cpuProfile=automaticYellowProfile;
  boats.slice(1).forEach((boat,index)=>{boat.name=cpuProfiles[index].name;boat.cpuProfile=cpuProfiles[index];});
}
let observedWind=[];
let t=0,wind=0,speed=12;
let windClockOffset=0,countdownWindTime=null;
let activeWindSettings=initialWindSettings,windSeed=0,windPhases={phi1:0,phi2:0};
let vectorField=null,world={width:onlineCourse.width*gridMeters/gridSize,height:onlineCourse.height*gridMeters/gridSize};
function windAt(x,y,time=countdownWindTime??t){return vectorField?vectorField.sample(x*world.width,y*world.height,time):{direction:normalizeDirection(wind),speed};}
function localWindSpeed(x,y,time=countdownWindTime??t){return windAt(x,y,time).speed;}
function updateLocalWind(boat){if(vectorField)boat.localWind=windAt(boat.x,boat.y);else delete boat.localWind;}
const cpuTactics={
YELLOW:{windDelay:1.5,activeFirstHalf:true,offset:-.12,mergeAt:.48,laneWidth:.065,activeCooldown:3},
BLUE:{windDelay:.55,activeFirstHalf:true,offset:0,mergeAt:.50,laneWidth:.055,activeCooldown:2.5},
ORANGE:{windDelay:.55,activeFirstHalf:false,offset:.26,mergeAt:.46,laneWidth:.075,activeCooldown:2.5},
PURPLE:{windDelay:3.25,activeFirstHalf:true,offset:-.26,mergeAt:.43,laneWidth:.075,activeCooldown:3.5},
GREEN:{windDelay:3.25,activeFirstHalf:false,offset:.38,mergeAt:.46,laneWidth:.10,activeCooldown:3.5,followStartTack:true}
};
let windSpeedPhase=0,windSpeedRate=.16;
function windRandom(){const value=new Uint32Array(1);globalThis.crypto.getRandomValues(value);return value[0]/4294967296;}
const markApproach={left:.5,right:.54125,y:.16};
function onMarkApproach(y){return y<=markApproach.y+(startLineY-markApproach.y)*markApproachFraction;}
function onFinishApproach(y){return y>=startLineY-(startLineY-markApproach.y)*finishApproachFraction;}
function randomizeCourse(aspect){const reach=(startLineY-markApproach.y)*Math.tan((boatSettings.upwindAngle-30)*Math.PI/180)*aspect;const minimum=Math.max(.3,.54-reach+.015-.04125),maximum=Math.min(.7,.48+reach-.015);markApproach.left=minimum<=maximum?minimum+Math.random()*(maximum-minimum):(.48+.54-.04125)/2;markApproach.right=markApproach.left+.04125;}
function updateWind(){
if(vectorField){wind=signedDirection(vectorField.mean(countdownWindTime??t).direction);speed=vectorField.config.meanSpeed;return;}
// Public wind is a normalized FROM bearing. The existing steering geometry
// uses the equivalent signed bearing around north (e.g. 350 degrees = -10).
wind=signedDirection(calculateWindDirection(countdownWindTime??t,activeWindSettings,windPhases));
const seconds=t+windClockOffset;
speed=11.5+1.3*Math.sin(seconds*windSpeedRate+windSpeedPhase)+.4*Math.sin(seconds*.55+windSpeedPhase);
}
function courseProgress(boat){
if(format==='B'){
  const length=startLineY-markApproach.y;
  if(boat.markRoute?.lowerSide)return 2*length;
  const lapOffset=boat.lap===2?2*length:0;
  return lapOffset+(boat.leg==='downwind'?
    length+limit(boat.y-markApproach.y,0,length):limit(startLineY-boat.y,0,length));
}
if(boat.leg==='downwind')return startLineY-markApproach.y+boat.y-markApproach.y;
return startLineY-boat.y;
}
function rankedBoats(){return [...boats].sort((a,b)=>(a.finishAt??Infinity)-(b.finishAt??Infinity)||Number(raceEnded(a))-Number(raceEnded(b))||courseProgress(b)-courseProgress(a));}
function cpuCourseTarget(boat,aspect){
const tactics=cpuTactics[boat.name];
const progress=limit((startLineY-boat.y)/(startLineY-markApproach.y),0,1);
const spread=Math.min(limit(progress/.20,0,1),limit((.80-progress)/(.80-tactics.mergeAt),0,1));
const direction=tactics.followStartTack?-boat.startTack:1;
const x=limit(markApproach.left+direction*tactics.offset*aspect*spread,.12,.88);
return {x,y:Math.min(markApproach.y,boat.y-.14),progress};
}
function upwindAngle(boat){return boatSettings.upwindAngle-(boat.pumpRemaining>0?5:0);}
function pump(boat){
if(!boats.includes(boat)||countdownWindTime!==null||raceEnded(boat)||boat.pumpRemaining>0||!(boat.pumpsLeft>0))return false;
boat.pumpsLeft--;boat.pumpRemaining=boatSettings.pumpSeconds;return true;
}
function maybePumpCpu(boat){
if(boat.human||raceEnded(boat)||boat.turning||boat.markRoute||boat.finishAssist||boat.pumpRemaining>0||boat.pumpsLeft<=0)return;
const progress=(startLineY-boat.y)/(startLineY-markApproach.y);
const used=boatSettings.pumpCount-boat.pumpsLeft;
// Reserve the last boost for downwind and space earlier boosts along the upwind leg.
if(boat.pumpsLeft===1){
  if(boat.leg==='downwind')pump(boat);
}else if(used===0?t>=1:progress>=used/(boatSettings.pumpCount-1)||boat.leg==='downwind')pump(boat);
}
function sailingHeading(boat,side=boat.side){
const local=boat.localWind?signedDirection(boat.localWind.direction):wind;
const bearing=boat.leg==='downwind'?local+180+side*boatSettings.downwindAngle:local-side*upwindAngle(boat);
return bearing*Math.PI/180;
}
function beginTurn(boat){
if(boat.turning||boat.finishAt!=null)return false;
boat.turnFrom=boat.heading??sailingHeading(boat);
boat.side*=-1;boat.turnElapsed=0;boat.turning=true;
recordCpuTurn(boat);
return true;
}
function startAutomaticTack(boat){
if(!beginTurn(boat))return false;
boat.autoTackUntil=t+automaticManeuverNoticeSeconds;
return true;
}
function recordCpuTurn(boat){
if(!boat.cpuProfile||!boat.cpuState)return;
boat.cpuState.lastTackAt=t;
boat.cpuState.reference=averageObservedWind(boat.observedWind??observedWind,boat.cpuProfile.averageSeconds);
}
function observeWind(boat){
const history=boat?(boat.observedWind??=[]):observedWind;
const previous=history.at(-1);
if(previous&&t<=previous.time)return;
const value=previous?previous.value+signedDirection(wind-previous.value):wind;
history.push({time:t,value});
while(history.length>2&&history[1].time<t-60)history.shift();
}
function tacticalHeading(boat,heading,aspect){
const history=boat.observedWind??observedWind;
const profile=boat.cpuProfile,smooth=averageObservedWind(history,profile.averageSeconds);
const state=boat.cpuState??={reference:smooth,lastTackAt:0,tacticalTacks:0,forcedTacks:0};
const targetY=Math.min(markApproach.y-.006,boat.y-.06),targetX=markApproach.left;
const projected=interceptAt(boat,heading,targetY,aspect);
const opposite=interceptAt(boat,sailingHeading(boat,-boat.side),targetY,aspect);
// Laylines and mark approaches override all tactical waiting intervals.
if((Math.max(projected,opposite)<targetX||Math.min(projected,opposite)>targetX)&&Math.abs(opposite-targetX)+.02*aspect<Math.abs(projected-targetX)){
  if(beginTurn(boat))state.forcedTacks++;
  return boat.heading;
}
if(boat.y<markApproach.y+.12){
  const desired=Math.atan2((targetX-boat.x)/aspect,boat.y-targetY);
  const relative=signedDirection(desired*180/Math.PI-wind);
  if(Math.abs(relative)>=upwindAngle(boat)&&Math.sign(relative)===-boat.side)return desired;
  return heading;
}
if(t-state.lastTackAt+1e-9<profile.minTackSeconds)return heading;
const header=-boat.side*signedDirection(smooth-state.reference);
let tack=header>=profile.header;
if(profile.centerWidth){
  const progress=limit((startLineY-boat.y)/(startLineY-markApproach.y),0,1);
  const center=.5+(targetX-.5)*progress;
  const away=boat.x-center;
  const towardCenter=away*Math.sin(heading)<0;
  const centerBias=Math.abs(away)/(profile.centerWidth*aspect)*profile.header;
  tack=header+(towardCenter?-centerBias:centerBias)>=profile.header;
}
if(profile.predictSeconds){
  const forecast=predictObservedWind(history,profile);
  tack=-boat.side*signedDirection(forecast-state.reference)>=profile.header;
}
if(tack&&beginTurn(boat))state.tacticalTacks++;
return boat.turning?boat.heading:heading;
}
function turnDuration(boat){return boat.leg==='downwind'?boatSettings.jibeSeconds:boatSettings.tackSeconds;}
function advanceTurn(boat,dt){
boat.turnElapsed=Math.min(1,boat.turnElapsed+dt/turnDuration(boat));
const target=sailingHeading(boat);
const difference=Math.atan2(Math.sin(target-boat.turnFrom),Math.cos(target-boat.turnFrom));
boat.heading=boat.turnFrom+difference*boat.turnElapsed;
if(boat.leg==='downwind'){
const center=(wind+180)*Math.PI/180,limit=boatSettings.downwindAngle*Math.PI/180;
const offset=Math.atan2(Math.sin(boat.heading-center),Math.cos(boat.heading-center));
boat.heading=center+Math.max(-limit,Math.min(limit,offset));
}
if(boat.turnElapsed>=1-1e-9){boat.turning=false;boat.heading=target;}
}
function interceptAt(boat,heading,y,aspect){
return boat.x+Math.tan(heading)*(boat.y-y)*aspect;
}
function finishApproachHeading(boat,dt,aspect){
const wasTurning=boat.turning;
if(wasTurning)advanceTurn(boat,dt);
const heading=wasTurning?boat.heading:sailingHeading(boat);
if(!boat.finishAssist){
  const intercept=Math.cos(heading)<0?interceptAt(boat,heading,startLineY,aspect):Infinity;
  if(intercept>=startLineLeft&&intercept<=startLineRight)return heading;
  // On the first lap of B, preserve the side of the line the boat approached.
  const nearMark=boat.x<startLineCenter?startLineLeft:startLineRight;
  boat.finishTargetX=format==='B'&&boat.lap===1?(startLineCenter+nearMark)/2:startLineCenter;
  boat.finishAssist=true;

  const course=Math.atan2((boat.finishTargetX-boat.x)/aspect,boat.y-startLineY);
  const side=Math.sign(signedDirection(course*180/Math.PI-wind-180));
  if(side&&side!==boat.side){
    boat.turning=false;
    beginTurn(boat);
    advanceTurn(boat,dt);
    boat.autoJibeUntil=t+automaticManeuverNoticeSeconds;
    boat.displayHeading=boat.displayHeading??heading;
  }
}
// Keep the crossing inside the line even when there's too little room to
// complete a jibe before reaching it. The jibe still uses its normal duration.
return Math.atan2((boat.finishTargetX-boat.x)/aspect,boat.y-startLineY);
}
function shouldCpuTack(boat,heading,aspect,target,tactics,active){
const intercept=interceptAt(boat,heading,target.y,aspect);
const opposite=interceptAt(boat,sailingHeading(boat,-boat.side),target.y,aspect);
const approachGain=Math.abs(intercept-target.x)-Math.abs(opposite-target.x);
const outward=boat.side*(target.x-boat.x);
const laneWidth=tactics.laneWidth*aspect;
if(tactics.followStartTack&&target.progress<.20)return false;
if(outward>laneWidth&&approachGain>0)return true;
const windTack=boat.windTackFor+1e-9>=tactics.windDelay&&outward>-laneWidth;
return windTack||approachGain>(active ? .025 : .18)*aspect;
}
function markApproachHeading(boat,heading,dt,width,height){
const x=(boat.x-markApproach.left)*width,y=(boat.y-markApproach.y)*height;
if(boat.markAssist){
  const sector=boat.markEntry?.sector??upperMarkSector();
  return sector?assistUpperMark(boat,dt,x,y,sector):undefined;
}

// Until reaching the east ray, keep normal close-hauled headings. A tack
// can put the boat on a course to cross the ray clear of the buoy.
const opposite=sailingHeading(boat,-boat.side);
const reach=Math.hypot(x,y)+markCaptureRadius;
const ax=Math.sin(heading),ay=Math.cos(heading),bx=Math.sin(opposite),by=Math.cos(opposite);
const currentLimit=upperMarkObstacle(x,y,ax*reach,-ay*reach);
const oppositeLimit=upperMarkObstacle(x,y,bx*reach,-by*reach);
const currentEntry=upperMarkAssistEntry(x,y,ax*reach,-ay*reach);
const oppositeEntry=upperMarkAssistEntry(x,y,bx*reach,-by*reach);
const currentHits=currentEntry!==null&&currentEntry<currentLimit;
const oppositeHits=oppositeEntry!==null&&oppositeEntry<oppositeLimit;
const currentCrossX=currentHits?x+ax*reach*currentEntry:Infinity;
const oppositeCrossX=oppositeHits?x+bx*reach*oppositeEntry:Infinity;
const nearerRay=oppositeCrossX+markCaptureRadius<currentCrossX;
const wideApproach=currentCrossX>markCaptureRadius*3&&x<markCaptureRadius*2&&!nearerRay;
if(!boat.human&&((!currentHits&&!oppositeHits)||wideApproach)){
  const waypoint=upperMarkWaypoint(x,y,markCaptureRadius,-upperMarkExclusionRadius);
  return Math.atan2(waypoint.x-x,y-waypoint.y);
}
if(currentHits&&!nearerRay)return heading;
const needsEast=x<markCaptureRadius||currentLimit!==Infinity;
const betterHeading=needsEast?bx>ax+1e-6:by>ay+1e-6;
const tackInterval=boatSettings.tackSeconds+2;
if((nearerRay||!currentHits&&betterHeading)&&t-(boat.rayTackAt??-Infinity)>=tackInterval){
  startAutomaticTack(boat);
  boat.rayTackAt=t;
  advanceTurn(boat,dt);
  return boat.heading;
}
return heading;
}
function assistUpperMark(boat,dt,x,y,sector){
if(!boat.markEntry){
  boat.markEntry={sector,final:false,waypoint:null};
}
const entry=boat.markEntry;
if(x>=markCaptureRadius-1e-6&&onUpperMarkPass(y)){
  entry.final=true;
  entry.waypoint=null;
}
if(entry.final){
  if(boat.side!==1){
    startAutomaticTack(boat);
    advanceTurn(boat,dt);
    return boat.heading;
  }
  return -Math.PI/2;
}
const waypoint=upperMarkWaypoint(x,y,markCaptureRadius,-upperMarkPassHeight);
entry.waypoint=waypoint;
return Math.atan2(waypoint.x-x,y-waypoint.y);
}
function steerBoat(boat,dt,width,height){
const aspect=height/width;
if(raceEnded(boat)||boat.markRoute)return;
if(boat.leg==='downwind'&&onFinishApproach(boat.y)){
  return boat.heading=finishApproachHeading(boat,dt,aspect);
}
if(boat.turning){
  advanceTurn(boat,dt);
  return boat.heading;
}
if(boat.leg==='downwind'){
const heading=sailingHeading(boat);
if(!boat.human){
const target=(startLineLeft+startLineRight)/2;
const projected=interceptAt(boat,heading,startLineY,aspect);
const opposite=interceptAt(boat,sailingHeading(boat,-boat.side),startLineY,aspect);
if(Math.abs(opposite-target)+.012<Math.abs(projected-target)&&beginTurn(boat)){
advanceTurn(boat,dt);
return boat.heading;
}
}
boat.heading=heading;
return heading;
}
const heading=sailingHeading(boat);
if(boat.markAssist||onMarkApproach(boat.y))return boat.heading=markApproachHeading(boat,heading,dt,width,height);
if(!boat.trail)boat.trail=[{x:boat.x,y:boat.y}];
let bearing=heading;
if(!boat.human){
if(boat.cpuProfile){
  bearing=tacticalHeading(boat,heading,aspect);
  if(boat.turning){advanceTurn(boat,dt);return boat.heading;}
  boat.heading=bearing;return bearing;
}
const tactics=cpuTactics[boat.name],target=cpuCourseTarget(boat,aspect);
const active=(target.progress<.5)===tactics.activeFirstHalf;
boat.tackCooldown=Math.max(0,boat.tackCooldown-dt);
boat.windTackFor=wind*boat.side<-8?boat.windTackFor+dt:0;
if(boat.tackCooldown===0&&shouldCpuTack(boat,heading,aspect,target,tactics,active)&&beginTurn(boat)){
boat.tackCooldown=active?tactics.activeCooldown:8;
boat.windTackFor=0;
}
if(boat.turning){advanceTurn(boat,dt);return boat.heading;}
const desired=Math.atan2((target.x-boat.x)/aspect,boat.y-target.y);
const relative=((desired*180/Math.PI-wind+540)%360)-180;
if(Math.abs(relative)>=upwindAngle(boat)&&Math.sign(relative)===-boat.side)bearing=desired;
}
boat.heading=bearing;
return bearing;
}
function portSpeedFactor(port,motions,width,height){
const {boat,vx,vy}=port;
const lookahead=4,slowdownWindow=.10,crossingGap=.10;
let factor=1;
for(const starboard of motions){
const other=starboard.boat;
if(other.side!==1||other.leg!=='upwind'||other.y<markApproach.y||starboard.heading===undefined)continue;
const determinant=vx*starboard.vy-vy*starboard.vx;
if(Math.abs(determinant)<1e-8)continue;
const dx=(other.x-boat.x)*width,dy=(other.y-boat.y)*height;
const portTime=(dx*starboard.vy-dy*starboard.vx)/determinant;
const starboardTime=(dx*vy-dy*vx)/determinant;
const yieldUntil=starboardTime+crossingGap;
if(portTime<0||portTime>slowdownWindow||starboardTime>lookahead||yieldUntil<=portTime)continue;
if(boat.y+vy*portTime/height<markApproach.y)continue;
other.starboardCall=true;
// Keep the port course and time its center to cross just after starboard.
factor=Math.min(factor,portTime/yieldUntil);
}
return factor;
}
function updateDisplayHeading(boat,previous,dt){
const nearMark=Boolean(boat.markRoute);
if((!nearMark&&boat.displayHeading==null)||previous==null||boat.heading==null){
boat.displayHeading=null;
return;
}
const delta=Math.atan2(Math.sin(boat.heading-previous),Math.cos(boat.heading-previous));
const step=Math.PI*dt;
boat.displayHeading=Math.abs(delta)<=step&&!nearMark?null:previous+limit(delta,-step,step);
}
function upperMarkSector(){
const bearing=signedDirection(windAt(markApproach.left,markApproach.y).direction)*Math.PI/180;
if(Math.abs(bearing)>=Math.PI/2)return null;
return {end:Math.max(-Math.PI,bearing-Math.PI)};
}
function upperMarkObstacle(x,y,dx,dy){
// The horizontal ray blocks only northbound crossings on the west of the buoy.
const epsilon=1e-6;
let first=Infinity;
if(dy<0&&y>=upperMarkBoundaryY-epsilon&&y+dy<upperMarkBoundaryY){
  const hit=Math.max(0,(upperMarkBoundaryY-y)/dy);
  if(x+dx*hit<=0)first=hit;
}
// Sweep the boat's center against the exclusion circle, including fast steps.
const radius=upperMarkExclusionRadius+epsilon;
const a=dx*dx+dy*dy,b=x*dx+y*dy,c=x*x+y*y-radius*radius;
if(b>=0||a===0)return first;
if(c<=0)return 0;
const discriminant=b*b-a*c;
if(discriminant<0)return first;
const hit=c/(-b+Math.sqrt(discriminant));
return hit<=1?Math.min(first,hit):first;
}
function upperMarkWaypoint(x,y,targetX,targetY){
const target={x:targetX,y:targetY};
if(upperMarkObstacle(x,y,targetX-x,targetY-y)===Infinity)return target;
const margin=upperMarkExclusionRadius+2;
const points=[target,{x:-margin,y:-margin},{x:margin,y:-margin},
  {x:margin,y:margin},{x:-margin,y:margin}];
const distances=[0,...points.slice(1).map(()=>Infinity)];
// A reachable route around the circle and the ray uses at most four corners.
for(let pass=1;pass<points.length;pass++){
  for(let i=1;i<points.length;i++){
    const from=points[i];
    for(const [j,to] of points.entries()){
      const dx=to.x-from.x,dy=to.y-from.y;
      const distance=Math.hypot(dx,dy)+distances[j];
      if(distance<distances[i]&&upperMarkObstacle(from.x,from.y,dx,dy)===Infinity)distances[i]=distance;
    }
  }
}
let waypoint=target,best=Infinity;
for(let i=1;i<points.length;i++){
  const point=points[i],dx=point.x-x,dy=point.y-y;
  const distance=Math.hypot(dx,dy)+distances[i];
  if(distance<best&&upperMarkObstacle(x,y,dx,dy)===Infinity){
    waypoint=point;best=distance;
  }
}
return waypoint;
}
function upperMarkAssistEntry(x,y,dx,dy){
const edge=markRadius+markStrokeWidth/2;
if(Math.abs(y)<1e-9&&x>=edge)return 0;
if(Math.abs(dy)<1e-12)return null;
const fraction=-y/dy;
return fraction>=0&&fraction<=1&&x+dx*fraction>=edge?fraction:null;
}
function beginUpperMarkAssist(boat,fromX,dx,fraction){
boat.x=fromX+dx*fraction;
boat.y=markApproach.y;
boat.markAssist=true;
boat.trail.push({x:boat.x,y:boat.y});
}
function upperMarkSlide(x,y,dx,dy){
const distanceSquared=x*x+y*y;
const onRay=x<=1e-6&&Math.abs(y-upperMarkBoundaryY)<=1e-6;
if(dy<0&&onRay&&distanceSquared>(upperMarkExclusionRadius+2e-6)**2)return {dx,dy:0};
// Preserve the tangential component of motion when the hull center meets a boundary.
const inward=Math.min(0,(x*dx+y*dy)/distanceSquared);
const outward=1e-6/Math.sqrt(distanceSquared);
return {dx:dx+(outward-inward)*x,dy:dy+(outward-inward)*y};
}
function onUpperMarkPass(y){
return y<=-upperMarkPassHeight+1e-6&&y>=-markCaptureRadius-1e-6;
}
function markRoundingEntry(x,y,dx,dy){
// Start at 12 o'clock on the westbound crossing, at the incoming height.
if(dx>=0||x<0||x+dx>=0)return null;
const fraction=-x/dx;
return onUpperMarkPass(y+dy*fraction)?fraction:null;
}
function startMarkRounding(boat,fraction,dt,height,sector){
const radius=(markApproach.y-boat.y)*height;
const northAngle=-Math.PI/2,exitAngle=sector.end;
// Measure the curve once. Advancing by sailing distance keeps rounding at the
// same speed as the upwind leg, independently of curve length and elapsed time.
const points=[{x:0,y:-radius,distance:0}];
for(let i=1;i<=256;i++){
  const angle=northAngle+(exitAngle-northAngle)*i/256;
  const y=i===256&&exitAngle===-Math.PI?0:Math.sin(angle)*radius;
  appendMarkRoutePoint(points,Math.cos(angle)*radius,y);
}
boat.markRoute={startedAt:t-dt+fraction*dt,points,distance:0,segment:0};
boat.markAssist=false;boat.markEntry=null;boat.finishAssist=false;
}
function appendMarkRoutePoint(points,x,y){
const previous=points.at(-1);
points.push({x,y,distance:previous.distance+Math.hypot(x-previous.x,y-previous.y)});
}
function startLowerMarkRounding(boat,fraction,dt,width){
const lowerSide=boat.x<startLineCenter?-1:1;
const markX=lowerSide<0?startLineLeft:startLineRight;
const radius=(markRadius+hullLength/2)/2;
const startX=(boat.x-markX)*width;
const points=[{x:startX,y:0,distance:0}];
for(let i=1;i<=64;i++){
  const progress=i/32;
  const angle=Math.PI/2-(progress-1)*Math.PI*2/3;
  const x=progress<=1?startX*(1-progress*progress):lowerSide*radius*Math.cos(angle);
  const y=progress<=1?radius*(1-(1-progress)**2):radius*Math.sin(angle);
  appendMarkRoutePoint(points,x,y);
}
boat.markRoute={startedAt:t-dt+fraction*dt,points,distance:0,segment:0,lowerSide,markX};
boat.turning=false;boat.finishAssist=false;
}
function advanceMarkRounding(boat,distance,width,height){
const route=boat.markRoute,points=route.points,total=points[points.length-1].distance;
const markX=route.markX??markApproach.left,markY=route.lowerSide?startLineY:markApproach.y;
route.distance=Math.min(total,route.distance+distance);
while(route.segment<points.length-2&&points[route.segment+1].distance<route.distance){
route.segment++;
const point=points[route.segment];
boat.trail.push({x:markX+point.x/width,y:markY+point.y/height});
}
const from=points[route.segment],to=points[route.segment+1];
const part=to.distance===from.distance?1:limit((route.distance-from.distance)/(to.distance-from.distance),0,1);
const previousX=boat.x*width,previousY=boat.y*height;
const x=markX*width+from.x+(to.x-from.x)*part;
const y=markY*height+from.y+(to.y-from.y)*part;
boat.x=x/width;boat.y=y/height;
if(Math.hypot(x-previousX,y-previousY)>1e-9)boat.heading=Math.atan2(x-previousX,previousY-y);
if(route.distance>=total){
boat.markRoute=null;
if(route.lowerSide){
  boat.lap=2;boat.leg='upwind';boat.side=route.lowerSide;boat.startTack=boat.side;
  boat.tackCooldown=0;boat.windTackFor=0;
}else{
  boat.leg='downwind';boat.side=1;
}
boat.heading=sailingHeading(boat);
}
boat.trail.push({x:boat.x,y:boat.y});
}
function moveBoat(boat,heading,velocity,dt,width,height){
if(velocity===0||dt===0)return;
const aspect=height/width;
const previousX=boat.x,previousY=boat.y;
const markX=(previousX-markApproach.left)*width,markY=(previousY-markApproach.y)*height;
const waypoint=boat.markEntry?.waypoint;
const distance=waypoint?Math.min(velocity*dt,Math.hypot(waypoint.x-markX,waypoint.y-markY)/height):velocity*dt;
const dx=limit(previousX+Math.sin(heading)*aspect*distance,leftCourseEdge,rightCourseEdge)-previousX;
const dy=-Math.cos(heading)*distance;
const obstacle=upperMarkObstacle(markX,markY,dx*width,dy*height);
const mayStart=boat.leg==='upwind'&&!boat.markAssist;
const arrival=mayStart?upperMarkAssistEntry(markX,markY,dx*width,dy*height):null;
if(arrival!==null&&arrival<=obstacle){
  beginUpperMarkAssist(boat,previousX,dx,arrival);
  return;
}
const mayRound=boat.leg==='upwind'&&boat.side===1&&!boat.turning&&boat.markEntry?.final;
const sector=mayRound?(boat.markEntry?.sector??upperMarkSector()):null;
const entry=sector?markRoundingEntry(markX,markY,dx*width,dy*height):null;
if(entry!==null&&entry<obstacle){
boat.x=markApproach.left;
boat.y=previousY+dy*entry;
startMarkRounding(boat,entry,dt,height,sector);
boat.trail.push({x:boat.x,y:boat.y});
advanceMarkRounding(boat,velocity*height*dt*(1-entry),width,height);
return;
}
const travel=Math.min(1,obstacle);
boat.x=previousX+dx*travel;boat.y=previousY+dy*travel;
if(mayStart&&travel<1){
  const x=markX+dx*width*travel,y=markY+dy*height*travel;
  const slide=upperMarkSlide(x,y,dx*width*(1-travel),dy*height*(1-travel));
  const slideX=limit(boat.x+slide.dx/width,leftCourseEdge,rightCourseEdge)-boat.x;
  const nextObstacle=upperMarkObstacle(x,y,slideX*width,slide.dy);
  const slideArrival=upperMarkAssistEntry(x,y,slideX*width,slide.dy);
  boat.trail.push({x:boat.x,y:boat.y});
  if(slideArrival!==null&&slideArrival<=nextObstacle){
    beginUpperMarkAssist(boat,boat.x,slideX,slideArrival);
    return;
  }
  const fraction=Math.min(1,nextObstacle);
  boat.x+=slideX*fraction;boat.y+=slide.dy/height*fraction;
}
const nextX=boat.x;
if(boat.leg==='downwind'&&previousY<startLineY&&boat.y>=startLineY){
const fraction=(startLineY-previousY)/(boat.y-previousY);
const crossingX=previousX+(boat.x-previousX)*fraction;
boat.x=crossingX;
boat.y=startLineY;
if(crossingX>=startLineLeft&&crossingX<=startLineRight){
  if(format==='B'&&boat.lap===1){
    boat.trail.push({x:boat.x,y:boat.y});
    startLowerMarkRounding(boat,fraction,dt,width);
    advanceMarkRounding(boat,velocity*height*dt*(1-fraction),width,height);
    return;
  }
  boat.finishAt=t-dt+fraction*dt;
}else{
boat.missedFinish=true;
}
}else if(boat.leg==='upwind'&&onMarkApproach(boat.y)&&((nextX<=leftCourseEdge&&nextX<previousX)||(nextX>=rightCourseEdge&&nextX>previousX))){
startAutomaticTack(boat);
}
boat.trail.push({x:boat.x,y:boat.y});
}
function advanceFleet(dt,width,height){
if(!width||!height||dt<=0)return;
const meanWind=wind,meanSpeed=speed;
const motions=boats.map(boat=>{
updateLocalWind(boat);
wind=boat.localWind?signedDirection(boat.localWind.direction):meanWind;
speed=boat.localWind?.speed??meanSpeed;
const pumpSpeedIncrease=boat.leg==='downwind'?boatSettings.downwindPumpSpeedIncrease:boatSettings.upwindPumpSpeedIncrease;
const pumpMultiplier=boat.pumpRemaining>0?1+pumpSpeedIncrease/100:1;
const velocity=.0334*(speed/(vectorField?6:12))*pumpMultiplier;
if(vectorField&&options.cpuProfiles&&!raceEnded(boat))observeWind(boat);
const previousHeading=boat.displayHeading??boat.heading??sailingHeading(boat);
const turnRemaining=boat.turning?(1-boat.turnElapsed)*turnDuration(boat):0;
const heading=steerBoat(boat,dt,width,height);
let boatVelocity=boat.leg==='downwind'?velocity*downwindSpeedMultiplier:velocity;
const turnFraction=turnRemaining>0?Math.min(1,turnRemaining/dt):Number(boat.turning);
boatVelocity*=1-(boat.leg==='downwind'?.5:1)*turnFraction;
const pixelsPerSecond=heading===undefined?0:boatVelocity*height;
return {boat,previousHeading,heading,boatVelocity,velocity,vx:pixelsPerSecond*Math.sin(heading??0),vy:-pixelsPerSecond*Math.cos(heading??0)};
});
wind=meanWind;speed=meanSpeed;
boats.forEach(boat=>{boat.starboardCall=false;});
const speedFactors=motions.map(motion=>{
if(motion.heading!==undefined&&motion.boat.side===-1&&motion.boat.leg==='upwind'&&motion.boat.y>=markApproach.y){
return portSpeedFactor(motion,motions,width,height);
}
return 1;
});
motions.forEach(({boat,previousHeading,heading,boatVelocity,velocity},index)=>{
if(raceEnded(boat))return;
wind=boat.localWind?signedDirection(boat.localWind.direction):meanWind;
speed=boat.localWind?.speed??meanSpeed;
if(boat.markRoute){
advanceMarkRounding(boat,velocity*height*dt,width,height);
}else if(heading!==undefined){
boat.heading=heading;
moveBoat(boat,heading,boatVelocity*speedFactors[index],dt,width,height);
}
updateDisplayHeading(boat,previousHeading,dt);
});
wind=meanWind;speed=meanSpeed;
}
function raceEnded(boat){return boat.finishAt!=null||boat.dnf||boat.missedFinish||boat.retired;}
function randomizeStartPositions(){
  const positions=[.46,.48,.50,.52,.54];
  for(let i=positions.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [positions[i],positions[j]]=[positions[j],positions[i]];
  }
  boats.forEach((boat,i)=>{boat.x=positions[i];});
}
function resetBoats(){
t=0;
observedWind=[];
boats.forEach(b=>{b.cpuState=null;delete b.localWind;delete b.observedWind;delete b.rayTackAt;});
boats.forEach(b=>{b.pumpsLeft=boatSettings.pumpCount;b.pumpRemaining=0;b.y=startLineY;b.trail=[{x:b.x,y:b.y}];b.dist=0;b.finishAt=null;b.dnf=false;b.missedFinish=false;b.retired=false;b.starboardCall=false;b.markRoute=null;b.markAssist=false;b.markEntry=null;b.autoTackUntil=0;b.autoJibeUntil=0;b.displayHeading=null;b.finishAssist=false;b.finishTargetX=null;b.lap=1;b.leg='upwind';b.heading=null;b.turning=false;b.turnElapsed=0;b.side=1;b.startTack=1;b.tackCooldown=0;b.windTackFor=0;});
}

function prepare(aspect,raceOptions={}){
const settings=validateWindSettings(raceOptions.windSettings??initialWindSettings);
const nextBoatSettings=raceOptions.boatSettings===undefined?initialBoatSettings:validateBoatSettings(raceOptions.boatSettings);
const nextFormat=validateRaceFormat(raceOptions.format??initialFormat);
const seed=raceOptions.seed??options.seed??Math.floor(windRandom()*4294967296);
const sequence=windSequenceForSeed(seed);
boatSettings=nextBoatSettings;
format=nextFormat;
resetBoats();
windClockOffset=0;countdownWindTime=-countdownSeconds;
activeWindSettings=settings;windSeed=seed;windPhases=sequence.phases;
vectorField=options.spatialSpeed===false?null:createVectorWindField(seed,settings.vector);
world={width:(raceOptions.width??onlineCourse.width)*gridMeters/gridSize,height:(raceOptions.height??(raceOptions.width??onlineCourse.width)*aspect)*gridMeters/gridSize};
windSpeedPhase=sequence.speedPhase;windSpeedRate=sequence.speedRate;
randomizeCourse(aspect);updateWind();
}
function advanceCountdown(elapsed){
windClockOffset=limit(elapsed,0,countdownSeconds);
countdownWindTime=windClockOffset-countdownSeconds;
updateWind();
for(const boat of boats){updateLocalWind(boat);boat.heading=sailingHeading(boat);boat.displayHeading=null;}
}
function step(time,dt,width,height){
const deadline=Math.min(...boats.map(boat=>boat.finishAt??Infinity))+finishWindowSeconds;
if(time>deadline){
  dt=Math.max(0,dt-(time-deadline));
  time=deadline;
}
// Split a step at effect expiry so speed and angle last exactly three game seconds.
const expiry=Math.min(...boats.filter(b=>b.pumpRemaining>0).map(b=>b.pumpRemaining));
if(expiry<dt-1e-9){step(time-dt+expiry,expiry,width,height);step(time,dt-expiry,width,height);return;}
t=time;countdownWindTime=null;
updateWind();
if(!vectorField&&options.cpuProfiles&&dt>0)observeWind();
if(dt>0)boats.forEach(maybePumpCpu);
advanceFleet(dt,width,height);
if(time>=deadline){
  for(const boat of boats)if(!raceEnded(boat))boat.dnf=true;
}
for(const boat of boats){boat.pumpRemaining=Math.max(0,(boat.pumpRemaining??0)-dt);if(boat.pumpRemaining<1e-9||raceEnded(boat))boat.pumpRemaining=0;}
}
function maneuverBlocked(boat){
return raceEnded(boat)||boat.turning||Boolean(boat.markRoute)||boat.markAssist||boat.finishAssist;
}
return {boats,markApproach,pump,rankedBoats,raceEnded,prepare,advanceCountdown,step,randomizeStartPositions,localWindSpeed,windAt,
  get windTime(){return countdownWindTime??t;},
  get windDescriptor(){return {seed:windSeed,settings:{...activeWindSettings,vector:validateVectorWind(activeWindSettings.vector)},world:{...world}};},
  setWindDescriptor(descriptor){
    const settings=validateWindSettings(descriptor.settings);
    if(!descriptor.world||!Number.isFinite(descriptor.world.width)||descriptor.world.width<=0||!Number.isFinite(descriptor.world.height)||descriptor.world.height<=0)throw new RangeError('Invalid wind dimensions');
    if(!vectorField||windSeed!==descriptor.seed||JSON.stringify(settings.vector)!==JSON.stringify(activeWindSettings.vector))vectorField=createVectorWindField(descriptor.seed,settings.vector);
    windSeed=descriptor.seed;activeWindSettings=settings;world={...descriptor.world};
  },
  maneuverBlocked,maneuver(boat){return !maneuverBlocked(boat)&&beginTurn(boat);},
  get time(){return t;},get wind(){return normalizeDirection(wind);},get speed(){return speed;},
  get boatSettings(){return {...boatSettings};},
  get format(){return format;},
  get windSettings(){return {...activeWindSettings,...(activeWindSettings.vector?{vector:{...activeWindSettings.vector}}:{})};},get windSeed(){return windSeed;},get windPhases(){return {...windPhases};},
  setViewState(state){t=state.time;wind=signedDirection(state.wind);speed=state.speed;countdownWindTime=state.windTime<0?state.windTime:null;}
};
}
Object.assign(exports,{createRace,onlineCourse,startLineY,startLineLeft,startLineRight,
  gridSize,gridMeters,hullOutline,boatDotRadius,hullStrokeWidth,closeHauledAngle:defaultBoatSettings.upwindAngle,
  markRadius,markStrokeWidth,countdownSeconds,defaultWindSettings,windPresets,validateWindSettings,
  calculateWindDirection,windSequenceForSeed,normalizeDirection,signedDirection,limit});
Object.assign(exports,{cpuProfiles,automaticYellowProfile,averageObservedWind,predictObservedWind});
Object.assign(exports,{vectorWindParameters,defaultVectorWind,validateVectorWind,createSimplexNoise,createVectorWindField});
Object.assign(exports,{defaultWindSpeedRange,validateWindSpeedRange});
Object.assign(exports,{boatParameters,defaultBoatSettings,validateBoatSettings});
Object.assign(exports,{validateRaceFormat});
})(typeof module==='object'?module.exports:(globalThis.CourseRace={}));
