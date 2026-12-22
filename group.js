// Group curves from the same profiles.csv and lag.csv as radar/timeline_view.html.
import {fmt} from './stats.js';
const $=s=>document.querySelector(s);
const anchor=$('#anchor'),signal=$('#signal'),graph=$('#groupPlot'),slider=$('#lagIndex');
const names={period:'周期（秒）',keys_s:'打鍵速度（打／秒）',wave:'胸部変位',magnitude:'変位の絶対値',absolute_slope:'変位速度の絶対値',depth:'振幅比'};
let groups;
export function groupView(data){
  groups={profiles:data.profiles,lag:data.lag};
  populate();
}
function populate(){
  const before=signal.value;
  signal.replaceChildren();
  for(const [k,name] of Object.entries(names)){
    if(anchor.value!=='lag'||groups.lag[k])signal.add(new Option(name,k));
  }
  if([...signal.options].some(o=>o.value===before))signal.value=before;
  draw();
}
function draw(){
  if(!groups||!$('#collective').open)return;
  const isLag=anchor.value==='lag',f=isLag?groups.lag[signal.value]:groups.profiles[anchor.value+'_'+signal.value];
  const series=isLag?[f.effect]:[f.observed,f.control];
  const nums=series.flat().filter(Number.isFinite);
  const low=Math.min(...nums),high=Math.max(...nums);
  const w=graph.clientWidth,dpr=devicePixelRatio||1,margin=57;
  graph.width=w*dpr;graph.height=245*dpr;
  const ctx=graph.getContext('2d');ctx.scale(dpr,dpr);
  const X=i=>margin+(w-margin-19)*i/160,Y=x=>211-190*(x-low)/(high-low||1);
  const line=(x,y,a,b,c,width=1)=>{ctx.beginPath();ctx.strokeStyle=c;ctx.lineWidth=width;ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.stroke()};
  ctx.font='11px Arial';ctx.fillStyle='#626b75';ctx.textAlign='right';
  for(let i=0;i<=4;i++){
    const v=low+(high-low)*i/4;
    line(margin,Y(v),w-19,Y(v),'#ddd');
    ctx.fillText(fmt(v,3),margin-8,Y(v)+4);
  }
  ctx.textAlign='center';
  for(let i=0;i<=160;i+=w<500?40:20){
    line(X(i),20,X(i),213,i===80?'#748497':'#e4e5e7');
    ctx.fillText((i/10-8)+'秒',X(i),231);
  }
  series.forEach((vs,k)=>{
    ctx.setLineDash(k?[4,3]:[]);
    ctx.beginPath();ctx.strokeStyle=k?'#77899d':'#234e9b';ctx.lineWidth=1.8;
    vs.forEach((v,i)=>{if(v!=null)ctx[i&&vs[i-1]!=null?'lineTo':'moveTo'](X(i),Y(v))});
    ctx.stroke();
  });
  ctx.setLineDash([]);
  const j=Number(slider.value);
  line(X(j),14,X(j),215,'#234e9b');
  $('#groupText').textContent=fmt(f.lag_s[j],1)+' 秒　'+f.participants[j]+'人　'+(isLag?'相関 r = '+fmt(f.effect[j],3):
    '実線の対象 '+fmt(f.observed[j],3)+'　破線の対照 '+fmt(f.control[j],3)+'　差 '+fmt(f.effect[j],3))+
    (f.p_max[j]==null?'':'　補正後 p = '+fmt(f.p_max[j],4));
  $('#note').textContent=(isLag?'打鍵速度と呼吸の相互相関です。正の時差は打鍵より後の呼吸です。各人で1分ごとの平均を除いてから相関を計算しました。':
    '0秒が選択した出来事です。同じ人の近い時間帯の操作を対照にし、3組以上ある人の平均を示します。')+
    ' 表示中の個別区間を含む転記課題全体の分析です。胸部変位と変位速度は個人内で正規化しています。';
}
anchor.onchange=populate;signal.onchange=draw;slider.oninput=draw;
graph.onpointermove=e=>{
  slider.value=Math.round(Math.max(0,Math.min(1,(e.offsetX-57)/Math.max(1,graph.clientWidth-76)))*160);
  draw();
};
$('#collective').ontoggle=draw;
window.addEventListener('resize',draw);
