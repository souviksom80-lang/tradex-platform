async function api(url,options={}){const r=await fetch(url,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})},credentials:"same-origin"});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"Request failed");return d}
const msg=(id,s)=>document.getElementById(id).textContent=s;
async function load(){try{const p=await api("/api/settings/pricing");document.getElementById("price").textContent="₹"+(p.amountPaise/100).toLocaleString("en-IN");document.getElementById("cycle").textContent="per "+(p.cycle==="year"?"year":"month")+" · payment not connected";document.getElementById("amount").value=p.amountPaise/100;document.getElementById("cycle").value=p.cycle;const x=await api("/api/signals");document.getElementById("count").textContent=x.signals.length;document.getElementById("feed").innerHTML=x.signals.length?x.signals.map(s=>`<p><b>${safe(s.symbol)}</b> · ${safe(s.side)} · ${safe(s.interval)} · ${safe(s.status)}</p>`).join(""):'<p class="muted">No validated signals published yet.</p>'}catch(e){console.error(e)}}
function safe(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
for(const [id,endpoint] of [["register","/api/auth/register"],["login","/api/auth/login"]])document.getElementById(id).addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target);try{const d=await api(endpoint,{method:"POST",body:JSON.stringify({email:f.get("email"),password:f.get("password")})});msg("authmsg",d.message||"Signed in successfully.");document.getElementById("logout").hidden=false}catch(err){msg("authmsg",err.message)}});
document.getElementById("firstadminform").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target);try{const key=String(f.get("setupKey")||"");const d=await api("/api/setup/first-admin",{method:"POST",headers:{"x-setup-key":key},body:JSON.stringify({email:f.get("email"),password:f.get("password")})});msg("setupmsg",d.message||"Admin account created. Now remove ADMIN_SETUP_KEY from Render Environment settings.");e.target.reset()}catch(err){msg("setupmsg",err.message)}});
document.getElementById("logout").addEventListener("click",async()=>{await api("/api/auth/logout",{method:"POST"});msg("authmsg","Signed out.");document.getElementById("logout").hidden=true});
document.getElementById("save").addEventListener("click",async()=>{try{const amount=Number(document.getElementById("amount").value);const cycle=document.getElementById("cycle").value;await api("/api/admin/pricing",{method:"PUT",body:JSON.stringify({amountPaise:Math.round(amount*100),cycle})});msg("adminmsg","Subscription price updated on server.");load()}catch(e){msg("adminmsg",e.message+" (Sign in with an admin account.)")}});
load();

// Free historical CSV analyzer. Files are processed locally in the visitor's browser.
function parseCsvLine(line){
  const cells=[];let value="",quoted=false;
  for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}else if(ch===','&&!quoted){cells.push(value.trim());value="";}else value+=ch;}
  cells.push(value.trim());return cells;
}
function ema(values,period){const k=2/(period+1);let result=values[0];for(let i=1;i<values.length;i++)result=values[i]*k+result*(1-k);return result;}
function calculateRsi(values,period=14){let gains=0,losses=0;for(let i=1;i<=period;i++){const d=values[i]-values[i-1];if(d>0)gains+=d;else losses-=d;}let avgGain=gains/period,avgLoss=losses/period;for(let i=period+1;i<values.length;i++){const d=values[i]-values[i-1];avgGain=(avgGain*(period-1)+Math.max(d,0))/period;avgLoss=(avgLoss*(period-1)+Math.max(-d,0))/period;}if(avgLoss===0)return 100;return 100-(100/(1+avgGain/avgLoss));}
document.getElementById("csvform").addEventListener("submit",async e=>{
  e.preventDefault();const file=document.getElementById("csvfile").files[0];const box=document.getElementById("csvresults");box.hidden=true;
  if(!file){msg("csvmsg","Choose a CSV file first.");return;}
  if(file.size>5*1024*1024){msg("csvmsg","Please choose a CSV smaller than 5 MB.");return;}
  try{
    const raw=await file.text();const lines=raw.replace(/^\uFEFF/,"").split(/\r?\n/).filter(x=>x.trim());
    if(lines.length<36)throw new Error("At least 35 data rows plus a header are required.");
    const headers=parseCsvLine(lines[0]).map(x=>x.toLowerCase().replace(/[ _-]/g,""));
    const find=(...names)=>headers.findIndex(x=>names.includes(x));
    const dateIdx=find("date","timestamp","tradedate"),closeIdx=find("close","closingprice","closeprice");
    const openIdx=find("open","openprice"),highIdx=find("high","highprice"),lowIdx=find("low","lowprice"),volIdx=find("volume","vol","tradedquantity");
    if(dateIdx<0||closeIdx<0)throw new Error("CSV needs Date and Close columns. Example headers: Date,Open,High,Low,Close,Volume.");
    const rows=lines.slice(1).map((line,i)=>{const c=parseCsvLine(line);const close=Number(String(c[closeIdx]||"").replace(/,/g,""));return {date:c[dateIdx]||String(i),close};}).filter(r=>Number.isFinite(r.close)&&r.close>0);
    if(rows.length<35)throw new Error("Could not find 35 valid closing prices. Check your Close column.");
    rows.sort((a,b)=>{const da=Date.parse(a.date),db=Date.parse(b.date);return Number.isFinite(da)&&Number.isFinite(db)?da-db:0;});
    const closes=rows.map(r=>r.close),latest=closes[closes.length-1],rsi=calculateRsi(closes),sma20=closes.slice(-20).reduce((a,b)=>a+b,0)/20;
    const ema12=ema(closes.slice(-35),12),ema26=ema(closes.slice(-35),26),macd=ema12-ema26;
    const prior12=ema(closes.slice(-36,-1),12),prior26=ema(closes.slice(-36,-1),26),priorMacd=prior12-prior26;
    const side=latest>sma20&&rsi>=50&&rsi<70&&macd>priorMacd?"BUY":latest<sma20&&rsi>30&&rsi<=50&&macd<priorMacd?"SELL":"HOLD";
    const fmt=n=>Number(n).toLocaleString("en-IN",{maximumFractionDigits:2});
    box.innerHTML='<div class="csv-metrics"><article><small>INDICATIVE RESULT</small><b>'+side+'</b></article><article><small>LATEST CLOSE</small><b>₹'+fmt(latest)+'</b></article><article><small>RSI (14)</small><b>'+fmt(rsi)+'</b></article><article><small>SMA (20)</small><b>₹'+fmt(sma20)+'</b></article></div><p class="muted">Rows analyzed: '+rows.length+' · Last date in file: '+safe(rows[rows.length-1].date)+'</p><p class="muted">Rule-based educational output only. MACD momentum is approximated from the supplied closing-price series. No live feed, transaction costs, slippage, backtest validation, or investment recommendation is included.</p>';
    box.hidden=false;msg("csvmsg","Analysis complete. Your file was processed locally and was not uploaded.");
  }catch(err){msg("csvmsg",err.message);}
});
