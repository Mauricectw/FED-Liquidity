/* 投資總判斷：把五儀表、四大走勢、象限、美元反轉、AI 供應鏈合成一個結論。
   能自動抓的用 data.json、macro.json、signals.json、../data.json 即時判讀；其餘讀 desk.json（Claude 每週查證的燈號，過期就變灰、不計入）。
   五儀表的燈直接沿用 gauges.js 的 DEF，所以兩頁不會互相矛盾。 */
const SRC = {   // 需要標明出處的自動來源
  global:["OECD 綜合領先指標","https://www.oecd.org/en/data/indicators/composite-leading-indicator-cli.html"], capex:["美國 SEC 財報資料","https://www.sec.gov/search-filings/edgar-application-programming-interfaces"],
  aicredit:["irates.today（DTCC 公開成交）","https://irates.today/capex.html"], h100:["GetDeploying（CC BY 4.0）","https://getdeploying.com/dataset/gpu-prices"]
};
const PT = {g:1, y:0, r:-1};
const REV = {g:"已亮", y:"接近", r:"未亮"};          // 美元反轉清單：這裡的顏色只代表「反轉訊號亮了沒」
const avg = a => { const v = a.filter(has); return v.length*2>=a.length && v.length ? v.reduce((x,y)=>x+y,0)/v.length : null; };
const days = d => Math.floor((Date.now()-new Date(d+"T00:00:00Z"))/864e5);
const TITLE = {
  curve:"美債殖利率曲線", copper:"銅價", crack:"煉油裂解價差", oil:"原油", usdata:"美國就業數據",
  y10:"10 年期殖利率", real:"10 年期實質利率", infl5y:"長期通膨預期", cpi:"通膨是否見頂", fed:"Fed 是否停止升息",
  dxy:"美元指數", vix:"VIX 恐慌指數", gold:"黃金避險買盤", hy:"高收益債利差", ig:"投資級債利差", ccc:"低評級債裂縫",
  jpy:"日本出手護日圓", othercb:"其他央行出手", cot:"美元多單減碼", global:"全球景氣放緩",
  eps:"科技股 2027 獲利預估", pe:"科技股預估本益比", sox:"費半相對大盤", capex:"雲端巨頭資本支出占現金流", aicredit:"AI 融資信用風險",
  ddr5:"DDR5 現貨對合約價", tsmc:"台積電月營收", korea:"韓國半導體出口", orders:"台灣電子外銷訂單", h100:"H100 租賃價格"
};
/* 各面向由哪些指標組成。每個指標只在一個面向計分 */
const THEMES = [
  {id:"growth", name:"景氣",       q:"景氣在轉弱嗎？",         ids:["usdata","curve","copper","crack","oil"]},
  {id:"rates",  name:"利率通膨",   q:"錢還會變貴嗎？",         ids:["y10","real","infl5y","cpi","fed"]},
  {id:"credit", name:"信用情緒",   q:"市場願意冒險嗎？",       ids:["vix","gold","hy","ig","ccc"]},
  {id:"dollar", name:"美元",       q:"美元見頂了嗎？",         ids:["dxy"]},
  {id:"ai",     name:"AI 獲利",    q:"AI 的好日子還能撐嗎？",  ids:["tsmc","korea","orders","eps","pe","sox","capex","aicredit","ddr5","h100"]}
];
const AI_DEMAND = ["tsmc","korea","orders"], AI_LEAD = ["eps","sox","capex","aicredit","ddr5","h100"];

