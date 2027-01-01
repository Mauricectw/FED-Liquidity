/* 市場五儀表的判讀邏輯：燈號、結論、離變燈多遠、傳導規則。index.html 與 flow.html 共用 */
let DATA = null, oilCause = "supply";
const CAUSE_KEY = "five-gauges-oil-cause";
try { oilCause = localStorage.getItem(CAUSE_KEY) || "supply"; } catch(e) {}

const DEF = [
  { id:"vix", name:"VIX 恐慌指數", role:"情緒的壓力計", dec:2, chgUnit:"%",
    judge(s){
      const c = s.val>25?"r": s.val>=18?"y":"g";
      let t;
      if (s.val>35) t="極端恐慌。專業資金會把這種時刻視為情緒接近轉折的區域，而不是追空的理由。";
      else if (c==="r") t="市場在搶買保險，股市容易劇烈波動，先降低部位再說。";
      else if (c==="y") t=(s.chg_1w??0)<-5?"情緒仍偏緊張，但這一週已在降溫；回到 18 以下才算平靜。":"情緒偏緊張，保險變貴，留意是否繼續升溫。";
      else t="情緒平穩，資金願意承擔風險。若同時看到利率快速上升，代表市場可能低估了壓力。";
      return {c,t};
    },
    rule:"水位 <18 綠、18–25 黃、>25 紅；>35 為極端恐慌"},
  { id:"dxy", name:"美元指數 DXY", role:"全球資金的水龍頭", dec:2, chgUnit:"%",
    judge(s){
      const m = s.chg_1m ?? 0;
      const c = m>1?"r": m<-1?"g":"y";
      const t = c==="r"?"美元走強，資金回流美國。全球流動性收縮，新興市場與原物料承壓。"
              : c==="g"?"美元轉弱，資金願意離開美元去找機會，股市、新興市場與商品較容易有行情。"
              : "美元大致持平，資金方向還沒有表態。";
      return {c,t};
    },
    rule:"月變化 <−1% 綠、−1%～+1% 黃、>+1% 紅"},
  { id:"oil", name:"原油 WTI", role:"經濟與成本的交叉指標", unit:"$", dec:2, chgUnit:"%", cause:true,
    judge(s){
      const m = s.chg_1m ?? 0;
      let c;
      if (m<-15) c="r";
      else if (oilCause==="demand") c = m>15?"y":"g";
      else c = m>15?"r": m>5?"y":"g";
      let t;
      if (m<-15) t="油價崩跌，市場會開始懷疑全球需求正在消失，伴隨衰退疑慮。";
      else if (oilCause==="supply" && m>5) t="供給面推升的上漲屬於成本壓力：推高通膨、逼央行收緊。在出現關鍵長黑之前，不急著判斷反轉。";
      else if (oilCause==="demand" && m>0) t="需求推升的上漲代表經濟擴張，股市通常能同步走強。";
      else t="油價波動溫和，成本面沒有額外壓力。";
      return {c,t};
    },
    rule:"需求推升：月漲 ≤15% 綠。供給推升：>+5% 黃、>+15% 紅。月跌 >15% 紅（需求疑慮）"},
  { id:"gold", name:"黃金", role:"避險需求的溫度", unit:"$", dec:0, chgUnit:"%",
    judge(s){
      const m = s.chg_1m ?? 0;
      const c = m>5?"r": m>=2?"y":"g";
      const t = c==="r"?"資金明顯流向避險。若同時看到股市下跌，幾乎可以確定風險偏好在反轉。"
              : c==="y"?"避險需求升溫中。若股市也在漲，可能是市場在布局通膨或對貨幣價值有疑慮。"
              : "黃金沒有明顯上漲，市場沒有避險潮。";
      return {c,t};
    },
    rule:"月變化 <+2% 綠、+2～5% 黃、>+5% 紅（避險升溫）"},
  { id:"y10", name:"美國 10 年期殖利率", role:"利率與資金成本", suffix:"%", dec:2, chgUnit:"bp",
    judge(s){
      const m = s.chg_1m ?? 0;
      const c = (m>30 || s.val>5.25)?"r": m>=10?"y":"g";
      const t = c==="r"?"殖利率上升太快或水位過高，企業融資成本提高，資金可能從股市回流債市。"
              : c==="y"?"殖利率溫和上升，可能是經濟轉強，也可能是通膨疑慮，需要搭配油價判斷。"
              : "殖利率持平或下降，資金成本降低，對股市偏利多。";
      return {c,t};
    },
    rule:"月升幅 <10bp 綠、10–30bp 黃、>30bp 或水位 >5.25% 紅"}
];

