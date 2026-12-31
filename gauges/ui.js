/* 三頁共用的小工具與圖表 */
const $ = id => document.getElementById(id);
const fmt = (n,d=0) => Number(n).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d});
const sgn = n => n>0 ? "+" : "";
const has = n => n!==null && n!==undefined && isFinite(n);
const LBL = {g:"綠燈", y:"黃燈", r:"紅燈"};
const short = m => `${m.slice(0,4)}/${+m.slice(5)}`;
const putPoints = (el, pts) => { el.innerHTML = pts.map(([t,d])=>`<div><dt>${t}</dt><dd>${d}</dd></div>`).join(""); };
function chgText(v, unit){ return has(v) ? sgn(v)+(unit==="bp"?Math.round(v):fmt(v,1))+unit : "—"; }

/* 滑過圖表時顯示最近一點的數值 */
function hover(el, pts, H){
  const tip = document.createElement("div"); tip.className = "tip"; el.appendChild(tip);
  const dot = el.querySelector(".hv");
  const show = x => { const p = pts.reduce((a,b)=>Math.abs(b.x-x)<Math.abs(a.x-x)?b:a);
    tip.textContent = p.t; tip.style.opacity = 1; tip.style.top = (p.y-10)+"px";
    const w = tip.offsetWidth/2; tip.style.left = Math.min(Math.max(p.x,w),el.clientWidth-w)+"px";
    if (dot){ dot.setAttribute("cx",p.x); dot.setAttribute("cy",p.y); dot.style.opacity = 1; } };
  el.onpointermove = el.onpointerdown = e => show(e.clientX-el.getBoundingClientRect().left);
  el.onpointerleave = () => { tip.style.opacity = 0; if (dot) dot.style.opacity = 0; };
}

function line(el, vals, tips, label){
  const W = el.clientWidth, H = 62, p = 7, lo = Math.min(...vals), hi = Math.max(...vals), rg = (hi-lo)||1;
  const pts = vals.map((v,i)=>({x:p+i*(W-2*p)/(vals.length-1), y:H-p-(v-lo)/rg*(H-2*p), t:tips[i]})), e = pts[pts.length-1];
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${label}"><path d="${pts.map((q,i)=>(i?"L":"M")+q.x.toFixed(1)+" "+q.y.toFixed(1)).join("")}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/><circle cx="${e.x}" cy="${e.y}" r="4.5" fill="var(--accent)" stroke="var(--panel)" stroke-width="2"/><circle class="hv" r="4.5" fill="var(--panel)" stroke="var(--accent)" stroke-width="2" style="opacity:0"/></svg>`;
  hover(el, pts, H);
}
function bars(el, rows, unit, label, d){
  const W = el.clientWidth, H = 84, B = 18, T = 4, bw = W/rows.length, hi = Math.max(...rows.map(r=>r.v))||1;
  const pts = rows.map((r,i)=>{ const h = Math.max(2,Math.max(0,r.v)/hi*(H-B-T)); return {x:i*bw+bw/2, y:H-B-h, h, t:`${short(r.m)}　${fmt(r.v,d)} ${unit}`}; });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${label}">`+
    pts.map(q=>{const w=Math.min(bw-3,24),r=Math.min(3,q.h),x=q.x-w/2; return `<path d="M${x} ${H-B}V${q.y+r}q0 ${-r} ${r} ${-r}H${x+w-r}q${r} 0 ${r} ${r}V${H-B}Z" fill="var(--accent)"/>`;}).join("")+
    `<text x="0" y="${H-3}">${short(rows[0].m)}</text><text x="${W}" y="${H-3}" text-anchor="end">${short(rows[rows.length-1].m)}</text></svg>`;
  hover(el, pts, H);
}

/* 每次開頁、切回分頁、每 10 分鐘重讀；視窗寬度改變時重畫圖表 */
function autoRefresh(load, redraw){
  load(); setInterval(load, 10*60*1000);
  document.addEventListener("visibilitychange",()=>{ if(!document.hidden) load(); });
  let t, w = innerWidth;
  addEventListener("resize",()=>{ if (innerWidth===w) return; w = innerWidth; clearTimeout(t); t = setTimeout(redraw,150); });
}
