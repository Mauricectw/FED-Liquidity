/* 中國撤離美元警示：判讀邏輯。china.html（完整頁）與 index.html（摘要列）共用這一份。
   輸入 china.json（美債持有量）、readiness.json（外匯存底、黃金、共機）、data.json（美元、台幣）。 */
const CN = {
  yellow:3600, red:3300,   // 戰備撤資燈門檻（億美元）；要調整改這裡
  soon:12,                 // 照近一年速度，幾個月內會跌破紅線就先亮黃燈
  dxyLevel:100, dxyRise:1, // 資金避險燈：美元指數高於此值，且近一個月漲超過幾 %
  shareDrop:2,             // 線索 1：美債占外匯存底一年下降幾個百分點
  fxHold:-3,               // 線索 1：外匯存底一年變化不低於這個 %（總額沒跟著掉）
  plaSurge:50,             // 線索 3：近 30 天共機日均高出近一年平均幾 %
  twdWeak:2,               // 線索 4：台幣近一個月貶值幾 %
  peak:13200               // 2013 年高峰約 1.32 兆美元
};
const CN_LBL = {g:"綠燈", y:"黃燈", r:"紅燈"};
const cnFmt = (n,d=0) => Number(n).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d});
const cnYi = b => b==null ? null : Math.round(b*10);             // 十億美元 → 億美元
const cnTon = wanOz => wanOz*0.311035;                          // 萬盎司 → 公噸
const cnAdd = (m,n) => { const [y,mo]=m.split("-").map(Number), d=new Date(Date.UTC(y,mo-1+n,1)); return d.toISOString().slice(0,7); };
const cnYm = m => `${+m.slice(0,4)} 年 ${+m.slice(5)} 月`;

function analyzeChina(china, ready, data){
  const rows = china?.monthly || [];
  if (rows.length < 2) return null;
  const S = data?.series || {}, R = ready?.reserves || [], P = ready?.pla;
  const last = rows[rows.length-1], cn = cnYi(last.china);
  const at = k => rows[Math.max(0, rows.length-1-k)];
  const pace = k => { const n = Math.min(k, rows.length-1); return (cn - cnYi(at(k).china))/n; };
  const p12 = pace(12), p6 = pace(6);
  const months = (th,p) => cn<=th ? 0 : p<0 ? (cn-th)/-p : Infinity;
  const hit = (th,p) => { const n = months(th,p); return isFinite(n) ? cnAdd(last.m, Math.ceil(n)) : null; };
  const yearAgo = at(12), dCn = cn-cnYi(yearAgo.china), dBe = cnYi(last.belgium)-cnYi(yearAgo.belgium);

  // 戰備撤資燈：只看水位與速度
  const near = months(CN.red,p12) <= CN.soon;
  const w = cn<CN.red ? "r" : (cn<=CN.yellow || near) ? "y" : "g";
  // 資金避險燈：美元強勢＋水位
  const dx = S.dxy, c1 = !!dx && dx.val>CN.dxyLevel, c2 = !!dx && (dx.chg_1m??0)>CN.dxyRise, strong = c1&&c2;
  const f = strong&&cn<CN.red ? "r" : strong&&cn<=CN.yellow ? "y" : "g";

  // 四條線索。ok：true＝和備戰的說法一致、false＝不一致、null＝沒資料
  const clue = {fx:{ok:null}, gold:{ok:null}, pla:{ok:null}, twd:{ok:null}};
  const res = m => R.find(r => r.m===m);
  const both = rows.filter(t => res(t.m)), e = both[both.length-1], b = e && both.find(t => t.m===cnAdd(e.m,-12));
  if (b){
    const sh = t => cnYi(t.china)/res(t.m).fx*100, s1 = sh(e), s0 = sh(b), chg = (res(e.m).fx/res(b.m).fx-1)*100;
    clue.fx = {ok:s0-s1>=CN.shareDrop && chg>=CN.fxHold, drop:s0-s1>=CN.shareDrop, s0, s1, chg, m:e.m, total:R[R.length-1],
      pts:both.map(t => ({m:t.m, v:sh(t)}))};
  }
  if (R.length>=13){
    const n = R.length-1, r6 = cnTon(R[n].oz-R[n-6].oz), q6 = cnTon(R[n-6].oz-R[n-12].oz);
    clue.gold = {ok:r6>0&&r6>q6, r6, q6, now:cnTon(R[n].oz), m:R[n].m,
      pts:R.slice(1).map((r,i) => ({m:r.m, v:cnTon(r.oz-R[i].oz)})).slice(-18)};
  }
  if (P?.last30 && P.monthly?.length>=13){
    const yr = P.monthly.slice(-13,-1), base = yr.reduce((a,m)=>a+m.air,0)/yr.reduce((a,m)=>a+m.n,0);
    clue.pla = {ok:P.last30.air>=base*(1+CN.plaSurge/100), base, now:P.last30.air, prev:P.prev30?.air, date:P.date,
      pts:P.monthly.slice(-18).map(m => ({m:m.m, v:m.air/m.n}))};
  }
  if (S.twd) clue.twd = {ok:S.twd.chg_1m>=CN.twdWeak, now:S.twd.val, ago:S.twd.val/(1+S.twd.chg_1m/100), chg:S.twd.chg_1m, date:S.twd.date, src:S.twd.source, pts:S.twd.spark};

  const n = ks => ks.filter(k => clue[k].ok).length;
  const slow = n(["fx","gold"]), fast = n(["pla","twd"]);
  const known = Object.values(clue).filter(c => c.ok!=null).length;
  const A = {rows, last, cn, p12, p6, hit, near, w, f, c1, c2, dx, clue, slow, fast, known, dCn, dBe, yearAgo, custody:china.custody};
  A.head = cnHead(A); A.points = cnPoints(A);
  return A;
}

