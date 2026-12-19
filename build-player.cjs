// Run node build-player.cjs after changing the game engine. No build dependencies.
const fs=require('node:fs');
const read=name=>fs.readFileSync(name,'utf8').replace(/\r\n/g,'\n');
const html=read('index.html'),grip=read('gripper.js'),bag=read('collection.js');
function section(start,end,src=html){
 const a=src.indexOf(start),b=end?src.indexOf(end,a+start.length):src.length;
 if(a<0||b<0)throw Error('Missing engine boundary: '+start+' / '+end);
 return src.slice(a,b)
}
const runtime=[
 "const viewing=true;",
 section('const rigOrder','function moveRigLayer',grip),
 section('// The claw', 'function addRigNumbers',grip).replace('syncPartControls()',''),
 section('function readShelf','let selectedShelf',bag),section('function clearCollection',null,bag),
 section('const keys=[','function pack()'),
 section('const $=id=>','function status(s)').replace('play=false','play=true')
 .replace("let safeimg=v=>","let safeimg=v=>imageKeys.has(v)?v:"),
 section('function pic(it)','function field('),
 section('function shuffle(a)','function start(n=0)'),
 'function start(n=0){$("loadStatus").hidden=true;resetPreview(n)}',
 section('function resetPreview(n)','// Project opaque')
 .replace('restoreFonts();','').replace('editText(currentText)','renderText()')
 .replace('if(!play&&selected!==idx){selected=idx;editor()}','')
 .replace("if(focused){fields(focused);if(groupOf(focused)==='basket')drawBag()}",""),
 section('async function toyVisualBounds(', 'async function arrangeToys()'),
 section('function ordered()', "  $('pick').innerHTML"),
 '  syncTools()\n}\nfunction syncTools(){for(const el of $(\'toys\').children)paint(el,+el.dataset.toy)}',
 section("let focused=''","function guide()").replace('guide();renderText();keyAlign.sync()','renderText()'),
 section('function setupObjects()', ' for(const x of [-1,1])'),'}\nsetupObjects();',
 section('function homeScreen()', 'function sliders(').replace("if(!play){selectObject('home');return}",''),
 section('function artStyle(', 'function artMode()'),
 section('function drawDecor(', 'function renderSet()'),
 "function renderSet(){const list=setForRound();drawDecor(list);list.forEach((a,i)=>artStyle($('decor').children[i],a,i))}",
 section('let freeX=null;', " $('railMode').value"),
 section(" const custom=a.mode==='image'",'function updateRail('),
 section('function travelTime()', 'function buttons()').replace("showFields('rigFields',r);",'').replace('syncRigNumbers();','').replace(/ *\$\('limits'\).*\n/,''),
 'function buttons(){syncTools();renderText();',
 section("  $('left').disabled=busy","function resetPosition()"),
 section('const rigObserver=',"$('resetRig').onclick"),
 section('function tone(freq=',"$('mode').onclick").replace('appearance();changed()','appearance()')
 .replace('idx++;loadRound()', 'await nextRound(t)'),
 section("document.addEventListener('keydown',e=>{if($('games')",'function fontCards()')
 .replace("$('games').open||$('account').open||",'').replace(/if\(!play&&\(\$\('tools'\).*?return;/,''),
 section('async function installFont(', 'async function loadLibrary()').replace('if(persist)await storeFont(id,f);',''),
 section("let currentText='task'",'function syncEnding()'),
 section('function placeAgain()', 'function previewEnding()').replace('buttons();syncEnding()','buttons()'),
 section('function textValue(id)','const textProp=').replace("$('typePanel').open&&!play&&!busy",'false'),
 'new ResizeObserver(()=>renderText()).observe(stageEl);',
 section('function playerError(', 'async function loadPlayer()',read('games.js'))
 .replace('await Promise.all([...images.values()].map(img=>img.decode()));',
 'await Promise.all([...images.values()].map(img=>img.decode()));\n await Promise.all([...$(\'toyShadows\').children].map(el=>el.pending));'),
 read('stream.js')
].join('\n');
new Function(runtime);
const css=section('<style>','body:not(.playmode){')+section('html.viewer,.viewer body','.viewer #viewerMessage{');
const stage=section('<div id="stageShell">','<div class="previewFooter">');
const out=`<!doctype html><html class="viewer" lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Поймай-ка!</title>
${css}
#loadStatus{position:fixed;inset:0;z-index:99999;place-items:center;color:#24354a;text-shadow:0 0 4px white,0 0 8px white;padding:2rem;text-align:center}
#loadStatus:not([hidden]){display:grid}
#loadStatus button{background:white;color:#24354a;padding:1rem}
</style></head><body class="playmode">${stage}
<div id="loadStatus" role="status" hidden></div>
<script>
'use strict';
${runtime}
</script></body></html>\n`;
fs.writeFileSync('play.html',out);
