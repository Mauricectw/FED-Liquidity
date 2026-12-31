# 暫時：確認來源抓得到、robots 允許，測完就刪
import json, sys, urllib.parse, urllib.request, urllib.robotparser, time
from datetime import datetime, timezone
UA="Mozilla/5.0 (compatible; market-dashboard/1.0)"
RB={}
def allowed(u):
    p=urllib.parse.urlsplit(u); h=p.scheme+"://"+p.netloc
    if h not in RB:
        rp=urllib.robotparser.RobotFileParser()
        try:
            t=urllib.request.urlopen(urllib.request.Request(h+"/robots.txt",headers={"User-Agent":UA}),timeout=15).read().decode("utf-8","replace")
            print("ROBOTS",h,repr(t[:400])); rp.parse(t.splitlines())
        except Exception as e:
            print("ROBOTS",h,"ERR",str(e)[:80])
            if getattr(e,"code",None) in (401,403): rp.disallow_all=True
            else: rp.allow_all=True
        RB[h]=rp
    return RB[h].can_fetch("market-dashboard",u)
def get(u,n=0,h={}):
    if not allowed(u): print("ROBOTS-DENY",u); return None
    try:
        t=urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":UA,**h}),timeout=30).read().decode("utf-8","replace")
        print("OK",len(t),u[:140]); 
        if n: print(t[:n])
        return t
    except Exception as e:
        b=""
        try: b=e.read().decode()[:300]
        except Exception: pass
        print("FAIL",u[:140],str(e)[:120],b); return None
# OECD
b="https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,/"
t=get(b+"G20.M.LI.IX._Z.AA.IX._Z.H?startPeriod=2025-10&dimensionAtObservation=AllDimensions&format=csvfile",3500)
if not t: t=get(b+"G20.M.......?startPeriod=2026-06&dimensionAtObservation=AllDimensions&format=csvfile",3000)
# GetDeploying
t=get("https://getdeploying.com/dataset/gpu-prices/nvidia-h100.csv")
if t:
    L=t.splitlines(); print(L[0]); print("\n".join(L[-14:])); print("\n".join(x for x in L if "ON_DEMAND" in x)[:6000]); print("\n".join(x for x in L if "SPOT" in x)[-1500:])
# irates
for n in ("oracle","coreweave","meta"):
    t=get(f"https://irates.today/name/{n}.csv")
    if t:
        L=t.splitlines(); r=[x for x in L[1:] if len(x.split(","))>1 and x.split(",")[1]]; print(L[0],len(L)); print("\n".join(r[-12:])); print(L[-1][:300])
# Yahoo fundamentals
ty="quarterlyForwardPeRatio,trailingForwardPeRatio,trailingMarketCap,quarterlyMarketCap,quarterlyCapitalExpenditure,quarterlyOperatingCashFlow,trailingCapitalExpenditure,trailingOperatingCashFlow"
for s in ("NVDA","MSFT","ORCL"):
    t=get(f"https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{s}?type={ty}&period1={int(time.time())-86400*600}&period2={int(time.time())}")
    if t:
        for r in json.loads(t)["timeseries"]["result"]:
            k=r["meta"]["type"][0]; print(s,k,[(x["asOfDate"],x["reportedValue"]["raw"]) for x in r.get(k,[]) if x])