/* 自動指標：回傳 {c, v 說明}。缺資料回傳 null，改用 desk.json */
function autoItems(S, M, W, G){
  const o = {}, last = (k,n=1) => M?.[k]?.v?.[M[k].v.length-n], hi12 = k => Math.max(...M[k].v.slice(-12)), lo12 = k => Math.min(...M[k].v.slice(-12));
  DEF.forEach(d => { if (S[d.id] && d.id!=="oil") o[d.id] = {c:d.judge(S[d.id]).c, d:S[d.id].date}; });
  if (o.vix)  o.vix.v  = fmt(S.vix.val,1);
  if (o.gold) o.gold.v = `一個月 ${chgText(S.gold.chg_1m,"%")}`;
  if (o.dxy)  o.dxy.v  = `${fmt(S.dxy.val,1)}，一個月 ${chgText(S.dxy.chg_1m,"%")}`;
  if (o.y10)  o.y10.v  = `${fmt(S.y10.val,2)}%，一個月 ${chgText(S.y10.chg_1m,"bp")}`;
  if (S.curve) o.curve = {c:S.curve.val<0?"r":S.curve.val<.5?"y":"g", v:`10Y−2Y ${sgn(S.curve.val)}${fmt(S.curve.val,2)}%`, d:S.curve.date};
  if (S.real10){ const v=S.real10.val, m=S.real10.chg_1m; o.real = {c:v>3||m>30?"r":v<2&&m<10?"g":"y", v:`${fmt(v,2)}%，一個月 ${chgText(m,"bp")}`, d:S.real10.date}; }
  if (S.oil?.spark?.length>1){ const s=S.oil, q=(s.val/s.spark[0]-1)*100;   // 這裡從需求角度看，和五儀表的成本角度不同
    o.oil = {c:Math.abs(q)>20?"r":q<-5||q>10?"y":"g", v:`三個月 ${chgText(q,"%")}`, d:s.date, q}; }
  if (M?.CPIAUCSL && M?.PCEPILFE){ const a=hi12("CPIAUCSL")-last("CPIAUCSL"), b=hi12("PCEPILFE")-last("PCEPILFE"), n=(a>=.5)+(b>=.2);
    o.cpi = {c:n===2?"g":n===1?"y":"r", v:`CPI ${fmt(last("CPIAUCSL"),1)}%（近一年高點 ${fmt(hi12("CPIAUCSL"),1)}%）；核心 PCE ${fmt(last("PCEPILFE"),1)}%${b<.05?"，還在創高":""}`, d:M.CPIAUCSL.d[M.CPIAUCSL.d.length-1]}; }
  if (M?.FEDFUNDS && S.y2){ const f=last("FEDFUNDS"), ch=f-last("FEDFUNDS",4), gap=S.y2.val-f;
    o.fed = {c:ch>.1?"r":ch<-.1||gap<0?"g":"y", v:`政策利率三個月${Math.abs(ch)<.1?"持平":(ch>0?"升 ":"降 ")+Math.round(Math.abs(ch)*100)+"bp"}；2 年期 ${fmt(S.y2.val,2)}%，比政策利率${gap>=0?"高":"低"} ${Math.round(Math.abs(gap)*100)}bp`, d:M.FEDFUNDS.d[M.FEDFUNDS.d.length-1]}; }
  const cl = W?.monthly?.lights?.find(l => l.k==="claims");
  if (cl && M?.UNRATE && M?.PAYEMS){ const u=last("UNRATE")-lo12("UNRATE"), p=(last("PAYEMS")+last("PAYEMS",2)+last("PAYEMS",3))/3;
    o.usdata = {c:cl.state==="r"||u>=.5?"r":cl.state==="y"||u>=.3||p<0?"y":"g", v:`失業率 ${fmt(last("UNRATE"),1)}%，初領失業金四週平均 ${cl.text.replace(" 千人","")} 千人；非農三個月平均 ${sgn(p)}${fmt(p,0)} 千人`, d:cl.asof, p}; }
  if (has(W?.hy)) o.hy = {c:W.hy>500?"r":W.hy>=350?"y":"g", v:`${fmt(W.hy)}bp`, d:W.date};
  /* signals.json：超過期限（天）就不採用，退回 desk.json 或變灰。月資料以月初起算 */
  const N = G?.items||{}, use = (k,ttl,f) => { const x=N[k]; if (x && days(x.d.length===7?x.d+"-01":x.d)<=ttl) o[k] = {...f(x), d:x.d}; }, pc = v => chgText(v,"%");
  use("copper",10,x => ({c:x.m3<-5&&x.m1<0?"r":x.m3>5&&x.m1>0?"g":"y", v:`三個月 ${pc(x.m3)}，一個月 ${pc(x.m1)}`}));
  use("crack",10,x => ({c:x.m3<-20?"r":x.m3<0?"y":"g", v:`每桶 ${fmt(x.v,1)} 美元，三個月 ${pc(x.m3)}`}));
  use("infl5y",10,x => ({c:x.v>2.8?"r":x.v>=2.4?"y":"g", v:`市場預期五年後的通膨 ${fmt(x.v,2)}%`}));
  use("ig",10,x => ({c:x.v>180?"r":x.v>=120?"y":"g", v:`${fmt(x.v)}bp`}));
  use("ccc",10,x => ({c:x.v>1000?"r":x.v>=700?"y":"g", v:`CCC 級比 BB 級多 ${fmt(x.v)}bp，一年前是 ${fmt(x.v-x.y1)}bp`}));
  use("sox",10,x => ({c:x.m3<-10?"r":x.m3>5?"g":"y", v:`三個月${x.m3<0?"落後":"領先"}大盤 ${fmt(Math.abs(x.m3),1)}%，本身 ${pc(x.abs)}`}));
  use("jpy",10,x => ({c:x.w1<=-3||x.m1<=-4?"g":x.v>=158?"y":"r", v:`美元兌日圓 ${fmt(x.v,1)}${x.v>=158?"，在日本今年干預過的區域附近":""}`}));
  use("othercb",10,x => { const up=x.ecb3>0||x.boj3>.1, rel=N.fed?x.ecb3-N.fed.m3:0; return {c:rel>=.25?"g":up?"y":"r", v:`歐洲央行 ${fmt(x.ecb,2)}%，三個月${x.ecb3?(x.ecb3>0?"升 ":"降 ")+Math.round(Math.abs(x.ecb3)*100)+"bp":"沒動"}；日本短率 ${fmt(x.boj,2)}%（${+x.bojm.slice(5)} 月）`}; });
  use("cot",21,x => { const r=x.hi>0?x.v/x.hi:0; return {c:r<.5?"g":r<.85?"y":"r", v:`法人淨多單占未平倉 ${fmt(x.v,1)}%，半年高點 ${fmt(x.hi,1)}%`}; });
  use("tsmc",80,x => ({c:x.yoy>20?"g":x.yoy>=0?"y":"r", v:`${+x.d.slice(5)} 月營收 ${fmt(x.v)} 億元，年增 ${fmt(x.yoy,1)}%`}));
  use("orders",85,x => ({c:x.yoy>20?"g":x.yoy>=0?"y":"r", v:`${+x.d.slice(5)} 月 ${fmt(x.v)} 億美元，年增 ${fmt(x.yoy,1)}%`}));
  use("global",85,x => ({c:x.v<100&&x.m3<0?"g":x.v<100||x.m3<0?"y":"r", v:`G20 領先指標 ${fmt(x.v,2)}（100 是長期平均）${x.fall?`，已連續下滑 ${x.fall} 個月`:""}`}));
  use("h100",28,x => ({c:x.m3<-10?"r":x.m1>=0&&x.m3>=0?"g":"y", m1:x.m1, m3:x.m3, v:`雲端業者牌價中位數每小時 ${fmt(x.v,2)} 美元，四週 ${pc(x.m1)}，一季 ${pc(x.m3)}`}));
  use("capex",150,x => ({c:x.v>=100?"r":x.v>=70?"y":"g", v:`五大雲端近四季花掉營運現金流的 ${fmt(x.v)}%，一年前是 ${fmt(x.ago)}%；${Object.entries(x.by).filter(e=>e[1]>=100).map(e=>`${e[0]} ${e[1]}%`).join("、")||"沒有一家超過 100%"}`}));
  use("aicredit",30,x => { const f=[["oracle","Oracle",150,300],["coreweave","CoreWeave",600,1000]].filter(k => days(x[k[0]].d)<=45), lv=f.map(([k,,y,r]) => x[k].v>r?2:x[k].v>y?1:0);
    return {c:"gyr"[Math.max(...lv)], v:`五年期違約保險：${f.map(([k,n]) => `${n} ${fmt(x[k].v)}bp（${+x[k].d.slice(5,7)}/${+x[k].d.slice(8)} 成交${x[k].ago?`，三個月前 ${fmt(x[k].ago)}`:""}）`).join("、")}`}; });
  if (N.fed && S.y2) use("fed",10,x => { const gap=S.y2.val-x.v; return {c:x.m3>0?"r":x.m3<0||gap<0?"g":"y", v:`利率上限 ${fmt(x.v,2)}%，三個月${x.m3?(x.m3>0?"升 ":"降 ")+Math.round(Math.abs(x.m3)*100)+"bp":"沒動"}；2 年期比它${gap>=0?"高":"低"} ${Math.round(Math.abs(gap)*100)}bp`}; });
  Object.entries(o).forEach(([k,x]) => { x.auto = true; if (SRC[k] && N[k]) [x.src, x.url] = SRC[k]; });
  return o;
}