/* 每個指標看哪個數字、分區在哪裡。要改門檻，這裡和上面 DEF 的 judge 要一起改 */
const ZONES = {
  vix:  () => ({v:DATA.series.vix.val,     lo:10,  hi:35, u:"",   cuts:[[18,"g"],[25,"y"],[null,"r"]]}),
  dxy:  () => ({v:DATA.series.dxy.chg_1m,  lo:-3,  hi:3,  u:"%",  cuts:[[-1,"g"],[1,"y"],[null,"r"]]}),
  oil:  () => ({v:DATA.series.oil.chg_1m,  lo:-25, hi:25, u:"%",  cuts:oilCause==="demand" ? [[-15,"r"],[15,"g"],[null,"y"]] : [[-15,"r"],[5,"g"],[15,"y"],[null,"r"]]}),
  gold: () => ({v:DATA.series.gold.chg_1m, lo:-5,  hi:8,  u:"%",  cuts:[[2,"g"],[5,"y"],[null,"r"]]}),
  y10:  () => ({v:DATA.series.y10.chg_1m,  lo:-20, hi:45, u:"bp", cuts:[[10,"g"],[30,"y"],[null,"r"]]})
};

/* 離變燈還有多遠：往壞的方向列下一條線；已經是紅燈就列回到黃燈的條件。near 越小越接近 */
function triggers(res){
  const S = DATA.series, out = [], add = (id,name,now,cond,gap,to,near,mean) => out.push({id,name,now,cond,gap,to,near,mean});
  if (res.vix){ const v = S.vix.val, n = fmt(v,1);
    if (v<18) add("vix","VIX",n,"升到 18",fmt(18-v,1),"y",(18-v)/7,"情緒開始緊張");
    else if (v<=25) add("vix","VIX",n,"升破 25",fmt(25-v,1),"r",(25-v)/7,"市場在搶買保險，股市容易劇烈波動");
    else add("vix","VIX",n,"回到 25 以下",fmt(v-25,1),"y",(v-25)/7,"恐慌開始消退"); }
  if (res.y10){ const v = S.y10.val, m = S.y10.chg_1m, a = 5.25-v, b = (30-m)/100;
    if (res.y10.c!=="r"){ const lv = a<=b;
      if (res.y10.c==="g" && (10-m)/100<Math.min(a,b)) add("y10","10 年期殖利率",chgText(m,"bp")+"／月","一個月升 10bp",fmt(10-m)+"bp","y",(10-m)/30,"資金成本開始墊高");
      else add("y10","10 年期殖利率",lv?fmt(v,2)+"%":chgText(m,"bp")+"／月",lv?"升破 5.25%":"一個月升超過 30bp",lv?fmt(a,2)+" 個百分點":fmt(30-m)+"bp","r",Math.min(a,b)/.3,"企業融資變貴，資金可能從股市回流債市"); }
    else add("y10","10 年期殖利率",`${fmt(v,2)}%，${chgText(m,"bp")}／月`,"低於 5.25%，而且月升幅在 30bp 內","—","y",1,"資金成本壓力減輕"); }
  if (res.dxy){ const m = S.dxy.chg_1m, n = chgText(m,"%")+"／月";
    if (m<-1) add("dxy","美元指數",n,"月跌幅縮到 1% 內",fmt(-1-m,1)+" 個百分點","y",(-1-m)/2,"資金停止流出美元");
    else if (m<=1) add("dxy","美元指數",n,"一個月漲超過 1%",fmt(1-m,1)+" 個百分點","r",(1-m)/2,"資金回流美國，新興市場承壓");
    else add("dxy","美元指數",n,"月漲幅縮到 1% 內",fmt(m-1,1)+" 個百分點","y",(m-1)/2,"資金回流美國的力道減弱"); }
  if (res.gold){ const m = S.gold.chg_1m, n = chgText(m,"%")+"／月";
    if (m<2) add("gold","黃金",n,"一個月漲 2%",fmt(2-m,1)+" 個百分點","y",(2-m)/3,"開始有資金避險");
    else if (m<=5) add("gold","黃金",n,"一個月漲超過 5%",fmt(5-m,1)+" 個百分點","r",(5-m)/3,"資金明顯轉進避險");
    else add("gold","黃金",n,"月漲幅縮到 5% 內",fmt(m-5,1)+" 個百分點","y",(m-5)/3,"避險潮開始降溫"); }
  if (res.oil){ const m = S.oil.chg_1m, n = chgText(m,"%")+"／月", first = oilCause==="demand"?15:5;
    if (m<-15) add("oil","原油",n,"月跌幅縮到 15% 內",fmt(-15-m,1)+" 個百分點","g",(-15-m)/10,"需求崩壞的疑慮減輕");
    else if (m<=first && m+15<first-m) add("oil","原油",n,"一個月跌超過 15%",fmt(m+15,1)+" 個百分點","r",(m+15)/10,"市場擔心需求消失，可能是衰退");
    else if (m<=first) add("oil","原油",n,`一個月漲超過 ${first}%`,fmt(first-m,1)+" 個百分點","y",(first-m)/10,oilCause==="demand"?"漲太快，好消息也會變成本壓力":"成本壓力上升，推高通膨");
    else if (oilCause==="demand") add("oil","原油",n,"月漲幅縮到 15% 內",fmt(m-15,1)+" 個百分點","g",(m-15)/10,"漲勢回到需求能消化的範圍");
    else if (m<=15) add("oil","原油",n,"一個月漲超過 15%",fmt(15-m,1)+" 個百分點","r",(15-m)/10,"供給衝擊，逼央行收緊");
    else add("oil","原油",n,"月漲幅縮到 15% 內",fmt(m-15,1)+" 個百分點","y",(m-15)/10,"供給衝擊開始退潮"); }
  return out.sort((a,b) => a.near-b.near);
}

