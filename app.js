// Manual Part Map: which page of a set's building instructions uses each part. Static data in data/.
// Visitors can correct the map: their fixes stay in this browser (localStorage) and can be exported as a file the
// site's owner imports into AMB (`amb manual-map --import-corrections fixes.json`) to correct it for everyone.
'use strict'
const app = document.getElementById('app')
const cache = {}
const get = name => cache[name] ??= fetch(`data/${name}`).then(r => { if (!r.ok) throw new Error(r.status); return r.json() })
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const words = s => String(s ?? '').toLowerCase().replace(/(\d)\s*x\s*(?=\d)/g, '$1 x ').split(/\s+/).filter(Boolean)
const norm = s => String(s ?? '').toLowerCase().replace(/(\d)\s*x\s*(?=\d)/g, '$1 x ')
const legoUrl = sn => `https://www.lego.com/service/buildinginstructions/${encodeURIComponent(sn.split('-')[0])}`
const pic = (img, alt) => img ? `<img class="pic" loading="lazy" src="${esc(img)}" alt="${esc(alt)}">` : '<span class="nopic">no picture</span>'
const where = (u, multi) => `${multi ? `booklet ${u.b} · ` : ''}p.${u.p}${u.s ? ` · step ${u.s}` : ''} · ×${u.q}`
const STATUS = { short: (e) => `${e.found} of ${e.qty} located`, extra: (e) => `found ${e.found}, set has ${e.qty}`,
  minifig: () => 'minifigure part: not labelled in the manual', tool: () => 'not labelled in the manual' }

// ---------------------------------------------------------------- your fixes (this browser only)
const FIX_KEY = sn => `mpm-fixes-${sn}`
function loadFixes(sn) { try { return JSON.parse(localStorage.getItem(FIX_KEY(sn)) || '[]') } catch { return [] } }
function saveFixes(sn, list) { try { localStorage.setItem(FIX_KEY(sn), JSON.stringify(list)) } catch { /* private mode: kept for this visit */ } }
const samePlace = (u, f) => u.b === f.booklet && u.p === f.page && (u.s ?? null) === (f.step ?? null)

// the map as this visitor corrected it: added pages count, "not here" ones don't, checked ones are sure
function withFixes(elements, fixes, model) {
  const mine = fixes.filter(f => (f.model ?? 1) === model)
  return elements.map(e => {
    const fx = mine.filter(f => f.element_id === e.id)
    if (!fx.length) return e
    const uses = e.uses.map(u => {
      const rej = fx.find(f => f.reject && samePlace(u, f)), ok = fx.find(f => f.confirm && samePlace(u, f))
      return rej ? { ...u, rejected: true, fix: rej.fid } : ok ? { ...u, unsure: false, checked: true, fix: ok.fid } : u
    }).concat(fx.filter(f => !f.reject && !f.confirm).map(f => ({ b: f.booklet, p: f.page, s: f.step, q: f.quantity, yours: true, fix: f.fid })))
      .sort((a, b) => a.b - b.b || a.p - b.p || (a.s || 0) - (b.s || 0))
    const found = uses.filter(u => !u.rejected).reduce((n, u) => n + u.q, 0)
    const unlabelled = (e.status === 'minifig' || e.status === 'tool') && found === 0
    return { ...e, uses, found, status: unlabelled ? e.status : found === e.qty ? 'ok' : found < e.qty ? 'short' : 'extra' }
  })
}
const bucket = e => ['short', 'minifig', 'tool'].includes(e.status) ? 'missing'
  : e.status === 'extra' || e.uses.some(u => !u.rejected && u.unsure) ? 'unsure' : 'located'
const SECTIONS = [
  ['missing', 'Not located', 'Pieces the reader could not place on a page: parts drawn without a label (such as hoses) or a missed parts box. If you know the page, add it.'],
  ['unsure', 'Low confidence', 'Matched between lookalike parts (dashed), or found more often than the set has. Check the page, then ✓ confirm or × reject.'],
  ['located', 'Located', 'Found and adding up. You can still confirm, edit or reject any page.'],
]