function analyzeDesk(D, M, W, china, G){
  const S = DATA.series, I = autoItems(S, M, W, G);
  Object.entries(D?.items||{}).forEach(([k,x]) => { if (!I[k]) I[k] = days(x.d)>x.ttl ? {...x, c:null, old:true} : {...x}; });
  Object.keys(TITLE).forEach(k => I[k] = I[k] || {c:null});
  const p = k => I[k].c ? PT[I[k].c] : null;

  /* 美元反轉清單。全球景氣一項列出但不計入：全球轉弱時資金常躲進美元，不一定會讓美元反轉 */
  const flip = c => c==="g"?"r":c==="r"?"g":c;
  const sp = S.dxy?.spark||[], ma50 = sp.length>=50 ? sp.slice(-50).reduce((a,b)=>a+b,0)/50 : null;
  const top3 = S.y10?.spark ? Math.max(...S.y10.spark) : null, off = top3 ? Math.round((top3-S.y10.val)*100) : null;
  const rev = [
    {k:"cpi", n:"美國通膨見頂", ...I.cpi}, {k:"fed", n:"Fed 停止升息", ...I.fed},
    {k:"jpy", n:"日本出手護日圓", ...I.jpy}, {k:"othercb", n:"其他央行出手", ...I.othercb}, {k:"cot", n:"美元多單減碼", ...I.cot},
    {k:"y10f", n:"美債殖利率回落", auto:true, d:S.y10?.date, c:off==null?null:S.y10.chg_1m<=-20?"g":off>=10?"y":"r", v:off==null?"":`比三個月高點低 ${off}bp，但一個月 ${chgText(S.y10.chg_1m,"bp")}`},
    {k:"usd", n:"美國經濟數據轉弱", ...I.usdata, c:flip(I.usdata.c)},
    {k:"ma", n:"美元指數跌破均線", auto:true, d:S.dxy?.date, c:ma50?(S.dxy.val<ma50*.98?"g":S.dxy.val<ma50?"y":"r"):null, v:ma50?`現在 ${fmt(S.dxy.val,1)}，50 日均線 ${fmt(ma50,1)}`:""},
    {k:"global", n:"全球景氣放緩", ...I.global, skip:true}
  ];
  const rk = rev.filter(r => !r.skip && r.c), lit = rk.filter(r=>r.c==="g").length, near = rk.filter(r=>r.c==="y").length;
  const top = rk.length<5 ? null : lit>=4 ? "yes" : lit>=2 && lit+near>=5 ? "near" : "no";

  /* 五個面向的燈 */
  const T = {};
  THEMES.forEach(t => { const s = avg(t.ids.map(p)); T[t.id] = {s, c:s==null?null:s>=.7?"g":s<=-.4?"r":"y"}; });
  T.dollar.c = I.dxy.c==null ? null : I.dxy.c==="r" ? (top==="yes"?"y":"r") : I.dxy.c;
  const dem = avg(AI_DEMAND.map(p)), lv = AI_LEAD.map(p), lead = lv.filter(has).length>=4 ? avg(lv) : null;   // 先行訊號少於四個就不表態，免得缺資料時誤判成好轉
  T.ai = {s:T.ai.s, dem, lead, split:dem!=null&&lead!=null&&dem>.5&&lead<=0, c:dem==null||lead==null?null:lead<=-.5||(lead<0&&dem<0)?"r":lead>.3&&dem>0?"g":"y"};
  const cs = THEMES.map(t => T[t.id].c), ok = cs.filter(Boolean).length, sum = cs.reduce((a,c)=>a+(c?PT[c]:0),0);

  const gq = G?.quad||[], live = gq.length>1 && days(gq[gq.length-1].d)<=7, qp = live ? gq : D?.quad?.pts||[];
  const Q = qp.length ? {...qp[qp.length-1], pts:qp, live, old:!live && days(qp[qp.length-1].d)>D.quad.ttl} : null, q = Q && !Q.old ? Q : null;
  const corner = q && q.g<-20 && q.r<-20;
  const st = ok<4 ? null : sum<=-3 ? "防守" : sum<0 || (sum===0&&corner) ? "偏守" : sum===0 ? "中性" : sum<3 ? "偏多" : "進攻";
  const A = {S, I, rev, lit, near, top, nRev:rk.length, T, sum, st, Q, q, ok, china};
  A.conf = !st ? "" : ok===5 && Math.abs(sum)>=3 ? "高" : Math.abs(sum)>=1 && !(cs.includes("g")&&cs.includes("r")) ? "中" : "低";
  A.head = deskHead(A); A.pos = positions(A, W); A.fights = conflicts(A); A.pts = deskPts(A);
  return A;
}

