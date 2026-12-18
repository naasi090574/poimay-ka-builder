// Run with Node, playwright-core and Edge. No real account or network calls.
const {chromium}=require('playwright-core')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
;(async()=>{
 const browser=await chromium.launch({channel:'msedge'})
 try{
  const page=await browser.newPage()
  page.on('pageerror',console.error)
  await page.route(/^https?:/,r=>r.abort())
  await page.addInitScript(()=>{
   localStorage.setItem('poimay:nhruzmshflvowjrnfbvo:auth',JSON.stringify({user:{id:'test',email:'test'},access_token:'test',expires_at:1e11}))
   window.rows=new Map()
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copied=text}})
   window.mode='hang'
   window.confirm=()=>true
   window.fetch=async(url,{method,body})=>{
    if(mode==='hang')await new Promise(ok=>window.release=ok)
    if(mode==='offline')throw Error('offline')
    const params=new URL(url).searchParams,id=params.get('id')?.slice(3)
    const result=(v,status=200)=>new Response(JSON.stringify(v),{status})
    if(url.includes('/pk_releases?')){
     if(method==='GET')return result([{snapshot:rows.get(id).snapshot}])
     const item=JSON.parse(body),target=rows.get(item.id||id)
     target.pk_releases={published_at:item.published_at};target.snapshot=item.snapshot
     return result([{id:item.id||id}])
    }
    if(!url.includes('/pk_games?'))throw Error('unexpected request')
    if(method==='GET')return result(id?[rows.get(id)].filter(Boolean):[...rows.values()])
    const data=JSON.parse(body)
    if(method==='POST'&&rows.has(data.id))return result({},409)
    if(method==='PATCH'&&rows.get(id)?.revision!==params.get('revision').slice(3))return result([])
    rows.set(data.id||id,{...rows.get(id),...data})
    if(mode==='lost'){mode='ok';throw Error('lost')}
    return result([{id:data.id||id}])
   }
  })
  await page.goto(pathToFileURL(path.join(__dirname,'index.html')).href)
  await page.waitForFunction(()=>window.release&&!document.body.inert,null,{timeout:5000})
  await page.evaluate(async()=>{
   const check=(v,m)=>{if(!v)throw Error(m)}
   for(let i=0;i<3;i++){
    await newGame()
    game.title='game '+i;game.speed=1.5;game.bg='data:image/png;base64,'+'A'.repeat(800)
    check(await save(),'save')
   }
   await showGames()
   check($('games').open&&$('gameList').children.length===3,'local list')
   await duplicateGame(await read(metaKey(currentId)))
   check($('gameList').children.length===4,'duplicate')
   window.mode='offline';release()
   await cloud.sync().catch(()=>{})
   check(!rows.size,'offline')
  })
  await page.reload()
  await page.waitForFunction(()=>window.release&&!document.body.inert,null,{timeout:5000})
  await page.evaluate(async()=>{
   const check=(v,m)=>{if(!v)throw Error(m)}
   const games=(await catalog()).filter(g=>!g.starter)
   check(games.length===4&&game.speed===1.5&&game.bg.length>800,'persistence')
   window.mode='lost';release()
   await cloud.sync()
   check(rows.size===4,'upload')
   for(const g of games)check(JSON.parse(rows.get(g.id).resources)[0]===game.bg,'images')
   const id=currentId,row=rows.get(id)
   row.pk_releases={published_at:new Date().toISOString()}
   game.title='first';await save();window.mode='lost'
   await cloud.sync().catch(()=>{})
   game.title='second';await save();await cloud.sync()
   check(JSON.parse(row.payload).data.title!=='second'&&JSON.parse(rows.get(id).payload).data.title==='second','lost ack')
   const remote=rows.get(id)
   remote.revision=crypto.randomUUID()
   game.title='local';await save();await cloud.sync()
   const info=await read(metaKey(id))
   check(info.conflict===remote.revision&&info.published&&JSON.parse(remote.payload).data.title==='second'&&(await read(dataKey(id))).title==='local','conflict')
   window.mode='offline'
   await showGames()
   const card=document.querySelector('.gameCard.current')
   const click=label=>[...card.querySelectorAll('button')].find(b=>b.textContent===label).click()
   click('Копировать код для Genially');await Promise.resolve()
   check(window.copied===geniallyCode(id),'offline embed')
   click('Копировать ссылку');await Promise.resolve()
   check(window.copied===publications.url(id),'offline link')
   await cloud.resolve(info,true).catch(()=>{})
   check((await read(metaKey(id))).conflict===remote.revision&&JSON.parse(remote.payload).data.title==='second','offline conflict')
   window.mode='ok'
   await cloud.resolve(info,true)
   check([...rows.values()].some(r=>r.id!==id&&JSON.parse(r.payload).data.title==='second'),'cloud backup')
   await cloud.sync()
   check(JSON.parse(rows.get(id).payload).data.title==='local'&&(await read(metaKey(id))).published,'resolve local')
   rows.get(id).revision=crypto.randomUUID()
   game.title='other';await save();await cloud.sync()
   rows.get(id).revision=crypto.randomUUID()
   let rejected=false
   try{await cloud.resolve(await read(metaKey(id)),false)}catch{rejected=true}
   check(rejected&&game.title==='other','stale choice')
   await cloud.sync()
   await cloud.resolve(await read(metaKey(id)),false)
   check(game.title==='local','resolve remote')
   check([...rows.values()].some(r=>r.id!==id&&JSON.parse(r.payload).data.title==='other'),'local backup')
   const guest={...record('guest'),owner:null},foreign={...record('foreign'),owner:'other'}
   await write(store=>{insert(store,guest,pack(),false);insert(store,foreign,pack(),false)})
   await renderGames()
   const ids=[...document.querySelectorAll('.gameCard')].map(c=>c.dataset.id)
   check(ids.includes(guest.id)&&!ids.includes(foreign.id)&&new Set(ids).size===ids.length,'scope')
   window.copied=null
  })
  await page.getByText('Опубликовать и получить код',{exact:true}).first().click()
  await page.waitForFunction(()=>window.copied?.includes('<iframe'),null,{timeout:5000})
  await page.evaluate(async()=>{
   const published=[...rows.values()].find(r=>r.snapshot)
   if(!published||window.copied!==geniallyCode(published.id))throw Error('publish and copy')
   const data=await cloud.publicGame(published.id)
   if(data.speed!==1.5||!data.bg)throw Error('published assets')
  })
  await page.click('#newGame')
  await page.fill('#libraryName','   ')
  await page.click('#confirmName')
  if(!await page.isVisible('#gameNaming'))throw Error('empty name')
  const count=await page.locator('.gameCard').count()
  await page.click('#cancelName')
  if(await page.locator('.gameCard').count()!==count)throw Error('cancel')
  await page.click('#newGame')
  await page.fill('#libraryName','Подарки — Р')
  await page.press('#libraryName','Enter')
  await page.waitForFunction(()=>!document.querySelector('#games').open,null,{timeout:3000})
  const original=await page.evaluate(()=>[currentId,game.title])
  await page.click('#myGames')
  await page.locator('.gameCard.current').getByText('Дублировать').click()
  await page.fill('#libraryName','Подарки — Л')
  await page.click('#confirmName')
  await page.waitForFunction(()=>document.querySelector('.gameName').value==='Подарки — Л',null,{timeout:3000})
  await page.evaluate(async ([id,title])=>{
   const copy=(await catalog()).find(g=>g.title==='Подарки — Л')
   if(!copy||copy.id===id||(await read(metaKey(id))).title!=='Подарки — Р'||(await read(dataKey(copy.id))).title!==title||game.title!==title)throw Error('naming')
  },original)
  console.log('PASS')
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
