import json, os, sys, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_gauges import http_get, fred_api
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
def y(s):
    try:
        r=json.loads(http_get("https://query1.finance.yahoo.com/v8/finance/chart/"+urllib.parse.quote(s)+"?range=2y&interval=1d",retries=2,timeout=20))["chart"]["result"][0]
        p=[(datetime.fromtimestamp(t,timezone.utc).strftime("%Y-%m-%d"),c) for t,c in zip(r["timestamp"],r["indicators"]["quote"][0]["close"]) if c is not None]
        v=[c for _,c in p]
        return f"Y {s} n={len(p)} last={p[-1]} 1m={v[-22]:.3f} 3m={v[-64]:.3f} 1y={v[-252]:.3f} hi1y={max(v[-252:]):.3f} lo1y={min(v[-252:]):.3f}"
    except Exception as e: return f"Y {s} FAIL {type(e).__name__} {str(e)[:120]}"
def f(s):
    try:
        p=fred_api(s,sort_order="desc",limit=300)
        return f"F {s} n={len(p)} "+" ".join(f"{d}:{v}" for d,v in p[:6])+f" | #22={p[21] if len(p)>21 else None} #64={p[63] if len(p)>63 else None} max={max(v for _,v in p[:252])} min={min(v for _,v in p[:252])}"
    except Exception as e: return f"F {s} FAIL {type(e).__name__}"
def g(u,n=1800):
    try:
        t=http_get(u,retries=1,timeout=30); return f"G {u} len={len(t)}\n   "+t[:n].replace("\n","\n   ")+"\n   ....\n   "+t[-500:].replace("\n","\n   ")
    except Exception as e: return f"G {u} FAIL {type(e).__name__} {str(e)[:120]}"
def tw(_):
    try:
        d=json.loads(http_get("https://openapi.twse.com.tw/v1/opendata/t187ap05_L",retries=2,timeout=40))
        return "TWSE n=%d "%len(d)+json.dumps([r for r in d if "2330" in r.values()],ensure_ascii=False)
    except Exception as e: return f"TWSE FAIL {type(e).__name__} {str(e)[:120]}"
C="https://publicreporting.cftc.gov/resource/gpe5-46if.json?"+urllib.parse.urlencode({"cftc_contract_market_code":"098662","$order":"report_date_as_yyyy_mm_dd DESC","$limit":"2"})
M="https://service.moea.gov.tw/EE520/opendata/"+urllib.parse.quote("經濟部統計處_外銷訂單_電子產品.csv")
jobs=[(y,s) for s in "RB=F HO=F CL=F HG=F ^SOX ^GSPC XLY XLP IWM SPHB SPLV JPY=X".split()]
jobs+=[(f,s) for s in "T5YIFR BAMLH0A0HYM2 BAMLC0A0CM BAMLH0A3HYC BAMLH0A1HYBB DFEDTARU ECBDFR IRSTCI01JPM156N T10Y2Y".split()]
jobs+=[(g,C),(g,M),(tw,0)]+[(g,u) for u in ["https://publicreporting.cftc.gov/robots.txt","https://openapi.twse.com.tw/robots.txt","https://service.moea.gov.tw/robots.txt"]]
with ThreadPoolExecutor(8) as ex:
    for r in ex.map(lambda j:j[0](j[1]),jobs): print(r)