/* 五盞燈合起來的結論 */
function analyzeGauges(){
  const S = DATA.series, res = {};
  DEF.forEach(d => { if (S[d.id]) res[d.id] = d.judge(S[d.id]); });
  const cs = DEF.map(d => res[d.id]?.c), nG = cs.filter(c=>c==="g").length, nR = cs.filter(c=>c==="r").length;
  const total = nG-nR, V = res.vix?.c, Au = res.gold?.c, calm = V==="g" && Au==="g";
  const T = triggers(res), full = cs.every(Boolean);
  const names = {dxy:"美元走強", y10:"利率上升", oil:S.oil?.chg_1m<-15?"油價崩跌":"油價急漲"};
  const tight = ["dxy","y10","oil"].filter(k => res[k]?.c==="r").map(k => names[k]);

  let head, act, change;
  if (!full){ head = "部分指標沒有資料，先不下結論"; act = "等資料補齊再判斷。"; change = "資料恢復後會自動重新判斷。"; }
  else if (nR>=4 || total<=-3){ head = "壓力同步，風險偏好正在收縮";
    act = "先降低整體曝險，不要逆勢摸底。留意黃金與短債是否持續有資金流入。";
    change = "VIX 衝到極端值後開始回落，加上美元或利率其中一個轉弱，才算壓力見頂。"; }
  else if (nG>=4 || total>=3){ head = "順風同步，環境有利股市";
    act = "可以順勢持有，但先設好停損或部位上限。VIX 低的時候保險便宜，可以順手買一些保護。";
    change = "殖利率和美元通常先轉向。其中一個轉紅燈，順風就要打折。"; }
  else if (calm && tight.length){ head = `市場很平靜，但${tight.join("、")}正在收緊資金`;
    act = "不急著押方向，也不要因為 VIX 低就追高。對利率敏感的部位（高估值成長股、高負債企業、長天期債券）先控制比重；美元走強時，新興市場與商品不宜加碼。";
    change = "變壞：VIX 升破 18、黃金同時轉漲，代表情緒追上了資金面，可能轉為同步偏空。變好：美元和殖利率一起回落。"; }
  else if (V==="r"){ head = "市場在恐慌，但其他指標還沒全面轉壞";
    act = "先控制部位，不急著抄底。看恐慌是短暫事件，還是會拖累其他指標。";
    change = "VIX 回到 25 以下算降溫；如果美元和黃金接著一起漲，就是避險潮成形。"; }
  else if (V==="g" && Au && Au!=="g"){ head = "表面平靜，但有資金在買黃金避險";
    act = "部位維持中性。股市和黃金一起漲時，先查是通膨疑慮還是避險。";
    change = "股市轉跌而黃金續漲，幾乎可以確定風險偏好在反轉。"; }
  else if (V==="y"){ head = tight.length ? `情緒開始緊張，${tight.join("、")}也在加壓` : "情緒開始緊張，方向還不明確";
    act = "部位維持中性或略減，等第二、第三個指標確認方向。";
    change = "VIX 升破 25 就是全面緊張；回到 18 以下才算恢復平靜。"; }
  else { head = "訊號分歧，方向還沒有收斂";
    act = "部位維持中性，不急著做方向。"; change = "看哪一組先轉向，再等第二、第三個指標確認。"; }

  const pts = [];
  if (full){
    const m = id => S[id].chg_1m, mv = (v,u,a,b) => `${v>=0?a:b} ${u==="bp"?Math.abs(Math.round(v))+"bp ":fmt(Math.abs(v),1)+"%"}`;
    const mood = V==="g" ? `情緒面平靜：VIX ${fmt(S.vix.val,1)}` : `情緒面${V==="r"?"恐慌":"偏緊張"}：VIX ${fmt(S.vix.val,1)}`;
    const au = Au==="g" ? "，黃金也沒有避險買盤。" : `，黃金一個月漲 ${fmt(m("gold"),1)}%，有人在避險。`;
    const squeeze = [res.dxy.c,res.y10.c].filter(c=>c==="r").length, soft = [res.dxy.c,res.y10.c].filter(c=>c==="g").length;
    const fund = `資金面${squeeze?"偏緊":soft===2?"寬鬆":"中性"}：美元一個月${mv(m("dxy"),"%","漲","跌")}，10 年期殖利率${mv(m("y10"),"bp","升","降")}到 ${fmt(S.y10.val,2)}%。`;
    const o = m("oil"), cost = `油價${mv(o,"%","漲","跌")}，${o<-15?"跌得太急，要擔心需求。":o<-3?"成本壓力減輕。":o<=5?"成本變化不大。":oilCause==="demand"?"但你選的是需求推升，算經濟擴張。":"成本壓力上升。"}`;
    pts.push(["為什麼這樣判斷", mood+au+fund+cost]);
    pts.push(["最接近變燈的", T.slice(0,2).map(t => `${t.name}${/[A-Z]$/.test(t.name)?" ":""}現在 ${t.now}，${t.cond} 就轉${LBL[t.to]}${t.gap==="—"?"":`，還差 ${t.gap}`}。`).join("")]);
  }
  pts.push(["現在怎麼做", act], ["什麼會改變判斷", change]);
  if (full){
    const doubt = [];
    if (V==="g" && S.vix.val>=17) doubt.push("VIX 就在門檻邊上，今天的綠燈隨時可能變黃。");
    if (S.oil.chg_1m<-5 && S.oil.chg_1m>=-15) doubt.push("油價下跌我當成成本減輕，但如果是因為需求變弱，意思就相反。");
    if (S.oil.chg_1m>5) doubt.push("油價上漲是供給還是需求造成的，要你在原油卡片裡選，選錯會影響燈號。");
    doubt.push("燈號主要看近一個月的變化，突發事件會慢一步才反映。");
    pts.push(["我可能看錯的地方", doubt.slice(0,2).join("")]);
  }
  return {res, total, nG, nR, T, head, pts};
}

