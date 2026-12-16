'use strict';
function readShelf(s={},safe=()=> ''){
 return {...defaults({width:['',10,100,100],height:['',1,50,10],x:['',0,100,50],
  y:['',0,100,null],opacity:['',0,100,100]},s),hidden:!!s?.hidden,img:safe(s?.img)}
}
const collectionModes=['grid','shelves','manual','display545'];
function collectionSettings(a,safe){
 const mode=collectionModes.includes(a.mode)?a.mode:a.manual?'manual':'grid';
 const shelves=Array.isArray(a.shelves)?a.shelves.slice(0,20).map(s=>readShelf(s,safe)):[];
 if(mode==='shelves'&&!shelves.length)shelves.push(readShelf());
 const settings=defaults({columns:['',1,20,5],rows:['',0,20,0],spacing:['',0,100,15],
  rowGap:['',0,100,15],padding:['',0,40,0],prizeSize:['',25,250,100]},a);
 settings.rows=Math.round(settings.rows);settings.columns=Math.round(settings.columns);
 if(a.rowGap==null)settings.rowGap=settings.spacing;
 return {...settings,closed:!!a.closed,mode,bottom:!!a.bottom,shelves,
  glass:{visible:a.glass?.visible!==false,img:safe(a.glass?.img)},
  preview:['empty','partial','full'].includes(a.preview)?a.preview:'full'}
}

// Measure actual ink, including rotation. Keep raster data outside game snapshots.
const prizeArt=new WeakMap();
let redrawPrizes=0;
function rewardArt(it,angle=0){
 const src=it.img||it.emoji||'🎁';
 let cache=prizeArt.get(it);
 if(cache?.src!==src){
  cache={src};prizeArt.set(it,cache);
  if(it.img){
   const image=cache.image=new Image();
   image.onload=()=>{
    if(!redrawPrizes)redrawPrizes=requestAnimationFrame(()=>{redrawPrizes=0;drawBag()})
   };
   image.src=src
  }
 }
 if(cache.angle===angle)return cache.art;
 const image=cache.image;
 if(image&&!image.naturalWidth)return null;
 const n=image?Math.min(it.reward?448:1024,Math.max(image.naturalWidth,image.naturalHeight)):160;
 const canvas=document.createElement('canvas'),side=Math.ceil(n*1.5)+4;
 canvas.width=canvas.height=side;
 const ctx=canvas.getContext('2d');
 ctx.translate(side/2,side/2);ctx.rotate(angle*Math.PI/180);
 if(image){
  const k=n/Math.max(image.naturalWidth,image.naturalHeight),w=image.naturalWidth*k,h=image.naturalHeight*k;
  ctx.drawImage(image,-w/2,-h/2,w,h)
 }else{
  ctx.font=n+'px "Segoe UI Emoji",sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText(src,0,0,n)
 }
 const pixels=ctx.getImageData(0,0,side,side).data;
 let l=side,t=side,r=0,b=0;
 for(let y=0;y<side;y++)for(let x=0;x<side;x++){
  if(!pixels[(y*side+x)*4+3])continue;
  l=Math.min(l,x);r=Math.max(r,x+1);t=Math.min(t,y);b=Math.max(b,y+1)
 }
 cache.angle=angle;
 if(r<=l)return cache.art=null;
 const art=document.createElement('canvas');
 art.width=r-l;art.height=b-t;
 art.getContext('2d').drawImage(canvas,-l,-t);
 return cache.art=art
}

// Fixed slots are numbered in collection order, from the floor upwards.
function displayLayout(p,list,W,H,include,order){
 if(order){
  const rank=new Map(order.map((it,i)=>[it,i]));
  list.sort((a,b)=>(rank.get(a.it)??Infinity)-(rank.get(b.it)??Infinity))
 }
 const counts=[5,4,5];
 // Preserve all prizes if a new round takes the game beyond 14.
 for(let i=14;i<list.length;i++)counts[(i-13)%3]++;
 const step=H/3,thickness=step*.045;
 const boards=p.glass.visible?[1,2].map(n=>({
  shelf:p.glass,width:W,center:W/2,base:n*step,thickness
 })):[];
 let start=0;
 counts.forEach((count,row)=>{
  const pitch=W/count,base=H-row*step;
  for(let col=0;col<count;col++){
   const i=start+col,entry=list[i];
   if(!entry||!include(entry.it,i,list.length))continue;
   const art=rewardArt(entry.it,entry.data.turn),ratio=art?art.width/art.height:1;
   const scale=Math.min(1,.95*p.prizeSize*entry.data.size/10000);
   const width=Math.min(pitch*.94,(step-thickness)*.96*ratio)*scale;
   const height=width/ratio;
   Object.assign(entry,{art,width,height,x:100*(col+.5)/count,y:100*(base-height/2)/H})
  }
  start+=count
 });
 return {list,boards,W,H,rows:3,cols:Math.max(...counts)}
}