function deskHead({st, T, top}){
  if (!st) return "資料不足，先不下結論";
  const bad = [];
  if (T.dollar.c==="r") bad.push(top==="near"?"美元接近見頂但還在吸走資金":"美元還沒見頂");
  if (T.credit.c==="r") bad.push("信用市場在收緊");
  if (T.rates.c==="r") bad.push("利率還在加壓");
  if (T.growth.c==="r") bad.push("景氣明顯轉弱");
  if (T.ai.c==="r") bad.push("AI 獲利開始鬆動"); else if (T.ai.split) bad.push("AI 訂單好但先行訊號轉弱");
  const good = THEMES.filter(t => T[t.id].c==="g").map(t => ({growth:"景氣穩",rates:"利率壓力減輕",credit:"信用市場平靜",dollar:"美元轉弱",ai:"AI 獲利強勁"})[t.id]);
  const why = (st==="偏多"||st==="進攻" ? good : bad).slice(0,2).join("，");
  return `${st}${why?`：${why}`:""}`;
}

/* 部位表。立場是相對自己平常的配置，不是買賣指令 */
function positions({S, I, T, top, near, sum, st, china}, W){
  if (!st) return [];
  const out = [], add = (n,s,why,flip) => out.push({n,s,why,flip});
  const hike = I.fed.c==="r", yUp = S.y10?.chg_1m, rUp = S.real10?.chg_1m, D = T.dollar.c, tw = W?.monthly?.taiex?.dev, cn = china?.w;
  add("短天期美債、現金", hike||sum<0?"加碼":"中性", `${S.y2?`2 年期利率 ${fmt(S.y2.val,2)}%，`:""}${sum<0?"等待的成本低，也留著彈藥。":"有利息可拿，但不必多放。"}`, sum>0?"五個面向加總轉負，就拉高比重":"Fed 停止升息、五個面向有三個轉綠，就移往股票和長債");
  add("美元", D==="g"||top==="yes"?"減碼":D==="r"?(near>=4||top==="near"?"續抱":"加碼"):"中性",
    D==="r"?(near>=4||top==="near"?`趨勢還在，但 ${near} 項反轉條件已經接近，續抱就好，不追高。`:"趨勢還在，反轉條件大多還沒出現。"):top==="yes"?"反轉條件多數已亮。":"方向不明確。", D==="g"||top==="yes"?"重新站上 50 日均線":"反轉清單亮起 4 項，或跌破 50 日均線");
  add("美股大盤", sum<=-3?"減碼":sum>=2?"加碼":"中性", sum<=-3?"多個面向同時轉壞，先降部位。":sum>=2?"多數面向順風。":"維持原有部位，先不加新錢。", sum<=-3?"高收益債利差從高點回落 20% 以上":sum>=2?"美元轉強，或高收益債利差升破 350bp":"變好：美元轉弱。變壞：高收益債利差升破 500bp");
  add("AI、半導體", T.ai.c==="r"?"減碼":T.ai.c==="g"&&T.rates.c!=="r"?"加碼":"中性", T.ai.c==="r"?"先行訊號轉壞，獲利預估可能跟著下修。":T.ai.split?"留訂單看得到的公司，避開靠借錢擴張的公司。":T.ai.c?"需求與先行訊號沒有明顯背離。":"有效資料不足，先不表態。", T.ai.c==="r"?"DDR5 現貨止跌、AI 融資利差收斂":"DDR5 現貨續跌、AI 融資利差再擴大，就減碼");
  add("台股", cn==="r"?"出清":T.ai.c==="r"&&D==="r"?"減碼":D==="g"&&T.ai.c==="g"?"加碼":"中性",
    cn==="r"?"中國撤離美元警示已亮紅燈，依你訂的規則處理。":`${T.ai.dem>.5?"訂單強，"+(D==="r"?"但":""):""}${D==="r"?"強勢美元容易讓外資流出":D?"美元壓力不大":"美元方向不明"}${has(tw)?`；加權指數 ${+W.monthly.taiex.month.slice(5)} 月底${tw<0?"低":"高"}於 10 月均線 ${fmt(Math.abs(tw),1)}%`:""}。${D==="r"&&T.ai.c!=="r"?"先不加碼。":""}`, (D==="g"&&T.ai.c==="g"?"美元轉強，或 AI 訂單轉弱":"美元轉弱且站回 10 月均線")+"；中國警示亮紅燈就出清");
  add("美國長天期公債", I.fed.c==="g"||yUp<=-20?"加碼":hike&&yUp>=10?"減碼":"中性", hike&&yUp>=10?`Fed 還在升息，10 年期一個月又升 ${Math.round(yUp)}bp，現在進場太早。`:I.fed.c==="g"||yUp<=-20?"利率開始回落，長債受惠最大。":"利率沒有明確方向。", I.fed.c==="g"||yUp<=-20?"殖利率一個月回升 20bp 以上":"Fed 停止升息，或 10 年期一個月跌 20bp");
  add("黃金", I.gold.c==="r"&&T.credit.c==="r"?"加碼":D==="r"&&rUp>=10?"減碼":D==="g"&&rUp<=0?"加碼":"中性", I.gold.c==="r"&&T.credit.c==="r"?"信用市場出事，避險買盤蓋過美元的壓力。":D==="r"&&rUp>=10?"美元和實質利率一起升，是黃金最不利的組合。":D==="g"&&rUp<=0?"美元和實質利率都在幫忙。":"兩大壓力沒有同時出現。", D==="g"&&rUp<=0?"實質利率重新上升":"實質利率回落，或信用市場出事");
  add("高收益債", I.hy.c==="g"&&I.ccc.c!=="r"?"中性":I.hy.c?"減碼":"中性", I.hy.c==="g"?"利差低，賺不多但風險也不高。":!I.hy.c?"利差沒有資料，先不表態。":`利差 ${I.hy.v}${I.ccc.c&&I.ccc.c!=="g"?"，低評級的公司已經先出現裂縫":""}，補償不夠。`, "利差先衝高再回落 20% 以上");
  return out;
}