/* ───── 說明層：為什麼、傳導規則 ───── */
const WHY = {
  vix:  {t:"VIX 是市場為「保險」付的價格。風險偏好下降時，資金會同時做兩件事：回收美元流動性（美元↑），以及買黃金避險（黃金↑）。所以看 VIX 時，要一起看美元和黃金有沒有跟著動。",
         l:[["risk-dxy","風險偏好下降 → 美元↑"],["risk-gold","黃金的避險屬性"]]},
  dxy:  {t:"美元強弱主要看兩件事：利差（美國利率相對較高，資金往美元停靠）和風險（恐慌時全球回收美元）。美元走強通常壓制黃金與原油，因為兩者都以美元計價；但供給型的油價上漲是例外。",
         l:[["dxy","美元的兩個驅動力"],["dxy-gold","美元↑ → 黃金↓"],["dxy-oil","美元↑ → 原油↓（與例外）"],["y2-dxy","短端利率↑ → 美元↑"]]},
  oil:  {t:"油價對通膨是推力、對成長是阻力。油價↑ 會推升 CPI／PCE 與通膨預期，讓 Fed 更偏鷹（2Y↑）；油價一直噴還會讓長債要求更多期限溢酬（10Y↑）。如果是供給出問題，不論市場怕通膨還是怕打仗，通常都會買美元；需求推升的上漲則不一定。",
         l:[["oil-cpi","油價↑ → 通膨預期↑"],["oil-y2","油價↑ → Fed 偏鷹 → 2Y↑"],["oil-y10","油價↑ → 期限溢酬 → 10Y↑"],["oil-dxy","油價↑ → 美元↑？看是哪一種劇本"]]},
  gold: {t:"黃金不生利息，最怕的是「實質利率」上升，以及美元同時走強。殖利率上漲但黃金也漲，通常代表通膨預期漲得更多、實質利率反而下降。股市跌、黃金漲，則代表資金在避險。",
         l:[["gold","美元與實質利率一起走強，黃金就承壓"],["real-rate","實質利率 = 名目 − 通膨預期"],["real-gold","實質利率↑ → 黃金↓"]]},
  y10:  {t:"短端（2Y）看 Fed，長端（10Y）看未來短端利率的預期，再加上期限溢酬。兩者背離時最值得注意：Fed 按兵不動、長端照樣狂噴，通常是財政赤字、發債量或通膨不確定性在推升期限溢酬。",
         l:[["short-long","短端與長端的差別（借錢的比喻）"],["term-premium","期限溢酬的三個來源"],["curve","殖利率曲線的四個階段"]]}
};
const TH = {pct:0.5, gold:1, oil:3, bp:10};
const up = (id,th)=>{ const v=DATA?.series[id]?.chg_1m; return has(v) && v>th; };
const dn = (id,th)=>{ const v=DATA?.series[id]?.chg_1m; return has(v) && v<-th; };
const known = (...ids)=> ids.every(id=>has(DATA?.series[id]?.chg_1m));
const C = (id,u)=>{ const s=DATA.series[id]; return s? chgText(s.chg_1m,u):"—"; };
const NA = {s:"na", t:"這項數據還在累積，下次自動更新後就會判讀。"};

