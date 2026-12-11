'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const renderer=require('../wind-renderer');
function setup(){
 const canvases=[];
 function createCanvas(){
  const stack=[],context={fills:[],lines:[],images:[],path:[],globalAlpha:1,globalCompositeOperation:'source-over',
   save(){stack.push({alpha:this.globalAlpha,mode:this.globalCompositeOperation});},restore(){const s=stack.pop();this.globalAlpha=s.alpha;this.globalCompositeOperation=s.mode;},
   createImageData:()=>({data:new Uint8ClampedArray(64*64*4)}),putImageData(image){this.pixels=image.data;},clearRect(){},
   fillRect(...args){this.fills.push({args,mode:this.globalCompositeOperation,color:this.fillStyle});},drawImage(...args){this.images.push(args);},
   beginPath(){this.path=[];},moveTo(x,y){this.from=[x,y];},lineTo(x,y){this.path.push([this.from,[x,y]]);},stroke(){this.lines.push(...this.path);}};
  const canvas={width:0,height:0,getContext:()=>context};canvases.push({canvas,context});return canvas;
 }
 let randomCalls=0;
 const view=renderer.create({createCanvas,random:()=>{randomCalls++;return .5;}});
 const output=createCanvas().getContext('2d');
 const race={windDescriptor:{seed:42,settings:{vector:{meanSpeed:6,speedVariation:100/3,updateHz:10}},world:{width:640,height:480}},windAt(x){const speed=4+4*Math.max(0,Math.min(1,x));return {vx:0,vy:speed,speed};}};
 const args={width:640,height:480,left:0,top:0,right:640,bottom:480,time:0,dt:.1,animate:true};
 return {view,race,args,output,canvases,get randomCalls(){return randomCalls;}};
}
test('ヒートマップは同一ベクトル場の弱風から強風へ滑らかに着色する',()=>{
 const {view,race,args,output,canvases}=setup();view.render(output,race,args);
 const pixels=canvases[0].context.pixels,pixel=x=>Array.from(pixels.slice(x*4,x*4+3));
 assert.deepEqual(pixel(0),[255,255,255]);assert.deepEqual(pixel(63),[135,185,232]);
 for(let x=1;x<64;x++)assert.ok(pixel(x)[0]<=pixel(x-1)[0]);
 assert.ok(pixel(32)[0]>135&&pixel(32)[0]<255);
});
test('初期値の100粒子は風下へ風速と描画倍率に従って進み、更新間は風データを再利用する',()=>{
 const {view,race,args,output,canvases}=setup();view.render(output,race,args);
 const trail=canvases[1].context;assert.equal(view.stats.particles,100);assert.equal(trail.lines.length,100);
 const [from,to]=trail.lines[0];assert.equal(to[0],from[0]);assert.ok(Math.abs(to[1]-from[1]-1.8)<1e-5);
 assert.equal(view.stats.trailSegments,100);
 const samples=view.stats.fieldSamples;view.render(output,race,{...args,time:.05,dt:.05});assert.equal(view.stats.fieldSamples,samples);
 view.render(output,race,{...args,time:.1});assert.equal(view.stats.fieldSamples-samples,65*65);
 const oldSegments=view.stats.trailSegments;view.render(output,race,{...args,time:.1,animate:false});assert.equal(view.stats.trailSegments,oldSegments);
});
test('粒子は寿命・画面外で再生成され、再生位置変更で過去の軌跡を破棄する',()=>{
 const s=setup();s.view.configure({...renderer.defaults,count:50,speedMultiplier:5});
 s.race.windAt=()=>({vx:1000,vy:0,speed:1000});s.view.render(s.output,s.race,s.args);
 assert.ok(s.randomCalls>150);assert.equal(s.canvases[1].context.lines.length,0);
 s.view.render(s.output,s.race,{...s.args,time:10});assert.equal(s.view.stats.particles,50);
 s.view.render(s.output,s.race,{...s.args,time:0,animate:false});assert.equal(s.view.stats.particles,50);
 const life=setup();life.view.configure({...renderer.defaults,count:50});
 for(let i=0;i<50;i++)life.view.render(life.output,life.race,{...life.args,time:i*.1});
 assert.ok(life.randomCalls>150);
});
test('表示パラメータと色を検証し、不透明度0で粒子を透明にできる',()=>{
 for(const [key,p] of Object.entries(renderer.parameters))for(const value of [NaN,'1',p.min-1,p.max+1])assert.throws(()=>renderer.validate({[key]:value}),RangeError);
 assert.throws(()=>renderer.validate({count:1.5}),RangeError);assert.throws(()=>renderer.validate({strongColor:'red'}),RangeError);
 assert.throws(()=>renderer.validate({particleColor:'red'}),RangeError);
 const {view,race,args,output}=setup();view.configure({...renderer.defaults,count:50,opacity:0,strongColor:'#112233'});view.render(output,race,args);assert.equal(view.stats.particles,50);
});
test('パーティクル色を描画に反映し、色指定のない表示設定には初期色を補う',()=>{
 assert.equal(renderer.validate({count:200}).particleColor,'#1F8300');
 const {view,race,args,output,canvases}=setup();
 view.configure({...renderer.defaults,particleColor:'#ff8800'});view.render(output,race,args);
 assert.equal(canvases[1].context.strokeStyle,'#ff8800');
 assert.equal(view.settings.particleColor,'#ff8800');
});

