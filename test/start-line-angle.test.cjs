'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const {EventEmitter}=require('node:events');
const {join}=require('node:path');
const {createRace,startLineGeometry,validateStartLineAngle,validateStartLineAngleMode,hullOutline}=require('../race-engine');
const root=join(__dirname,'..');
const near=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<tolerance,`${a} != ${b}`);
const engine=readFileSync(join(root,'race-engine.js'),'utf8');
function controlled(format,angle,aspect=.75,spatialSpeed=false){
 const context=vm.createContext({module:{exports:{}}});
 vm.runInContext(engine.replace('return {boats,markApproach,','return {moveBoat,prestartLineBoundary,boats,markApproach,'),context);
 const race=context.module.exports.createRace({seed:42,spatialSpeed,windSettings:{amplitude:0,period:20,irregularity:0}});
 race.prepare(aspect,{format,startLineAngle:angle});
 race.boats.forEach(b=>b.retired=true);
 const boat=race.boats[0];boat.retired=false;
 race.setViewState({time:1,wind:0,speed:12});
 return {race,boat};
}

// Sample the rendered cubic sail, independently of the analytic collision support.
function artwork(side){
 const l=-side,points=[...hullOutline];
 for(const curve of [[[0,0],[8*l,-2],[12*l,4],[8*l,9]],[[8*l,9],[7*l,10],[6*l,9],[7*l,7]],[[7*l,7],[9*l,4],[5*l,2],[0,0]]]){
  for(let i=0;i<=100;i++){
   const t=i/100,u=1-t;
   points.push([0,1].map(axis=>u**3*curve[0][axis]+3*u*u*t*curve[1][axis]+3*u*t*t*curve[2][axis]+t**3*curve[3][axis]));
  }
 }
 return points;
}

test('角度は整数の−15〜＋15度で、正の角度は右上がり、中央と長さは一定',()=>{
 assert.equal(validateStartLineAngle(),0);
 for(const value of [-16,16,.5,'5',null,NaN,Infinity])assert.throws(()=>validateStartLineAngle(value),RangeError);
 for(const aspect of [.5,.75,1.2])for(let angle=-15;angle<=15;angle++){
  const {left,right}=startLineGeometry(angle,aspect);
  near((left.x+right.x)/2,.5);near((left.y+right.y)/2,.87);
  near(Math.hypot(right.x-left.x,(right.y-left.y)*aspect),.11);
  near(Math.atan2((left.y-right.y)*aspect,right.x-left.x)*180/Math.PI,angle);
 }
 const race=createRace();race.prepare(.75,{startLineAngle:12});
 assert.throws(()=>race.prepare(.75,{startLineAngle:16}),RangeError);
 assert.equal(race.startLineAngle,12);
});

test('A・Bの初期配置、移動、タック、接触後もアイコン全体が傾斜ラインの風下に収まる',()=>{
 for(const format of ['A','B'])for(const angle of [-15,0,15])for(const aspect of [.55,.75,1.2]){
  const race=createRace({seed:42});race.prepare(aspect,{format,startLineAngle:angle});
  const line=race.startLine,w=640,h=w*aspect,scale=.11*w/200;
  function check(){
   for(const boat of race.boats){
    const heading=boat.heading??(race.windAt(boat.x,boat.y).direction-boat.side*race.boatSettings.upwindAngle)*Math.PI/180;
    const c=Math.cos(heading),s=Math.sin(heading);
    const center=(boat.x-.5)*w*line.sin+(boat.y-.87)*h*line.cos;
    const outline=artwork(boat.side);
    for(const [x,y] of outline){
     const normal=(x*c-y*s)*line.sin+(x*s+y*c)*line.cos;
     assert.ok(center+(normal-.6)*scale>=-1e-7,`${format}/${angle}/${aspect}: artwork crossed`);
    }
   }
  }
  check();
  for(let i=1;i<=300;i++){
   const boat=race.boats[0];
   if(i%20===0)race.maneuver(boat);
   race.prestart(boat,i%40<30?'upwind':'back');
   race.advanceCountdown(i*.05);check();
  }
 }
});

