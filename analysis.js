import {stats,periods,within,describe,fmt} from './stats.js';
import {plot,clock,playTrace,lower} from './recording.js?v=5';
import {Player} from './sound.js';
import {groupView} from './group.js';
const $=s=>document.querySelector(s);
const blue='#234e9b', gray='#77899d',clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const follow=$('#follow'),overview=$('#overviewPlot'),trace=$('#detail'),time=$('#time');
let port,data,begin,end,at,cursor,events,selected=-1,sync=true,wide=0;
const source=window.opener;
const player=new Player(),listen=$('#listen'),voice=$('#voice'),rate=$('#rate');
const keyLevel=()=>(+$('#tapGain').value/100)**1.6;
let frame,request=0,shown,editIndex=0,documentText='';
const copy=$('#copy'),caret=$('#caret');
function followCaret(){
  const y=caret.offsetTop;
  if(y<copy.scrollTop+2||y+caret.offsetHeight+12>copy.scrollTop+copy.clientHeight){
    copy.scrollTop=y-copy.clientHeight*.65;
  }
}
function renderDocument(replay,ms){
  const {edits,source}=replay;
  // Backward seeks rebuild from anonymized edits. Forward playback applies only new edits.
  if(editIndex&&edits[editIndex-1][0]>ms){editIndex=0;documentText=''}
  while(editIndex<edits.length&&edits[editIndex][0]<=ms){
    const edit=edits[editIndex++];
    if(edit.length===3)continue;
    const [, , ,from,removed]=edit;
    const insert=edit.slice(5).map(i=>i===-1?'\n':i===-2?'·':source[i]).join('');
    documentText=documentText.slice(0,from)+insert+documentText.slice(from+removed);
  }
  const state=edits[editIndex-1];
  if(shown!==state){
    shown=state;
    const [,pos,pending]=state||[0,0,0];
    $('#confirmed').textContent=documentText.slice(0,pos);
    $('#pending').textContent='·'.repeat(pending);
    $('#after').textContent=documentText.slice(pos);
    followCaret();
  }
  return state?.[2];
}
$('#breathGain').oninput=()=>player.volume(+$('#breathGain').value);
$('#tapGain').oninput=()=>player.src?.keyVolume(keyLevel());
function typing(t){
  if(!data.replay)return;
  const {keys}=data.replay,ms=Math.floor(t*1000+.0001);
  const j=lower(keys,ms+1)-1,age=ms-keys[j];
  const pending=renderDocument(data.replay,ms);
  caret.classList.toggle('hit',age<80);
  const restart=j>0&&keys[j]-keys[j-1]>=2000;
  const gap=(keys[j+1]??data.wave.duration*1000)-keys[j];
  const activity=j<0?'入力前':gap>=2000&&age>=100?'休止 '+(age/1000).toFixed(1)+' 秒':
    restart&&age<600?'入力を再開':pending?'変換中':age<500?'打鍵中':'打鍵の合間';
  if($('#activity').textContent!==activity)$('#activity').textContent=activity;
}
function stop(){
  request++;
  cancelAnimationFrame(frame);
  if(player.src){
    const t=player.src.elapsed;
    player.stop();focusTime(t);
  }
  listen.textContent='▶ 再生';
}
function tick(){
  if(!player.src)return;
  focusTime(player.src.elapsed);
  if(at>=end)stop();
  else frame=requestAnimationFrame(tick);
}
async function startPlayback(from){
  stop();
  const id=request;
  $('#audioError').textContent='';
  try{
    await player.enable();
    if(id!==request)return;
    mode(false);
    port.postMessage({type:'takeover'});
    player.volume(+$('#breathGain').value);
    const t=from>=end-.001?begin:Math.max(from,begin);
    playTrace(player,data.wave,voice.value,t,end,+rate.value,data.replay?.keys,keyLevel());
    listen.textContent='Ⅱ 一時停止';
    tick();
  }catch{
    stop();
    $('#audioError').textContent='音を再生できませんでした。もう一度再生を押してください。';
  }
}
listen.onclick=()=>player.src?stop():startPlayback(at);
window.addEventListener('keydown',e=>{
  if(e.code!=='Space'||e.repeat||!data||data.group||e.target.closest('button,select,input,summary'))return;
  e.preventDefault();listen.click();
});
$('#rewind').onclick=()=>startPlayback(begin);
voice.onchange=rate.onchange=()=>{if(player.src)startPlayback(player.src.elapsed)};
function jump(t,center=true){
  const playing=!!player.src;
  stop();mode(false);
  if(center)move(t);else focusTime(t);
  if(playing)startPlayback(at);
}
window.addEventListener('pagehide',stop);
function reset(){
  stop();
  data=null;shown=null;documentText='';
  port?.close();
  document.body.replaceChildren();
  location.replace('./analysis.html?locked#locked');
}
if(source&&!location.hash){
  window.addEventListener('message',e=>{
    if(e.source!==source||e.origin!==location.origin||e.data!=='linked'||!e.ports[0]||port)return;
    port=e.ports[0];
    port.onmessage=({data:msg})=>{
      if(msg.type==='lock'){reset();return}
      if(msg.type==='monitor'){
        stop();
        if(data&&!sync)receive(false);
        return;
      }
      if(msg.type==='view'){
        if(data&&msg.version<=data.version)return;
        const changed=!data||msg.context!==data.context||msg.kind!==data.kind||msg.index!==data.index||msg.title!==data.title||msg.group!==data.group;
        if(!sync&&!changed){
          data.version=msg.version;data.at=msg.at;
          data.a=msg.a;data.b=msg.b;data.marks=msg.marks;
          return;
        }
        stop();data=msg;receive(changed);
      }else if(msg.type==='tick'&&msg.version===data?.version&&!data.group){
        data.at=msg.at;
        if(sync){
          if(data.at<begin||data.at>end)move(data.at);
          focusTime(data.at);
        }
      }
    };
  });
  source.postMessage('timeline-ready',location.origin);
  setInterval(()=>{if(source.closed)reset()},750);
}
$('#return').onclick=()=>{stop();if(source&&!source.closed)source.focus();else location.href='./'};
window.onpageshow=e=>{if(e.persisted)reset()};
function mode(value){
  sync=value;
  follow.setAttribute('aria-pressed',String(sync));
  follow.textContent=sync?'聴く画面に連動中':'聴く画面に合わせる';
}
function receive(changed){
  $('#waiting').hidden=true;
  $('main').hidden=false;
  $('#timeline').hidden=data.group;
  $('#distribution').toggleAttribute('hidden',!data.group);
  mode(true);
  if(changed)groupView(data);
  if(data.group){groupMeans();return}
  const rest=data.kind==='rest';
  $('#typing').hidden=$('#tapLabel').hidden=$('#typingNote').hidden=rest;
  if(changed)voice.value=data.mode;
  $('#waveTitle').textContent=rest?'呼吸':'呼吸と打鍵';
  shown=null;editIndex=0;documentText='';
  $('#origin').textContent='記録 '+String(data.index).padStart(2,'0')+'　'+(rest?'安静時':'タイピング中')+(data.title?'　／　'+data.title:'');
  time.max=data.wave.duration;
  $('#kind').closest('label').hidden=rest;
  if(rest)$('#kind').value='large';
  else if(changed)$('#kind').value=data.title==='大きな呼吸'?'large':'restart';
  $('#legend').textContent=rest?'丸は呼吸の山と谷、灰色は体動の可能性を示します。':'波形の下の棒は0.2秒ごとの打鍵数です。薄い帯は2秒以上の休止、▲と▼は変換の開始と終了を示します。';
  $('#scope').textContent='範囲の両端に収まった完全な周期だけを集計します。解析用タイムラインと同じく、推定吸気の途中にある基準点から次の基準点までを一呼吸としました。山と谷を結ぶ平均波形とは周期の区切りが異なります。安静時の基準には終了前3分間を使います。気流や肺活量の測定値ではありません。';
  begin=data.a;end=data.b;at=data.at;
  $('#width').value=String(Math.abs(end-begin-data.wave.duration)<.002?0:Math.round(end-begin));
  listEvents();draw();
}
function listEvents(){
  const r=data.entry,type=$('#kind').value;
  if(type==='large')events=r[data.kind].filter(c=>c[2]>=2).map(c=>c[0]);
  else if(['restart','stop'].includes(type))events=r.stops.map(q=>q[type==='restart'?1:0]);
  else events=r.punctuation.filter(q=>q[1]===(type==='period'?2:1)).map(q=>q[0]);
  selected=-1;
  $('#ordinal').textContent=events.length+'件';
  $('#previous').disabled=$('#nextEvent').disabled=!events.length;
}
function choose(step){
  if(!events.length)return;
  if(selected<0){
    selected=events.findIndex(t=>t>=at);
    if(selected<0)selected=events.length;
    if(step<0)selected--;
  }else selected+=step;
  selected=(selected+events.length)%events.length;
  jump(events[selected]);
  $('#ordinal').textContent=(selected+1)+' / '+events.length;
}
$('#previous').onclick=()=>choose(-1);
$('#nextEvent').onclick=()=>choose(1);
$('#kind').onchange=()=>{listEvents();choose(1)};
follow.onclick=()=>{stop();if(sync)mode(false);else receive(false)};
$('#width').onchange=()=>jump(at);
time.oninput=()=>{stop();mode(false);move(+time.value)};
overview.onclick=e=>jump(data.wave.duration*e.offsetX/overview.clientWidth);
$('#send').onclick=()=>{
  stop();
  port.postMessage({type:'seek',at,version:data.version});
  mode(true);source.focus();
};
function move(t){
  const duration=data.wave.duration;
  const width=Math.min(duration,Number($('#width').value)||duration);
  at=clamp(t,0,duration);
  begin=clamp(at-width/2,0,duration-width);
  end=begin+width;draw();
}
function add(svg,type,attrs,txt=''){
  const el=document.createElementNS('http://www.w3.org/2000/svg',type);
  for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
  el.textContent=txt;svg.append(el);return el;
}
function text(svg,x,y,txt,cls=''){
  return add(svg,'text',{x,y,'text-anchor':'middle',class:cls},txt);
}
function drawOverview(){
  const w=overview.clientWidth,scale=window.devicePixelRatio||1;
  overview.width=w*scale;overview.height=40*scale;
  const ctx=overview.getContext('2d');ctx.scale(scale,scale);
  const X=t=>w*t/data.wave.duration;
  ctx.fillStyle='#9eafc6';
  if(data.kind==='task'){
    for(let j=0;j<data.entry.bins.length;j+=40){
      let n=0;
      for(let i=j;i<j+40;i++)n+=data.entry.bins[i]||0;
      ctx.fillRect(X(j/20),38,X(2)+.2,-Math.min(34,n*2));
    }
  }else for(const [a,b] of data.entry.rest)ctx.fillRect(X(a),38,Math.max(1,X(b-a)-1),-Math.min(34,4*(b-a)));
  ctx.fillStyle='#234e9b22';ctx.fillRect(X(begin),0,X(end-begin),40);
  ctx.fillStyle=blue;ctx.fillRect(X(begin),0,X(end-begin),2);
}
function focusTime(t){
  at=clamp(t,begin,end);
  cursor(at);
  typing(at);
  const cycle=data.entry[data.kind].find(([a,b])=>a<=at&&at<b);
  const pos=clock(at)+'　'+(cycle?'この一息は '+fmt(cycle[1]-cycle[0])+' 秒':'周期を判定できない位置');
  $('#readoutText').textContent=pos;
}
function draw(){
  const {entry,kind,wave}=data,task=kind==='task';
  const r=within(entry[kind],begin,end);
  const s=stats(periods(r));
  $('#heading').textContent=clock(begin)+' 〜 '+clock(end)+(task?' の入力と呼吸':' の呼吸');
  $('#summary').textContent=describe(s);
  time.value=(begin+end)/2;
  drawOverview();
  const counts=task?Array.from({length:Math.ceil(entry.bins.length/4)},(_,i)=>entry.bins.slice(i*4,i*4+4).reduce((a,b)=>a+b,0)):null;
  cursor=plot(trace,wave,begin,end,counts,data.marks,t=>jump(t,false));
  const w=trace.clientWidth,h=trace.clientHeight,L=w<540?32:45,R=w-18;
  const X=t=>L+(R-L)*(t-begin)/(end-begin);
  if(task&&end-begin<=120){
    for(const [a,b] of entry.stops){
      if(b<=begin||a>=end)continue;
      const x=X(Math.max(a,begin));
      add(trace,'rect',{x,y:29,width:X(Math.min(b,end))-x,height:h-52,fill:'#234e9b0e'});
    }
    if(end-begin<61)entry.ime.forEach((times,i)=>{
      for(const t of times)if(t>=begin&&t<end){
        text(trace,X(t),h-(i?53:59),i?'▼':'▲','ime');
      }
    });
  }
  const y=task?h-76:h-36;
  for(const [a,b] of r){
    if(X(b)-X(a)<34)continue;
    const label=text(trace,X((a+b)/2),y,fmt(b-a,1)+'s');
    label.setAttribute('stroke','#f8f8f5');label.setAttribute('stroke-width',4);label.setAttribute('paint-order','stroke');
  }
  focusTime(at);
  if(task)followCaret();
  $('#statsHeading').textContent='一息ごとの長さとばらつき';
  const rows=[['表示区間',s]];
  if(begin>.001||end<wave.duration-.002)rows.push([task?'作業全体':'安静全体',stats(periods(entry[kind]))]);
  if(task&&data.index<=21)rows.push(['安静3分',stats(periods(within(entry.rest,entry.restDuration-180,entry.restDuration)))]);
  showTable(rows,false);
  $('#caution').textContent=[s.n<4?'この区間の呼吸が少ないため、ばらつきは参考値です。表示幅を広げると、より多くの呼吸を比較できます。':'',
    data.index>21?'安静記録の一部に欠測があるため、安静時との比較から外しています。':'',
    '波形を押すとその時刻に移動します。'].filter(Boolean).join(' ');
}
function showTable(rows,group){
  const labels=['対象',group?'人数':'検出数','平均','中央値','標準偏差','分散','変動係数'];
  if(!group)labels.push('毎分換算');
  const body=rows.map(([name,s])=>[name,s.n?s.n+(group?'人':'回'):'未検出',...[s.mean,s.median,s.sd,s.variance,s.cv,...(group?[]:[s.rate])].map((x,i)=>
    Number.isFinite(x)?fmt(x,i>=4?1:2)+['秒','秒','秒','秒²','%','回'][i]:'—')]);
  const cells=[labels,...body],mobile=window.innerWidth<850;
  const result=mobile?labels.map((_,i)=>cells.map(row=>row[i])):cells;
  $('#tableHeader').replaceChildren();$('#tableBody').replaceChildren();
  for(const [i,row] of result.entries()){
    const tr=document.createElement('tr');
    row.forEach((v,j)=>{
      const td=document.createElement(i&&j?'td':'th');
      if(!i||!j)td.scope=i?'row':'col';
      td.textContent=v;tr.append(td);
    });
    $(i?'#tableBody':'#tableHeader').append(tr);
  }
}
function groupMeans(){
  const s=stats(data.averages);
  $('#origin').textContent='21人の平均波形';
  $('#heading').textContent='人によって、一息の長さはどう違うか';
  $('#summary').textContent=describe(s,true);
  $('#statsHeading').textContent='個人ごとの平均周期のばらつき';
  $('#scope').textContent='「平均」で使った各人の平均周期を1人につき1個使い、21人を等しく扱います。丸は1人分の平均です。タイピング中や安静時に切り替えると、一人の中でのばらつきを確認できます。';
  $('#caution').textContent='ここでの標準偏差と分散は、人と人の差を表します。';
  showTable([['作業中',s]],true);
  const svg=$('#distribution');svg.replaceChildren();
  const w=svg.clientWidth,x=v=>23+(w-46)*(v-2)/3.5;
  const used=[];
  data.averages.forEach(v=>{
    const px=x(v);
    let k=0;
    while(used[k]>px-14)k++;
    used[k]=px;
    add(svg,'circle',{cx:px,cy:125-k*14,r:5.4,fill:blue});
  });
  for(let i=2;i<=5;i++)text(svg,x(i),157,i+' 秒');
  add(svg,'line',{x1:x(s.mean),x2:x(s.mean),y1:36,y2:137,stroke:gray,'stroke-dasharray':'3 4'});
  text(svg,x(s.mean),23,'平均 '+fmt(s.mean)+' 秒','tag');
}
window.addEventListener('resize',()=>{
  if(!data||!document.body.clientWidth||wide===innerWidth+'x'+innerHeight)return;
  if(!data.group&&trace.clientWidth<=50)return;
  wide=innerWidth+'x'+innerHeight;
  if(data.group)groupMeans();else draw();
});