const isFear = ()=> DATA.series.vix.val>20 || up("vix",15);

// 只給傳導地圖用的單線判讀：一條線一個結論，不和上面的清單共用
const beChg = ()=> DATA.series.y10.chg_1m - DATA.series.real10.chg_1m;
const beTxt = ()=> `推算通膨預期 ${sgn(beChg())}${Math.round(beChg())}bp`;
const EDGE_RULES = {
  "e-oil-infl"(){
    if(!known("oil","y10","real10")) return NA;
    const b=beChg(), d=`原油近一月 ${C("oil","%")}、${beTxt()}。`, o=up("oil",TH.oil)?1:dn("oil",TH.oil)?-1:0, i=b>TH.bp?1:b<-TH.bp?-1:0;
    if(!o||!i) return {s:"none",t:d+(o?"油價有動，但通膨預期的變化未達 10bp。":"油價沒有明顯變化。")};
    return o===i?{s:"hit",t:d+"符合：通膨預期跟著油價同方向走。"}:{s:"exc",t:d+"例外：通膨預期和油價反方向。"}; },
  "e-infl-y2"(){
    if(!known("y2","y10","real10")) return NA;
    const b=beChg(), d=`${beTxt()}、2Y 近一月 ${C("y2","bp")}。`, i=b>TH.bp?1:b<-TH.bp?-1:0, y=up("y2",TH.bp)?1:dn("y2",TH.bp)?-1:0;
    if(!i||!y) return {s:"none",t:d+(i?"通膨預期有動，但短端沒有明顯反應。":"通膨預期的變化未達 10bp。")};
    return i===y?{s:"hit",t:d+"符合：短端跟著通膨預期同方向走。"}:{s:"exc",t:d+"例外：短端和通膨預期反方向。"}; },
  "e-risk-dxy"(){ return riskEdge("dxy",TH.pct,"美元"); },
  "e-risk-gold"(){ return riskEdge("gold",TH.gold,"黃金"); },
};
function riskEdge(id,th,name){
  if(!known("vix",id)) return NA;
  const d=`VIX ${fmt(DATA.series.vix.val,1)}（近一月 ${C("vix","%")}）、${name} ${C(id,"%")}。`;
  if(!isFear()) return {s:"none",t:d+"情緒平穩，沒有避險潮。"};
  return up(id,th)?{s:"hit",t:d+`符合：情緒緊張，${name}得到避險買盤。`}:{s:"exc",t:d+`例外：情緒緊張，但資金沒有流向${name}。`};
}

