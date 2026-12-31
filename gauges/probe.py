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

for nm,cik in dict(MSFT=789019,GOOGL=1652044,AMZN=1018724,META=1326801,ORCL=1341439).items():
    for c in ("PaymentsToAcquirePropertyPlantAndEquipment","PaymentsToAcquireProductiveAssets","NetCashProvidedByUsedInOperatingActivities"):
        t=get(f"https://data.sec.gov/api/xbrl/companyconcept/CIK{cik:010d}/us-gaap/{c}.json")
        if t:
            u=json.loads(t)["units"]["USD"]; print(nm,c,[(x["start"],x["end"],x["val"]/1e9,x["form"]) for x in u if x["end"]>="2025-06-30"][-9:])
        time.sleep(.3)
