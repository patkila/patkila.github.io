/** All UI CSS: vintage alpine ski poster meets arcade. Sizes scale from --k, set by viewport. */
const CSS = `
.gf { --cream:#f4ead2; --red:#b3261e; --pine:#1f4a38; --ice:#9fd8e8; --ink:#10222e;
  --k:clamp(0.68px, min(0.072vw, 0.128vh), 1.5px);
  position:fixed; inset:0; z-index:10; pointer-events:none; overflow:hidden; user-select:none; color:var(--cream);
  font-family:"Avenir Next Condensed","Roboto Condensed","Arial Narrow","Helvetica Neue",system-ui,sans-serif;
  font-stretch:condensed; font-weight:800; font-style:italic; text-transform:uppercase; }
.gf div, .gf button, .gf svg { box-sizing:border-box; }
.gf [hidden] { display:none !important; }
.gf .abs { position:absolute; }
.gf .print { text-shadow: calc(var(--k)*3) calc(var(--k)*3) 0 var(--ink), 0 0 calc(var(--k)*14) rgba(8,20,30,.45); }
.gf .tag { display:inline-block; background:var(--red); color:var(--cream); padding:.1em .7em .14em; transform:skewX(-10deg);
  box-shadow: calc(var(--k)*3) calc(var(--k)*3) 0 var(--ink); letter-spacing:.14em; font-size:calc(var(--k)*15); }
.gf .num { font-variant-numeric:tabular-nums; line-height:.92; }

.gf-dist { left:calc(var(--k)*26); top:calc(var(--k)*20); }
.gf-dist .num { font-size:calc(var(--k)*76); margin-top:calc(var(--k)*4); }
.gf-dist small, .gf-speed small { font-size:.34em; margin-left:.2em; color:var(--ice); }
.gf-speed { font-size:calc(var(--k)*34); }
.gf-score { right:calc(var(--k)*26); top:calc(var(--k)*20); text-align:right; }
.gf-score .tag { background:var(--pine); }
.gf-score .num { font-size:calc(var(--k)*54); margin-top:calc(var(--k)*4); }
.gf-combo { display:inline-block; margin-top:calc(var(--k)*8); background:var(--cream); color:var(--red); padding:0 .5em .12em;
  font-size:calc(var(--k)*40); transform:skewX(-10deg); box-shadow:calc(var(--k)*4) calc(var(--k)*4) 0 var(--ink); }
.gf-combo i { display:block; height:calc(var(--k)*6); background:var(--red); transform-origin:left; }

.gf-pop { opacity:0; transition:opacity .2s; }
.gf-pop.on { opacity:1; }
.gf-calls { left:calc(var(--k)*26); top:48%; display:flex; flex-direction:column; align-items:flex-start; gap:calc(var(--k)*8); width:26vw; }
.gf-call { transform-origin:left center; font-size:calc(var(--k)*34); line-height:1; max-width:100%; }
.gf-call b { display:block; color:var(--cream); }
.gf-call span { display:table; font-size:.62em; background:var(--cream); color:var(--red); padding:0 .4em; margin-top:.15em; transform:skewX(-10deg); }

.gf-card { left:calc(var(--k)*26); top:calc(var(--k)*202); transform-origin:left; }
.gf-card h2 { margin:0 0 calc(var(--k)*4); font-size:calc(var(--k)*38); line-height:1; letter-spacing:.06em; }
.gf-card .tag { font-size:calc(var(--k)*15); background:var(--pine); }
.gf-hint { left:calc(50% + var(--k)*130); top:72%; transform-origin:left; white-space:nowrap; }
.gf-hint div { display:inline-block; background:var(--cream); color:var(--ink); border:calc(var(--k)*3) solid var(--ink);
  padding:.22em .8em; font-size:calc(var(--k)*24); transform:skewX(-6deg); box-shadow:calc(var(--k)*4) calc(var(--k)*4) 0 var(--red); }
.gf-bonk { left:60%; top:31%; font-size:calc(var(--k)*72); line-height:1; color:#ffd45c; rotate:-8deg; white-space:nowrap;
  -webkit-text-stroke:calc(var(--k)*3) var(--red); }
.gf-bonk span { display:block; font-size:.6em; }
.gf-live { left:calc(50% + var(--k)*125); top:49%; font-size:calc(var(--k)*28); line-height:1; white-space:nowrap; transform-origin:left; }
.gf-live b { display:block; }
.gf-live span { display:table; background:var(--cream); color:var(--red); padding:0 .4em .05em; margin-top:.12em; transform:skewX(-10deg); text-shadow:none; }
.gf circle { fill:none; stroke-linecap:round; }
.gf-loop { position:absolute; left:0; bottom:100%; width:calc(var(--k)*62); height:calc(var(--k)*62); margin-bottom:calc(var(--k)*8); display:none; }
.gf-live.loop { opacity:1; }
.gf-live.loop .gf-loop { display:block; }
.gf-live.loop:not(.on) b, .gf-live.loop:not(.on) span { visibility:hidden; }
.gf-mash { left:0; right:0; top:70%; display:flex; justify-content:center; opacity:0; visibility:hidden; }
.gf-mash.on { opacity:1; visibility:visible; }
.gf-mash > div { display:flex; align-items:center; gap:calc(var(--k)*14); font-size:calc(var(--k)*40); }
.gf-ring { width:calc(var(--k)*70); height:calc(var(--k)*70); }

.gf-mirror { opacity:0; }
.gf-mirror > div { position:absolute; inset:0; }
.gf-mirror.shake > div { animation:gf-shake .14s linear infinite; }
@keyframes gf-shake { 25% { transform:translate(calc(var(--k)*3),calc(var(--k)*-2)) rotate(.4deg); } 75% { transform:translate(calc(var(--k)*-3),calc(var(--k)*2)) rotate(-.4deg); } }
/* two rings with a hole where the sky's picture shows through */
.gf-mirror i { position:absolute; border-radius:calc(var(--k)*26); -webkit-mask:linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite:xor; mask-composite:exclude; }
.gf-mirror .leather { inset:calc(var(--k)*-12); padding:calc(var(--k)*9); border-radius:calc(var(--k)*34); background:linear-gradient(160deg,#8a4f2a,#4a2814 55%,#6e3b1d); }
.gf-mirror .leather::after { content:''; position:absolute; inset:calc(var(--k)*3.5); border:calc(var(--k)*1.5) dashed #e8c99a; border-radius:calc(var(--k)*30); }
.gf-mirror .chrome { inset:calc(var(--k)*-4); padding:calc(var(--k)*7); background:linear-gradient(170deg,#fff,#aab7c0 22%,#4d5c66 48%,#eef4f7 62%,#7f8d97 85%,#dfe7ec); }
.gf-mirror .stem { -webkit-mask:none; mask:none; left:calc(50% - var(--k)*7); bottom:100%; width:calc(var(--k)*14); height:40px; border-radius:0;
  margin-bottom:calc(var(--k)*8); background:linear-gradient(90deg,#4d5c66,#f4f8fa 40%,#7f8d97); }
.gf-mirror span { position:absolute; left:50%; top:100%; translate:-50% -30%; white-space:nowrap; background:var(--ink); color:var(--cream);
  border:calc(var(--k)*2) solid #cfd9df; border-radius:calc(var(--k)*6); padding:0 .6em .08em; font-size:calc(var(--k)*24); }
.gf-mirror small { font-size:.6em; letter-spacing:.14em; color:var(--ice); }
.gf-mirror.shake b { color:#ff8a70; }

.gf kbd { display:inline-block; font:inherit; font-style:normal; min-width:1.7em; padding:.02em .42em; text-align:center; background:var(--cream);
  color:var(--ink); border:2px solid var(--ink); border-radius:.28em; box-shadow:0 .18em 0 var(--ink); line-height:1.25; text-shadow:none; }

.gf-aval { left:50%; bottom:calc(var(--k)*14); width:min(44vw, calc(var(--k)*560)); transform:translateX(-50%); }
.gf-track { position:relative; height:calc(var(--k)*40); overflow:hidden; background:linear-gradient(var(--ink),#1d4256);
  border:calc(var(--k)*3) solid var(--cream); box-shadow:calc(var(--k)*4) calc(var(--k)*4) 0 rgba(10,24,34,.75); transform:skewX(-10deg); }
.gf-wall { position:absolute; top:0; bottom:0; left:-100%; width:100%; will-change:transform; }
.gf-wall svg { position:absolute; inset:0; width:100%; height:100%; }
.gf-goat { position:absolute; right:calc(var(--k)*8); bottom:calc(var(--k)*3); width:calc(var(--k)*40); height:calc(var(--k)*30); }
.gf-gap { display:flex; justify-content:space-between; align-items:flex-end; margin-bottom:calc(var(--k)*5); font-size:calc(var(--k)*24); }
.gf-gap .tag { font-size:calc(var(--k)*14); }
.gf-aval.hot .gf-track { animation:gf-pulse .45s infinite alternate; }
.gf-aval.hot .gf-gap b { color:#ff8a70; }
@keyframes gf-pulse { from { border-color:var(--cream); } to { border-color:var(--red); background:var(--red); } }
.gf-frost { inset:0; opacity:0; background:
  radial-gradient(ellipse 72% 68% at 50% 50%, transparent 55%, rgba(176,224,240,.55) 82%, rgba(240,250,255,.95) 108%); }
.gf-charge { left:calc(50% - var(--k)*190); top:66%; width:calc(var(--k)*70); height:calc(var(--k)*70); opacity:0; }

.gf-screen { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; pointer-events:auto; text-align:center; }
.gf-title { justify-content:space-between; align-items:flex-start; text-align:left; padding:calc(var(--k)*20) calc(var(--k)*26) calc(var(--k)*24); cursor:pointer;
  background:radial-gradient(ellipse 60% 55% at 0 0, rgba(10,28,42,.55), transparent 70%), radial-gradient(ellipse 65% 50% at 0 100%, rgba(10,28,42,.75), transparent 75%); }
.gf-logo { display:block; width:min(40vw, calc(var(--k)*520)); height:auto; overflow:visible; }
.gf-best { font-size:calc(var(--k)*22); margin:calc(var(--k)*6) 0 0 calc(var(--k)*8); }
.gf-title button { margin-left:calc(var(--k)*6); }
.gf-legend { font-size:calc(var(--k)*16); margin-top:calc(var(--k)*18); letter-spacing:.05em; }
.gf-legend > p { display:flex; flex-wrap:wrap; gap:calc(var(--k)*6) calc(var(--k)*16); margin:calc(var(--k)*8) 0 0; }
.gf-legend span { display:flex; align-items:center; gap:.4em; white-space:nowrap; }
.gf button { pointer-events:auto; cursor:pointer; font:inherit; text-transform:uppercase; color:var(--cream); background:var(--red);
  border:calc(var(--k)*3) solid var(--cream); padding:.12em 1.3em .18em; font-size:calc(var(--k)*30); letter-spacing:.1em;
  transform:skewX(-10deg); box-shadow:calc(var(--k)*5) calc(var(--k)*5) 0 var(--ink); }
.gf button:hover { background:#d1362c; }
.gf button:focus-visible { outline:calc(var(--k)*4) solid var(--ice); outline-offset:calc(var(--k)*4); }
.gf button.alt { background:var(--pine); }
.gf-dim { justify-content:center; gap:calc(var(--k)*16); background:rgba(9,24,37,.62); }
.gf-dim h1 { margin:0; max-width:92%; font-size:calc(var(--k)*92); line-height:.95; letter-spacing:.04em; }
.gf-pause .gf-legend { max-width:calc(var(--k)*760); margin-top:calc(var(--k)*10); }
.gf-pause .gf-legend > p { justify-content:center; }

/* game over: the burial stays visible in the middle, results right, postcard left */
.gf-over { background:rgba(9,24,37,0); transition:background .4s; }
.gf-over.in { background:rgba(9,24,37,.25); }
.gf-results { position:absolute; right:calc(var(--k)*30); bottom:calc(var(--k)*28); width:min(34vw, calc(var(--k)*430)); display:flex; flex-direction:column;
  align-items:center; gap:calc(var(--k)*14); animation:gf-rise .35s ease-out both; }
.gf-results h1 { margin:0; font-size:calc(var(--k)*46); line-height:.98; letter-spacing:.04em; }
.gf-ticket { align-self:stretch; background:var(--cream); color:var(--ink); border:calc(var(--k)*4) solid var(--ink); outline:calc(var(--k)*5) solid var(--cream);
  margin-top:calc(var(--k)*24); padding:calc(var(--k)*14) calc(var(--k)*22); box-shadow:calc(var(--k)*12) calc(var(--k)*12) 0 var(--red); position:relative; }
.gf-ticket small { font-size:calc(var(--k)*15); letter-spacing:.16em; color:var(--pine); }
.gf-total { display:flex; justify-content:center; align-items:flex-end; gap:calc(var(--k)*24); }
.gf-total b { display:block; font-size:calc(var(--k)*78); line-height:.95; color:var(--red); }
.gf-total div + div b { font-size:calc(var(--k)*38); color:var(--ink); }
.gf-short { font-size:calc(var(--k)*19); color:var(--red); margin-top:calc(var(--k)*4); }
.gf-parts { display:flex; justify-content:center; gap:calc(var(--k)*22); font-size:calc(var(--k)*19); margin-top:calc(var(--k)*6); }
.gf-tricks { list-style:none; margin:calc(var(--k)*8) 0 0; padding:calc(var(--k)*6) 0 0; border-top:2px dashed var(--pine); font-size:calc(var(--k)*18); }
.gf-tricks li { display:flex; justify-content:space-between; text-align:left; }
.gf-stamp { position:absolute; right:calc(var(--k)*-22); top:calc(var(--k)*-30); background:var(--red); color:var(--cream); padding:.2em .6em;
  font-size:calc(var(--k)*24); border:calc(var(--k)*3) double var(--cream); rotate:11deg; animation:gf-stamp .5s cubic-bezier(.2,1.6,.4,1) both .3s; }
.gf-again { font-size:calc(var(--k)*15); }
.gf-post { position:absolute; left:calc(var(--k)*30); bottom:calc(var(--k)*28); width:min(32vw, calc(var(--k)*470)); display:flex; flex-direction:column;
  align-items:center; gap:calc(var(--k)*16); }
.gf-post canvas { width:100%; height:auto; rotate:-3.5deg; filter:drop-shadow(0 calc(var(--k)*10) calc(var(--k)*12) rgba(6,16,26,.55)); animation:gf-land .55s cubic-bezier(.3,1.3,.5,1) both .25s; }
.gf-post nav { display:flex; gap:calc(var(--k)*22); }
.gf-post button { font-size:calc(var(--k)*22); background:var(--pine); }
.gf-post output { font-size:calc(var(--k)*17); min-height:1.2em; }
@keyframes gf-rise { from { opacity:0; transform:translateY(30px); } }
@keyframes gf-stamp { from { opacity:0; transform:scale(2.6); } }
@keyframes gf-land { from { opacity:0; transform:translateY(-40vh) rotate(-16deg) scale(1.35); } }

@media (prefers-reduced-motion: reduce) {
  .gf-aval.hot .gf-track { animation:none; border-color:var(--red); }
  .gf-mirror.shake > div, .gf-stamp, .gf-results, .gf-post canvas { animation:none; }
  .gf-pop, .gf-over { transition:none; }
}
`

export function injectStyle(): void {
  const el = document.createElement('style')
  el.textContent = CSS
  document.head.append(el)
}

/** Small DOM helper: element with class and inner HTML, appended to parent. */
export function el<K extends keyof HTMLElementTagNameMap>(parent: Element, tag: K, className: string, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  e.className = className
  e.innerHTML = html
  parent.append(e)
  return e
}
