#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
fetch_gauges.py — 市場五儀表的資料抓取（GitHub Actions 排程執行）

抓 VIX / 美元指數 / WTI 原油 / 黃金 / 美國 10 年期殖利率（另附 S&P 500 參考），
寫出同目錄的 data.json，由 workflow commit 回 repo；gauges/index.html 開啟時直接 fetch。

資料來源：
  1. Yahoo Finance v8 chart（免 Key）：^VIX, DX-Y.NYB, CL=F, GC=F, ^TNX, ^GSPC
  2. FRED（有 FRED_API_KEY 用官方 API，沒有則用 fredgraph.csv）：DGS2（2 年期）、T10Y2Y（10Y−2Y 利差）、DFII10（10 年期 TIPS 實質利率）；
     另作為 VIXCLS, DCOILWTICO, DGS10 的備援
  3. 中國持有美債：美國財政部 TIC；外匯存底與黃金：中國外匯管理局；共機架次：Skyfaring's PLA Tracker（CC BY 4.0，抄錄國防部公告）
  某項抓不到時沿用上一版 data.json 的數值，並標記 stale。

僅用標準函式庫，無需 pip install。
"""

import csv, html, io, json, os, re, ssl, sys, time, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser

OUT_FILE   = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data.json")
MACRO_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "macro.json")
CHINA_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "china.json")
READY_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "readiness.json")
TIMEOUT  = 30
CTX      = ssl.create_default_context()
UA       = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                          "AppleWebKit/537.36 (KHTML, like Gecko) "
                          "Chrome/126.0.0.0 Safari/537.36"}

# id: (Yahoo 代碼, FRED 備援代碼)
SERIES = {
    "vix":  ("^VIX",     "VIXCLS"),
    "dxy":  ("DX-Y.NYB", None),
    "oil":  ("CL=F",     "DCOILWTICO"),
    "gold": ("GC=F",     None),
    "y10":  ("^TNX",     "DGS10"),
    "spx":  ("^GSPC",    None),
    "twd":  ("TWD=X",    "DEXTAUS"),   # 1 美元兌多少台幣，數字變大＝台幣貶值
    "y2":     (None, "DGS2"),
    "curve":  (None, "T10Y2Y"),
    "real10": (None, "DFII10"),
}
BP_KEYS = {"y10", "y2", "curve", "real10"}   # 利率類用 bp 表示變化
MONTH, WEEK, SPARK = 21, 5, 66   # 交易日：約一個月、一週、三個月走勢

FRED_API_KEY = os.environ.get("FRED_API_KEY", "")   # 與流動性儀表板共用同一個 GitHub Secret

def http_get(url, retries=3, timeout=TIMEOUT):
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=timeout, context=CTX) as r:
                return r.read().decode("utf-8", errors="replace")
        except Exception as e:
            last = e
            time.sleep(2 * (i + 1))
    raise last

def yahoo_series(symbol):
    """回傳 [(YYYY-MM-DD, close)]，最後一筆可能是盤中價"""
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/"
           + urllib.parse.quote(symbol) + "?range=6mo&interval=1d")
    res = json.loads(http_get(url))["chart"]["result"][0]
    out = []
    for ts, c in zip(res["timestamp"], res["indicators"]["quote"][0]["close"]):
        if c is not None:
            out.append((datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%d"), float(c)))
    return out

def fred_api(series_id, **params):
    """FRED 官方 API（需 FRED_API_KEY），GitHub Actions 上比 fredgraph.csv 穩定"""
    url = ("https://api.stlouisfed.org/fred/series/observations?" + urllib.parse.urlencode(
        {"series_id": series_id, "api_key": FRED_API_KEY, "file_type": "json", **params}))
    obs = json.loads(http_get(url, retries=2, timeout=20))["observations"]
    return [(o["date"], float(o["value"])) for o in obs if o["value"] not in (".", "")]

def fred_csv(series_id, extra=""):
    """備援：fredgraph.csv（免 Key），在部分雲端主機上會很慢，所以只試一次"""
    txt = http_get("https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + series_id + extra, retries=1, timeout=15)
    rows = list(csv.reader(io.StringIO(txt)))[1:]
    return [(d, float(v)) for d, v in rows if v not in (".", "")]

def fred_series(series_id):
    if FRED_API_KEY:
        return fred_api(series_id, sort_order="desc", limit=200)[::-1]
    return fred_csv(series_id)[-200:]

# 筆記頁的歷史圖（FRED 月資料）。mode：level＝原值、yoy＝年增率 %、diff＝月增減
MACRO = {
    "UNRATE":   ("失業率", "%", "level"),
    "CPIAUCSL": ("CPI 年增率", "%", "yoy"),
    "PPIFIS":   ("PPI（最終需求）年增率", "%", "yoy"),
    "PCEPILFE": ("核心 PCE 年增率", "%", "yoy"),
    "PAYEMS":   ("非農新增就業", "千人", "diff"),
    "FEDFUNDS": ("有效聯邦基金利率", "%", "level"),
    "UMCSENT":  ("密大消費者信心指數", "", "level"),
    "DFII10":   ("10 年期 TIPS 實質利率", "%", "level"),
    "T10Y2Y":   ("10Y−2Y 利差", "%", "level"),
}
MACRO_START = "2014-01-01"

def fred_monthly(series_id):
    if FRED_API_KEY:
        pts = fred_api(series_id, observation_start=MACRO_START, frequency="m", aggregation_method="avg")
    else:
        pts = fred_csv(series_id, "&cosd=" + MACRO_START + "&fq=Monthly&fam=avg")
    return [(d[:7], v) for d, v in pts]

def build_macro():
    try:
        with open(MACRO_FILE, encoding="utf-8") as f:
            prev = json.load(f).get("series", {})
    except Exception:
        prev = {}
    out = {}
    for sid, (name, unit, mode) in MACRO.items():
        try:
            pts = fred_monthly(sid)
            if mode == "yoy":
                pts = [(pts[i][0], round((pts[i][1] / pts[i - 12][1] - 1) * 100, 2)) for i in range(12, len(pts))]
            elif mode == "diff":
                pts = [(pts[i][0], round(pts[i][1] - pts[i - 1][1], 1)) for i in range(1, len(pts))]
            pts = [p for p in pts if p[0] >= "2015-01"]
            out[sid] = {"name": name, "unit": unit, "d": [p[0] for p in pts], "v": [round(p[1], 2) for p in pts]}
        except Exception as e:
            print(f"[WARN] FRED 月資料 {sid}: {e}", file=sys.stderr)
            if sid in prev:
                out[sid] = prev[sid]
    if not out:
        return
    if out == prev:
        return   # 沒有新數據就不改檔，避免多餘的 commit
    with open(MACRO_FILE, "w", encoding="utf-8") as f:
        json.dump({"series": out}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"[OK] 筆記歷史圖 {len(out)}/{len(MACRO)} 項 → {MACRO_FILE}")

# 中國持有美債：美國財政部 TIC 表 5（月資料，單位十億美元，約晚兩個月公布）。
# 表只列最近 13 個月，所以每次把新月份併進 china.json，歷史會越存越長。
TIC_URL = "https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/slt_table5.txt"
TIC_ROWS = {"China, Mainland": "china", "Belgium": "belgium", "Grand Total": "total",
            "Of Which: Foreign Official": "official"}
CUSTODY_ID = "WMTSECL1"   # FRED 週資料：Fed 替外國央行託管的美債（百萬美元）

def parse_tic(txt):
    months, rows = None, {}
    for line in txt.splitlines():
        cells = [c.strip() for c in line.split("\t")]
        if not cells or not cells[0]:
            if months and rows:
                break   # 資料表後的空行＝表格結束，後面是註腳
            continue
        if cells[0] == "Country":
            months = [c for c in cells[1:] if c]
            continue
        if months and cells[0] in TIC_ROWS:
            vals = cells[1:1 + len(months)]
            rows[TIC_ROWS[cells[0]]] = {m: float(v.replace(",", "")) for m, v in zip(months, vals) if v}
    if not months or "china" not in rows:
        raise ValueError("TIC 表格式改變，找不到 Country 標題列或 China, Mainland")
    return rows

def build_china():
    try:
        with open(CHINA_FILE, encoding="utf-8") as f:
            prev = json.load(f)
    except Exception:
        prev = {}
    out = dict(prev)
    try:
        rows = parse_tic(http_get(TIC_URL, retries=2, timeout=20))
        hist = {r["m"]: r for r in prev.get("monthly", [])}
        for m, v in rows["china"].items():
            hist[m] = {"m": m, **{k: rows[k].get(m) for k in TIC_ROWS.values() if k in rows}}
        out["monthly"] = [hist[m] for m in sorted(hist)]
        out["source"] = "U.S. Treasury TIC Table 5"
    except Exception as e:
        print(f"[WARN] TIC 中國持債: {e}", file=sys.stderr)
    try:
        pts = fred_series(CUSTODY_ID)[-104:]
        out["custody"] = {"d": [d for d, _ in pts], "v": [round(v / 1000, 1) for _, v in pts]}   # 換成十億美元
    except Exception as e:
        print(f"[WARN] FRED {CUSTODY_ID}: {e}", file=sys.stderr)
    if not out or out == prev:
        return
    with open(CHINA_FILE, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"[OK] 中國持債 {len(out.get('monthly', []))} 個月、Fed 託管 {len(out.get('custody', {}).get('d', []))} 週 → {CHINA_FILE}")

# 戰備撤資燈的印證指標：外匯存底與黃金（中國外匯管理局，月資料）、共機架次（日資料）
SAFE_BASE = "https://www.safe.gov.cn"
SAFE_LIST = SAFE_BASE + "/en/ForexReserves/index.html"
# 國防部網站不允許程式抓取，改用授權 CC BY 4.0 的整理檔（逐日抄錄國防部公告），頁面上須註明出處
PLA_URL   = "https://pla-tracker.skyfaring.net/data/records.csv"
PLA_START = "2024-12"

class Rows(HTMLParser):
    """把 HTML 表格攤平成 [[儲存格文字, ...], ...]"""
    def __init__(self):
        super().__init__(); self.rows, self.cell = [], None
    def handle_starttag(self, tag, attrs):
        if tag == "tr": self.rows.append([])
        elif tag in ("td", "th"): self.cell = []
    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.cell is not None and self.rows:
            self.rows[-1].append(re.sub(r"\s+", " ", "".join(self.cell)).strip()); self.cell = None
    def handle_data(self, data):
        if self.cell is not None: self.cell.append(data)

def parse_safe(page):
    """官方儲備資產年表：每個月兩欄（美元、SDR），只取美元。回傳 {月份: {fx, gold, oz, total}}，單位億美元、萬盎司"""
    p = Rows(); p.feed(page)
    months, got = [], {}
    num = lambda t: float(t.replace(",", "")) if re.fullmatch(r"-?[\d,]+(\.\d+)?", t) else None
    for r in p.rows:
        ms = [m.group(1) + "-" + m.group(2) for c in r for m in [re.fullmatch(r"(20\d\d)\.(\d\d)", c)] if m]
        if len(ms) >= 12: months = ms[:12]; continue
        if not r: continue
        name, vals = r[0], r[1:]
        key = ("fx" if "外汇储备" in name else "gold" if "黄金" in name else "total" if "合计" in name else None)
        if key and key not in got:
            got[key] = [num(v) for v in vals[0::2]]
        elif any("万盎司" in v for v in vals) and "oz" not in got:
            got["oz"] = [num(v.replace("万盎司", "").strip()) for v in vals[0::2]]
    if not months or not {"fx", "gold", "oz", "total"} <= set(got):
        raise ValueError(f"官方儲備資產表格式改變（月份 {len(months)}，欄位 {sorted(got)}）")
    out = {}
    for i, m in enumerate(months):
        v = {k: (a[i] if i < len(a) else None) for k, a in got.items()}
        if all(x is not None for x in v.values()):
            if not (v["fx"] + v["gold"] < v["total"] * 1.001 and 1000 < v["oz"] < 100000):
                raise ValueError(f"官方儲備資產 {m} 數字不合理：{v}")
            out[m] = v
    return out

def fetch_reserves():
    """從列表頁找最新兩個年度的「Official Reserve Assets (YYYY)」，再讀裡面的 html 表"""
    page = http_get(SAFE_LIST, retries=2, timeout=20)
    years = {}
    for href, text in re.findall(r'<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', page, re.S):
        m = re.search(r"Official Reserve Assets\s*[(（](20\d\d)[)）]", html.unescape(re.sub(r"<[^>]+>", "", text)))
        if m: years.setdefault(m.group(1), urllib.parse.urljoin(SAFE_LIST, href))
    if not years:
        raise ValueError("列表頁找不到 Official Reserve Assets")
    out = {}
    for y in sorted(years, reverse=True)[:2]:
        m = re.search(r'href="([^"]+\.html)"[^>]*>\s*html\s*<', http_get(years[y], retries=2, timeout=20))
        if not m:
            raise ValueError(f"{y} 年頁面找不到 html 表格連結")
        out.update(parse_safe(http_get(urllib.parse.urljoin(SAFE_BASE, m.group(1)), retries=2, timeout=20)))
    return out

def parse_pla(txt):
    """逐日資料 → 每月合計，另算最近 30 天與去年同期的日均（以有公布的天數計）"""
    days = {}
    for r in csv.DictReader(io.StringIO(txt.lstrip("\ufeff"))):
        try:
            days[datetime.strptime(r["date"], "%Y-%m-%d").date()] = (int(r["aircraft_total"]), int(r["median_line_cross"]))
        except (KeyError, ValueError):
            continue
    if len(days) < 400:
        raise ValueError(f"共機資料只讀到 {len(days)} 天")
    last = max(days)
    def avg(end):
        v = [days[d] for d in (end - timedelta(days=i) for i in range(30)) if d in days]
        return {"n": len(v), "air": round(sum(x[0] for x in v) / len(v), 2), "cross": round(sum(x[1] for x in v) / len(v), 2)} if v else None
    mon = {}
    for d, (a, c) in days.items():
        m = mon.setdefault(d.strftime("%Y-%m"), {"n": 0, "air": 0, "cross": 0})
        m["n"] += 1; m["air"] += a; m["cross"] += c
    return {"date": last.isoformat(), "last30": avg(last), "prev30": avg(last - timedelta(days=365)),
            "monthly": [{"m": m, **mon[m]} for m in sorted(mon) if m >= PLA_START]}

def build_readiness():
    try:
        with open(READY_FILE, encoding="utf-8") as f:
            prev = json.load(f)
    except Exception:
        prev = {}
    out = dict(prev)
    now = datetime.now(timezone.utc)
    last_month = (now.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
    hist = {r["m"]: r for r in prev.get("reserves", [])}
    if last_month not in hist:   # 每月 7 日左右公布，已有上個月就不再抓
        try:
            for m, v in fetch_reserves().items():
                hist[m] = {"m": m, **v}
            out["reserves"] = [hist[m] for m in sorted(hist)]
        except Exception as e:
            print(f"[WARN] 中國外匯存底與黃金: {e}", file=sys.stderr)
    try:
        out["pla"] = parse_pla(http_get(PLA_URL, retries=2, timeout=20))
    except Exception as e:
        print(f"[WARN] 共機架次: {e}", file=sys.stderr)
    if not out or out == prev:
        return
    with open(READY_FILE, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"[OK] 外匯存底與黃金 {len(out.get('reserves', []))} 個月、共機資料至 {out.get('pla', {}).get('date')} → {READY_FILE}")

def summarize(key, pts):
    if key == "y10" and pts and pts[-1][1] > 20:   # 舊版 ^TNX 以 ×10 報價
        pts = [(d, v / 10) for d, v in pts]
    last_d, last = pts[-1]
    m = pts[-1 - MONTH][1] if len(pts) > MONTH else pts[0][1]
    w = pts[-1 - WEEK][1] if len(pts) > WEEK else pts[0][1]
    if key in BP_KEYS:   # 殖利率用 bp
        chg_m, chg_w = round((last - m) * 100, 1), round((last - w) * 100, 1)
    else:
        chg_m, chg_w = round((last / m - 1) * 100, 2), round((last / w - 1) * 100, 2)
    return {"val": round(last, 4), "date": last_d, "chg_1m": chg_m, "chg_1w": chg_w,
            "spark": [round(v, 4) for _, v in pts[-SPARK:]]}

def main():
    try:
        with open(OUT_FILE, encoding="utf-8") as f:
            prev = json.load(f).get("series", {})
    except Exception:
        prev = {}

    series, ok = {}, 0
    for key, (ysym, fid) in SERIES.items():
        item = None
        try:
            if not ysym:
                raise LookupError("無 Yahoo 代碼")
            item = summarize(key, yahoo_series(ysym)); item["source"] = "Yahoo Finance " + ysym
        except Exception as e:
            if ysym:
                print(f"[WARN] Yahoo {ysym}: {e}", file=sys.stderr)
            if fid:
                try:
                    item = summarize(key, fred_series(fid)); item["source"] = "FRED " + fid
                except Exception as e2:
                    print(f"[WARN] FRED {fid}: {e2}", file=sys.stderr)
        if item:
            ok += 1
        elif key in prev:
            item = {**prev[key], "stale": True}
        if item:
            series[key] = item

    if ok == 0:
        print("[ERROR] 所有來源都失敗，保留原本的 data.json", file=sys.stderr)
        sys.exit(1)

    out = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "series": series}
    with open(OUT_FILE, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f"[OK] {ok}/{len(SERIES)} 項更新 → {OUT_FILE}")
    build_macro()
    build_china()
    build_readiness()

if __name__ == "__main__":
    main()
