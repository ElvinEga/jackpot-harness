// Development search: explicit gates for every requested cohort, never cohort-specific weights.
import { readFileSync, writeFileSync } from 'node:fs';
const development = JSON.parse(readFileSync(process.argv[2] || '/tmp/jackpot-features-2026.json', 'utf8'));
const earlier = JSON.parse(readFileSync(process.argv[3] || '/tmp/jackpot-tuning-features.json', 'utf8'));
const rows = [...development.map(r => ({...r, groups: [0, ...(r.original ? [2] : []), ...(r.collapsed ? [4] : [])]})),
  ...earlier.map(r => ({...r, groups: [6]}))];
const groups = ['Full history', 'Full market', 'Original history', 'Original market', 'Collapsed history', 'Collapsed market', '2025 history', '2025 market'];
const base = Array.from({length: 8}, () => ({n: 0, wins: 0, scores: 0}));
for (const r of rows) for (const g of r.groups) {
  base[g].n++; base[g].wins += Number(r.oldCorrect); base[g].scores += Number(r.oldScore);
  if (r.evidence.market) {base[g+1].n++; base[g+1].wins += Number(r.oldMarketCorrect); base[g+1].scores += Number(r.oldMarketScore);}
}
const order = ['home', 'draw', 'away'];
const packed = rows.map(r => ({sources: ['goal', 'form', 'h2h', 'elo'].map(source => r.evidence[source] ? order.map(o => r.evidence[source][o]) : null),
  actual: order.indexOf(r.actual), exactPeak: r.peaks[r.actual].score === r.score,
  peak: order.map(o => r.peaks[o].probability / r.evidence.goal[o]),
  market: r.evidence.market ? order.map(o => r.evidence.market[o]) : null, groups: r.groups}));
const pick = (h: number, d: number, a: number) => d > h && d >= a ? 1 : a > h && a > d ? 2 : 0;
const passing = [];
let searched = 0;
const ratios = process.env.SEARCH_FINE ? [0.85, 1, 1.15, 1.3] : [1];
const homeRatios = process.env.SEARCH_FINE ? [0.95, 1, 1.05] : [1];
for (let goal=0; goal<=8; goal++) for (let form=0; form<=8-goal; form++) for (let h2h=0; h2h<=8-goal-form; h2h++) {
  const elo = 8-goal-form-h2h;
  const weights = [goal, form, h2h, elo];
  const history = packed.map(r => {
    const p = [0,0,0]; let total=0;
    for (let s=0;s<4;s++) if (r.sources[s]) {total+=weights[s];for(let o=0;o<3;o++)p[o]+=weights[s]*r.sources[s][o];}
    return total ? p.map(v=>v/total) : r.sources[0];
  });
  for (const drawRatio of ratios) for (const homeRatio of homeRatios) for(let mw=0;mw<=10;mw++) {
    searched++;
    const marketWeight=mw/10;
    const counts=base.map(()=>({wins:0,scores:0}));
    let loss=0;
    for (let i=0;i<packed.length;i++) {
      const r=packed[i], raw=history[i];
      const sum=raw[0]*homeRatio+raw[1]*drawRatio+raw[2];
      const p=[raw[0]*homeRatio/sum,raw[1]*drawRatio/sum,raw[2]/sum];
      const winner=pick(p[0],p[1],p[2]);
      const score=pick(p[0]*r.peak[0],p[1]*r.peak[1],p[2]*r.peak[2]);
      for(const g of r.groups){counts[g].wins+=Number(winner===r.actual);counts[g].scores+=Number(score===r.actual&&r.exactPeak);}
      loss-=Math.log(Math.max(1e-8,p[r.actual]));
      if(r.market){
        const q=p.map((v,o)=>v*(1-marketWeight)+r.market[o]*marketWeight);
        const mwinner=pick(q[0],q[1],q[2]);
        const mscore=pick(q[0]*r.peak[0],q[1]*r.peak[1],q[2]*r.peak[2]);
        for(const g of r.groups){counts[g+1].wins+=Number(mwinner===r.actual);counts[g+1].scores+=Number(mscore===r.actual&&r.exactPeak);}
      }
    }
    if(counts.every((c,g)=>c.wins>base[g].wins&&c.scores>base[g].scores)){
      const margin=Math.min(...counts.flatMap((c,g)=>[(c.wins-base[g].wins)/base[g].n,(c.scores-base[g].scores)/base[g].n]));
      passing.push({weights:{goal,form,h2h,elo,market:marketWeight,drawRatio,homeRatio},counts,margin,loss:loss/packed.length});
    }
  }
}
passing.sort((a,b)=>b.margin-a.margin||a.loss-b.loss);
const report={groups,base,searched,passing};
writeFileSync('/tmp/jackpot-joint-search.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({...report,passing:passing.slice(0,8)},null,2));
