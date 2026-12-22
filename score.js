import {Player} from './sound.js';
import {typing,resetTyping,stepKeys,followCaret} from './typing.js?v=7';
import {parse,playTrace,plot,clock,lower} from './recording.js?v=5';
import {stats,periods,within,describe} from './stats.js';
const $=s=>document.querySelector(s);
const svg=(parent,kind,attrs,txt='')=>{
  const node=document.createElementNS('http://www.w3.org/2000/svg',kind);
  for(const [name,value] of Object.entries(attrs)) node.setAttribute(name,value);
  node.textContent=txt;
  parent.append(node);
  return node;
};
// Abstract frontispiece, independent of the protected measurements.
for(let i=0;i<26;i++){
  const p=137+5.8*i;
  svg($('#art'),'path',{d:`M4 118 C${p-74} 118 ${p-62} 14 ${p} 14 S${p+74} 118 416 118`,'stroke-width':.86,opacity:.25+i*.012});
}

const key=$('#key'),form=$('form'),chart=$('#chart'),person=$('#person');
let rows, mode='attack', dot, mapX, mapY, frame, offset=0;
const player=new Player();
let cryptoKey,guide;
const encoder=new TextEncoder();
async function unlock(name) {
  const file=await fetch('./'+name+(name==='guide.bin'?'?v=4':name==='replay.bin'?'?v=7':''),{cache:'no-store'});
  if(!file.ok)throw Error('missing record');
  const bytes=await file.arrayBuffer();
  const aes=await crypto.subtle.deriveKey({
    name:'PBKDF2',salt:bytes.slice(0,16),iterations:800000,hash:'SHA-256'
  },cryptoKey,{name:'AES-GCM',length:256},false,['decrypt']);
  const options={name:'AES-GCM',iv:bytes.slice(16,28)};
  if(name!=='score.bin')options.additionalData=encoder.encode(name);
  const result=await crypto.subtle.decrypt(options,aes,bytes.slice(28));
  return name.startsWith('track-')?parse(result):JSON.parse(new TextDecoder().decode(result));
}
form.onsubmit=async e=>{
  e.preventDefault();
  const button=$('form button');
  if(button.disabled) return;
  button.disabled=true;
  $('#error').textContent='';
  try {
    cryptoKey=await crypto.subtle.importKey('raw',encoder.encode(key.value.trim()),'PBKDF2',false,['deriveKey']);
    const data=await unlock('score.bin');
    guide=await unlock('guide.bin');
    const avg=data[0].map((_,i)=>data.reduce((sum,r)=>sum+r[i],0)/data.length);
    rows=[avg,...data].map(r=>r.map((x,i)=>i<2?x:x/1000));
  } catch(err) {
    cryptoKey=null;
    $('#error').textContent=err.name==='OperationError'?'パスワードが違います。':'読み込めません。通信とブラウザをご確認ください。';
    key.select();
    return;
  } finally {button.disabled=false}
  key.value='';
  $('#gate').hidden=true;
  $('main').hidden=$('nav').hidden=false;
  initialize();
  unlock('timeline.bin').then(data=>{timeline=data;prepareStops();syncAnalysis()}).catch(()=>{
    $('#linkError').textContent='解析データを開けませんでした。再読み込みしてください。';
  });
};
$('#about').onclick=()=>$('dialog').showModal();
$('#close').onclick=()=>$('dialog').close();
$('#lock').onclick=()=>{closeAnalysis();player.stop();location.reload()};
window.addEventListener('pagehide',()=>{closeAnalysis();player.stop();key.value=''});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});

const current=()=>rows[person.selectedIndex];
function showMean(){
  const [duration,top]=current();
  $('#duration').textContent=duration.toFixed(2);
  $('#tin').textContent=top.toFixed(2)+' 秒';
  $('#tout').textContent=(duration-top).toFixed(2)+' 秒';
  offset=0;
  draw();
}