test('拡大時のパーティクル数は設定数と表示面積に比例する',()=>{
 const {view,race,args,output}=setup();
 view.configure({...renderer.defaults,count:200});
 view.render(output,race,{...args,left:0,top:0,right:args.width/2,bottom:args.height/2});
 assert.equal(view.stats.particles,50);
 view.render(output,race,args);
 assert.equal(view.stats.particles,200);
});

test('スタート前の粒子は太さだけ2倍になり、開始後は通常に戻る',()=>{
 const {view,race,args,output,canvases}=setup();
 view.render(output,race,args);const normal=canvases[1].context.lineWidth,count=view.stats.particles;
 view.render(output,race,{...args,time:.1,particleScale:2});
 assert.equal(canvases[1].context.lineWidth,normal*2);assert.equal(view.stats.particles,count);
 view.render(output,race,{...args,time:.2});assert.equal(canvases[1].context.lineWidth,normal);
});


test('古い軌跡は設定秒数で消え、微細な残像を蓄積しない',()=>{
 for(const seconds of [1,3,10]){
  const s=setup();s.view.configure({...renderer.defaults,trailSeconds:seconds});
  s.view.render(s.output,s.race,s.args);
  assert.equal(s.view.stats.trailSegments,100);
  // New particles immediately exit the viewport; only the old history can draw.
  s.race.windAt=()=>({vx:100000,vy:0,speed:100000});
  for(let i=1;i<=seconds*10+5;i++)s.view.render(s.output,s.race,{...s.args,time:i*.1});
  assert.equal(s.view.stats.trailSegments,0);assert.equal(s.view.stats.trailFrames,0);
 }
});

test('長時間描画しても軌跡の履歴は有限で、停止中は年齢を進めず再開する',()=>{
 const s=setup();s.view.configure({...renderer.defaults,trailSeconds:1});
 for(let i=0;i<200;i++)s.view.render(s.output,s.race,{...s.args,time:i*.1});
 assert.ok(s.view.stats.trailSegments>0);assert.ok(s.view.stats.trailFrames<=11);
 const before=s.view.stats.trailSegments;
 s.view.render(s.output,s.race,{...s.args,time:19.9,animate:false});
 assert.equal(s.view.stats.trailSegments,before);
 s.view.render(s.output,s.race,{...s.args,time:20,animate:true});
 assert.ok(s.view.stats.trailFrames<=11);
});

test('高フレームレートでも履歴を増やしすぎず、カメラ移動は元の座標から描き直す',()=>{
 const s=setup();s.view.configure({...renderer.defaults,count:50,trailSeconds:1});
 for(let i=0;i<60;i++)s.view.render(s.output,s.race,{...s.args,time:i/60,dt:1/60});
 assert.ok(s.view.stats.trailFrames<=11);assert.ok(s.view.stats.trailSegments<=550);
 const p=setup();p.view.render(p.output,p.race,p.args);
 p.view.render(p.output,p.race,{...p.args,left:100,top:100,right:740,bottom:580,animate:false});
 const [from,to]=p.canvases[1].context.lines.at(-1);
 assert.deepEqual(from,[220,140]);assert.ok(Math.abs(to[1]-141.8)<1e-5);
});