function route() {
  const h = location.hash.replace(/^#\/?/, '')
  const [kind, id, sub] = h.split('?')[0].split('/').map(decodeURIComponent)
  window.scrollTo(0, 0)
  if (kind === 'set' && id) return showSet(id, sub || 'parts')
  if (kind === 'part' && id) return showPart(id)
  if (kind === 'search' && id) return showSearch(id)
  return home()
}

async function home() {
  const sets = await get('sets.json')
  document.title = 'Manual Part Map'
  app.innerHTML = `<h1>Where is each part in the instructions?</h1>
    <p class="lead">For every part of a set: the page, the step and how many the instructions add there. Handy for
      finding where a part goes, checking a build, or taking a set apart for something new.</p>
    <div class="cards">${sets.map(s => `<a class="card" href="#/set/${esc(s.set)}">
      <span class="num">${esc(s.set)}</span><b>${esc(s.name)}</b>
      <span class="muted small">${esc(s.year)}${s.theme ? ` · ${esc(s.theme)}` : ''}${s.models > 1 ? ` · ${s.models} models` : ''}</span>
      <div class="bar" title="pieces located on a page"><i style="width:${Math.round(100 * s.found / s.pieces)}%"></i></div>
      <span class="muted small">${s.found} of ${s.pieces} pieces located · ${s.elements} different parts</span></a>`).join('')}</div>
    ${await requestBox()}`
  wireRequest()
}

// ---------------------------------------------------------------- ask for a set (the site's owner only)
// Opens a GitHub issue in the site's repository. The owner's computer maps the set and publishes it, and only
// for issues opened by the owner's own GitHub account: anyone else's request is ignored there, whatever this page shows.
async function requestBox() {
  let site = {}
  try { site = await get('site.json') } catch { return '' }
  if (!site.repo) return ''
  return `<details class="request"><summary class="muted small">Request a set (site owner only)</summary>
    <p class="muted small">Opens a request on GitHub. It is mapped only when you are signed in to GitHub as the site's
      owner; the owner's computer picks it up when it is on and adds the set here, usually within minutes.</p>
    <form id="req" data-repo="${esc(site.repo)}"><input id="reqset" placeholder="Set number, e.g. 42144" inputmode="numeric" required>
      <button class="btn primary">Request on GitHub ↗</button></form></details>`
}
function wireRequest() {
  const f = document.getElementById('req')
  if (!f) return
  f.onsubmit = ev => {
    ev.preventDefault()
    const v = document.getElementById('reqset').value.trim()
    const m = v.match(/^(\d{3,7})(?:-(\d+))?$/)
    if (!m) { alert('Give a set number, like 42144 or 42144-1.'); return }
    const sn = `${m[1]}-${m[2] || 1}`
    const url = `https://github.com/${f.dataset.repo}/issues/new?title=${encodeURIComponent(`Map set ${sn}`)}&body=${encodeURIComponent(`set: ${sn}\n\n(Mapped automatically by the owner's computer.)`)}`
    window.open(url, '_blank', 'noopener')
  }
}

async function showSet(sn, view) {
  let d
  try { d = await get(`${sn}.json`) } catch { app.innerHTML = `<div class="empty">Set ${esc(sn)} is not mapped yet.</div>`; return }
  document.title = `${d.set} ${d.name} · Manual Part Map`
  const params = new URLSearchParams(location.hash.split('?')[1] || '')
  let mi = Math.max(0, d.models.findIndex(m => String(m.model) === params.get('model')))
  let filter = params.get('q') || '', editing = null      // editing: {id, replace?} of the part whose form is open
  const render = () => {
    const m = d.models[mi]
    const fixes = loadFixes(d.set)
    const els = withFixes(m.elements, fixes, m.model)
    const multi = new Set(els.flatMap(e => e.uses.map(u => u.b))).size > 1
    const ws = words(filter)
    const rows = els.filter(e => ws.every(w => norm(`${e.part} ${e.name} ${e.colour} ${e.id} ${e.category}`).includes(w)))
    const found = els.reduce((n, e) => n + Math.min(e.found, e.qty), 0)
    const exact = els.filter(e => e.status === 'ok').length
    app.innerHTML = `<p class="small"><a href="#/">All sets</a></p>
      <h1>${esc(d.set)} ${esc(d.name)}</h1>
      <div class="meta"><span class="muted">${esc(d.year)}${d.theme ? ` · ${esc(d.theme)}` : ''} · ${m.stats.pieces} pieces · ${els.length} different parts</span>
        <a class="btn primary" href="${legoUrl(d.set)}" target="_blank" rel="noreferrer">Official instructions on lego.com ↗</a></div>
      ${d.models.length > 1 ? `<div class="tabs" id="models">${d.models.map((x, i) => `<button class="${i === mi ? 'on' : ''}" data-i="${i}">Model ${x.model}</button>`).join('')}</div>` : ''}
      <p>${found} of ${m.stats.pieces} pieces located on a page; ${exact} of ${els.length} parts add up exactly.
        ${m.stats.corrections ? `<span class="muted">${m.stats.corrections} checked by the site's owner.</span>` : ''}</p>
      ${fixes.length ? `<div class="fixbar"><b>Your fixes: ${fixes.length}</b> <span class="muted small">saved in this browser only.
        Export them and send the file to the site's owner to correct the map for everyone.</span>
        <button class="btn" id="export">Export my fixes</button> <button class="btn" id="clear">Clear</button></div>` : ''}
      <div class="tools">
        <div class="tabs" id="views"><button data-v="parts" class="${view === 'parts' ? 'on' : ''}">By part</button><button data-v="pages" class="${view === 'pages' ? 'on' : ''}">By page</button></div>
        <input type="search" id="f" placeholder="Filter: beam 13, black, 3001" value="${esc(filter)}">
      </div>
      <div class="legend"><span><span class="chip">p.26 · step 25 · ×2</span> page, step, how many</span>
        <span><span class="chip unsure">dashed</span> lookalike parts: check the page</span>
        <span><span class="chip mine">green</span> checked or added (by you or the owner)</span>
        <span>✓ confirm · ✎ edit · × not here · ↺ undo · + add a page</span></div>
      <div id="body" style="margin-top:12px"></div>`
    const body = document.getElementById('body')
    if (view === 'pages') {
      const pages = new Map()
      for (const e of rows) for (const u of e.uses) {
        if (u.rejected) continue
        const k = `${u.b}-${String(u.p).padStart(4, '0')}`
        if (!pages.has(k)) pages.set(k, { b: u.b, p: u.p, items: [] })
        pages.get(k).items.push({ e, u })
      }
      body.innerHTML = [...pages.entries()].sort(([a], [b]) => a < b ? -1 : 1).map(([, pg]) => `<div class="page-block">
        <h3>${multi ? `Booklet ${pg.b}, ` : ''}page ${pg.p}</h3><div class="page-parts">${pg.items
          .sort((x, y) => (x.u.s || 0) - (y.u.s || 0)).map(({ e, u }) => `<a class="pp" href="#/part/${encodeURIComponent(e.part || e.id)}">${pic(e.img, e.part)}
          <span>${u.s ? `step ${u.s} · ` : ''}<b>×${u.q}</b> ${esc(e.part || '?')}<br><span class="muted">${esc(e.colour || '')}</span></span></a>`).join('')}</div></div>`).join('')
        || '<div class="empty">Nothing matches.</div>'
    } else {
      body.innerHTML = SECTIONS.map(([key, title, hint]) => {
        const list = rows.filter(e => bucket(e) === key)
        return `<details class="sec ${key}" ${key !== 'located' || filter ? 'open' : ''}><summary><b>${title}</b> <span class="count">${list.length}</span></summary>
          <p class="muted small">${hint}</p>${list.length ? `<table><thead><tr><th></th><th>Part</th><th class="hide-sm">Colour</th><th>Qty</th><th>Where in the instructions</th></tr></thead><tbody>${list.map(e => row(e, multi)).join('')}</tbody></table>`
          : '<div class="muted small" style="padding:4px 0 10px">None.</div>'}</details>`
      }).join('')
    }
    wire()
  }

  const row = (e, multi) => `<tr data-id="${esc(e.id)}">
    <td>${pic(e.img, e.part)}</td>
    <td><a href="#/part/${encodeURIComponent(e.part || e.id)}"><b>${esc(e.part || '?')}</b></a> <span class="muted">${esc(e.name || '')}</span><br><span class="muted small">element ${esc(e.id)}</span></td>
    <td class="hide-sm">${esc(e.colour || '')}</td><td>${e.qty}</td>
    <td><div class="chips">${e.uses.map((u, i) => `<span class="use ${u.rejected ? 'rejected' : ''}">
        <span class="chip ${u.yours || u.owner || u.checked ? 'mine' : u.unsure ? 'unsure' : ''}">${u.checked ? '✓ ' : ''}${where(u, multi)}</span>${
        u.rejected ? `<button class="x" data-act="undo" data-fix="${u.fix}" title="Undo: it is here after all">↺</button>`
        : `${!u.yours && !u.checked && !u.owner ? `<button class="x ok" data-act="confirm" data-i="${i}" title="Confirm: I checked the page, it is here">✓</button>` : ''}
           <button class="x" data-act="edit" data-i="${i}" title="Edit page, step or quantity">✎</button>
           <button class="x" data-act="${u.yours ? 'undo' : 'reject'}" data-i="${i}" ${u.yours ? `data-fix="${u.fix}"` : ''} title="${u.yours ? 'Remove what you added' : 'Not here: this match is wrong'}">×</button>
           ${u.checked && u.fix ? `<button class="x" data-act="undo" data-fix="${u.fix}" title="Undo your check">↺</button>` : ''}`}</span>`).join('')}
      ${STATUS[e.status] ? `<span class="badge">${esc(STATUS[e.status](e))}</span>` : ''}
      ${editing?.id === e.id ? '' : `<button class="chip addbtn" data-act="add">+ add</button>`}</div>
      ${editing?.id === e.id ? `<div class="fixform">
        ${editing.replace ? `<span class="muted small" style="width:100%">Editing p.${editing.replace.p}${editing.replace.s ? ` step ${editing.replace.s}` : ''}: the old entry is ${editing.replace.yours ? 'replaced' : 'marked wrong'} when you save.</span>` : ''}
        ${multi ? `<label>Booklet <input name="b" inputmode="numeric" value="${editing.b}"></label>` : ''}
        <label>Page <input name="p" inputmode="numeric" value="${editing.p ?? ''}" autofocus></label>
        <label>Step <input name="s" inputmode="numeric" placeholder="optional" value="${editing.s ?? ''}"></label>
        <label>How many <input name="q" inputmode="numeric" value="${editing.q}"></label>
        <button class="btn primary" data-act="save">${editing.replace ? 'Save' : 'Add'}</button>
        <button class="btn" data-act="cancel">Cancel</button></div>` : ''}</td></tr>`

  const wire = () => {
    const f = document.getElementById('f')
    f.oninput = () => { filter = f.value; const pos = f.selectionStart; render(); const g = document.getElementById('f'); g.focus(); g.setSelectionRange(pos, pos) }
    document.querySelectorAll('#views button').forEach(b => b.onclick = () => { view = b.dataset.v; render() })
    document.querySelectorAll('#models button').forEach(b => b.onclick = () => { mi = +b.dataset.i; editing = null; render() })
    const ex = document.getElementById('export')
    if (ex) ex.onclick = () => {
      const blob = new Blob([JSON.stringify({ set: d.set, corrections: loadFixes(d.set).map(({ fid, ...c }) => c) }, null, 1)], { type: 'application/json' })
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `fixes-${d.set}.json` })
      a.click(); URL.revokeObjectURL(a.href)
    }
    const cl = document.getElementById('clear')
    if (cl) cl.onclick = () => { if (confirm('Remove all your fixes for this set from this browser?')) { saveFixes(d.set, []); render() } }
    document.querySelectorAll('#body [data-act]').forEach(btn => btn.onclick = ev => {
      ev.preventDefault()
      const tr = btn.closest('tr'), id = tr?.dataset.id, m = d.models[mi]
      const e = id && withFixes(m.elements, loadFixes(d.set), m.model).find(x => x.id === id)
      const u = e && btn.dataset.i != null ? e.uses[+btn.dataset.i] : null
      const fixes = loadFixes(d.set)
      const next = () => Math.max(0, ...fixes.map(x => x.fid || 0)) + 1
      const place = u ? { booklet: u.b, page: u.p, step: u.s ?? null } : null
      const act = btn.dataset.act
      if (act === 'undo') saveFixes(d.set, fixes.filter(x => x.fid !== +btn.dataset.fix))
      else if (act === 'confirm' || act === 'reject') {
        const keep = fixes.filter(x => !((x.reject || x.confirm) && x.element_id === id && samePlace({ b: x.booklet, p: x.page, s: x.step }, place)))
        saveFixes(d.set, [...keep, { fid: next(), model: m.model, element_id: id, ...place, quantity: u.q, [act]: true }])
      } else if (act === 'add') editing = { id, b: e.uses[0]?.b ?? 1, p: '', s: '', q: Math.max(1, e.qty - e.found) }
      else if (act === 'edit') editing = { id, b: u.b, p: u.p, s: u.s ?? '', q: u.q, replace: { ...u } }
      else if (act === 'cancel') editing = null
      else if (act === 'save') {
        const val = n => tr.querySelector(`input[name=${n}]`)?.value.trim()
        const page = parseInt(val('p')), step = parseInt(val('s')), qty = parseInt(val('q')), b = parseInt(val('b')) || editing.b || 1
        if (!(page > 0) || !(qty > 0)) { alert('Give a page and a quantity (1 or more).'); return }
        let list = fixes
        const r = editing.replace
        if (r) list = r.yours ? list.filter(x => x.fid !== r.fix)
          : [...list.filter(x => !((x.reject || x.confirm) && x.element_id === id && samePlace({ b: x.booklet, p: x.page, s: x.step }, { booklet: r.b, page: r.p, step: r.s ?? null }))),
             { fid: Math.max(0, ...list.map(x => x.fid || 0)) + 1, model: m.model, element_id: id, booklet: r.b, page: r.p, step: r.s ?? null, quantity: r.q, reject: true }]
        list = [...list, { fid: Math.max(0, ...list.map(x => x.fid || 0)) + 1, model: m.model, element_id: id, booklet: b, page, step: step > 0 ? step : null, quantity: qty }]
        saveFixes(d.set, list)
        editing = null
      }
      render()
    })
  }
  render()
}

async function showPart(part) {
  const parts = await get('parts.json')
  const p = parts[part]
  if (!p) { app.innerHTML = `<div class="empty">Part ${esc(part)} is not in any mapped set.</div>`; return }
  document.title = `${part} · Manual Part Map`
  const sets = Object.fromEntries((await get('sets.json')).map(s => [s.set, s]))
  app.innerHTML = `<p class="small"><a href="#/">All sets</a></p>
    <div class="meta">${pic(p.img, part)}<div><h1>${esc(part)}</h1><span class="muted">${esc(p.name || '')}</span></div></div>
    <table><thead><tr><th>Set</th><th>Colour</th><th>Qty</th><th>Pages</th></tr></thead><tbody>${p.sets.map(x => `<tr>
      <td><a href="#/set/${encodeURIComponent(x.set)}?q=${encodeURIComponent(part)}${x.model > 1 ? `&model=${x.model}` : ''}"><b>${esc(x.set)}</b></a> ${esc(sets[x.set]?.name || '')}${x.model > 1 ? ` <span class="muted">(model ${x.model})</span>` : ''}</td>
      <td>${esc(x.colour || '')}</td><td>${x.qty}</td><td>${x.pages.length ? x.pages.map(n => `p.${n}`).join(', ') : '<span class="muted">not located</span>'}</td></tr>`).join('')}</tbody></table>`
}

async function showSearch(q) {
  const [sets, parts] = await Promise.all([get('sets.json'), get('parts.json')])
  const ws = words(q)
  const setHits = sets.filter(s => ws.every(w => norm(`${s.set} ${s.name} ${s.theme}`).includes(w)))
  const partHits = Object.entries(parts).filter(([id, p]) => ws.every(w => norm(`${id} ${p.name}`).includes(w))).slice(0, 60)
  document.title = `${q} · Manual Part Map`
  app.innerHTML = `<h1>Search: ${esc(q)}</h1>
    ${setHits.length ? `<h2>Sets</h2><div class="cards">${setHits.map(s => `<a class="card" href="#/set/${esc(s.set)}"><span class="num">${esc(s.set)}</span><b>${esc(s.name)}</b></a>`).join('')}</div>` : ''}
    <h2>Parts</h2>${partHits.length ? `<table><tbody>${partHits.map(([id, p]) => `<tr><td>${pic(p.img, id)}</td>
      <td><a href="#/part/${encodeURIComponent(id)}"><b>${esc(id)}</b></a> <span class="muted">${esc(p.name || '')}</span></td>
      <td class="muted small">in ${p.sets.length} mapped set${p.sets.length > 1 ? 's' : ''}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">No part matches. Only sets mapped so far are searched.</div>'}`
}

document.getElementById('search').onsubmit = ev => {
  ev.preventDefault()
  const q = document.getElementById('q').value.trim()
  if (!q) return
  const m = q.match(/^(\d{3,7})(-\d+)?$/)
  get('sets.json').then(sets => {
    const s = m && sets.find(x => x.set === (m[2] ? q : `${m[1]}-1`))
    location.hash = s ? `#/set/${s.set}` : `#/search/${encodeURIComponent(q)}`
  })
}
window.addEventListener('hashchange', route)
route().catch(err => { app.innerHTML = `<div class="empty">Could not load the data (${esc(err.message)}).</div>` })