function point(row,u){
  const [period,top]=row;
  return [mapX(u<=32?top*u/32:top+(period-top)*(u-32)/32),mapY(row[u+2])];
}
function draw(){
  const w=chart.clientWidth,h=chart.clientHeight,pad=w<550?10:16;
  const row=current(),end=Math.ceil(rows.at(-1)[0]*2)/2;
  mapX=t=>pad+t*(w-2*pad)/end;
  mapY=v=>h-32-v*(h-72);
  chart.replaceChildren();
  const ink='#234e9b',base=mapY(0);
  svg(chart,'line',{x1:pad,x2:w-pad,y1:base,y2:base,stroke:'#c3c9ce'});
  for(let i=0;i<=end;i++){
    const x=mapX(i);
    svg(chart,'line',{x1:x,y1:base,x2:x,y2:base+5,stroke:'#a7afb7'});
    svg(chart,'text',{x,y:base+23,'text-anchor':'middle'},i+(i===Math.floor(end)?' s':''));
  }
  function line(r,focus){
    const pts=Array.from({length:65},(_,u)=>point(r,u));
    let d='M'+pts[0];
    for(let i=1;i<pts.length;i++){
      const a=pts[i-1],b=pts[i],prev=pts[i-2]||a,next=pts[i+1]||b;
      d+=' C'+[a[0]+(b[0]-a[0])/3,a[1]+(b[1]-prev[1])/6,
        b[0]-(b[0]-a[0])/3,b[1]-(next[1]-a[1])/6,...b];
    }
    svg(chart,'path',{d,stroke:ink,'stroke-width':focus?2.35:1.05,opacity:focus?1:.29,fill:'none'});
    if(!focus)svg(chart,'circle',{cx:mapX(r[0]),cy:base,r:2.25,fill:ink,opacity:.36});
  }
  rows.slice(1).forEach(r=>line(r,false));
  line(row,true);
  for(const [u,label] of [[32,'吸気末'],[64,'呼気末']]){
    const [x,y]=point(row,u);
    svg(chart,'circle',{cx:x,cy:y,r:3.5,fill:ink});
    const tx=u===64?Math.min(w-24,x+26):x;
    const text=svg(chart,'text',{x:tx,y:y-18,'text-anchor':'middle',class:'tag',stroke:'#f8f8f5','stroke-width':5,'paint-order':'stroke'},label);
    text.style.fill=ink;
  }
  dot=svg(chart,'circle',{r:6,fill:ink,stroke:'#f8f8f5','stroke-width':2});
  position(player.src?player.position:offset);
}
function position(t){
  const [duration,top]=current();
  const u=Math.min(64,t<=top?32*t/top:32+32*(t-top)/(duration-top));
  const a=point(current(),Math.floor(u)),b=point(current(),Math.ceil(u));
  const f=u%1;
  dot.setAttribute('cx',mapX(t));
  dot.setAttribute('cy',a[1]+(b[1]-a[1])*f);
}
for(const id of ['attack','flow']) $('#'+id).onclick=()=>{
  if(mode===id)return;
  mode=id;
  for(const b of document.querySelectorAll('.modes button'))b.setAttribute('aria-pressed',String(b.id===mode));
  $('#hint').textContent=mode==='attack'?'吸いきると高い音、吐ききると低い音。':'上りが急なほど高く、下りが急なほど低く。';
  if(player.src)startAt(now());
};
const volume=$('#volume');
let keySound=true,inlineReplay=null;
const tapVolume=()=>keySound?player.level:0;
$('#hearKeys').onclick=()=>{
  keySound=!keySound;
  $('#hearKeys').setAttribute('aria-pressed',String(keySound));
  $('#hearKeys').textContent=keySound?'打鍵音 オン':'打鍵音 オフ';
  player.src?.keyVolume?.(tapVolume());
};
stepKeys(t=>{pause();seekAcross(t)});
let saved=45;
volume.oninput=()=>{
  const v=Number(volume.value);
  if(v) saved=v;
  player.volume(v);
  player.src?.keyVolume?.(tapVolume());
  $('#mute').setAttribute('aria-label',v?'消音':'消音解除');
  $('#mute path').setAttribute('d','M3 9h4l5-4v14l-5-4H3Z'+(v?'M16 9q3 3 0 6M19 6q6 6 0 12':'M16 10l5 5m0-5-5 5'));
};
$('#mute').onclick=()=>{volume.value=Number(volume.value)?0:saved;volume.oninput()};
volume.oninput();
const trace=$('#trace'),slider=$('#seek'),play=$('#play');
const cache=new Map(),number=i=>String(i).padStart(2,'0');
let view='story',chapter=0,example=0,side=0,index=1,record,start=0,end=0,marks=[],sequence=0;
let cursor,winStart=0,winEnd=0,meanIndex=0,pairedScale=0;
const now=()=>!player.src?offset:view==='mean'?player.position:player.src.elapsed;
function initialize(){
  for(const text of guide.overview){
    const p=document.createElement('p');p.textContent=text;$('#overview').append(p);
  }
  guide.findings.forEach(({name},i)=>{
    const b=document.createElement('button');
    b.textContent=number(i+1)+'  '+name;
    $('#pickChapter').add(new Option(b.textContent,String(i)));
    b.onclick=()=>showChapter(i);
    $('#chapters').append(b);
  });
  new ResizeObserver(()=>{
    if(view==='mean')draw();
    else if(record)paint(now(),true);
  }).observe($('figure'));
  refresh();
}
function showChapter(i){
  chapter=(i+guide.findings.length)%guide.findings.length;
  example=side=0;
  $('#method').open=false;
  $('#overview').open=false;
  refresh();
}
$('#pickChapter').onchange=e=>showChapter(+e.target.value);
$('#previousChapter').onclick=()=>showChapter(chapter-1);
$('#nextChapter').onclick=()=>showChapter(chapter+1);
function story(){
  const {claim,input,breath,first,second,typingMethod,breathMethod,notes,seconds}=guide.findings[chapter];
  const pairs=guide.pairs[chapter],clip=pairs[example][side];
  $('#pickChapter').value=chapter;
  $('#finding').textContent=claim;
  $('#typingResult').textContent=input;
  $('#breathingResult').textContent=breath;
  $('#typingMethod').textContent=typingMethod;
  $('#breathMethod').textContent=breathMethod;
  $('#notes').textContent=notes;
  const duty='連続入力割合 ＝ 0.5秒以内の打鍵間隔の合計 ÷ 観察時間 × 100';
  const formulas=[
    [duty,'呼吸数（回／分） ＝ 60 ÷ 一周期の秒数の中央値'],
    ['打鍵間隔 ＝ 次のキーを押した時刻 − 今のキーを押した時刻','区間の代表値 ＝ 30秒の中で完結した呼吸周期の中央値'],
    ['休止回数 ＝ 2秒以上の打鍵間隔の数','変動係数（%） ＝ 周期の標準偏差 ÷ 平均周期 × 100'],
    [duty,'大きな呼吸の割合 ＝ 振幅が本人の中央値の2倍以上の周期数 ÷ 全周期数 × 100'],
    ['待ち時間 ＝ 次の英字の打鍵時刻 − 確定キーの打鍵時刻','位相による差 ＝ 吸気中の中断確率 − 呼気中の中断確率（調整後）'],
    ['前後変化 ＝ 再開後の連続入力割合 − 停止前の連続入力割合','呼気中の再開割合 ＝ 呼気中の再開数 ÷ 位相を判定できた再開数 × 100'],
    [duty,'周期の変化 ＝ 再開後3呼吸の中央値 − 停止前3呼吸の中央値']
  ];
  $('#inputFormula').textContent=formulas[chapter][0];
  $('#breathFormula').textContent=formulas[chapter][1];
  $('#uncertainty').textContent=(chapter===4?
    '確定操作を単位に分析し、95%区間は同じ人と同じ原文位置に観測が集中する影響を考慮しました。':
    '人ごとに集計し、各人を等しく重み付けしました。95%区間は参加者を復元抽出して2万回再計算した範囲の中央95%です。')+
    ' 探索的な分析であり、個別の実測例では全体と逆の傾向も見られます。';
  [...$('#chapters').children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===chapter)));
  $('#first').textContent=first;$('#second').textContent=second;
  $('#first').setAttribute('aria-pressed',String(!side));
  $('#second').setAttribute('aria-pressed',String(!!side));
  $('#sample').textContent='実際の記録から　'+pairs.length+'組のうち'+(example+1)+'組目';
  $('#exampleText').replaceChildren();
  for(const part of clip[2].split(/(?=再開1秒後)/)){
    const line=document.createElement('span');line.textContent=part;
    $('#exampleText').append(line);
  }
  index=clip[0];start=clip[1];end=start+seconds;marks=clip[3];
}
function options(){
  person.replaceChildren();
  if(view==='mean')person.add(new Option('21人の平均','0'));
  for(let i=1;i<=(view==='mean'?21:23);i++){
    const suffix=view==='mean'?'　'+rows[i][0].toFixed(2)+' 秒':'';
    person.add(new Option('No. '+number(i)+suffix,String(i)));
  }
  person.value=String(view==='mean'?meanIndex:index);
}
let selected=-1,stops=[],details,detailLoad;
const pick=$('#pausePick');
function prepareStops(){
  if(view!=='task'||!record||!timeline)return;
  stops=timeline.records[index-1].stops;
  pick.replaceChildren();
  stops.forEach(([a,b],i)=>pick.add(new Option(clock(a)+' から '+(b-a).toFixed(1)+'秒の休止',String(i))));
  $('#review').hidden=!stops.length;
  if(!stops.length)return;
  updateStop(now());
  detailLoad??=unlock('cardio.bin').then(data=>{
    details=data;
    $('#findRate').hidden=false;
    if(selected>=0)showDetails();
  }).catch(()=>{detailLoad=null;if(selected>=0)$('#clipInfo').textContent='呼吸の推定値を読み込めませんでした。'});
}
function updateStop(t){
  if(selected<0){
    const next=stops.findIndex(([,b])=>b>=t-.6);
    const target=next<0?stops.length-1:next;
    if(pick.selectedIndex!==target)pick.selectedIndex=target;
  }
  $('#prevPause').disabled=pick.selectedIndex<=0;
  $('#nextPause').disabled=pick.selectedIndex>=stops.length-1;
}
const blockStart=t=>30+20*Math.floor((t-30)/20);
$('#findRate').onclick=async()=>{
  const choices=timeline.records.flatMap(({stops},n)=>stops.flatMap(([,t],i)=>
    details[n].rates[blockStart(t)]?[[n+1,i]]:[]));
  if(!choices.length)return;
  const [target,i]=choices.find(([n,i])=>n>index||(n===index&&i>selected))||choices[0];
  pause();
  if(index!==target){
    index=target;meanIndex=index<=21?index:0;
    const token=sequence+1;
    await refresh();
    if(token!==sequence||!record)return;
  }
  review(i,'stop',false);
};
function showDetails(){
  const line=$('#clipInfo');
  line.replaceChildren();
  if(!details)return;
  const [phase,prev,next]=details[index-1].events[selected];
  const resume=stops[selected][1],left=blockStart(resume);
  const bpm=details[index-1].rates[left];
  const describe=s=>s==null?'判定保留':s.toFixed(2)+'秒';
  const parts=['再開時は'+(phase==null?'位相不明':phase?'吐く途中（推定）':'吸う途中（推定）'),
    '再開を含む一呼吸の前は'+describe(prev)+'、次は'+describe(next),
    bpm?clock(left)+'〜'+clock(left+20)+' の心拍帯候補　約'+bpm+'回/分（心電図未検証）':'心拍帯は判定保留'];
  for(const part of parts){
    const span=document.createElement('span');span.textContent=part;line.append(span);
  }
}
function clipMode(active){
  $('#leaveClip').hidden=$('#clipInfo').hidden=!active;
  $('#span').parentElement.hidden=active;
  slider.setAttribute('aria-label',active?'休止前後の再生位置':'記録全体の再生位置');
}
function limits(){
  slider.min=start;slider.max=end;
  $('#total').textContent='/ '+clock(end);
}
async function review(i,from,autoplay=true){
  if(i<0||i>=stops.length)return;
  const token=sequence;
  pause();
  selected=pick.selectedIndex=i;
  const [stop,resume]=stops[i];
  start=Math.max(0,stop-4);end=Math.min(record.duration,resume+10);
  marks=[[stop,'停止'],[resume,'再開']];
  clipMode(true);limits();showDetails();updateStop(start);
  offset=from==='restart'?resume:start;
  paint(offset,true);sendTime(true);
  if(!autoplay)return;
  try{
    await player.enable();
    if(token===sequence&&selected===i)startAt(offset);
  }catch{$('#audioError').textContent='音声の再生を開始できませんでした。'}
}
function leaveClip(t){
  const playing=!!player.src;
  pause();selected=-1;start=0;end=record.duration;marks=[];
  clipMode(false);limits();offset=Math.min(end,Math.max(start,t));
  paint(offset,true);sendTime(true);
  if(playing&&offset<end)startAt(offset);
}
function seekAcross(t){
  if(selected>=0&&(t<start||t>end))leaveClip(t);
  else seek(t);
}
pick.onchange=()=>review(pick.selectedIndex,'stop',false);
$('#prevPause').onclick=()=>review(pick.selectedIndex-1,'stop',!!player.src);
$('#nextPause').onclick=()=>review(pick.selectedIndex+1,'stop',!!player.src);
$('#fromStop').onclick=()=>review(pick.selectedIndex,'stop');
$('#fromRestart').onclick=()=>review(pick.selectedIndex,'restart');
$('#leaveClip').onclick=()=>leaveClip(now());
async function refresh(at=0){
  const token=++sequence,resume=!!player.src;
  pause();
  record=cursor=null;
  inlineReplay=null;resetTyping();
  selected=-1;stops=[];clipMode(false);$('#review').hidden=true;
  $('#typing').hidden=$('#waveHead').hidden=view!=='task';
  $('#inspect').disabled=true;
  $('#overviewStats').textContent='';
  const mean=view==='mean',scene=view==='story';
  $('main').dataset.view=view;
  $('#story').hidden=!scene;
  $('#readout').hidden=!mean;
  $('#timer').hidden=mean||scene;
  chart.style.display=mean?'block':'none';
  $('#record').hidden=mean;
  $('.phases').hidden=!mean;
  $('#tools').hidden=mean||scene;
  $('figcaption').hidden=scene;
  $('#warning').hidden=true;
  $('#audioError').textContent='';
  for(const b of document.querySelectorAll('#views button'))b.setAttribute('aria-pressed',String(b.dataset.view===view));
  play.disabled=false;
  start=offset=0;marks=[];
  if(scene)story();else options();
  if(mean){showMean();syncAnalysis();if(resume)startAt(0);return}
  play.disabled=slider.disabled=true;
  trace.replaceChildren();trace.onclick=null;
  $('#loading').textContent='記録を読み込んでいます…';
  $('#clock').textContent='00:00';$('#total').textContent='';
  try{
    if(!cache.has(index))cache.set(index,unlock('track-'+number(index)+'.bin'));
    const [pair,replays]=await Promise.all([cache.get(index),view==='task'?getReplays():null]);
    if(token!==sequence)return;
    inlineReplay=replays?.[index-1]||null;
    record=view==='rest'?pair.rest:pair.task;
    pairedScale=0;
    if(scene){
      // The same person's two plots share the same vertical scale.
      for(const [personId,begin] of guide.pairs[chapter][example]){
        if(personId!==index)continue;
        const last=lower(record.t,begin+guide.findings[chapter].seconds);
        for(let j=lower(record.t,begin);j<last;j++){
          if(!(record.flags[j]&2))pairedScale=Math.max(pairedScale,Math.abs(record.x[j]));
        }
      }
    }
    if(!scene)end=record.duration;
    $('#warning').hidden=index<=21;
    $('#total').textContent='/ '+clock(end);
    slider.min=start;slider.max=end;
    offset=Math.max(start,Math.min(at,end));
    prepareStops();
    $('#loading').textContent='';
    play.disabled=slider.disabled=false;
    paint(offset,true);
    if(resume)startAt(offset);
  }catch(err){
    if(token!==sequence)return;
    cache.delete(index);
    $('#loading').textContent='読み込めませんでした。もう一度場面を選択してください。';
  }
}
function paint(t,force=false){
  if(view==='mean'){position(t);return}
  if(!record)return;
  if(force||!cursor||t<winStart||t>=winEnd){
    const span=view==='story'||selected>=0?end-start:Number($('#span').value)||end-start;
    winStart=start+Math.floor(Math.max(0,Math.min(end-.001,t)-start)/span)*span;
    winStart=Math.max(start,Math.min(winStart,end-span));
    winEnd=Math.min(end,winStart+span);
    cursor=plot(trace,record,winStart,winEnd,view==='rest'?null:guide.counts[index-1],marks,seek,pairedScale);
    syncAnalysis();
  }
  cursor(t);
  if(selected<0&&stops.length)updateStop(t);
  if(inlineReplay){
    typing(t,inlineReplay,end);
    if(force)followCaret();
  }
  slider.value=t;
  slider.setAttribute('aria-valuetext',clock(t));
  $('#clock').textContent=clock(t);
  sendTime();
}
function icon(){
  play.setAttribute('aria-label',player.src?'一時停止':'再生');
  $('#play path').setAttribute('d',player.src?'M6 4h4v16H6zM14 4h4v16h-4z':'M7 4 21 12 7 20Z');
}
function pause(){
  offset=now();
  player.stop();cancelAnimationFrame(frame);icon();
}
function tick(){
  if(!player.src)return;
  const t=now();
  paint(t);
  if(view!=='mean'&&t>=end){pause();offset=end;return}
  frame=requestAnimationFrame(tick);
}
function startAt(t){
  port?.postMessage({type:'monitor'});
  cancelAnimationFrame(frame);
  if(view==='mean')player.start(current(),mode,t);
  else playTrace(player,record,mode,t>=end-.001?start:t,end,view==='story'?1:Number($('#speed').value),inlineReplay?.keys,tapVolume());
  tick();icon();
}
play.onclick=async()=>{
  if(player.src){pause();return}
  const token=sequence;
  play.disabled=true;
  try{
    await player.enable();
    if(token===sequence)startAt(offset);
  }catch{
    $('#audioError').textContent='音声を開始できませんでした。ブラウザの音声設定をご確認ください。';
  }finally{if(token===sequence)play.disabled=false}
};
function seek(t){
  if(!record)return;
  const resume=!!player.src;
  pause();
  offset=Math.min(end,Math.max(start,t));
  paint(offset);
  if(resume&&offset<end)startAt(offset);
}
let resumeDrag=false;
slider.oninput=()=>{
  if(player.src){resumeDrag=true;pause()}
  seek(+slider.value);
};
slider.onchange=()=>{
  if(resumeDrag&&offset<end)startAt(offset);
  resumeDrag=false;
};
$('#back').onclick=()=>seek(now()-10);$('#ahead').onclick=()=>seek(now()+10);
$('#span').onchange=()=>paint(now(),true);
$('#speed').onchange=()=>{if(player.src)startAt(now())};
$('#first').onclick=()=>{side=0;refresh()};
$('#second').onclick=()=>{side=1;refresh()};
$('#example').onclick=()=>{example=(example+1)%guide.pairs[chapter].length;refresh()};
$('#expand').onclick=()=>{
  const at=now();
  view='task';
  $('#span').value='30';
  $('#speed').value='1';
  refresh(at);
};
function changePerson(){
  if(view==='mean'){meanIndex=+person.value;if(meanIndex)index=meanIndex}
  else{index=+person.value;meanIndex=index<=21?index:0}
  refresh();
}
person.onchange=changePerson;
for(const [id,step] of [['prev',-1],['next',1]])$('#'+id).onclick=()=>{
  person.selectedIndex=(person.selectedIndex+step+person.length)%person.length;
  changePerson();
};
for(const b of document.querySelectorAll('#views button'))b.onclick=()=>{
  pause();
  view=b.dataset.view;
  refresh();
};

