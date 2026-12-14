(function(exports){
'use strict';

const startLineY=.87,startLineLeft=.445,startLineRight=.555;
const startLineCenter=(startLineLeft+startLineRight)/2;
function validateRaceFormat(value='A'){
if(value!=='A'&&value!=='B')throw new RangeError('Invalid race format');
return value;
}
function validateStartLineAngle(value=0){
 if(!Number.isInteger(value)||value<-15||value>15)throw new RangeError('Invalid start line angle');
 return value;
}
function validateStartLineAngleMode(value='manual'){
 if(value!=='manual'&&value!=='random')throw new RangeError('Invalid start line angle mode');
 return value;
}
function validateUpperMark(value={}){
 if(!value||typeof value!=='object'||Array.isArray(value))throw new RangeError('Invalid upper mark');
 const {mode='random',position=50}=value;
 if((mode!=='manual'&&mode!=='random')||!Number.isInteger(position)||position<30||position>70)throw new RangeError('Invalid upper mark');
 return {mode,position};
}
// Rotate the original segment about its center, keeping its physical length.
// Positive angles raise the right buoy in screen coordinates.
function startLineGeometry(angle=0,aspect=onlineCourse.height/onlineCourse.width){
 const radians=validateStartLineAngle(angle)*Math.PI/180;
 const cos=Math.cos(radians),sin=Math.sin(radians),half=(startLineRight-startLineLeft)/2;
 const left={x:startLineCenter-half*cos,y:startLineY+half*sin/aspect};
 const right={x:startLineCenter+half*cos,y:startLineY-half*sin/aspect};
 const slope=-Math.tan(radians)/aspect;
 return {left,right,cos,sin,slope,yAt:x=>startLineY+slope*(x-startLineCenter)};
}
const gridSize=34,gridMeters=50;
const hullOutline=[[0,-12],[7,8],[0,5],[-7,8]];
const boatDotRadius=2;
const hullStrokeWidth=1.2;
const hullLength=hullOutline[1][1]-hullOutline[0][1];
// Exact support of the hull and curved sail along the line's upwind normal.
function boatLineExtent(side,heading,lineAngle){
 const angle=heading+lineAngle*Math.PI/180,nx=Math.sin(angle),ny=Math.cos(angle),leeward=-side;
 const project=([x,y])=>-x*nx-y*ny;
 let extent=Math.max(boatDotRadius,...hullOutline.map(project));
 const sail=[[[0,0],[8*leeward,-2],[12*leeward,4],[8*leeward,9]],
  [[8*leeward,9],[7*leeward,10],[6*leeward,9],[7*leeward,7]],
  [[7*leeward,7],[9*leeward,4],[5*leeward,2],[0,0]]];
 for(const curve of sail){
  const [p0,p1,p2,p3]=curve.map(project);
  const a=-p0+3*p1-3*p2+p3,b=3*p0-6*p1+3*p2,c=3*(p1-p0);
  const roots=[];
  if(Math.abs(a)<1e-12){if(Math.abs(b)>1e-12)roots.push(-c/(2*b));}
  else{
   const discriminant=4*b*b-12*a*c;
   if(discriminant>=0){const d=Math.sqrt(discriminant);roots.push((-2*b-d)/(6*a),(-2*b+d)/(6*a));}
  }
  extent=Math.max(extent,p0,p3,...roots.filter(t=>t>0&&t<1).map(t=>((a*t+b)*t+c)*t+p0));
 }
 return extent+hullStrokeWidth/2;
}
function courseBounds(aspect,markY=.16){
const halfWidth=(startLineY-markY)*aspect;
return {left:startLineCenter-halfWidth,right:startLineCenter+halfWidth};
}
function limit(value,min,max){
return Math.max(min,Math.min(max,value));
}
const markRadius=6,markStrokeWidth=1.5;
const upperMarkEdge=markRadius+markStrokeWidth/2;
const upperMarkBlueHeight=20;
const onlineCourse={width:640,height:480};
const defaultCountdownSeconds=15,prestartZoom=3;
function validateCountdownSeconds(value=defaultCountdownSeconds){
 if(!Number.isInteger(value)||value<5||value>30||value%5!==0)throw new RangeError('Invalid countdown duration');
 return value;
}
const prestartBoatScale=2/prestartZoom;
// At 0.404 diameters apart, two equal hull bounds overlap by about 50% of one circle.
const prestartCollisionRadius=13*prestartBoatScale*.404;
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
 ouSigma:{label:'コース全体の風向の揺れ',unit:'度',min:0,max:30,step:1,value:8},
});
const defaultVectorWind=Object.freeze({
 ...Object.fromEntries(Object.entries(vectorWindParameters).map(([key,p])=>[key,p.value])),
 advectionSpeed:4,updateHz:10,ouReturnTime:60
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
let startLineAngle=validateStartLineAngle(options.startLineAngle);
let startLineAngleMode=validateStartLineAngleMode(options.startLineAngleMode);
const boats=[{name:'YELLOW',color:'#f5d328',sail:'JPN 07',y:startLineY,side:1,dist:0,human:true},{name:'BLUE',color:'#529dff',sail:'USA 21',y:startLineY,side:1,dist:0},{name:'PURPLE',color:'#a855f7',sail:'NZL 03',y:startLineY,side:1,dist:0},{name:'ORANGE',color:'#f49332',sail:'AUS 14',y:startLineY,side:1,dist:0},{name:'GREEN',color:'#47b963',sail:'AUS 26',y:startLineY,side:1,dist:0}];
if(options.cpuProfiles){
  boats[0].cpuProfile=automaticYellowProfile;
  boats.slice(1).forEach((boat,index)=>{boat.name=cpuProfiles[index].name;boat.cpuProfile=cpuProfiles[index];});
}
let observedWind=[];
let t=0,wind=0,speed=12;
let windClockOffset=0,countdownWindTime=null,countdownSeconds=defaultCountdownSeconds;
let activeWindSettings=initialWindSettings,windSeed=0,windPhases={phi1:0,phi2:0};
let vectorField=null,world={width:onlineCourse.width*gridMeters/gridSize,height:onlineCourse.height*gridMeters/gridSize};
function windAt(x,y,time=countdownWindTime??t){return vectorField?vectorField.sample(x*world.width,y*world.height,time):{direction:normalizeDirection(wind),speed};}
function startLine(aspect=world.height/world.width){return startLineGeometry(startLineAngle,aspect);}
function startBoundaryY(x,line=startLine()){
 return line.yAt(limit(x,line.left.x,line.right.x));
}
function lineYAt(x,aspect){return startLine(aspect).yAt(x);}
function lineIntercept(boat,heading,aspect){
 const line=startLine(aspect),vx=Math.sin(heading)*aspect,vy=-Math.cos(heading);
 const approach=vy-line.slope*vx;
 if(Math.abs(approach)<1e-12)return Infinity;
 const distance=(line.yAt(boat.x)-boat.y)/approach;
 return distance<0?Infinity:boat.x+vx*distance;
}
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
function onFinishApproach(boat){const y=lineYAt(boat.x);return boat.y>=y-(y-markApproach.y)*finishApproachFraction;}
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
  const length=lineYAt(boat.x)-markApproach.y;
  if(boat.markRoute?.lowerSide)return 2*length;
  const lapOffset=boat.lap===2?2*length:0;
  return lapOffset+(boat.leg==='downwind'?
    length+limit(boat.y-markApproach.y,0,length):limit(lineYAt(boat.x)-boat.y,0,length));
}
if(boat.leg==='downwind')return lineYAt(boat.x)-markApproach.y+boat.y-markApproach.y;
return lineYAt(boat.x)-boat.y;
}
function rankedBoats(){return boats.filter(boat=>!boat.absent).sort((a,b)=>(a.finishAt??Infinity)-(b.finishAt??Infinity)||Number(raceEnded(a))-Number(raceEnded(b))||courseProgress(b)-courseProgress(a));}
function cpuCourseTarget(boat,aspect){
const tactics=cpuTactics[boat.name];
const progress=limit((lineYAt(boat.x)-boat.y)/(lineYAt(boat.x)-markApproach.y),0,1);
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
const progress=(lineYAt(boat.x)-boat.y)/(lineYAt(boat.x)-markApproach.y);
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
// With slow turns or poor upwind progress, avoid extra tactical turns.
const variation=boatSettings.tackSeconds<=3&&boatSettings.upwindAngle<=65?boat.cpuVariation:null;
if(t-state.lastTackAt+1e-9<profile.minTackSeconds*(profile.centerWidth?1:(variation?.patience??1)))return heading;
const header=-boat.side*signedDirection(smooth-state.reference);
let tack=header>=profile.header;
if(profile.centerWidth){
  const progress=limit((lineYAt(boat.x)-boat.y)/(lineYAt(boat.x)-markApproach.y),0,1);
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
// A race-specific preferred lane separates boats even in steady wind. It
// changes slowly, so course choices persist instead of jittering each frame.
// Laylines and the final approach above always take precedence.
if(variation&&!profile.centerWidth){
  const progress=limit((lineYAt(boat.x)-boat.y)/(lineYAt(boat.x)-markApproach.y),0,1);
  const center=.5+(targetX-.5)*progress;
  const lane=center+(variation.offset+Math.sin(t/variation.period+variation.phase)*.035)*aspect*(1-progress);
  const away=boat.x-lane;
  const width=variation.width*aspect;
  if(Math.abs(away)>width&&away*Math.sin(heading)>0)tack=true;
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
  const intercept=Math.cos(heading)<0?lineIntercept(boat,heading,aspect):Infinity;
  if(intercept>=startLine(aspect).left.x&&intercept<=startLine(aspect).right.x)return heading;
  // On the first lap of B, preserve the side of the line the boat approached.
  const nearMark=boat.x<startLineCenter?startLine(aspect).left.x:startLine(aspect).right.x;
  boat.finishTargetX=format==='B'&&boat.lap===1?(startLineCenter+nearMark)/2:startLineCenter;
  boat.finishAssist=true;

  const course=Math.atan2((boat.finishTargetX-boat.x)/aspect,boat.y-lineYAt(boat.finishTargetX,aspect));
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
return Math.atan2((boat.finishTargetX-boat.x)/aspect,boat.y-lineYAt(boat.finishTargetX,aspect));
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
function cpuFinalMarkHeading(boat,dt,width,height){
if(!onMarkApproach(boat.y))return;
const restrictionY=markApproach.y+4/height;
const greenX=markApproach.left+upperMarkEdge/width;
const targetY=restrictionY-8/height,aspect=height/width;
const entryHeading=Math.atan2((greenX-boat.x)/aspect,boat.y-targetY);
const relative=signedDirection(entryHeading*180/Math.PI-wind);
// Use the actual entry ray, rather than the buoy center, for both tacks.
// Once it is reachable on starboard, sail directly to a point below blue.
const canEnter=boat.x>greenX&&relative<=-upwindAngle(boat)&&relative>-180;
const starboard=sailingHeading(boat,1);
// Keep an 8px band between choosing the final tack and abandoning it, so a
// wind shift during the stationary turn does not cause repeated tack reversals.
const canHold=boat.side===1&&boat.x>greenX&&Math.sin(starboard)<0&&Math.cos(starboard)>0&&
  (boat.y<=restrictionY||interceptAt(boat,starboard,restrictionY,aspect)>=greenX);
const desiredSide=canEnter||canHold?1:-1;
if(boat.side!==desiredSide){
  beginTurn(boat);
  advanceTurn(boat,dt);
  return boat.heading;
}
if(canEnter)return entryHeading;
if(canHold)return starboard;
const port=sailingHeading(boat,-1);
// If close-hauled port would meet red before clearing its eastern endpoint,
// bear away toward an eastern gate below red. This also recovers a boat that
// is already above red on the wrong side without using the line assistance.
const redIntercept=Math.cos(port)>0?interceptAt(boat,port,restrictionY,aspect):-Infinity;
if(boat.x<=greenX&&(boat.y<=restrictionY||redIntercept<=greenX+2/width)){
  const gateX=greenX+10/width,gateY=restrictionY+8/height;
  const gateHeading=Math.atan2((gateX-boat.x)/aspect,boat.y-gateY);
  const gateRelative=signedDirection(gateHeading*180/Math.PI-wind);
  if(gateRelative>=upwindAngle(boat)&&gateRelative<180)return gateHeading;
}
return port;
}
function steerBoat(boat,dt,width,height){
const aspect=height/width;
if(raceEnded(boat)||boat.markRoute)return;
if(boat.startAssist!=null)return boat.heading;
if(boat.leg==='downwind'&&onFinishApproach(boat)){
  return boat.heading=finishApproachHeading(boat,dt,aspect);
}
if(boat.turning){
  advanceTurn(boat,dt);
  return boat.heading;
}
if(boat.leg==='downwind'){
const heading=sailingHeading(boat);
if(!boat.human||boat.temporaryHelm){
const target=(startLineLeft+startLineRight)/2;
const projected=lineIntercept(boat,heading,aspect);
const opposite=lineIntercept(boat,sailingHeading(boat,-boat.side),aspect);
if(Math.abs(opposite-target)+.012<Math.abs(projected-target)&&beginTurn(boat)){
advanceTurn(boat,dt);
return boat.heading;
}
}
boat.heading=heading;
return heading;
}
const heading=sailingHeading(boat);
if(boat.markAssist)return boat.heading=boat.markAssist==='red'?Math.PI/2:-Math.PI/2;
if(!boat.trail)boat.trail=[{x:boat.x,y:boat.y}];
let bearing=heading;
if(!boat.human||boat.temporaryHelm){
const finalHeading=cpuFinalMarkHeading(boat,dt,width,height);
if(finalHeading!==undefined)return boat.heading=finalHeading;
}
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
const lookahead=2,slowdownWindow=.10,crossingGap=.10;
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
function startMarkRounding(boat,fraction,dt,width,height){
const x=(boat.x-markApproach.left)*width,y=(boat.y-markApproach.y)*height;
const radius=Math.hypot(x,y),startAngle=Math.atan2(y,x);
// Screen coordinates: decreasing angles travel counterclockwise. End on
// the horizontal ray extending left from the mark, regardless of wind.
let exitAngle=-Math.PI;
while(exitAngle>=startAngle)exitAngle-=2*Math.PI;
const points=[{x,y,distance:0}];
for(let i=1;i<=256;i++){
  const angle=startAngle+(exitAngle-startAngle)*i/256;
  appendMarkRoutePoint(points,Math.cos(angle)*radius,Math.sin(angle)*radius);
}
boat.markRoute={startedAt:t-dt+fraction*dt,points,distance:0,segment:0};
boat.turning=false;boat.markAssist=false;boat.finishAssist=false;
}
// Swept intersections catch contact even when a fast step crosses several lines.
function upperMarkContact(x,y,dx,dy){
y-=4; // Move the restriction lines 4 course pixels downwind.
const epsilon=1e-8,events=[];
if(dx<0&&x>=upperMarkEdge-epsilon){
  const f=(upperMarkEdge-x)/dx;
  if(f>=-epsilon&&f<=1+epsilon&&y+dy*f<=epsilon)events.push({kind:'green',fraction:limit(f,0,1)});
}
if(dy<-epsilon){
  for(const [kind,lineY] of [['red',0],['blue',-upperMarkBlueHeight]]){
    if(kind==='red'&&x>=upperMarkEdge-epsilon&&dx>0)continue;
    const f=(lineY-y)/dy,crossX=x+dx*f;
    if(f>=-epsilon&&f<=1+epsilon&&(kind==='red'?crossX<=upperMarkEdge+epsilon:crossX>=upperMarkEdge-epsilon)){
      events.push({kind,fraction:limit(f,0,1)});
    }
  }
}
return events.sort((a,b)=>a.fraction-b.fraction)[0];
}
function appendMarkRoutePoint(points,x,y){
const previous=points.at(-1);
points.push({x,y,distance:previous.distance+Math.hypot(x-previous.x,y-previous.y)});
}
function startLowerMarkRounding(boat,fraction,dt,width,height){
const lowerSide=boat.x<startLineCenter?-1:1;
const buoy=lowerSide<0?startLine(height/width).left:startLine(height/width).right;
const markX=buoy.x,markY=buoy.y;
const radius=(markRadius+hullLength/2)/2;
const startX=(boat.x-markX)*width,startY=(boat.y-markY)*height;
const points=[{x:startX,y:startY,distance:0}];
for(let i=1;i<=32;i++){
  const progress=i/32;
  const x=startX*(1-progress*progress);
  const y=startY*(1-progress*progress)+radius*(1-(1-progress)**2);
  appendMarkRoutePoint(points,x,y);
}
// End just outside the vertical ray, so the center has crossed it.
appendMarkRoutePoint(points,lowerSide*1e-7,radius);
boat.markRoute={startedAt:t-dt+fraction*dt,points,distance:0,segment:0,lowerSide,markX,markY};
boat.side=-lowerSide;boat.startTack=boat.side;
boat.turning=false;boat.finishAssist=false;
}
function advanceMarkRounding(boat,distance,width,height){
const route=boat.markRoute,points=route.points,total=points[points.length-1].distance;
const markX=route.markX??markApproach.left,markY=route.lowerSide?route.markY:markApproach.y;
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
  boat.lap=2;boat.leg='upwind';boat.side=-route.lowerSide;boat.startTack=boat.side;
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
if(boat.startAssist!=null){
  const dx=boat.startAssist-boat.x;
  const distance=velocity*dt;
  const line=startLine(aspect);
  const outside=boat.x<line.left.x||boat.x>line.right.x;
  const segmentX=outside?limit(boat.x,line.left.x,line.right.x):boat.startAssist;
  const segmentDx=segmentX-boat.x;
  const segmentCos=outside?1:line.cos;
  const along=Math.abs(segmentDx)/aspect/segmentCos;
  const across=Math.min(distance,along);
  if(across>0){
    boat.heading=Math.sign(dx)*Math.PI/2-(outside?0:startLineAngle*Math.PI/180);
    boat.x=across===along?segmentX:boat.x+Math.sign(dx)*across*aspect*segmentCos;
    boat.y=startBoundaryY(boat.x,line);
    boat.trail.push({x:boat.x,y:boat.y});
  }
  if(distance>across&&outside){
    moveBoat(boat,heading,velocity,(distance-across)/velocity,width,height);
    return;
  }
  if(distance>across){
    boat.heading=0;
    boat.y=line.yAt(boat.x)-(distance-across);
    boat.started=true;
    boat.startAssist=null;
    boat.trail.push({x:boat.x,y:boat.y});
  }
  return;
}
const previousX=boat.x,previousY=boat.y;
const markX=(previousX-markApproach.left)*width,markY=(previousY-markApproach.y)*height;
const distance=velocity*dt;
const {left:leftCourseEdge,right:rightCourseEdge}=courseBounds(aspect,markApproach.y);
const dx=limit(previousX+Math.sin(heading)*aspect*distance,leftCourseEdge,rightCourseEdge)-previousX;
const dy=-Math.cos(heading)*distance;
const line=startLine(aspect);
const beforeLine=previousY-line.yAt(previousX),afterLine=previousY+dy-line.yAt(previousX+dx);
// Split the path at each buoy so a horizontal outer boundary cannot be skipped.
const cuts=[0,1];
if(dx!==0)for(const buoy of [line.left,line.right]){
 const fraction=(buoy.x-previousX)/dx;
 if(fraction>0&&fraction<1)cuts.push(fraction);
}
cuts.sort((a,b)=>a-b);
let startCrossing=null;
for(let i=1;i<cuts.length;i++){
 const a=cuts[i-1],b=cuts[i];
 const before=previousY+dy*a-startBoundaryY(previousX+dx*a,line);
 const after=previousY+dy*b-startBoundaryY(previousX+dx*b,line);
 if(before>=-1e-12&&after<0){startCrossing=a+(b-a)*Math.max(0,before)/(before-after);break;}
}
if(boat.leg==='upwind'){
  if(boat.lap===1&&!boat.started&&startCrossing!==null){
    const fraction=startCrossing;
    const crossingX=previousX+dx*fraction;
    if(crossingX<line.left.x||crossingX>line.right.x){
      boat.x=crossingX;
      boat.y=startBoundaryY(crossingX,line);
      const inset=Math.min((line.right.x-line.left.x)/4,markRadius/width);
      boat.startAssist=limit(crossingX,line.left.x+inset,line.right.x-inset);
      boat.trail.push({x:boat.x,y:boat.y});
      moveBoat(boat,heading,velocity,dt*(1-fraction),width,height);
      return;
    }
    boat.started=true;
  }
  // A port boat follows red to its eastern endpoint, then resumes close-hauled.
  if(boat.markAssist==='red'){
    const target=markApproach.left+upperMarkEdge/width;
    if(previousX+dx>=target){
      const fraction=dx>0?limit((target-previousX)/dx,0,1):0;
      boat.x=target;boat.y=markApproach.y+4/height;boat.markAssist=false;
      boat.trail.push({x:boat.x,y:boat.y});
      moveBoat(boat,sailingHeading(boat),velocity,dt*(1-fraction),width,height);
      return;
    }
  }
  const contact=upperMarkContact(markX,markY,dx*width,dy*height);
  if(contact){
    const {kind,fraction}=contact;
    boat.x=previousX+dx*fraction;boat.y=previousY+dy*fraction;
    boat.trail.push({x:boat.x,y:boat.y});
    if(kind==='green'){
      startMarkRounding(boat,fraction,dt,width,height);
      advanceMarkRounding(boat,velocity*height*dt*(1-fraction),width,height);
    }else{
      boat.y=markApproach.y+(4-(kind==='blue'?upperMarkBlueHeight:0))/height;
      boat.markAssist=kind;
      const forcedSide=kind==='red'?1:-1;
      if(boat.side===forcedSide)startAutomaticTack(boat);
      else moveBoat(boat,kind==='red'?Math.PI/2:-Math.PI/2,velocity,dt*(1-fraction),width,height);
    }
    return;
  }
}
boat.x=previousX+dx;boat.y=previousY+dy;
const nextX=boat.x;
if(boat.leg==='downwind'&&beforeLine<0&&afterLine>=0){
const fraction=beforeLine/(beforeLine-afterLine);
const crossingX=previousX+(boat.x-previousX)*fraction;
boat.x=crossingX;
boat.y=startBoundaryY(crossingX,line);
if(crossingX>=line.left.x&&crossingX<=line.right.x){
  if(format==='B'&&boat.lap===1){
    boat.trail.push({x:boat.x,y:boat.y});
    startLowerMarkRounding(boat,fraction,dt,width,height);
    advanceMarkRounding(boat,velocity*height*dt*(1-fraction),width,height);
    return;
  }
  boat.finishAt=t-dt+fraction*dt;
  if(boat.temporaryHelm)boat.finishedUnderTemporaryHelm=true;
}else{
boat.missedFinish=true;
}
}else if(boat.leg==='upwind'&&((nextX<=leftCourseEdge&&nextX<previousX)||(nextX>=rightCourseEdge&&nextX>previousX))){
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
function raceEnded(boat){return Boolean(boat.absent)||boat.finishAt!=null||boat.dnf||boat.missedFinish||boat.retired;}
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
boats.forEach(b=>{b.cpuState=null;delete b.localWind;delete b.observedWind;});
boats.forEach(b=>{b.pumpsLeft=boatSettings.pumpCount;b.pumpRemaining=0;b.y=startLineY;b.trail=[{x:b.x,y:b.y}];b.dist=0;b.finishAt=null;b.dnf=false;b.missedFinish=false;b.retired=false;b.retiredAt=null;b.temporaryHelm=false;b.finishedUnderTemporaryHelm=false;b.starboardCall=false;b.prestartYieldRemaining=0;b.markRoute=null;b.markAssist=false;b.autoTackUntil=0;b.autoJibeUntil=0;b.displayHeading=null;b.finishAssist=false;b.finishTargetX=null;b.lap=1;b.leg='upwind';b.heading=null;b.turning=false;b.turnElapsed=0;b.side=1;b.startTack=1;b.started=false;b.startAssist=null;b.tackCooldown=0;b.windTackFor=0;});
}

function prepare(aspect,raceOptions={}){
const settings=validateWindSettings(raceOptions.windSettings??initialWindSettings);
const nextBoatSettings=raceOptions.boatSettings===undefined?initialBoatSettings:validateBoatSettings(raceOptions.boatSettings);
const nextFormat=validateRaceFormat(raceOptions.format??initialFormat);
const nextCountdownSeconds=validateCountdownSeconds(raceOptions.countdownSeconds);
let nextStartLineAngle=validateStartLineAngle(raceOptions.startLineAngle??options.startLineAngle);
const nextStartLineAngleMode=validateStartLineAngleMode(raceOptions.startLineAngleMode??options.startLineAngleMode);
const upperMark=validateUpperMark(raceOptions.upperMark??options.upperMark);
const seed=raceOptions.seed??options.seed??Math.floor(windRandom()*4294967296);
const sequence=windSequenceForSeed(seed);
if(nextStartLineAngleMode==='random'){
 let choice=Math.floor(seededWindRandom(seed^0x51a9e)()*22);
 const previous=raceOptions.course?.previousStartLineAngle;
 if(previous===(choice<11?choice-15:choice-6))choice=(choice+1)%22;
 nextStartLineAngle=raceOptions.course?.startLineAngle??(choice<11?choice-15:choice-6);
}
boatSettings=nextBoatSettings;
format=nextFormat;
startLineAngle=nextStartLineAngle;
startLineAngleMode=nextStartLineAngleMode;
resetBoats();
const tacticalRandom=seededWindRandom(seed^0x6c8e9cf5);
boats.forEach(boat=>{
 boat.cpuVariation={offset:(tacticalRandom()-.5)*.16,width:.16+tacticalRandom()*.14,
  patience:.95+tacticalRandom()*.25,period:12+tacticalRandom()*18,phase:tacticalRandom()*Math.PI*2};
});
countdownSeconds=nextCountdownSeconds;
windClockOffset=0;countdownWindTime=-countdownSeconds;
activeWindSettings=settings;windSeed=seed;windPhases=sequence.phases;
vectorField=options.spatialSpeed===false?null:createVectorWindField(seed,settings.vector);
world={width:(raceOptions.width??onlineCourse.width)*gridMeters/gridSize,height:(raceOptions.height??(raceOptions.width??onlineCourse.width)*aspect)*gridMeters/gridSize};
windSpeedPhase=sequence.speedPhase;windSpeedRate=sequence.speedRate;
const markLeft=upperMark.mode==='manual'?upperMark.position/100-.04125/2:raceOptions.course?.markLeft;
if(markLeft===undefined)randomizeCourse(aspect);
else Object.assign(markApproach,{left:markLeft,right:markLeft+.04125});
updateWind();
const line=startLine(aspect);
const ordered=boats.filter(boat=>!boat.absent).sort((a,b)=>a.x-b.x);
const startRandom=seededWindRandom(seed^0x57a47);
const tackRandom=seededWindRandom(seed^0x17ac);
ordered.forEach((boat,index)=>{boat.side=tackRandom()<.5?1:-1;boat.startTack=boat.side;boat.x=line.left.x+(line.right.x-line.left.x)*(index+.5)/ordered.length;const offset=.012+startRandom()*.026;boat.x+=(startRandom()-.5)*(line.right.x-line.left.x)/ordered.length*.6;boat.y=line.yAt(boat.x)+offset;boat.prestartTargetX=line.left.x+(line.right.x-line.left.x)*(index+.3+startRandom()*.4)/ordered.length;boat.prestartDecisionInterval=.35+startRandom()*.4;boat.prestartBurst=.55+startRandom()*.45;boat.prestartMode=null;boat.prestartRemaining=0;boat.prestartNextDecision=startRandom()*.5;boat.prestartNextTack=0;boat.prestartNextBack=0;});
for(const boat of ordered){boat.y=Math.max(boat.y,prestartLineBoundary(boat));boat.trail=[{x:boat.x,y:boat.y}];}
}
// Match the prestart camera so the clearance is about 3 displayed pixels.
function prestartLineBoundary(boat,x=boat.x){
 const width=world.width*gridSize/gridMeters,height=world.height*gridSize/gridMeters;
 const line=startLine(height/width);
 if(options.prestartWindDrift===false)return strategyPrestartBoundary(boat,x,line,width,height);
 const scale=(startLineRight-startLineLeft)*width/200,padding=18*scale;
 const fleet=boats.filter(b=>!b.absent);
 const left=Math.min(line.left.x*width-markRadius,...fleet.map(b=>b.x*width-padding));
 const right=Math.max(line.right.x*width+markRadius,...fleet.map(b=>b.x*width+padding));
 const top=Math.min(line.left.y*height-markRadius,line.right.y*height-markRadius,...fleet.map(b=>b.y*height-padding));
 const bottom=Math.max(line.left.y*height+markRadius,line.right.y*height+markRadius,...fleet.map(b=>b.y*height+padding));
 const zoom=Math.min(Math.max(1,width-48)/(right-left),Math.max(1,height-96)/(bottom-top));
 const angle=boat.heading??(windAt(boat.x,boat.y).direction-boat.side*upwindAngle(boat))*Math.PI/180;
 const boundaryAngle=x<line.left.x||x>line.right.x?0:startLineAngle;
 const radius=boatLineExtent(boat.side,angle,boundaryAngle);
 const lineHalfWidth=(startLineRight-startLineLeft)*width/200;
 return startBoundaryY(x,line)+(radius*scale+lineHalfWidth+3/zoom)/(height*Math.cos(boundaryAngle*Math.PI/180));
}
function strategyPrestartBoundary(boat,x,line,width,height){
 const boundaryAngle=x<line.left.x||x>line.right.x?0:startLineAngle;
 const heading=boat.heading??(windAt(boat.x,boat.y).direction-boat.side*upwindAngle(boat))*Math.PI/180;
 const scale=(startLineRight-startLineLeft)*width/200;
 const lineHalfWidth=scale;
 const clearance=boatLineExtent(boat.side,heading,boundaryAngle)*scale+lineHalfWidth;
 return startBoundaryY(x,line)+clearance/(height*Math.cos(boundaryAngle*Math.PI/180));
}
function prestartPlacement(boat,x,y){
 const width=world.width*gridSize/gridMeters,height=world.height*gridSize/gridMeters;
 const line=startLine(height/width);
 x=limit(x,.03,.97);
 return {x,y:limit(y,strategyPrestartBoundary(boat,x,line,width,height),.97)};
}
function placePrestartBoat(boat,x,y){
 if(options.prestartWindDrift!==false||countdownWindTime===null||windClockOffset>=countdownSeconds||
    !boats.includes(boat)||raceEnded(boat)||!Number.isFinite(x)||!Number.isFinite(y))return false;
 Object.assign(boat,prestartPlacement(boat,x,y),{prestartMode:null,prestartRemaining:0,prestartYieldRemaining:0});
 return true;
}
function prestartHasPriority(boat,other){
 if(boat.side!==other.side)return boat.side===1;
 const direction=windAt(boat.x,boat.y).direction*Math.PI/180;
 return -(boat.x-other.x)*world.width*Math.sin(direction)+(boat.y-other.y)*world.height*Math.cos(direction)>1e-9;
}
function prestartMove(boat,dx,dy){
const width=world.width*gridSize/gridMeters,height=world.height*gridSize/gridMeters;
const nextX=boat.x+dx;
const nextY=Math.max(boat.y+dy,prestartLineBoundary(boat,nextX));
const vx=(nextX-boat.x)*width,vy=(nextY-boat.y)*height;
const length=vx*vx+vy*vy;
let fraction=1;
for(const other of boats){
 if(other===boat||raceEnded(other))continue;
 const x=(boat.x-other.x)*width,y=(boat.y-other.y)*height;
 const dot=x*vx+y*vy,clearance=x*x+y*y-(26*((startLineRight-startLineLeft)*width/200)*.404)**2;
 if(dot>=0||length===0)continue;
 if(prestartHasPriority(boat,other)){
   continue;
 }
 const discriminant=dot*dot-length*clearance;
 if(discriminant>0)fraction=Math.min(fraction,Math.max(0,(-dot-Math.sqrt(discriminant))/length));
}
boat.x+=vx/width*fraction;boat.y=Math.max(boat.y+vy/height*fraction,prestartLineBoundary(boat));
}
// Predict crossing paths before contact; yielding is a timed manoeuvre owned
// by the port boat, never a translation imposed by the priority boat.
function planPrestartAvoidance(){
 const width=world.width*gridSize/gridMeters,height=world.height*gridSize/gridMeters;
 const scale=(startLineRight-startLineLeft)*width/200,radius=26*scale*.404;
 const motion=boat=>{
  if(boat.turning||!boat.prestartRemaining)return {x:0,y:0};
  const velocity=.0334*((boat.localWind?.speed??speed)/(vectorField?6:12))*.25;
  const heading=sailingHeading(boat);
  if(boat.prestartMode==='upwind')return {x:Math.sin(heading)*velocity*1.5*height,y:-Math.cos(heading)*velocity*1.5*height};
  if(boat.prestartMode==='back')return {x:boat.side*velocity*.45*height,y:0};
  return {x:0,y:0};
 };
 for(const port of boats){
  if(port.side!==-1||port.prestartYieldRemaining>0||raceEnded(port))continue;
  const pv=motion(port);
  for(const starboard of boats){
   if(starboard.side!==1||raceEnded(starboard))continue;
   const sv=motion(starboard),x=(port.x-starboard.x)*width,y=(port.y-starboard.y)*height;
   const vx=pv.x-sv.x,vy=pv.y-sv.y,length=vx*vx+vy*vy;
   if(options.prestartWindDrift===false&&length===0)continue;
   const closest=length?limit(-(x*vx+y*vy)/length,0,1):0;
   if(Math.hypot(x+vx*closest,y+vy*closest)>=radius)continue;
   if(x*vx+y*vy>=0&&Math.hypot(x,y)>=radius)continue;
   const direction=windAt(port.x,port.y).direction*Math.PI/180;
   port.prestartYieldRemaining=1;
   port.prestartYieldX=-Math.sin(direction)*hullLength*scale/4/width;
   port.prestartYieldY=Math.cos(direction)*hullLength*scale/4/height;
   break;
  }
 }
}
function planCpuStart(boat,velocity,aspect,remaining){
 if(windClockOffset<(boat.prestartNextDecision??0))return;
 boat.prestartNextDecision=windClockOffset+(boat.prestartDecisionInterval??.5);
 const heading=sailingHeading(boat);
 const distance=boat.y-prestartLineBoundary(boat);
 const upwindVelocity=velocity*1.5;
 const line=startLine(aspect);
 const upwindSpeed=(Math.cos(heading)+line.slope*Math.sin(heading)*aspect)*upwindVelocity;
 const timeToLine=distance/Math.max(.001,upwindSpeed);
 const forwardTime=limit(timeToLine,.25,boat.prestartBurst??1);
 const error=boat.prestartTargetX-boat.x;
 const forwardX=Math.sin(heading)*upwindVelocity*aspect;
 const backX=boat.side*velocity*.45*aspect;
 const predictedError=error-forwardX*Math.min(timeToLine,remaining);
 if(distance>.018&&remaining>boatSettings.tackSeconds+2&&windClockOffset>=(boat.prestartNextTack??0)){
   const otherHeading=sailingHeading(boat,-boat.side);
   const otherTime=distance/Math.max(.001,(Math.cos(otherHeading)+line.slope*Math.sin(otherHeading)*aspect)*upwindVelocity);
   const otherError=error-Math.sin(otherHeading)*upwindVelocity*aspect*Math.min(otherTime,remaining);
   if(Math.abs(otherError)+.025<Math.abs(predictedError)&&otherTime+boatSettings.tackSeconds<remaining){
     if(beginTurn(boat))boat.prestartNextTack=windClockOffset+boatSettings.tackSeconds+1;
     return;
   }
 }
 if(windClockOffset>=(boat.prestartNextBack??0)&&distance<=.035&&remaining>timeToLine+.5&&predictedError*backX>0&&Math.abs(predictedError)>.01){
   boat.prestartMode='back';
   boat.prestartRemaining=Math.min(boat.prestartBurst??1,predictedError/backX);
 }else if(distance>.008||Math.abs(error-forwardX*forwardTime)<Math.abs(error)){
   boat.prestartMode='upwind';
   boat.prestartRemaining=forwardTime;
 }
 // Keep each planned burst within the start corridor, including wind drift.
 const margin=.004;
 const moveX=boat.prestartMode==='back'?backX:forwardX;
 const endX=boat.x+moveX*boat.prestartRemaining;
 if(endX<line.left.x+margin||endX>line.right.x-margin){
   boat.prestartRemaining=0;boat.prestartMode=null;
   if(windClockOffset>=(boat.prestartNextTack??0)&&remaining>boatSettings.tackSeconds+1){
     if(beginTurn(boat))boat.prestartNextTack=windClockOffset+boatSettings.tackSeconds+1;
   }
 }
}
// Test the hull against a boat-width rectangle extending one hull length downwind.
function prestartWindShadow(boat){
 const scale=(startLineRight-startLineLeft)*world.width*gridSize/gridMeters/200;
 const direction=windAt(boat.x,boat.y).direction*Math.PI/180;
 const sin=Math.sin(direction),cos=Math.cos(direction);
 function outline(entry){
  const heading=entry.heading??sailingHeading(entry),c=Math.cos(heading),s=Math.sin(heading);
  return hullOutline.map(([x,y])=>{
   const px=(entry.x-boat.x)*world.width*gridSize/gridMeters+(x*c-y*s)*scale;
   const py=(entry.y-boat.y)*world.height*gridSize/gridMeters+(x*s+y*c)*scale;
   return [px*cos+py*sin,-px*sin+py*cos];
  });
 }
 const own=outline(boat);
 return boats.some(other=>{
  if(other===boat||raceEnded(other))return false;
  const hull=outline(other);
  const left=Math.min(...hull.map(p=>p[0])),right=Math.max(...hull.map(p=>p[0]));
  const top=Math.max(...hull.map(p=>p[1])),bottom=top+hullLength*scale;
  let clipped=own;
  for(const [axis,bound,sign] of [[0,left,1],[0,right,-1],[1,top,1],[1,bottom,-1]]){
   const input=clipped;clipped=[];
   for(let i=0;i<input.length;i++){
    const a=input[i],b=input[(i+1)%input.length];
    const insideA=(a[axis]-bound)*sign>=0,insideB=(b[axis]-bound)*sign>=0;
    if(insideA)clipped.push(a);
    if(insideA!==insideB){
     const f=(bound-a[axis])/(b[axis]-a[axis]);
     clipped.push([a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]);
    }
   }
   if(!clipped.length)return false;
  }
  const area=clipped.reduce((sum,a,i)=>{const b=clipped[(i+1)%clipped.length];return sum+a[0]*b[1]-b[0]*a[1];},0);
  return Math.abs(area)>1e-10;
 });
}
function advanceCountdown(elapsed){
for(const boat of boats){updateLocalWind(boat);if(!boat.turning)boat.heading=sailingHeading(boat);}
const target=limit(elapsed,windClockOffset,countdownSeconds);
while(windClockOffset<target){
 const dt=Math.min(.05,target-windClockOffset);
 windClockOffset+=dt;countdownWindTime=windClockOffset-countdownSeconds;
 updateWind();
 const meanWind=wind,meanSpeed=speed;
 // Wind drift is a simultaneous translation. Moving touching boats one by one
 // falsely treats the neighbours' old positions as stationary obstacles.
 const direction=meanWind*Math.PI/180;
 const drift=options.prestartWindDrift===false?0:.0334*(meanSpeed/(vectorField?6:12))*.06*dt;
 const aspect=world.height/world.width;
 const dx=-Math.sin(direction)*drift*aspect;
 const dy=Math.cos(direction)*drift;
 // Apply drift together, then constrain each boat after its heading and
 // controls are updated. Old headings must not create extra line clearance.
 if(drift){
   const shadowed=boats.map(boat=>prestartWindShadow(boat));
   boats.forEach((boat,index)=>{
    if(raceEnded(boat))return;
    const multiplier=shadowed[index]?2:1;
    boat.x+=dx*multiplier;boat.y+=dy*multiplier;
   });
 }
 planPrestartAvoidance();
 for(const [index,boat] of boats.entries()){
  updateLocalWind(boat);
  wind=boat.localWind?signedDirection(boat.localWind.direction):meanWind;
  speed=boat.localWind?.speed??meanSpeed;
  const velocity=.0334*(speed/(vectorField?6:12))*.25;
  if(raceEnded(boat))continue;
  if((!boat.human||boat.temporaryHelm)&&!boat.turning&&!boat.prestartRemaining)
    planCpuStart(boat,velocity,aspect,countdownSeconds-windClockOffset+dt);
  const active=Math.min(dt,boat.prestartRemaining??0);
  if(boat.prestartYieldRemaining>0){
   const yielding=Math.min(dt,boat.prestartYieldRemaining);
   boat.x+=boat.prestartYieldX*yielding;boat.y+=boat.prestartYieldY*yielding;
   boat.prestartYieldRemaining=Math.max(0,boat.prestartYieldRemaining-dt);
   if(boat.turning)advanceTurn(boat,dt);
  }else if(boat.turning){advanceTurn(boat,dt);}
  else {
   boat.heading=sailingHeading(boat);
   if(boat.prestartMode==='upwind'&&active>0){
    prestartMove(boat,Math.sin(boat.heading)*velocity*1.5*active*world.height/world.width-dx*active/dt,-Math.cos(boat.heading)*velocity*1.5*active-dy*active/dt);
   }else if(boat.prestartMode==='back'&&active>0){
    prestartMove(boat,boat.side*velocity*.45*active*aspect-dx*active/dt,-dy*active/dt);
   }
  }
  if((!boat.human||boat.temporaryHelm)&&boat.prestartMode==='back'&&active>0)boat.prestartNextBack=windClockOffset+1;
  boat.prestartRemaining=Math.max(0,(boat.prestartRemaining??0)-dt);
  if(boat.prestartRemaining<1e-9){boat.prestartRemaining=0;boat.prestartMode=null;}
  boat.y=Math.max(boat.y,prestartLineBoundary(boat));
  boat.displayHeading=null;
 }
 for(const boat of boats)if(!raceEnded(boat))boat.y=Math.max(boat.y,prestartLineBoundary(boat));
 wind=meanWind;speed=meanSpeed;
 if(windClockOffset===countdownSeconds)for(const boat of boats){boat.startTack=boat.side;boat.trail=[{x:boat.x,y:boat.y}];boat.prestartRemaining=0;boat.prestartMode=null;}
}
}
function prestart(boat,mode){
if(countdownWindTime===null||windClockOffset>=countdownSeconds||!boats.includes(boat)||boat.turning||!['upwind','back'].includes(mode))return false;
boat.prestartMode=mode;boat.prestartRemaining=1;return true;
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
return raceEnded(boat)||boat.turning||Boolean(boat.markRoute)||boat.markAssist||boat.finishAssist||boat.startAssist!=null;
}
return {boats,markApproach,prestart,prestartPlacement,placePrestartBoat,pump,rankedBoats,raceEnded,prepare,advanceCountdown,step,randomizeStartPositions,localWindSpeed,windAt,
  get countdownSeconds(){return countdownSeconds;},
  get startLineAngle(){return startLineAngle;},
  get startLineAngleMode(){return startLineAngleMode;},
  get startLine(){return startLine();},
  setStartLineAngle(value){startLineAngle=validateStartLineAngle(value);},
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
Object.assign(exports,{courseBounds,createRace,onlineCourse,startLineY,startLineLeft,startLineRight,
  gridSize,gridMeters,hullOutline,boatDotRadius,hullStrokeWidth,closeHauledAngle:defaultBoatSettings.upwindAngle,
  markRadius,markStrokeWidth,defaultCountdownSeconds,validateCountdownSeconds,prestartZoom,prestartBoatScale,defaultWindSettings,windPresets,validateWindSettings,
  calculateWindDirection,windSequenceForSeed,normalizeDirection,signedDirection,limit});
Object.assign(exports,{cpuProfiles,automaticYellowProfile,averageObservedWind,predictObservedWind});
Object.assign(exports,{vectorWindParameters,defaultVectorWind,validateVectorWind,createSimplexNoise,createVectorWindField});
Object.assign(exports,{defaultWindSpeedRange,validateWindSpeedRange});
Object.assign(exports,{boatParameters,defaultBoatSettings,validateBoatSettings});
Object.assign(exports,{validateRaceFormat,validateStartLineAngle,validateStartLineAngleMode,validateUpperMark,startLineGeometry});
})(typeof module==='object'?module.exports:(globalThis.CourseRace={}));
