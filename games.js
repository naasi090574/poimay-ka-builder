'use strict';
// Reuse the existing store without upgrading or rewriting the legacy draft and font entries.
let gameDB,currentId,writing=Promise.resolve(true),dirty=false;
const uid=()=>crypto.randomUUID();
const metaKey=id=>'game-meta:'+id, dataKey=id=>'game-data:'+id;
function read(key){
 return new Promise((resolve,reject)=>{
  const req=gameDB.transaction('files').objectStore('files').get(key);
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error)
 })
}
function write(apply){
 return new Promise((resolve,reject)=>{
  const tx=gameDB.transaction('files','readwrite');
  tx.oncomplete=()=>resolve(true);
  tx.onabort=()=>reject(tx.error||Error('Не удалось записать игру.'));
  try{apply(tx.objectStore('files'))}catch(err){tx.abort();reject(err)}
 })
}
async function catalog(){
 return (await allGames()).filter(g=>(g.owner||null)===cloud.owner())
}
function allGames(){
 return new Promise((resolve,reject)=>{
  const req=gameDB.transaction('files').objectStore('files').getAll(IDBKeyRange.bound(metaKey(''),metaKey('~')));
  req.onsuccess=()=>resolve(req.result.sort((a,b)=>b.modified-a.modified));
  req.onerror=()=>reject(req.error)
 })
}
function record(title,source={}){
 const now=Date.now();
 return {id:uid(),owner:cloud.owner(),revision:uid(),title:title||'Новая игра',comment:source.comment||'',cover:source.cover||'',created:now,modified:now}
}
function insert(store,info,data,active){
 store.add(info,metaKey(info.id));store.add(data,dataKey(info.id));
 if(active)store.put(info.id,cloud.activeKey())
}
function patch(store,id,changes){
 const req=store.get(metaKey(id));
 req.onsuccess=()=>{
  if(!req.result){store.transaction.abort();return}
  store.put({...req.result,...changes,revision:uid(),starter:false,modified:Date.now()},metaKey(id))
 }
}
function notice(text){
 if($('games').open)$('gamesNotice').textContent=text;
 else status(text)
}
function runAction(action){
 return Promise.resolve().then(action).catch(err=>notice(err.name==='QuotaExceededError'?'Память браузера заполнена. Экспортируй игру в файл.':err.message||'Не удалось выполнить действие.'))
}
function save(){
 if(viewing)return Promise.resolve(true);
 clearTimeout(timer);timer=null;
 if(!currentId){status('Хранилище недоступно. Используй «Экспорт игры».');return Promise.resolve(false)}
 const id=currentId,snapshot=pack();
 dirty=true;
 const task=write(store=>{
  store.put(snapshot,dataKey(id));
  patch(store,id,{})
 });
 writing=task.then(()=>{
  if(id===currentId){dirty=false;saved();cloud.schedule()}
  return true
 },()=>{dirty=true;status('Игра не сохранена. Проверь память браузера или экспортируй игру.');return false});
 return writing
}
async function flush(){
 if(!await (timer||dirty?save():writing))throw Error('Сначала сохрани текущую игру. Если память заполнена, используй экспорт.')
}
async function initialize(){
 document.body.inert=true;
 try{
  if(viewing&&viewerParams.has('game')){await loadPlayer();return}
  gameDB=await draftDB();
  if(viewing){await loadPlayer();return}
  cloud.setup();
  if(cloud.owner())try{await cloud.sync()}catch(err){cloud.display('Локальные данные · '+err.message)}
  const entries=await catalog(),active=await read(cloud.activeKey());
  const games=entries.some(g=>!g.starter)?entries.filter(g=>!g.starter):entries;
  if(games.length){
   currentId=games.find(g=>g.id===active)?.id||games[0].id;
   game=validate(await read(dataKey(currentId)))
  }else{
   const marker=cloud.owner()||await read('legacy-checked')||(await allGames()).length?null:localStorage.getItem(draftKey);
   const legacy=marker===largeDraft?await read(draftKey):marker;
   if(legacy)game=validate(JSON.parse(legacy));
   const info=record(game.title);info.starter=!legacy;
   await write(store=>insert(store,info,pack(),true));
   currentId=info.id
  }
  await write(store=>store.put(true,'legacy-checked'));
  // Old preview copies are disposable. Published snapshots have a separate key.
  await write(store=>store.delete(IDBKeyRange.bound('preview:','preview:'+(Date.now()-86400000))));
  editor();start(0);loadLibrary()
 }catch(err){
  if(viewing)playerError($('viewerMessage'),viewerParams.has('game')?undefined:err.message);
  else{
   currentId=null;

   editor();start(0);status('Не удалось открыть библиотеку. Исходный черновик сохранён. Используй экспорт.')
  }
 }finally{document.body.inert=false}
}
function activate(id,value){
 currentId=id;game=value;selected=0;dirty=false;
 if($('games').open)$('games').close();
 editor();start(0);settingsPane.scrollTop=0;status('Игра открыта')
}
async function createGame(value){
 await flush();
 const info=record(value.title);
 await write(store=>insert(store,info,value,true));
 activate(info.id,value);cloud.schedule()
}
function blankGame(){
 const result=sample();result.title='Новая игра';result.rounds=result.rounds.slice(0,1);return result
}
function newGame(){return createGame(blankGame())}
async function editGame(id){
 await flush();
 const value=validate(await read(dataKey(id)));
 await write(store=>store.put(id,cloud.activeKey()));
 activate(id,value)
}
function playable(data){
 if(!data||data.rounds.some(r=>!r.items.some(it=>it.ok)))throw Error('Отметь хотя бы один верный ответ в каждом раунде.')
}
function playerURL(key,id){
 const url=new URL('player.html',location.href);url.searchParams.set(key,id);return url.href
}
async function previewGame(id){
 const tab=window.open('about:blank','_blank');
 if(!tab)throw Error('Разреши открытие новой вкладки для предпросмотра.');
 tab.opener=null;
 try{
  const snapshot=id===currentId?pack():await read(dataKey(id));
  playable(snapshot);
  const key=Date.now()+'-'+uid();
  await write(store=>store.put(snapshot,'preview:'+key));
  tab.location.replace(playerURL('preview',key))
 }catch(err){tab.close();throw err}
}
const publications={
 key:id=>'publication:'+id,
 url:id=>'https://naasi090574.github.io/poimay-ka-builder/player.html?game='+encodeURIComponent(id),
 load(id){return read(this.key(id))},
 publish:cloud.publish,remove:cloud.remove
};
function playerError(box,message='Не удалось загрузить игру. Проверьте подключение к интернету и попробуйте ещё раз.'){
 document.documentElement.classList.remove('loaded');
 const retry=document.createElement('button');
 retry.type='button';
 retry.textContent='Повторить попытку';
 retry.onclick=()=>location.reload();
 box.replaceChildren(message,retry);
 box.hidden=false;
 if(parent!==window)parent.postMessage({type:'poimay-error',message},location.origin==='null'?'*':location.origin)
}
async function prepareField(){
 const field=$('stage'),images=new Map();
 for(const img of field.querySelectorAll('img[src]')){
  if(img.getAttribute('src'))images.set(img.src,img)
 }
 // The stage, gripper, rails and captions also use CSS images.
 for(const el of [field,...field.querySelectorAll('[style]')]){
  for(const value of [el.style.backgroundImage,el.style.getPropertyValue('--picture')]){
   for(const [,url] of value.matchAll(/url\(["']?([^"')]+)["']?\)/g)){
    if(images.has(url))continue;
    const img=new Image();
    img.src=url;images.set(url,img)
   }
  }
 }
 await Promise.all([...images.values()].map(img=>img.decode()));
}
async function loadPlayer(){
 const preview=viewerParams.get('preview'),id=viewerParams.get('local');
 const data=viewerParams.has('game')?await cloud.publicGame(viewerParams.get('game')):preview&&/^\d{13}-[\da-f-]{36}$/.test(preview)?await read('preview:'+preview):
  id&&/^[\da-f-]{36}$/.test(id)?await publications.load(id):null;
 if(!data)throw Error(preview?'Предпросмотр недоступен. Открой его заново из редактора.':'Локальная игра недоступна. Открой ссылку в том же профиле браузера или проверь публикацию.');
 game=validate(data);playable(game);
 play=true;document.body.classList.add('playmode');
 document.title=game.title;
 await Promise.allSettled(Object.entries(game.type.fonts).map(([id,f])=>installFont(id,f,false)));
 editor();start(0);
 await prepareField();
 document.documentElement.classList.add('loaded');
 parent.postMessage({type:'poimay-ready',title:game.title},location.origin==='null'?'*':location.origin)
}
async function duplicateGame(info){
 const data=await read(dataKey(info.id)),copy=record(info.title+' — копия',info);
 await write(store=>insert(store,copy,data,false));
 cloud.schedule();await showGames();$('gameList').scrollTop=0
}
async function deleteGame(info){
 if(!confirm('Удалить игру «'+info.title+'» и её публикацию на всех устройствах?'))return;
 await cloud.erase(info);
 const remaining=(await catalog()).filter(g=>g.id!==info.id);
 const next=remaining[0]||record('Новая игра');
 const value=remaining.length?validate(await read(dataKey(next.id))):blankGame();
 await write(store=>{
  for(const key of [metaKey(info.id),dataKey(info.id),publications.key(info.id)])store.delete(key);
  if(!remaining.length)insert(store,next,value,true);
  else if(currentId===info.id)store.put(next.id,cloud.activeKey())
 });
 if(currentId===info.id)activate(next.id,value);
 if(!remaining.length)cloud.schedule();
 await showGames()
}
async function copyPublished(text){
 try{await navigator.clipboard.writeText(text);notice('Скопировано.')}
 catch{notice('Скопируй вручную · '+text)}
}
const formatDate=ms=>new Date(ms).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});
function gameCard(info){
 const id=info.id,card=document.createElement('article');
 card.className='gameCard'+(id===currentId?' current':'');
 card.innerHTML=`<div><div class="cover"></div><div class="row"><label class="filelabel">Обложка<input type="file" accept="image/png,image/jpeg,image/webp"></label><button class="small clearCover">Убрать</button></div></div>
 <div><label class="field">Название игры${id===currentId?' · открыта в редакторе':''}<input class="gameName" maxlength="120"></label>
 <label class="field">Комментарий<textarea rows="2" maxlength="2000"></textarea></label>
 <div class="muted dates"></div><div class="row actions"></div>
 <div class="publication"><div class="muted state"></div><div class="row sharing"></div></div></div>`;
 const find=selector=>card.querySelector(selector);
 const title=find('.gameName'),comment=find('textarea');
 title.value=info.title;comment.value=info.comment;
 function dates(){find('.dates').textContent='Создана '+formatDate(info.created)+' · Изменена '+formatDate(info.modified)}
 function cover(){
  const box=find('.cover');box.textContent='🎁';
  if(info.cover){const img=new Image();img.alt='Обложка';img.src=info.cover;box.replaceChildren(img)}
  find('.clearCover').hidden=!info.cover
 }
 dates();cover();
 function update(fields){
  Object.assign(info,fields,{modified:Date.now()});dates();
  return write(store=>patch(store,id,fields)).then(()=>cloud.schedule())
 }
 title.oninput=()=>runAction(()=>update({title:title.value.trim()||'Без названия'}));
 title.onblur=()=>title.value=info.title;
 comment.oninput=()=>runAction(()=>update({comment:comment.value}));
 const upload=find('input[type=file]');
 upload.onchange=()=>runAction(async()=>{
  if(!upload.files[0])return;
  const image=await readImage(upload.files[0],850);upload.value='';
  await update({cover:image});cover()
 });
 find('.clearCover').onclick=()=>runAction(async()=>{await update({cover:''});cover()});
 function button(group,text,fn,style=''){
  const b=document.createElement('button');b.className='small '+style;b.textContent=text;
  b.onclick=()=>runAction(async()=>{b.disabled=true;try{await fn()}finally{b.disabled=false}});
  find(group).append(b)
 }
 button('.actions','Редактировать',()=>editGame(id),'primary');
 button('.actions','Предпросмотр',()=>previewGame(id));
 button('.actions','Дублировать',()=>duplicateGame(info));
 button('.actions','Удалить',()=>deleteGame(info),'danger');
 const state=find('.state');
 if(!info.owner){
  state.textContent=info.published?'Архивная локальная версия доступна в этом браузере.':'Для публикации войди в личный кабинет.';
  if(info.published){
   button('.sharing','Открыть локальную версию',()=>window.open(playerURL('local',id),'_blank','noopener'));
   button('.sharing','Убрать локальную версию',async()=>{
    await write(store=>{store.delete(publications.key(id));patch(store,id,{published:null})});
    await showGames()
   })
  }
  button('.sharing','Опубликовать',()=>{$('games').close();cloud.account()});
  return card
 }
 if(info.conflict){
  state.textContent=info.conflict==='deleted'?'Удалена в облаке. Местная копия сохранена.':'Есть изменения на двух устройствах. Выбери версию или сначала дублируй местную.';
  button('.sharing','Оставить местную',()=>cloud.resolve(info,true));
  if(info.conflict!=='deleted')button('.sharing','Загрузить из облака',()=>cloud.resolve(info,false));
  return card
 }
 state.textContent=info.published?'Опубликована · '+formatDate(info.published)+' · ':'Не опубликована';
 button('.sharing',info.published?'Обновить публикацию':'Опубликовать',async()=>{
  await publications.publish(id);await showGames();notice('Опубликовано. Игра доступна всем, у кого есть ссылка.')
 });
 if(info.published){
  const url=publications.url(id),link=document.createElement('a');
  link.href=url;link.target='_blank';link.rel='noopener';link.textContent='Открыть игру';state.append(link);
  button('.sharing','Снять с публикации',async()=>{await publications.remove(id);await showGames()});
  button('.sharing','Копировать ссылку',()=>copyPublished(url));
  button('.sharing','Копировать код для Genially',()=>copyPublished(`<iframe title="Поймай-ка!" src="${url}" style="display:block;width:100%;height:auto;aspect-ratio:16/9;margin:0;padding:0;border:0;border-radius:0;box-shadow:none;background:transparent" allow="fullscreen" allowfullscreen></iframe>`))
 }
 return card
}
async function showGames(){
 await flush();
 let warning='';
 if(cloud.owner())try{await cloud.sync()}catch(err){warning='Локальная копия · '+err.message}
 $('storageHint').textContent=cloud.owner()?'Черновики видны только тебе. Изменения попадают в открытую игру по кнопке «Обновить публикацию».':'Игры хранятся в этом браузере. Войди в личный кабинет для синхронизации и публикации.';
 const list=$('gameList'),top=list.scrollTop,entries=(await catalog()).filter(g=>!g.starter||g.id===currentId);
 list.replaceChildren(...entries.map(gameCard));
 $('gamesNotice').textContent=warning;
 if(!$('games').open)$('games').showModal();
 list.scrollTop=top
}
$('preview').onclick=()=>runAction(()=>previewGame(currentId));
$('myGames').onclick=()=>runAction(showGames);
$('closeGames').onclick=()=>$('games').close();
$('newGame').onclick=()=>runAction(newGame);
$('games').addEventListener('keydown',e=>e.stopPropagation());