function rewardLayout(include=()=>true,order=null){
 const p=game.look.basket,a=game.look.bag,list=[];
 game.rounds.forEach((round,r)=>round.items.forEach((it,i)=>{
  if(it.ok)list.push({it,data:it.reward??=rewardData(),label:'Раунд '+(r+1)+' · '+(i+1)+' · '+(it.name||it.emoji||'🎁')})
 }));
 // Use unscaled stage-width units. Basket zoom scales both the frame and its contents.
 const W=.28*a.w,H=.41*a.h*9/16,manual=p.mode==='manual',onShelf=p.mode==='shelves';
 if(p.mode==='display545')return displayLayout(p,list,W,H,include,order);
 const pad=manual?0:p.padding/100,w=W*(1-2*pad),h=H*(1-2*pad);
 const requested=Math.round(p.columns),needed=Math.ceil(list.length/requested)||1;
 const rows=onShelf?p.shelves.length||1:manual?needed:Math.max(needed,Math.round(p.rows));
 const cols=Math.max(requested,Math.ceil(list.length/rows)),step=h/rows;
 const boards=[];
 // Divide height between usable rows and explicit gaps, keeping the outer edges fixed.
 const rowHeight=h/(rows+(rows-1)*p.rowGap/100);
 const gap=rowHeight*p.rowGap/100;
 // Keep a minimum clear height above even the thickest shelves.
 const reserve=onShelf?p.shelves.map(s=>step*(.36+s.height/100)):[];
 let remaining=reserve.reduce((sum,v)=>sum+v,0);
 let floor=H*pad;
 for(let j=0;j<rows;j++){
  const shelf=onShelf?p.shelves[j]:null;
  const thickness=shelf?step*shelf.height/100:0;
  const width=shelf?w*shelf.width/100:w;
  const center=shelf?W*pad+clamp(w*shelf.x/100,width/2,w-width/2):W/2;
  // Reserve room for the rows below even when the user moves a shelf very low.
  const desired=shelf?.y!=null?H*shelf.y/100:H*pad+j*(rowHeight+gap)+rowHeight;
  remaining-=reserve[j]||0;
  const bottom=shelf?clamp(desired,floor+reserve[j],H*(1-pad)-remaining):desired;
  const top=floor+(j?Math.min(gap,(bottom-floor-thickness)*.55):0);
  boards.push({shelf,width,center,top,base:bottom-thickness,thickness});
  floor=bottom
 }
 const fit=Math.min(W/(cols+(cols-1)*p.spacing/100),H/(rows+(rows-1)*p.spacing/100));
 list.forEach((entry,i)=>{
  if(!include(entry.it,i,list.length))return;
  const d=entry.data,row=Math.floor(i/cols),count=Math.min(cols,list.length-row*cols);
  const board=boards[!manual&&p.bottom?rows-row-1:row];
  const cw=board.width/(cols+(cols-1)*p.spacing/100);
  const ch=board.base-board.top;
  const pitch=(manual?fit:cw)*(1+p.spacing/100);
  let x=board.center+(i%cols-(count-1)/2)*pitch;
  let y=(board.base+board.top)/2;
  if(manual){
   x=d.x==null?x:W*d.x/100;
   y=d.y==null?H/2+(row-(rows-1)/2)*pitch:H*d.y/100
  }
  const art=rewardArt(entry.it,d.turn),ratio=art?art.width/art.height:1;
  const size=(manual?Math.min(3.8,fit*.94):Math.min(cw,ch)*.85)*p.prizeSize*d.size/10000;
  const width=Math.min(size*Math.min(1,ratio),manual?W:cw,(manual?H:ch)*ratio);
  const height=width/ratio;
  if(onShelf)y=board.base-height/2;
  Object.assign(entry,{art,width,height,x:100*clamp(x,width/2,W-width/2)/W,y:100*clamp(y,height/2,H-height/2)/H})
 });
 return {list,boards: onShelf?boards:[],W,H,rows,cols}
}

