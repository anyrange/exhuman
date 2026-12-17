// Server-rendered, aggregate numbers only. No external resources or scripts.
export function usageLogin(message=''){
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Humanoit · Sign in</title>
<style>
*{box-sizing:border-box}
body{display:grid;place-items:center;min-height:100svh;margin:0;padding:24px;background:#191816;color:#f8f5ee;font:15px/1.5 system-ui,sans-serif}
form{width:min(360px,100%)}
h1{font-size:22px;margin:0 0 24px}
input,button{display:block;width:100%;font:inherit;padding:10px 12px;border-radius:6px}
input{margin-top:6px;color:inherit;background:#242321;border:1px solid #655e56}
input:focus-visible{outline:2px solid #ffb47c}
p{color:#c3bdb5;font-size:14px}
[role=alert]{color:#ffae96}
button{cursor:pointer;background:#ffb47c;color:#211913;font-weight:650;border:0;margin-top:20px}
</style>
<form action="/usage/login" method="post">
<h1>Humanoit / Usage</h1>
<label>Dashboard password<input type="password" name="password" autocomplete="current-password" required autofocus></label>
${message?'<p role="alert">'+message+'</p>':''}
<p>Stay signed in on this browser for 30 days.</p>
<button>Sign in</button></form></html>`
}

export function usagePage({daily,week,month,all}){
  const number=n=>n.toLocaleString('en-US')
  const today=daily[0]
  const recent=daily.slice(0,30)
  const peak=Math.max(...recent.map(d=>d.active))
  const cells=values=>values.map(n=>'<td>'+number(n)+'</td>').join('')
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Humanoit · Usage</title>
<style>
*{box-sizing:border-box}
body{margin:0 auto;padding:36px 22px;max-width:1060px;background:#191816;color:#f8f5ee;font:15px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums}
header,.legend{display:flex;gap:18px;align-items:center;flex-wrap:wrap}
header{justify-content:space-between;border-bottom:1px solid #46423d;padding-bottom:16px}
h1,h2,p{margin:0}h1{font-size:19px}h2{font-size:17px;margin:30px 0 8px}
a,button{color:#ffc494;text-underline-offset:4px}
button{background:none;border:1px solid #655e56;border-radius:5px;font:inherit;padding:5px 10px;cursor:pointer}
p,.legend,small,th{color:#c3bdb5;font-size:13px}
strong{font-size:38px;letter-spacing:-1px}
.chart{display:flex;height:132px;align-items:end;gap:4px;border-bottom:1px solid #71685f;margin:20px 0 8px}
.bar{width:100%;display:flex;flex-direction:column;max-width:64px}
.new{background:#ffb47c}.back{background:#81c7bc}
i{display:inline-block;width:10px;height:10px;margin-right:6px}
.scroll{overflow:auto}
table{border-collapse:collapse;width:100%;text-align:right;white-space:nowrap}
th,td{padding:9px 10px;border-bottom:1px solid #3a3733}
th{font-weight:500}th:first-child{text-align:left;padding-left:0}
tbody tr:hover{background:#292624}tbody tr:first-child>*{color:#ffc494}
.daily tr>*:nth-child(6){font-weight:700}
footer{margin-top:22px}footer p{margin:6px 0}
</style>
<header><h1>Humanoit / Usage</h1><div class="legend"><a href="/usage/daily.csv">Download daily CSV</a>
<form method="post" action="/usage/logout"><button>Sign out</button></form></div></header>
<h2>Active today · ${today.day} UTC</h2>
<strong>${number(today.active)}</strong>
<div class="legend"><span><i class="new"></i>${number(today.newActive)} new</span><span><i class="back"></i>${number(today.returningActive)} returning</span></div>
<div class="chart" role="img" aria-label="Daily active browsers, oldest to newest. Values in the daily table.">
${recent.reverse().map(d=>`<div class="bar" title="${d.day} · ${d.newActive} new, ${d.returningActive} returning" style="height:${100*d.active/(peak||1)}%"><div class="new" style="flex:${d.newActive}"></div><div class="back" style="flex:${d.returningActive}"></div></div>`).join('')}
</div>
<p>${recent[0].day} – ${today.day} · Peak of ${number(peak)} active browsers per day</p>
<h2>Unique browsers</h2>
<div class="scroll"><table><thead><tr><th>Period</th><th>Visited</th><th>Editor ready</th><th>Active</th></tr></thead>
<tbody>${[['Today',today],['Last 7 days',week],['Last 30 days',month],['All time',all]].map(([label,d])=>`<tr><th>${label}</th>${cells([d.visitors,d.ready,d.active])}</tr>`).join('')}</tbody></table></div>
<h2>Daily activity</h2>
<p>Each period includes today so far. Tracking started on ${daily.at(-1).day} UTC.</p>
<div class="scroll"><table class="daily"><thead><tr><th>Date (UTC)</th><th>Visitors</th><th>New visitors</th><th>Returning</th><th>Editor ready</th><th>Active</th><th>New active</th><th>Returning active</th></tr></thead>
<tbody>${daily.slice(0,30).map(d=>`<tr><th>${d.day}</th>${cells([d.visitors,d.newVisitors,d.returningVisitors,d.ready,d.active,d.newActive,d.returningActive])}</tr>`).join('')}</tbody></table></div>
<footer><p>Active means a click, key press or scroll after the editor was ready. A visit alone includes people who stopped at setup.</p>
<p>New visitors first visited that day. New active browsers first interacted that day, even if they visited earlier.</p>
<p>Counts approximate people. Different devices or cleared storage can count twice. Privacy preferences can exclude visits.</p></footer>
</html>`
}
