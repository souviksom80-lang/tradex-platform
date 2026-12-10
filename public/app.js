async function api(url,options={}){const r=await fetch(url,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})},credentials:"same-origin"});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"Request failed");return d}
const msg=(id,s)=>document.getElementById(id).textContent=s;
async function load(){try{const p=await api("/api/settings/pricing");document.getElementById("price").textContent="₹"+(p.amountPaise/100).toLocaleString("en-IN");document.getElementById("cycle").textContent="per "+(p.cycle==="year"?"year":"month")+" · payment not connected";document.getElementById("amount").value=p.amountPaise/100;document.getElementById("cycle").value=p.cycle;const x=await api("/api/signals");document.getElementById("count").textContent=x.signals.length;document.getElementById("feed").innerHTML=x.signals.length?x.signals.map(s=>`<p><b>${safe(s.symbol)}</b> · ${safe(s.side)} · ${safe(s.interval)} · ${safe(s.status)}</p>`).join(""):'<p class="muted">No validated signals published yet.</p>'}catch(e){console.error(e)}}
function safe(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
for(const [id,endpoint] of [["register","/api/auth/register"],["login","/api/auth/login"]])document.getElementById(id).addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target);try{const d=await api(endpoint,{method:"POST",body:JSON.stringify({email:f.get("email"),password:f.get("password")})});msg("authmsg",d.message||"Signed in successfully.");document.getElementById("logout").hidden=false}catch(err){msg("authmsg",err.message)}});
document.getElementById("firstadminform").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target);try{const key=String(f.get("setupKey")||"");const d=await api("/api/setup/first-admin",{method:"POST",headers:{"x-setup-key":key},body:JSON.stringify({email:f.get("email"),password:f.get("password")})});msg("setupmsg",d.message||"Admin account created. Now remove ADMIN_SETUP_KEY from Render Environment settings.");e.target.reset()}catch(err){msg("setupmsg",err.message)}});
document.getElementById("logout").addEventListener("click",async()=>{await api("/api/auth/logout",{method:"POST"});msg("authmsg","Signed out.");document.getElementById("logout").hidden=true});
document.getElementById("save").addEventListener("click",async()=>{try{const amount=Number(document.getElementById("amount").value);const cycle=document.getElementById("cycle").value;await api("/api/admin/pricing",{method:"PUT",body:JSON.stringify({amountPaise:Math.round(amount*100),cycle})});msg("adminmsg","Subscription price updated on server.");load()}catch(e){msg("adminmsg",e.message+" (Sign in with an admin account.)")}});
load();