function drawBag(){
 const p=game.look.basket,bag=$('bag'),preview=!endMode&&!play&&groupOf(focused)==='basket';
 const final=!!endMode,showAll=endMode==='preview';
 $('total').hidden=!p.closed||preview||final;
 $('total').textContent='× '+prizes.length;
 bag.classList.toggle('previewRewards',preview);
 bag.classList.toggle('manualRewards',preview&&p.mode==='manual');
 bag.replaceChildren();
 if(!preview&&!final&&p.closed)return;
 // Calculate slots from the complete list, but only decode art needed on screen.
 const won=new Set(prizes.map(it=>it.original));
 const {list,boards,W,H,rows,cols}=rewardLayout((it,i,count)=>{
  if(!preview)return showAll||won.has(it);
  return p.preview==='full'||(p.preview==='partial'&&i<Math.ceil(count/2))
 },preview||showAll?null:[...won]);
 const hint=$('rewardCapacity');
 if(hint)hint.textContent='Мест в ряду: '+cols+' · Рядов: '+rows+' · Призов: '+list.length+
  (cols>p.columns?' · Добавлены места на полочках':p.mode==='grid'&&p.rows&&p.rows<rows?' · Добавлены ряды для всех призов':'');
 const shelfY=$('shelfPosition');
 if(shelfY&&boards[selectedShelf]&&boards[selectedShelf].shelf?.y==null){
  const board=boards[selectedShelf];
  shelfY.value=Math.round(100*(board.base+board.thickness)/H);
  shelfY.previousElementSibling.value=shelfY.value+'%'
 }
 for(const {shelf,width,center,base,thickness} of boards){
  if(!shelf||shelf.hidden)continue;
  const el=document.createElement('div');el.className='rewardShelf';
  el.style.cssText='left:'+100*(center-width/2)/W+'%;top:'+100*base/H+'%;width:'+100*width/W+'%;height:'+100*thickness/H+'%;opacity:'+(shelf.opacity??100)/100;
  if(shelf===p.glass)el.classList.add('glassShelf');
  if(shelf.img){
   el.classList.add('customShelf');
   const art=rewardArt(shelf);
   if(art){
    if(art.isConnected){
     const copy=art.cloneNode();copy.getContext('2d').drawImage(art,0,0);el.append(copy)
    }else el.append(art)
   }
  }
  bag.append(el)
 }
 list.forEach(({it,data,label,x,y,width,height,art},i)=>{
  if(!art)return;
  const el=document.createElement('div');
  el.className='prize'+(preview&&it===selectedReward?' chosen':'');
  el.dataset.reward=i;el.title=label;el.append(art);
  el.style.cssText='left:'+x+'%;top:'+y+'%;width:'+100*width/W+'%;height:'+100*height/H+'%;z-index:'+data.layer;
  bag.append(el)
 })
}

let selectedShelf=0;
function shelfControls(panel,p,select,range,rebuild){
 const shelves=p.shelves;
 selectedShelf=clamp(selectedShelf,0,shelves.length-1);
 const shelf=shelves[selectedShelf];
 const count=shelves.length;
 select('Количество полочек',Array.from({length:20},(_,i)=>String(i+1)),count-1,i=>{
  while(shelves.length<=i)shelves.push(readShelf());
  shelves.length=i+1;rebuild()
 });
 select('Полочка сверху',shelves.map((s,i)=>'№ '+(i+1)+(s.hidden?' · скрыта':'')),selectedShelf,i=>{
  selectedShelf=i;rebuild()
 });
 const row=document.createElement('div');row.className='row';
 const file=document.createElement('label');file.className='filelabel';
 file.textContent=shelf.img?'Заменить изображение':'Загрузить полочку';
 const input=document.createElement('input');input.type='file';input.accept='image/png,image/webp,image/jpeg';
 input.onchange=async()=>{
  if(!input.files.length)return;
  try{
   const img=await readImage(input.files[0],1024);
   if(p!==game.look.basket||!shelves.includes(shelf))return;
   shelf.img=img;if(panel.isConnected&&focused)fields(focused);drawBag();changed()
  }catch(err){alert(err.message)}
 };
 file.append(input);row.append(file);panel.append(row);
 function button(text,action){
  const btn=document.createElement('button');btn.className='small';btn.textContent=text;
  btn.onclick=()=>{action();rebuild()};row.append(btn)
 }
 if(shelf.img)button('Стандартная полочка',()=>shelf.img='');
 button(shelf.hidden?'Показать':'Скрыть',()=>shelf.hidden=!shelf.hidden);
 button('Удалить полочку',()=>{
  shelves.splice(selectedShelf,1);
  if(!shelves.length)p.mode='grid'
 });
 range('Ширина полочки',shelf,'width',10,100);
 range('Высота полочки в ряду',shelf,'height',1,50);
 range('Центр по горизонтали',shelf,'x',0,100);
 range('Нижний край по вертикали',shelf,'y',0,100).id='shelfPosition';
 range('Непрозрачность полочки',shelf,'opacity',0,100);
 button('Выровнять полочки',()=>shelves.forEach(s=>{s.x=50;s.y=null}))
}