test('スタート前は傾斜ラインの縁から約3表示pxまで接近できる',()=>{
 for(const format of ['A','B'])for(const angle of [-15,0,15])for(const spatialSpeed of [false,true]){
  const {race,boat}=controlled(format,angle,.75,spatialSpeed);
  Object.assign(boat,{x:.5,y:.87+.0001,heading:0});
  race.advanceCountdown(.05);
  const w=640,h=480,scale=.11*w/200,padding=18*scale,line=race.startLine;
  const left=Math.min(line.left.x*w-6,...race.boats.map(b=>b.x*w-padding));
  const right=Math.max(line.right.x*w+6,...race.boats.map(b=>b.x*w+padding));
  const top=Math.min(line.left.y*h-6,line.right.y*h-6,...race.boats.map(b=>b.y*h-padding));
  const bottom=Math.max(line.left.y*h+6,line.right.y*h+6,...race.boats.map(b=>b.y*h+padding));
  const zoom=Math.min((w-48)/(right-left),(h-96)/(bottom-top));
  const normal=(boat.x-.5)*w*line.sin+(boat.y-.87)*h*line.cos;
  const theta=boat.heading+angle*Math.PI/180;
  const radius=Math.max(...artwork(boat.side).map(([x,y])=>-x*Math.sin(theta)-y*Math.cos(theta)))+.6;
  const gap=(normal-radius*scale-scale)*zoom;
  near(gap,3,.1);
 }
});

test('傾斜ラインの最初の通過だけスタートを制限し、フィニッシュ時刻も交点で決める',()=>{
 for(const format of ['A','B'])for(const angle of [-15,15]){
  for(const x of [.48,.52]){
   const {race,boat}=controlled(format,angle),line=race.startLine;
   Object.assign(boat,{x,y:line.yAt(x)+.001,heading:0});
   race.moveBoat(boat,0,.01,1,640,480);
   assert.equal(boat.started,true);assert.ok(boat.y<line.yAt(boat.x));
   Object.assign(boat,{x,y:line.yAt(x)-.001,leg:'downwind',lap:format==='B'?2:1});
   race.moveBoat(boat,Math.PI,.01,1,640,480);
   near(boat.finishAt,.1);near(boat.y,line.yAt(boat.x));
  }
  const {race,boat}=controlled(format,angle),line=race.startLine;
  Object.assign(boat,{x:line.right.x+.02,y:line.right.y+.001});
  race.moveBoat(boat,0,.002,1,640,480);
  assert.notEqual(boat.startAssist,null);assert.equal(boat.started,false);
  for(let i=0;i<100&&!boat.started;i++)race.moveBoat(boat,0,.01,.1,640,480);
  assert.ok(boat.started);assert.ok(boat.x>line.left.x&&boat.x<line.right.x);
  if(format==='B'){
   Object.assign(boat,{x:.2,y:line.yAt(.2)+.001,lap:2,started:false,startAssist:null});
   race.moveBoat(boat,0,.01,1,640,480);
   assert.equal(boat.startAssist,null);assert.ok(boat.y<line.yAt(boat.x));
  }
 }
});

test('レースBの傾いた両ブイで回航し、2周目から完走できる',()=>{
 for(const angle of [-15,15])for(const side of [-1,1]){
  const {race,boat}=controlled('B',angle),line=race.startLine;
  const x=.5+side*.02,buoy=side<0?line.left:line.right;
  Object.assign(boat,{x,y:line.yAt(x)-.001,leg:'downwind'});
  race.moveBoat(boat,Math.PI,.002,1,640,480);
  assert.equal(boat.markRoute?.lowerSide,side);
  near(boat.markRoute.markX,buoy.x);near(boat.markRoute.markY,buoy.y);
  for(let i=1;i<=300&&boat.markRoute;i++)race.step(1+i*.05,.05,640,480);
  assert.equal(boat.lap,2);assert.equal(boat.leg,'upwind');assert.equal(boat.markRoute,null);
  Object.assign(boat,{x:.5,y:.869,leg:'downwind'});
  race.moveBoat(boat,Math.PI,.01,1,640,480);
  assert.ok(Number.isFinite(boat.finishAt));
 }
});

