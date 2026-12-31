#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
fetch_signals.py — 投資總判斷頁的補充數據（GitHub Actions 排程執行，接在 fetch_gauges.py 之後）

寫出同目錄的 signals.json。這裡只放數字，燈號門檻在 desk.js。
來源：Yahoo Finance、FRED、美國 CFTC 公開報告 API、證交所 OpenAPI、經濟部統計處開放資料、OECD、美國 SEC、
irates.today（DTCC 公開成交，註明出處可用）、GetDeploying（CC BY 4.0）。
某項抓不到就沿用上一版；desk.js 會依日期判斷是否過期。僅用標準函式庫。
"""
import csv, io, json, math, os, statistics, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from fetch_gauges import http_get, fred_api, MONTH

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "signals.json")
QTR, DAYS = 63, 60          # 一季的交易日數；象限軌跡畫幾天
YAHOO = {"rb": "RB=F", "ho": "HO=F", "cl": "CL=F", "copper": "HG=F", "sox": "^SOX", "spx": "^GSPC", "xly": "XLY",
         "xlp": "XLP", "iwm": "IWM", "sphb": "SPHB", "splv": "SPLV", "jpy": "JPY=X", "vix": "^VIX"}
FRED = {"infl5y": "T5YIFR", "hy": "BAMLH0A0HYM2", "ig": "BAMLC0A0CM", "ccc": "BAMLH0A3HYC", "bb": "BAMLH0A1HYBB",
        "fed": "DFEDTARU", "ecb": "ECBDFR", "boj": "IRSTCI01JPM156N"}
COT_URL = "https://publicreporting.cftc.gov/resource/gpe5-46if.json?" + urllib.parse.urlencode(
    {"cftc_contract_market_code": "098662", "$order": "report_date_as_yyyy_mm_dd DESC", "$limit": "26"})
TWSE_URL = "https://openapi.twse.com.tw/v1/opendata/t187ap05_L"
MOEA_URL = "https://service.moea.gov.tw/EE520/opendata/" + urllib.parse.quote("經濟部統計處_外銷訂單_電子產品.csv")

OECD_URL = ("https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,/G20.M.LI.IX._Z.AA.IX._Z.H?startPeriod="
            "{}&dimensionAtObservation=AllDimensions&format=csvfile")
H100_URL = "https://getdeploying.com/dataset/gpu-prices/nvidia-h100.csv"
CDS_URL = "https://irates.today/name/{}.csv"
SEC_URL = "https://data.sec.gov/api/xbrl/companyconcept/CIK{:010d}/us-gaap/{}.json"
PPE, OCF = "PaymentsToAcquirePropertyPlantAndEquipment", "NetCashProvidedByUsedInOperatingActivities"
CLOUD = {"Microsoft": (789019, PPE), "Alphabet": (1652044, PPE), "Amazon": (1018724, "PaymentsToAcquireProductiveAssets"),
         "Meta": (1326801, PPE), "Oracle": (1341439, PPE)}

def get(url):
    """新來源一律用一般名稱表明是自動程式，不冒充瀏覽器，也不帶個人資料"""
    req = urllib.request.Request(url, headers={"User-Agent": "market-dashboard/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode("utf-8", errors="replace")

def day(d, n=0):
    return (datetime.strptime(d, "%Y-%m-%d") + timedelta(days=n)).strftime("%Y-%m-%d")

def yahoo(sym):
    r = json.loads(http_get("https://query1.finance.yahoo.com/v8/finance/chart/" + urllib.parse.quote(sym)
                            + "?range=2y&interval=1d", retries=2, timeout=20))["chart"]["result"][0]
    return {datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d"): float(c)
            for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]) if c is not None}

def fred(sid):
    return dict(fred_api(sid, sort_order="desc", limit=600))

def roc_month(t):
    """民國年月（11511、07301）→ 2026-11"""
    return f"{int(t[:-2]) + 1911}-{t[-2:]}"

def parse_cot(rows):
    out = []
    for r in rows:
        oi = float(r["open_interest_all"])
        net = sum(float(r[k + "_positions_long"]) - float(r[k + "_positions_short"]) for k in ("asset_mgr", "lev_money"))
        out.append((r["report_date_as_yyyy_mm_dd"][:10], net / oi * 100))
    out.sort()
    return {"d": out[-1][0], "v": round(out[-1][1], 1), "hi": round(max(v for _, v in out), 1), "n": len(out)}

def parse_twse(rows):
    r = next(r for r in rows if r["公司代號"] == "2330")
    now, ago = float(r["營業收入-當月營收"]), float(r["營業收入-去年當月營收"])
    return {"d": roc_month(r["資料年月"]), "yoy": round((now / ago - 1) * 100, 1), "v": round(now / 1e5)}   # 千元 → 億元

def parse_moea(txt):
    m = {}
    for r in csv.reader(io.StringIO(txt.lstrip("\ufeff"))):
        if len(r) >= 5 and r[1] == "電子產品" and r[2].isdigit():
            m[roc_month(r[2])] = float(r[3])
    last = max(m); ago = f"{int(last[:4]) - 1}{last[4:]}"
    return {"d": last, "yoy": round((m[last] / m[ago] - 1) * 100, 1), "v": round(m[last] / 100)}   # 百萬 → 億美元

def parse_cli(txt):
    """OECD 綜合領先指標（G20）。100 是長期平均；fall 是連續下滑幾個月"""
    m = {r["TIME_PERIOD"]: float(r["OBS_VALUE"]) for r in csv.DictReader(io.StringIO(txt)) if r.get("OBS_VALUE")}
    v = [m[k] for k in sorted(m)]; fall = 0
    while fall < len(v) - 1 and v[-1 - fall] < v[-2 - fall]: fall += 1
    return {"d": max(m), "v": round(v[-1], 2), "m3": round(v[-1] - v[-4], 2), "fall": fall}

def parse_h100(txt, today):
    """各家雲端隨選牌價的中位數。本週還會變動，只用已經結束的週"""
    def pick(kind):
        return {r["date"]: float(r["provider_median_price"]) for r in csv.DictReader(io.StringIO(txt))
                if r["billing_type"] == kind and r["provider_median_price"] and day(r["date"], 7) <= today}
    s = pick("ON_DEMAND"); spot = pick("SPOT"); last = max(s)
    pc = lambda x, w: round((x[last] / x[day(last, -7 * w)] - 1) * 100, 1)
    return {"d": last, "v": round(s[last], 2), "m1": pc(s, 4), "m3": pc(s, 13), "spot": round(spot[last], 2) if last in spot else None}

def parse_cds(txt):
    """五年期違約保險的實際成交。沒有成交的日子是空白，所以要帶著日期看"""
    s = {r[0]: float(r[1]) for r in csv.reader(io.StringIO(txt)) if len(r) > 1 and r[0][:2] == "20" and r[1]}
    last = max(s); old = [d for d in s if d <= day(last, -90)]
    return {"d": last, "v": round(s[last]), "ago": round(s[max(old)]) if old else None}

def ttm(rows, upto="9999"):
    """近四季合計。10-Q 的現金流是年初至今累計：上一整年 ＋ 今年累計 − 去年同期累計"""
    m = {}
    for r in sorted(rows, key=lambda r: r["filed"]):
        if r["end"] <= upto: m[(r["start"], r["end"])] = r["val"]
    span = lambda k: (datetime.strptime(k[1], "%Y-%m-%d") - datetime.strptime(k[0], "%Y-%m-%d")).days
    year = [k for k in m if 350 <= span(k) <= 380]
    end = max(k[1] for k in m); full = [k for k in year if k[1] == end]
    if full: return end, m[full[0]]
    fy = max(year, key=lambda k: k[1])
    now = (day(fy[1], 1), end)
    ago = [k for k in m if k[0] == fy[0] and abs(span(k) - span(now)) <= 5]
    return end, m[fy] + m[now] - m[ago[0]]

def capex():
    now, old, ends, by = [0, 0], [0, 0], [], {}
    for name, (cik, tag) in CLOUD.items():
        pair, prev = [], []
        for t in (tag, OCF):
            rows = json.loads(get(SEC_URL.format(cik, t)))["units"]["USD"]; time.sleep(.2)
            end, v = ttm(rows); pair.append((end, v)); prev.append(ttm(rows, day(end, -350))[1])
        if pair[0][0] != pair[1][0]: raise ValueError(f"{name} 兩個欄位的期間不同")
        ends.append(pair[0][0]); by[name] = round(pair[0][1] / pair[1][1] * 100)
        for i in (0, 1): now[i] += pair[i][1]; old[i] += prev[i]
    return {"d": min(ends), "v": round(now[0] / now[1] * 100), "ago": round(old[0] / old[1] * 100),
            "usd": round(now[0] / 1e8), "by": by}

def align(days, *series):
    """對齊到同一組交易日，缺的沿用前一筆；開頭還沒有資料的日子捨去"""
    last, out = [None] * len(series), []
    keys = sorted(set(days).union(*series)); want = set(days)
    for d in keys:
        last = [s.get(d, l) for s, l in zip(series, last)]
        if d in want and None not in last:
            out.append((d, last[:]))
    return out

def momentum(rows, f, i):
    """近一月與近一季的變化，各除以同樣天數的平常波動（近一年日變化標準差 × √天數）後平均。+1 約等於一個標準差的上漲"""
    v = [f(x) for _, x in rows[i - 252:i + 1]]
    sd = statistics.pstdev(b - a for a, b in zip(v, v[1:]))
    return sum((v[-1] - v[-1 - n]) / (sd * math.sqrt(n)) for n in (MONTH, QTR)) / 2 if sd else 0.0

def quadrant(P):
    """景氣：銅、裂解價差、非必需/必需消費、小型股/大盤。風險：VIX、高收益債利差、低評級利差、高波動/低波動股"""
    now = datetime.now(timezone.utc)
    cut = now.strftime("%Y-%m-%d") if now.hour >= 22 else (now - timedelta(days=1)).strftime("%Y-%m-%d")   # 只用收盤後的日子
    days = [d for d in P["spx"] if d <= cut]
    ks = ["copper", "rb", "ho", "cl", "xly", "xlp", "iwm", "spx", "vix", "hy", "ccc", "bb", "sphb", "splv"]
    rows = align(days, *(P[k] for k in ks)); ix = {k: i for i, k in enumerate(ks)}
    g = lambda k: (lambda x: x[ix[k]])
    ratio = lambda a, b: (lambda x: math.log(x[ix[a]] / x[ix[b]]))
    growth = [lambda x: math.log(x[ix["copper"]]), lambda x: crack(*(x[ix[k]] for k in ("rb", "ho", "cl"))), ratio("xly", "xlp"), ratio("iwm", "spx")]
    risk = [lambda x: -math.log(x[ix["vix"]]), lambda x: -g("hy")(x), lambda x: g("bb")(x) - g("ccc")(x), ratio("sphb", "splv")]
    if len(rows) < 252 + DAYS:
        raise ValueError(f"象限資料只有 {len(rows)} 天")
    score = lambda fs, i: round(100 * math.tanh(sum(momentum(rows, f, i) for f in fs) / len(fs)), 1)
    return [{"d": rows[i][0], "g": score(growth, i), "r": score(risk, i)} for i in range(len(rows) - DAYS, len(rows))]

def crack(rb, ho, cl):
    """3-2-1 裂解價差，美元/桶"""
    return (2 * rb * 42 + ho * 42) / 3 - cl

def chg(s, n, pct=True):
    v = [s[d] for d in sorted(s)]
    a = v[-1 - n] if len(v) > n else v[0]
    return round((v[-1] / a - 1) * 100, 1) if pct else round(v[-1] - a, 2)

def since(s, days):
    """距今 days 天前（日曆日）的值，用在政策利率"""
    last = max(s); t = (datetime.strptime(last, "%Y-%m-%d") - timedelta(days=days)).strftime("%Y-%m-%d")
    return round(s[last] - s[max([d for d in s if d <= t] or [min(s)])], 2)

def build(prev):
    items, P = dict(prev.get("items", {})), {}
    def job(k):
        try:
            return k, (yahoo(YAHOO[k]) if k in YAHOO else fred(FRED[k]))
        except Exception as e:
            print(f"[WARN] {k}: {type(e).__name__}", file=sys.stderr); return k, None   # 不印網址，避免帶出金鑰
    with ThreadPoolExecutor(6) as ex:
        P = {k: s for k, s in ex.map(job, [*YAHOO, *FRED]) if s}
    def put(key, need, f):
        if all(n in P for n in need):
            try: items[key] = f()
            except Exception as e: print(f"[WARN] {key}: {e}", file=sys.stderr)
    last = lambda k: P[k][max(P[k])]
    put("copper", ["copper"], lambda: {"d": max(P["copper"]), "v": round(last("copper"), 2), "m1": chg(P["copper"], MONTH), "m3": chg(P["copper"], QTR)})
    def f_crack():
        r = align(P["cl"], P["rb"], P["ho"], P["cl"]); s = {d: crack(*x) for d, x in r}
        return {"d": max(s), "v": round(s[max(s)], 1), "m3": chg(s, QTR)}
    put("crack", ["rb", "ho", "cl"], f_crack)
    def f_sox():
        s = {d: x[0] / x[1] for d, x in align(P["spx"], P["sox"], P["spx"])}
        return {"d": max(s), "m3": chg(s, QTR), "abs": chg(P["sox"], QTR)}
    put("sox", ["sox", "spx"], f_sox)
    put("jpy", ["jpy"], lambda: {"d": max(P["jpy"]), "v": round(last("jpy"), 1), "w1": chg(P["jpy"], 5), "m1": chg(P["jpy"], MONTH)})
    put("infl5y", ["infl5y"], lambda: {"d": max(P["infl5y"]), "v": last("infl5y")})
    put("ig", ["ig"], lambda: {"d": max(P["ig"]), "v": round(last("ig") * 100)})
    def f_ccc():
        s = {d: (x[0] - x[1]) * 100 for d, x in align(P["ccc"], P["ccc"], P["bb"])}
        return {"d": max(s), "v": round(s[max(s)]), "m3": round(chg(s, QTR, False)), "y1": round(chg(s, 252, False))}
    put("ccc", ["ccc", "bb"], f_ccc)
    put("fed", ["fed"], lambda: {"d": max(P["fed"]), "v": last("fed"), "m3": since(P["fed"], 91)})
    put("othercb", ["ecb", "boj"], lambda: {"d": max(P["ecb"]), "ecb": last("ecb"), "ecb3": since(P["ecb"], 91), "boj": round(last("boj"), 2), "boj3": since(P["boj"], 91), "bojm": max(P["boj"])[:7]})

    now = datetime.now(timezone.utc); last_month = (now.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
    def slow(key, fresh, f):   # 週、月資料：已有最新一期就不再抓
        if fresh(items.get(key, {}).get("d", "")): return
        try: items[key] = f()
        except Exception as e: print(f"[WARN] {key}: {type(e).__name__} {str(e)[:100]}", file=sys.stderr)
    slow("cot", lambda d: d >= (now - timedelta(days=9)).strftime("%Y-%m-%d"), lambda: parse_cot(json.loads(http_get(COT_URL, retries=2, timeout=20))))
    slow("tsmc", lambda d: d >= last_month, lambda: parse_twse(json.loads(http_get(TWSE_URL, retries=2, timeout=40))))
    slow("orders", lambda d: d >= last_month, lambda: parse_moea(http_get(MOEA_URL, retries=2, timeout=30)))
    today = now.strftime("%Y-%m-%d")
    def daily(key, f):   # 更新不頻繁的外部來源：成功後當天不再抓
        def g(): return {**f(), "chk": today}
        if items.get(key, {}).get("chk") != today: slow(key, lambda d: False, g)
    daily("global", lambda: parse_cli(get(OECD_URL.format(f"{now.year - 2}-01"))))
    daily("h100", lambda: parse_h100(get(H100_URL), today))
    def f_cds():
        o = {k: parse_cds(get(CDS_URL.format(k))) for k in ("oracle", "coreweave")}
        return {"d": max(x["d"] for x in o.values()), **o}
    daily("aicredit", f_cds)
    daily("capex", capex)

    quad = prev.get("quad", [])
    try: quad = quadrant(P)
    except Exception as e: print(f"[WARN] 象限: {type(e).__name__} {e}", file=sys.stderr)
    return {"items": items, "quad": quad}

def main():
    try:
        with open(OUT, encoding="utf-8") as f: prev = json.load(f)
    except Exception: prev = {}
    out = build(prev)
    if not out["items"]:
        print("[ERROR] 沒有抓到任何補充數據", file=sys.stderr); sys.exit(1)
    if out == {k: prev.get(k) for k in out}: return
    with open(OUT, "w", encoding="utf-8") as f: json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("[OK] signals.json " + json.dumps(out["items"], ensure_ascii=False))
    print("[OK] quad " + json.dumps(out["quad"][::5] + out["quad"][-3:]))

if __name__ == "__main__":
    main()
