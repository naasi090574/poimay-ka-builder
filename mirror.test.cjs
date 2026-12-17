'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {pack,main}=require('./mirror.cjs');
const id='11111111-2222-4333-8444-555555555555';
const snapshot=title=>JSON.stringify({
 data:JSON.stringify({title,owner_id:'private',draft:'private',rounds:[
  {items:[{img:{pkAsset:1}}]},{items:[{img:{pkAsset:0}},{img:{pkAsset:1}}]}
 ]}),
 assets:['later','first','private'].map(s=>'data:image/webp;base64,'+Buffer.from(s).toString('base64'))
});
test('preserves asset bytes and rejects sensitive text',()=>{
 const {start,rest}=pack(snapshot('game'),'v1');
 const size=start.readUInt32LE(0);
 assert.equal(start.slice(size+4).toString(),'first');
 assert.equal(rest.toString(),'later');
 assert(!start.includes('private'));
 assert.throws(()=>pack(snapshot('example@example.org'),'v2'));
});
test('publish, update, unchanged, withdraw, database unavailable',async t=>{
 const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'poimay-'));
 const previous=global.fetch;
 const env={...process.env};
 t.after(()=>{global.fetch=previous;process.env=env;fs.rmSync(dir,{recursive:true,force:true})});
 delete process.env.GITHUB_OUTPUT;
 process.env.GITHUB_EVENT_NAME='push';
 let rows=[{id,published_at:'2026-01-01T00:00:00Z'}],title='first version';
 global.fetch=async url=>{
  if(url.includes('revision.txt?'))return new Response(fs.readFileSync(dir+'/b/revision.txt'));
  const u=new URL(url);
  assert.equal(u.pathname,'/rest/v1/pk_releases');
  if(u.searchParams.has('id'))return Response.json([{...rows[0],snapshot:snapshot(title)}]);
  return Response.json(rows.slice(Number(u.searchParams.get('offset'))))
 };
 const path='/published/'+id+'/start.bin';
 await main(dir+'/a');assert(fs.readFileSync(dir+'/a'+path).includes(title));
 title='updated version';rows[0].published_at='2026-02-01T00:00:00Z';
 await main(dir+'/b');assert(fs.readFileSync(dir+'/b'+path).includes(title));
 process.env.GITHUB_EVENT_NAME='schedule';
 await main(dir+'/c');assert(!fs.existsSync(dir+'/c'));
 rows=[];await main(dir+'/d');assert(!fs.existsSync(dir+'/d'+path));
 assert(fs.existsSync(dir+'/d/player.html'));
 global.fetch=async()=>new Response('',{status:503});
 await assert.rejects(main(dir+'/e'));assert(!fs.existsSync(dir+'/e'))
});