test('CPU全艇が傾斜ラインへ戻り、レースA・Bを完走する',()=>{
 for(const format of ['A','B'])for(const angle of [-15,15])for(const aspect of [.55,1]){
  const race=createRace({seed:42,cpuProfiles:true});
  race.prepare(aspect,{format,startLineAngle:angle});race.boats.forEach(b=>b.human=false);
  race.advanceCountdown(15);
  for(let i=1;i<=10000&&!race.boats.every(race.raceEnded);i++)race.step(i*.05,.05,640,640*aspect);
  assert.ok(race.boats.every(b=>Number.isFinite(b.finishAt)),`${format}/${angle}/${aspect}`);
 }
});

test('ランダムはA・Bとも−15〜−5度・＋5〜＋15度の22通りから選び、固定角度へ戻せる',()=>{
 assert.equal(validateStartLineAngleMode(),'manual');
 for(const value of [null,'auto',1])assert.throws(()=>validateStartLineAngleMode(value),RangeError);
 for(const format of ['A','B']){
  const angles=new Set(),race=createRace({seed:42});
  for(let seed=1;seed<=128;seed++){
   race.prepare(.75,{format,seed,startLineAngle:12,startLineAngleMode:'random'});
   const angle=race.startLineAngle;angles.add(angle);
   assert.equal(validateStartLineAngle(angle),angle);assert.ok(Math.abs(angle)>=5);assert.equal(race.startLineAngleMode,'random');
   race.prepare(.75,{format,seed,startLineAngle:12,startLineAngleMode:'random'});
   assert.equal(race.startLineAngle,angle,'同じシードでは風・初期配置と同様に再現できる');
  }
  assert.equal(angles.size,22);for(const boundary of [-15,-5,5,15])assert.ok(angles.has(boundary));
  race.prepare(.75,{format,startLineAngle:12,startLineAngleMode:'manual'});
  assert.equal(race.startLineAngle,12);assert.equal(race.startLineAngleMode,'manual');
  assert.throws(()=>race.prepare(.75,{startLineAngleMode:'invalid'}),RangeError);
  assert.equal(race.startLineAngle,12);
 }
});

test('オンラインは角度を検証・共有し、進行中の角度は次レースまで保つ',()=>{
 let sockets;const ticks=[];
 class SocketServer extends EventEmitter{clients=new Set();constructor(){super();sockets=this;}}
 const localRequire=createRequire(join(root,'server.js'));
 const context=vm.createContext({require:name=>name==='ws'?{WebSocket:{OPEN:1},WebSocketServer:SocketServer}:name==='node:http'?{createServer:()=>({on(){},listen(){}})}:localRequire(name),__dirname:root,process:{env:{}},console,setInterval:fn=>{ticks.push(fn);return {unref(){}};}});
 vm.runInContext(readFileSync(join(root,'server.js'),'utf8'),context);
 const connect=()=>{const socket=new EventEmitter();Object.assign(socket,{readyState:1,bufferedAmount:0,messages:[],send(data){this.messages.push(JSON.parse(data));}});sockets.emit('connection',socket);return socket;};
 const send=(socket,data)=>socket.emit('message',JSON.stringify(data));
 const host=connect();send(host,{type:'create',name:'Host',startLineAngle:15});
 const room=vm.runInContext('[...rooms.values()][0]',context),guest=connect();send(guest,{type:'join',code:room.code,name:'Guest'});
 assert.equal(room.startLineAngle,15);
 assert.equal(guest.messages.findLast(m=>m.type==='room').startLineAngle,15);
 send(guest,{type:'windSettings',settings:room.windSettings,startLineAngle:-15});assert.equal(room.startLineAngle,15);
 send(host,{type:'start'});send(host,{type:'begin',raceId:room.raceId});
 assert.equal(room.race.startLineAngle,15);
 assert.equal(guest.messages.findLast(m=>m.type==='frames').startLineAngle,15);
 send(host,{type:'windSettings',settings:room.windSettings,startLineAngle:16});
 assert.equal(room.startLineAngle,15);assert.equal(host.messages.at(-1).type,'windSettingsError');
 send(host,{type:'windSettings',settings:room.windSettings,startLineAngle:-15});
 assert.equal(room.startLineAngle,-15);assert.equal(room.race.startLineAngle,15);
 assert.equal(guest.messages.findLast(m=>m.type==='room').activeStartLineAngle,15);
 send(host,{type:'restart',raceId:room.raceId});send(host,{type:'begin',raceId:room.raceId});
 assert.equal(room.race.startLineAngle,-15);
 send(host,{type:'windSettings',settings:room.windSettings,startLineAngleMode:'random'});
 assert.equal(room.startLineAngleMode,'random');assert.equal(room.race.startLineAngleMode,'manual');
 assert.equal(guest.messages.findLast(m=>m.type==='room').startLineAngleMode,'random');
 send(host,{type:'restart',raceId:room.raceId});send(host,{type:'begin',raceId:room.raceId});
 const chosen=room.race.startLineAngle;assert.equal(validateStartLineAngle(chosen),chosen);assert.ok(Math.abs(chosen)>=5);
 assert.equal(room.race.startLineAngleMode,'random');
 for(const socket of [host,guest])assert.equal(socket.messages.findLast(m=>m.type==='frames').startLineAngle,chosen);
 send(host,{type:'windSettings',settings:room.windSettings,startLineAngleMode:'invalid'});
 assert.equal(host.messages.at(-1).type,'windSettingsError');assert.equal(room.startLineAngleMode,'random');
 const invalid=connect();send(invalid,{type:'create',name:'Invalid',startLineAngle:1.5});
 assert.equal(invalid.messages.at(-1).type,'error');
});