/* 先行訊號裡不是綠燈的，挑最重要的三個 */
const leadBad = I => { const n = {sox:"半導體股大幅落後大盤", aicredit:"AI 融資成本上升", ddr5:"記憶體現貨走弱", h100:"H100 租金漲勢停頓", eps:"獲利預估存疑", capex:"資本支出吃掉大部分現金流"};
  return Object.keys(n).filter(k => I[k].c && I[k].c!=="g").sort((a,b) => PT[I[a].c]-PT[I[b].c]).slice(0,3).map(k => n[k]).join("、"); };
/* 各來源互相矛盾時怎麼裁決 */
function conflicts({I, T, q, S}){
  const o = [], add = (a,b,j) => o.push({a,b,j});
  if (q && q.g<-20 && I.usdata.c==="g") add(`象限圖說景氣很弱（${fmt(q.g,1)} 分）`, "美國就業數據還很穩", "市場價格走在前面，就業走在後面。先降風險，但不當成衰退來操作。");
  if (I.vix.c==="g" && (T.credit.c!=="g" || q?.r<-20)) add(`VIX 只有 ${I.vix.v}，股市很平靜`, `${I.ccc.c==="r"?"低評級債的利差已到紅燈":I.ccc.c==="y"?"低評級債已有裂縫":"信用利差在警戒區"}${q&&q.r<0?`，風險偏好 ${fmt(q.r,1)} 分`:""}`, "相信信用市場。債券的錢通常比股市先收手。");
  if (T.ai.split) add("台積電、韓國出口、外銷訂單都是綠燈", leadBad(I), "訂單反映的是已經決定的事，融資和現貨價反映接下來的事。以後者決定要不要加碼。");
  if (S.oil && DEF.find(d=>d.id==="oil").judge(S.oil).c==="g" && I.oil.q<-5 && I.crack.c==="r") add("五儀表把油價下跌當成綠燈（成本減輕）", "煉油裂解價差是紅燈", "煉油利潤也不好，油價下跌比較像需求轉弱，所以這裡改列黃燈。");
  if (I.h100.m1<0 && I.h100.m3>0) add(`H100 租金一季漲 ${fmt(I.h100.m3,1)}%`, `最近四週跌 ${fmt(-I.h100.m1,1)}%`, "一季的漲勢還在，但最近停了。先列黃燈，一季變化也轉負再當成算力過剩。");
  return o;
}