// The linked tab receives a selected anonymous recording, never the password or key.
let timeline,child,port,lastSent=0,revision=0;
let replayPromise;
function getReplays(){
  return replayPromise??=unlock('replay.bin').catch(e=>{replayPromise=null;throw e});
}
const inspector=new URL('./analysis.html?v=7',location.href);
function closeAnalysis(){
  port?.postMessage({type:'lock'});
  port?.close();port=null;
  if(child&&!child.closed)child.close();
  child=null;
}
$('#inspect').onclick=()=>{
  $('#linkError').textContent='';
  if(child&&!child.closed){child.focus();syncAnalysis();return}
  child=window.open(inspector.href,'_blank');
  if(!child)$('#linkError').textContent='ブラウザでこのページのポップアップを許可してください。';
};
window.addEventListener('message',e=>{
  if(!child||e.origin!==location.origin||e.source!==child||e.data!=='timeline-ready')return;
  if(child.location.href!==inspector.href)return;
  port?.close();
  const channel=new MessageChannel();
  port=channel.port1;
  port.onmessage=async({data})=>{
    if(data.type==='takeover'){if(player.src)pause();return}
    if(data.type!=='seek'||data.version!==revision||!Number.isFinite(data.at))return;
    const at=data.at;
    if(view==='mean'||(view==='story'&&(at<start||at>=end))){
      if(view==='mean'&&meanIndex===0)return;
      pause();view='task';$('#span').value='30';await refresh(at);
    }else seekAcross(at);
    sendTime(true);
  };
  child.postMessage('linked',location.origin,[channel.port2]);
  syncAnalysis();
});
function sendTime(force=false){
  if(!port||child?.closed||!record)return;
  if(!force&&performance.now()-lastSent<80)return;
  lastSent=performance.now();
  port.postMessage({type:'tick',at:now(),version:revision});
}
// A background tab may not repaint during playback.
setInterval(()=>{if(port&&player.src&&record&&document.hidden)sendTime(true)},250);
async function syncAnalysis(){
  if(!timeline||(!record&&view!=='mean'))return;
  const version=++revision;
  const group=view==='mean'&&!meanIndex;
  const kind=view==='rest'?'rest':'task';
  const entry=timeline.records[index-1];
  const a=view==='mean'?0:winStart,b=view==='mean'?1200:winEnd;
  const averages=rows.slice(1).map(row=>row[0]);
  const s=stats(group?averages:periods(within(entry[kind],a,b)));
  const summary=view==='mean'&&!group?'作業20分の解析用周期　':'';
  $('#overviewStats').textContent=view==='story'&&chapter===6?
    '表示中の1分間に含まれる'+s.n+'回の呼吸のばらつきは、解析タブで確認できます。':summary+describe(s,group);
  $('#inspect').disabled=false;
  if(!port||child?.closed)return;
  try{
    if(!record&&!group&&!cache.has(index))cache.set(index,unlock('track-'+number(index)+'.bin'));
    const wave=group?null:record||(await cache.get(index)).task;
    const replay=!group&&kind==='task'?(await getReplays())[index-1]:null;
    if(version!==revision||!port)return;
    port.postMessage({type:'view',version,context:sequence,replay,mode,group,kind,averages,index:group?0:index,
      a,b,at:view==='mean'?0:now(),entry:group?null:entry,wave,marks,
      title:view==='story'?guide.findings[chapter].name:'',profiles:timeline.profiles,lag:timeline.lag});
  }catch{
    replayPromise=null;
    cache.delete(index);
    $('#linkError').textContent='解析タブに記録を送れませんでした。もう一度お試しください。';
  }
}
