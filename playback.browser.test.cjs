'use strict';
// Local end-to-end regression. Requires Playwright and a Chromium installation.
// Run: node build-player.cjs && node --test playback.browser.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const {chromium}=require('playwright');
const {pack}=require('./mirror.cjs');
const id='11111111-2222-4333-8444-555555555555';
const version='2026-12-19T12:00:00Z';
test('arrange the real editor, start 12 rounds with Supabase blocked, finish navigation offline', {timeout:90000},async t=>{
 let bundle;
 const server=http.createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path.includes('/published/')){
   if(!bundle){res.writeHead(404).end();return}
   if(path.endsWith('/start.bin')){res.end(bundle.start);return}
   if(path.endsWith('/'+bundle.tail+'.bin')){res.end(bundle.rest);return}
   if(path.endsWith('/ready.json')){res.end(JSON.stringify({version,startBytes:bundle.start.length,tailBytes:bundle.rest.length,tail:bundle.tail}));return}
   res.writeHead(404).end();return
  }
  const file=path==='/'?'index.html':path.slice(1);
  if(!/^[a-zA-Z0-9.-]+$/.test(file)||!fs.existsSync(file)){res.writeHead(404).end();return}
  res.setHeader('content-type',file.endsWith('.html')?'text/html; charset=utf-8':'application/javascript; charset=utf-8');
  res.end(fs.readFileSync(file))
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
 t.after(()=>browser.close());
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 await context.route('**/*.supabase.co/**',route=>route.abort('internetdisconnected'));
 const root='http://127.0.0.1:'+server.address().port+'/';
 const editor=await context.newPage();
 const errors=[];editor.on('pageerror',err=>errors.push(err.message));
 await editor.goto(root);
 await editor.waitForFunction(()=>!document.body.inert&&!!currentId);
 const data=await editor.evaluate(async()=>{
  function graphic(i,w,h,pad){
   const c=document.createElement('canvas');c.width=300;c.height=300;
   const ctx=c.getContext('2d');ctx.fillStyle='hsl('+i*23+' 80% 50%)';
   ctx.fillRect((300-w)/2+pad,(300-h)/2,w,h);
   return c.toDataURL('image/png')
  }
  const rounds=Array.from({length:12},(_,i)=>({task:'Раунд '+(i+1),letter:'Л',pos:'start',items:[
   {name:'Лодка',img:graphic(i*4,160,100,0),ok:true,scale:90,x:15,y:78},
   {name:'Лампа',img:graphic(i*4+1,60,230,8),ok:false,scale:140,x:33,y:62},
   {name:'Лук',img:graphic(i*4+2,130,130,-20),ok:false,scale:70,x:55,y:80},
   {name:'Лотос',img:graphic(i*4+3,210,180,4),ok:false,scale:110,x:75,y:70}
  ]}));
  game=validate({...game,title:'Тест двенадцати раундов',sound:false,shuffle:false,rounds});
  selected=0;editor();start(0);
  await arrangeToys();
  const box=$('toys').getBoundingClientRect();
  const measures=await Promise.all(items.map(it=>toyVisualBounds(it,box)));
  const bottoms=items.map((it,i)=>layout(it).y+measures[i].bottom);
  const x=items.map(it=>layout(it).x);
  const scale=items.map(it=>it.scale);
  // Compare saved editor coordinates with manual, non-shuffled gameplay.
  const before=JSON.stringify(items.map(it=>[it.x,it.y,it.scale,it.angle]));
  play=true;start(0);
  const after=JSON.stringify(items.map(it=>[it.x,it.y,it.scale,it.angle]));
  // The optional shuffle cannot change y, size or angle.
  game.shuffle=true;const original=items.map(it=>[it.y,it.scale,it.angle]);
  for(let i=0;i<20;i++){start(0);if(JSON.stringify(original)!==JSON.stringify(items.map(it=>[it.y,it.scale,it.angle])))throw Error('Shuffle changed vertical geometry')}
  play=false;game.shuffle=false;start(0);
  return {game:pack(),bottoms,x,scale,before,after}
 });
 assert(Math.max(...data.bottoms)-Math.min(...data.bottoms)<.6,JSON.stringify(data.bottoms));
 assert(data.x.every((v,i)=>!i||v>data.x[i-1]+10));
 assert.equal(data.before,data.after);
 assert.equal(new Set(data.scale).size>1,true);
 assert.deepEqual(errors,[]);
 const assets=[],lookup=new Map();
 const json=JSON.stringify(data.game,(_,v)=>{
  if(typeof v!=='string'||!/^data:(image|font)\//.test(v))return v;
  if(!lookup.has(v)){lookup.set(v,assets.length);assets.push(v)}
  return {pkAsset:lookup.get(v)}
 });
 bundle=pack(JSON.stringify({data:json,assets}),version);
 assert(bundle.rest.length>0);
 const player=await context.newPage();
 player.on('pageerror',err=>errors.push(err.message));
 const requests=[];
 player.on('request',req=>requests.push(req.url()));
 await player.goto(root+'player.html?game='+id);
 await player.waitForFunction(()=>document.body.classList.contains('ready'),{timeout:30000});
 const frame=player.frames().find(f=>f.url().includes('play.html'));
 assert(frame);
 assert.equal(await frame.evaluate(()=>game.rounds.length),12);
 assert.equal(await frame.evaluate(()=>game.rounds.every(r=>r.items.every(i=>i.img.startsWith('blob:')))),true);
 assert(requests.some(url=>url.endsWith(bundle.tail+'.bin')));
 const count=requests.length;
 await context.setOffline(true);
 for(let i=0;i<12;i++){
  const result=await frame.evaluate(async i=>{
   if(i)await nextRound(token);
   const images=Array.from(document.querySelectorAll('#toys img'));
   await Promise.all(images.map(im=>im.decode()));
   return {idx,images:images.length,visible:images.every(im=>im.naturalWidth>0),message:$('loadStatus').hidden}
  },i);
  assert.deepEqual(result,{idx:i,images:4,visible:true,message:true});
 }
 assert.equal(requests.filter(u=>/^https?:/.test(u)).length,requests.slice(0,count).filter(u=>/^https?:/.test(u)).length);
 assert.deepEqual(errors,[]);
});
