export function stats(values){
  const v=values.slice().sort((a,b)=>a-b),n=v.length;
  if(!n)return {n};
  const mean=v.reduce((a,b)=>a+b,0)/n;
  const variance=n>1?v.reduce((s,x)=>s+(x-mean)**2,0)/(n-1):NaN;
  const sd=Math.sqrt(variance);
  return {n,mean,median:(v[(n-1)>>1]+v[n>>1])/2,variance,sd,cv:100*sd/mean,
    rate:60/mean,min:v[0],max:v[n-1]};
}
export function within(cycles,a,b){
  return cycles.filter(([start,end])=>start>=a-1e-6&&end<=b+1e-6);
}
export const periods=cycles=>cycles.map(([a,b])=>b-a);
export const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):'—';
export function describe(s,group=false){
  if(!s.n)return 'この範囲に収まる一呼吸を検出できませんでした。解析タブで表示幅を広げてください。';
  if(group)return s.n+'人の平均周期は'+fmt(s.mean)+'秒。人ごとの平均は'+fmt(s.min)+'〜'+fmt(s.max)+'秒で、標準偏差は'+fmt(s.sd)+'秒です。';
  const label=s.n===1?'この区間で測れた一息は'+fmt(s.mean)+'秒です。':'この区間の'+s.n+'呼吸は、一息平均'+fmt(s.mean)+'秒（毎分約'+fmt(s.rate,1)+'回）。';
  return label+(s.n<2?'一息だけではばらつきを計算できません。':'最短は'+fmt(s.min)+'秒、最長は'+fmt(s.max)+'秒です。');
}