// Historical and intraday CSV analyzer. All processing stays in the visitor's browser.
function parseCsvLine(line){
  const cells=[];let value="",quoted=false;
  for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}else if(ch===','&&!quoted){cells.push(value.trim());value="";}else value+=ch;}
  cells.push(value.trim());return cells;
}
function emaSeries(values,period){
  const k=2/(period+1),out=[];let current=values[0];out.push(current);
  for(let i=1;i<values.length;i++){current=values[i]*k+current*(1-k);out.push(current);}
  return out;
}
function rsiLast(values,period=14){
  let gain=0,loss=0;
  for(let i=1;i<=period;i++){const d=values[i]-values[i-1];gain+=Math.max(d,0);loss+=Math.max(-d,0);}
  let ag=gain/period,al=loss/period;
  for(let i=period+1;i<values.length;i++){const d=values[i]-values[i-1];ag=(ag*(period-1)+Math.max(d,0))/period;al=(al*(period-1)+Math.max(-d,0))/period;}
  return al===0?100:100-100/(1+ag/al);
}
function parseCandleDate(date,time){
  const raw=(date||"").trim(),t=(time||"").trim();
  let d;
  if(t){d=new Date(raw+"T"+(t.length===5?t+":00":t));}
  else d=new Date(raw);
  if(!Number.isFinite(d.getTime()))return NaN;
  return d.getTime();
}
document.getElementById("csvform").addEventListener("submit",async e=>{
  e.preventDefault();const file=document.getElementById("csvfile").files[0],box=document.getElementById("csvresults");box.hidden=true;
  if(!file){msg("csvmsg","Choose a CSV file first.");return;}
  if(file.size>5*1024*1024){msg("csvmsg","Please choose a CSV smaller than 5 MB.");return;}
  try{
    const interval=document.getElementById("csvinterval").value;
    const raw=await file.text(),lines=raw.replace(/^\uFEFF/,"").split(/\r?\n/).filter(x=>x.trim());
    if(lines.length<36)throw new Error("At least 35 candle rows plus a header are required.");
    const headers=parseCsvLine(lines[0]).map(x=>x.toLowerCase().replace(/[ _-]/g,""));
    const find=(...names)=>headers.findIndex(x=>names.includes(x));
    const dateIdx=find("date","timestamp","datetime","tradedate"),timeIdx=find("time","tradetime");
    const openIdx=find("open","openprice"),highIdx=find("high","highprice"),lowIdx=find("low","lowprice");
    const closeIdx=find("close","closingprice","closeprice"),volIdx=find("volume","vol","tradedquantity");
    if(dateIdx<0||closeIdx<0)throw new Error("CSV needs Date (or Timestamp) and Close columns.");
    if(interval!=="daily"&&(timeIdx<0&&headers[dateIdx]!=="timestamp"&&headers[dateIdx]!=="datetime"))throw new Error("Intraday mode needs separate Date and Time columns, or one Timestamp column.");
    if(openIdx<0||highIdx<0||lowIdx<0||volIdx<0)throw new Error("For this analysis, include Open, High, Low and Volume columns as well as Date/Time/Close.");
    const rows=lines.slice(1).map(line=>{
      const c=parseCsvLine(line),num=i=>Number(String(c[i]??"").replace(/,/g,""));
      const date=c[dateIdx]||"",time=timeIdx>=0?c[timeIdx]:"";
      return {date,time,stamp:parseCandleDate(date,time),open:num(openIdx),high:num(highIdx),low:num(lowIdx),close:num(closeIdx),volume:num(volIdx)};
    }).filter(r=>Number.isFinite(r.stamp)&&[r.open,r.high,r.low,r.close,r.volume].every(Number.isFinite)&&r.open>0&&r.high>0&&r.low>0&&r.close>0&&r.volume>=0&&r.high>=Math.max(r.open,r.close,r.low)&&r.low<=Math.min(r.open,r.close,r.high));
    rows.sort((a,b)=>a.stamp-b.stamp);
    if(rows.length<35)throw new Error("Only "+rows.length+" valid candles found. Need at least 35 rows with valid OHLCV values and dates.");
    if(interval!=="daily"){
      const gaps=[];
      for(let i=1;i<rows.length;i++){
        const a=new Date(rows[i-1].stamp),b=new Date(rows[i].stamp);
        const sameDay=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(a)===new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(b);
        if(sameDay){const gap=(rows[i].stamp-rows[i-1].stamp)/60000;if(gap>0)gaps.push(gap);}
      }
      gaps.sort((a,b)=>a-b);
      const medianGap=gaps.length?gaps[Math.floor(gaps.length/2)]:NaN;
      const expected=interval==="5m"?5:15;
      if(!Number.isFinite(medianGap)||Math.abs(medianGap-expected)>1)throw new Error("The selected "+expected+"-minute mode does not match the CSV candle spacing (median "+(Number.isFinite(medianGap)?medianGap.toFixed(1):"unknown")+" minutes). Choose the matching timeframe or use a correctly formatted CSV.");
    }
    const closes=rows.map(r=>r.close),latest=rows[rows.length-1],n=rows.length;
    const e9=emaSeries(closes,9),e12=emaSeries(closes,12),e21=emaSeries(closes,21),e26=emaSeries(closes,26);
    const macd=e12.map((v,i)=>v-e26[i]),macdSignal=emaSeries(macd,9);
    const rsi=rsiLast(closes,14),smaVol=rows.slice(-21,-1).reduce((s,r)=>s+r.volume,0)/20;
    const volumeConfirmed=latest.volume>smaVol;
    const sessionKey=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(latest.stamp));
    const vwapRows=interval==="daily"?rows:rows.filter(r=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(r.stamp))===sessionKey);
    const vwapNumerator=vwapRows.reduce((s,r)=>s+((r.high+r.low+r.close)/3)*r.volume,0);
    const vwapDenominator=vwapRows.reduce((s,r)=>s+r.volume,0);
    const vwap=vwapDenominator>0?vwapNumerator/vwapDenominator:NaN;
    const bullish=latest.close>vwap&&e9[n-1]>e21[n-1]&&rsi>=50&&rsi<70&&macd[n-1]>macdSignal[n-1]&&volumeConfirmed;
    const bearish=latest.close<vwap&&e9[n-1]<e21[n-1]&&rsi>30&&rsi<=50&&macd[n-1]<macdSignal[n-1]&&volumeConfirmed;
    const side=bullish?"BUY":bearish?"SELL":"HOLD";
    const fmt=x=>Number(x).toLocaleString("en-IN",{maximumFractionDigits:2});
    const stamp=new Date(latest.stamp).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"});
    const timeframe=interval==="daily"?"Daily":interval==="15m"?"15-minute":"5-minute";
    box.innerHTML='<div class="csv-metrics"><article><small>INDICATIVE SIGNAL</small><b>'+side+'</b></article><article><small>LAST CLOSE</small><b>₹'+fmt(latest.close)+'</b></article><article><small>RSI (14)</small><b>'+fmt(rsi)+'</b></article><article><small>VWAP</small><b>₹'+(Number.isFinite(vwap)?fmt(vwap):"N/A")+'</b></article><article><small>EMA 9</small><b>₹'+fmt(e9[n-1])+'</b></article><article><small>EMA 21</small><b>₹'+fmt(e21[n-1])+'</b></article><article><small>MACD</small><b>'+fmt(macd[n-1])+'</b></article><article><small>VOLUME CHECK</small><b>'+(volumeConfirmed?"Above avg":"Not confirmed")+'</b></article></div><p class="muted">Timeframe: '+timeframe+' · Valid candles: '+n+' · Latest candle (IST): '+safe(stamp)+'</p><p class="muted">Signal rules require trend, VWAP, RSI, MACD and volume alignment. HOLD means the full checklist did not align. VWAP is calculated over the uploaded file, not necessarily the current trading session.</p><p class="muted"><b>Educational indicator output only.</b> Historical CSV analysis is not a live feed, validated strategy, or investment recommendation. No accuracy or profit is guaranteed. Check source timestamps, session boundaries, costs and slippage before relying on any result.</p>';
    box.hidden=false;msg("csvmsg","Analysis complete. "+timeframe+" candles were processed locally; the file was not uploaded.");
  }catch(err){msg("csvmsg",err.message);}
});
