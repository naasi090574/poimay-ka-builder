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
let version='2026-12-19T12:00:00Z';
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
  selected=0;beginEditHistory(currentId);editor();start(0);
  // Old games remain unchanged; enable and customize contact shadows using the actual controls.
  if(game.toyShadow.enabled)throw Error('Legacy game unexpectedly enabled shadows');
  const originalGeometry=JSON.stringify(game.rounds[0].items);
  $('toyShadowEnabled').click();
  const strength=$('toyShadowFields').querySelector('[data-field="strength"]');
  strength.value=41;strength.dispatchEvent(new Event('input',{bubbles:true}));
  const size=$('toyShadowFields').querySelector('[data-field="size"]');
  size.value=112;size.dispatchEvent(new Event('input',{bubbles:true}));
  const soft=$('toyShadowFields').querySelector('[data-field="softness"]');
  soft.value=78;soft.dispatchEvent(new Event('input',{bubbles:true}));
  async function checkShadows(){
   const until=Date.now()+5000;
   while([...$('toyShadows').children].some(el=>el.hidden)&&Date.now()<until)
    await new Promise(resolve=>setTimeout(resolve,30));
   const shadows=[...$('toyShadows').children];
   if(shadows.length!==items.length||shadows.some(el=>el.hidden))throw Error('Missing contact shadows');
   const box=$('toys').getBoundingClientRect();
   const bounds=await Promise.all(items.map(it=>toyVisualBounds(it,box)));
   shadows.forEach((s,i)=>{
    const p=layout(items[i]),m=bounds[i];
    if(Math.abs(parseFloat(s.style.top)-(p.y+m.bottom))>.1)throw Error('Shadow is not at the opaque bottom');
    if(Math.abs(parseFloat(s.style.width)-(m.right-m.left)*1.12)>.1)throw Error('Shadow size does not match visible width');
    if(s.style.opacity!=='0.41'||getComputedStyle(s).pointerEvents!=='none')throw Error('Wrong shadow opacity or pointer events');
   })
  }
  await checkShadows();
  if(JSON.stringify(game.rounds[0].items)!==originalGeometry)throw Error('Shadows changed toy geometry');
  $('toyShadowEnabled').click();
  if([...$('toyShadows').children].some(el=>!el.hidden))throw Error('Shadow toggle failed');
  $('undoEdit').click();
  if(!game.toyShadow.enabled||!$('toyShadowEnabled').checked)throw Error('Shadow undo failed');
  await checkShadows();
  $('redoEdit').click();
  if(game.toyShadow.enabled||!Array.from($('toyShadows').children).every(el=>el.hidden))throw Error('Shadow redo failed');
  $('toyShadowEnabled').click();
  await checkShadows();
  // Captured toys leave no stray shadow.
  found.add(0);drawToys();
  if($('toyShadows').querySelector('[data-shadow="0"]'))throw Error('Captured toy left a shadow');
  start(0);
  await checkShadows();
  const originalSizes=items.map(it=>it.scale);
  const initial=JSON.stringify(game.rounds[0].items);
  await arrangeToys();
  if(items.some((it,i)=>it.scale<originalSizes[i]))throw Error('Arrangement shrunk a toy');
  const arranged=JSON.stringify(game.rounds[0].items);
  if(arranged===initial)throw Error('Arrangement did not improve the test layout');
  await save();
  if($('undoEdit').disabled)throw Error('Undo not available after saving');
  $('undoEdit').click();
  if(JSON.stringify(game.rounds[0].items)!==initial)throw Error('Undo did not restore original toy positions and sizes');
  if($('redoEdit').disabled)throw Error('Redo not available');
  $('redoEdit').click();
  if(JSON.stringify(game.rounds[0].items)!==arranged)throw Error('Redo did not restore arrangement');
  // A second independent action must be a separate undo step.
  const title=game.title;
  game.title='Проверка отмены текста';changed();
  $('undoEdit').click();
  if(game.title!==title||JSON.stringify(game.rounds[0].items)!==arranged)throw Error('Undo text changed the arrangement');
  $('redoEdit').click();
  if(game.title!=='Проверка отмены текста')throw Error('Redo text failed');
  $('undoEdit').click();
  // New edits clear the redo branch.
  const source=game.rounds[0].items[0].img;
  game.rounds[0].items[0].img=graphic(70,180,160,0);changed();
  if(!$('redoEdit').disabled)throw Error('Redo was not cleared after a new edit');
  $('undoEdit').click();
  if(game.rounds[0].items[0].img!==source)throw Error('Undo did not restore toy artwork');
  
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
  const complete=pack();
  game=validate({...game,rounds:[{task:'Три игрушки',items:[
   {name:'Лодка',img:graphic(1,230,130,0),ok:true,scale:119,x:15,y:78},
   {name:'Мыло',img:graphic(2,220,140,8),ok:false,scale:119,x:42,y:78},
   {name:'Стул',img:graphic(3,120,240,-10),ok:false,scale:130,x:72,y:74}
  ]}]});
  selected=0;beginEditHistory(currentId);editor();start(0);
  const original3=items.map(it=>it.scale);
  await arrangeToys();
  if(items.some((it,i)=>it.scale<original3[i]))throw Error('The three-toy layout shrunk an existing toy');
  const dims=await Promise.all(items.map(it=>toyVisualBounds(it,$('toys').getBoundingClientRect())));
  const bottom3=items.map((it,i)=>layout(it).y+dims[i].bottom);
  if(Math.max(...bottom3)-Math.min(...bottom3)>.6)throw Error('Three-toy layout not aligned: '+bottom3);
  return {game:complete,bottoms,x,scale,before,after}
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
 assert.deepEqual(await frame.evaluate(()=>game.toyShadow),{enabled:true,strength:41,size:112,softness:78});
 assert.equal(await frame.evaluate(()=>game.rounds.every(r=>r.items.every(i=>i.img.startsWith('blob:')))),true);
 assert(requests.some(url=>url.endsWith(bundle.tail+'.bin')));
 const count=requests.length;
 await context.setOffline(true);
 for(let i=0;i<12;i++){
  const result=await frame.evaluate(async i=>{
   if(i)await nextRound(token);
   const images=Array.from(document.querySelectorAll('#toys img'));
   await Promise.all(images.map(im=>im.decode()));
   const deadline=Date.now()+5000;
   while([...$('toyShadows').children].some(el=>el.hidden)&&Date.now()<deadline)
    await new Promise(resolve=>setTimeout(resolve,30));
   const shadows=[...$('toyShadows').children];
   if(shadows.length!==images.length||shadows.some(el=>el.hidden||el.style.opacity!=='0.41'))
    throw Error('Published shadows missing: '+JSON.stringify({settings:game.toyShadow,box:$('toys').getBoundingClientRect().toJSON(),toys:[...$('toys').children].map(el=>({id:el.dataset.toy,style:el.style.cssText})),shadows:shadows.map(el=>({id:el.dataset.shadow,hidden:el.hidden,key:el.measureKey,measure:el.measure,error:el.dataset.measureError,style:el.style.cssText}))}));
   return {idx,images:images.length,visible:images.every(im=>im.naturalWidth>0),message:$('loadStatus').hidden,shadows:shadows.length===images.length&&shadows.every(el=>!el.hidden&&el.style.opacity==='0.41')}
  },i);
  assert.deepEqual(result,{idx:i,images:4,visible:true,message:true,shadows:true});
 }
 assert.equal(requests.filter(u=>/^https?:/.test(u)).length,requests.slice(0,count).filter(u=>/^https?:/.test(u)).length);
 assert.deepEqual(errors,[]);
 await context.setOffline(false);
 const stable=player.url();
 const embed=await editor.evaluate(id=>geniallyCode(id),id);
 const status=v=>editor.evaluate(([id,v])=>staticReleaseStatus(id,Date.parse(v)),[id,v]);
 assert.equal(await status(version),'ready');
 const imageBytes=f=>f.evaluate(async()=>Array.from(new Uint8Array(await (await fetch(game.rounds[0].items[0].img)).arrayBuffer())));
 const prior=await imageBytes(frame);
 const slot=JSON.parse(json).rounds[0].items[0].img.pkAsset;
 assets[slot]=assets[JSON.parse(json).rounds[1].items[1].img.pkAsset];
 const nextVersion='2026-12-19T13:00:00Z';
 assert.equal(await status(nextVersion),'older');
 version=nextVersion;
 bundle=pack(JSON.stringify({data:json,assets}),version);
 assert.deepEqual(await imageBytes(frame),prior);
 await player.reload();
 await player.waitForFunction(()=>document.body.classList.contains('ready'));
 const updated=player.frames().find(f=>f.url().includes('play.html'));
 const after=await imageBytes(updated);
 assert.notDeepEqual(after,prior);
 assert.deepEqual(after,Array.from(Buffer.from(assets[slot].split(',')[1],'base64')));
 assert.equal(player.url(),stable);
 assert.equal(await editor.evaluate(id=>geniallyCode(id),id),embed);
 assert.equal(await status(version),'ready');
 assert.deepEqual(await updated.evaluate(()=>game.toyShadow),data.game.toyShadow);
 assert.deepEqual(errors,[]);
});
