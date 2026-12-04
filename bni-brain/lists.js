// Lists on the right (Zulfiya 2026-12-04): click a source on the left (Regions, Chapters,
// Industries...) or a store card in "What's in here" and every item of that kind is listed on
// the right side, biggest first. Click an item to open it in the map; "Back to the list" returns.
// Shared by the BNI Brain and the One Brain Mind Map (same viewer): reads the page's /api/graph.
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  // BNI Brain only: <script src="lists.js" data-add-members="1">. Chapters and Members
  // lists get "Add a missing member", saved to One Brain (same API the BNI sites use).
  const ADD = !!(document.currentScript && document.currentScript.dataset.addMembers === '1');
  const API = 'https://backend.onebrain.omadligrouphq.com/api/bni/additions/';
  let G = null, current = null;

  async function graph() {
    if (!G) G = await (await fetch('/api/graph')).json();
    return G;
  }

  const css = document.createElement('style');
  css.textContent = `
    #list-panel { z-index: 30; display: flex; flex-direction: column; padding: 18px 20px 14px; box-sizing: border-box; }
    #list-panel[hidden] { display: none; }
    #list-panel .lp-search { width: 100%; margin: 4px 0 10px; padding: 9px 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: inherit; font: inherit; font-size: 13.5px; }
    #list-panel .lp-search:focus { outline: 2px solid #BA8055; outline-offset: 1px; }
    #list-panel .lp-tools { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 6px; font-size: 12px; opacity: .8; }
    #list-panel .lp-tools button { background: none; border: 1px solid rgba(255,255,255,.18); color: inherit; border-radius: 999px; padding: 4px 10px; cursor: pointer; font: inherit; font-size: 12px; }
    #list-panel .lp-tools button:hover { border-color: #BA8055; }
    #list-panel .lp-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; flex: 1; min-height: 0; }
    #list-panel .lp-item { display: grid; grid-template-columns: 10px 1fr auto; gap: 4px 10px; align-items: baseline; padding: 9px 8px; border-radius: 10px; cursor: pointer; border-bottom: 1px solid rgba(255,255,255,.06); }
    #list-panel .lp-item:hover, #list-panel .lp-item:focus-visible { background: rgba(255,255,255,.07); outline: none; }
    #list-panel .lp-dot { width: 9px; height: 9px; border-radius: 50%; align-self: center; }
    #list-panel .lp-title { font-weight: 600; font-size: 14px; line-height: 1.25; }
    #list-panel .lp-n { font-variant-numeric: tabular-nums; font-size: 13px; opacity: .85; }
    #list-panel .lp-sub { grid-column: 2 / 4; font-size: 12px; opacity: .62; line-height: 1.35; }
    #list-panel .lp-add { border-color: #BA8055 !important; color: #f3e7dc; }
    #list-panel form { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; min-height: 0; }
    #list-panel form label { font-size: 12px; opacity: .75; }
    #list-panel form input { width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: inherit; font: inherit; font-size: 13.5px; box-sizing: border-box; }
    #list-panel .lp-person { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 10px; border: 1px solid rgba(255,255,255,.1); border-radius: 10px; position: relative; }
    #list-panel .lp-person input[name=name] { grid-column: 1 / 3; }
    #list-panel .lp-person .x { position: absolute; top: -9px; right: -6px; width: 22px; height: 22px; border-radius: 50%; border: 1px solid rgba(255,255,255,.2); background: #0b1626; color: inherit; cursor: pointer; line-height: 1; }
    #list-panel .lp-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    #list-panel .lp-btn { border: 1px solid rgba(255,255,255,.2); background: none; color: inherit; border-radius: 999px; padding: 7px 14px; cursor: pointer; font: inherit; font-size: 13px; }
    #list-panel .lp-btn.primary { background: #BA8055; border-color: #BA8055; color: #fff; }
    #list-panel .lp-btn:disabled { opacity: .5; cursor: default; }
    #list-panel .lp-msg { font-size: 13px; }
    #list-panel .lp-msg.bad { color: #ff9b8a; } #list-panel .lp-msg.ok { color: #8fe0a8; }
    #list-panel .hp { position: absolute; left: -9999px; width: 1px; height: 1px; }
    #lp-me { position: fixed; z-index: 29; right: 20px; bottom: 64px; border: 1px solid #BA8055; background: #BA8055; color: #fff; border-radius: 999px; padding: 10px 18px; cursor: pointer; font: inherit; font-size: 14px; font-weight: 600; box-shadow: 0 6px 24px rgba(0,0,0,.35); }
    #lp-me:hover { background: #9A6540; } #lp-me[hidden] { display: none; }
    #list-panel .lp-person input[name=website] { grid-column: 1 / 3; }
    #list-back { position: fixed; z-index: 31; top: 92px; right: 20px; border: 1px solid #BA8055; background: rgba(6,13,24,.92); color: #f3e7dc; border-radius: 999px; padding: 7px 14px; cursor: pointer; font: inherit; font-size: 13px; }
    #list-back[hidden] { display: none; }
    #list-back:hover { background: #BA8055; color: #fff; }
  `;
  document.head.appendChild(css);

  const panel = document.createElement('aside');
  panel.className = 'inventory';
  panel.id = 'list-panel';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'List');
  panel.innerHTML = `<button class="drawer-close" id="lp-close" title="Close (Esc)">×</button>
    <button type="button" class="lp-btn" id="lp-inv-back" hidden style="align-self:flex-start;margin-bottom:8px">← Back to What's in here</button>
    <div class="inventory-eyebrow" id="lp-eyebrow">List</div>
    <h2 class="inventory-title" id="lp-title"></h2>
    <p class="inventory-lede" id="lp-lede"></p>
    <input class="lp-search" id="lp-search" type="search" placeholder="Filter this list…" aria-label="Filter this list" autocomplete="off">
    <div class="lp-tools"><span id="lp-count"></span><span style="flex:1"></span>
      <button type="button" id="lp-sort">Sort A–Z</button><button type="button" id="lp-solo" title="Show only this layer on the map">Only these on the map</button>
      <button type="button" id="lp-add" class="lp-add" hidden>+ Add a missing member</button></div>
    <ul class="lp-list" id="lp-list"></ul>
    <form id="lp-form" hidden novalidate></form>`;
  document.body.appendChild(panel);
  const back = document.createElement('button');
  back.id = 'list-back'; back.type = 'button'; back.hidden = true;
  document.body.appendChild(back);

  let sortAZ = false;
  const sizeOf = n => n.members || n.degree || 0;

  let fromInv = false;
  async function openList(sourceId, viaInventory) {
    fromInv = !!viaInventory;
    const g = await graph();
    const src = (g.sources || []).find(s => s.id === sourceId);
    if (!src) return;
    current = src;
    const inv = $('inventory'); if (inv) inv.hidden = true;
    const drawer = $('drawer'); if (drawer) drawer.hidden = true;
    back.hidden = true;
    $('lp-eyebrow').textContent = 'List';
    $('lp-title').textContent = src.label || src.id;
    $('lp-lede').textContent = src.blurb || '';
    $('lp-search').value = '';
    panel.style.setProperty('--c', src.color || '#BA8055');
    panel.hidden = false;
    showForm(false);
    $('lp-inv-back').hidden = !fromInv;
    $('lp-add').hidden = !(ADD && (src.id === 'chapters' || src.id === 'members'));
    render();
  }

  // ---- Add a missing member (BNI Brain) -----------------------------------------
  // Every profile field the BNI sites keep. Only the name (and the chapter) are required.
  const PERSON = [['name', 'Full name *', 'text'], ['company', 'Company', 'text'], ['specialty', 'What you do (profession)', 'text'],
    ['industry', 'Industry', 'text', 'lp-ind-list'], ['role', 'Chapter role', 'text', 'lp-role-list'],
    ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'], ['website', 'Website', 'url']];
  const personBox = (self) => `<div class="lp-person">${PERSON.map(([k, ph, t, list]) => `<input type="${t}" name="${k}" placeholder="${ph}" aria-label="${ph}" autocomplete="${self && k !== 'industry' && k !== 'role' ? 'on' : 'off'}"${list ? ` list="${list}"` : ''}>`).join('')}${self ? '' : '<button type="button" class="x" title="Remove this person" aria-label="Remove this person">×</button>'}</div>`;
  const opts = src => [...new Set(G.nodes.filter(n => n.source === src).map(n => n.title.replace(/\s*·.*$/, '')))].sort().map(c => `<option value="${esc(c)}">`).join('');
  let selfMode = false;
  function showForm(on, chapter, self) {
    selfMode = !!self;
    const f = $('lp-form');
    ['lp-search', 'lp-list'].forEach(id => { $(id).hidden = on; });
    document.querySelector('#list-panel .lp-tools').hidden = on;
    f.hidden = !on;
    if (!on) { f.innerHTML = ''; return; }
    const chapters = G.nodes.filter(n => n.source === 'chapters').map(n => n.title).sort();
    f.innerHTML = `<label for="lp-ch">Chapter *</label>
      <input id="lp-ch" name="chapter" list="lp-ch-list" placeholder="Start typing, e.g. BNI 1st Choice" value="${esc(chapter || '')}" autocomplete="off">
      <datalist id="lp-ch-list">${chapters.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      <datalist id="lp-ind-list">${opts('industries')}</datalist>
      <datalist id="lp-role-list"><option value="Member">${opts('roles')}</datalist>
      <label>${self ? 'Your details. Only your name and chapter are required; fill in what you can.' : 'Who is missing? Add one person or several. Only the name is required.'}</label>
      <div id="lp-people" style="display:flex;flex-direction:column;gap:12px">${personBox(self)}</div>
      <input class="hp" type="text" name="website_url" tabindex="-1" autocomplete="off" aria-hidden="true">
      ${self ? '' : '<div class="lp-row"><button type="button" class="lp-btn" id="lp-more">+ Another person</button></div>'}
      <div class="lp-row"><button type="button" class="lp-btn" id="lp-cancel">${self ? 'Cancel' : 'Back to the list'}</button><span style="flex:1"></span><button type="submit" class="lp-btn primary">${self ? 'Save my profile' : 'Save'}</button></div>
      <div class="lp-msg" id="lp-msg" role="status"></div>`;
    (chapter || self ? f.querySelector('[name=name]') : $('lp-ch')).focus();
  }

  // "Can't find your name?": anyone can add their own profile, saved to One Brain.
  async function openSelf() {
    await graph();
    current = (G.sources || []).find(s => s.id === 'members') || { id: 'members', label: 'Members' };
    fromInv = false;
    const inv = $('inventory'); if (inv) inv.hidden = true;
    const d = $('drawer'); if (d) d.hidden = true;
    back.hidden = true;
    $('lp-inv-back').hidden = true;
    $('lp-eyebrow').textContent = 'Your profile';
    $('lp-title').textContent = "Can't find your name?";
    $('lp-lede').textContent = 'Add yourself to the BNI Brain. You appear on the map right away.';
    panel.hidden = false;
    showForm(true, '', true);
  }
  if (ADD) {
    const me = document.createElement('button');
    me.id = 'lp-me'; me.type = 'button'; me.textContent = "Can't find your name?";
    document.body.appendChild(me);
    me.addEventListener('click', openSelf);
    new MutationObserver(() => { me.hidden = !panel.hidden; }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  }
  panel.addEventListener('click', e => {
    if (e.target.id === 'lp-add') showForm(true, current && current.id === 'chapters' && $('lp-search').value.trim() ? (G.nodes.find(n => n.source === 'chapters' && n.title.toLowerCase().includes($('lp-search').value.trim().toLowerCase())) || {}).title : '');
    else if (e.target.id === 'lp-cancel') { if (selfMode) { panel.hidden = true; showForm(false); } else { showForm(false); render(); } }
    else if (e.target.id === 'lp-more') { $('lp-people').insertAdjacentHTML('beforeend', personBox()); $('lp-people').lastElementChild.querySelector('input').focus(); }
    else if (e.target.closest('.lp-person .x')) { const box = e.target.closest('.lp-person'); if ($('lp-people').children.length > 1) box.remove(); else box.querySelectorAll('input').forEach(i => { i.value = ''; }); }
    else if (e.target.id === 'lp-see') { const u = new URL(location.href); u.searchParams.set('node', e.target.dataset.node); location.href = u.toString(); }
  });
  panel.addEventListener('submit', async e => {
    e.preventDefault();
    const f = $('lp-form'), msg = $('lp-msg'), btn = f.querySelector('[type=submit]');
    const chapter = $('lp-ch').value.trim();
    const members = [...f.querySelectorAll('.lp-person')].map(b => Object.fromEntries(PERSON.map(([k]) => [k, b.querySelector(`[name=${k}]`).value.trim()]))).filter(p => Object.values(p).some(Boolean));
    if (!members.length || members.some(p => !p.name)) { msg.className = 'lp-msg bad'; msg.textContent = selfMode ? 'Type your full name.' : 'Each person needs a name.'; f.querySelector('[name=name]').focus(); return; }
    if (!chapter) { msg.className = 'lp-msg bad'; msg.textContent = 'Pick or type your chapter.'; $('lp-ch').focus(); return; }
    const ch = G.nodes.find(n => n.source === 'chapters' && n.title.toLowerCase() === chapter.toLowerCase());
    btn.disabled = true; msg.className = 'lp-msg'; msg.textContent = 'Saving…';
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chapter: ch ? ch.title : chapter, chapter_id: ch ? ch.id : '', members, website_url: f.querySelector('[name=website_url]').value }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) throw new Error('Too many additions from this connection. Try again in an hour.');
      if (!r.ok) throw new Error(j.error || 'Could not save. Try again.');
      const added = j.added || [];
      f.innerHTML = `<p class="lp-msg ok">${selfMode ? `Saved. Welcome to ${esc(ch ? ch.title : chapter)}!` : `Saved ${added.length} ${added.length === 1 ? 'person' : 'people'} to ${esc(ch ? ch.title : chapter)}. Thank you!`}</p>
        ${(j.errors || []).length ? `<p class="lp-msg bad">${esc(j.errors.join(' '))}</p>` : ''}
        <div class="lp-row">${added.length ? `<button type="button" class="lp-btn primary" id="lp-see" data-node="added:${esc(added[0].id)}">${selfMode ? 'See me on the map' : 'See them on the map'}</button>` : ''}<button type="button" class="lp-btn" id="lp-cancel">${selfMode ? 'Close' : 'Back to the list'}</button></div>`;
    } catch (err) {
      btn.disabled = false; msg.className = 'lp-msg bad'; msg.textContent = err.message || 'Could not save. Try again.';
    }
  });

  function render() {
    if (!current) return;
    const q = $('lp-search').value.trim().toLowerCase();
    const all = G.nodes.filter(n => n.source === current.id);
    let items = q ? all.filter(n => (n.title + ' ' + (n.summary || '')).toLowerCase().includes(q)) : all.slice();
    items.sort(sortAZ ? (a, b) => a.title.localeCompare(b.title) : (a, b) => sizeOf(b) - sizeOf(a) || a.title.localeCompare(b.title));
    $('lp-count').textContent = q ? `${items.length} of ${all.length}` : `${all.length} ${(current.label || '').toLowerCase()}`;
    $('lp-sort').textContent = sortAZ ? 'Sort by size' : 'Sort A–Z';
    const shown = items.slice(0, 600);
    $('lp-list').innerHTML = shown.map(n => {
      const size = n.members != null ? n.members : null;
      return `<li class="lp-item" tabindex="0" data-id="${esc(n.id)}"><span class="lp-dot" style="background:${esc(n.color || current.color || '#BA8055')}"></span>
        <span class="lp-title">${esc(n.title)}</span><span class="lp-n">${size != null ? esc(size.toLocaleString('en-US')) : ''}</span>
        ${n.summary ? `<span class="lp-sub">${esc(n.summary.length > 150 ? n.summary.slice(0, 147) + '…' : n.summary)}</span>` : ''}</li>`;
    }).join('') + (items.length > shown.length ? `<li class="lp-sub" style="padding:10px">Showing the first ${shown.length}. Type to filter.</li>` : '');
  }

  // Open a node the way the viewer's own search does (its result click handler).
  function openNode(id) {
    const box = $('search-results');
    if (!box) return;
    const r = document.createElement('div');
    r.className = 'result'; r.dataset.id = id; r.style.display = 'none';
    box.appendChild(r); r.click(); r.remove();
    panel.hidden = true;
    back.textContent = `← Back to ${current.label || 'the list'}`;
    back.hidden = false;
    // Sit just left of the node panel, so its own close button stays free.
    setTimeout(() => {
      const d = $('drawer'), r = d && !d.hidden ? d.getBoundingClientRect() : null;
      if (r && r.width) { back.style.top = (r.top + 8) + 'px'; back.style.right = (innerWidth - r.left + 10) + 'px'; }
      else { back.style.top = ''; back.style.right = ''; }
    }, 60);
  }

  $('lp-list').addEventListener('click', e => { const li = e.target.closest('.lp-item'); if (li) openNode(li.dataset.id); });
  $('lp-list').addEventListener('keydown', e => { if (e.key === 'Enter') { const li = e.target.closest('.lp-item'); if (li) openNode(li.dataset.id); } });
  $('lp-search').addEventListener('input', render);
  $('lp-sort').addEventListener('click', () => { sortAZ = !sortAZ; render(); });
  $('lp-solo').addEventListener('click', () => {
    const item = document.querySelector(`.legend-item[data-source="${CSS.escape(current.id)}"]`);
    if (item) item.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true }));
  });
  const closeAll = () => { panel.hidden = true; back.hidden = true; if (G) showForm(false); };
  $('lp-close').addEventListener('click', closeAll);
  back.addEventListener('click', () => { const d = $('drawer'); if (d) d.hidden = true; back.hidden = true; panel.hidden = false; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) closeAll(); });
  // The viewer's own close button on a node hides "back" too.
  document.addEventListener('click', e => { if (e.target.closest('#drawer .drawer-close')) back.hidden = true; });

  // Left "Sources" list: one click shows / hides those dots (the viewer's own toggle,
  // unchanged); a double click opens the list on the right. A double click is two
  // clicks, so the layer ends where it started.
  document.addEventListener('dblclick', e => {
    const item = e.target.closest('.legend-item[data-source]');
    if (!item) return;
    e.preventDefault();
    const sel = window.getSelection && window.getSelection(); if (sel) sel.removeAllRanges();
    openList(item.dataset.source);
  });
  document.addEventListener('mouseover', e => {
    const item = e.target.closest('.legend-item[data-source]');
    if (item && !item.dataset.lpTip) { item.dataset.lpTip = '1'; item.title = 'Click: show / hide these dots · Double-click: list them on the right'; }
  });
  // "What's in here": a store card opens its list, with a way back to the cards.
  document.addEventListener('click', e => {
    const card = e.target.closest('#inventory [data-source]');
    if (card) setTimeout(() => openList(card.dataset.source, true), 0);
  });
  $('lp-inv-back').addEventListener('click', () => {
    panel.hidden = true; back.hidden = true; showForm(false);
    const d = $('drawer'); if (d) d.hidden = true;
    const inv = $('inventory'); if (inv) inv.hidden = false;
  });
})();