function deskPts(A){
  const {T, I, S, top, lit, near, nRev, st, q} = A, out = [];
  if (!st) return [["為什麼", "可用的面向少於四個，部分燈號已經過期。更新燈號後會自動恢復判斷。"]];
  const say = [];
  if (T.dollar.c) say.push(top==="no"?`美元指數一個月 ${chgText(S.dxy.chg_1m,"%")}，計入的 ${nRev} 項反轉條件${lit?`只亮了 ${lit} 項`:"一項都沒亮"}，${near} 項接近。`:top==="yes"?`美元反轉條件已亮 ${lit} 項。`:`美元反轉條件亮了 ${lit} 項、接近 ${near} 項。`);
  if (I.fed.c==="r") say.push("Fed 還在升息，資金成本下不來。");
  if (q) say.push(`景氣 ${fmt(q.g,1)} 分、風險偏好 ${fmt(q.r,1)} 分，落在「${corner4(q)}」。`);
  if (T.ai.c) say.push(T.ai.split?`AI 訂單強勁，但${leadBad(I)}。`.replace("但AI","但 AI"):T.ai.c==="r"?"AI 先行訊號轉壞。":"AI 需求與先行訊號一致。");
  out.push(["為什麼這樣判斷", say.join("")]);
  const g = s => A.pos.filter(p => s.includes(p.s)).map(p => p.n).join("、");
  out.push(["現在怎麼做", [["加碼",["加碼"]],["續抱",["續抱"]],["減碼",["減碼","出清"]]].map(([l,s]) => g(s)&&`${l}：${g(s)}。`).filter(Boolean).join("")+"其餘維持平常的比重。"]);
  const up = st==="偏多"||st==="進攻";
  out.push([up?"繼續看好的條件":"變好的條件", up?"美元維持弱勢、信用利差不擴大。兩個都在，就不必急著下車。":"Fed 停止升息、美元跌破 50 日均線，兩個一起出現，就可以把錢移回股票和長債。"]);
  out.push(["變壞的條件", I.hy.c==="r" ? "高收益債利差已經超過 500bp。如果繼續擴大，就再降一級部位。" : `高收益債利差升破 500bp，或 AI 的訂單也開始轉弱。任一個出現，就${st==="防守"?"再降一級部位":up?"先降回中性":"轉為防守"}。`]);
  const man = Object.keys(TITLE).filter(k => I[k].c && !I[k].auto).length, off = Object.keys(TITLE).filter(k => !I[k].c).length;
  out.push(["我可能看錯的地方", `${man?`有 ${man} 項不是自動數據，用的是 Claude 查證過的燈號，過期會變灰。`:""}${off?`目前有 ${off} 項沒有有效資料，沒有計入。`:""}部位表是規則推出來的，不知道你的持股、年限和稅務。`]);
  return out;
}
const corner4 = q => `景氣${q.g>=0?"好":"弱"}、${q.r>=0?(q.g>=0?"敢冒險":"仍敢冒險"):(q.g>=0?"但避險":"轉避險")}`;
