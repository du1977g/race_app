(function(exports){
'use strict';
const defaults=Object.freeze({count:100,trailSeconds:3,opacity:.5,speedMultiplier:3,weakColor:'#FFFFFF',strongColor:'#87B9E8',particleColor:'#1F8300'});
const parameters=Object.freeze({
 count:{label:'パーティクル数',min:50,max:400,step:10,unit:'個'},
 trailSeconds:{label:'軌跡の長さ',min:1,max:10,step:.1,unit:'秒'},
 opacity:{label:'パーティクルの不透明度',min:0,max:1,step:.05,unit:''},
 speedMultiplier:{label:'移動速度の描画倍率',min:1,max:5,step:.5,unit:'倍'},
});
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function validate(value={}){
 const result={...defaults,...value};
 for(const [key,p] of Object.entries(parameters))if(!Number.isFinite(result[key])||result[key]<p.min||result[key]>p.max||(key==='count'&&!Number.isInteger(result[key])))throw new RangeError('Invalid wind display: '+key);
 for(const key of ['weakColor','strongColor','particleColor'])if(typeof result[key]!=='string'||!/^#[0-9a-f]{6}$/i.test(result[key]))throw new RangeError('Invalid wind color');
 return Object.fromEntries(Object.keys(defaults).map(key=>[key,result[key]]));
}
function create({createCanvas,random}){
 // Keep visual randomness independent of the game's course/start randomizer.
 if(!random){let state=Date.now()>>>0;random=()=>{state=(state+0x6d2b79f5)>>>0;let v=state;v=Math.imul(v^(v>>>15),v|1);v^=v+Math.imul(v^(v>>>7),v|61);return ((v^(v>>>14))>>>0)/4294967296;};}
 const heat=createCanvas(),trails=createCanvas();
 heat.width=64;heat.height=64;
 const hc=heat.getContext('2d'),tc=trails.getContext('2d');
 const image=hc.createImageData(64,64),N=65,lo=-.25,span=1.5;
 let settings={...defaults},particles=[],signature='',tick=null,gridA,gridB,lastTime=null;
 let fieldSamples=0,lastParticleScale=1,trailClock=0,trailFrames=[];
 function clearTrails(){tc.clearRect(0,0,trails.width,trails.height);trailFrames=[];trailClock=0;}
 function reset(){signature='';particles=[];tick=null;lastTime=null;clearTrails();}
 function configure(value){settings=validate(value);particles=[];clearTrails();}
 function buildGrid(race,time){
  const data=new Float32Array(N*N*3);
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
   const wind=race.windAt(lo+span*x/(N-1),lo+span*y/(N-1),time),i=(y*N+x)*3;
   data[i]=wind.vx;data[i+1]=wind.vy;data[i+2]=wind.speed;fieldSamples++;
  }
  return data;
 }
 function sampleGrid(x,y,blend,race,time){
  if(x<lo||x>lo+span||y<lo||y>lo+span)return race.windAt(x,y,time);
  const gx=clamp((x-lo)/span*(N-1),0,N-1.000001),gy=clamp((y-lo)/span*(N-1),0,N-1.000001),ix=Math.floor(gx),iy=Math.floor(gy),fx=gx-ix,fy=gy-iy;
  function component(c){
   const i=(iy*N+ix)*3+c;
   const lerp=(a,b,t)=>a+(b-a)*t;
   const at=grid=>lerp(lerp(grid[i],grid[i+3],fx),lerp(grid[i+N*3],grid[i+N*3+3],fx),fy);
   return lerp(at(gridA),at(gridB),blend);
  }
  const vx=component(0),vy=component(1),speed=component(2),length=Math.hypot(vx,vy);
  // Restore interpolated wind speed after interpolating vector direction.
  return {vx:length?vx*speed/length:0,vy:length?vy*speed/length:0,speed};
 }
 function seedParticle(p,viewport,world,w,h){
  p.x=(viewport.left+random()*(viewport.right-viewport.left))/w;
  p.y=(viewport.top+random()*(viewport.bottom-viewport.top))/h;
  p.life=3+random()*3;p.age=random()*p.life*.5;p.trailFrame=null;p.trailSegment=null;return p;
 }
 function render(ctx,race,{width:w,height:h,left,top,right,bottom,time,dt=0,animate=true,particleScale=1}){
  const descriptor=race.windDescriptor,config=descriptor.settings.vector,key=JSON.stringify(descriptor),viewport={left,top,right,bottom};
  if(key!==signature){reset();signature=key;}
  if(particleScale!==lastParticleScale){clearTrails();lastParticleScale=particleScale;}
  const step=1/config.updateHz,nextTick=Math.floor(time*config.updateHz);
  if(nextTick!==tick){
   gridA=nextTick===tick+1&&gridB?gridB:buildGrid(race,nextTick*step);
   gridB=buildGrid(race,(nextTick+1)*step);tick=nextTick;
  }
  const blend=clamp((time-nextTick*step)/step,0,1),minimum=config.meanSpeed*(1-config.speedVariation/100),maximum=config.meanSpeed*(1+config.speedVariation/100);
  const rgb=color=>[1,3,5].map(offset=>parseInt(color.slice(offset,offset+2),16)),weak=rgb(settings.weakColor),strong=rgb(settings.strongColor);
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
   const offset=(y*N+x)*3+2;
   const average=grid=>(grid[offset]+grid[offset+3]+grid[offset+N*3]+grid[offset+N*3+3])/4;
   const a=average(gridA),b=average(gridB),speed=a+(b-a)*blend;
   const amount=maximum===minimum?(maximum===0?0:.5):clamp((speed-minimum)/(maximum-minimum),0,1),i=(y*64+x)*4;
   for(let c=0;c<3;c++)image.data[i+c]=Math.round(weak[c]+(strong[c]-weak[c])*amount);image.data[i+3]=255;
  }
  hc.putImageData(image,0,0);
  ctx.save();ctx.fillStyle=settings.weakColor;ctx.fillRect(left,top,right-left,bottom-top);ctx.imageSmoothingEnabled=true;
  ctx.drawImage(heat,lo*w,lo*h,span*w,span*h);
  const resolution=Math.min(1,1200/w,900/h),pw=Math.max(1,Math.round(w*resolution)),ph=Math.max(1,Math.round(h*resolution));
  if(trails.width!==pw||trails.height!==ph){trails.width=pw;trails.height=ph;clearTrails();}
  if(lastTime!==null&&(time<lastTime-.001||Math.abs(time-lastTime)>2)){particles=[];clearTrails();}
  const elapsed=animate?clamp(dt,0,.25):0;
  trailClock+=elapsed;
  // Redraw a finite history: repeated 8-bit alpha erasure leaves faint pixels
  // behind forever. World coordinates also avoid resampling old pixels on pan.
  while(trailFrames.length&&trailClock-trailFrames[0].at>=settings.trailSeconds)trailFrames.shift();
  tc.clearRect(0,0,pw,ph);
  // Preserve the configured particle density when zooming into a small course area.
  const visibleFraction=clamp((right-left)*(bottom-top)/(w*h),0,1);
  const particleCount=Math.round(settings.count*visibleFraction);
  while(particles.length<particleCount)particles.push(seedParticle({},viewport,descriptor.world,w,h));
  if(particles.length>particleCount)particles.length=particleCount;
  // Keep at most ten history samples per second. Extend the newest segment
  // every frame so particle heads still move smoothly at the display rate.
  const previousFrame=trailFrames.at(-1);
  const frame=previousFrame&&trailClock-previousFrame.at<.1-1e-9?previousFrame:{at:trailClock,segments:[]};
  if(elapsed)for(const p of particles){
   const x=p.x,y=p.y,wind=sampleGrid(x,y,blend,race,time);
   p.x+=wind.vx*elapsed*settings.speedMultiplier/descriptor.world.width;
   p.y+=wind.vy*elapsed*settings.speedMultiplier/descriptor.world.height;p.age+=elapsed;
   if(p.age>=p.life||p.x*w<left||p.x*w>right||p.y*h<top||p.y*h>bottom){seedParticle(p,viewport,descriptor.world,w,h);continue;}
   if(p.trailFrame===frame){p.trailSegment[2]=p.x;p.trailSegment[3]=p.y;}
   else{
    p.trailSegment=[x,y,p.x,p.y];p.trailFrame=frame;
    frame.segments.push(p.trailSegment);
   }
  }
  if(frame!==previousFrame&&frame.segments.length)trailFrames.push(frame);
  tc.save();tc.strokeStyle=settings.particleColor;tc.lineWidth=Math.max(.6,resolution)*particleScale;tc.lineCap='round';
  for(const frame of trailFrames){
   tc.globalAlpha=settings.opacity*(1-(trailClock-frame.at)/settings.trailSeconds);
   tc.beginPath();
   for(const [x,y,nextX,nextY] of frame.segments){
    tc.moveTo((x*w-left)/(right-left)*pw,(y*h-top)/(bottom-top)*ph);
    tc.lineTo((nextX*w-left)/(right-left)*pw,(nextY*h-top)/(bottom-top)*ph);
   }
   tc.stroke();
  }
  tc.restore();
  ctx.drawImage(trails,left,top,right-left,bottom-top);ctx.restore();
  lastTime=time;
 }
 return {render,configure,reset,get settings(){return {...settings};},get stats(){return {particles:particles.length,fieldSamples,trailFrames:trailFrames.length,trailSegments:trailFrames.reduce((count,frame)=>count+frame.segments.length,0)};}};
}
Object.assign(exports,{create,defaults,parameters,validate});
})(typeof module==='object'?module.exports:(globalThis.WindParticles={}));