function rewardPanel(box){
 const panel=document.createElement('div');panel.className='rewardPanel';box.append(panel);
 const p=game.look.basket,list=rewardLayout(()=>false).list;
 const update=()=>{drawBag();changed()};
 const rebuild=()=>{fields(focused);update()};
 function select(title,options,index,change){
   const label=document.createElement('label');label.className='field';label.textContent=title;
   const input=document.createElement('select');
   options.forEach(text=>input.add(new Option(text)));
   input.selectedIndex=index;input.onchange=()=>change(input.selectedIndex);
   label.append(input);panel.append(label)
 }
 function range(title,obj,key,min,max,unit='%'){
   const label=document.createElement('label');label.className='field';label.textContent=title;
   const out=document.createElement('output'),input=document.createElement('input');
   input.type='range';input.min=min;input.max=max;input.value=Math.round(obj[key]??0);out.value=input.value+unit;
   input.oninput=()=>{obj[key]=+input.value;out.value=input.value+unit;update()};
   label.append(out,input);panel.append(label);return input
 }
 select('Предпросмотр коллекции',['Пустая коробочка','Частично заполненная коробочка','Полностью заполненная коробочка'],['empty','partial','full'].indexOf(p.preview),i=>{
  p.preview=['empty','partial','full'][i];update()
 });
 select('Расстановка',['Ровные ряды','На полочках','Ручная расстановка','Авторазмещение 5–4–5'],collectionModes.indexOf(p.mode),i=>{
  p.mode=collectionModes[i];
  if(p.mode==='shelves'&&!p.shelves.length){
   const count=Math.min(20,p.rows||Math.max(1,Math.ceil(list.length/p.columns)));
   p.shelves=Array.from({length:count},()=>readShelf())
  }
  rebuild()
 });
 range('Общий масштаб игрушек',p,'prizeSize',25,250);
 if(p.mode==='display545'){
  const info=document.createElement('p');info.className='muted';
  info.textContent='Снизу вверх: 5 на дне, 4 на первой полочке, 5 на второй. Призов: '+list.length+
   (list.length>14?' · Для дополнительных призов добавлены места.':'');
  const label=document.createElement('label');label.className='field';
  const visible=document.createElement('input');visible.type='checkbox';visible.checked=p.glass.visible;
  visible.onchange=()=>{p.glass.visible=visible.checked;update()};
  label.append(visible,' Показывать полочки');
  const row=document.createElement('div');row.className='row';
  const file=document.createElement('label');file.className='filelabel';
  file.textContent=p.glass.img?'Заменить PNG полочек':'Загрузить PNG полочек';
  const input=document.createElement('input');input.type='file';input.accept='image/png';
  input.onchange=async()=>{
   if(!input.files.length)return;
   try{
    const img=await readImage(input.files[0],1024);
    if(game.look.basket!==p)return;
    p.glass.img=img;p.glass.visible=true;
    if(panel.isConnected)rebuild();else update()
   }catch(err){alert(err.message)}
  };
  file.append(input);row.append(file);
  if(p.glass.img){
   const reset=document.createElement('button');reset.className='small';reset.textContent='Вернуть стеклянные полочки';
   reset.onclick=()=>{p.glass.img='';rebuild()};row.append(reset)
  }
  panel.append(info,label,row)
 }else if(p.mode!=='manual'){
  const hint=document.createElement('p');hint.id='rewardCapacity';hint.className='muted';panel.append(hint);
  if(p.mode==='grid')select('Количество рядов',['Автоматически',...Array.from({length:20},(_,i)=>String(i+1))],Math.round(p.rows),i=>{p.rows=i;update()});
  range('Игрушек в ряду',p,'columns',1,20,'');
  range('Промежуток по горизонтали',p,'spacing',0,100);
  range('Расстояние между рядами',p,'rowGap',0,100);
  range('Внутренние отступы',p,'padding',0,40);
  select('Заполнение',['Сверху вниз','Снизу вверх'],+p.bottom,i=>{p.bottom=!!i;update()});
  if(p.mode==='shelves')shelfControls(panel,p,select,range,rebuild)
 }
 if(!list.length){panel.append('Отметь верные ответы в раундах.');return}
 const index=Math.max(0,list.findIndex(e=>e.it===selectedReward)),entry=list[index],d=entry.data;
 selectedReward=entry.it;
 select('Выбранная игрушка',list.map(e=>e.label),index,i=>{selectedReward=list[i].it;rebuild()});
 range('Размер игрушки',d,'size',10,300);
 range('Поворот',d,'turn',-180,180,'°');
 const row=document.createElement('div');row.className='row';panel.append(row);
 function action(text,fn,disabled=false){
   const b=document.createElement('button');b.className='small';b.textContent=text;b.disabled=disabled;
   b.onclick=()=>{fn();rebuild()};row.append(b)
 }
 const order=list.slice().sort((a,b)=>a.data.layer-b.data.layer),at=order.indexOf(entry);
 function shift(delta){
   order.splice(at,1);order.splice(at+delta,0,entry);
   order.forEach((e,i)=>e.data.layer=i)
 }
 action('На слой назад',()=>shift(-1),at===0);
 action('На слой вперёд',()=>shift(1),at===list.length-1);
 action('Сбросить размер и положение',()=>Object.assign(d,{x:null,y:null,size:100,turn:0}));
 action('Сбросить все игрушки',()=>{p.prizeSize=100;list.forEach(e=>e.it.reward=rewardData())})
}
function beginRewardDrag(e){
 const el=e.target.closest('#bag.previewRewards .prize');
 if(!el||play||busy||gesture||e.button!==0)return false;
 e.preventDefault();
 const entry=rewardLayout((it,i)=>i===+el.dataset.reward).list[+el.dataset.reward];
 selectedReward=entry.it;fields(focused);drawBag();
 if(game.look.basket.mode!=='manual')return true;
 const bag=$('bag'),rect=bag.getBoundingClientRect();
 bag.setPointerCapture(e.pointerId);
 bag.onpointermove=ev=>{
   if(ev.pointerId!==e.pointerId||play||!bag.hasPointerCapture(e.pointerId))return;
   const dx=50*entry.width/(.28*game.look.bag.w),dy=50*entry.height/(.41*game.look.bag.h*9/16);
   entry.data.x=clamp(entry.x+100*(ev.clientX-e.clientX)/rect.width,dx,100-dx);
   entry.data.y=clamp(entry.y+100*(ev.clientY-e.clientY)/rect.height,dy,100-dy);
   drawBag();changed()
 };
 bag.onlostpointercapture=()=>bag.onpointermove=null;
 return true
}