const RULES = [
  {id:"r-dxy-gold", title:"美元↑ → 黃金↓", note:"dxy-gold", f(){
    if(!known("dxy","gold")) return NA;
    const d=`美元近一月 ${C("dxy","%")}、黃金 ${C("gold","%")}。`;
    if(up("dxy",TH.pct)&&dn("gold",TH.gold)) return {s:"hit",t:d+"符合：以美元計價的黃金受到強美元壓制。"};
    if(up("dxy",TH.pct)&&up("gold",TH.gold)) return {s:"exc",t:d+"例外：兩者同漲，代表避險或通膨疑慮蓋過了美元的壓力。"};
    if(dn("dxy",TH.pct)&&up("gold",TH.gold)) return {s:"hit",t:d+"反向也符合：美元轉弱，黃金得到支撐。"};
    if(dn("dxy",TH.pct)&&dn("gold",TH.gold)) return {s:"exc",t:d+"例外：美元轉弱但黃金也跌，通常是實質利率上升或避險需求消退。"};
    if(up("dxy",TH.pct)||dn("dxy",TH.pct)) return {s:"none",t:d+"美元有動，但黃金沒有明顯反應。"};
    return {s:"none",t:d+"美元沒有明顯的方向。"};}},
  {id:"r-dxy-oil", title:"美元↑ → 原油↓（供給型例外）", note:"dxy-oil", f(){
    if(!known("dxy","oil")) return NA;
    const d=`美元近一月 ${C("dxy","%")}、原油 ${C("oil","%")}。`;
    if(up("dxy",TH.pct)&&dn("oil",TH.oil)) return {s:"hit",t:d+"符合：美元計價的壓制效果在發揮作用。"};
    if(up("dxy",TH.pct)&&up("oil",TH.oil)) return {s:"exc",t:d+"例外：美元和油價一起漲，油價由供給面（地緣政治、減產、航運）主導，跟美元關係不大。"};
    return {s:"none",t:d+"目前沒有明顯的美元壓制油價現象。"};}},
  {id:"r-y2-dxy", title:"短端 2Y↑ → 美元↑", note:"y2-dxy", f(){
    if(!known("y2","dxy")) return NA;
    const d=`2Y 近一月 ${C("y2","bp")}、美元 ${C("dxy","%")}。`;
    if(up("y2",TH.bp)&&up("dxy",TH.pct)) return {s:"hit",t:d+"符合：市場押注 Fed 偏鷹，利差擴大，資金回流美元。"};
    if(up("y2",TH.bp)&&dn("dxy",TH.pct)) return {s:"exc",t:d+"例外：短端上升但美元轉弱，可能是其他國家升息更快，或市場擔心美國本身。"};
    if(dn("y2",TH.bp)&&dn("dxy",TH.pct)) return {s:"hit",t:d+"反向也符合：降息預期升溫，美元轉弱。"};
    if(dn("y2",TH.bp)&&up("dxy",TH.pct)) return {s:"exc",t:d+"例外：短端下跌但美元走強，推升美元的不是美國利率，比較可能是避險需求，或其他國家更弱。"};
    if(up("y2",TH.bp)||dn("y2",TH.bp)) return {s:"none",t:d+"短端有動，但美元沒有明顯反應。"};
    return {s:"none",t:d+"短端沒有明顯變化。"};}},
  {id:"r-oil-y2", title:"油價↑ → 通膨預期↑ → Fed 偏鷹 → 2Y↑", note:"oil-y2", f(){
    if(!known("oil","y2")) return NA;
    const d=`原油近一月 ${C("oil","%")}、2Y ${C("y2","bp")}。`;
    if(up("oil",TH.oil)&&up("y2",TH.bp)) return {s:"hit",t:d+"符合：油價推升通膨預期，市場提高升息機率，短端先動。"};
    if(up("oil",TH.oil)&&!up("y2",TH.bp)) return {s:"exc",t:d+"油價漲但短端沒跟：市場認為這波油價是暫時的，或 Fed 不會為此動作。"};
    if(dn("oil",TH.oil)&&dn("y2",TH.bp)) return {s:"hit",t:d+"反向也符合：油價回落，通膨壓力減輕，市場降低升息預期，短端跟著下滑。"};
    if(dn("oil",TH.oil)&&up("y2",TH.bp)) return {s:"exc",t:d+"例外：油價回落但短端上升，市場擔心的是油價以外的通膨或 Fed 立場。"};
    if(dn("oil",TH.oil)) return {s:"none",t:d+"油價回落，但短端沒有明顯反應。"};
    return {s:"none",t:d+"油價沒有明顯變化。"};}},
  {id:"r-term", title:"期限溢酬↑ → 長端漲得比短端多", note:"term-premium", f(){
    if(!known("y10","y2")) return NA;
    const gap = DATA.series.y10.chg_1m - DATA.series.y2.chg_1m;
    const d=`10Y 近一月 ${C("y10","bp")}、2Y ${C("y2","bp")}。`;
    if(up("y10",TH.bp)&&gap>5) return {s:"hit",t:d+`長端比短端多漲 ${Math.round(gap)}bp（熊市陡峭化）：推升長端的多半不是 Fed 近期動向，而是期限溢酬，例如發債量、赤字或通膨不確定性。`};
    if(up("y2",TH.bp)&&gap<-5) return {s:"none",t:d+`短端漲得比長端多（平坦化）：這波主要是 Fed 預期在推，看不出期限溢酬在推升長端。`};
    if(Math.abs(gap)>5) return {s:"none",t:d+`兩者差 ${Math.round(Math.abs(gap))}bp，但不是由長端上漲造成，看不出期限溢酬在推升。`};
    return {s:"none",t:d+"長短端大致同步。"};}},
  {id:"r-real", title:"殖利率上升是哪一種？（名目 = 實質 + 通膨預期）", note:"real-rate", f(){
    if(!known("y10","real10")) return NA;
    const n=DATA.series.y10.chg_1m, r=DATA.series.real10.chg_1m, be=n-r;
    const d=`10Y 名目 ${C("y10","bp")}、實質（TIPS）${C("real10","bp")}，推算通膨預期 ${sgn(be)}${Math.round(be)}bp。`;
    if(n>TH.bp && r>=be) return {s:"hit",t:d+"偏向劇本 B（實質緊縮型）：上漲主要來自實質利率，對黃金最不利。"};
    if(n>TH.bp) return {s:"hit",t:d+"劇本 A（通膨型）：上漲主要來自通膨預期，實質利率漲得少，黃金不一定跌。"};
    if(n<-TH.bp) return {s:"none",t:d+`名目殖利率在下降，降幅主要來自${r<=be?"實質利率":"通膨預期"}，這條規則只判斷上升的情況。`};
    return {s:"none",t:d+"名目殖利率沒有明顯變化。"};}},
  {id:"r-real-gold", title:"實質利率↑ → 黃金↓", note:"real-gold", f(){
    if(!known("real10","gold")) return NA;
    const d=`TIPS 實質利率近一月 ${C("real10","bp")}、黃金 ${C("gold","%")}。`;
    if(up("real10",TH.bp)&&dn("gold",TH.gold)) return {s:"hit",t:d+"符合：持有黃金的機會成本上升。"};
    if(up("real10",TH.bp)&&up("gold",TH.gold)) return {s:"exc",t:d+"例外：實質利率上升黃金卻漲，通常是避險或央行買盤在支撐。"};
    if(dn("real10",TH.bp)&&up("gold",TH.gold)) return {s:"hit",t:d+"反向也符合：實質回報變差，黃金容易走強。"};
    if(dn("real10",TH.bp)&&dn("gold",TH.gold)) return {s:"exc",t:d+"例外：實質利率下降黃金卻跌，代表有其他力量蓋過它，常見的是美元走強。"};
    if(up("real10",TH.bp)||dn("real10",TH.bp)) return {s:"none",t:d+"實質利率有動，但黃金沒有明顯反應。"};
    return {s:"none",t:d+"實質利率沒有明顯變化。"};}},
  {id:"r-risk", title:"風險偏好下降 → 美元↑、黃金↑、股市↓", note:"risk-dxy", f(){
    if(!known("vix","spx")) return NA;
    const v=DATA.series.vix, d=`VIX ${fmt(v.val,1)}（近一月 ${C("vix","%")}）、S&P 500 ${C("spx","%")}。`;
    const fear = isFear();
    const gd=up("gold",TH.gold), ud=up("dxy",TH.pct);
    if(fear && dn("spx",2) && (gd||ud)) return {s:"hit",t:d+`符合：${up("vix",15)?"恐慌升溫":"情緒仍然緊張"}，股市下跌，避險資金流向${gd&&ud?"美元與黃金":ud?"美元，但沒有流向黃金":"黃金，但沒有流向美元"}。`};
    if(fear) return {s:"exc",t:d+"情緒緊張，但資金還沒有明顯往避險資產移動。"};
    return {s:"none",t:d+"情緒平穩，沒有避險潮。"};}},
];

