// Explore view for the BNI One Brain: totals, bubble map, people finder, chapter mix.
// Reads the same embedded data the 3D graph uses, through the page's /api/graph and /api/node shims.
(() => {
  const FAMILIES = [
    { id: 'fin', label: 'Finance & accounting', color: '#3987e5', inds: ['Finance & Insurance', 'Accounting & Tax'] },
    { id: 'con', label: 'Construction & trades', color: '#d95926', inds: ['Specialty Contractor', 'General Contractor'] },
    { id: 're', label: 'Real estate & design', color: '#199e70', inds: ['Real Estate Services', 'Architecture & Engineering'] },
    { id: 'legal', label: 'Legal', color: '#c98500', inds: ['Legal'] },
    { id: 'biz', label: 'Marketing, tech & business', color: '#d55181', inds: ['Advertising & Marketing', 'Consulting', 'Computer & Programming', 'Telecommunications', 'Employment Activities', 'Event & Business Service', 'Training & Coaching', 'Security & Investigation'] },
    { id: 'health', label: 'Health & personal', color: '#9085e9', inds: ['Health & Wellness', 'Personal Services', 'Sports & Leisure', 'Animals'] },
    { id: 'other', label: 'Everything else', color: '#8b8592', inds: [] },
  ];
  const famOf = ind => FAMILIES.find(f => f.inds.includes(ind)) || FAMILIES[FAMILIES.length - 1];
  // Words people type that the data spells differently.
  const SYNONYMS = { lawyer: 'legal', attorney: 'legal', realtor: 'real estate', contractor: 'contractor', builder: 'contractor', trades: 'construction', trade: 'construction', insurance: 'insurance', cpa: 'accountant', accounting: 'accounting', mortgage: 'mortgage', electric: 'electrician', plumber: 'plumbing', marketing: 'marketing', it: 'it ' };

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (n, d) => d ? Math.round(100 * n / d) + '%' : '0%';
  const fmt = n => n.toLocaleString('en-US');
  const field = (md, k) => { const m = md.match(new RegExp('^- ' + k + ': (.*)$', 'm')); const v = m ? m[1].trim() : ''; return v === 'Not listed' ? '' : v; };

  let DB = null;
  async function load() {
    if (DB) return DB;
    const g = await (await fetch('/api/graph')).json();
    // The saved-emails call is a network round trip (and 503s when saving is off): start it now,
    // never make the page wait for it. It is applied to the members the moment it lands.
    const savedP = Promise.race([savedEmails(), new Promise(r => setTimeout(() => r({}), 4000))]);
    // Read every chapter and member note in parallel batches instead of one at a time, giving the
    // browser a breather between batches so the 3D map keeps drawing.
    const wanted = g.nodes.filter(n => n.source === 'chapters' || n.source === 'members');
    const notes = new Map();
    for (let i = 0; i < wanted.length; i += 250) {
      await Promise.all(wanted.slice(i, i + 250).map(async n => {
        try { notes.set(n.id, (await (await fetch('/api/node?id=' + encodeURIComponent(n.id))).json()).markdown || ''); } catch { notes.set(n.id, ''); }
      }));
      await new Promise(r => setTimeout(r, 0));
    }
    const md = id => notes.get(id) || '';
    const chapters = new Map();
    for (const n of g.nodes.filter(n => n.source === 'chapters')) {
      const text = md(n.id);
      const m = n.summary.match(/Meets (\w+) ([\d:]+ [AP]M) in (.+?) \((.+?)\)/) || [];
      const town = m[3] || ((n.summary.match(/ in (.+?)[ .(]/) || [])[1] || '');
      const region = ((text.match(/^Region: (.+?)(?: \(assigned.*)?$/m) || [])[1] || '').replace(/^MA /, '');
      chapters.set(n.id, { id: n.id, name: n.title, day: m[1] || '', time: m[2] || '', town, format: m[4] || '', region, members: [] });
    }
    // Use the graph's own specialty nodes so counts match the 3D view.
    const specTitle = new Map(g.nodes.filter(n => n.source === 'specialties').map(n => [n.id, n.title]));
    const members = [];
    for (const n of g.nodes.filter(n => n.source === 'members')) {
      const text = md(n.id);
      const company = field(text, 'Company');
      const name = company && n.title.endsWith(', ' + company) ? n.title.slice(0, -(company.length + 2)) : n.title;
      const industry = field(text, 'Industry') || 'Unknown (not published)';
      const links = Object.values(n.linkTargets || {});
      const specialty = specTitle.get(links.find(v => v.startsWith('specialties:'))) || '';
      const chId = links.find(v => v.startsWith('chapters:'));
      const ch = chapters.get(chId);
      if (!ch) continue;
      const fam = famOf(industry);
      const role = field(text, 'Chapter role').replace(/^Member$/, '');
      const m = { id: n.id, name, company, industry, specialty, fam, ch, role, phone: field(text, 'Phone'), email: field(text, 'Email'), other: field(text, 'Other email') };
      m.hay = [name, company, industry, specialty, fam.label, ch.name, ch.town, ch.region, role].join(' | ').toLowerCase();
      ch.members.push(m);
      members.push(m);
    }
    members.sort((a, b) => a.name.localeCompare(b.name));
    // Emails the chapter typed in win over the published ones.
    const applySaved = saved => { for (const m of members) if (saved[m.id]) { m.email = saved[m.id].email; m.added = saved[m.id].at; } };
    // Usually already back by now; if not, patch the members when it arrives (the next search shows them).
    const early = await Promise.race([savedP, new Promise(r => setTimeout(() => r(null), 0))]);
    if (early) applySaved(early); else savedP.then(applySaved);
    return (DB = { members, chapters: [...chapters.values()].filter(c => c.members.length) });
  }
  // One load only, even if Explore is opened while the background preload is still running.
  let DBP = null;
  const loadOnce = () => DBP || (DBP = load().catch(e => { DBP = null; throw e; }));

  // Shared store for emails people add here (api/member-emails.js). Absolute URL so the page's /api shim lets it through.
  const EMAILS_API = location.origin + '/api/member-emails';
  async function savedEmails() {
    try { const r = await fetch(EMAILS_API); return r.ok ? (await r.json()).emails || {} : {}; } catch { return {}; }
  }
  async function saveEmail(id, email) {
    let r;
    try { r = await fetch(EMAILS_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, email }) }); }
    catch { throw new Error('No connection. Try again.'); }
    const body = await r.json().catch(() => ({}));
    if (r.status === 503 || r.status === 404) throw new Error('Saving is not switched on for this site yet.');
    if (!r.ok) throw new Error(body.error || 'Could not save.');
    return body;
  }

  // Excel export. SheetJS loads on first use.
  async function downloadExcel(rows, name) {
    if (!window.XLSX) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    const data = rows.map(m => ({ Name: m.name, Company: m.company, Specialty: m.specialty, Industry: m.industry, Chapter: m.ch.name, Town: m.ch.town, Meets: `${m.ch.day} ${m.ch.time}`.trim(), Role: m.role, Phone: m.phone, Email: m.email, 'Other email': m.other || '' }));
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = [28, 30, 24, 22, 26, 14, 16, 18, 16, 32, 28].map(wch => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Members');
    XLSX.writeFile(wb, name);
  }
  const picked = new Set();

  const countBy = (arr, key) => { const m = new Map(); for (const x of arr) { const k = key(x); m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };
  const chStats = ch => {
    const n = ch.members.length, con = ch.members.filter(m => m.fam.id === 'con').length;
    const [topInd, topN] = countBy(ch.members, m => m.industry)[0];
    return { n, con, topInd, topN, fams: FAMILIES.map(f => [f, ch.members.filter(m => m.fam === f).length]) };
  };

  // ---------- shell ----------
  const css = `
  .ex{position:fixed;inset:0;z-index:60;background:radial-gradient(ellipse at 50% 40%,rgba(11,18,38,.72) 0%,rgba(5,7,13,.86) 60%,rgba(2,3,8,.94) 100%);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);color:#F8FAFC;font-family:var(--font);display:flex;flex-direction:column}
  .ex-tile,.ex-card,.ex-tabs,.ex-seg,.ex-chip,.ex-search input[type=search],.ex-search select{background:rgba(20,18,26,.62)!important;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
  .ex-chart{background:radial-gradient(ellipse at 50% 45%,rgba(30,40,80,.35) 0%,rgba(5,7,13,.2) 70%)!important;border-color:rgba(255,255,255,.06)!important}
  .ex-chart circle{stroke:none!important}
  .ex-chart circle:hover{stroke:#fff!important;stroke-width:1.5!important}
  .ex-chart text{text-shadow:0 0 6px rgba(0,0,0,.9)}
  .ex[hidden]{display:none!important}
  .ex-head{display:flex;align-items:center;gap:12px;padding:14px 20px;border-bottom:1px solid rgba(255,255,255,.08);flex-wrap:wrap}
  .ex-title{font-family:var(--display);font-weight:700;font-size:18px;letter-spacing:-.02em;margin-right:auto}
  .ex-tabs{display:flex;gap:4px;background:#14121a;border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:3px}
  .ex-tab{border:0;background:transparent;color:#C4B8C0;padding:7px 14px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600}
  .ex-tab[aria-selected=true]{background:#2E2930;color:#F8FAFC}
  .ex-close{border:1px solid rgba(255,255,255,.16);background:transparent;color:#F8FAFC;width:36px;height:36px;border-radius:9px;font-size:20px;cursor:pointer}
  .ex-body{flex:1;overflow:auto;padding:20px;overscroll-behavior:contain}
  .ex-wrap{max-width:1180px;margin:0 auto}
  .ex-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-bottom:12px}
  .ex-tile{background:#14121a;border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:12px 14px}
  .ex-tile b{display:block;font-family:var(--display);font-size:26px;letter-spacing:-.02em;line-height:1.1}
  .ex-tile span{color:#C4B8C0;font-size:12px}
  .ex-tiles.wide{grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}
  .ex-tiles.wide b{font-size:17px;margin-bottom:2px}
  .ex-tile.click{cursor:pointer}.ex-tile.click:hover{border-color:#BA8055}
  .ex-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:18px 0 10px}
  .ex-h{font-family:var(--display);font-size:15px;font-weight:700;margin:0 auto 0 0}
  .ex-seg{display:flex;gap:2px;background:#14121a;border:1px solid rgba(255,255,255,.08);border-radius:9px;padding:2px}
  .ex-seg button{border:0;background:transparent;color:#C4B8C0;padding:6px 11px;border-radius:7px;font-size:12px;cursor:pointer}
  .ex-seg button[aria-pressed=true]{background:#2E2930;color:#F8FAFC}
  .ex-legend{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:#C4B8C0;margin-bottom:8px}
  .ex-legend button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
  .ex-legend button:hover{color:#F8FAFC}
  .ex-dot{width:10px;height:10px;border-radius:50%;flex:0 0 auto;display:inline-block}
  .ex-chart{background:#14121a;border:1px solid rgba(255,255,255,.08);border-radius:12px;position:relative}
  .ex-chart svg{display:block;width:100%;height:auto}
  .ex-chart circle{cursor:pointer;stroke:#14121a;stroke-width:2}
  .ex-chart circle:hover{stroke:#F8FAFC}
  .ex-chart text{pointer-events:none;fill:#fff;font-size:11px;text-anchor:middle}
  .ex-tip{position:fixed;z-index:70;pointer-events:none;background:#2E2930;border:1px solid rgba(255,255,255,.16);border-radius:9px;padding:8px 10px;font-size:12px;max-width:260px;box-shadow:0 8px 24px rgba(0,0,0,.5)}
  .ex-tip b{display:block;font-size:13px}
  .ex-note{color:#C4B8C0;font-size:12px;margin:8px 0 0}
  .ex-search{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
  .ex-search input[type=search]{flex:1 1 280px;min-width:0;height:44px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:#14121a;color:#F8FAFC;padding:0 14px;font-size:16px}
  .ex-search select{height:44px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:#14121a;color:#F8FAFC;padding:0 10px;font-size:13px;max-width:100%}
  .ex-search label{display:flex;align-items:center;gap:6px;font-size:13px;color:#C4B8C0}
  .ex-ms{position:relative}
  .ex-ms summary{list-style:none;cursor:pointer;height:44px;display:flex;align-items:center;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:#14121a;color:#F8FAFC;padding:0 28px 0 10px;font-size:13px;max-width:220px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;position:relative}
  .ex-ms summary::-webkit-details-marker{display:none}
  .ex-ms summary::after{content:'';position:absolute;right:11px;top:19px;border:4px solid transparent;border-top-color:#C4B8C0}
  .ex-ms summary.on{border-color:#7DD3FC}
  .ex-ms-panel{position:absolute;z-index:70;top:48px;left:0;min-width:240px;max-width:min(340px,86vw);max-height:320px;overflow:auto;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:#14121a;padding:6px;box-shadow:0 12px 32px rgba(0,0,0,.5)}
  .ex-ms-panel label{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:6px;cursor:pointer;color:#F8FAFC}
  .ex-ms-panel label:hover{background:rgba(255,255,255,.07)}
  .ex-ms-tools{display:flex;gap:6px;padding:2px 4px 6px;position:sticky;top:0;background:#14121a}
  .ex-ms-tools button{background:none;border:0;color:#7DD3FC;cursor:pointer;font-size:12px;padding:2px 6px}
  .ex-sum{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:6px 0 8px;font-size:13px;color:#C4B8C0}
  .ex-sum b{color:#F8FAFC}
  .ex-btn{border:1px solid rgba(255,255,255,.16);background:transparent;color:#F8FAFC;border-radius:8px;padding:6px 11px;font-size:12px;cursor:pointer}
  .ex-btn:hover{border-color:#BA8055}
  .ex-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px}
  .ex-chip{border:1px solid rgba(255,255,255,.12);background:#14121a;color:#F8FAFC;border-radius:999px;padding:5px 10px;font-size:12px;cursor:pointer;display:inline-flex;gap:6px;align-items:center}
  .ex-chip i{font-style:normal;color:#C4B8C0}
  .ex-chip[aria-pressed=true]{border-color:#BA8055;background:#2E2930}
  .ex-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px}
  .ex-card{background:#14121a;border:1px solid rgba(255,255,255,.08);border-left:4px solid var(--c);border-radius:12px;padding:12px 14px;min-width:0}
  .ex-card h4{margin:0;font-size:15px;font-weight:600}
  .ex-card .co{color:#C4B8C0;font-size:13px;overflow-wrap:anywhere}
  .ex-card .sp{font-size:13px;margin-top:6px}
  .ex-card .chp{font-size:12px;color:#C4B8C0;margin-top:2px}
  .ex-card .role{font-size:11px;color:#BA8055;margin-top:4px}
  .ex-card .ct{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:8px;font-size:13px}
  .ex-card .ct a{overflow-wrap:anywhere}
  .ex-card{position:relative}
  .ex-card .pick{position:absolute;top:10px;right:10px;width:18px;height:18px;accent-color:#BA8055;cursor:pointer}
  .ex-card h4{padding-right:24px}
  .ex-card .ex-edit{all:unset;cursor:pointer;color:#BA8055;font-size:12px}
  .ex-card .ex-edit:hover{text-decoration:underline}
  .ex-card .added{color:#C4B8C0;font-size:11px}
  .ex-card .ef{display:flex;gap:6px;width:100%;flex-wrap:wrap}
  .ex-card .ef input{flex:1 1 180px;min-width:0;height:34px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:#0f0d13;color:#F8FAFC;padding:0 10px;font-size:14px}
  .ex-card .ef .msg{width:100%;font-size:12px;color:#e9a07a}
  .ex-btn.primary{background:#BA8055;border-color:#BA8055;color:#1A1614;font-weight:600}
  .ex-btn[disabled]{opacity:.5;cursor:default}
  .ex-more{display:block;margin:14px auto 0}
  .ex-tbl{width:100%;border-collapse:collapse;font-size:13px}
  .ex-tbl th{text-align:left;color:#C4B8C0;font-weight:600;font-size:12px;padding:8px 10px;border-bottom:1px solid rgba(255,255,255,.16);white-space:nowrap}
  .ex-tbl th button{all:unset;cursor:pointer}.ex-tbl th button:hover{color:#F8FAFC}
  .ex-tbl th.on{color:#F8FAFC}
  .ex-tbl td{padding:9px 10px;border-bottom:1px solid rgba(255,255,255,.06);vertical-align:middle}
  .ex-tbl tr.r{cursor:pointer}.ex-tbl tr.r:hover td{background:#14121a}
  .ex-tbl .num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .ex-tbl .sub{color:#C4B8C0;font-size:12px}
  .ex-bar{display:flex;gap:2px;height:12px;min-width:140px}
  .ex-bar span{display:block;height:100%;border-radius:2px}
  #btn-explore{border-color:#BA8055}
  @media (max-width:740px){
    .ex-head{padding:10px 12px}.ex-body{padding:14px 12px}.ex-title{font-size:16px}
    .ex-tabs{order:3;width:100%}.ex-tab{flex:1;padding:8px 6px}
    .ex-tiles{grid-template-columns:repeat(2,1fr)}
    .ex-cards{grid-template-columns:1fr}
    .ex-tbl .mix{display:none}
    .ex-tbl td,.ex-tbl th{padding:8px 6px}
  }`;
  document.head.insertAdjacentHTML('beforeend', '<style>' + css + '</style>');

  const root = document.createElement('div');
  root.className = 'ex';
  root.hidden = true;
  root.innerHTML = `
    <div class="ex-head">
      <div class="ex-title">Explore the network</div>
      <div class="ex-tabs" role="tablist">
        <button class="ex-tab" role="tab" data-tab="overview">Overview</button>
        <button class="ex-tab" role="tab" data-tab="find">Find people</button>
        <button class="ex-tab" role="tab" data-tab="chapters">Chapters</button>
      </div>
      <button class="ex-close" title="Back to the 3D brain (Esc)" aria-label="Close">×</button>
    </div>
    <div class="ex-body"><div class="ex-wrap" id="ex-view">Loading the network…</div></div>`;
  document.body.appendChild(root);
  const tip = document.createElement('div');
  tip.className = 'ex-tip'; tip.hidden = true;
  document.body.appendChild(tip);
  const view = root.querySelector('#ex-view');
  // Keep typing here away from the 3D page's shortcuts ("/" search, D, C).
  root.addEventListener('keydown', e => { if (e.key === 'Escape') close(); e.stopPropagation(); });

  const state = { tab: 'overview', bubbles: 'industries', q: '', fam: [], ind: [], spec: '', ch: [], region: [], day: [], emailOnly: false, shown: 60, sort: 'n' };

  function open(tab) { root.hidden = false; go(tab || state.tab); }
  function close() { root.hidden = true; tip.hidden = true; if (location.hash) history.replaceState(null, '', location.pathname); }
  root.querySelector('.ex-close').onclick = close;
  root.querySelectorAll('.ex-tab').forEach(b => b.onclick = () => go(b.dataset.tab));

  async function go(tab) {
    state.tab = tab;
    root.querySelectorAll('.ex-tab').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab));
    history.replaceState(null, '', '#' + tab);
    const db = await loadOnce();
    ({ overview, find, chapters })[tab](db);
    root.querySelector('.ex-body').scrollTop = 0;
  }
  function findWith(f) {
    const arr = v => v == null || v === '' ? [] : Array.isArray(v) ? v.slice() : [v];
    Object.assign(state, { q: '', fam: [], ind: [], spec: '', ch: [], region: [], day: [], emailOnly: false, shown: 60 }, f);
    for (const k of ['fam', 'ind', 'ch', 'region', 'day']) state[k] = arr(state[k]);
    if (state.ind.length) state.fam = [...new Set(state.ind.map(i => famOf(i).id))];
    go('find');
  }

  const showTip = (e, html) => { tip.innerHTML = html; tip.hidden = false; const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8); tip.style.left = x + 'px'; tip.style.top = Math.min(e.clientY + 14, innerHeight - tip.offsetHeight - 8) + 'px'; };

  // ---------- overview ----------
  function overview(db) {
    const M = db.members, total = M.length;
    const inds = countBy(M, m => m.industry), specs = new Set(M.filter(m => m.specialty).map(m => m.industry + '>' + m.specialty));
    const towns = new Set(db.chapters.map(c => c.town)), regions = new Set(db.chapters.map(c => c.region));
    const stats = db.chapters.map(c => [c, chStats(c)]);
    const biggest = stats.slice().sort((a, b) => b[1].n - a[1].n)[0];
    const mostCon = stats.slice().sort((a, b) => b[1].con - a[1].con)[0];
    const sat = stats.filter(([, s]) => s.n >= 15).sort((a, b) => b[1].topN / b[1].n - a[1].topN / a[1].n)[0];
    const con = M.filter(m => m.fam.id === 'con').length;
    view.innerHTML = `
      <div class="ex-tiles">
        <div class="ex-tile"><b>${db.chapters.length}</b><span>chapters</span></div>
        <div class="ex-tile"><b>${fmt(total)}</b><span>members</span></div>
        <div class="ex-tile"><b>${inds.length}</b><span>industries</span></div>
        <div class="ex-tile"><b>${specs.size}</b><span>specialties</span></div>
        <div class="ex-tile"><b>${towns.size}</b><span>towns</span></div>
        <div class="ex-tile"><b>${regions.size}</b><span>regions</span></div>
      </div>
      <div class="ex-tiles wide">
        <div class="ex-tile click" data-ind="${esc(inds[0][0])}"><span>Largest industry</span><b>${esc(inds[0][0])}</b><span>${inds[0][1]} members, ${pct(inds[0][1], total)} of the network</span></div>
        <div class="ex-tile click" data-ch="${esc(biggest[0].id)}"><span>Largest chapter</span><b>${esc(biggest[0].name)}</b><span>${biggest[1].n} members, meets in ${esc(biggest[0].town)}</span></div>
        <div class="ex-tile click" data-ch="${esc(mostCon[0].id)}"><span>Most construction &amp; trades members</span><b>${esc(mostCon[0].name)}</b><span>${mostCon[1].con} of ${mostCon[1].n} members (${pct(mostCon[1].con, mostCon[1].n)}); ${fmt(con)} network-wide</span></div>
        <div class="ex-tile click" data-ch="${esc(sat[0].id)}"><span>Most concentrated chapter (15+ members)</span><b>${esc(sat[0].name)}</b><span>${sat[1].topN} of ${sat[1].n} members (${pct(sat[1].topN, sat[1].n)}) are ${esc(sat[1].topInd)}</span></div>
      </div>
      <div class="ex-row"><h3 class="ex-h" id="ex-bh"></h3>
        <div class="ex-seg">${[['industries', 'Industries'], ['specialties', 'Specialties'], ['chapters', 'Chapters']].map(([k, l]) => `<button data-b="${k}" aria-pressed="${state.bubbles === k}">${l}</button>`).join('')}</div>
      </div>
      <div class="ex-legend">${FAMILIES.map(f => `<button data-fam="${f.id}"><span class="ex-dot" style="background:${f.color}"></span>${esc(f.label)}</button>`).join('')}</div>
      <div class="ex-chart" id="ex-bubbles"></div>
      <p class="ex-note" id="ex-bn"></p>`;
    view.querySelectorAll('.ex-tile[data-ind]').forEach(t => t.onclick = () => findWith({ ind: t.dataset.ind }));
    view.querySelectorAll('.ex-tile[data-ch]').forEach(t => t.onclick = () => findWith({ ch: t.dataset.ch }));
    view.querySelectorAll('.ex-legend button').forEach(b => b.onclick = () => findWith({ fam: b.dataset.fam }));
    view.querySelectorAll('.ex-seg button').forEach(b => b.onclick = () => { state.bubbles = b.dataset.b; overview(db); });
    bubbles(db);
  }

  async function bubbles(db) {
    const box = view.querySelector('#ex-bubbles');
    let items, head, note;
    if (state.bubbles === 'industries') {
      items = countBy(db.members, m => m.industry).map(([k, v]) => ({ key: k, label: k, v, color: famOf(k).color, sub: '', act: { ind: k } }));
      head = 'Industries, sized by members'; note = 'Click a bubble to see everyone in that industry, broken down by specialty.';
    } else if (state.bubbles === 'specialties') {
      items = countBy(db.members.filter(m => m.specialty), m => m.industry + '\u0000' + m.specialty).map(([k, v]) => { const [ind, sp] = k.split('\u0000'); return { key: k, label: sp, v, color: famOf(ind).color, sub: ind, act: { ind, spec: sp } }; });
      head = 'Specialties, sized by members'; note = 'Every profession in the network. Color shows the industry family. Click one to see who they are.';
    } else {
      items = db.chapters.map(c => { const s = chStats(c); const top = s.fams.slice().sort((a, b) => b[1] - a[1])[0][0]; return { key: c.id, label: c.name.replace(/^BNI /, ''), v: s.n, color: top.color, sub: `${c.town} · ${c.day} ${c.time} · top industry ${s.topInd} (${s.topN})`, act: { ch: c.id } }; });
      head = 'Chapters, sized by members'; note = 'Color shows the industry family with the most members in that chapter. Click a chapter to see its roster.';
    }
    view.querySelector('#ex-bh').textContent = head;
    view.querySelector('#ex-bn').textContent = note;
    if (!window.d3) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    const W = Math.max(320, box.clientWidth), H = Math.round(Math.min(W, 720) * (W < 600 ? 1 : 0.62));
    const rootH = d3.hierarchy({ children: items }).sum(d => d.v);
    d3.pack().size([W, H]).padding(3)(rootH);
    const total = db.members.length;
    // Cosmic look: each orb is a lit sphere with a soft glow in its family color.
    const cols = [...new Set(items.map(d => d.color))];
    const defs = `<defs><filter id="exglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>${cols.map((c, i) => `<radialGradient id="exg${i}" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#fff" stop-opacity=".85"/><stop offset="18%" stop-color="${c}" stop-opacity=".95"/><stop offset="70%" stop-color="${c}" stop-opacity=".55"/><stop offset="100%" stop-color="${c}" stop-opacity=".15"/></radialGradient>`).join('')}</defs>`;
    const stars = Array.from({ length: Math.round(W * H / 2500) }, () => `<circle cx="${(Math.random() * W).toFixed(1)}" cy="${(Math.random() * H).toFixed(1)}" r="${(Math.random() * 1.1 + .2).toFixed(2)}" fill="#fff" opacity="${(Math.random() * .5 + .1).toFixed(2)}" style="pointer-events:none"/>`).join('');
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(head)}">${defs}<g>${stars}</g>${rootH.leaves().map((n, i) => {
      const d = n.data, r = n.r, fs = Math.max(10, Math.min(15, r / 4));
      const max = Math.floor(r * 2 / (fs * 0.56));
      const lbl = d.label.length > max ? d.label.slice(0, Math.max(0, max - 1)) + '…' : d.label;
      return `<g><circle data-i="${i}" cx="${n.x}" cy="${n.y}" r="${r}" fill="url(#exg${cols.indexOf(d.color)})" filter="url(#exglow)"/>${r > 20 && max > 3 ? `<text x="${n.x}" y="${n.y - fs * 0.15}" style="font-size:${fs}px">${esc(lbl)}</text><text x="${n.x}" y="${n.y + fs * 1.05}" style="font-size:${fs * 0.9}px;opacity:.85">${d.v}</text>` : ''}</g>`;
    }).join('')}</svg>`;
    const leaves = rootH.leaves();
    box.querySelectorAll('circle[data-i]').forEach(c => {
      const d = leaves[c.dataset.i].data;
      c.onmousemove = e => showTip(e, `<b>${esc(d.label)}</b>${d.v} members (${pct(d.v, total)} of the network)${d.sub ? `<br><span style="color:#C4B8C0">${esc(d.sub)}</span>` : ''}`);
      c.onmouseleave = () => tip.hidden = true;
      c.onclick = () => { tip.hidden = true; findWith(d.act); };
    });
  }

  // ---------- find people ----------
  function filtered(db) {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean).map(w => SYNONYMS[w] || w);
    return db.members.filter(m =>
      (!state.fam.length || state.fam.includes(m.fam.id)) && (!state.ind.length || state.ind.includes(m.industry)) && (!state.spec || m.specialty === state.spec) &&
      (!state.ch.length || state.ch.includes(m.ch.id)) && (!state.region.length || state.region.includes(m.ch.region)) && (!state.day.length || state.day.includes(m.ch.day)) &&
      (!state.emailOnly || m.email) && words.every(w => m.hay.includes(w.trim())));
  }
  const opts = (list, cur, all) => `<option value="">${all}</option>` + list.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');

  function find(db) {
    const sorted = (arr) => [...new Set(arr)].filter(Boolean).sort();
    const indList = () => sorted(db.members.filter(m => !state.fam.length || state.fam.includes(m.fam.id)).map(m => m.industry)).map(v => [v, v]);
    const lists = {
      fam: () => FAMILIES.map(f => [f.id, f.label]),
      ind: indList,
      ch: () => db.chapters.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => [c.id, c.name]),
      region: () => sorted(db.chapters.map(c => c.region)).map(v => [v, v]),
      day: () => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map(v => [v, v])
    };
    const labels = { fam: 'All industry families', ind: 'All industries', ch: 'All chapters', region: 'All regions', day: 'Any meeting day' };
    view.innerHTML = `
      <div class="ex-search">
        <input type="search" id="ex-q" placeholder="Try: legal, electrician, real estate, painter, Framingham, a name…" value="${esc(state.q)}" autocomplete="off">
      </div>
      <div class="ex-search">
        ${['fam', 'ind', 'ch', 'region', 'day'].map(k => `<div class="ex-ms" id="ex-${k}"></div>`).join('')}
        <label><input type="checkbox" id="ex-email"${state.emailOnly ? ' checked' : ''}> Has email</label>
      </div>
      <div id="ex-res"></div>`;
    const q = view.querySelector('#ex-q');
    q.oninput = () => { state.q = q.value; state.shown = 60; results(db); };
    // Each filter is a multi-select: tick as many as you like. Within one filter the ticks are OR
    // (Plumbing or Electrician), across filters they are AND (in these chapters AND these industries).
    const mslabel = k => { const n = state[k].length; if (!n) return labels[k]; if (n > 1) return `${n} selected`; const hit = lists[k]().find(([v]) => v === state[k][0]); return hit ? hit[1] : state[k][0]; };
    function drawMs(k) {
      const box = view.querySelector('#ex-' + k), wasOpen = box.querySelector('details') && box.querySelector('details').open;
      // Redrawing the list would snap it back to the top: remember where it was scrolled to.
      const keepTop = box.querySelector('.ex-ms-panel') ? box.querySelector('.ex-ms-panel').scrollTop : 0;
      const list = lists[k]();
      box.innerHTML = `<details${wasOpen ? ' open' : ''}><summary class="${state[k].length ? 'on' : ''}">${esc(mslabel(k))}</summary>
        <div class="ex-ms-panel">
          <div class="ex-ms-tools"><button type="button" data-all>Select all</button><button type="button" data-none>Clear</button></div>
          ${list.map(([v, l]) => `<label><input type="checkbox" value="${esc(v)}"${state[k].includes(v) ? ' checked' : ''}> <span>${esc(l)}</span></label>`).join('')}
        </div></details>`;
      const commit = () => {
        // Family drives the industry list: drop picked industries that fall outside the picked families.
        if (k === 'fam' && state.fam.length) { state.ind = state.ind.filter(i => state.fam.includes(famOf(i).id)); state.spec = ''; }
        if (k === 'ind') state.spec = '';
        state.shown = 60;
        if (k === 'fam') drawMs('ind');
        drawMs(k); results(db);
      };
      const panel = box.querySelector('.ex-ms-panel'); if (panel) panel.scrollTop = keepTop;
      box.querySelectorAll('input[type=checkbox]').forEach(c => c.onchange = () => {
        state[k] = c.checked ? [...state[k], c.value] : state[k].filter(v => v !== c.value);
        commit();
      });
      box.querySelector('[data-all]').onclick = () => { state[k] = list.map(([v]) => v); commit(); };
      box.querySelector('[data-none]').onclick = () => { state[k] = []; commit(); };
    }
    for (const k of ['fam', 'ind', 'ch', 'region', 'day']) drawMs(k);
    // Tap outside an open dropdown to close it.
    if (!root._msClose) { root._msClose = true; root.addEventListener('click', e => { root.querySelectorAll('.ex-ms details[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }); }); }
    view.querySelector('#ex-email').onchange = e => { state.emailOnly = e.target.checked; results(db); };
    results(db);
    if (matchMedia('(hover:hover)').matches) q.focus();
  }

  function results(db) {
    const box = view.querySelector('#ex-res');
    const all = filtered(db);
    // Specialty chips ignore the specialty filter itself, so you can switch between them.
    const specPool = state.spec ? (() => { const s = state.spec; state.spec = ''; const r = filtered(db); state.spec = s; return r; })() : all;
    const specs = countBy(specPool.filter(m => m.specialty), m => m.specialty).slice(0, 24);
    const chs = new Set(all.map(m => m.ch.id)).size;
    const list = all.slice(0, state.shown);
    box.innerHTML = `
      <div class="ex-sum"><span><b>${fmt(all.length)}</b> members in <b>${chs}</b> chapter${chs === 1 ? '' : 's'}</span>
        <span>${all.filter(m => m.phone).length} with phone, ${all.filter(m => m.email).length} with email</span>
        ${all.length ? `<button class="ex-btn" id="ex-xls">Download these ${fmt(all.length)} (Excel)</button>` : ''}
        <button class="ex-btn primary" id="ex-xls-picked"${picked.size ? '' : ' hidden'}>Download ${picked.size} selected (Excel)</button>
        <button class="ex-btn" id="ex-clear"${picked.size ? '' : ' hidden'}>Clear selection</button></div>
      <p class="ex-note" style="margin:0 0 10px">Tick the box on a card to pick specific members. Missing an email? Click "+ Add email" on the card.</p>
      ${specs.length > 1 || state.spec ? `<div class="ex-chips">${specs.map(([s, n]) => `<button class="ex-chip" data-s="${esc(s)}" aria-pressed="${s === state.spec}">${esc(s)} <i>${n}</i></button>`).join('')}</div>` : ''}
      <div class="ex-cards">${list.map(m => `
        <div class="ex-card" style="--c:${m.fam.color}" data-id="${esc(m.id)}">
          <input type="checkbox" class="pick" aria-label="Select ${esc(m.name)}"${picked.has(m.id) ? ' checked' : ''}>
          <h4>${esc(m.name)}</h4>
          ${m.company ? `<div class="co">${esc(m.company)}</div>` : ''}
          <div class="sp">${esc(m.specialty || m.industry)} <span style="color:#C4B8C0">· ${esc(m.industry)}</span></div>
          <div class="chp">${esc(m.ch.name)} · ${esc(m.ch.town)}${m.ch.day ? ` · ${esc(m.ch.day)} ${esc(m.ch.time)}` : ''}${m.ch.format ? ` · ${esc(m.ch.format)}` : ''}</div>
          ${m.role ? `<div class="role">${esc(m.role)}</div>` : ''}
          <div class="ct">${contact(m)}</div>
        </div>`).join('')}</div>
      ${all.length > state.shown ? `<button class="ex-btn ex-more" id="ex-more">Show ${Math.min(120, all.length - state.shown)} more of ${fmt(all.length - state.shown)}</button>` : ''}
      ${!all.length ? '<p class="ex-note">No one matches. Clear a filter or try a broader word, like "contractor" or "insurance".</p>' : ''}`;
    box.querySelectorAll('.ex-chip').forEach(c => c.onclick = () => { state.spec = state.spec === c.dataset.s ? '' : c.dataset.s; state.shown = 60; results(db); });
    const more = box.querySelector('#ex-more'); if (more) more.onclick = () => { state.shown += 120; results(db); };
    const xls = (btn, rows, name) => { if (!btn) return; btn.onclick = async () => { btn.disabled = true; try { await downloadExcel(rows(), name); } catch { alert('Could not build the Excel file. Check your connection and try again.'); } btn.disabled = false; }; };
    xls(box.querySelector('#ex-xls'), () => all, 'bni-members.xlsx');
    xls(box.querySelector('#ex-xls-picked'), () => db.members.filter(m => picked.has(m.id)), 'bni-members-selected.xlsx');
    box.querySelector('#ex-clear').onclick = () => { picked.clear(); results(db); };
    const syncPicked = () => {
      const b = box.querySelector('#ex-xls-picked');
      b.hidden = box.querySelector('#ex-clear').hidden = !picked.size;
      b.textContent = `Download ${picked.size} selected (Excel)`;
    };
    box.querySelectorAll('.ex-card .pick').forEach(c => c.onchange = () => { const id = c.closest('.ex-card').dataset.id; c.checked ? picked.add(id) : picked.delete(id); syncPicked(); });
    box.querySelectorAll('.ex-card [data-edit]').forEach(b => b.onclick = () => editEmail(db, b.closest('.ex-card')));
  }

  function contact(m) {
    const phone = m.phone ? `<a href="tel:${esc(m.phone.replace(/[^\d+x]/g, '').replace(/x/, ',,'))}">${esc(m.phone)}</a>` : '';
    const mail = m.email ? `<a href="mailto:${esc(m.email)}">${esc(m.email)}</a>` : '';
    const added = m.added ? `<span class="added">added ${esc(new Date(m.added).toLocaleDateString())}</span>` : '';
    return phone + mail + added + `<button class="ex-edit" data-edit>${m.email ? 'Edit email' : '+ Add email'}</button>`;
  }

  function editEmail(db, card) {
    const m = db.members.find(x => x.id === card.dataset.id);
    const ct = card.querySelector('.ct');
    ct.innerHTML = `<div class="ef"><input type="email" placeholder="name@company.com" value="${esc(m.email)}" aria-label="Email for ${esc(m.name)}">
      <button class="ex-btn primary" data-save>Save</button><button class="ex-btn" data-cancel>Cancel</button><div class="msg" hidden></div></div>`;
    const input = ct.querySelector('input'), save = ct.querySelector('[data-save]'), msg = ct.querySelector('.msg');
    const done = () => { ct.innerHTML = contact(m); ct.querySelector('[data-edit]').onclick = () => editEmail(db, card); };
    ct.querySelector('[data-cancel]').onclick = done;
    input.onkeydown = e => { if (e.key === 'Enter') save.click(); };
    save.onclick = async () => {
      const v = input.value.trim().toLowerCase();
      if (v && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) { msg.textContent = 'That does not look like an email address.'; msg.hidden = false; return; }
      save.disabled = true; msg.hidden = true;
      try { const r = await saveEmail(m.id, v); m.email = r.email; m.added = r.at; done(); }
      catch (e) { msg.textContent = e.message; msg.hidden = false; save.disabled = false; }
    };
    input.focus();
  }

  // ---------- chapters ----------
  function chapters(db) {
    const rows = db.chapters.map(c => ({ c, s: chStats(c) }));
    const key = { n: r => r.s.n, con: r => r.s.con, conp: r => r.s.con / r.s.n, sat: r => r.s.topN / r.s.n, name: r => r.c.name };
    const k = key[state.sort];
    rows.sort((a, b) => state.sort === 'name' ? k(a).localeCompare(k(b)) : k(b) - k(a));
    const th = (id, label, cls = '') => `<th class="${cls}${state.sort === id ? ' on' : ''}"><button data-sort="${id}">${label}${state.sort === id ? ' ↓' : ''}</button></th>`;
    view.innerHTML = `
      <div class="ex-row"><h3 class="ex-h">${db.chapters.length} chapters. Click a column to rank, click a chapter to see its members.</h3>
        <div class="ex-seg">${[['n', 'Most members'], ['con', 'Most construction'], ['conp', 'Highest construction %'], ['sat', 'Most concentrated']].map(([id, l]) => `<button data-sort="${id}" aria-pressed="${state.sort === id}">${l}</button>`).join('')}</div>
      </div>
      <div class="ex-legend">${FAMILIES.map(f => `<span style="display:inline-flex;gap:6px;align-items:center"><span class="ex-dot" style="background:${f.color}"></span>${esc(f.label)}</span>`).join('')}</div>
      <div style="overflow-x:auto"><table class="ex-tbl">
        <thead><tr>${th('name', 'Chapter')}${th('n', 'Members', 'num')}${th('con', 'Construction &amp; trades', 'num')}${th('sat', 'Top industry (share)')}<th class="mix">Industry mix</th></tr></thead>
        <tbody>${rows.map(({ c, s }) => `
          <tr class="r" data-ch="${esc(c.id)}">
            <td><div>${esc(c.name)}</div><div class="sub">${esc(c.town)}${c.day ? ` · ${esc(c.day)} ${esc(c.time)}` : ''}${c.format ? ` · ${esc(c.format)}` : ''}</div></td>
            <td class="num">${s.n}</td>
            <td class="num">${s.con} <span class="sub">(${pct(s.con, s.n)})</span></td>
            <td><div>${esc(s.topInd)}</div><div class="sub">${s.topN} of ${s.n} members (${pct(s.topN, s.n)})</div></td>
            <td class="mix"><div class="ex-bar">${s.fams.filter(([, n]) => n).map(([f, n]) => `<span title="${esc(f.label)}: ${n} members (${pct(n, s.n)})" style="flex:${n};background:${f.color}"></span>`).join('')}</div></td>
          </tr>`).join('')}</tbody>
      </table></div>`;
    view.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => { state.sort = b.dataset.sort; chapters(db); });
    view.querySelectorAll('tr.r').forEach(r => r.onclick = () => findWith({ ch: r.dataset.ch }));
  }

  // ---------- entry points ----------
  const btn = document.createElement('button');
  btn.className = 'btn'; btn.id = 'btn-explore'; btn.textContent = 'Explore'; btn.title = 'Totals, bubble map, find people, chapter mix';
  btn.onclick = () => open('overview');
  const actions = document.querySelector('.topbar-actions');
  if (actions) actions.prepend(btn);
  // Key for the 3D map: members and industries glow in their industry family's color.
  const legend = document.querySelector('#legend .legend-divider');
  if (legend) legend.insertAdjacentHTML('beforebegin', `<div class="legend-divider"></div><div class="legend-title">Member color = industry</div>
    <div style="display:grid;gap:4px;font-size:12px;color:#C4B8C0;padding:2px 6px">${FAMILIES.map(f => `<span style="display:flex;gap:8px;align-items:center"><span class="ex-dot" style="background:${f.color};box-shadow:0 0 8px ${f.color}"></span>${esc(f.label)}</span>`).join('')}</div>
    <div class="muted small-text" style="padding:4px 6px 0">Bigger orb = more members</div>`);
  // Ranked industries, always on screen beside the 3D map. Click a row to see those members.
  (async () => {
    const g = await (await fetch('/api/graph')).json();
    const inds = g.nodes.filter(n => n.source === 'industries' && n.members).sort((a, b) => b.members - a.members);
    const total = g.nodes.filter(n => n.source === 'members').length, max = inds[0].members, top = 12;
    document.head.insertAdjacentHTML('beforeend', `<style>
      .ind-rank{position:fixed;right:20px;top:96px;z-index:5;width:270px;max-height:calc(100vh - 190px);overflow:auto;background:rgba(20,18,26,.62);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:12px 12px 8px;font-family:var(--font);color:#F8FAFC}
      .ind-rank h3{margin:0 0 2px;font:600 11px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:#C4B8C0}
      .ind-rank p{margin:0 0 8px;font-size:11px;color:#C4B8C0}
      .ind-rank button{all:unset;cursor:pointer;display:grid;grid-template-columns:1fr auto;gap:2px 8px;width:100%;padding:5px 4px;border-radius:7px;box-sizing:border-box}
      .ind-rank button:hover{background:rgba(255,255,255,.06)}
      .ind-rank .nm{font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .ind-rank .ct{font-size:12.5px;font-variant-numeric:tabular-nums;text-align:right}
      .ind-rank .ct i{font-style:normal;color:#C4B8C0;font-size:11px;margin-left:4px}
      .ind-rank .br{grid-column:1/-1;height:5px;border-radius:3px;background:var(--c);box-shadow:0 0 8px var(--c)}
      .ind-rank .more{display:block;text-align:center;font-size:12px;color:#BA8055;padding:6px 0 2px}
      #drawer:not([hidden]) ~ .ind-rank,#inventory:not([hidden]) ~ .ind-rank,body.cinematic .ind-rank{display:none}
      @media (max-width:900px){.ind-rank{display:none}}
    </style>`);
    const box = document.createElement('aside');
    box.className = 'ind-rank';
    box.innerHTML = `<h3>Industries by members</h3><p>Across all ${g.nodes.filter(n => n.source === 'chapters').length} chapters · ${fmt(total)} members</p>` +
      inds.slice(0, top).map(n => `<button data-ind="${esc(n.title)}" title="See all ${n.members} ${esc(n.title)} members" style="--c:${n.color}"><span class="nm">${esc(n.title)}</span><span class="ct">${n.members}<i>${pct(n.members, total)}</i></span><span class="br" style="width:${(100 * n.members / max).toFixed(1)}%"></span></button>`).join('') +
      `<button class="more" data-all>See all ${inds.length} industries</button>`;
    document.body.appendChild(box);
    box.querySelectorAll('[data-ind]').forEach(b => b.onclick = () => { open(); findWith({ ind: b.dataset.ind }); });
    box.querySelector('[data-all]').onclick = () => { state.bubbles = 'industries'; open('overview'); };
  })();
  const h = location.hash.slice(1);
  if (['overview', 'find', 'chapters', 'explore'].includes(h)) open(h === 'explore' ? 'overview' : h);
  // Warm the data while the 3D map settles, so Explore opens instantly instead of loading on click.
  setTimeout(() => (window.requestIdleCallback || (f => setTimeout(f, 0)))(() => { loadOnce().catch(() => {}); }), 1500);
})();