test('A・Bのブイ外側の制限線は各ブイから水平に延び、最初のスタートまで有効',()=>{
 for(const format of ['A','B'])for(const angle of [-15,0,15])for(const side of [-1,1]){
  const {race,boat}=controlled(format,angle),line=race.startLine;
  const buoy=side<0?line.left:line.right;
  Object.assign(boat,{x:buoy.x+side*.04,y:buoy.y+.001,heading:0});
  const nearBoundary=race.prestartLineBoundary(boat);
  boat.x+=side*.02;
  // Camera clearance varies with fleet bounds; the boundary itself stays horizontal.
  near(race.prestartLineBoundary(boat),nearBoundary,.001);
  race.moveBoat(boat,0,.002,1,640,480);
  assert.equal(boat.started,false);assert.notEqual(boat.startAssist,null);
  near(boat.y,buoy.y);
  for(let i=0;i<200&&!boat.started;i++){
   race.moveBoat(boat,0,.01,.1,640,480);
   if(boat.x<line.left.x||boat.x>line.right.x)assert.ok(boat.y>=buoy.y-1e-10);
  }
  assert.ok(boat.started);assert.ok(boat.x>line.left.x&&boat.x<line.right.x);
 }
});

test('戦略モードはドラッグと前進で艇をスタートラインの縁まで寄せられる',()=>{
 const width=640,height=480,scale=.11*width/200;
 for(const format of ['A','B'])for(const angle of [-15,0,15])for(const side of [-1,1]){
  const race=createRace({seed:42,prestartWindDrift:false});
  const [boat,...others]=race.boats;
  others.forEach(other=>{other.absent=true;});
  race.prepare(height/width,{format,startLineAngle:angle,
   windSettings:{amplitude:0,period:20,irregularity:0,vector:{directionVariation:0,ouSigma:0,speedVariation:0}}});
  boat.side=side;
  race.advanceCountdown(.05);
  const line=race.startLine;
  function checkClearance(){
   const theta=boat.heading+angle*Math.PI/180;
   const center=(boat.x-.5)*width*line.sin+(boat.y-.87)*height*line.cos;
   const edge=Math.min(...artwork(side).map(([x,y])=>x*Math.sin(theta)+y*Math.cos(theta)));
   // The painted hull may touch the painted line, allowing for sail sampling error.
   near(center+(edge-.6)*scale,scale,2e-5);
  }
  assert.equal(race.placePrestartBoat(boat,.5,.7),true);
  checkClearance();
  boat.y+=.0003;
  assert.equal(race.prestart(boat,'upwind'),true);
  race.advanceCountdown(.3);
  checkClearance();
 }
});