function curveStage(){
  const c=DATA.series.curve; if(!c) return {k:"—",t:"資料累積中。"};
  const cm=c.chg_1m;
  if (c.val<0) return {k:"第二階段｜過熱期（倒掛）",t:"10Y−2Y 為負，短端高於長端，代表市場預期景氣接近尾聲，資金開始陸續退出高風險資產。"};
  if (has(cm) && cm>10 && dn("y2",TH.bp)) return {k:"第三階段｜衰退期（牛市陡峭化）",t:"短端因降息預期下跌、曲線變陡，債券的避險價值浮現，通常債優於股。"};
  if (has(cm) && cm>10) return {k:"熊市陡峭化（期限溢酬推升）",t:"曲線變陡，但主要是長端在漲而非短端在跌，屬於期限溢酬型的壓力，不是典型的衰退期。"};
  if (has(cm) && cm<-10) return {k:"第一階段｜成長期（走平）",t:"短端追上長端、曲線走平，通常是央行緩步升息的階段，股優於債。"};
  if (c.val>1) return {k:"第四階段｜復甦期（偏陡）",t:"利差維持高檔、曲線偏陡，通常是寬鬆後的復甦階段，股債齊揚。"};
  return {k:"曲線正常、變化不大",t:"利差為正但不大，最近一個月沒有明顯的平坦化或陡峭化。"};
}