/* 一句話結論：水位 × 慢線索（錢在搬嗎）× 快線索（眼前有動靜嗎） */
function cnHead({w, slow, fast, known}){
  if (known<4) return w==="g" ? "水位還沒到警戒，部分線索暫時沒有資料" : `水位已到${w==="r"?"紅":"黃"}燈，但部分線索暫時沒有資料`;
  if (w==="r") return fast===2 ? "高度警戒：水位、台海動向和台幣同時轉壞"
    : fast===1 ? "警戒：水位已到，台海也開始有動靜" : "水位到了，但還沒看到要動手的跡象";
  if (w==="y") return fast>=1 ? "接近警戒水位，而且眼前開始有動靜" : "接近警戒水位，眼前還算平靜";
  if (fast===2) return "美債還沒到水位，但台海短期壓力升高";
  if (fast===1) return "美債還沒到水位，但有一項短期線索要留意";
  return slow===2 ? "錢正在撤離美債，但還不是備戰訊號" : slow===1 ? "有部分撤離跡象，還不到警戒" : "目前沒有明顯的撤離跡象";
}

function cnPoints(A){
  const {cn, dCn, dBe, clue:{fx,gold,pla,twd}, w, hit, p12, p6, last, rows, yearAgo} = A, out = [];
  const span = rows.length>12 ? "一年來" : `從 ${yearAgo.m} 以來`;
  let why = dCn<0 ? `${span}，中國帳上的美債少了 ${cnFmt(-dCn)} 億美元（${cnFmt(dCn/cnYi(yearAgo.china)*100)}%）。` : `${span}，中國帳上的美債沒有減少。`;
  if (fx.ok!=null) why += fx.ok ? "外匯存底總額卻沒跟著掉，所以比較像是把錢換到別的地方，不是缺錢才賣。"
    : fx.drop ? "外匯存底也跟著掉，比較像是被迫賣債護匯率。" : "美債占外匯存底的比重沒有明顯變化。";
  if (gold.ok!=null) why += gold.ok ? "同時黃金買得更快。" : "黃金買進沒有加快。";
  out.push(["為什麼這樣判斷", why]);

  if (pla.ok!=null && twd.ok!=null) out.push(["眼前有沒有動靜",
    (!pla.ok&&!twd.ok) ? "沒有。共機架次沒有突然升高，台幣也沒有急貶。如果動手在即，這兩項應該會有反應。"
    : (pla.ok&&twd.ok) ? "有。共機架次突然升高，台幣也在急貶，要認真看待。"
    : pla.ok ? "共機架次突然升高，但台幣還算穩。先確認是不是例行演習。" : "台幣在急貶，但共機沒有增加。先看是不是美元對所有貨幣都在漲。"]);

  const y12 = hit(CN.yellow,p12), r12 = hit(CN.red,p12), r6 = hit(CN.red,p6);
  out.push(["離警戒還有多遠", cn<CN.red ? `已跌破紅線 ${cnFmt(CN.red)} 億，現在是 ${cnFmt(cn)} 億。`
    : r12 ? `現在 ${cnFmt(cn)} 億。照近一年的速度，${cn<=CN.yellow?"已過黃線":cnYm(y12)+"碰到黃線"}、${cnYm(r12)}碰到紅線。${r6&&r6<r12?`最近半年變快，照這個速度紅線會提早到 ${cnYm(r6)}。`:""}`
    : `現在 ${cnFmt(cn)} 億，近一年沒有在減少。`]);

  out.push(["對台股的意思", w==="r" ? (A.fast>=1 ? "依這套規則，已到需要考慮出清台股的狀態。" : "依這套規則是紅燈，但眼前沒有動靜，可以分批降低部位，不必一次出清。")
    : w==="y" ? "依這套規則，該開始檢查持股風險，先想好要怎麼分批減碼。" : "依這套規則，還不到因為中國因素出清台股的時候。"]);

  out.push(["我可能看錯的地方", (dCn<0&&dBe>0 ? `同一段時間，比利時帳上的美債多了 ${cnFmt(dBe)} 億，其中可能有中國換地方存放的，所以實際減少可能沒那麼多。` : "中國可能透過其他國家的託管機構持有美債，帳上數字不一定完整。")
    + `另外持債資料只到 ${cnYm(last.m)}，最近兩個月的變化還看不到。`]);
  return out;
}

async function loadChinaFiles(files){
  return Promise.all(files.map(async f => { try{ const r = await fetch(f+"?ts="+Date.now(),{cache:"no-store"}); return r.ok ? await r.json() : null; }catch(e){ return null; } }));
}
