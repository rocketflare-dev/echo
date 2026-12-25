/** The performance page: one HTML file with nothing to load, drawn from the saved runs and the review. */

const esc = value =>
  String(value).replace(
    /[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]
  )
const number = value =>
  value.toLocaleString('en-GB', { maximumFractionDigits: Math.abs(value) < 100 ? 1 : 0 })
const shown = (value, unit) =>
  unit === 'ms' && value >= 1000
    ? `${number(value / 1000)} s`
    : unit === '/s'
      ? `${number(value)}/s`
      : `${number(value)}${unit ? ` ${unit}` : ''}`
const day = at =>
  new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/** Bars shown for one number: the first run, then the latest ones. */
const BARS = 8
/** Smaller than this is noise between two runs of the same code. */
const NOISE = 0.1

function change(first, last, better) {
  if (first === undefined || first === last) return { word: 'No change', tone: 'same' }
  const ratio = first === 0 ? Number.POSITIVE_INFINITY : last / first
  if (Math.abs(ratio - 1) < NOISE) return { word: 'About the same', tone: 'same' }
  const good = last < first === (better === 'lower')
  const times = ratio > 1 ? ratio : 1 / ratio
  const by = times >= 2 ? `${number(times)}×` : `${Math.round(Math.abs(ratio - 1) * 100)}%`
  return {
    word: `${good ? '✓' : '▲'} ${by} ${good ? 'better' : 'worse'}`,
    tone: good ? 'good' : 'bad',
  }
}

const STATUS = { open: '○ To do', fixed: '✓ Fixed', watch: '◔ Watching' }

/** One profile's runs, oldest first, as key → what each run measured. */
function history(runs) {
  const metrics = new Map()
  for (const run of runs)
    for (const scenario of run.scenarios)
      for (const metric of scenario.metrics) {
        const held = metrics.get(metric.key) ?? { ...metric, points: [] }
        metrics.set(metric.key, {
          ...held,
          ...metric,
          points: [...held.points, { run, value: metric.value }],
        })
      }
  return metrics
}

function bars({ label, unit, better, points }) {
  const few = points.length > BARS ? [points[0], ...points.slice(1 - BARS)] : points
  const most = Math.max(...few.map(p => p.value)) || 1
  const last = few.at(-1)
  const { word, tone } = change(few.length > 1 ? few[0].value : undefined, last.value, better)
  const rows = few
    .map(
      ({
        run,
        value,
      }) => `<li${value === last.value && run === last.run ? ' class="now"' : ''} title="${esc(`${day(run.at)}, ${run.commit}`)}">
        <span class="run">${esc(run.label)}</span>
        <span class="track"><i style="width:${Math.max(0.5, (value / most) * 100).toFixed(1)}%"></i></span>
        <b>${shown(value, unit)}</b></li>`
    )
    .join('')
  return `<figure><figcaption>${esc(label)}${
    few.length > 1 ? `<span class="tag ${tone}">${word}</span>` : ''
  }<small>${better === 'lower' ? 'Lower' : 'Higher'} is better</small></figcaption><ul>${rows}</ul></figure>`
}

function table(runs, metrics) {
  const head = runs.map(
    r => `<th scope="col">${esc(r.label)}<small>${day(r.at)}<br>${esc(r.commit)}</small></th>`
  )
  const body = [...metrics.values()].map(m => {
    const at = new Map(m.points.map(p => [p.run, p.value]))
    const cells = runs.map(r => `<td>${at.has(r) ? shown(at.get(r), m.unit) : '–'}</td>`)
    return `<tr><th scope="row">${esc(m.label)}</th>${cells.join('')}</tr>`
  })
  return `<div class="scroll"><table><thead><tr><th scope="col">Measured</th>${head.join('')}</tr></thead><tbody>${body.join('')}</tbody></table></div>`
}