// Keep the final controls together and clear of the collection. Never edit saved positions.
function clearCollection(layer,buttonBox){
 const stage=stageEl.getBoundingClientRect(),bag=$('bag').getBoundingClientRect();
 const parts=[...layer.children,$('again')].map(el=>el.getBoundingClientRect()).filter(r=>r.width&&r.height);
 if(!parts.length||!stage.width)return;
 const margin=stage.width*.006;
 const fits=({x,y})=>parts.every(r=>
  r.left+x>=stage.left-1&&r.right+x<=stage.right+1&&r.top+y>=stage.top-1&&r.bottom+y<=stage.bottom+1&&
  (r.right+x<=bag.left-margin||r.left+x>=bag.right+margin||r.bottom+y<=bag.top-margin||r.top+y>=bag.bottom+margin));
 if(fits({x:0,y:0}))return;
 const options=parts.flatMap(r=>[
  {x:0,y:bag.top-margin-r.bottom},{x:0,y:bag.bottom+margin-r.top},
  {x:bag.left-margin-r.right,y:0},{x:bag.right+margin-r.left,y:0}
 ]);
 const shift=options.filter(fits).sort((a,b)=>Math.hypot(a.x,a.y)-Math.hypot(b.x,b.y))[0];
 if(shift)layer.style.translate=buttonBox.style.translate=100*shift.x/stage.width+'cqw '+100*shift.y/stage.width+'cqw'
}