/* 傳導的一句話主線與重點 */
function analyzeFlow(){
  const R = {}; RULES.forEach(r => { R[r.id] = r.f(); }); Object.entries(EDGE_RULES).forEach(([k,f]) => { R[k] = f(); });
  const hit = RULES.filter(r => R[r.id].s==="hit"), exc = RULES.filter(r => R[r.id].s==="exc");
  const cause = hit.filter(r => r.id!=="r-real" && r.id!=="r-term");   // 這兩條是分類，不是因果
  const dUp = up("dxy",TH.pct), dDn = dn("dxy",TH.pct), g = up("gold",TH.gold)?1:dn("gold",TH.gold)?-1:0, o = up("oil",TH.oil)?1:dn("oil",TH.oil)?-1:0;
  const lead = R["r-y2-dxy"].s==="hit" ? (dUp?"短端利率上升帶動美元走強":"短端利率下降帶動美元轉弱") : dUp?"美元走強":dDn?"美元轉弱":"";
  let head;
  if (dUp) head = lead+(g<0&&o<0?"，壓住了黃金和原油":g<0?"，壓住了黃金":o<0?"，壓住了原油":g>0&&o>0?"，但黃金和原油照漲":g>0?"，但黃金照漲":o>0?"，但原油照漲":"，黃金和原油還沒反應");
  else if (dDn) head = lead+(g>0&&o>0?"，黃金和原油跟著漲":g>0?"，黃金跟著漲":o>0?"，原油跟著漲":g<0||o<0?`，但${g<0&&o<0?"黃金和原油":g<0?"黃金":"原油"}還是跌`:"，黃金和原油還沒反應");
  else head = exc.length ? "美元沒有方向，有例外值得研究" : "美元沒有方向，傳導不明顯";
  const pts = [["整體狀況", `${RULES.length} 條規則裡，${hit.length} 條應驗、${exc.length} 條例外，其餘不明顯。${cause.length?`應驗的有：${cause.map(r=>r.title.replace(/（.*?）/g,"")).join("；")}（同時反向也算）。`:""}`]];
  pts.push(["最值得研究的例外", exc.length ? exc.map(r => R[r.id].t).join("<br>") : "目前沒有例外，市場照課本走。"]);
  pts.push(["這次利率是哪一種", [R["r-real"].t, R["r-term"].s==="na"?"":R["r-term"].t.replace(/^.*?。/,"")].filter(Boolean).join("")]);
  const c = curveStage(); pts.push(["曲線在哪個階段", `${c.k}。${c.t}`]);
  pts.push(["我可能看錯的地方", "這裡比對的是近一個月有沒有同方向走。同方向不代表一定是前者造成後者，也可能兩個都被第三件事推動。"]);
  return {R, hit, exc, head, pts};
}

async function loadGauges(){
  try{ const r = await fetch("data.json?ts="+Date.now(),{cache:"no-store"}); if (!r.ok) throw new Error(r.status); DATA = await r.json(); return true; }
  catch(e){ return false; }
}
function asOf(){
  const t = new Date(DATA.updated), h = (Date.now()-t)/36e5;
  const s = t.toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false,month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
  return `報價更新於台北時間 ${s}（${h<1?"不到 1 小時前":Math.floor(h)+" 小時前"}）`+(h>=72?`<span class="warn">　資料已 ${Math.floor(h/24)} 天沒更新，請檢查 GitHub Actions</span>`:"");
}