export function drawReport(saved, review) {
  const profile = saved.at(-1)?.profile
  // Another size is another question: the page shows the latest run's.
  const runs = saved.filter(run => run.profile === profile)
  const metrics = history(runs)
  const last = runs.at(-1)

  const headline = review.headline.flatMap(key => {
    const m = metrics.get(key)
    if (!m) return []
    const [first, now] = [m.points[0].value, m.points.at(-1).value]
    const moved = m.points.length > 1
    const { word, tone } = change(first, now, m.better)
    return `<div class="stat"><p>${esc(m.label)}</p><strong>${shown(now, m.unit)}</strong>${
      moved
        ? `<span class="tag ${tone}">${word}</span><small>was ${shown(first, m.unit)}</small>`
        : ''
    }</div>`
  })
  const findings = review.findings.map(f => {
    const numbers = f.metrics.flatMap(key => {
      const m = metrics.get(key)
      if (!m) return []
      const [first, now] = [m.points[0].value, m.points.at(-1).value]
      const values =
        m.points.length > 1
          ? `${shown(first, m.unit)} → <b>${shown(now, m.unit)}</b>`
          : `<b>${shown(now, m.unit)}</b>`
      return `<li>${esc(m.label)}: ${values}</li>`
    })
    return `<li class="finding"><div><span class="tag ${f.status}">${STATUS[f.status]}</span><h3>${esc(f.title)}</h3>
      <p>${esc(f.what)}</p><p><b>${f.status === 'fixed' ? 'What changed' : 'Fix'}:</b> ${esc(f.fix)}</p></div>
      <aside><small>Grows with</small><p>${esc(f.grows)}</p>${numbers.length ? `<ul>${numbers.join('')}</ul>` : '<small>Not measured by the load test</small>'}</aside></li>`
  })
  const charts = (last?.scenarios ?? []).map(
    s =>
      `<section class="scenario"><h3>${esc(s.title)}</h3><p>${esc(s.about)}</p><div class="charts">${s.metrics
        .map(m => bars(metrics.get(m.key)))
        .join('')}</div></section>`
  )

  const next = review.next.map(
    n => `<li class="finding"><div><h3>${esc(n.title)}</h3><p>${esc(n.what)}</p><p><b>Take care:</b> ${esc(n.care)}</p></div>
      <aside><small>Would save (estimate)</small><p>${esc(n.saves)}</p><small>Who does it</small><p>${n.sources
        .map(([who, url]) => `<a href="${esc(url)}">${esc(who)}</a>`)
        .join(', ')}</p></aside></li>`
  )

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${esc(review.title)}</title>
<style>
:root{color-scheme:light dark;--page:light-dark(#f7f7f2,#161711);--card:light-dark(#fff,#1f201a);--ink:light-dark(#20211a,#eeefe6);--soft:light-dark(#5d5f51,#a9ab9b);--line:light-dark(#e2e3d8,#34362b);--bar:light-dark(#66752a,#a3b558);--was:light-dark(#c3c8a9,#575c40);--good:light-dark(#226b2f,#7fcf8c);--bad:light-dark(#a5341f,#f19a86)}
*{box-sizing:border-box;margin:0}
body{background:var(--page);color:var(--ink);font:16px/1.55 system-ui,sans-serif;padding:clamp(1.25rem,4vw,4rem) 1.25rem}
main{max-width:68rem;margin:auto;display:grid;gap:3.5rem}
h1{font-size:clamp(2rem,5vw,3rem);line-height:1.1;letter-spacing:-.025em}
h2{font-size:1.5rem;letter-spacing:-.015em;margin-bottom:1rem}
h3{font-size:1.08rem;line-height:1.35}
p{max-width:44rem;text-wrap:pretty}
small{color:var(--soft);font-size:.82rem;font-weight:400}
ul,ol{list-style:none;padding:0}
code{font:.88em ui-monospace,monospace;background:var(--card);border:1px solid var(--line);border-radius:5px;padding:.1em .4em}
header{display:grid;gap:1rem}header .lead{font-size:1.15rem}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(13rem,1fr));gap:1rem;margin-top:1rem}
.stat,.finding,figure,.later li,.scroll{background:var(--card);border:1px solid var(--line);border-radius:10px}
.stat{padding:1rem 1.15rem}.stat p{font-size:.88rem;color:var(--soft)}
.stat strong{display:block;font-size:2.1rem;line-height:1.3;letter-spacing:-.02em}
.stat small{margin-left:.5rem}
.tag{font-size:.8rem;font-weight:600;color:var(--soft);white-space:nowrap}
.tag.good,.tag.fixed{color:var(--good)}.tag.bad{color:var(--bad)}
.findings{margin-top:1rem;display:grid;gap:.75rem}
.finding{padding:1.15rem 1.25rem;display:grid;grid-template-columns:1fr 17rem;gap:1rem 2rem}
.finding>div{display:grid;gap:.4rem;align-content:start}
.finding aside{border-left:1px solid var(--line);padding-left:1.25rem;font-size:.9rem}
.finding aside ul{margin-top:.6rem;display:grid;gap:.25rem}
.scenario{margin-top:2rem}.scenario>p{color:var(--soft);margin:.25rem 0 1rem}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,25rem),1fr));gap:.75rem}
figure{padding:1rem 1.15rem}
figcaption{font-weight:600;font-size:.94rem;display:flex;flex-wrap:wrap;gap:0 .75rem;align-items:baseline;margin-bottom:.6rem}
figcaption small{flex-basis:100%}
figure li{display:grid;grid-template-columns:7.5rem 1fr 5.5rem;gap:.6rem;align-items:center;font-size:.86rem;color:var(--soft);padding:.2rem 0}
figure li.now{color:var(--ink)}
.run{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.track i{display:block;height:.85rem;border-radius:0 4px 4px 0;background:var(--was)}
.now .track i{background:var(--bar)}
figure b{font-weight:500;font-variant-numeric:tabular-nums}.now b{font-weight:700}
figure li:hover .track i{filter:brightness(1.12)}
.later ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr));gap:.75rem;margin-top:1rem}
.later li{padding:1rem 1.15rem}.later h3{font-size:.98rem}.later li p{color:var(--soft);font-size:.9rem;margin-top:.3rem}
.how{display:grid;gap:.6rem}.how p+ul{display:grid;gap:.5rem}
a{color:inherit}aside p+small{display:block;margin-top:.6rem}
summary{cursor:pointer;font-weight:600;padding:.4rem 0}
.scroll{overflow-x:auto;margin-top:.5rem}
table{border-collapse:collapse;width:100%;font-size:.88rem;font-variant-numeric:tabular-nums}
th,td{padding:.5rem .9rem;text-align:right;border-bottom:1px solid var(--line);vertical-align:top;white-space:nowrap}
th:first-child{text-align:left}tbody th{font-weight:400}thead small{display:block}tbody tr:last-child>*{border:0}
@media(max-width:46rem){.finding{grid-template-columns:1fr}.finding aside{border:0;border-top:1px solid var(--line);padding:.8rem 0 0}figure li{grid-template-columns:6rem 1fr 4.8rem}}
</style>
</head>
<body><main>
<header><h1>${esc(review.title)}</h1><p class="lead">${esc(review.summary)}</p>
<p><small>${esc(review.target)}${last ? ` Last measured ${day(last.at)} (${esc(last.label)}).` : ''}</small></p>
<div class="stats">${headline.join('')}</div></header>
<section><h2>What was found</h2><ol class="findings">${findings.join('')}</ol></section>
<section><h2>What to do next</h2><p>How others keep fast-moving conversations cheap, and what that would mean here. Best first.</p><ol class="findings">${next.join('')}</ol></section>
<section><h2>Measurements</h2><p>Each bar is one saved run${runs.length > 1 ? ', oldest first; the darkest is the latest' : ''}. They were taken on a developer’s machine, with ${last?.size.rttMs ?? 0} ms added to each trip to the database, as in the live app. Compare them with each other, not with the live site.</p>${charts.join('')}</section>
<section class="later"><h2>Fine for now</h2><p>These grow too, but hold at this size. Each says what should bring us back to it.</p><ul>${review.later
    .map(l => `<li><h3>${esc(l.title)}</h3><p>${esc(l.when)}</p></li>`)
    .join('')}</ul></section>
<section class="how"><h2>Measuring again</h2>
<p>Run <code>pnpm load</code> to compare your working copy with the last saved run. The first run builds the test workspace; after that it takes about a minute.</p>
<ul><li><code>pnpm load --save "Name of the change"</code> keeps the run and redraws this page.</li>
<li>To measure something new, add a file to <code>apps/web/tests/messaging/load/scenarios/</code>. It is picked up by itself.</li>
<li>To measure a bigger workspace, add a size to <code>profiles.ts</code> beside it and pass <code>--profile</code>.</li>
<li>The findings are in <code>docs/app/performance/review.mjs</code>. <code>pnpm load --report</code> redraws the page after an edit.</li></ul>
<details><summary>Every number from every run</summary>${table(runs, metrics)}</details></section>
</main></body></html>
`
}
