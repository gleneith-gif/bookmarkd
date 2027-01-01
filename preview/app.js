/* Bookmark'd — tiny template runtime (sc-for / sc-if / {{holes}}) with DOM morphing */
(function () {
  const EV = ['click', 'input', 'change', 'touchstart', 'touchmove', 'touchend'];
  const handlers = new Map(); let hid = 0;
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const get = (ctx, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), ctx);
  function compile(t) {
    // pre-mark event attributes: onClick="{{x}}" -> data-ev-click="{{@x}}"
    return t.replace(/\son([A-Z][a-zA-Z]*)="\{\{\s*([^}]+?)\s*\}\}"/g, (_, n, p) => ' data-ev-' + n.toLowerCase() + '="{{@' + p + '}}"');
  }
  function sub(s, ctx) {
    return s.replace(/\{\{\s*(@?)([^}]*?)\s*\}\}/g, (_, at, p) => {
      if (at) { const f = get(ctx, p); if (typeof f !== 'function') return ''; const id = 'h' + (hid++); handlers.set(id, f); return id; }
      const v = get(ctx, p); return v == null || typeof v === 'function' ? '' : esc(v);
    });
  }
  function render(t, ctx) {
    let out = '', i = 0; const re = /<(sc-for|sc-if)\b([^>]*)>/g;
    for (;;) {
      re.lastIndex = i; const m = re.exec(t); if (!m) { out += sub(t.slice(i), ctx); break; }
      out += sub(t.slice(i, m.index), ctx);
      const tag = m[1]; let depth = 1, j = re.lastIndex, inner = ''; const r2 = new RegExp('<(/?)' + tag + '\\b[^>]*>', 'g');
      while (depth) { r2.lastIndex = j; const n = r2.exec(t); if (n[1]) depth--; else depth++; if (!depth) inner = t.slice(re.lastIndex, n.index); j = r2.lastIndex; }
      const attrs = m[2];
      if (tag === 'sc-if') { const v = get(ctx, attrs.match(/value="\{\{\s*(.*?)\s*\}\}"/)[1]); if (v) out += render(inner, ctx); }
      else { const list = get(ctx, attrs.match(/list="\{\{\s*(.*?)\s*\}\}"/)[1]) || []; const as = attrs.match(/as="(\w+)"/)[1]; for (const it of list) out += render(inner, Object.assign({}, ctx, { [as]: it })); }
      i = j;
    }
    return out;
  }
  function syncAttrs(a, b) {
    for (const at of Array.from(a.attributes)) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
    for (const at of Array.from(b.attributes)) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  }
  function morph(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
    if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    syncAttrs(a, b);
    const ac = Array.from(a.childNodes), bc = Array.from(b.childNodes);
    for (let k = 0; k < bc.length; k++) { if (k < ac.length) morph(ac[k], bc[k]); else a.appendChild(bc[k]); }
    for (let k = bc.length; k < ac.length; k++) ac[k].remove();
  }
  function syncValues(root) {
    root.querySelectorAll('input[value], textarea[value], select[value]').forEach((el) => {
      if (el.type === 'file') return;
      const v = el.getAttribute('value');
      if (el !== document.activeElement && el.value !== v) el.value = v;
    });
    root.querySelectorAll('input:not([value]), textarea:not([value])').forEach((el) => { if (el.type !== 'file' && el !== document.activeElement && el.value) el.value = ''; });
  }
  class DCLogic { constructor(props) { this.props = props || {}; this.state = {}; } setState(p) { Object.assign(this.state, typeof p === 'function' ? p(this.state) : p); this._schedule && this._schedule(); } }
  window.DCLogic = DCLogic;
  window.mountDC = function (host, template, Comp) {
    const tpl = compile(template);
    const comp = new Comp({});
    let queued = false, first = true;
    const paint = () => {
      queued = false; handlers.clear(); hid = 0;
      let vals; try { vals = comp.renderVals(); } catch (e) { console.error(e); return; }
      let html = render(tpl, vals); if (window.MAPHTML) html = window.MAPHTML(html);
      const box = document.createElement('div'); box.innerHTML = html;
      if (first) { host.innerHTML = ''; while (box.firstChild) host.appendChild(box.firstChild); first = false; }
      else { morph(host, box); }
      syncValues(host);
      comp.afterPaint && comp.afterPaint();
    };
    comp._schedule = () => { if (!queued) { queued = true; queueMicrotask(paint); } };
    // morph needs same nodeName: render into a clone of host
    const realMorph = morph;
    morph = function (a, b) { if (a === host) { const ac = Array.from(a.childNodes), bc = Array.from(b.childNodes); for (let k = 0; k < bc.length; k++) { if (k < ac.length) realMorph(ac[k], bc[k]); else a.appendChild(bc[k]); } for (let k = bc.length; k < ac.length; k++) ac[k].remove(); return; } realMorph(a, b); };
    for (const type of EV) document.addEventListener(type, (ev) => {
      let el = ev.target; const key = 'data-ev-' + type;
      while (el && el !== document) { if (el.getAttribute && el.hasAttribute(key)) { const f = handlers.get(el.getAttribute(key)); if (f) f(ev); return; } el = el.parentNode; }
    }, type.indexOf('touch') === 0 ? { passive: true } : false);
    paint();
    return comp;
  };
})();

/* Bookmark'd dark mode. The page is drawn from one light design; in dark mode each painted
   frame has its colours swapped (backgrounds one way, text and icons another).
   The choice is kept on this phone under 'bookmarkd.mode': light, dark or auto (match the phone). */
const MODE = (() => {
  const KEY = 'bookmarkd.mode';
  const mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  const get = () => { try { return localStorage.getItem(KEY) || 'light'; } catch (e) { return 'light'; } };
  const isDark = () => true; // Letterboxd-style look: always dark, with cream sheets kept light.
  const BG = { '#F3EADB': '#14181F', '#FFFFFF': '#1F2530', '#FFF': '#1F2530', '#F6EFE3': '#181D26', '#EFE6D6': '#202631', '#EADFCB': '#1E1B16',
    '#E5DCCB': '#2A2E40', '#E8E0D3': '#232637', '#F6E1DC': '#221A1E', '#E4E6F0': '#181B26', '#1E2341': '#2A2F52', '#DCDDEA': '#33374D' };
  const FG = { '#E5DCCB': '#3A3E55', '#1E2341': '#ECE6DA', '#5F6178': '#A3A6BA', '#6E7290': '#8E92AC', '#8A8B9E': '#8E92AC',
    '#F0EAE1': '#2A2E40', '#E7DED2': '#2A2E40', '#DCD6C8': '#4A4E66', '#B3261E': '#FF8A80' };
  const PROP = /(background(?:-color)?|--bgsolid|--bg|color|--ink|--sub|fill|stroke|border(?:-[a-z]+)?|outline|box-shadow)(\s*[:=]\s*["']?)([^;"'<>]*)/gi;
  const swap = (map) => (v) => v.replace(/#[0-9A-Fa-f]{6}\b|#[Ff]{3}\b/g, (h) => map[h.toUpperCase()] || h);
  const bg = swap(BG), fg = swap(FG);
  const INK = /rgba\(\s*30\s*,\s*35\s*,\s*65\s*,/g, PAGE = [[/rgba\(\s*243\s*,\s*234\s*,\s*219\s*,/g, 'rgba(20,24,31,'], [/rgba\(\s*246\s*,\s*239\s*,\s*227\s*,/g, 'rgba(26,28,40,']];
  const page = (v) => PAGE.reduce((x, [re, to]) => x.replace(re, to), v);
  function one(p, v) {
    const isBg = /^(background|--bg)/i.test(p);
    if (isBg && /gradient|url\(/i.test(v)) return page(bg(v)); // picture scrims stay dark
    if (/box-shadow/i.test(p)) return /inset/.test(v) ? fg(v).replace(INK, 'rgba(236,230,218,') : v.replace(INK, 'rgba(0,0,0,');
    v = isBg ? bg(v) : fg(v);
    v = v.replace(INK, 'rgba(236,230,218,');
    return isBg ? page(v) : v;
  }
  function map(html) {
    if (!isDark()) return html;
    let depth = 0;
    return html.split(/(<bm-light>|<\/bm-light>)/).map((part) => {
      if (part === '<bm-light>') { depth++; return part; }
      if (part === '</bm-light>') { depth = Math.max(0, depth - 1); return part; }
      return depth ? part : part.replace(PROP, (all, p, sep, v) => p + sep + one(p, v));
    }).join('');
  }
  const css = document.createElement('style');
  css.textContent =
    'html.bm-dark,html.bm-dark body{background:#14181F;color-scheme:dark}' +
    'html.bm-dark #bm-lock{background:#14181F;color:#ECE6DA}' +
    'html.bm-dark #bm-lock p,html.bm-dark #bm-lock .link{color:#A3A6BA}' +
    'html.bm-dark #bm-lock .dots i{border-color:#ECE6DA}html.bm-dark #bm-lock .dots i.on{background:#ECE6DA}' +
    'html.bm-dark #bm-lock .pad button{background:#1F2232;color:#ECE6DA;box-shadow:none}' +
    'html.bm-dark #bm-lock .pad button.ghost{background:transparent}' +
    'html.bm-dark #bm-lock .btn.soft{background:#1F2232;color:#ECE6DA}' +
    'html.bm-dark input::placeholder,html.bm-dark textarea::placeholder{color:#7C809A}';
  document.head.appendChild(css);
  function apply() {
    const d = isDark();
    document.documentElement.classList.toggle('bm-dark', d);
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', d ? '#14161F' : '#F3EADB');
  }
  function set(m) { try { localStorage.setItem(KEY, m); } catch (e) {} apply(); if (window.APP && window.APP.setState) window.APP.setState({}); }
  if (mq && mq.addEventListener) mq.addEventListener('change', () => { apply(); if (window.APP) window.APP.setState({}); });
  apply();
  window.MAPHTML = map;
  return { get, set, isDark };
})();

/* ---- live catalogue: Open Library (books), Jikan / MyAnimeList (anime, manga), TVmaze (shows) ---- */
const LIVE = (() => {
  const j = (u) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), 7000); return fetch(u, { signal: c.signal }).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).finally(() => clearTimeout(t)); };
  const strip = (x) => (x || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const yr = (d) => (d || '').slice(0, 4);
  const put = (it) => { const inf = { meta: it.meta, by: it.by, blurb: it.blurb || '', genres: it.genres || [] }; INFO[it.title + '|' + it.cat] = inf; if (!INFO[it.title] || !INFO[it.title].blurb) INFO[it.title] = inf; return it; };
  const use = (it) => { const inf = INFO[it.title + '|' + it.cat]; if (inf) INFO[it.title] = Object.assign({}, inf); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function books(q) {
    const d = await j('https://openlibrary.org/search.json?limit=8&fields=key,title,author_name,first_publish_year,cover_i,subject&q=' + encodeURIComponent(q));
    return (d.docs || []).filter((x) => x.cover_i).slice(0, 6).map((x) => put({ title: x.title, cat: 'Novel', cover: 'https://covers.openlibrary.org/b/id/' + x.cover_i + '-L.jpg',
      meta: [x.first_publish_year, 'Book'].filter(Boolean).join(' · '), by: x.author_name ? 'By ' + x.author_name.slice(0, 2).join(', ') : '', genres: (x.subject || []).slice(0, 2), olKey: x.key }));
  }
  async function anilist(kind, q) {
    const query = 'query($s:String,$t:MediaType){Page(perPage:6){media(search:$s,type:$t,isAdult:false,sort:[SEARCH_MATCH,POPULARITY_DESC]){id title{romaji english} coverImage{extraLarge large} bannerImage startDate{year} episodes volumes format description(asHtml:false) genres studios(isMain:true){nodes{name}} staff(perPage:1){nodes{name{full}}}}}}';
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 7000);
    const r = await fetch('https://graphql.anilist.co', { method: 'POST', signal: c.signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables: { s: q, t: kind === 'anime' ? 'ANIME' : 'MANGA' } }) }).finally(() => clearTimeout(t));
    if (!r.ok) throw r.status;
    const d = await r.json();
    const list = (d.data && d.data.Page && d.data.Page.media) || [];
    list.forEach((x) => { const tl = x.title.english || x.title.romaji; if (x.bannerImage && tl && !BACKDROPS[tl]) BACKDROPS[tl] = [x.bannerImage, '50% 40%']; });
    return list.map((x) => put({ title: x.title.english || x.title.romaji, cat: kind === 'anime' ? 'Anime' : 'Manga',
      cover: (x.coverImage && (x.coverImage.extraLarge || x.coverImage.large)) || '',
      meta: kind === 'anime' ? [x.startDate && x.startDate.year, x.episodes ? x.episodes + ' episodes' : x.format].filter(Boolean).join(' · ') : [x.startDate && x.startDate.year, x.volumes ? x.volumes + ' volumes' : (x.format === 'NOVEL' ? 'Light novel' : 'Manga')].filter(Boolean).join(' · '),
      by: kind === 'anime' ? (x.studios && x.studios.nodes[0] ? 'Studio ' + x.studios.nodes[0].name : '') : (x.staff && x.staff.nodes[0] ? 'By ' + x.staff.nodes[0].name.full : ''),
      blurb: strip(x.description).slice(0, 420), genres: (x.genres || []).slice(0, 2), alId: x.id })).filter((x) => x.cover);
  }
  async function animanga(kind, q) {
    try { const l = await anilist(kind, q); if (l.length) return l; } catch (e) {}
    try { return await jikan(kind, q); } catch (e) { await wait(1100); return jikan(kind, q); }
  }
  async function jikan(kind, q) {
    const d = await j('https://api.jikan.moe/v4/' + kind + '?limit=6&sfw=true&q=' + encodeURIComponent(q));
    return (d.data || []).map((x) => put({ title: x.title_english || x.title, cat: kind === 'anime' ? 'Anime' : 'Manga',
      cover: (x.images && x.images.jpg && (x.images.jpg.large_image_url || x.images.jpg.image_url)) || '',
      meta: kind === 'anime' ? [yr(x.aired && x.aired.from), x.episodes ? x.episodes + ' episodes' : x.type].filter(Boolean).join(' · ') : [yr(x.published && x.published.from), x.volumes ? x.volumes + ' volumes' : 'Manga'].filter(Boolean).join(' · '),
      by: kind === 'anime' ? (x.studios && x.studios[0] ? 'Studio ' + x.studios[0].name : '') : (x.authors && x.authors[0] ? 'By ' + x.authors[0].name.split(', ').reverse().join(' ') : ''),
      blurb: (x.synopsis || '').replace(/\[Written by MAL Rewrite\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 420), genres: (x.genres || []).slice(0, 2).map((g) => g.name), malId: x.mal_id })).filter((x) => x.cover);
  }
  async function tv(q) {
    const d = await j('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(q));
    return d.map((r) => r.show).filter((x) => x.image).slice(0, 6).map((x) => {
      const net = x.network || x.webChannel; const cat = x.language === 'Korean' ? 'K-Drama' : x.language === 'Japanese' ? (x.type === 'Animation' ? 'Anime' : 'J-Drama') : 'TV Series';
      return put({ title: x.name, cat, cover: x.image.original || x.image.medium, meta: [yr(x.premiered), net && net.name].filter(Boolean).join(' · '), by: net ? 'On ' + net.name : '',
        blurb: strip(x.summary).slice(0, 420), genres: (x.genres || []).slice(0, 2), tvId: x.id });
    });
  }
  function search(q, cat, onPart) {
    const want = (k) => cat === 'All' || cat === k;
    const jobs = [];
    if (want('Novel')) jobs.push(books(q));
    if (want('Anime')) jobs.push(animanga('anime', q));
    if (want('Manga')) jobs.push(animanga('manga', q));
    if (want('Series')) jobs.push(tv(q));
    const lists = jobs.map(() => []), n = norm(q);
    const merge = () => { const out = [], seen = new Set();
      for (let i = 0; i < 6; i++) for (const l of lists) if (l[i]) { const key = norm(l[i].title) + '|' + l[i].cat; if (!seen.has(key)) { seen.add(key); out.push(l[i]); } }
      out.sort((a, b) => (norm(b.title).indexOf(n) === 0) - (norm(a.title).indexOf(n) === 0)); return out.slice(0, 16); };
    jobs.forEach((p, i) => p.then((l) => { lists[i] = l; onPart && onPart(merge(), false); }, () => {}));
    return Promise.allSettled(jobs).then(() => merge());
  }
  async function enrich(it) {
    try {
      // Show backdrops come from LIVE.fill, which prefers a real episode scene.
      if (it.olKey && INFO[it.title] && !INFO[it.title].blurb) { const w = await j('https://openlibrary.org' + it.olKey + '.json'); const d = typeof w.description === 'string' ? w.description : (w.description && w.description.value) || ''; INFO[it.title].blurb = d.split(/\r?\n/)[0].slice(0, 420); }
    } catch (e) {}
  }
  // Shows: fill in a real backdrop, stills, info and the next air date from TVmaze when an entry is opened.
  const tried = {};
  async function fill(e, done) {
    if (!e || !e.title || ['TV Series', 'K-Drama', 'J-Drama', 'Anime'].indexOf(e.cat) < 0) return;
    const inf0 = INFO[e.title];
    const fresh = inf0 && inf0.stills && inf0.sv === 3 && inf0.nextAt && Date.now() - inf0.nextAt < 864e5;
    if ((BACKDROPS[e.title] && fresh) || tried[e.title]) return;
    tried[e.title] = 1;
    try {
      const x = await j('https://api.tvmaze.com/singlesearch/shows?q=' + encodeURIComponent(e.title) + '&embed[]=images&embed[]=nextepisode');
      if (!x || !x.id) return;
      const imgs = (x._embedded && x._embedded.images) || [];
      const pick = (i) => (i.resolutions.medium || i.resolutions.original).url;
      const bgs = imgs.filter((i) => i.type === 'background').sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0));
      // Prefer a real scene from the show (episode stills carry no title text); fall back to the show's background art.
      let ep = null;
      if (!BACKDROPS[e.title]) { try { ep = await j('https://api.tvmaze.com/shows/' + x.id + '/episodebynumber?season=1&number=1'); } catch (er) {} }
      if (ep && ep.image && ep.image.original) BACKDROPS[e.title] = [ep.image.original, '50% 40%'];
      else if (bgs[0] && !BACKDROPS[e.title]) BACKDROPS[e.title] = [bgs[0].resolutions.original.url, '50% 30%'];
      const net = x.network || x.webChannel;
      const ne = x._embedded && x._embedded.nextepisode;
      const inf = INFO[e.title] || { meta: [yr(x.premiered), net && net.name].filter(Boolean).join(' · '), by: net ? 'On ' + net.name : '', blurb: strip(x.summary).slice(0, 420), genres: (x.genres || []).slice(0, 2) };
      if (!inf.blurb) inf.blurb = strip(x.summary).slice(0, 420);
      // Real episode scenes (sharp 16:9 stills with names), spread across the show; background art fills in. No banners (logo strips blur when cropped).
      let eps = [];
      try { eps = ((await j('https://api.tvmaze.com/shows/' + x.id + '/episodes')) || []).filter((q) => q.image && q.image.original); } catch (er) {}
      const spread = eps.length <= 10 ? eps : Array.from({ length: 10 }, (_, k) => eps[Math.round((k * (eps.length - 1)) / 9)]);
      const epStills = spread.map((q) => ({ url: q.image.medium || q.image.original, big: q.image.original, cap: 'S' + q.season + ' · E' + q.number + (q.name ? ' · ' + q.name : ''), ep: 'S' + q.season + ' E' + q.number, name: q.name || '', date: q.airdate || '', rating: (q.rating && q.rating.average) || null }));
      const artStills = bgs.slice(0, epStills.length ? 2 : 8).map((i) => ({ url: pick(i), big: i.resolutions.original.url, cap: 'Show art', ep: '' }));
      inf.stills = epStills.concat(artStills);
      inf.sv = 3;
      inf.next = ne ? { date: ne.airdate, name: ne.name || '', s: ne.season, n: ne.number } : null;
      inf.status = x.status || '';
      inf.nextAt = Date.now();
      INFO[e.title] = inf;
      done && done();
    } catch (err) { delete tried[e.title]; }
  }
  // Fetch real show stills for every logged show in the background, a few at a time, so heroes and stacks use them.
  let allBusy = false;
  async function fillAll(list, done) {
    if (allBusy) return; allBusy = true;
    const todo = (list || []).filter((e) => e && e.title && !BACKDROPS[e.title] && !tried[e.title] && ['TV Series', 'K-Drama', 'J-Drama', 'Anime'].indexOf(e.cat) >= 0).slice(0, 40);
    let got = 0;
    for (const e of todo) { await fill(e, () => { got++; }); await new Promise((r) => setTimeout(r, 450)); if (got && got % 4 === 0) done && done(); }
    allBusy = false; if (got) done && done();
  }
  return { search, enrich, use, fill, fillAll };
})();
/* ---- saving on this device ---- */
// Old or hand-edited data can hold a type the app doesn't know (e.g. "Series"); map it so the page still opens.
const OK_CATS = ['Novel', 'Manga', 'Anime', 'TV Series', 'K-Drama', 'J-Drama'];
function fixCat(c) { if (OK_CATS.includes(c)) return c; const l = String(c || '').toLowerCase(); if (l.includes('k-') || l.includes('korea')) return 'K-Drama'; if (l.includes('j-') || l.includes('japan')) return 'J-Drama'; if (l.includes('manga') || l.includes('comic')) return 'Manga'; if (l.includes('novel') || l.includes('book')) return 'Novel'; if (l.includes('anime')) return 'Anime'; return 'TV Series'; }
function fixCats(d) { ['entries', 'current', 'want'].forEach((k) => { if (Array.isArray(d[k])) d[k] = d[k].filter((e) => e && typeof e === 'object').map((e) => (e.cat === undefined || OK_CATS.includes(e.cat) ? e : Object.assign({}, e, { cat: fixCat(e.cat) }))); }); }
const STORE = (() => {
  const KEY = 'bookmarkd.v1';
  const KEEP = ['entries', 'likes', 'current', 'want', 'remind', 'recents', 'displayName', 'bgKey', 'seriesName', 'halfStars', 'defaultKind', 'motion', 'topPicks'];
  const pick = (s) => {
    const o = {}; KEEP.forEach((k) => { if (s[k] !== undefined) o[k] = s[k]; });
    const titles = new Set([].concat(s.entries || [], s.want || [], s.current || []).map((e) => e.title));
    o.info = {}; o.backdrops = {}; titles.forEach((t) => { if (INFO[t]) o.info[t] = INFO[t]; if (BACKDROPS[t]) o.backdrops[t] = BACKDROPS[t]; });
    return o;
  };
  const absorb = (d) => { Object.assign(INFO, d.info || {}); Object.assign(BACKDROPS, d.backdrops || {}); };
  let last = '', broken = false, seen = false;
  const PREV = 'bookmarkd.v1.prev';
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
  return {
    pick, absorb,
    // If the saved log can't be read, use the safety copy, and never save an empty log over a full one.
    load() {
      const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return undefined; } };
      let d = read(KEY);
      if (d === undefined) { broken = true; d = read(PREV) || null; }
      const has = (x) => x && Array.isArray(x.entries) && x.entries.length;
      if (!has(d)) { const p = read(PREV); if (has(p) && (d === null || broken)) d = p; }
      if (!d) return {};
      fixCats(d); absorb(d); const o = Object.assign({}, d); delete o.info; delete o.backdrops; return o;
    },
    save(s) {
      try {
        const n = (s.entries || []).length;
        if (n) seen = true;
        if (!n && broken && !seen) return;
        const o = pick(s); const str = JSON.stringify(o);
        if (str === last) return;
        localStorage.setItem(KEY, str); last = str; broken = false;
        if (n && str.length < 1500000) { try { localStorage.setItem(PREV, str); } catch (e) {} }
        if (typeof CLOUD !== 'undefined') CLOUD.queue(o);
      } catch (e) {}
    },
    wipe() { try { localStorage.removeItem(KEY); localStorage.removeItem(PREV); } catch (e) {} this.save = () => {}; }
  };
})();
function shrink(file) {
  return new Promise((res) => { const img = new Image(); img.onload = () => { const m = 600, r = Math.min(1, m / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.8)); }; img.onerror = () => res(''); img.src = URL.createObjectURL(file); });
}

// A cover that fails to load is hidden, so the coloured tile shows instead of a broken picture.
document.addEventListener('error', (e) => { const t = e.target; if (t && t.tagName === 'IMG') t.style.visibility = 'hidden'; }, true);
document.addEventListener('load', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && t.style.visibility === 'hidden') t.style.visibility = ''; }, true);

/* ---- online backup to a private GitHub repo. The key stays on this phone only. ---- */
const CLOUD = (() => {
  const K = 'bookmarkd.cloud', REPO = 'gleneith-gif/bookmarkd-backup', FILE = 'bookmarkd.json';
  const API = 'https://api.github.com/repos/' + REPO + '/contents/' + FILE;
  const get = () => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch (e) { return {}; } };
  const put = (c) => { try { localStorage.setItem(K, JSON.stringify(c)); } catch (e) {} if (window.APP) window.APP.setState({}); };
  const hdr = (tok) => ({ Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json' });
  const b64 = (str) => { const u = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
  const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), (ch) => ch.charCodeAt(0)));
  let timer = null, pending = null, busy = false;
  async function sha(tok) { const r = await fetch(API, { headers: hdr(tok), cache: 'no-store' }); if (r.status === 404) return null; if (!r.ok) throw r.status; return (await r.json()).sha; }
  async function send(data) {
    const c = get(); if (!c.token || !data || !(data.entries || []).length) return false;
    busy = true;
    try {
      const body = { message: 'Backup ' + new Date().toISOString(), content: b64(JSON.stringify({ app: 'bookmarkd', version: 1, saved: new Date().toISOString(), data }, null, 1)) };
      const s = await sha(c.token); if (s) body.sha = s;
      const r = await fetch(API, { method: 'PUT', headers: hdr(c.token), body: JSON.stringify(body) });
      if (!r.ok) throw r.status;
      put(Object.assign(get(), { last: Date.now(), count: data.entries.length, err: '' })); return true;
    } catch (e) { put(Object.assign(get(), { err: e === 401 || e === 403 ? 'The key stopped working. Paste a new one.' : 'Could not reach the backup. It will try again.' })); return false; }
    finally { busy = false; }
  }
  return {
    on: () => !!get().token,
    info: () => get(),
    queue(data) { if (!get().token) return; pending = data; clearTimeout(timer); timer = setTimeout(() => { const d = pending; pending = null; send(d); }, 8000); },
    now(data) { clearTimeout(timer); return send(data); },
    async connect(tok, data) {
      tok = (tok || '').trim(); if (!tok) return 'Paste the key first.';
      try { const r = await fetch('https://api.github.com/repos/' + REPO, { headers: hdr(tok) }); if (!r.ok) return 'That key can’t reach your backup. Check you picked bookmarkd-backup.'; }
      catch (e) { return 'Could not reach GitHub. Try again.'; }
      put({ token: tok }); await send(data); return '';
    },
    async pull() {
      const c = get(); if (!c.token) throw 'off';
      const r = await fetch(API, { headers: hdr(c.token), cache: 'no-store' }); if (!r.ok) throw r.status;
      const j = JSON.parse(unb64((await r.json()).content)); if (!j || j.app !== 'bookmarkd' || !j.data) throw 'bad';
      return j;
    },
    off() { try { localStorage.removeItem(K); } catch (e) {} if (window.APP) window.APP.setState({}); },
    link: 'https://github.com/settings/personal-access-tokens/new?name=Bookmark%27d+backup&description=Lets+Bookmark%27d+save+a+copy+of+your+log&target_name=gleneith-gif&expires_in=none&contents=write'
  };
})();

// Full-screen still viewer: tap a still in "From the show" to open it here (swipe between them, tap ✕ or swipe down to close).
(function () {
  if (typeof document === 'undefined') return;
  const css = document.createElement('style');
  css.textContent = '#bm-view{position:fixed;inset:0;z-index:300;background:rgba(8,10,14,.96);display:flex;flex-direction:column;justify-content:center;animation:bmvIn .25s ease-out}' +
    '@keyframes bmvIn{from{opacity:0}to{opacity:1}}' +
    '#bm-view .tr{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none}#bm-view .tr::-webkit-scrollbar{display:none}' +
    '#bm-view figure{flex:none;width:100vw;margin:0;scroll-snap-align:center;display:flex;flex-direction:column;gap:12px;align-items:center}' +
    '#bm-view img{display:block;width:100%;max-height:70vh;object-fit:contain}' +
    '#bm-view figcaption{padding:0 20px;color:#E9E4DA;font:600 15px Outfit,sans-serif;text-align:center}' +
    '#bm-view .x{position:absolute;top:calc(env(safe-area-inset-top) + 14px);right:16px;width:44px;height:44px;border:0;border-radius:99px;background:rgba(255,255,255,.14);color:#fff;font-size:18px;cursor:pointer}' +
    '#bm-view .n{position:absolute;bottom:calc(env(safe-area-inset-bottom) + 24px);left:0;right:0;text-align:center;color:#8A93A6;font:500 13px Outfit,sans-serif}';
  document.head.appendChild(css);
  let sy = null;
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-still]');
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const seen = {}; const all = Array.from(b.closest('section').querySelectorAll('[data-ref]')).concat(Array.from(b.closest('section').querySelectorAll('[data-still]'))).map((a) => ({ url: a.getAttribute('data-still') || a.getAttribute('data-ref'), cap: a.getAttribute('data-cap') || '', alt: a.getAttribute('aria-label') || '' })).filter((a) => a.url && !seen[a.url] && (seen[a.url] = 1));
    const at = Math.max(0, all.findIndex((a) => a.url === b.getAttribute('data-still')));
    const v = document.createElement('div'); v.id = 'bm-view'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', 'Pictures from the show');
    const tr = document.createElement('div'); tr.className = 'tr';
    all.forEach((a) => { const f = document.createElement('figure'); const im = document.createElement('img'); im.src = a.url; im.alt = a.alt; const c = document.createElement('figcaption'); c.textContent = a.cap; f.append(im, c); tr.appendChild(f); });
    const x = document.createElement('button'); x.className = 'x'; x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.textContent = '✕';
    const n = document.createElement('div'); n.className = 'n';
    const count = () => { n.textContent = (Math.round(tr.scrollLeft / innerWidth) + 1) + ' of ' + all.length; };
    const close = () => { v.remove(); document.removeEventListener('keydown', key); b.focus && b.focus(); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    x.onclick = close; tr.onscroll = count;
    v.addEventListener('touchstart', (e) => { sy = e.touches[0].clientY; }, { passive: true });
    v.addEventListener('touchend', (e) => { if (sy != null && e.changedTouches[0].clientY - sy > 90) close(); sy = null; });
    v.append(tr, x, n); document.body.appendChild(v); document.addEventListener('keydown', key);
    tr.scrollLeft = at * innerWidth; count(); x.focus();
  }, true);
})();


const CATS = {
  Novel: { kind: 'Novel', color: '#D63A35' },
  Manga: { kind: 'Manga', color: '#1E2341' },
  Anime: { kind: 'Anime', color: '#D63A35' },
  'TV Series': { kind: 'Series', color: '#1E2341' },
  'K-Drama': { kind: 'Series', color: '#D63A35' },
  'J-Drama': { kind: 'Series', color: '#1E2341' }
};
const NAVY = '#1E2341';
const SECTIONS = { Novel: { color: '#D63A35', subs: ['Novel'] }, Manga: { color: '#1E2341', subs: ['Manga'] }, Anime: { color: '#D63A35', subs: ['Anime'] }, Series: { color: '#1E2341', subs: ['TV Series', 'K-Drama', 'J-Drama'] } };
const SECTION_NAMES = ['Novel', 'Manga', 'Anime', 'Series'];
const TOP_SECS = ['Anime', 'Novel', 'Manga', 'Series'];
const READS = ['Novel', 'Manga'];
const ALL_CATS = ['Novel', 'Manga', 'Anime', 'TV Series', 'K-Drama', 'J-Drama'];
const COVERS = {
  aot: '/_blob/97643742e40a809ab31e9cbf52043a64', bear: '/_blob/9274c144265342723eee892990ff0151', berserk: '/_blob/8633653b1582abbf2ae505148075c8eb',
  breakingbad: '/_blob/32f8a092dcea54824f80dc90f196e460', crash: '/_blob/6a74790d763d627f0d58893214b4602d', diner: '/_blob/dc4bf9d211e9661b11324f733dd5f851',
  dune: '/_blob/d68984043cfa33b46d43b48a4eb4998c', firstlove: '/_blob/f321f680c17f1d0a4b3ba2f47a448cdc', frieren: '/_blob/13172d57e0e2539e619919bdf5e12cc4',
  hospital: '/_blob/00d166c0c1c2ff3dabee0d914f520a0c', jjk: '/_blob/c7465170222fd12262a27c5608cc4d14', norwegian: '/_blob/d67ffb4ab9d4d78b31402a7c7e5e6a3a',
  onepiece: '/_blob/e245928a82065fb7ed325e96fbcd442e', shogun: '/_blob/50a0626feddb8b1ac730197a30820dbc', spyfamily: '/_blob/9aab4d64bef6249ba825f15f5e7c42b5',
  squid: '/_blob/e1c49f1f039a43a14d3a006ddb042401', unnatural: '/_blob/c8602e77535ad35221db2451157a9c1b', vagabond: '/_blob/9f1a54300b9e6b43cb39173e42a30fcb',
  woo: '/_blob/2e1cebb33ba2f58d66097d47e54d1d68'
};
const RECENT0 = [];
const CATALOG = [];
const norm = (t) => (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const SAMPLE = [
  { id: 1, title: "Frieren: Beyond Journey's End", cat: 'Anime', status: 'waiting', rating: 5, date: '2026-12-14', note: 'Quiet, sad and perfect.', cover: COVERS.frieren },
  { id: 2, title: 'Vagabond', cat: 'Manga', rating: 5, date: '2026-12-11', note: 'The art alone is worth it.', cover: COVERS.vagabond },
  { id: 3, title: 'Extraordinary Attorney Woo', cat: 'K-Drama', status: 'finished', rating: 4.5, date: '2026-12-08', note: '', cover: COVERS.woo },
  { id: 4, title: 'Dune', cat: 'Novel', rating: 4.5, date: '2026-12-03', note: 'Took a while, then I could not stop.', cover: COVERS.dune },
  { id: 5, title: 'Shōgun', cat: 'TV Series', status: 'waiting', rating: 4, date: '2026-11-29', note: '', cover: COVERS.shogun },
  { id: 6, title: 'First Love Hatsukoi', cat: 'J-Drama', status: 'finished', rating: 4, date: '2026-11-24', note: 'Made me call my mum.', cover: COVERS.firstlove },
  { id: 7, title: 'One Piece', cat: 'Manga', rating: 4, date: '2026-11-19', note: '', cover: COVERS.onepiece },
  { id: 8, title: 'Norwegian Wood', cat: 'Novel', rating: 3.5, date: '2026-11-12', note: 'Beautiful, but a slow middle.', cover: COVERS.norwegian },
  { id: 9, title: 'Crash Landing on You', cat: 'K-Drama', status: 'finished', rating: 4.5, date: '2026-11-05', note: '', cover: COVERS.crash },
  { id: 10, title: 'Jujutsu Kaisen', cat: 'Anime', status: 'waiting', rating: 3.5, date: '2026-10-30', note: '', cover: COVERS.jjk },
  { id: 11, title: 'Breaking Bad', cat: 'TV Series', status: 'finished', rating: 5, date: '2026-10-22', note: 'Still the best ending.', cover: COVERS.breakingbad },
  { id: 12, title: 'Attack on Titan', cat: 'Anime', status: 'finished', rating: 4.5, date: '2026-10-15', note: '', cover: COVERS.aot },
  { id: 13, title: 'Berserk', cat: 'Manga', rating: 4.5, date: '2026-10-08', note: '', cover: COVERS.berserk },
  { id: 14, title: 'The Bear', cat: 'TV Series', status: 'waiting', rating: 4, date: '2026-09-30', note: '', cover: COVERS.bear },
  { id: 15, title: 'Spy x Family', cat: 'Anime', status: 'waiting', rating: 4, date: '2026-09-21', note: 'Anya carries it.', cover: COVERS.spyfamily }
];
const BACKDROPS = {};
const ICONS = {
  Home: 'M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5H15v-5.5h-6v5.5H5.5A1.5 1.5 0 0 1 4 19z',
  Novel: 'M4 5h5a3 3 0 0 1 3 3v11a2.5 2.5 0 0 0-2.5-2.5H4zM20 5h-5a3 3 0 0 0-3 3v11a2.5 2.5 0 0 1 2.5-2.5H20z',
  Manga: 'M4 5h16v11H11l-5 4v-4H4zM9 10h6',
  Anime: 'M12 3l2.2 6.2 6.3.8-4.8 4.2 1.4 6.3L12 17.3 6.9 20.5l1.4-6.3L3.5 10l6.3-.8z',
  'TV Series': 'M3 8h18v12H3zM8 3l4 4 4-4',
  'K-Drama': 'M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z',
  'J-Drama': 'M4 6h16M6 6v14M18 6v14M3 4h18M5 11h14',
  Series: 'M3 8h18v12H3zM8 3l4 4 4-4'
};
const WHEEL = ['Novel', 'Manga', 'Anime', 'TV Series', 'K-Drama', 'J-Drama'];
const MASCOT_LINES = ['Log something today?', 'Your top anime is looking strong.', 'Half stars count too!', 'Waiting for a new season? Me too.'];
const INFO = {
  "Frieren: Beyond Journey's End": { meta: '2023 · NTV · Japanese', by: 'Studio Madhouse', blurb: "After her party defeats the Demon King, the elf mage Frieren outlives her friends and sets out to understand the people she travelled with.", genres: ['Fantasy', 'Adventure'] },
  'Vagabond': { meta: '1998 · Manga · 37 volumes', by: 'By Takehiko Inoue', blurb: 'A retelling of the life of swordsman Miyamoto Musashi, from reckless young fighter to something close to a sage.', genres: ['Historical', 'Samurai'] },
  'Extraordinary Attorney Woo': { meta: '2022 · ENA · Korean', by: 'On ENA and Netflix', blurb: 'A brilliant rookie lawyer with autism takes on cases at a big Seoul law firm while learning to handle life outside the courtroom.', genres: ['Legal', 'Drama'] },
  'Dune': { meta: '1965 · Novel', by: 'By Frank Herbert', blurb: 'On the desert planet Arrakis, young Paul Atreides is pulled into a deadly fight over the spice the whole universe wants.', genres: ['Science fiction'] },
  'Shōgun': { meta: '2024 · FX · English, Japanese', by: 'On FX and Hulu', blurb: 'Japan, 1600. Lord Toranaga fights for his life against the Council of Regents while a stranded English sailor is drawn into his plans.', genres: ['Drama', 'History'] },
  'First Love Hatsukoi': { meta: '2022 · Netflix · Japanese', by: 'On Netflix', blurb: 'Two teenage sweethearts drift apart, then their lives cross again decades later.', genres: ['Romance', 'Drama'] },
  'One Piece': { meta: '1997 · Manga · 110+ volumes', by: 'By Eiichiro Oda', blurb: 'Monkey D. Luffy and his crew sail the Grand Line in search of the legendary treasure, the One Piece.', genres: ['Adventure', 'Comedy'] },
  'Norwegian Wood': { meta: '1987 · Novel', by: 'By Haruki Murakami', blurb: 'In late-1960s Tokyo, student Toru Watanabe is torn between two very different young women.', genres: ['Literary', 'Romance'] },
  'Crash Landing on You': { meta: '2019 · tvN · Korean', by: 'On tvN and Netflix', blurb: 'A South Korean heiress paraglides into North Korea by accident and is hidden by an army officer.', genres: ['Romance', 'Comedy'] },
  'Jujutsu Kaisen': { meta: '2020 · MBS · Japanese', by: 'Studio MAPPA', blurb: 'Yuji Itadori swallows a cursed finger to save his friends and joins a school for sorcerers who fight curses.', genres: ['Action', 'Supernatural'] },
  'Breaking Bad': { meta: '2008 · AMC · English', by: 'On AMC', blurb: 'A chemistry teacher with cancer starts cooking meth to provide for his family, and slowly becomes someone else.', genres: ['Crime', 'Drama'] },
  'Attack on Titan': { meta: '2013 · MBS · Japanese', by: 'Studios Wit and MAPPA', blurb: 'Humanity lives behind giant walls to hide from Titans, until the day a Titan breaks through.', genres: ['Action', 'Dark fantasy'] },
  'Berserk': { meta: '1989 · Manga · 42 volumes', by: 'By Kentaro Miura', blurb: 'The lone mercenary Guts fights through a brutal medieval world shaped by betrayal and demons.', genres: ['Dark fantasy'] },
  'The Bear': { meta: '2022 · FX · English', by: 'On FX and Hulu', blurb: "A top chef comes home to Chicago to run his late brother's chaotic sandwich shop.", genres: ['Drama', 'Comedy'] },
  'Spy x Family': { meta: '2022 · TV Tokyo · Japanese', by: 'Studios Wit and CloverWorks', blurb: 'A spy, an assassin and a mind-reading girl pretend to be a family, each hiding who they really are.', genres: ['Comedy', 'Action'] }
};
const TAGS0 = { 1: ['comfort', 'cried'], 3: ['comfort'], 2: ['slow burn'], 9: ['comfort', 'cried'], 11: ['tense'] };
const HISTORY0 = { 1: [{ date: '2024-03-03', rating: 4.5, note: 'Quiet, sad and perfect.' }] };
const STATUS = { finished: 'Finished', waiting: 'Waiting for next season' };
const WAITING_FILTER = 'Waiting for next season';
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const LONG_MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const fmtDate = (d) => { const p = (d || '').split('-'); return p.length === 3 ? Number(p[2]) + ' ' + MONTHS[Number(p[1]) - 1] : ''; };
const fmtLong = (d) => { const p = (d || '').split('-'); return p.length === 3 ? Number(p[2]) + ' ' + LONG_MONTHS[Number(p[1]) - 1] + ' ' + p[0] : ''; };
const starFill = (rating, i, size) => {
  const w = rating >= i + 1 ? 100 : rating >= i + 0.5 ? 50 : 0;
  return 'position: absolute; left: 0; top: 0; width: ' + w + '%; height: ' + size + 'px; overflow: hidden; pointer-events: none';
};
const pill = (on, color) => 'min-height: 40px; padding: 0 14px; border-radius: 99px; font-size: 14px; font-weight: 500; cursor: pointer; border: 1px solid ' + (on ? color : '#3D4470') + '; background: ' + (on ? color : 'transparent') + '; color: ' + (on ? '#FFF7EC' : '#DCD6C8');
const tile = (e, extra) => 'position: relative; overflow: hidden; border-radius: 8px; padding: 0; border: 0; cursor: pointer; display: block; background: ' + CATS[e.cat].color + '; ' + extra;
// Top 8: two spots per section. A spot holds a logged entry id, or {title, cat, cover} for a title not logged yet.
const TOP_KEYS = ['Anime', 'Novel', 'Manga', 'Series'].reduce((a, n) => a.concat([n + ':0', n + ':1']), []);
function topSpots(entries, picks, byRating) {
  const tp = picks && !Array.isArray(picks) ? picks : {};
  const out = {};
  ['Anime', 'Novel', 'Manga', 'Series'].forEach((n) => {
    const inSec = entries.filter((e) => (CATS[e.cat] || CATS['TV Series']).kind === n);
    const got = [0, 1].map((i) => { let v = tp[n + ':' + i]; if (v === undefined && i === 0) v = tp[n]; if (v === 'none') return 'none';
      if (v && typeof v === 'object' && v.title) { const hit = inSec.find((e) => e.title === v.title && e.cat === v.cat); return hit ? { e: hit, picked: true } : { ext: v, picked: true }; }
      const e = v ? inSec.find((x) => x.id === v) : null; return e ? { e, picked: true } : null; });
    const used = got.filter((g) => g && g.e).map((g) => g.e.id);
    got.forEach((g, i) => { if (g === 'none') got[i] = { none: true }; });
    const best = byRating(inSec).filter((e) => used.indexOf(e.id) < 0);
    [0, 1].forEach((i) => { if (!got[i]) { const e = best.shift(); got[i] = e ? { e, picked: false } : null; } out[n + ':' + i] = got[i] && got[i].none ? null : got[i]; });
  });
  return out;
}
const sectionOf = (cat) => (CATS[cat] || CATS['TV Series']).kind;
const SETTINGS_READY = true;
const BGS = { paper: ['Paper', '#F3EADB'], white: ['White', '#FFFFFF'], blush: ['Blush', '#F6E1DC'], mist: ['Mist', '#E4E6F0'], sand: ['Sand', '#EADFCB'] }; // Glen put Settings on hold (14:43); flip to true to bring the page back
const pad2 = (n) => String(n).padStart(2, '0');
const isoDay = (dt) => dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate());
const STACK_COLORS = { Novel: '#D63A35', Manga: '#2B3160', Anime: '#8E2C3A', Series: '#3E5A73' };

class Component extends DCLogic {
  constructor(props) {
    super(props);
    try { document.addEventListener('pointerdown', (ev) => { this._tap = [ev.clientX, ev.clientY]; }, true); } catch (err) {}
    this._rotate = setInterval(() => {
      const st = this.state;
      if (!st.screen && st.section === 'All' && !st.openId && !st.logOpen) this.setState({ lookTick: (st.lookTick || 0) + 1 });
      if (!st.screen && st.section === 'All' && !st.openId && !st.logOpen && !st.stripHold) this.setState({ stripIdx: ((st.stripIdx || 0) + 1) % 5 });
      if (!st.screen && st.section === 'All' && !st.openId && !st.logOpen && !st.goHold) this.setState({ goIdx: (st.goIdx || 0) + 1 });
      if (st.screen !== 'shelves' || st.stackHold || st.openId || st.logOpen) return;
      const k = SECTION_NAMES.indexOf(st.shelfFront);
      this.setState({ shelfFront: SECTION_NAMES[(k + 1) % SECTION_NAMES.length], stackTurn: (st.stackTurn || 0) + 1 });
    }, 3200);
    this._spin = 0 && setInterval(() => {
      if (this.state.openId || this.state.wheelHold) return;
      this.setState({ wheelIdx: (this.state.wheelIdx + 1) % WHEEL.length, wheelRot: this.state.wheelRot - 60 });
    }, 2600);
    this.state = { wheelIdx: 0, wheelRot: 0, wheelHold: false, entries: [], likes: {}, section: 'All', filter: 'All', openId: null, kind: 'Anime', sub: 'Anime', title: '', date: isoDay(new Date()), rating: 0, note: '', error: '', status: 'finished', cover: '', searched: false, results: [], bigText: false, look: 'editorial', searchOpen: false, query: '', calMonth: '', diaryView: 'cal', sortBy: 'recent', screen: '', logOpen: false, logStep: 'search', logQ: '', logCat: 'All', logManual: false, displayName: 'Glen', theme: 'light', defaultKind: 'Anime', halfStars: true, seriesName: '', dataNote: '', shelfFront: 'Anime', current: [], want: [], remind: {}, tagDraft: '' };
    Object.assign(this.state, STORE.load());
  }
  open(id) {
    const go = () => { this.setState({ openId: id, ftsSel: 0, ftsAll: false, blurbOpen: false }); try { window.scrollTo(0, 0); } catch (err) {} };
    let reduce = false;
    try { reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (err) {}
    if (this.state.motion !== false && !reduce && typeof document !== 'undefined' && document.startViewTransition) {
      try {
        const de = document.documentElement;
        if (this._tap) { de.style.setProperty('--vt-x', this._tap[0] + 'px'); de.style.setProperty('--vt-y', this._tap[1] + 'px'); }
        document.startViewTransition(() => new Promise((res) => { go(); setTimeout(res, 0); }));
        return;
      } catch (err) {}
    }
    go();
  }
  findPic() {
    const s = this.state, subs = SECTIONS[s.kind].subs, n = norm(s.title);
    if (!n) { this.setState({ picNote: 'Type the title first.' }); return; }
    this.setState({ picNote: 'Looking...' });
    LIVE.search(s.title, s.kind).then((list) => {
      const pool = list.filter((c) => subs.indexOf(c.cat) >= 0 && c.cover);
      const m = pool.find((c) => norm(c.title) === n) || pool[0];
      if (m) { LIVE.use(m); this.setState({ cover: m.cover, sub: m.cat, matchedPic: false, picNote: 'Picture found: ' + m.title }); }
      else this.setState({ picNote: 'No ' + s.kind.toLowerCase() + ' picture found. You can add your own below.' });
    }, () => this.setState({ picNote: 'Could not search right now. Try again.' }));
  }
  liveSearch(q) {
    clearTimeout(this._lt);
    const raw = q || '', qq = raw.trim();
    if (qq.length < 2) { if (this.state.live) this.setState({ live: null }); return; }
    const key = norm(raw);
    this.setState({ live: { q: key, items: this.state.live && this.state.live.q === key ? this.state.live.items : (this.state.live ? this.state.live.items : []), loading: true } });
    this._lt = setTimeout(() => {
      const part = (items) => { const st = this.state, now = st.logStep === 'edit' && st.logManual ? norm(st.title) : norm(st.logQ); if (now === key && items.length) this.setState({ live: { q: key, items, loading: true } }); };
      LIVE.search(qq, this.state.logCat || 'All', part).then((items) => {
        const st = this.state, now = st.logStep === 'edit' && st.logManual ? norm(st.title) : norm(st.logQ);
        if (now !== key) return;
        const patch = { live: { q: key, items, loading: false } };
        if (st.logStep === 'edit' && st.logManual && items[0] && (!st.cover || st.matchedPic) && st.noMatchFor !== key) Object.assign(patch, { cover: items[0].cover, kind: CATS[items[0].cat].kind, sub: items[0].cat, autoMatch: items[0].title, matchedPic: true });
        this.setState(patch);
      });
    }, 350);
  }
  afterPaint() { STORE.save(this.state); const st = this.state; if (st.openId) { const e = (st.entries || []).find((x) => x.id === st.openId); if (e) LIVE.fill(e, () => this.setState({ fillTick: (st.fillTick || 0) + 1 })); }
    if (st.logOpen && st.title && st.logStep !== 'search') LIVE.fill({ title: st.title, cat: st.sub }, () => this.setState({ fillTick: (this.state.fillTick || 0) + 1 }));
    if (!this._allFilled) { this._allFilled = 1; setTimeout(() => LIVE.fillAll(this.state.entries, () => this.setState({ fillTick: (this.state.fillTick || 0) + 1 })), 1500); } }
  refresh() {
    if (this.state.refreshing) return;
    this.setState({ refreshing: true, pull: 0 });
    setTimeout(() => this.setState({ refreshing: false, refreshed: true }), 1200);
    setTimeout(() => this.setState({ refreshed: false }), 2600);
  }
  renderVals() {
    const s = this.state;
    const entries = s.entries;
    const total = entries.length;
    const avg = total ? (entries.reduce((a, e) => a + e.rating, 0) / total).toFixed(1) : '0.0';
    const secCount = (n) => entries.filter((e) => sectionOf(e.cat) === n).length;
    const latest = entries.reduce((a, e) => (!a || e.date > a.date ? e : a), null);
    const month = latest ? latest.date.slice(0, 7) : '';
    const inMonth = entries.filter((e) => e.date.slice(0, 7) === month).length;
    const inSection = (e) => s.section === 'All' || sectionOf(e.cat) === s.section;
    const matches = (e, f) => inSection(e) && (f === 'All' || (f === WAITING_FILTER ? e.status === 'waiting' : f === 'FAV' ? !!(s.likes || {})[e.id] : f.charAt(0) === '#' ? (e.tags || []).indexOf(f.slice(1)) >= 0 : e.cat === f));
    const shownList = entries.filter((e) => matches(e, s.filter));
    const stamp = (e) => e.at || (e.id > 1e12 ? e.id : 0);
    const newer = (a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : stamp(b) - stamp(a));
    const byDate = entries.slice().sort(newer);
    const byAdded = entries.slice().sort((a, b) => stamp(b) - stamp(a) || newer(a, b));
    const byRating = (list) => list.slice().sort((a, b) => b.rating - a.rating || newer(a, b));
    const coverTile = (e, extra) => ({ cover: e.cover || '', noCover: !e.cover, title: e.title, label: 'Open ' + e.title, open: () => this.open(e.id), style: tile(e, extra) });

    // stacked section cards: the closed ones behind, the open one in front
    const sectionList = ['All'].concat(SECTION_NAMES);
    const colorOf = (n) => (n === 'All' ? NAVY : SECTIONS[n].color);
    const labelOf = (n) => (n === 'All' ? 'Everything' : n);
    const stack = sectionList.filter((n) => n !== s.section).map((n, i) => ({
      name: labelOf(n), count: n === 'All' ? total : secCount(n),
      pick: () => this.setState({ section: n, filter: 'All' }),
      style: 'display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; width: 100%; min-height: 96px; padding: 20px 22px 0; box-sizing: border-box; border: 0; border-radius: 24px 24px 0 0; text-align: left; cursor: pointer; color: #F6EFE3; background: ' + colorOf(n) + '; box-shadow: 0 -8px 18px rgba(20,22,40,0.14); margin-bottom: -28px; position: relative; z-index: ' + (i + 1)
    }));
    const openEntries = byRating(entries.filter(inSection));
    const best = openEntries[0];
    const openAvg = openEntries.length ? (openEntries.reduce((a, e) => a + e.rating, 0) / openEntries.length).toFixed(1) : '–';
    const front = {
      name: labelOf(s.section),
      tags: (s.section === 'All' ? SECTION_NAMES : SECTIONS[s.section].subs).map((t) => ({ label: t })),
      sub: best ? 'Top rated: ' + best.title + ' · average ' + openAvg + ' ★' : 'Nothing logged here yet',
      count: openEntries.length, unit: 'logged',
      covers: openEntries.slice(0, 4).map((e) => coverTile(e, 'aspect-ratio: 2 / 3; width: 100%; box-shadow: 0 4px 10px rgba(0,0,0,0.25)')),
      style: 'position: relative; z-index: 20; border-radius: 24px; padding: 24px; color: ' + (s.section === 'All' ? '#1B1D3A' : '#F6EFE3') + '; background: ' + (s.section === 'All' ? '#FFFFFF' : colorOf(s.section)) + '; box-shadow: 0 -10px 22px rgba(20,22,40,0.18); min-height: 250px; box-sizing: border-box; display: flex; flex-direction: column'
    };

    // top 4 dashboard
    const pool = s.section === 'All' ? entries : entries.filter((e) => SECTIONS[s.section].subs.indexOf(e.cat) >= 0);
    const topList = byRating(pool.slice());
    const top = [{
      name: s.section === 'All' ? 'Overall' : 'My ' + s.section, countText: 'from ' + pool.length + ' logged',
      dot: 'width: 12px; height: 12px; border-radius: 4px; background: #D63A35',
      slots: [0, 1, 2, 3].map((k) => {
        const e = topList[k];
        if (!e) return { filled: false, empty: true };
        return Object.assign(coverTile(e, 'aspect-ratio: 2 / 3; width: 100%; box-shadow: 0 8px 18px rgba(30,35,65,0.25)'), {
          filled: true, empty: false, rank: k + 1, title: e.title, cat: e.cat,
          catStyle: 'align-self: flex-start; padding: 3px 9px; border-radius: 99px; font-size: 11px; font-weight: 600; color: #FFF7EC; background: ' + CATS[e.cat].color,
          stars: e.rating + ' / 5 ★',
          label: 'Number ' + (k + 1) + ': ' + e.title + ', ' + e.rating + ' stars'
        });
      })
    }];

    // tabs inside the open section
    const tabCats = s.section === 'All' ? ALL_CATS : (SECTIONS[s.section].subs.length > 1 ? SECTIONS[s.section].subs : []);
    const tagSet = []; entries.filter(inSection).forEach((e) => (e.tags || []).forEach((t) => { if (tagSet.indexOf(t) < 0) tagSet.push(t); }));
    const tabNames = ['All'].concat(tabCats, READS.indexOf(s.section) >= 0 ? [] : [WAITING_FILTER], entries.some((e) => inSection(e) && (s.likes || {})[e.id]) ? ['FAV'] : [], tagSet.map((t) => '#' + t));

    // detail page
    const d = entries.find((e) => e.id === s.openId);
    const info = d ? (INFO[d.title] || { meta: d.cat, by: 'Your own entry', blurb: 'The real site fills in a description from Open Library, MyAnimeList or TVmaze.', genres: [] }) : null;
    const circ = 2 * Math.PI * 38;
    const dIdx = d ? Math.max(0, byDate.findIndex((e) => e.id === d.id)) : 0;
    // prev / next stay inside the section (and filter) the entry was opened from
    const navSec = s.section !== 'All' ? s.section : (s.screen === 'diary' && s.diaryCat && s.diaryCat !== 'All' ? s.diaryCat : null);
    let navList = navSec ? byDate.filter((e) => SECTIONS[navSec].subs.indexOf(e.cat) >= 0 && (s.section === 'All' || matches(e, s.filter))) : byDate;
    if (s.section !== 'All' && s.sortBy === 'rating') navList = byRating(navList);
    if (d && navList.indexOf(d) < 0) navList = byDate;
    const navIdx = d ? Math.max(0, navList.indexOf(d)) : 0;

    const formSubs = SECTIONS[s.kind].subs;
    return {
      detailOpen: !!d, listOpen: !d,
      wheel: (() => {
        const idx = s.wheelIdx || 0;
        const active = WHEEL[idx];
        const catCount = (c) => entries.filter((e) => e.cat === c).length;
        const ease = 'transition: transform 0.9s cubic-bezier(0.22, 1, 0.36, 1)';
        return {
          spin: 'transform-origin: 150px 150px; transform: rotate(' + s.wheelRot + 'deg); ' + ease,
          count: catCount(active), color: CATS[active].color,
          label: (catCount(active) === 1 ? 'thing in ' : 'in ') + active + (CATS[active].kind === 'Series' ? ' · Series' : ''),
          petals: WHEEL.map((c, i) => {
            const on = i === idx;
            const ang = i * 60;
            return {
              place: 'cursor: pointer; transform-origin: 150px 150px; transform: rotate(' + ang + 'deg)',
              color: CATS[c].color, fill: on ? CATS[c].color : 'rgba(246,239,227,0.0)',
              pathStyle: 'transition: fill 0.5s ease',
              ink: on ? '#F6EFE3' : CATS[c].color, icon: ICONS[c],
              count: catCount(c), name: c,
              pick: () => {
                let diff = ((i - idx) % 6 + 6) % 6; if (diff > 3) diff -= 6;
                this.setState({ wheelIdx: i, wheelRot: s.wheelRot - diff * 60, wheelHold: true });
              },
              iconSpin: 'cursor: pointer; transform-origin: 150px 56px; transform: rotate(' + (-(ang + s.wheelRot)) + 'deg); ' + ease
            };
          }),
          chips: WHEEL.map((c, i) => {
            const on = i === idx;
            return {
              name: c, count: catCount(c), pressed: on ? 'true' : 'false',
              style: 'min-height: 36px; padding: 0 12px; border-radius: 99px; font-size: 13px; font-weight: 600; cursor: pointer; border: 1.5px solid ' + CATS[c].color + '; background: ' + (on ? CATS[c].color : 'transparent') + '; color: ' + (on ? '#FFF7EC' : '#1E2341'),
              pick: () => {
                let diff = ((i - idx) % 6 + 6) % 6; if (diff > 3) diff -= 6;
                this.setState({ wheelIdx: i, wheelRot: s.wheelRot - diff * 60, wheelHold: true });
              }
            };
          })
        };
      })(),
      ...(() => {
        const go = (n) => () => {
          this.setState({ section: n === 'Home' ? 'All' : n, filter: 'All', openId: null });
          try {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } catch (err) {}
        };
        const tab = (n, side) => {
          const on = s.section === n;
          const watch = side === 'watch';
          const bg = on ? (watch ? '#F4B5A8' : '#D63A35') : 'transparent';
          const ink = on ? (watch ? '#1E2341' : '#FFF7EC') : (watch ? '#C9C3DE' : '#8A3522');
          return {
            name: n, pressed: on ? 'true' : 'false', icon: ICONS[n], ink,
            style: 'display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-width: 64px; min-height: 54px; padding: 0 8px; border: 0; border-radius: 99px; cursor: pointer; background: ' + bg,
            labelStyle: 'font-size: 12px; font-weight: 600; color: ' + ink,
            pick: go(n)
          };
        };
        const homeOn = s.section === 'All';
        return {
          watchTabs: ['Anime', 'Series'].map((n) => tab(n, 'watch')),
          readTabs: ['Novel', 'Manga'].map((n) => tab(n, 'read')),
          home: {
            pressed: homeOn ? 'true' : 'false', icon: ICONS.Home, ink: homeOn ? '#F6EFE3' : '#1E2341', pick: go('Home'),
            style: 'flex: none; width: 54px; height: 54px; margin-bottom: 3px; display: inline-flex; align-items: center; justify-content: center; border-radius: 99px; cursor: pointer; border: 1px solid rgba(255,255,255,0.7); box-shadow: 0 10px 26px rgba(30,35,65,0.22); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px); background: ' + (homeOn ? '#D63A35' : 'rgba(246,239,227,0.75)')
          }
        };
      })(),
      mascot: (() => { const n = s.poke || 0; const look = [[20, 41, 32, 44], [24, 35, 36, 37], [18, 44, 29, 47], [26, 40, 38, 42]][(n + (s.lookTick || 0)) % 4]; return { lx: look[0], ly: look[1], rx: look[2], ry: look[3], said: n ? MASCOT_LINES[(n - 1) % MASCOT_LINES.length] : '' }; })(),
      pokeMascot: () => this.setState({ poke: (s.poke || 0) + 1 }),
      closeDetail: () => this.setState({ openId: null }),
      toggleText: () => this.setState({ bigText: !s.bigText }),
      homeFromEntry: () => { this.setState({ section: 'All', filter: 'All', openId: null, screen: '', logOpen: false }); try { window.scrollTo({ top: 0 }); } catch (err) {} },
      d: d ? {
        title: d.title, cover: d.cover || '', noCover: !d.cover, coverAlt: 'Cover of ' + d.title,
        backdrop: BACKDROPS[d.title] ? BACKDROPS[d.title][0] : '', noBackdrop: !BACKDROPS[d.title], focus: BACKDROPS[d.title] ? BACKDROPS[d.title][1] : 'center',
        tint: 'position: absolute; inset: 0; overflow: hidden; background: ' + CATS[d.cat].color,
        bigWord: 'position: absolute; left: -10px; top: 10px; font-family: var(--head); font-weight: 700; font-size: 260px; line-height: 1; color: #1E2341; opacity: 0.18',
        initial: (d.title[0] || '').toUpperCase(),
        cat: d.cat, catStyle: 'padding: 5px 10px; border-radius: 99px; font-size: 12px; font-weight: 600; color: #FFF7EC; background: ' + CATS[d.cat].color,
        status: d.status ? STATUS[d.status] : '',
        statusStyle: 'padding: 5px 10px; border-radius: 99px; font-size: 12px; font-weight: 600; ' + (d.status === 'waiting' ? 'background: #EFE6D6; color: #1E2341' : 'background: rgba(246,239,227,0.2); color: #F6EFE3'),
        meta: info.meta, by: info.by, blurb: info.blurb, genres: info.genres.map((g) => ({ name: g })),
        capsLine: /^(By|On) /.test(info.by || '') ? [(info.meta || '').split(' · ')[0], /^By /.test(info.by) ? 'Written by' : 'On'].filter(Boolean).join(' · ') : (info.meta || ''),
        byName: (info.by || '').replace(/^(By|On) /, ''),
        secName: d.cat, genreLine: (info.genres || []).slice(0, 2).join(', '),
        ratingNum: d.rating ? String(d.rating) : '–', loggedLine: 'Logged ' + fmtDate(d.date),
        blurbOpen: s.blurbOpen ? 'true' : 'false', blurbLabel: s.blurbOpen ? 'Description. Tap to shorten' : 'Description. Tap to read more', blurbToggle: () => this.setState({ blurbOpen: !s.blurbOpen }),
        blurbBox: 'display: block; padding: 0; border: 0; background: transparent; text-align: left; cursor: pointer; font: inherit; font-size: 16px; line-height: 1.5; color: #C9CFDA; ' + (s.blurbOpen ? '' : 'max-height: 4.5em; overflow: hidden; -webkit-mask-image: linear-gradient(180deg, #000 55%, transparent 100%); mask-image: linear-gradient(180deg, #000 55%, transparent 100%)'),
        posterR: 'position: relative; flex: none; width: 124px; aspect-ratio: 2 / 3; border-radius: 6px; overflow: hidden; box-shadow: 0 0 0 1px rgba(255,255,255,0.14), 0 10px 24px rgba(0,0,0,0.45); background: ' + CATS[d.cat].color,
        pillStyle: 'display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 14px; border-radius: 99px; border: 1px solid #39414F; background: transparent; color: #E9E4DA; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer',
        smallCover: 'position: relative; flex: none; width: 104px; aspect-ratio: 2 / 3; border-radius: 12px; overflow: hidden; box-shadow: 0 8px 20px rgba(0,0,0,0.35); background: ' + CATS[d.cat].color,
        rating: d.rating, ratingLabel: 'My rating: ' + d.rating + ' out of 5',
        ringDash: (d.rating / 5) * circ + ' ' + circ,
        note: d.note, dateText: fmtLong(d.date),
        ratingText: 'my rating ' + d.rating + ' / 5',
        likedPressed: (s.likes || {})[d.id] ? 'true' : 'false', heartFill: (s.likes || {})[d.id] ? '#D63A35' : 'none', likeText: 'Favourite',
        likeStyle: 'display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-height: 64px; border: 0; border-radius: 16px; background: #FFFFFF; color: #1E2341; font-size: 13px; font-weight: 600; cursor: pointer',
        stars: [0, 1, 2, 3, 4].map((k) => ({ fill: d.rating >= k + 1 ? '#D63A35' : (d.rating >= k + 0.5 ? '#E99A96' : 'rgba(30,35,65,0.18)') })),
        waitPressed: d.status === 'waiting' ? 'true' : 'false',
        statusText: d.status === 'waiting' ? 'Waiting' : (d.status === 'finished' ? 'Finished' : 'Read'),
        statusLong: d.status ? STATUS[d.status] : 'Read',
        statusIcon: d.status === 'waiting' ? 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z' : 'M5 12.5l4.5 4.5L19 7.5',
        statusBtnStyle: 'display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-height: 64px; border: 0; border-radius: 16px; background: ' + (d.status === 'waiting' ? '#1E2341' : '#FFFFFF') + '; color: ' + (d.status === 'waiting' ? '#FFFFFF' : '#1E2341') + '; font-size: 13px; font-weight: 600; cursor: pointer',
        fade: 'position: absolute; inset: 0; background: ' + (BACKDROPS[d.title] ? 'linear-gradient(180deg, rgba(30,35,65,0.2) 0%, rgba(30,35,65,0.3) 40%, #1E2341 100%)' : 'linear-gradient(180deg, rgba(30,35,65,0) 55%, rgba(30,35,65,0.7) 80%, #1E2341 100%)'),
        position: (navIdx + 1) + ' / ' + navList.length,
        goPrev: () => { const e = navList[(navIdx - 1 + navList.length) % navList.length]; this.setState({ openId: e.id }); try { window.scrollTo({ top: 0 }); } catch (err) {} },
        goNext: () => { const e = navList[(navIdx + 1) % navList.length]; this.setState({ openId: e.id }); try { window.scrollTo({ top: 0 }); } catch (err) {} },
        blurbStyle: 'line-height: 1.6; color: #DCD6C8; font-size: ' + (s.bigText ? '18px' : '15px'),
        bigPressed: s.bigText ? 'true' : 'false',
        aaStyle: 'min-width: 56px; height: 48px; border: 0; border-radius: 99px; cursor: pointer; font-family: var(--head); font-size: 19px; color: ' + (s.bigText ? '#F6EFE3' : '#1E2341') + '; background: ' + (s.bigText ? '#D63A35' : 'transparent')
      } : { genres: [] },

      fx: (() => {
        const pull = s.pull || 0, on = pull > 0 || s.refreshing || s.refreshed;
        const atTop = () => { try { return (window.scrollY || 0) <= 0; } catch (err) { return true; } };
        return { motion: s.motion === false ? 'off' : 'on', refresh: s.refreshing ? 'on' : 'off', pullOn: !!on,
          pullText: s.refreshing ? 'Refreshing covers…' : s.refreshed ? 'Covers up to date' : pull > 64 ? 'Let go to refresh' : 'Pull to refresh',
          pullBox: 'display: flex; align-items: center; justify-content: center; gap: 10px; overflow: hidden; height: ' + (s.refreshing || s.refreshed ? 52 : Math.round(pull * 0.7)) + 'px; transition: height 0.2s ease',
          spin: 'display: inline-flex; ' + (s.refreshing ? 'animation: rpSpin 0.9s linear infinite' : 'transform: rotate(' + Math.round(pull * 3) + 'deg)'),
          tStart: (ev) => { this._py = atTop() && ev.touches && ev.touches[0] ? ev.touches[0].clientY : null; },
          tMove: (ev) => { if (this._py == null || !ev.touches || !ev.touches[0]) return; const dy = ev.touches[0].clientY - this._py; if (dy > 0 && atTop()) this.setState({ pull: Math.min(110, dy) }); else if ((s.pull || 0) > 0) this.setState({ pull: 0 }); },
          tEnd: () => { const p = this.state.pull || 0; this._py = null; if (p > 64) this.refresh(); else if (p) this.setState({ pull: 0 }); } };
      })(),
      theme: (() => {
        const grp = s.look === 'editorial' ? 'read' : d ? (READS.indexOf(sectionOf(d.cat)) >= 0 ? 'read' : 'watch') : (s.section === 'All' ? 'home' : (READS.indexOf(s.section) >= 0 ? 'read' : 'watch'));
        const V = {
          home: { bg: 'linear-gradient(180deg, #C4BEF7 0px, #D6D2FA 700px, #E9E7FC 1600px, #F1F0FD 100%)', bgsolid: '#EEEDFD', ink: '#1B1D3A', sub: '#3D4470', head: 'Inter, sans-serif', headw: '700', headls: '-0.03em', headcase: 'none', accent: '#5B45D6', btn: '#1B1D3A', btnink: '#FFFFFF', shelf: 'rgba(255,255,255,0.38)', card: '#FFFFFF', cardline: 'rgba(255,255,255,0.9)', logbg: '#1B1D3A', chip: 'rgba(20,22,40,0.08)', kicker: 'Part' },
          read: { bg: (BGS.paper || BGS.paper)[1], bgsolid: (BGS.paper || BGS.paper)[1], ink: '#1E2341', sub: '#5F6178', head: 'Outfit, sans-serif', headw: '500', headls: '0', headcase: 'none', accent: '#D63A35', btn: '#1E2341', btnink: '#F6EFE3', shelf: 'rgba(30,35,65,0.1)', card: '#F6EFE3', cardline: '#E0D5C0', logbg: '#1E2341', chip: 'rgba(30,35,65,0.1)', kicker: 'Chapter' },
          watch: { bg: '#12152B', bgsolid: '#12152B', ink: '#F3EEE4', sub: '#9EA2BD', head: 'Oswald, sans-serif', headw: '500', headls: '0.02em', headcase: 'uppercase', accent: '#F4B5A8', btn: '#F4B5A8', btnink: '#12152B', shelf: 'rgba(255,255,255,0.08)', card: '#F3EEE4', cardline: 'rgba(255,255,255,0.2)', logbg: '#1F2448', chip: 'rgba(255,255,255,0.12)', kicker: 'Reel' }
        }[grp];
        const vars = Object.keys(V).filter((k) => k !== 'bg' && k !== 'kicker').map((k) => '--' + k + ': ' + V[k]).join('; ');
        const sec = s.section;
        const hero = grp === 'watch' && !d ? byRating(pool).find((e) => BACKDROPS[e.title]) : null;
        const waiting = pool.filter((e) => e.status === 'waiting').length;
        const titles = { Novel: 'My novels', Manga: 'My manga', Anime: 'My anime', Series: 'My series' };
        return {
          home: grp === 'home', wheel: !d && s.section === 'All', read: grp === 'read', watch: grp === 'watch', kicker: V.kicker,
          root: vars + '; min-height: 100vh; background: ' + V.bg + '; color: var(--ink); font-family: Outfit, Inter, system-ui, sans-serif; font-size: 15px; line-height: 1.45',
          title: titles[sec] || 'My log of stories',
          sub: grp === 'read' ? (sec === 'All' ? 'Everything I watch & read' : pool.length + ' ' + ({ Novel: 'novels', Manga: 'manga', Anime: 'anime', Series: 'series' })[sec] + ' on my shelf, best rated ' + (topList[0] ? topList[0].title : 'none yet')) : pool.length + ' watched' + (waiting ? ' · ' + waiting + ' waiting for the next season' : ''),
          heroImg: hero ? BACKDROPS[hero.title][0] : '', heroFocus: hero ? BACKDROPS[hero.title][1] : 'center'
        };
      })(),
      looks: [['editorial', 'Editorial everywhere'], ['mixed', 'Own look per tab']].map(([k, name]) => {
        const on = (s.look || 'editorial') === k;
        return { name, pressed: on ? 'true' : 'false', pick: () => this.setState({ look: k }),
          style: 'min-height: 36px; padding: 0 14px; border: 0; border-radius: 99px; cursor: pointer; font-size: 13px; font-weight: 600; background: ' + (on ? 'var(--ink)' : 'transparent') + '; color: ' + (on ? 'var(--bgsolid)' : 'var(--sub)') };
      }),
      page: (() => {
        const sec = s.section;
        const home = sec === 'All';
        const num = SECTION_NAMES.indexOf(sec) + 1;
        const best = topList[0];
        const waiting = pool.filter((e) => e.status === 'waiting').length;
        const noun = { Novel: ['novel', 'novels'], Manga: ['manga', 'manga'], Anime: ['anime', 'anime'], Series: ['series', 'series'] }[sec] || ['', ''];
        const isRead = READS.indexOf(sec) >= 0;
        const intro = home ? '' : 'I have ' + (isRead ? 'read ' : 'watched ') + pool.length + ' ' + (pool.length === 1 ? noun[0] : noun[1]) + ' so far' + (best ? ', and the one I rated highest is ' + best.title + ' at ' + best.rating + ' out of 5' : '') + '.' + (waiting ? ' ' + waiting + (waiting === 1 ? ' is' : ' are') + ' waiting for the next season.' : '') + (sec === 'Series' ? ' This chapter holds TV series, K-dramas and J-dramas.' : '');
        return {
          home, section: !home, num, title: { Novel: 'My novels', Manga: 'My manga', Anime: 'My anime', Series: 'My series' }[sec] || '',
          label: isRead ? 'reading' : 'watching', intro,
          heroImg: '', light: 'My', bold: { Novel: 'Novels', Manga: 'Manga', Anime: 'Anime', Series: 'Series' }[sec] || '', countText: pool.length + ' logged',
          isNovel: sec === 'Novel', isManga: sec === 'Manga', isAnime: sec === 'Anime', isSeries: sec === 'Series',
          topKicker: home ? 'Best of everything' : 'Best of the chapter',
          topSub: home ? 'Best rated overall' : 'Best rated in this chapter'
        };
      })(),
      chapters: SECTION_NAMES.map((n, i) => ({
        num: 'Ch. ' + (i + 1), name: { Novel: 'My novels', Manga: 'My manga', Anime: 'My anime', Series: 'My series' }[n],
        count: entries.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0).length + ' logged',
        pick: () => { this.setState({ section: n, filter: 'All', openId: null }); try { window.scrollTo({ top: 0 }); } catch (err) {} }
      })),
      goHome: () => { this.setState({ section: 'All', filter: 'All', openId: null }); try { window.scrollTo({ top: 0 }); } catch (err) {} },
      searchOpen: !!s.searchOpen, searchPressed: s.searchOpen ? 'true' : 'false', query: s.query || '',
      toggleSearch: () => this.setState({ searchOpen: !s.searchOpen, query: '' }),
      setQuery: (ev) => this.setState({ query: ev.target.value }),
      ...(() => {
        const q = (s.query || '').trim().toLowerCase();
        const list = q ? byDate.filter((e) => e.title.toLowerCase().indexOf(q) >= 0) : [];
        return {
          foundText: q ? (list.length ? list.length + ' found' : 'Nothing logged with that title yet') : 'Type part of a title',
          found: list.slice(0, 8).map((e) => ({ title: e.title, cover: e.cover || '', meta: e.cat + ' · ' + e.rating + ' ★ · ' + fmtDate(e.date), open: () => { this.setState({ searchOpen: false, query: '' }); this.open(e.id); },
            thumb: 'flex: none; width: 42px; height: 60px; border-radius: 6px; overflow: hidden; background: ' + CATS[e.cat].color }))
        };
      })(),
      shelfCards: SECTION_NAMES.map((n) => ({
        name: { Novel: 'Novels', Manga: 'Manga', Anime: 'Anime', Series: 'Series' }[n],
        count: entries.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0).length + ' logged',
        isNovel: n === 'Novel', isManga: n === 'Manga', isAnime: n === 'Anime', isSeries: n === 'Series',
        pick: () => { this.setState({ section: n, filter: 'All', openId: null }); try { window.scrollTo({ top: 0 }); } catch (err) {} }
      })),
      pills: (tabNames.length > 1 ? tabNames : []).map((n) => {
        const on = s.filter === n;
        return { name: n === WAITING_FILTER ? 'Waiting' : n === 'FAV' ? '♥ Favourites' : n, count: entries.filter((e) => matches(e, n)).length, pressed: on ? 'true' : 'false', pick: () => this.setState({ filter: n }),
          style: 'min-height: 40px; padding: 0 16px; border-radius: 99px; cursor: pointer; font-size: 14px; font-weight: 500; border: 1.5px solid ' + (on ? '#1E2341' : 'rgba(30,35,65,0.18)') + '; background: ' + (on ? '#1E2341' : 'transparent') + '; color: ' + (on ? '#F3EADB' : '#1E2341') };
      }),
      navTabs: ['Home'].concat(SECTION_NAMES).map((n) => {
        const on = n === 'Home' ? s.section === 'All' : s.section === n;
        return { name: n, icon: ICONS[n], pressed: on ? 'true' : 'false', ink: on ? '#D63A35' : '#1E2341',
          labelStyle: 'font-size: 11px; font-weight: ' + (on ? '600' : '500') + '; color: ' + (on ? '#D63A35' : '#5F6178'),
          pick: () => { this.setState({ section: n === 'Home' ? 'All' : n, filter: 'All', openId: null }); try { window.scrollTo({ top: 0 }); } catch (err) {} } };
      }),
      ...(() => {
        const POSTER = (e) => 'display: block; width: 100%; aspect-ratio: 2 / 3; border-radius: 6px; overflow: hidden; box-shadow: 0 4px 12px rgba(30,35,65,0.22); background: ' + CATS[e.cat].color;
        const P = (e) => ({ cover: e.cover || '', noCover: !e.cover, title: e.title, rating: e.rating, label: e.title + ', ' + e.rating + ' stars', open: () => this.open(e.id), poster: POSTER(e) });
        const go = (fn) => () => { fn(); try { window.scrollTo({ top: 0 }); } catch (err) {} };
        // stats
        const year = (latest ? latest.date : '2026').slice(0, 4);
        const stats = [[entries.length, 'Logged'], [entries.filter((e) => e.date.slice(0, 4) === year).length, 'This year'], [avg, 'Average']].map(([num, label], i) => ({ num, label, style: 'display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 14px 4px;' + (i ? ' border-left: 1px solid rgba(30,35,65,0.14)' : '') }));
        const featE = byAdded.find((e) => BACKDROPS[e.title] || e.cover);
        const featured = featE ? { img: BACKDROPS[featE.title] ? BACKDROPS[featE.title][0] : featE.cover, focus: BACKDROPS[featE.title] ? BACKDROPS[featE.title][1] : '50% 22%', title: featE.title, sub: featE.cat + ' · ' + featE.rating + ' ★ · ' + fmtDate(featE.date), label: 'Open ' + featE.title, open: () => this.open(featE.id) } : { img: '' };
        // diary calendar
        const cm = s.calMonth || month || isoDay(new Date()).slice(0, 7);
        const y = Number(cm.slice(0, 4)), m = Number(cm.slice(5, 7));
        const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
        const monthEntries = byDate.filter((e) => e.date.slice(0, 7) === cm);
        const cells = [];
        for (let k = 0; k < lead; k++) cells.push({ has: false, empty: true, day: '', style: 'aspect-ratio: 2 / 3' });
        for (let dd = 1; dd <= daysIn; dd++) {
          const key = cm + '-' + String(dd).padStart(2, '0');
          const hits = monthEntries.filter((e) => e.date === key);
          if (hits.length) cells.push({ has: true, empty: false, day: dd, cover: hits[0].cover || '', label: dd + ' ' + LONG_MONTHS[m - 1] + ': ' + hits.map((h) => h.title).join(', '), open: () => this.open(hits[0].id), style: 'position: relative; display: block; aspect-ratio: 2 / 3; padding: 0; border: 0; border-radius: 4px; overflow: hidden; cursor: pointer; background: ' + CATS[hits[0].cat].color });
          else cells.push({ has: false, empty: true, day: dd, style: 'aspect-ratio: 2 / 3; border-radius: 4px; background: rgba(30,35,65,0.05); display: flex; align-items: flex-start; justify-content: flex-start; padding: 4px; box-sizing: border-box' });
        }
        const shift = (n) => () => { const t = new Date(Date.UTC(y, m - 1 + n, 1)); this.setState({ calMonth: t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0') }); };
        const segBtn = (on) => 'min-height: 32px; padding: 0 12px; border: 0; border-radius: 8px; cursor: pointer; font-size: 13px; font-weight: 600; background: ' + (on ? '#FFFFFF' : 'transparent') + '; color: #1E2341; box-shadow: ' + (on ? '0 1px 3px rgba(30,35,65,0.2)' : 'none');
        const cal = (s.diaryView || 'cal') === 'cal';
        const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        // sections
        const sec = s.section;
        const heroE = sec === 'All' ? null : (byRating(pool).find((e) => BACKDROPS[e.title]) || byRating(pool)[0]);
        const heroBack = heroE && BACKDROPS[heroE.title];
        const secAvg = pool.length ? (pool.reduce((a, e) => a + e.rating, 0) / pool.length).toFixed(1) : '0';
        const waitN = pool.filter((e) => e.status === 'waiting').length;
        const sorted = (s.sortBy === 'rating' ? byRating(shownList) : shownList.slice().sort(newer));
        const maxN = Math.max.apply(null, SECTION_NAMES.map((n) => entries.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0).length));
        const NAV = [['Home', 'Home', ICONS.Home], ['Shelves', 'Shelves', 'M4 5h4v14H4zM10 5h4v14h-4zM16 6l3.5-1 3 13.5-3.5 1z'], ['Log', 'Log', 'M12 5v14M5 12h14'], ['Diary', 'Diary', 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4'], ['Search', 'Search', 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20']];
        const scrollTo = (id) => { try { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'auto' }); } catch (err) {} };
        return {
          stats, featured,
          shelf: byDate.slice(0, 10).map(P),
          topFour: (() => { const sp = topSpots(entries, s.topPicks, byRating); const half = Math.floor(Date.now() / 7200000) % 2; return ['Anime', 'Novel', 'Manga', 'Series'].map((n) => sp[n + ':' + half] || sp[n + ':' + (1 - half)]).filter(Boolean).map((g) => g.e ? Object.assign(P(g.e), { hasRating: true, sub: '' }) : {
            cover: g.ext.cover || '', noCover: !g.ext.cover, title: g.ext.title, rating: '', hasRating: false, sub: 'Not logged', label: g.ext.title + ', not logged yet', poster: POSTER({ title: g.ext.title, cat: g.ext.cat, cover: g.ext.cover }),
            open: () => { const c = g.ext; const k = (CATS[c.cat] || CATS['TV Series']).kind; const nb = typeof document !== 'undefined' && document.querySelector('nav button[aria-label="Search or log"]'); if (nb) nb.click(); setTimeout(() => this.setState({ logStep: 'preview', logManual: false, title: c.title, cover: c.cover || '', kind: k, sub: c.cat, error: '' }), 0); } }); })(),
          topNote: 'Swaps every 2 hours',
          calTitle: LONG_MONTHS[m - 1] + ' ' + y, calCount: monthEntries.length + ' logged',
          calPrev: shift(-1), calNext: shift(1),
          weekdays: ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((n) => ({ n })), calCells: cells,
          diaryCal: cal, diaryList: !cal, calPressed: cal ? 'true' : 'false', listPressed: cal ? 'false' : 'true',
          calBtn: segBtn(cal), listBtn: segBtn(!cal),
          setCal: () => this.setState({ diaryView: 'cal' }), setList: () => this.setState({ diaryView: 'list' }),
          diaryRows: monthEntries.map((e) => ({ day: Number(e.date.slice(8, 10)), wd: WD[new Date(e.date + 'T00:00:00Z').getUTCDay()], cover: e.cover || '', title: e.title, rating: e.rating, meta: e.cat + (e.note ? ' · “' + e.note + '”' : ''), open: () => this.open(e.id), thumb: 'flex: none; width: 36px; height: 54px; border-radius: 4px; overflow: hidden; background: ' + CATS[e.cat].color })),
          diaryEmpty: monthEntries.length === 0,
          shelfRows: SECTION_NAMES.map((n) => {
            const list = byDate.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0);
            return { name: { Novel: 'Novels', Manga: 'Manga', Anime: 'Anime', Series: 'Series' }[n], count: list.length + ' logged' + (n === 'Series' ? ' · TV, K-drama, J-drama' : ''),
              bar: 'display: block; width: 120px; height: 4px; border-radius: 99px; background: rgba(30,35,65,0.1); overflow: hidden',
              fill: 'display: block; height: 100%; background: #D63A35; width: ' + Math.round((list.length / (maxN || 1)) * 100) + '%',
              covers: list.slice(0, 3).map((e, k) => ({ cover: e.cover || '', style: 'display: block; width: 38px; height: 57px; border-radius: 4px; overflow: hidden; box-shadow: 0 2px 6px rgba(30,35,65,0.25); margin-left: ' + (k ? '-14px' : '0') + '; background: ' + CATS[e.cat].color })),
              pick: go(() => this.setState({ section: n, filter: 'All', openId: null, searchOpen: false })) };
          }),
          grid: sorted.map(P), gridEmpty: sorted.length === 0, gridEmptyText: 'Nothing here yet',
          sorts: [['recent', 'Recent'], ['rating', 'Rating']].map(([k, name]) => ({ name, pressed: (s.sortBy || 'recent') === k ? 'true' : 'false', style: segBtn((s.sortBy || 'recent') === k), pick: () => this.setState({ sortBy: k }) })),
          pageHero: heroE ? { img: heroBack ? heroBack[0] : (heroE.cover || ''), style: heroBack ? 'position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: ' + heroBack[1] : 'position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 20%; filter: brightness(0.85)' } : { img: '', style: '' },
          secStat: pool.length + ' logged · average ' + secAvg + ' ★' + (waitN ? ' · ' + waitN + ' waiting' : ''),
          navTabs: NAV.map(([key, label, icon]) => {
            const on = key === 'Home' ? sec === 'All' && !s.searchOpen : key === 'Shelves' ? sec !== 'All' : key === 'Search' ? !!s.searchOpen : false;
            const isLog = key === 'Log';
            return { name: key === 'Log' ? 'Log something' : label, label: isLog ? '' : label, icon, pressed: on ? 'true' : 'false', ink: isLog ? '#FFFFFF' : (on ? '#D63A35' : '#1E2341'),
              style: isLog ? 'flex: none; width: 52px; height: 52px; border: 0; border-radius: 99px; background: #D63A35; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 6px 14px rgba(214,58,53,0.35)' : 'flex: 1 1 0; min-height: 52px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; border: 0; background: transparent; cursor: pointer',
              labelStyle: isLog ? 'display: none' : 'font-size: 11px; font-weight: ' + (on ? '600' : '500') + '; color: ' + (on ? '#D63A35' : '#5F6178'),
              pick: () => {
                if (key === 'Home') { this.setState({ section: 'All', filter: 'All', openId: null, searchOpen: false }); try { window.scrollTo({ top: 0 }); } catch (err) {} }
                else if (key === 'Search') { this.setState({ searchOpen: !s.searchOpen, query: '' }); try { window.scrollTo({ top: 0 }); } catch (err) {} }
                else if (key === 'Log') scrollTo('log');
                else if (key === 'Diary') { if (sec !== 'All') this.setState({ section: 'All', openId: null }); setTimeout(() => scrollTo('diary'), 30); }
                else { if (sec !== 'All') this.setState({ section: 'All', openId: null }); setTimeout(() => scrollTo('shelves'), 30); }
              } };
          }),
          toggleLike: () => { if (!d) return; const likes = Object.assign({}, s.likes || {}); likes[d.id] = !likes[d.id]; this.setState({ likes }); },
          toggleStatus: () => { if (!d || READS.indexOf(sectionOf(d.cat)) >= 0) return; this.setState({ entries: s.entries.map((e) => (e.id === d.id ? Object.assign({}, e, { status: e.status === 'waiting' ? 'finished' : 'waiting' }) : e)) }); }
        };
      })(),
      total, avg,
      splitText: secCount('Novel') + ' novels, ' + secCount('Manga') + ' manga, ' + secCount('Anime') + ' anime, ' + secCount('Series') + ' series',
      streakText: inMonth + ' logged in ' + (month ? LONG_MONTHS[Number(month.slice(5, 7)) - 1] : 'this month'),
      lastText: latest ? 'Last one: ' + latest.title + ', ' + fmtDate(latest.date) : 'Nothing logged yet',
      shelf: byDate.filter((e) => pool.indexOf(e) >= 0).slice(0, 10).map((e) => Object.assign(coverTile(e, ''), { rating: e.rating, cardBg: 'display: block; position: relative; padding: 18px 22px; border-radius: 26px; background: #EADFCB; background-image: radial-gradient(rgba(30,35,65,0.12) 1.2px, transparent 1.4px); background-size: 12px 12px', coverBox: 'display: block; aspect-ratio: 2 / 3; border-radius: 10px; overflow: hidden; box-shadow: 0 10px 20px rgba(30,35,65,0.3); background: ' + CATS[e.cat].color })),
      top, stack, front,
      diaryTitle: s.section === 'All' ? 'Everything I logged' : 'My ' + (s.section === 'Novel' ? 'novels' : s.section.toLowerCase()),
      tabs: (tabNames.length > 1 ? tabNames : []).map((n) => {
        const on = s.filter === n;
        return {
          name: n === WAITING_FILTER ? 'Waiting' : n, count: entries.filter((e) => matches(e, n)).length, pressed: on ? 'true' : 'false',
          style: 'flex: none; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0; border: 0; background: transparent; cursor: pointer; font-size: 17px; font-weight: ' + (on ? '600' : '500') + '; color: ' + (on ? 'var(--ink)' : 'var(--sub)'),
          badge: 'display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 22px; padding: 0 6px; box-sizing: border-box; border-radius: 99px; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; background: ' + (on ? 'var(--ink)' : 'var(--chip)') + '; color: ' + (on ? 'var(--bgsolid)' : 'var(--sub)'),
          pick: () => this.setState({ filter: n })
        };
      }),
      shown: shownList.map((e) => ({
        cover: e.cover || '', noCover: !e.cover,
        open: () => this.open(e.id), openLabel: 'Open ' + e.title,
        rating: e.rating, cardBg: 'display: block; position: relative; padding: 14px 16px; border-radius: 26px; background: #EADFCB; background-image: radial-gradient(rgba(30,35,65,0.12) 1.2px, transparent 1.4px); background-size: 12px 12px', coverBox: 'display: block; aspect-ratio: 2 / 3; border-radius: 10px; overflow: hidden; box-shadow: 0 10px 20px rgba(30,35,65,0.3); background: ' + CATS[e.cat].color,
        thumbStyle: 'flex: none; width: 48px; height: 70px; border-radius: 6px; overflow: hidden; box-shadow: 0 4px 10px rgba(30,35,65,0.22); background: ' + CATS[e.cat].color,
        metaLine: fmtDate(e.date) + (SECTIONS[s.section] && SECTIONS[s.section].subs.length > 1 ? ' · ' + e.cat : '') + (e.status === 'waiting' ? ' · waiting for next season' : ''),
        status: e.status ? STATUS[e.status] : '',
        statusStyle: 'position: absolute; left: 10px; top: 10px; font-size: 11px; font-weight: 600; padding: 4px 8px; border-radius: 99px; ' + (e.status === 'waiting' ? 'background: #D63A35; color: #FFF7EC' : 'background: #1E2341; color: #F6EFE3'),
        title: e.title, cat: e.cat, note: e.note, dateText: fmtDate(e.date),
        ratingLabel: e.rating + ' out of 5 stars',
        coverStyle: 'position: relative; aspect-ratio: 3 / 4; background: ' + CATS[e.cat].color,
        stars: [0, 1, 2, 3, 4].map((k) => ({ fillStyle: starFill(e.rating, k, 15) }))
      })),

      kinds: SECTION_NAMES.map((k) => {
        const on = s.kind === k;
        return {
          label: k, pressed: on ? 'true' : 'false',
          style: 'min-height: 44px; border: 0; border-radius: 11px; font-size: 14px; font-weight: 600; cursor: pointer; background: ' + (on ? '#EFE6D6' : 'transparent') + '; color: ' + (on ? '#1E2341' : '#B9BDD6'),
          pick: () => this.setState({ kind: k, sub: SECTIONS[k].subs[0], searched: false, results: [], cover: '' })
        };
      }),
      hasSubs: formSubs.length > 1,
      subs: formSubs.map((n) => ({ name: n, pressed: s.sub === n ? 'true' : 'false', style: pill(s.sub === n, CATS[n].color), pick: () => this.setState({ sub: n }) })),
      isShow: READS.indexOf(s.kind) < 0,
      statuses: ['finished', 'waiting'].map((k) => {
        const on = s.status === k;
        return {
          label: STATUS[k], pressed: on ? 'true' : 'false',
          style: 'min-height: 44px; padding: 0 8px; border: 0; border-radius: 11px; font-size: 13px; font-weight: 600; line-height: 1.2; cursor: pointer; background: ' + (on ? '#EFE6D6' : 'transparent') + '; color: ' + (on ? '#1E2341' : '#B9BDD6'),
          pick: () => this.setState({ status: k })
        };
      }),
      title: s.title, date: s.date, note: s.note, error: s.error,
      titleHint: s.kind === 'Novel' ? 'e.g. Norwegian Wood' : s.kind === 'Manga' ? 'e.g. Berserk' : s.kind === 'Anime' ? 'e.g. Spy x Family' : 'e.g. Squid Game',
      setTitle: (e) => this.setState({ title: e.target.value, error: '' }),
      findCover: () => {
        const q = norm(s.title);
        const pool = CATALOG.filter((c) => CATS[c.cat].kind === s.kind);
        const hits = q ? pool.filter((c) => norm(c.title).indexOf(q) >= 0 || q.split(' ').every((w) => norm(c.title).indexOf(w) >= 0)) : pool;
        this.setState({ searched: true, results: hits.length ? hits : pool, error: '', searchQuery: q, searchMiss: !!q && !hits.length });
      },
      searched: s.searched,
      searchNote: s.searchMiss ? 'No match for that title in the preview list. Some you can try:' : (s.searchQuery ? 'Tap the right cover:' : 'Type a title, or tap one of these:'),
      results: (s.results || []).slice(0, 8).map((c) => {
        const on = s.cover === c.cover;
        return {
          title: c.title, cover: c.cover, label: 'Use the cover for ' + c.title, pressed: on ? 'true' : 'false',
          style: 'padding: 4px; border-radius: 9px; cursor: pointer; text-align: left; min-width: 0; background: ' + (on ? '#2A3052' : 'transparent') + '; border: 2px solid ' + (on ? '#F2B84B' : 'transparent'),
          pick: () => this.setState({ cover: c.cover, title: c.title, sub: c.cat, error: '' })
        };
      }),
      coverHint: s.cover ? 'Cover picked. Or use your own picture:' : 'Use Find cover, or paste, drop or choose your own picture. No match? You get a colour cover.',
      setDate: (e) => this.setState({ date: e.target.value }),
      setNote: (e) => this.setState({ note: e.target.value }),
      ratingText: s.rating ? s.rating + ' / 5' : 'tap a star',
      formStars: [0, 1, 2, 3, 4].map((i) => ({
        fillStyle: starFill(s.rating, i, 30),
        left: () => this.setState({ rating: i + 0.5 }), right: () => this.setState({ rating: i + 1 }),
        leftLabel: 'Rate ' + (i + 0.5) + ' stars', rightLabel: 'Rate ' + (i + 1) + ' stars'
      })),
      previewCover: 'width: 44px; height: 64px; flex: none; border-radius: 6px; display: flex; align-items: center; justify-content: center; background: ' + CATS[s.sub].color,
      coverUrl: s.cover, noCover: !s.cover,
      pickCover: (ev) => { const f = ev.target.files && ev.target.files[0]; if (f) shrink(f).then((u) => this.setState({ cover: u, autoMatch: '', matchedPic: false })); },
      pasteCover: (ev) => { const it = Array.from((ev.clipboardData && ev.clipboardData.items) || []).find((x) => x.type.indexOf('image') === 0); if (it) { ev.preventDefault(); this.setState({ cover: URL.createObjectURL(it.getAsFile()) }); } },
      dropCover: (ev) => { ev.preventDefault(); const f = ev.dataTransfer && ev.dataTransfer.files[0]; if (f && f.type.indexOf('image') === 0) this.setState({ cover: URL.createObjectURL(f) }); },
      dragOver: (ev) => ev.preventDefault(),
      previewInitial: (s.title.trim()[0] || '?').toUpperCase(),
      add: () => {
        if (!s.title.trim()) { this.setState({ error: 'Give it a title first.' }); return; }
        if (!s.rating) { this.setState({ error: 'Pick a rating (half stars work too).' }); return; }
        const e = { id: Date.now(), at: Date.now(), title: s.title.trim(), cat: s.sub, status: READS.indexOf(s.kind) < 0 ? s.status : undefined, rating: s.rating, date: s.date, note: s.note.trim(), cover: s.cover };
        this.setState({ entries: [e].concat(entries), title: '', note: '', rating: 0, error: '', section: 'All', filter: 'All', cover: '', searched: false, results: [] });
      },
      ...(() => {
        const settingsOn = s.screen === 'settings';
        const shelvesOn = s.screen === 'shelves';
        const diaryOn = s.screen === 'diary';
        const ideasOn = s.screen === 'ideas';
        const wantOn = s.screen === 'want';
        const pageOn = settingsOn || shelvesOn || diaryOn || ideasOn || wantOn || s.screen === 'year';
        const seriesName = (s.seriesName || '').trim() || 'Series';
        const secLabel = (n) => (n === 'Series' ? seriesName : n);
        const chip = (on) => 'min-height: 40px; padding: 0 14px; border-radius: 99px; font-size: 14px; font-weight: 600; cursor: pointer; border: 1.5px solid ' + (on ? '#1E2341' : 'rgba(30,35,65,0.18)') + '; background: ' + (on ? '#1E2341' : '#FFFFFF') + '; color: ' + (on ? '#FFFFFF' : '#1E2341');
        const seg = (on) => 'min-height: 38px; padding: 0 14px; border: 0; border-radius: 8px; cursor: pointer; font-size: 14px; font-weight: 600; background: ' + (on ? '#FFFFFF' : 'transparent') + '; color: #1E2341; box-shadow: ' + (on ? '0 1px 3px rgba(30,35,65,0.2)' : 'none');
        const toTop = () => { try { window.scrollTo(0, 0); } catch (err) {} };
        const jump = (id) => setTimeout(() => { try { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'auto' }); } catch (err) {} }, 30);
        const half = s.halfStars !== false;
        const now = new Date();
        const TODAY = isoDay(now);
        const YESTERDAY = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
        const startLog = (kind) => ({ editOf: null, picNote: '', logAgainOf: null, fromCurrent: null, fromWant: null, logOpen: true, logStep: 'search', logQ: '', logCat: 'All', logManual: false, title: '', cover: '', rating: 0, note: '', error: '', status: 'finished', date: TODAY, kind: kind, sub: SECTIONS[kind].subs[0], openId: null });
        const openLog = () => { this.setState(startLog(s.defaultKind || 'Anime')); toTop(); };
        const q = norm(s.logQ);
        const inCat = (cat) => !s.logCat || s.logCat === 'All' || CATS[cat].kind === s.logCat;
        const hit = (t) => !q || norm(t).indexOf(q) >= 0 || q.split(' ').every((w) => norm(t).indexOf(w) >= 0);
        const logged = (t, cat) => entries.some((e) => norm(e.title) === norm(t) && (!cat || e.cat === cat));
        const mine = q ? byDate.filter((e) => inCat(e.cat) && hit(e.title)) : [];
        const fresh = (s.live && s.live.q === norm(s.logQ) ? s.live.items : []).filter((c) => CATS[c.cat] && inCat(c.cat) && !logged(c.title, c.cat)).slice(0, 14);
        const editing = !!s.logOpen && s.logStep === 'edit';
        const hit2 = (t, r) => norm(t).indexOf(norm(r)) >= 0;
        const topMine = (() => { if (!q) return false; const m = mine.find((e) => e.cover), f = fresh[0]; return !!m && (!f || norm(m.title).indexOf(q) === 0 || norm(f.title).indexOf(q) !== 0); })();
        const topPick = (() => { if (!q) return null; const o = topMine ? mine.find((e) => e.cover) : fresh[0]; return o && o.cover ? o : null; })();
        const matchOf = (t) => { const n = norm(t); if (n.length < 3 || n === s.noMatchFor) return null;
          return CATALOG.find((c) => norm(c.title).indexOf(n) === 0) || CATALOG.find((c) => norm(c.title).indexOf(n) >= 0) || entries.find((e) => e.cover && norm(e.title).indexOf(n) >= 0) || null; };
        const remember = () => { const r = (s.logQ || '').trim(); if (!r) return; const list = [r].concat((s.recents || RECENT0).filter((x) => norm(x) !== norm(r))).slice(0, 8); this.setState({ recents: list }); };
        const badgeS = (mine) => 'flex: none; padding: 3px 9px; border-radius: 99px; font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; gap: 3px; ' + (mine ? 'background: #D63A35; color: #FFFFFF' : 'background: rgba(30,35,65,0.08); color: #5F6178');
        const isShow = READS.indexOf(s.kind) < 0;
        const sub = CATS[s.sub] ? s.sub : SECTIONS[s.kind].subs[0];
        const typeLabel = s.kind === 'Series' ? sub : s.kind;
        const first = entries.reduce((a, e) => (!a || e.date < a ? e.date : a), '');
        const name = s.displayName == null ? 'Glen' : s.displayName;
        // calendar dropdowns
        const cm = s.calMonth || month || TODAY.slice(0, 7);
        const cy = Number(cm.slice(0, 4)), cmo = Number(cm.slice(5, 7));
        const years = entries.map((e) => Number(e.date.slice(0, 4))).concat([now.getFullYear(), cy]);
        const y0 = Math.min.apply(null, years), y1 = Math.max.apply(null, years);
        const yearList = []; for (let yy = y1; yy >= y0; yy--) yearList.push(yy);
        // shelf stack
        const frontCat = SECTION_NAMES.indexOf(s.shelfFront) >= 0 ? s.shelfFront : 'Anime';
        const openCat = (sec) => () => { this.setState({ section: sec, filter: 'All', openId: null, screen: '', stackHold: true }); toTop(); };
        const cardOf = (cat, isFront, i) => {
          const list = byRating(entries.filter((e) => SECTIONS[cat].subs.indexOf(e.cat) >= 0));
          const withBack = list.find((e) => BACKDROPS[e.title]);
          const img = withBack ? BACKDROPS[withBack.title][0] : (list[0] && list[0].cover) || '';
          const focus = withBack ? BACKDROPS[withBack.title][1] : '50% 30%';
          const color = STACK_COLORS[cat];
          const avgC = list.length ? (list.reduce((a, e) => a + e.rating, 0) / list.length).toFixed(1) : '0';
          return {
            back: !isFront, front: isFront, name: secLabel(cat), count: list.length + ' logged', num: list.length,
            sub: !list.length ? 'Nothing logged yet' : cat === 'Series' ? SECTIONS.Series.subs.map((n) => list.filter((e) => e.cat === n).length + ' ' + (n === 'TV Series' ? 'TV' : n)).join(' · ') + ' · average ' + avgC + ' ★' : 'average ' + avgC + ' ★' + (list.some((e) => e.status === 'waiting') ? ' · ' + list.filter((e) => e.status === 'waiting').length + ' waiting' : ''),
            label: 'Show ' + secLabel(cat) + ', ' + list.length + ' logged',
            img, imgStyle: 'position: absolute; inset: ' + (withBack ? '0' : '-30px') + '; width: ' + (withBack ? '100%' : 'calc(100% + 60px)') + '; height: ' + (withBack ? '100%' : 'calc(100% + 60px)') + '; object-fit: cover; object-position: ' + (withBack ? focus : '50% 22%') + '',
            tint: 'position: absolute; inset: 0; background: linear-gradient(180deg, ' + color + 'E0 0%, ' + color + '8C 55%, ' + color + 'D0 100%)',
            style: 'position: relative; display: block; width: 100%; overflow: hidden; border: 0; padding: 0; text-align: left; color: #FFFFFF; border-radius: 22px; background: ' + color + '; box-shadow: 0 -6px 18px rgba(30,35,65,0.22); ' + (isFront ? 'min-height: 300px; animation: ' + ((s.stackTurn || 0) % 2 ? 'rpRiseA' : 'rpRiseB') + ' 0.5s cubic-bezier(0.22, 1, 0.36, 1)' : 'height: 120px; margin-bottom: -56px; cursor: pointer; display: flex; flex-direction: column; justify-content: flex-start; align-items: stretch; font-family: inherit'),
            pick: () => this.setState({ shelfFront: cat, stackHold: true, stackTurn: (s.stackTurn || 0) + 1 }),
            open: openCat(cat),
            covers: list.slice(0, 4).map((e) => ({ cover: e.cover || '', label: 'Open ' + e.title, open: () => this.open(e.id) }))
          };
        };
        const fi = SECTION_NAMES.indexOf(frontCat);
        const stackCards = [3, 2, 1].map((d) => SECTION_NAMES[(fi + d) % 4]).map((c, i) => cardOf(c, false, i)).concat([cardOf(frontCat, true, 3)]);
        const NAV2 = [['Home', 'Home', ICONS.Home], ['Log', 'Search or log', 'M12 5v14M5 12h14'], ['Diary', 'Diary', 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4']];
        return {
          settingsHeld: settingsOn && !SETTINGS_READY, settingsReady: settingsOn && SETTINGS_READY,
          homeOn: !pageOn && s.section === 'All', sectionOn: !pageOn && s.section !== 'All', settingsOn, shelvesOn, diaryOn, ideasOn, wantOn, openIdeas: () => { this.setState({ screen: 'ideas', openId: null }); toTop(); },
          goHome: () => { this.setState({ section: 'All', filter: 'All', openId: null, screen: '' }); toTop(); },
          detailOpen: !!d, listOpen: !d && !s.logOpen, logScreen: !d && !!s.logOpen, logNav: !d && !!s.logOpen && s.logStep === 'search',
          secTitle: { Novel: 'Novels', Manga: 'Manga', Anime: 'Anime', Series: seriesName }[s.section] || '',
          openLog, stackCards,
          ...(() => {
            const starsOf = (r) => '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '');
            const PST = (e) => 'position: relative; display: block; width: 100%; aspect-ratio: 2 / 3; border-radius: 6px; overflow: hidden; box-shadow: 0 4px 12px rgba(30,35,65,0.2); background: ' + CATS[e.cat].color;
            const tileOf = (e) => ({ cover: e.cover || '', noCover: !e.cover, title: e.title, poster: PST(e), stars: starsOf(e.rating), label: e.title + ', ' + e.rating + ' stars', open: () => this.open(e.id) });
            const likes = s.likes || {};
            const favs = byAdded.filter((e) => likes[e.id]);
            const thisYear = String(now.getFullYear());
            const steps = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
            const counts = steps.map((v) => entries.filter((e) => e.rating === v).length);
            const cMax = Math.max.apply(null, counts.concat([1]));
            const ci = counts.indexOf(Math.max.apply(null, counts));
            const goShelf = (f) => () => { this.setState({ screen: 'shelves', shelfF: f, section: 'All', filter: 'All', openId: null, logOpen: false }); toTop(); };
            const goDiary = (v) => () => { this.setState(Object.assign({ screen: 'diary', section: 'All', filter: 'All', openId: null, logOpen: false }, v ? { diaryView: v } : {})); toTop(); };
            const prof = {
              name: (s.displayName == null ? 'Glen' : s.displayName) || 'Bookmark\u2019d',
              stats: [[total, 'logged'], [entries.filter((e) => e.date.slice(0, 4) === thisYear).length, 'this year'], [avg + ' ★', 'average']].map(([n, label]) => ({ n, label })),
              hasFav: favs.length > 0, noFav: !favs.length, fav: favs.slice(0, 4).map(tileOf), seeFav: goShelf('fav'),
              hasRecent: total > 0, noRecent: !total, recent: byAdded.slice(0, 4).map(tileOf), more: goDiary('list'), openDiary: goDiary(''),
              rated: total + ' rated',
              bars: counts.map((n, k) => ({ label: steps[k] + ' stars: ' + n + (n === 1 ? ' title' : ' titles'), pressed: s.rateSel === steps[k] ? 'true' : 'false', pick: () => this.setState({ rateSel: s.rateSel === steps[k] ? null : steps[k] }), style: 'display: block; width: 100%; border-radius: 3px 3px 0 0; background: ' + (n ? (s.rateSel == null || s.rateSel === steps[k] ? '#D63A35' : 'rgba(214,58,53,0.35)') : 'rgba(30,35,65,0.1)') + '; height: ' + (n ? Math.max(6, Math.round(n / cMax * 100)) : 4) + '%' })),
              barsLabel: steps.map((v, k) => counts[k] + ' rated ' + v).filter((x) => x[0] !== '0').join(', ') || 'No ratings yet',
              picked: s.rateSel != null, pickNone: s.rateSel != null && !entries.some((e) => e.rating === s.rateSel),
              pickTitle: s.rateSel != null ? starsOf(s.rateSel) + '  ' + s.rateSel + ' stars' : '',
              pickCount: (() => { const n = entries.filter((e) => e.rating === s.rateSel).length; return n + (n === 1 ? ' title' : ' titles'); })(),
              closePick: () => this.setState({ rateSel: null }),
              pickList: byDate.filter((e) => e.rating === s.rateSel).map((e) => ({ title: e.title, cover: e.cover || '', sub: e.cat + ' · ' + fmtDate(e.date), open: () => this.open(e.id),
                thumb: 'flex: none; width: 32px; height: 48px; border-radius: 6px; overflow: hidden; background: ' + CATS[e.cat].color })),
              common: total ? 'Most often ' + steps[ci] + ' ★' : '', avgText: 'Average ' + avg + ' ★'
            };
            const tabOn = (k) => k === 'home' ? !pageOn && s.section === 'All' : s.screen === k;
            const topTabs = [['home', 'Home'], ['diary', 'Diary'], ['shelves', 'Shelves'], ['want', 'Want to']].map(([k, n]) => { const on = tabOn(k);
              return { name: n, sel: on ? 'true' : 'false',
                pick: () => { const dir = Math.sign(['home', 'diary', 'shelves', 'want'].indexOf(k) - ['home', 'diary', 'shelves', 'want'].findIndex(tabOn)); this.setState({ screen: k === 'home' ? '' : k, section: 'All', filter: 'All', openId: null, logOpen: false }); toTop();
                  if (dir && !matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(() => { let el = document.querySelector('[role=tablist]'); el = el && el.closest('header'); while ((el = el && el.nextElementSibling)) { if (el.matches('nav[aria-label=Main]') || el.querySelector('nav[aria-label=Main]')) continue; el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' }); } const hero = document.querySelector('.lb-hero'); if (hero) hero.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360, easing: 'ease-out' }); }, 0); },
                style: 'min-height: 38px; padding: 0 4px; border: 0; border-radius: 10px; font-family: inherit; font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap; background: transparent; color: ' + (on ? '#FFFFFF' : '#5F6178') }; });
            const tabI = ['home', 'diary', 'shelves', 'want'].findIndex(tabOn);
            const tabRib = 'translate: calc(' + Math.max(tabI, 0) + ' * 100%) 0; opacity: ' + (tabI < 0 ? 0 : 1);
            const sf = ['all', 'fav', 'wait'].indexOf(s.shelfF) >= 0 ? s.shelfF : 'all';
            const sList = byDate.filter((e) => sf === 'all' || (sf === 'fav' ? likes[e.id] : e.status === 'waiting'));
            const shv = {
              cards: SECTION_NAMES.map((n) => { const L = byRating(entries.filter((e) => sectionOf(e.cat) === n)); const ctop = L.find((e) => e.cover);
                return { name: secLabel(n), open: openCat(n), img: ctop ? ctop.cover : '', sub: L.length + ' logged' + (L.length ? ' · ' + (L.reduce((a, e) => a + e.rating, 0) / L.length).toFixed(1) + ' ★' : ''),
                  style: 'position: relative; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; gap: 2px; min-height: 92px; padding: 14px; border: 0; border-radius: 16px; text-align: left; cursor: pointer; font-family: inherit; color: #FFFFFF; background: ' + STACK_COLORS[n], bg: 'background: ' + STACK_COLORS[n] }; }),
              count: sList.length + (sList.length === 1 ? ' title' : ' titles'),
              chips: [['all', 'All'], ['fav', '♥ Favourites'], ['wait', 'Waiting']].map(([k, n]) => ({ name: n, pressed: sf === k ? 'true' : 'false', pick: () => this.setState({ shelfF: k }), style: chip(sf === k) })),
              has: sList.length > 0, empty: !sList.length, items: sList.map(tileOf),
              emptyText: sf === 'fav' ? 'No favourites yet. Tap the heart on any entry.' : sf === 'wait' ? 'Nothing waiting for a new season.' : 'Nothing logged yet. Tap + to log your first.'
            };
            const cl = byDate[0];
            const lastCard = cl ? { has: true, title: cl.title, rating: cl.rating, date: fmtDate(cl.date), cat: secLabel(sectionOf(cl.cat)), open: () => this.open(cl.id), label: 'Open ' + cl.title,
              img: BACKDROPS[cl.title] ? BACKDROPS[cl.title][0] : '', focus: BACKDROPS[cl.title] ? BACKDROPS[cl.title][1] : 'center', word: cl.title.split(' ')[0],
              bg: 'position: relative; display: block; width: 100%; height: 210px; padding: 0; border: 0; border-radius: 18px; overflow: hidden; cursor: pointer; text-align: left; font-family: inherit; color: #FFFFFF; box-shadow: 0 12px 28px rgba(30,35,65,0.22); background: ' + CATS[cl.cat].color } : { has: false };
            lastCard.noImg = !lastCard.img;
            const pill = { home: topTabs[0].pick, diary: topTabs[1].pick, homeOn: tabOn('home') ? 'page' : 'false', diaryOn: tabOn('diary') ? 'page' : 'false' };
            return { prof, topTabs, tabRib, shv, lastCard, pill };
          })(),
          openSettings: () => { this.setState({ screen: 'settings', openId: null }); toTop(); },
          ...(() => {
            const st = s.statStyle || 'A';
            const segS = (on) => 'min-height: 30px; padding: 0 10px; border: 0; border-radius: 8px; cursor: pointer; font-size: 12px; font-weight: 600; background: ' + (on ? '#FFFFFF' : 'transparent') + '; color: #1E2341; box-shadow: ' + (on ? '0 1px 3px rgba(30,35,65,0.2)' : 'none');
            const yr1 = (latest ? latest.date : TODAY).slice(0, 4);
            const yearN = entries.filter((e) => e.date.slice(0, 4) === yr1).length;
            const tot = entries.length || 1;
            return {
              statA: false, statB: true, statC: false,
              statStyles: [['A', 'Row'], ['B', 'Card'], ['C', 'Rings']].map(([k, n]) => ({ name: n, pressed: st === k ? 'true' : 'false', style: segS(st === k), pick: () => this.setState({ statStyle: k }) })),
              statNums: [[entries.length, 'titles', 'Logged'], [yearN, 'in ' + yr1, 'This year'], [avg, 'out of 5', 'Average']].map(([n, unit, label], i) => ({ n, unit, label, cell: 'display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 16px 4px;' + (i ? ' border-left: 1px solid rgba(30,35,65,0.14)' : '') })),
              orbit: (() => {
                const cnt = SECTION_NAMES.map((n) => [n, entries.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0).length]);
                const mx = Math.max(1, ...cnt.map((c) => c[1]));
                const POS = { Novel: [22, 26], Manga: [78, 24], Anime: [80, 74], Series: [20, 74] };
                return { aria: 'By section: ' + cnt.map((c) => c[1] + ' ' + secLabel(c[0])).join(', '),
                  bubbles: cnt.map(([n, k]) => { const d = Math.round(40 + 26 * Math.sqrt(k / mx)); const [x, y] = POS[n];
                    return { n: k, name: secLabel(n), label: 'Open ' + secLabel(n) + ', ' + k + ' logged', open: openCat(n),
                      numStyle: 'font-size: ' + Math.round(d * 0.32) + 'px; font-weight: 600; line-height: 1',
                      style: 'position: absolute; left: ' + x + '%; top: ' + y + '%; width: ' + d + 'px; height: ' + d + 'px; margin: ' + (-d / 2) + 'px 0 0 ' + (-d / 2) + 'px; border: 0; border-radius: 99px; background: ' + STACK_COLORS[n] + '; color: #FFFFFF; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0; padding: 0; cursor: pointer; font-family: inherit; box-shadow: 0 3px 8px rgba(30,35,65,0.18)' }; }) };
              })(),
              carousel: SECTION_NAMES.map((n) => { const L = entries.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0); const w = L.filter((e) => e.status === 'waiting').length;
                const a = L.length ? (L.reduce((t, e) => t + e.rating, 0) / L.length).toFixed(1) : '–';
                return { name: secLabel(n), n: L.length, sub: w ? w + ' waiting' : a + ' ★', label: 'Open ' + secLabel(n) + ', ' + L.length + ' logged', open: openCat(n),
                  style: 'flex: none; width: 104px; height: 84px; box-sizing: border-box; padding: 10px 12px; border: 0; border-radius: 12px; background: ' + STACK_COLORS[n] + '; color: #FFFFFF; display: flex; flex-direction: column; justify-content: space-between; text-align: left; cursor: pointer; font-family: inherit; scroll-snap-align: start' }; }),
              strip: (() => {
                const cards = [{ name: 'All logged', n: entries.length, sub: avg + ' ★ average · ' + yearN + ' in ' + yr1, color: '#1E2341', open: () => this.setState({ stripHold: true }) }].concat(SECTION_NAMES.map((n) => {
                  const L = entries.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0); const w = L.filter((e) => e.status === 'waiting').length;
                  const a = L.length ? (L.reduce((t, e) => t + e.rating, 0) / L.length).toFixed(1) : '–';
                  return { name: secLabel(n), n: L.length, sub: a + ' ★ average' + (w ? ' · ' + w + ' waiting' : ''), color: STACK_COLORS[n], open: openCat(n) }; }));
                const k = (s.stripIdx || 0) % cards.length, c = cards[k], c1 = cards[(k + 1) % cards.length], c2 = cards[(k + 2) % cards.length];
                const back = (cc, inset, drop, op) => 'position: absolute; left: ' + inset + 'px; right: ' + inset + 'px; top: ' + drop + 'px; height: 40px; border-radius: 11px; background: ' + cc.color + '; opacity: ' + op;
                return { name: c.name, n: c.n, sub: c.sub, open: c.open, label: c.name + ': ' + c.n + (k ? ', open it' : ''),
                  back1: back(c1, 8, 4, 0.55), back2: back(c2, 16, 7, 0.3),
                  style: 'position: relative; width: 100%; height: 40px; display: flex; align-items: center; gap: 10px; padding: 0 14px; border: 0; border-radius: 11px; background: ' + c.color + '; color: #FFFFFF; text-align: left; cursor: pointer; font-family: inherit; box-shadow: 0 2px 8px rgba(30,35,65,0.16); animation: ' + ((s.stripIdx || 0) % 2 ? 'rpPopA' : 'rpPopB') + ' 0.45s ease-out',
                  dots: cards.map((d, i) => ({ label: 'Show ' + d.name, pressed: i === k ? 'true' : 'false', pick: () => this.setState({ stripIdx: i, stripHold: true }),
                    dot: 'display: block; height: 5px; border-radius: 99px; width: ' + (i === k ? '14px' : '5px') + '; background: ' + (i === k ? d.color : 'rgba(30,35,65,0.2)') })) };
              })(),
              statCard: { total: entries.length, year: yearN + ' in ' + yr1, avg,
                split: SECTION_NAMES.map((n) => ({ style: 'display: block; height: 100%; background: ' + STACK_COLORS[n] + '; flex: ' + entries.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0).length + ' 1 0' })) }
            };
          })(),
          ...(() => {
            const yearOn = s.screen === 'year';
            const yr0 = (latest ? latest.date : TODAY).slice(0, 4);
            const sw = (on) => ({ track: 'flex: none; position: relative; width: 48px; height: 28px; padding: 0; border: 0; border-radius: 99px; cursor: pointer; background: ' + (on ? '#D63A35' : 'rgba(30,35,65,0.2)') + '; transition: background 0.2s ease',
              knob: 'position: absolute; top: 3px; left: ' + (on ? '23px' : '3px') + '; width: 22px; height: 22px; border-radius: 99px; background: #FFFFFF; box-shadow: 0 1px 3px rgba(0,0,0,0.25); transition: left 0.2s ease' });
            const th = (cat) => 'flex: none; width: 32px; height: 48px; border-radius: 6px; overflow: hidden; background: ' + CATS[cat].color;
            const prefill = (o) => Object.assign(startLog(CATS[o.cat].kind), { logStep: 'edit', title: o.title, cover: o.cover || '', sub: o.cat });
            // currently
            const curList = s.current || [];
            const cur = { has: curList.length > 0, count: curList.length + ' going', note: s.curNote || '',
              items: curList.map((c) => {
                const pct = c.total ? Math.round((c.cur / c.total) * 100) : 12;
                return { title: c.title, cover: c.cover || '', thumb: th(c.cat), prog: c.unit + ' ' + c.cur + (c.total ? ' of ' + c.total : '') + (c.again ? ' · reread' : ''),
                  poster: 'position: relative; display: block; aspect-ratio: 2 / 3; border-radius: 8px; overflow: hidden; background: ' + CATS[c.cat].color,
                  bar: 'display: block; height: 100%; width: ' + pct + '%; background: #D63A35', plusLabel: 'Add one ' + (c.unit === 'Ep' ? 'episode' : c.unit === 'Vol' ? 'volume' : 'chapter') + ' to ' + c.title,
                  plus: () => {
                    const n = c.cur + 1;
                    if (c.total && n >= c.total) {
                      const base = prefill(c);
                      if (c.again) Object.assign(base, { logAgainOf: c.again });
                      this.setState(Object.assign(base, { fromCurrent: c.id, current: curList.map((x) => (x.id === c.id ? Object.assign({}, x, { cur: c.total }) : x)) }));
                      toTop();
                    } else this.setState({ current: curList.map((x) => (x.id === c.id ? Object.assign({}, x, { cur: n }) : x)), curNote: '' });
                  } };
              }) };
            // want
            const wantList = s.want || [];
            const want = { has: wantList.length > 0, count: wantList.length + ' saved',
              items: wantList.map((w) => ({ title: w.title, cover: w.cover || '', meta: w.cat + ' · saved ' + fmtDate(w.saved), thumb: th(w.cat), dropLabel: 'Remove ' + w.title,
                drop: () => this.setState({ want: wantList.filter((x) => x.id !== w.id) }),
                log: () => { this.setState(Object.assign(prefill(w), { fromWant: w.id })); toTop(); } })) };
            // waiting + reminders
            const rem = s.remind || {};
            const waitList = byDate.filter((e) => e.status === 'waiting');
            const waits = { has: waitList.length > 0,
              items: waitList.map((e) => Object.assign({ title: e.title, cover: e.cover || '', thumb: th(e.cat), meta: e.cat + ' · ' + (rem[e.id] ? 'reminder on' : 'no reminder'), on: rem[e.id] ? 'true' : 'false', label: 'Remind me when ' + e.title + ' returns',
                open: () => this.open(e.id), unwait: () => this.setState({ entries: s.entries.map((x) => (x.id === e.id ? Object.assign({}, x, { status: 'finished' }) : x)) }), toggle: () => { const r = Object.assign({}, rem); r[e.id] = !r[e.id]; this.setState({ remind: r }); } }, sw(!!rem[e.id]))) };
            // year in review
            const yList = entries.filter((e) => e.date.slice(0, 4) === yr0);
            const yAvg = yList.length ? (yList.reduce((a, e) => a + e.rating, 0) / yList.length).toFixed(1) : '0';
            const secN = SECTION_NAMES.map((n) => [n, yList.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0).length]);
            const topSec = secN.slice().sort((a, b) => b[1] - a[1])[0];
            const mCounts = LONG_MONTHS.map((n, k) => yList.filter((e) => Number(e.date.slice(5, 7)) === k + 1).length);
            const mMax = Math.max.apply(null, mCounts.concat([1]));
            const busyK = mCounts.indexOf(Math.max.apply(null, mCounts));
            const yTop = byRating(yList).slice(0, 3);
            const yHero = yTop.find((e) => BACKDROPS[e.title]);
            const tagCount = {}; yList.forEach((e) => (e.tags || []).forEach((t) => { tagCount[t] = (tagCount[t] || 0) + 1; }));
            const yr = { title: yr0 + ' in review',
              img: yHero ? BACKDROPS[yHero.title][0] : '', imgStyle: 'position: absolute; left: 0; right: 0; top: 0; width: 100%; height: 220px; object-fit: cover; opacity: 0.7; object-position: ' + (yHero ? BACKDROPS[yHero.title][1] : '50% 50%'),
              stats: [{ n: yList.length, l: 'logged' }, { n: yAvg, l: 'average ★' }, { n: secLabel(topSec[0]), l: 'top section' }],
              top: yTop.map((e, k) => ({ rank: k + 1, title: e.title, cover: e.cover || '', label: 'Open ' + e.title, open: () => this.open(e.id), poster: 'display: block; aspect-ratio: 2 / 3; border-radius: 8px; overflow: hidden; box-shadow: 0 6px 14px rgba(30,35,65,0.22); background: ' + CATS[e.cat].color })),
              bars: secN.map(([n, k]) => ({ name: secLabel(n), n: k, fill: 'display: block; height: 100%; border-radius: 99px; background: ' + STACK_COLORS[n] + '; width: ' + Math.round((k / Math.max(1, topSec[1])) * 100) + '%' })),
              months: mCounts.map((k, i) => ({ n: k || '', l: 'JFMAMJJASOND'[i], bar: 'display: block; width: 100%; border-radius: 4px; background: ' + (i === busyK && k ? '#D63A35' : 'rgba(30,35,65,0.18)') + '; height: ' + Math.max(3, Math.round((k / mMax) * 70)) + 'px' })),
              busiest: mCounts[busyK] ? 'Busiest month: ' + LONG_MONTHS[busyK] + ', with ' + mCounts[busyK] + ' logged.' : '',
              tags: Object.keys(tagCount).sort((a, b) => tagCount[b] - tagCount[a]).map((t) => ({ name: t, n: tagCount[t] })) };
            (() => {
              const secCnt = secN.map(([n, k]) => ({ n, k }));
              const total = Math.max(1, yList.length);
              Object.assign(yr, { total: yList.length, avg: yAvg, year: yr0,
                ringNote: 'Share of ' + yr0,
                ringAria: secN.map(([n, k]) => k + ' ' + secLabel(n)).join(', '),
                rings: secCnt.map((o, i) => { const r = 76 - i * 16, C = 2 * Math.PI * r, frac = o.k / total;
                  return { name: secLabel(o.n), n: o.k, r, color: STACK_COLORS[o.n], dash: (Math.max(0.02, frac) * C).toFixed(1) + ' ' + C.toFixed(1),
                    dot: 'flex: none; width: 10px; height: 10px; border-radius: 99px; background: ' + STACK_COLORS[o.n] }; }) });
              const buckets = [['5 ★', (x) => x >= 5, '#D63A35'], ['4–4.5 ★', (x) => x >= 4 && x < 5, '#D63A35'], ['3–3.5 ★', (x) => x >= 3 && x < 4, '#F2C14E'], ['Under 3', (x) => x < 3, '#1E2341']];
              const bk = buckets.map(([name, f, color]) => ({ name, color, n: yList.filter((e) => f(e.rating)).length })).filter((b) => b.n);
              let ang = Math.PI;
              const pt = (a) => (160 + 150 * Math.cos(a)).toFixed(1) + ' ' + (160 + 150 * Math.sin(a)).toFixed(1);
              yr.fan = bk.map((b) => { const span = (b.n / total) * Math.PI, a0 = ang, a1 = ang + span; ang = a1;
                return { name: b.name, n: b.n, color: b.color, d: 'M160 160 L' + pt(a0) + ' A150 150 0 ' + (span > Math.PI ? 1 : 0) + ' 1 ' + pt(a1) + ' Z',
                  dot: 'flex: none; width: 10px; height: 10px; border-radius: 99px; background: ' + b.color }; });
              const top = bk.slice().sort((x, y) => y.n - x.n)[0];
              yr.fanNote = top ? 'Mostly ' + top.name : '';
              yr.fanAria = bk.map((b) => b.n + ' rated ' + b.name).join(', ');
              yr.axis = 'JFMAMJJASOND'.split('').map((l) => ({ l }));
              yr.lanes = SECTION_NAMES.map((n) => { const L = yList.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0).map((e) => Number(e.date.slice(5, 7)) - 1);
                if (!L.length) return { aria: secLabel(n) + ': nothing this year', bar: 'display: none' };
                const m0 = Math.min(...L), m1 = Math.max(...L), single = m0 === m1;
                return { aria: secLabel(n) + ': ' + L.length + ' logged, ' + LONG_MONTHS[m0] + (single ? '' : ' to ' + LONG_MONTHS[m1]),
                  bar: 'position: absolute; top: 0; bottom: 0; left: calc(' + (m0 / 12 * 100).toFixed(2) + '% + 2px); ' + (single ? 'width: 26px' : 'width: calc(' + ((m1 - m0 + 1) / 12 * 100).toFixed(2) + '% - 4px)') + '; border-radius: 99px; background: ' + STACK_COLORS[n] }; });
              const secAvg = SECTION_NAMES.map((n) => { const L = yList.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0); return [n, L.length ? L.reduce((t, e) => t + e.rating, 0) / L.length : 0, L.length]; }).filter((x) => x[2]).sort((x, y) => y[1] - x[1]);
              const waitN = yList.filter((e) => e.status === 'waiting').length;
              const icon = (bg, fg) => 'flex: none; width: 44px; height: 44px; border-radius: 99px; display: inline-flex; align-items: center; justify-content: center; font-size: 18px; font-weight: 700; background: ' + bg + '; color: ' + fg;
              yr.insights = [
                mCounts[busyK] ? { glyph: '↑', icon: icon('#F3EDE0', '#1E2341'), title: 'Busiest in ' + LONG_MONTHS[busyK], sub: mCounts[busyK] + ' logged that month' } : null,
                secAvg[0] ? { glyph: '★', icon: icon('#FBE6D3', '#D63A35'), title: 'You rate ' + secLabel(secAvg[0][0]) + ' highest', sub: secAvg[0][1].toFixed(1) + ' ★ on average' } : null,
                { glyph: '♥', icon: icon('#E9EEDC', '#6E8445'), title: secLabel(topSec[0]) + ' is your top section', sub: topSec[1] + ' of ' + yList.length + ' logs' },
                waitN ? { glyph: '⏳', icon: icon('#EFEAE6', '#3E5A73'), title: waitN + ' waiting for a new season', sub: 'Reminders live on each entry' } : null
              ].filter(Boolean);
            })();
            const yearCard = { title: yr.title, sub: yList.length + ' logged · average ' + yAvg + ' ★ · top section ' + secLabel(topSec[0]), img: yr.img, imgStyle: 'position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: ' + (yHero ? BACKDROPS[yHero.title][1] : '50% 50%') };
            // detail extras
            const dx = (() => {
              if (!d) return {};
              const hist = [{ date: d.date, rating: d.rating, note: '' }].concat(d.history || []);
              const tags = d.tags || [];
              const setTags = (t) => this.setState({ entries: s.entries.map((x) => (x.id === d.id ? Object.assign({}, x, { tags: t }) : x)), tagDraft: '' });
              const pool2 = ['comfort', 'cried', 'slow burn', 'rewatchable', 'tense', 'funny'].filter((t) => tags.indexOf(t) < 0).slice(0, 4);
              const watchWord = READS.indexOf(sectionOf(d.cat)) >= 0 ? 'Read' : 'Watched';
              return Object.assign({
                isWaiting: d.status === 'waiting',
                ...(() => { const inf = INFO[d.title] || {}; const st = inf.stills || []; const nx = inf.next;
                  return { hasStills: st.length > 0, ...(() => {
                    const lay = s.ftsLay || 'A'; const selI = Math.min(s.ftsSel || 0, Math.max(st.length - 1, 0));
                    const nm = (x) => x.name || (x.cap ? x.cap.split(' · ').slice(2).join(' · ') : '') || d.title;
                    const lab = (x, k) => (x.cap || 'Picture ' + (k + 1)) + ' from ' + d.title;
                    const fmtD = (iso) => { if (!iso) return ''; const t = new Date(iso + 'T00:00:00Z'); return t.getUTCDate() + ' ' + LONG_MONTHS[t.getUTCMonth()].slice(0, 3) + ' ' + t.getUTCFullYear(); };
                    const stills = st.map((x, k) => ({ url: x.url, big: x.big, cap: x.cap || '', label: lab(x, k), on: k === selI ? 'true' : 'false',
                      pick: () => this.setState({ ftsSel: k }),
                      thumb: 'position: relative; flex: none; width: 76px; aspect-ratio: 16 / 9; padding: 0; border: 0; border-radius: 6px; overflow: hidden; background: #1E2341; cursor: pointer; ' + (k === selI ? 'outline: 2px solid #D63A35; outline-offset: 1px' : 'opacity: 0.65') }));
                    const sx = st[selI] || {};
                    const cellBase = 'position: relative; display: block; padding: 0; border: 0; overflow: hidden; background: #1E2341; cursor: pointer; border-radius: ';
                    const mosaic = st.slice(0, 3).map((x, k) => ({ big: x.big, src: k === 0 ? x.big : x.url, cap: x.cap || '', label: lab(x, k) + (k === 2 && st.length > 3 ? '. See all ' + st.length : ''), first: k === 0, ep: x.ep || '', title: nm(x),
                      more: k === 2 && st.length > 3, moreText: '+' + (st.length - 3), cell: cellBase + '12px' + (k === 0 ? '; grid-row: span 2' : '') }));
                    const eps = st.filter((x) => x.ep); const showAll = !!s.ftsAll;
                    const epRows = (showAll ? eps : eps.slice(0, 4)).map((x, k) => ({ url: x.url, big: x.big, cap: x.cap || '', ep: x.ep, title: nm(x), label: lab(x, k) + '. Open full size',
                      sub: [fmtD(x.date), x.rating ? '★ ' + x.rating : ''].filter(Boolean).join(' · ') }));
                    const chipS = (on) => 'min-width: 40px; height: 32px; padding: 0 12px; border-radius: 99px; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; border: 1px solid ' + (on ? '#D63A35' : 'rgba(30,35,65,0.18)') + '; background: ' + (on ? '#D63A35' : 'transparent') + '; color: ' + (on ? '#FFFFFF' : '#1E2341');
                    return { stills, layA: lay === 'A' || (lay === 'C' && !eps.length), layB: lay === 'B', layC: lay === 'C' && eps.length > 0,
                      lays: ['A', 'B', 'C'].map((n) => ({ name: n, on: lay === n ? 'true' : 'false', pick: () => this.setState({ ftsLay: n }), style: chipS(lay === n) })),
                      sel: { big: sx.big || '', cap: sx.cap || '', ep: sx.ep || '', title: nm(sx), label: lab(sx, selI) + '. Open full size' },
                      mosaic, epRows, epMore: eps.length > 4, epMoreText: showAll ? 'Show fewer' : 'See all ' + eps.length + ' episodes ›', epToggle: () => this.setState({ ftsAll: !showAll }) };
                  })(),
                    showStatus: inf.status === 'Ended' ? 'Ended' : inf.status === 'Running' ? 'Still running' : '',
                    remindSub: nx && nx.date ? 'Next episode ' + fmtLong(nx.date) + (nx.s ? ' · S' + nx.s + ' E' + nx.n : '') : inf.status === 'Ended' ? 'TVmaze says this show has ended' : inf.nextAt ? 'No new date announced yet' : 'Checking TVmaze for the next air date' }; })(),
                remindOn: rem[d.id] ? 'true' : 'false',
                toggleRemind: () => { const r = Object.assign({}, rem); r[d.id] = !r[d.id]; this.setState({ remind: r }); },
                historyTitle: watchWord + ' ' + (hist.length === 1 ? 'once' : hist.length + ' times'),
                againText: READS.indexOf(sectionOf(d.cat)) >= 0 ? 'Reread' : 'Rewatch',
                logAgain: () => { this.setState(Object.assign(prefill(d), { logAgainOf: d.id, status: d.status || 'finished' })); toTop(); },
                edit: () => { this.setState(Object.assign(prefill(d), { editOf: d.id, rating: d.rating, note: d.note || '', date: d.date, status: d.status || 'finished', picNote: '' })); toTop(); },
                delText: s.delSure === d.id ? 'Tap again to delete' : 'Delete',
                delColor: s.delSure === d.id ? '#B4432A' : '#5F6178',
                remove: () => { if (s.delSure !== d.id) { this.setState({ delSure: d.id }); return; } this.setState({ entries: entries.filter((x) => x.id !== d.id), delSure: null, openId: null, screen: '' }); toTop(); },
                history: hist.map((x, k) => ({ date: fmtLong(x.date), rating: x.rating, note: k === 0 ? '' : x.note || '', badge: k === hist.length - 1 ? 'First time' : (READS.indexOf(sectionOf(d.cat)) >= 0 ? 'Reread' : 'Rewatch'),
                  badgeStyle: 'padding: 2px 8px; border-radius: 99px; font-size: 11px; font-weight: 600; ' + (k === hist.length - 1 ? 'background: rgba(30,35,65,0.1); color: #1E2341' : 'background: #D63A35; color: #FFFFFF') })),
                tags: tags.map((t) => ({ name: t, label: 'Remove tag ' + t, remove: () => setTags(tags.filter((x) => x !== t)) })),
                suggest: pool2.map((t) => ({ name: t, add: () => setTags(tags.concat([t])) })),
                draft: s.tagDraft || '', setDraft: (ev) => this.setState({ tagDraft: ev.target.value }),
                addDraft: () => { const t = norm(s.tagDraft); if (t && tags.indexOf(t) < 0) setTags(tags.concat([t])); else this.setState({ tagDraft: '' }); }
              }, sw(!!rem[d.id]));
            })();
            const upTab = s.upTab || (curList.length ? 'cur' : wantList.length ? 'want' : 'wait');
            const segS2 = (on) => 'min-height: 26px; padding: 0 9px; border: 0; border-radius: 99px; font-family: inherit; font-size: 11px; font-weight: 700; cursor: pointer; background: ' + (on ? '#1E2341' : 'rgba(30,35,65,0.08)') + '; color: ' + (on ? '#FFFFFF' : '#1E2341');
            const upCount = { cur: curList.length, want: wantList.length, wait: waitList.length };
            const up = { has: true, cur: upTab === 'cur', want: upTab === 'want', wait: upTab === 'wait',
              emptyText: upCount[upTab] ? '' : (upTab === 'cur' ? 'Nothing on the go. Use + and pick “Watching it now”.' : upTab === 'want' ? 'Nothing saved. Use + and pick “Save for later”.' : 'Nothing waiting for a new season.'),
              tabs: [['cur', 'Watching'], ['want', 'Want'], ['wait', 'Waiting']].map(([k, n]) => ({ name: n + ' ' + upCount[k], pressed: upTab === k ? 'true' : 'false', style: segS2(upTab === k), pick: () => this.setState({ upTab: k, goIdx: 0 }) })) };
            const go = (() => {
              const t = up.cur ? 'cur' : up.want ? 'want' : 'wait';
              const src = t === 'cur' ? cur.items : t === 'want' ? want.items : waits.items;
              const raw = t === 'cur' ? curList : t === 'want' ? wantList : waitList;
              if (!src.length) return { has: false };
              const k = (s.goIdx || 0) % src.length, it = src[k], r = raw[k];
              const pill = (bg, fg) => 'flex: none; min-width: 52px; height: 34px; padding: 0 12px; border: 0; border-radius: 99px; background: ' + bg + '; color: ' + fg + '; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit';
              const pct = t === 'cur' && r.total ? Math.round((r.cur / r.total) * 100) : 0;
              return { has: true, title: it.title, cover: it.cover, sub: t === 'cur' ? it.prog : it.meta, label: t === 'wait' ? 'Open ' + it.title : 'Next item',
                thumb: 'flex: none; width: 24px; height: 36px; border-radius: 4px; overflow: hidden; background: ' + CATS[r.cat].color,
                rowStyle: 'flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 10px; height: 100%; padding: 0; border: 0; background: transparent; color: #1E2341; text-align: left; cursor: pointer; font-family: inherit; animation: ' + ((s.goIdx || 0) % 2 ? 'rpPopA' : 'rpPopB') + ' 0.4s ease-out',
                open: t === 'wait' ? it.open : () => this.setState({ goHold: true, goIdx: (k + 1) % src.length }),
                act: t === 'cur' ? () => { this.setState({ goHold: true }); it.plus(); } : t === 'want' ? it.log : it.toggle,
                actText: t === 'cur' ? '+1' : t === 'want' ? 'Log it' : (it.on === 'true' ? 'Remind ✓' : 'Remind'),
                actLabel: t === 'cur' ? it.plusLabel : t === 'want' ? 'Log ' + it.title : it.label,
                actStyle: t === 'want' ? pill('#1E2341', '#FFFFFF') : t === 'wait' && it.on !== 'true' ? pill('rgba(30,35,65,0.08)', '#1E2341') : pill('#D63A35', '#FFFFFF'),
                bar: 'display: block; height: 100%; width: ' + pct + '%; background: #D63A35',
                dots: src.map((x, i) => ({ label: 'Show ' + x.title, pressed: i === k ? 'true' : 'false', pick: () => this.setState({ goIdx: i, goHold: true }),
                  dot: 'display: block; height: 5px; border-radius: 99px; width: ' + (i === k ? '14px' : '5px') + '; background: ' + (i === k ? '#1E2341' : 'rgba(30,35,65,0.2)') })) };
            })();
            const wantPage = (() => {
              const pill = (bg, fg) => 'flex: none; min-width: 56px; height: 36px; padding: 0 12px; border: 0; border-radius: 99px; background: ' + bg + '; color: ' + fg + '; font-size: 13px; font-weight: 700; cursor: pointer; font-family: inherit';
              const g = (name, list, emptyText) => ({ name, count: String(list.length), items: list, empty: !list.length, emptyText });
              const onGo = cur.items.length + want.items.length + waits.items.length;
              return { total: String(onGo), sub: cur.items.length + ' watching, ' + want.items.length + ' saved, ' + waits.items.length + ' waiting', groups: [
                g('Watching / reading', cur.items.map((it, k) => ({ title: it.title, cover: it.cover, thumb: it.thumb, sub: it.prog, hasBar: true, bar: it.bar,
                  open: () => { this.setState(prefill(curList[k])); toTop(); }, rm: () => this.setState({ current: curList.filter((x) => x.id !== curList[k].id) }), rmLabel: 'Remove ' + it.title + ' from Watching', act: it.plus, actLabel: it.plusLabel, actText: '+1', actStyle: pill('#D63A35', '#FFFFFF') })), 'Nothing on the go. Tap + and pick “Watching it now”.'),
                g('Want to', want.items.map((it) => ({ title: it.title, cover: it.cover, thumb: it.thumb, sub: it.meta, hasBar: false, bar: '',
                  open: it.log, rm: it.drop, rmLabel: it.dropLabel + ' from Want to', act: it.log, actLabel: 'Log ' + it.title, actText: 'Log it', actStyle: pill('#1E2341', '#FFFFFF') })), 'Nothing saved. Tap + and pick “Save for later”.'),
                g('Waiting for more', waits.items.map((it) => ({ title: it.title, cover: it.cover, thumb: it.thumb, sub: it.meta, hasBar: false, bar: '',
                  open: it.open, rm: it.unwait, rmLabel: 'Remove ' + it.title + ' from Waiting', act: it.toggle, actLabel: it.label, actText: it.on === 'true' ? 'Remind ✓' : 'Remind', actStyle: it.on === 'true' ? pill('#D63A35', '#FFFFFF') : pill('rgba(30,35,65,0.08)', '#1E2341') })), 'Nothing waiting for a new season.')
              ] };
            })();
            return { go, wantPage, footerOn: s.screen !== 'diary' || !!s.openId, yearOn, cur, want, waits, up, yr, yearCard, dx, openYear: () => { this.setState({ screen: 'year', openId: null }); toTop(); } };
          })(),
          ...(() => {
            const dcat = s.diaryCat || 'All';
            const inD = (e) => dcat === 'All' || SECTIONS[dcat].subs.indexOf(e.cat) >= 0;
            const mList = byDate.filter((e) => e.date.slice(0, 7) === cm && inD(e));
            const dIn = new Date(Date.UTC(cy, cmo, 0)).getUTCDate();
            const lead = (new Date(Date.UTC(cy, cmo - 1, 1)).getUTCDay() + 6) % 7;
            const selDay = s.diaryDay && s.diaryDay.slice(0, 7) === cm && mList.some((e) => e.date === s.diaryDay) ? s.diaryDay : (mList[0] ? mList[0].date : '');
            const cells = [];
            for (let k = 0; k < lead; k++) cells.push({ has: false, empty: true, day: '', style: 'height: 52px' });
            for (let dd = 1; dd <= dIn; dd++) {
              const key = cm + '-' + pad2(dd);
              const hits = mList.filter((e) => e.date === key);
              const sel = key === selDay, today = key === TODAY;
              if (hits.length) cells.push({ has: true, empty: false, day: dd, cover: hits[0].cover || '', more: hits.length > 1 ? '+' + (hits.length - 1) : '', noted: hits.some((x) => x.note), pressed: sel ? 'true' : 'false',
                label: dd + ' ' + LONG_MONTHS[cmo - 1] + ': ' + hits.map((x) => x.title + (x.note ? ', with a note' : '')).join('; '), open: () => this.setState({ diaryDay: key }),
                style: 'position: relative; display: block; height: 52px; padding: 0; border: 0; border-radius: 6px; overflow: hidden; cursor: pointer; background: ' + CATS[hits[0].cat].color + (sel ? '; outline: 3px solid #D63A35; outline-offset: 2px' : '') });
              else cells.push({ has: false, empty: true, day: dd, style: 'height: 52px; border-radius: 6px; background: rgba(30,35,65,0.05); display: flex; align-items: flex-start; justify-content: flex-start; padding: 5px; box-sizing: border-box' + (today ? '; box-shadow: inset 0 0 0 2px #D63A35' : '') });
            }
            const dayHits = mList.filter((e) => e.date === selDay);
            const heroE = byRating(mList).find((e) => BACKDROPS[e.title]) || byRating(mList)[0];
            const hb = heroE && BACKDROPS[heroE.title];
            const mAvg = mList.length ? (mList.reduce((a, e) => a + e.rating, 0) / mList.length).toFixed(1) : '–';
            const best = byRating(mList)[0];
            const WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
            const WDS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
            const row = (e) => ({ title: e.title, cover: e.cover || '', label: 'Open ' + e.title, open: () => this.open(e.id),
              meta: e.cat + (e.status === 'waiting' ? ' · waiting for next season' : '') + (e.note ? ' · “' + e.note + '”' : ''),
              thumb: 'flex: none; width: 44px; height: 66px; border-radius: 6px; overflow: hidden; background: ' + CATS[e.cat].color,
              stars: [0, 1, 2, 3, 4].map((k) => ({ fill: starFill(e.rating, k, 14) })) });
            return {
              calCells: cells,
              calCount: mList.length + ' logged',
              diaryCats: ['All'].concat(SECTION_NAMES).map((n) => ({ name: n === 'All' ? 'All' : secLabel(n), pressed: dcat === n ? 'true' : 'false', style: 'flex: none; white-space: nowrap; ' + chip(dcat === n).replace('min-height: 40px; padding: 0 14px', 'min-height: 34px; padding: 0 12px').replace('font-size: 14px', 'font-size: 13px'), pick: () => this.setState({ diaryCat: n, diaryDay: '' }) })),
              diaryHero: { title: LONG_MONTHS[cmo - 1] + ' ' + cy, sub: best ? 'Best: ' + best.title : 'Nothing logged yet',
                img: hb ? hb[0] : (heroE && heroE.cover) || '',
                imgStyle: hb ? 'position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: ' + hb[1] : 'position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 20%',
                stats: [{ n: mList.length, l: 'logged' }, { n: mAvg, l: 'average' }], count: String(mList.length), line: 'in ' + LONG_MONTHS[cmo - 1] + ' ' + cy + (mList.length ? ' · avg ' + mAvg : '') },
              dayPanel: { has: !!dayHits.length && (s.diaryView || 'cal') === 'cal', title: selDay ? WDL[new Date(selDay + 'T00:00:00Z').getUTCDay()] + ' ' + Number(selDay.slice(8, 10)) + ' ' + LONG_MONTHS[cmo - 1] : '', rows: dayHits.map((e) => Object.assign(row(e), { rating: e.rating, dot: 'flex: none; width: 26px; height: 26px; border-radius: 99px; overflow: hidden; background: ' + CATS[e.cat].color })) },
              diaryRows: mList.map((e) => Object.assign(row(e), { day: Number(e.date.slice(8, 10)), wd: WDS[new Date(e.date + 'T00:00:00Z').getUTCDay()], rating: e.rating })),
              diaryEmpty: mList.length === 0,
              diaryEmptyText: 'Nothing ' + (dcat === 'All' ? '' : secLabel(dcat).toLowerCase() + ' ') + 'logged in ' + LONG_MONTHS[cmo - 1] + '.'
            };
          })(),
          ...(() => {
            const C = 2 * Math.PI * 44;
            const yr = (latest ? latest.date : TODAY).slice(0, 4);
            const yearN = entries.filter((e) => e.date.slice(0, 4) === yr).length;
            const tot = entries.length || 1;
            let acc = 0;
            const segs = SECTION_NAMES.map((n) => {
              const k = entries.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0).length;
              const len = (k / tot) * C, gap = k && k < tot ? 2 : 0;
              const seg = { color: STACK_COLORS[n], dash: Math.max(0, len - gap).toFixed(2) + ' ' + C.toFixed(2), offset: (-acc).toFixed(2) };
              acc += len; return seg;
            });
            const one = (frac, color) => [{ color, dash: (Math.min(1, frac) * C).toFixed(2) + ' ' + C.toFixed(2), offset: '0' }];
            return {
              rings: [
                { num: entries.length, unit: 'titles', label: 'Logged', aria: entries.length + ' logged in all', segs },
                { num: yearN, unit: 'in ' + yr, label: 'This year', aria: yearN + ' logged in ' + yr, segs: one(yearN / tot, '#D63A35') },
                { num: avg, unit: 'out of 5', label: 'Average', aria: 'Average rating ' + avg + ' out of 5', segs: one(Number(avg) / 5, '#1E2341') }
              ],
              ringKey: SECTION_NAMES.map((n) => ({ name: secLabel(n), count: entries.filter((e) => SECTIONS[n].subs.indexOf(e.cat) >= 0).length, dot: 'width: 8px; height: 8px; border-radius: 99px; background: ' + STACK_COLORS[n] }))
            };
          })(),
          petal: (() => {
            const idx = s.statIdx || 0, rot = s.statRot || 0;
            const yr = (latest ? latest.date : TODAY).slice(0, 4);
            const ease = 'transition: transform 0.9s cubic-bezier(0.22, 1, 0.36, 1)';
            const data = [[entries.length, 'LOGGED', 'since', first ? MONTHS[Number(first.slice(5, 7)) - 1] + ' ' + first.slice(0, 4) : 'today'], [entries.filter((e) => e.date.slice(0, 4) === yr).length, 'THIS YEAR', 'logged in', yr], [avg, 'AVERAGE', 'stars', 'out of 5']];
            const turn = (i) => () => { let diff = ((i - idx) % 3 + 3) % 3; if (diff === 2) diff = -1; this.setState({ statIdx: i, statRot: rot - diff * 120, statHold: true }); };
            return {
              spin: 'transform-origin: 150px 150px; transform: rotate(' + rot + 'deg); ' + ease,
              top: data[idx][2], bottom: data[idx][3],
              items: data.map(([num, label], i) => {
                const on = i === idx;
                return { num, label, pressed: on ? 'true' : 'false', aria: 'Show ' + label.toLowerCase() + ': ' + num, pick: turn(i),
                  place: 'cursor: pointer; transform-origin: 150px 150px; transform: rotate(' + (i * 120) + 'deg)',
                  upright: 'transform-origin: 150px 66px; transform: rotate(' + (-(i * 120 + rot)) + 'deg); ' + ease,
                  fill: on ? '#D63A35' : '#FFFFFF', pathStyle: 'transition: fill 0.5s ease',
                  ink: on ? '#FFFFFF' : '#1E2341', sub: on ? '#FBD9D6' : '#5F6178',
                  dot: 'width: ' + (on ? '22px' : '8px') + '; height: 8px; padding: 0; border: 0; border-radius: 99px; cursor: pointer; background: ' + (on ? '#D63A35' : 'rgba(30,35,65,0.2)') + '; transition: width 0.3s ease' };
              })
            };
          })(),
          mascot: (() => { const n = s.poke || 0; const look = [[20, 41, 32, 44], [24, 35, 36, 37], [18, 44, 29, 47], [26, 40, 38, 42]][(n + (s.lookTick || 0)) % 4]; return { lx: look[0], ly: look[1], rx: look[2], ry: look[3], said: n && !pageOn && s.section === 'All' ? MASCOT_LINES[(n - 1) % MASCOT_LINES.length] : '' }; })(),
          pokeMascot: () => this.setState({ poke: (s.poke || 0) + 1 }),
          calM: String(cmo), calY: String(cy),
          calMonths: LONG_MONTHS.map((n, k) => ({ n, v: String(k + 1) })),
          calYears: yearList.map((yy) => ({ n: String(yy), v: String(yy) })),
          setCalM: (ev) => this.setState({ calMonth: cy + '-' + pad2(Number(ev.target.value)) }),
          setCalY: (ev) => this.setState({ calMonth: ev.target.value + '-' + pad2(cmo) }),
          navTabs: NAV2.map(([key, label, icon]) => {
            const on = (s.openId != null || s.logOpen) ? false : key === 'Home' ? !pageOn : key === 'Shelves' ? shelvesOn || (!pageOn && s.section !== 'All') : key === 'Settings' ? settingsOn : key === 'Diary' ? diaryOn : false;
            const isLog = key === 'Log';
            return { name: label, label: isLog ? '' : label, icon, pressed: on ? 'true' : 'false', ink: isLog ? '#FFFFFF' : (on ? '#D63A35' : '#1E2341'),
              style: isLog ? 'flex: none; width: 52px; height: 52px; border: 0; border-radius: 99px; background: #D63A35; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 6px 14px rgba(214,58,53,0.35)' : 'flex: 1 1 0; min-height: 52px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; border: 0; background: transparent; cursor: pointer',
              labelStyle: isLog ? 'display: none' : (on ? 'font-size: 14px; font-weight: 600; color: #D63A35' : 'font-size: 11px; font-weight: 500; color: #5F6178'),
              inner: isLog ? 'display: contents' : (on ? 'display: inline-flex; flex-direction: row; align-items: center; gap: 6px; padding: 9px 15px; border-radius: 99px; background: rgba(214,58,53,0.12); white-space: nowrap' : 'display: inline-flex; flex-direction: column; align-items: center; gap: 2px'),
              pick: () => {
                if (key === 'Log') openLog();
                else if (key === 'Settings') { this.setState({ screen: 'settings', openId: null, logOpen: false }); toTop(); }
                else if (key === 'Shelves') { this.setState({ section: 'All', filter: 'All', openId: null, screen: 'shelves', stackHold: false, logOpen: false }); toTop(); }
                else if (key === 'Diary') { this.setState({ section: 'All', filter: 'All', openId: null, screen: 'diary', logOpen: false }); toTop(); }
                else { this.setState({ section: 'All', filter: 'All', openId: null, screen: '', logOpen: false }); toTop(); }
              } };
          }),
          log: {
            picking: !!s.logOpen && s.logStep === 'search', editing,
            heading: editing ? (s.editOf ? 'Edit entry' : s.logAgainOf ? 'Log again' : 'Log it') : s.logStep === 'preview' ? 'About this one' : 'Search or log',
            notPicking: !!s.logOpen && s.logStep !== 'search', previewing: !!s.logOpen && s.logStep === 'preview',
            clearQ: () => this.setState({ logQ: '', live: null }), cancel: () => this.setState({ logOpen: false, logQ: '' }),
            showRecent: !q && (s.recents || RECENT0).length > 0,
            clearRecent: () => this.setState({ recents: [] }),
            recent: (s.recents || RECENT0).map((r) => { const m = CATALOG.find((c) => hit2(c.title, r)) || entries.find((e) => hit2(e.title, r)); const tg = m ? secLabel(sectionOf(m.cat)) : 'Search';
              return { q: r, tag: tg, badge: badgeS(false), pick: () => this.setState({ logQ: r }), removeLabel: 'Remove ' + r + ' from recent searches', remove: () => this.setState({ recents: (s.recents || RECENT0).filter((x) => x !== r) }) }; }),
            resultsTitle: q ? (s.live && s.live.loading && !fresh.length ? 'Searching…' : (fresh.length + mine.length > 1 ? 'More results' : '')) : 'Type a title to search',
            top: (() => { const o = topPick, pickM = topMine; if (!o) return { has: false };
              return { has: true, title: o.title, cover: o.cover, sub: (pickM ? o.cat + ' · logged ' + fmtDate(o.date) : ((INFO[o.title + '|' + o.cat] || INFO[o.title]) ? (INFO[o.title + '|' + o.cat] || INFO[o.title]).meta + ' · ' : '') + o.cat), cta: pickM ? 'Open my entry' : 'See and log', label: (pickM ? 'Open ' : 'See ') + o.title,
                poster: 'flex: none; width: 76px; aspect-ratio: 2 / 3; border-radius: 10px; overflow: hidden; box-shadow: 0 6px 14px rgba(30,35,65,0.2); background: ' + CATS[o.cat].color,
                go: pickM ? () => { remember(); this.setState({ logOpen: false }); this.open(o.id); } : () => { remember(); LIVE.use(o); LIVE.enrich(o).then(() => this.setState({})); this.setState({ logStep: 'preview', logManual: false, title: o.title, cover: o.cover, kind: CATS[o.cat].kind, sub: o.cat, error: '' }); toTop(); } }; })(),
            results: mine.slice(0, 6).map((e) => ({ title: e.title, cat: e.cat, cover: e.cover || '', sub: e.cat + ' · logged ' + fmtDate(e.date), tag: '★ ' + e.rating, badge: badgeS(true), label: 'Open ' + e.title + ' from your log',
                thumb: 'flex: none; width: 40px; height: 60px; border-radius: 6px; overflow: hidden; background: ' + CATS[e.cat].color,
                go: () => { remember(); this.setState({ logOpen: false }); this.open(e.id); } }))
              .concat(fresh.map((c) => ({ title: c.title, cat: c.cat, cover: c.cover, sub: ((INFO[c.title + '|' + c.cat] || INFO[c.title]) ? (INFO[c.title + '|' + c.cat] || INFO[c.title]).meta + ' · ' : '') + c.cat, tag: secLabel(sectionOf(c.cat)), badge: badgeS(false), label: 'See ' + c.title,
                thumb: 'flex: none; width: 40px; height: 60px; border-radius: 6px; overflow: hidden; background: ' + CATS[c.cat].color,
                go: () => { remember(); LIVE.use(c); LIVE.enrich(c).then(() => this.setState({})); this.setState({ logStep: 'preview', logManual: false, title: c.title, cover: c.cover, kind: CATS[c.cat].kind, sub: c.cat, error: '' }); toTop(); } }))).filter((r) => !topPick || r.title !== topPick.title || r.cat !== topPick.cat),
            noResults: !!q && mine.length === 0 && fresh.length === 0 && !(s.live && s.live.loading) && norm(s.logQ).trim().length > 1,
            bg: BACKDROPS[s.title] ? BACKDROPS[s.title][0] : '', bigWord: (s.title || '').split(' ')[0],
            bgStyle: 'position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: ' + (BACKDROPS[s.title] ? BACKDROPS[s.title][1] : '50% 20%'),
            pv: (() => { const inf = INFO[s.title + '|' + s.sub] || INFO[s.title] || {}; return { title: s.title || '', cat: s.sub || '', by: inf.by || '', meta: inf.meta || '', blurb: inf.blurb || '' }; })(),
            toEdit: () => { this.setState({ logStep: 'edit' }); toTop(); },
            nowText: READS.indexOf(s.kind) >= 0 ? 'Reading it now' : 'Watching it now',
            saveText: s.editOf ? 'Save changes' : s.logAgainOf ? 'Save this rewatch' : 'Save to my shelves', canPark: !s.editOf && !s.logAgainOf && !s.fromCurrent, startText: READS.indexOf(s.kind) >= 0 ? 'Reading it now' : 'Watching it now',
            saveWant: () => { if (!(s.title || '').trim()) { this.setState({ error: 'Give it a title first.' }); return; } this.setState({ want: [{ id: 'w' + Date.now(), title: s.title.trim(), cat: sub, cover: s.cover, saved: TODAY }].concat(s.want || []), logOpen: false, logStep: 'search', logQ: '', screen: '', section: 'All', openId: null, curNote: '' }); toTop(); },
            startNow: () => { if (!(s.title || '').trim()) { this.setState({ error: 'Give it a title first.' }); return; } this.setState({ current: [{ id: 'c' + Date.now(), title: s.title.trim(), cat: sub, cover: s.cover, cur: 1, total: 0, unit: READS.indexOf(s.kind) >= 0 ? (s.kind === 'Manga' ? 'Vol' : 'Ch') : 'Ep' }].concat(s.current || []), logOpen: false, logStep: 'search', logQ: '', screen: '', section: 'All', openId: null, curNote: '' }); toTop(); },
            back: () => (editing || s.logStep === 'preview' ? this.setState({ logStep: 'search', error: '' }) : this.setState({ logOpen: false })),
            backLabel: editing ? 'Back to search' : 'Close', backIcon: editing ? 'M15 5l-7 7 7 7' : 'M6 6l12 12M18 6L6 18',
            q: s.logQ || '', setQ: (ev) => { this.setState({ logQ: ev.target.value }); this.liveSearch(ev.target.value); },
            cats: ['All'].concat(SECTION_NAMES).map((n) => { const on = (s.logCat || 'All') === n; return { name: n === 'All' ? 'All' : secLabel(n), pressed: on ? 'true' : 'false', style: chip(on), tab: 'flex: none; padding: 6px 0 10px; border: 0; border-bottom: 3px solid ' + (on ? '#D63A35' : 'transparent') + '; background: transparent; color: ' + (on ? '#1E2341' : '#5F6178') + '; font-size: 14px; font-weight: 700; cursor: pointer; font-family: inherit', pick: () => { this.setState({ logCat: n }); this.liveSearch(s.logQ); } }; }),
            hasMine: mine.length > 0, mineCount: mine.length,
            mine: mine.slice(0, 6).map((e) => ({ title: e.title, cover: e.cover || '', rating: e.rating, meta: e.cat + ' · logged ' + fmtDate(e.date), label: 'Open ' + e.title + ' from your log',
              thumb: 'flex: none; width: 44px; height: 66px; border-radius: 6px; overflow: hidden; background: ' + CATS[e.cat].color,
              open: () => { this.setState({ logOpen: false }); this.open(e.id); } })),
            newTitle: q ? 'Log something new' : 'Pick something to log',
            fresh: fresh.map((c) => ({ title: c.title, cat: c.cat, cover: c.cover, label: 'Log ' + c.title,
              poster: 'position: relative; display: block; aspect-ratio: 2 / 3; border-radius: 8px; overflow: hidden; box-shadow: 0 6px 14px rgba(30,35,65,0.22); background: ' + CATS[c.cat].color,
              pick: () => { this.setState({ logStep: 'edit', logManual: false, title: c.title, cover: c.cover, kind: CATS[c.cat].kind, sub: c.cat, error: '' }); toTop(); } })),
            freshEmpty: fresh.length === 0, freshEmptyText: 'No matches yet. Try another spelling, or log it by hand below.',
            byHandText: q ? 'Log “' + (s.logQ || '').trim() + '” by hand' : 'Log something by hand',
            byHand: () => { this.setState({ logStep: 'edit', logManual: true, title: (s.logQ || '').trim(), cover: '', error: '' }); toTop(); },
            manual: !!s.logManual,
            setTitle: (ev) => { const t = ev.target.value; const m = matchOf(t); this.liveSearch(t);
              if (m) this.setState({ title: t, error: '', cover: m.cover, kind: CATS[m.cat].kind, sub: m.cat, autoMatch: m.title, matchedPic: true, noMatchFor: '' });
              else this.setState(Object.assign({ title: t, error: '', autoMatch: '' }, s.matchedPic ? { cover: '', matchedPic: false } : {})); },
            autoMatch: s.logManual && s.autoMatch ? s.autoMatch : '',
            useMatch: () => this.setState({ title: s.autoMatch, autoMatch: '' }),
            dropMatch: () => this.setState({ cover: '', autoMatch: '', matchedPic: false, noMatchFor: norm(s.title) }),
            change: () => this.setState({ logStep: 'search', logQ: s.logManual ? s.title : s.logQ }),
            cover: s.cover || '', noCover: !s.cover, coverAlt: 'Cover of ' + (s.title || 'your entry'), initial: ((s.title || '').trim()[0] || '+').toUpperCase(),
            bigCover: 'position: relative; flex: none; width: 116px; height: 174px; border-radius: 10px; overflow: hidden; box-shadow: 0 12px 28px rgba(0,0,0,0.45); display: flex; align-items: center; justify-content: center; background: ' + CATS[sub].color,
            typeText: typeLabel, titleText: (s.title || '').trim() || 'New entry',
            rateText: s.rating ? 'out of 5' : 'How was it?',
            rateBig: s.rating ? String(s.rating) : '–',
            rateBar: 'position: absolute; left: 0; top: 0; bottom: 0; border-radius: 2px; background: #D63A35; width: ' + (s.rating / 5 * 100) + '%',
            rateKnob: 'position: absolute; top: -7px; width: 18px; height: 18px; margin-left: -9px; border-radius: 50%; background: #1E2341; left: ' + (s.rating / 5 * 100) + '%; display: ' + (s.rating ? 'block' : 'none'),
            slide: (ev) => { const t = ev.touches && ev.touches[0]; const row = document.getElementById('rate-row'); if (!t || !row) return; const r = row.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (t.clientX - r.left) / r.width)); const v = half ? Math.max(0.5, Math.ceil(f * 10) / 2) : Math.max(1, Math.ceil(f * 5)); if (v !== s.rating) { this.setState({ rating: v, error: '' }); try { navigator.vibrate && navigator.vibrate(5); } catch (e) {} } },
            rateHint: half ? 'Drag across the stars, or tap. Half stars too.' : 'Whole stars only. Change this in Settings.',
            stars: [0, 1, 2, 3, 4].map((i) => ({ fillStyle: starFill(s.rating, i, 52),
              left: () => this.setState({ rating: half ? i + 0.5 : i + 1, error: '' }), right: () => this.setState({ rating: i + 1, error: '' }),
              leftLabel: 'Rate ' + (half ? i + 0.5 : i + 1) + ' stars', rightLabel: 'Rate ' + (i + 1) + ' stars' })),
            kinds: SECTION_NAMES.map((k) => ({ name: secLabel(k), pressed: s.kind === k ? 'true' : 'false', style: chip(s.kind === k), pick: () => this.setState({ kind: k, sub: SECTIONS[k].subs[0], picNote: '' }) })),
            findText: 'Find the ' + secLabel(s.kind).toLowerCase() + ' picture',
            picNote: s.picNote || '',
            findPic: () => this.findPic(),
            hasSubs: SECTIONS[s.kind].subs.length > 1,
            subs: SECTIONS[s.kind].subs.map((n) => ({ name: n, pressed: sub === n ? 'true' : 'false', style: chip(sub === n), pick: () => this.setState({ sub: n }) })),
            isShow,
            statuses: ['finished', 'waiting'].map((k) => ({ name: k === 'finished' ? 'Finished' : 'Waiting for next season', pressed: s.status === k ? 'true' : 'false', style: seg(s.status === k) + '; line-height: 1.2', pick: () => this.setState({ status: k }) })),
            days: [['Today', TODAY], ['Yesterday', YESTERDAY]].map(([n, v]) => ({ name: n, pressed: s.date === v ? 'true' : 'false', style: chip(s.date === v), pick: () => this.setState({ date: v }) })),
            setDate: (ev) => this.setState({ date: ev.target.value }),
            setNote: (ev) => this.setState({ note: ev.target.value })
          },
          set: {
            initial: ((name || '').trim()[0] || '?').toUpperCase(), name: (name || '').trim() || 'Your name', nameValue: name || '',
            since: entries.length + ' logged' + (first ? ' since ' + LONG_MONTHS[Number(first.slice(5, 7)) - 1] + ' ' + first.slice(0, 4) : ''),
            setName: (ev) => this.setState({ displayName: ev.target.value }),
            themes: [['light', 'Light'], ['dark', 'Dark']].map(([k, n]) => ({ name: n, pressed: (s.theme || 'light') === k ? 'true' : 'false', style: seg((s.theme || 'light') === k), pick: () => this.setState({ theme: k }) })),
            darkNote: false,
            ...(() => {
              const tp = (s.topPicks && !Array.isArray(s.topPicks)) ? s.topPicks : {};
              const sp = topSpots(byDate, tp, byRating);
              const slot = TOP_KEYS.indexOf(s.topSlot) >= 0 ? s.topSlot : null;
              const sec = slot ? slot.split(':')[0] : null;
              const setPick = (k, v) => { const p = Object.assign({}, tp); const n = k.split(':')[0]; if (p[n] !== undefined) { if (p[n + ':0'] === undefined) p[n + ':0'] = p[n]; delete p[n]; }
                if (v) p[k] = v; else delete p[k]; this.setState({ topPicks: p, topSlot: null, topQ: '', topLive: null }); };
              const tq = norm(s.topQ || '');
              const mine = sec ? byDate.filter((e) => (CATS[e.cat] || CATS['TV Series']).kind === sec).filter((e) => !tq || norm(e.title).indexOf(tq) >= 0).slice(0, 30) : [];
              const live = sec && s.topLive && s.topLive.q === tq && s.topLive.sec === sec ? s.topLive.items.filter((c) => (CATS[c.cat] || CATS['TV Series']).kind === sec && !byDate.some((e) => norm(e.title) === norm(c.title) && e.cat === c.cat)).slice(0, 12) : [];
              const thumb = (cat) => 'flex: none; width: 32px; height: 48px; border-radius: 5px; overflow: hidden; background: ' + (CATS[cat] ? CATS[cat].color : '#1E2341');
              const cur = slot ? sp[slot] : null;
              const curTitle = cur ? (cur.e ? cur.e.title : cur.ext.title) : '';
              const findLive = (q) => { clearTimeout(this._tlt); const qq = (q || '').trim(); if (qq.length < 2 || typeof LIVE === 'undefined') { this.setState({ topLive: null }); return; }
                const key = norm(q), sc = sec; this.setState({ topLive: { q: key, sec: sc, items: [], loading: true } });
                this._tlt = setTimeout(() => LIVE.search(qq, sc, (items) => { if (norm(this.state.topQ || '') === key) this.setState({ topLive: { q: key, sec: sc, items, loading: true } }); })
                  .then((items) => { if (norm(this.state.topQ || '') === key) this.setState({ topLive: { q: key, sec: sc, items, loading: false } }); }), 350); };
              return {
                topHint: 'Two spots for each section. Home shows one from each section and swaps to the other every 2 hours. Tap a spot, then search any title, logged or not. An empty spot shows your best rated.',
                slots: TOP_KEYS.map((k) => { const n = k.split(':')[0]; const g = sp[k]; const on = slot === k; const name = n === 'Series' ? 'Show' : secLabel(n); const t = g ? (g.e ? g.e.title : g.ext.title) : '';
                  return { cover: g ? ((g.e ? g.e.cover : g.ext.cover) || '') : '', text: name + (g && !g.picked ? ' · auto' : ''), title: t || 'Nothing yet', label: name + ' spot ' + (k.slice(-1) === '0' ? '1' : '2') + (t ? ': ' + t : ', empty'), pressed: on ? 'true' : 'false', shadow: '0 1px 4px rgba(0,0,0,0.6)',
                    style: 'position: relative; display: flex; align-items: flex-end; aspect-ratio: 2 / 3; padding: 0; border-radius: 10px; overflow: hidden; cursor: pointer; font-family: inherit; text-align: left; color: #FFFFFF; border: 0; background: ' + (STACK_COLORS[n] || '#1E2341') + ';' + (on ? ' outline: 3px solid #D63A35; outline-offset: 2px;' : ''),
                    pick: () => this.setState({ topSlot: on ? null : k, topQ: '', topLive: null }) }; }),
                picking: !!slot,
                pickTitle: slot ? 'Choose a top ' + (sec === 'Series' ? 'show' : secLabel(sec).toLowerCase()) : '',
                topQ: s.topQ || '',
                setTopQ: (ev) => { this.setState({ topQ: ev.target.value }); findLive(ev.target.value); },
                closePick: () => this.setState({ topSlot: null, topQ: '', topLive: null }),
                pickList: mine.map((e) => ({ title: e.title, sub: e.cat + ' · ' + e.rating + ' ★' + (curTitle === e.title ? ' · picked' : ''), cover: e.cover || '', thumb: thumb(e.cat), choose: () => setPick(slot, e.id) }))
                  .concat(live.map((c) => ({ title: c.title, sub: [c.cat, 'not logged'].join(' · '), cover: c.cover || '', thumb: thumb(c.cat), choose: () => setPick(slot, { title: c.title, cat: c.cat, cover: c.cover || '' }) }))),
                pickEmpty: !!slot && mine.length === 0 && live.length === 0 && !(s.topLive && s.topLive.loading),
                slotFilled: !!slot && (tp[slot] !== undefined || (slot.slice(-2) === ':0' && tp[slot.split(':')[0]] !== undefined)),
                slotHas: !!slot && !!cur,
                removeSlot: () => setPick(slot, 'none'),
                clearSlot: () => setPick(slot, null),
                hasPicks: Object.keys(tp).length > 0,
                autoTop: () => this.setState({ topPicks: {}, topSlot: null, topLive: null })
              };
            })(),
            modes: [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Match phone']].map(([k, n]) => { const cur = typeof MODE !== 'undefined' ? MODE.get() : 'light'; const on = cur === k;
              return { name: n, pressed: on ? 'true' : 'false', pick: () => { if (typeof MODE !== 'undefined') MODE.set(k); this.setState({}); },
                style: 'min-height: 40px; border: 0; border-radius: 10px; font-family: inherit; font-size: 13px; font-weight: 600; cursor: pointer; ' + (on ? 'background: #FFFFFF; color: #1E2341; box-shadow: 0 1px 3px rgba(30,35,65,0.15)' : 'background: transparent; color: #5F6178') }; }),
            modeNote: typeof MODE !== 'undefined' && MODE.isDark(),
            bgs: Object.keys(BGS).map((k) => { const on = (s.bgKey || 'paper') === k; return { name: BGS[k][0], pressed: on ? 'true' : 'false', pick: () => this.setState({ bgKey: k }),
              swatch: 'display: block; width: 100%; aspect-ratio: 1; border-radius: 14px; background: ' + BGS[k][1] + '; box-shadow: inset 0 0 0 1px rgba(30,35,65,0.15)' + (on ? ', 0 0 0 3px #FFFFFF, 0 0 0 5px #D63A35' : '') }; }),
            motions: [[true, 'On'], [false, 'Off']].map(([k, n]) => ({ name: n, pressed: (s.motion !== false) === k ? 'true' : 'false', style: seg((s.motion !== false) === k), pick: () => this.setState({ motion: k }) })),
            defaults: SECTION_NAMES.map((k) => ({ name: secLabel(k), pressed: (s.defaultKind || 'Anime') === k ? 'true' : 'false', style: chip((s.defaultKind || 'Anime') === k), pick: () => this.setState({ defaultKind: k }) })),
            steps: [[true, 'Half stars'], [false, 'Whole stars']].map(([k, n]) => ({ name: n, pressed: half === k ? 'true' : 'false', style: seg(half === k), pick: () => this.setState({ halfStars: k }) })),
            seriesValue: s.seriesName || '', setSeries: (ev) => this.setState({ seriesName: ev.target.value }),
            importCsv: (ev) => {
              const f = ev.target.files && ev.target.files[0];
              if (!f) return;
              f.text().then((t) => {
                const rows = t.split(/\r?\n/).filter((r) => r.trim());
                const head = (rows[0] || '').toLowerCase();
                const ok = head.indexOf('name') >= 0 && head.indexOf('date') >= 0;
                this.setState({ dataNote: ok ? 'Found ' + (rows.length - 1) + ' films in ' + f.name + '. Films need a section of their own before they can be added, so the preview does not save them.' : 'That file does not look like a Letterboxd export. Use diary.csv or ratings.csv from Letterboxd > Settings > Data.' });
              }).catch(() => this.setState({ dataNote: 'Could not read that file.' }));
            },
            exportData: () => {
              let note = 'Backup ready: ' + entries.length + ' entries in bookmarkd-backup.json.';
              try {
                const blob = new Blob([JSON.stringify({ app: 'bookmarkd', version: 1, saved: new Date().toISOString(), data: STORE.pick(s) }, null, 2)], { type: 'application/json' });
                const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'bookmarkd-backup.json'; document.body.appendChild(a); a.click(); a.remove();
              } catch (err) { note = 'Could not make the file on this browser.'; }
              this.setState({ dataNote: note });
            },
            restore: (ev) => { const f = ev.target.files && ev.target.files[0]; if (!f) return;
              f.text().then((t) => { const j = JSON.parse(t); const d = j && j.app === 'bookmarkd' ? j.data : null; if (!d || !Array.isArray(d.entries)) throw new Error('bad');
                fixCats(d); STORE.absorb(d); this.setState(Object.assign({}, d, { dataNote: 'Restored ' + d.entries.length + ' entries.' })); })
                .catch(() => this.setState({ dataNote: 'That file is not a Bookmark’d backup.' })); },
            resetText: s.resetSure ? 'Tap again' : 'Reset',
            resetSub: s.resetSure ? 'This deletes every entry on this phone' : 'Clear your log and begin fresh',
            reset: () => { if (!s.resetSure) { this.setState({ resetSure: true }); setTimeout(() => this.setState({ resetSure: false }), 5000); return; } STORE.wipe(); location.reload(); },
            cloud: (() => { const on = CLOUD.on(), c = CLOUD.info(), ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
              const pill = (bg, fg) => 'flex: none; padding: 4px 10px; border-radius: 99px; font-size: 12px; font-weight: 700; background: ' + bg + '; color: ' + fg;
              return { on, off: !on, link: CLOUD.link, draft: s.cloudDraft || '', setDraft: (ev) => this.setState({ cloudDraft: ev.target.value }),
                pill: on && !c.err ? pill('#E3F1E6', '#2E7D4A') : pill('rgba(30,35,65,0.08)', '#5F6178'), pillText: on ? (c.err ? 'Needs a look' : 'On') : 'Off',
                status: on ? (c.err || (c.last ? 'Saved ' + c.count + ' entries ' + ago(c.last) + '. It saves again a few seconds after each change.' : 'Turned on. Saving your first copy…')) : 'Keeps a private copy of your log on GitHub, so you can get it back if this phone loses it. One-time setup:',
                note: s.cloudNote || '',
                connect: () => { this.setState({ cloudNote: 'Checking the key…' }); CLOUD.connect(s.cloudDraft, STORE.pick(this.state)).then((err) => this.setState({ cloudNote: err || 'Online backup is on.', cloudDraft: err ? s.cloudDraft : '' })); },
                now: () => { this.setState({ cloudNote: 'Backing up…' }); CLOUD.now(STORE.pick(this.state)).then((ok) => this.setState({ cloudNote: ok ? 'Backed up.' : (CLOUD.info().err || 'Nothing to back up yet.') })); },
                restoreText: s.cloudSure ? 'Tap again to restore' : 'Restore from backup',
                restore: () => { if (!s.cloudSure) { this.setState({ cloudSure: true }); setTimeout(() => this.setState({ cloudSure: false }), 5000); return; }
                  this.setState({ cloudSure: false, cloudNote: 'Restoring…' });
                  CLOUD.pull().then((j) => { const d = j.data; fixCats(d); STORE.absorb(d); this.setState(Object.assign({}, d, { cloudNote: 'Restored ' + d.entries.length + ' entries from ' + new Date(j.saved).toLocaleDateString('en-GB') + '.' })); },
                    () => this.setState({ cloudNote: 'Could not get the backup. Try again.' })); },
                turnOff: () => { CLOUD.off(); this.setState({ cloudNote: 'Online backup is off. Your saved copy stays on GitHub.' }); } }; })(),
            dataNote: s.dataNote || ''
          },
          add: () => {
            if (!(s.title || '').trim()) { this.setState({ error: 'Give it a title first.' }); return; }
            if (!s.rating) { this.setState({ error: 'Pick a rating first.' }); return; }
            const clean = { current: (s.current || []).filter((c) => c.id !== s.fromCurrent), want: (s.want || []).filter((w) => w.id !== s.fromWant) };
            if (s.editOf) {
              const was = entries.find((x) => x.id === s.editOf); if (was && (was.cat !== sub || was.cover !== s.cover)) delete BACKDROPS[was.title];
              const list3 = entries.map((x) => (x.id === s.editOf ? Object.assign({}, x, { title: s.title.trim(), cat: sub, cover: s.cover, rating: s.rating, date: s.date || x.date, note: (s.note || '').trim(), status: isShow ? s.status : undefined }) : x));
              this.setState({ entries: list3, logOpen: false, logStep: 'search', logQ: '', title: '', note: '', rating: 0, error: '', cover: '', openId: s.editOf, editOf: null, picNote: '' });
              toTop(); return;
            }
            if (s.logAgainOf) {
              const list2 = entries.map((x) => (x.id === s.logAgainOf ? Object.assign({}, x, { history: [{ date: x.date, rating: x.rating, note: x.note }].concat(x.history || []), at: Date.now(), date: s.date || TODAY, rating: s.rating, note: (s.note || '').trim(), status: isShow ? s.status : x.status }) : x));
              this.setState(Object.assign(clean, { entries: list2, logOpen: false, logStep: 'search', logQ: '', title: '', note: '', rating: 0, error: '', cover: '', openId: s.logAgainOf, logAgainOf: null, fromCurrent: null, fromWant: null }));
              toTop(); return;
            }
            const e = { id: Date.now(), at: Date.now(), title: s.title.trim(), cat: sub, status: isShow ? s.status : undefined, rating: s.rating, date: s.date || TODAY, note: (s.note || '').trim(), cover: s.cover, tags: [], history: [] };
            this.setState(Object.assign(clean, { fromCurrent: null, fromWant: null }));
            this.setState({ entries: [e].concat(entries), logOpen: false, logStep: 'search', logQ: '', title: '', note: '', rating: 0, error: '', cover: '', section: 'All', filter: 'All', screen: '', openId: e.id });
            toTop();
          }
        };
      })()
    };
  }
}

const TEMPLATE = "\n\n<div style=\"{{theme.root}}\" data-motion=\"{{fx.motion}}\" data-refresh=\"{{fx.refresh}}\" onTouchStart=\"{{fx.tStart}}\" onTouchMove=\"{{fx.tMove}}\" onTouchEnd=\"{{fx.tEnd}}\">\n<sc-if value=\"{{fx.pullOn}}\" hint-placeholder-val=\"{{ false }}\"><div role=\"status\" style=\"{{fx.pullBox}}\"><span style=\"{{fx.spin}}\"><svg width=\"28\" height=\"28\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"57\" cy=\"36\" r=\"6\" fill=\"#D63A35\"></circle><circle cx=\"8\" cy=\"30\" r=\"4.5\" fill=\"#D63A35\"></circle><circle cx=\"32\" cy=\"32\" r=\"25\" fill=\"#D63A35\"></circle><ellipse cx=\"24\" cy=\"30\" rx=\"5.5\" ry=\"7\" fill=\"#FFFFFF\"></ellipse><ellipse cx=\"40\" cy=\"30\" rx=\"5\" ry=\"6.5\" fill=\"#FFFFFF\"></ellipse><path d=\"M25 42q7 5 14 0\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"3\" stroke-linecap=\"round\"></path></svg></span><span style=\"font-size: 13px; font-weight: 600; color: #5F6178\">{{fx.pullText}}</span></div></sc-if>\n<sc-if value=\"{{detailOpen}}\" hint-placeholder-val=\"{{ false }}\">\n<div style=\"position: relative; min-height: 100vh; max-width: 520px; margin: 0 auto; background: var(--bgsolid); color: #1E2341\">\n<div style=\"position: relative; height: 400px; overflow: hidden; background: #1E2341\">\n<sc-if value=\"{{d.backdrop}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{d.backdrop}}\" alt=\"\" style=\"position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: {{d.focus}}\"></sc-if>\n<sc-if value=\"{{d.noBackdrop}}\" hint-placeholder-val=\"{{ false }}\"><span aria-hidden=\"true\" style=\"{{d.tint}}\"><span style=\"{{d.bigWord}}\">{{d.initial}}</span></span></sc-if>\n<div style=\"position: absolute; inset: 0; background: linear-gradient(180deg, rgba(20,24,31,0.45) 0%, rgba(20,24,31,0) 28%, rgba(20,24,31,0) 52%, rgba(20,24,31,0.75) 82%, #14181F 100%)\"></div>\n<div style=\"position: absolute; left: 16px; right: 16px; top: 16px; display: flex; align-items: center; justify-content: space-between\">\n<button type=\"button\" onClick=\"{{closeDetail}}\" aria-label=\"Back\" style=\"width: 44px; height: 44px; border-radius: 99px; border: 0; background: rgba(12,15,20,0.55); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); cursor: pointer; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M15 5l-7 7 7 7\"></path></svg></button>\n<div style=\"padding: 8px 12px; border-radius: 99px; background: rgba(12,15,20,0.55); color: #FFFFFF; font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums\">{{d.position}}</div>\n</div>\n</div>\n<div style=\"position: relative; margin-top: -70px; padding: 0 20px 140px; display: flex; flex-direction: column; gap: 24px\">\n<div style=\"display: flex; gap: 18px; align-items: flex-start\">\n<div style=\"flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 10px; padding-top: 62px\">\n<h1 style=\"margin: 0; font-size: 30px; font-weight: 700; line-height: 1.08; letter-spacing: -0.02em; overflow-wrap: anywhere; text-wrap: balance; color: #FFFFFF\">{{d.title}}</h1>\n<div style=\"display: flex; flex-direction: column; gap: 2px\"><span style=\"font-size: 13px; font-weight: 500; letter-spacing: 0.1em; text-transform: uppercase; color: #8A93A6\">{{d.capsLine}}</span><sc-if value=\"{{d.by}}\" hint-placeholder-val=\"{{ true }}\"><span style=\"font-size: 18px; font-weight: 700; color: #E9E4DA\">{{d.byName}}</span></sc-if></div>\n<div style=\"display: flex; align-items: center; gap: 10px; flex-wrap: wrap\"><span style=\"display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 0 12px; border-radius: 6px; background: #39414F; color: #E9E4DA; font-size: 13px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase\">{{d.secName}}</span><span style=\"font-size: 15px; color: #C9CFDA\">{{d.genreLine}}</span></div>\n</div>\n<div style=\"{{d.posterR}}\"><sc-if value=\"{{d.cover}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{d.cover}}\" alt=\"{{d.coverAlt}}\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if><sc-if value=\"{{d.rating}}\" hint-placeholder-val=\"{{ true }}\"><span class=\"bm-flag\" aria-hidden=\"true\">{{d.rating}}<small>\u2605</small></span></sc-if></div>\n</div>\n<sc-if value=\"{{d.blurb}}\" hint-placeholder-val=\"{{ true }}\"><button type=\"button\" onClick=\"{{d.blurbToggle}}\" aria-expanded=\"{{d.blurbOpen}}\" aria-label=\"{{d.blurbLabel}}\" style=\"{{d.blurbBox}}\">{{d.blurb}}</button></sc-if>\n<section aria-label=\"Your rating\" style=\"display: flex; flex-direction: column; gap: 12px; padding: 18px 0; border-top: 1px solid #262D3A; border-bottom: 1px solid #262D3A\">\n<div style=\"display: flex; align-items: center; justify-content: space-between; gap: 12px\"><span style=\"font-size: 13px; font-weight: 500; letter-spacing: 0.1em; text-transform: uppercase; color: #8A93A6\">Your rating</span><span style=\"font-size: 13px; color: #8A93A6\">{{d.loggedLine}}</span></div>\n<div style=\"display: flex; align-items: center; justify-content: space-between; gap: 12px\"><span role=\"img\" aria-label=\"{{d.ratingLabel}}\"><span style=\"display: flex; gap: 3px\"><sc-for list=\"{{d.stars}}\" as=\"st\" hint-placeholder-count=\"5\"><svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z\" fill=\"{{st.fill}}\"></path></svg></sc-for></span></span><span style=\"font-size: 30px; font-weight: 300; color: #C9CFDA; font-variant-numeric: tabular-nums\">{{d.ratingNum}}</span></div>\n<div role=\"group\" aria-label=\"Actions\" style=\"display: flex; gap: 8px\"><button type=\"button\" onClick=\"{{toggleLike}}\" aria-pressed=\"{{d.likedPressed}}\" style=\"{{d.pillStyle}}\"><svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 20s-7-4.4-9.2-8.6C1.3 8.4 3 5 6.4 5c2 0 3.3 1.1 4 2.3h3.2C14.3 6.1 15.6 5 17.6 5 21 5 22.7 8.4 21.2 11.4 19 15.6 12 20 12 20z\" fill=\"{{d.heartFill}}\" stroke=\"#D63A35\" stroke-width=\"2\"></path></svg><span>{{d.likeText}}</span></button><button type=\"button\" onClick=\"{{toggleStatus}}\" aria-pressed=\"{{d.waitPressed}}\" style=\"{{d.pillStyle}}\"><svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"{{d.statusIcon}}\"></path></svg><span>{{d.statusText}}</span></button></div>\n</section>\n<button type=\"button\" onClick=\"{{dx.edit}}\" aria-label=\"Rate, review, edit and more\" style=\"display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 0 14px; border: 0; border-radius: 12px; background: #39414F; color: #E9E4DA; font: inherit; font-size: 16px; text-align: left; cursor: pointer\"><span aria-hidden=\"true\" style=\"flex: none; width: 30px; height: 30px; border-radius: 99px; background: #D63A35; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"#F3EADB\"><path d=\"M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z\"></path></svg></span><span style=\"flex: 1 1 auto\">Rate, review, edit + more</span><span aria-hidden=\"true\" style=\"letter-spacing: 2px; color: #8A93A6\">\u2022\u2022\u2022</span></button>\n<sc-if value=\"{{d.note}}\" hint-placeholder-val=\"{{ true }}\"><section style=\"display: flex; flex-direction: column; gap: 10px\"><div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">My review</h2></div><p style=\"margin: 0; font-size: 17px; line-height: 1.5\">\u201c{{d.note}}\u201d</p><div style=\"font-size: 13px; color: #5F6178\">Logged {{d.dateText}}</div></section></sc-if>\n<sc-if value=\"{{dx.isWaiting}}\" hint-placeholder-val=\"{{ false }}\">\n<div style=\"display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-radius: 14px; background: #FFFFFF\"><svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#D63A35\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0\"></path></svg><span style=\"flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px\"><span style=\"font-weight: 600\">Remind me when it returns</span><span style=\"font-size: 12px; color: #5F6178\">{{dx.remindSub}}</span></span><button type=\"button\" role=\"switch\" onClick=\"{{dx.toggleRemind}}\" aria-checked=\"{{dx.remindOn}}\" aria-label=\"Remind me when it returns\" style=\"{{dx.track}}\"><span style=\"{{dx.knob}}\"></span></button></div>\n</sc-if>\n<div style=\"display: flex; gap: 8px; flex-wrap: wrap\"><button type=\"button\" onClick=\"{{dx.edit}}\" aria-label=\"Edit this entry\" style=\"min-height: 40px; padding: 0 16px; border-radius: 99px; font-size: 14px; font-weight: 700; cursor: pointer; font-family: inherit; border: 0; background: #FFFFFF; color: #1E2341\">Edit type, picture or details</button><button type=\"button\" onClick=\"{{dx.remove}}\" style=\"min-height: 40px; padding: 0 16px; border-radius: 99px; font-size: 14px; font-weight: 700; cursor: pointer; font-family: inherit; border: 1px solid rgba(30,35,65,0.2); background: transparent; color: {{dx.delColor}}\">{{dx.delText}}</button></div>\n<sc-if value=\"{{dx.hasStills}}\" hint-placeholder-val=\"{{ false }}\"><section aria-label=\"From the show\" style=\"display: flex; flex-direction: column; gap: 12px\"><div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">From the show</h2><span style=\"font-size: 13px; color: #5F6178\">{{dx.showStatus}}</span></div>\n<div role=\"group\" aria-label=\"Layout to try\" style=\"display: flex; align-items: center; gap: 6px\"><span style=\"font-size: 12px; color: #5F6178; margin-right: 4px\">Try a layout</span><sc-for list=\"{{dx.lays}}\" as=\"ly\" hint-placeholder-count=\"3\"><button type=\"button\" onClick=\"{{ly.pick}}\" aria-pressed=\"{{ly.on}}\" style=\"{{ly.style}}\">{{ly.name}}</button></sc-for></div>\n<sc-if value=\"{{dx.layA}}\" hint-placeholder-val=\"{{ true }}\"><button type=\"button\" data-still=\"{{dx.sel.big}}\" data-cap=\"{{dx.sel.cap}}\" aria-label=\"{{dx.sel.label}}\" style=\"position: relative; display: block; padding: 0; border: 0; overflow: hidden; background: #1E2341; cursor: pointer; width: 100%; aspect-ratio: 16 / 9; border-radius: 12px\"><img src=\"{{dx.sel.big}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"><span style=\"position: absolute; left: 0; right: 0; bottom: 0; padding: 30px 12px 10px; display: flex; flex-direction: column; gap: 1px; text-align: left; background: linear-gradient(180deg, rgba(10,12,18,0) 0%, rgba(10,12,18,0.88) 100%); color: #FFFFFF\"><sc-if value=\"{{dx.sel.ep}}\" hint-placeholder-val=\"{{ true }}\"><span style=\"font-size: 11px; font-weight: 700; letter-spacing: 0.05em; color: #F4B5A8\">{{dx.sel.ep}}</span></sc-if><span style=\"font-size: 18px; font-weight: 700\">{{dx.sel.title}}</span></span></button>\n<div style=\"display: flex; gap: 6px; overflow-x: auto; margin: 0 -20px; padding: 3px 20px; scrollbar-width: none\"><sc-for list=\"{{dx.stills}}\" as=\"sl\" hint-placeholder-count=\"5\"><button type=\"button\" onClick=\"{{sl.pick}}\" data-ref=\"{{sl.big}}\" data-cap=\"{{sl.cap}}\" aria-label=\"Show {{sl.label}}\" aria-pressed=\"{{sl.on}}\" style=\"{{sl.thumb}}\"><img src=\"{{sl.url}}\" alt=\"\" loading=\"lazy\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></button></sc-for></div>\n<span style=\"font-size: 12px; color: #5F6178\">Tap a small picture to show it big, tap the big one for full screen.</span></sc-if>\n<sc-if value=\"{{dx.layB}}\" hint-placeholder-val=\"{{ false }}\"><div style=\"display: grid; grid-template-columns: 2fr 1fr; grid-template-rows: 1fr 1fr; gap: 6px; aspect-ratio: 16 / 10\"><sc-for list=\"{{dx.mosaic}}\" as=\"mo\" hint-placeholder-count=\"3\"><button type=\"button\" data-still=\"{{mo.big}}\" data-cap=\"{{mo.cap}}\" aria-label=\"{{mo.label}}\" style=\"{{mo.cell}}\"><img src=\"{{mo.src}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"><sc-if value=\"{{mo.first}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"position: absolute; left: 0; right: 0; bottom: 0; padding: 30px 12px 10px; display: flex; flex-direction: column; gap: 1px; text-align: left; background: linear-gradient(180deg, rgba(10,12,18,0) 0%, rgba(10,12,18,0.88) 100%); color: #FFFFFF\"><sc-if value=\"{{mo.ep}}\" hint-placeholder-val=\"{{ true }}\"><span style=\"font-size: 11px; font-weight: 700; letter-spacing: 0.05em; color: #F4B5A8\">{{mo.ep}}</span></sc-if><span style=\"font-size: 15px; font-weight: 700\">{{mo.title}}</span></span></sc-if><sc-if value=\"{{mo.more}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(20,24,31,0.6); color: #FFFFFF; font-size: 20px; font-weight: 700\">{{mo.moreText}}</span></sc-if></button></sc-for></div><sc-for list=\"{{dx.stills}}\" as=\"sl\" hint-placeholder-count=\"0\"><span hidden data-ref=\"{{sl.big}}\" data-cap=\"{{sl.cap}}\"></span></sc-for>\n<span style=\"font-size: 12px; color: #5F6178\">Tap any picture for full screen, then swipe through them all.</span></sc-if>\n<sc-if value=\"{{dx.layC}}\" hint-placeholder-val=\"{{ false }}\"><div style=\"display: flex; flex-direction: column; gap: 10px\"><sc-for list=\"{{dx.epRows}}\" as=\"er\" hint-placeholder-count=\"4\"><button type=\"button\" data-still=\"{{er.big}}\" data-cap=\"{{er.cap}}\" aria-label=\"{{er.label}}\" style=\"display: flex; align-items: center; gap: 12px; padding: 0; border: 0; background: transparent; text-align: left; cursor: pointer; font-family: inherit; color: inherit\"><span style=\"position: relative; display: block; padding: 0; border: 0; overflow: hidden; background: #1E2341; cursor: pointer; flex: none; width: 128px; aspect-ratio: 16 / 9; border-radius: 8px\"><img src=\"{{er.url}}\" alt=\"\" loading=\"lazy\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></span><span style=\"min-width: 0; display: flex; flex-direction: column; gap: 1px\"><span style=\"font-size: 11px; font-weight: 700; letter-spacing: 0.05em; color: #F4B5A8\">{{er.ep}}</span><span style=\"font-size: 15px; font-weight: 700; color: #1E2341; white-space: nowrap; overflow: hidden; text-overflow: ellipsis\">{{er.title}}</span><span style=\"font-size: 12px; color: #5F6178\">{{er.sub}}</span></span></button></sc-for></div>\n<sc-if value=\"{{dx.epMore}}\" hint-placeholder-val=\"{{ true }}\"><button type=\"button\" onClick=\"{{dx.epToggle}}\" style=\"align-self: flex-start; padding: 6px 0; border: 0; background: transparent; color: #D63A35; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer\">{{dx.epMoreText}}</button></sc-if></sc-if>\n</section></sc-if>\n<section style=\"display: flex; flex-direction: column; gap: 10px\"><div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">{{dx.historyTitle}}</h2><button type=\"button\" onClick=\"{{dx.logAgain}}\" style=\"min-height: 36px; padding: 0 14px; border: 0; border-radius: 99px; background: #D63A35; color: #FFFFFF; font-size: 13px; font-weight: 600; cursor: pointer\">{{dx.againText}}</button></div>\n<sc-for list=\"{{dx.history}}\" as=\"hi\" hint-placeholder-count=\"1\"><div style=\"display: flex; align-items: flex-start; gap: 12px; padding: 6px 0\"><span style=\"flex: none; width: 10px; height: 10px; margin-top: 6px; border-radius: 99px; background: #D63A35\"></span><span style=\"display: flex; flex-direction: column; gap: 3px\"><span style=\"display: flex; align-items: center; gap: 8px\"><span style=\"font-weight: 600\">{{hi.date}}</span><span style=\"{{hi.badgeStyle}}\">{{hi.badge}}</span><span style=\"font-size: 13px; color: #5F6178\">{{hi.rating}} \u2605</span></span><sc-if value=\"{{hi.note}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"font-size: 14px; color: #5F6178\">\u201c{{hi.note}}\u201d</span></sc-if></span></div></sc-for>\n</section>\n<section style=\"display: flex; flex-direction: column; gap: 10px\"><div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">Tags</h2></div>\n<div style=\"display: flex; gap: 6px; flex-wrap: wrap; align-items: center\"><sc-for list=\"{{dx.tags}}\" as=\"tg\" hint-placeholder-count=\"2\"><button type=\"button\" onClick=\"{{tg.remove}}\" aria-label=\"{{tg.label}}\" style=\"display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px; border: 0; border-radius: 99px; background: #1E2341; color: #FFFFFF; font-size: 13px; font-weight: 600; cursor: pointer\">#{{tg.name}}<svg width=\"10\" height=\"10\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"3\" stroke-linecap=\"round\"><path d=\"M6 6l12 12M18 6L6 18\"></path></svg></button></sc-for>\n<sc-for list=\"{{dx.suggest}}\" as=\"sg\" hint-placeholder-count=\"3\"><button type=\"button\" onClick=\"{{sg.add}}\" style=\"min-height: 36px; padding: 0 12px; border-radius: 99px; border: 1.5px dashed rgba(30,35,65,0.35); background: transparent; color: #1E2341; font-size: 13px; font-weight: 600; cursor: pointer\">+ {{sg.name}}</button></sc-for></div>\n<div style=\"display: flex; gap: 8px\"><label for=\"tag-in\" style=\"position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)\">New tag</label><input id=\"tag-in\" type=\"text\" value=\"{{dx.draft}}\" onInput=\"{{dx.setDraft}}\" placeholder=\"Your own tag\" style=\"flex: 1 1 auto; min-width: 0; height: 42px; padding: 0 14px; border-radius: 99px; border: 1.5px solid rgba(30,35,65,0.18); background: #FFFFFF; color: #1E2341; font-size: 15px; font-family: inherit\"><button type=\"button\" onClick=\"{{dx.addDraft}}\" style=\"flex: none; min-height: 42px; padding: 0 16px; border: 0; border-radius: 99px; background: #1E2341; color: #FFFFFF; font-size: 14px; font-weight: 600; cursor: pointer\">Add</button></div>\n</section>\n<section style=\"display: flex; flex-direction: column; gap: 12px\"><div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">Details</h2></div>\n<div style=\"display: flex; flex-wrap: wrap; gap: 8px\"><sc-for list=\"{{d.genres}}\" as=\"g\" hint-placeholder-count=\"2\"><span style=\"display: inline-flex; align-items: center; min-height: 34px; padding: 0 14px; border-radius: 8px; background: #FFFFFF; font-size: 14px\">{{g.name}}</span></sc-for></div>\n<div style=\"display: grid; grid-template-columns: auto 1fr; gap: 8px 16px; font-size: 14px\"><span style=\"color: #5F6178\">Type</span><span>{{d.cat}}</span><span style=\"color: #5F6178\">Logged</span><span>{{d.dateText}}</span><span style=\"color: #5F6178\">Status</span><span>{{d.statusLong}}</span></div>\n</section>\n</div>\n</div>\n<nav aria-label=\"Main\" style=\"position: sticky; bottom: 18px; z-index: 50; width: fit-content; margin: 0 auto 14px; display: flex; align-items: center; gap: 2px; padding: 5px; border-radius: 99px; background: #FFFFFF; box-shadow: 0 10px 26px rgba(30,35,65,0.22)\"><button type=\"button\" onClick=\"{{d.goPrev}}\" aria-label=\"Previous entry\" style=\"width: 56px; height: 48px; border: 0; border-radius: 99px; background: transparent; cursor: pointer; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M15 5l-7 7 7 7\"></path></svg></button><button type=\"button\" onClick=\"{{homeFromEntry}}\" aria-label=\"Home\" style=\"width: 56px; height: 48px; border: 0; border-radius: 99px; cursor: pointer; background: transparent; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"23\" height=\"23\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.1\" stroke-linejoin=\"round\"><path d=\"M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5H15v-5.5h-6v5.5H5.5A1.5 1.5 0 0 1 4 19z\"></path></svg></button><button type=\"button\" onClick=\"{{openLog}}\" aria-label=\"Search or log\" style=\"width: 52px; height: 52px; border: 0; border-radius: 99px; background: #D63A35; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 6px 16px rgba(214,58,53,0.4)\"><svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"2.6\" stroke-linecap=\"round\"><path d=\"M12 5v14M5 12h14\"></path></svg></button><button type=\"button\" onClick=\"{{d.goNext}}\" aria-label=\"Next entry\" style=\"width: 56px; height: 48px; border: 0; border-radius: 99px; background: transparent; cursor: pointer; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M9 5l7 7-7 7\"></path></svg></button></nav>\n</sc-if>\n<sc-if value=\"{{listOpen}}\" hint-placeholder-val=\"{{ true }}\">\n<div style=\"position: relative; max-width: 520px; margin: 0 auto; padding: 18px 20px 36px; box-sizing: border-box; display: flex; flex-direction: column; gap: 36px\">\n<sc-if value=\"{{homeOn}}\" hint-placeholder-val=\"{{ true }}\"><sc-if value=\"{{lastCard.has}}\" hint-placeholder-val=\"{{ true }}\"><div class=\"lb-hero\" aria-hidden=\"true\"><sc-if value=\"{{lastCard.img}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{lastCard.img}}\" alt=\"\" style=\"object-position: {{lastCard.focus}}\"></sc-if><sc-if value=\"{{lastCard.noImg}}\" hint-placeholder-val=\"{{ false }}\"><span class=\"w\">{{lastCard.word}}</span></sc-if></div></sc-if></sc-if>\n<header style=\"display: flex; flex-direction: column; gap: 14px\">\n<div style=\"display: grid; grid-template-columns: 44px minmax(0, 1fr) 44px; align-items: center; gap: 12px\">\n<button type=\"button\" onClick=\"{{openSettings}}\" aria-label=\"Settings\" style=\"width: 44px; height: 44px; border-radius: 12px; border: 1.5px solid rgba(30,35,65,0.14); background: #FFFFFF; cursor: pointer; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.2\" stroke-linecap=\"round\"><path d=\"M4 6h16M4 12h16M4 18h16M15 4v4M9 10v4M17 16v4\"></path></svg></button>\n<div style=\"display: flex; align-items: center; justify-content: center; gap: 8px; min-width: 0; font-weight: 700; font-size: 20px; letter-spacing: -0.01em\"><svg width=\"24\" height=\"24\" viewBox=\"0 0 100 100\" aria-hidden=\"true\" style=\"flex: none\"><rect width=\"100\" height=\"100\" rx=\"24\" fill=\"#1E2341\"/><path d=\"M33 18h34v64L50 68 33 82z\" fill=\"#D63A35\"/><path d=\"M50 30l4.7 9.6 10.6 1.5-7.7 7.5 1.8 10.5L50 54.1l-9.4 5 1.8-10.5-7.7-7.5 10.6-1.5z\" fill=\"#F3EADB\"/></svg><span style=\"overflow: hidden; text-overflow: ellipsis; white-space: nowrap\">{{prof.name}}</span></div>\n<button type=\"button\" onClick=\"{{openLog}}\" aria-label=\"Search or log something\" style=\"width: 44px; height: 44px; border-radius: 12px; border: 1.5px solid rgba(30,35,65,0.14); background: #FFFFFF; cursor: pointer; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.2\" stroke-linecap=\"round\"><circle cx=\"11\" cy=\"11\" r=\"6.5\"></circle><path d=\"M16 16l4.5 4.5\"></path></svg></button>\n</div>\n<div role=\"tablist\" aria-label=\"Pages\" style=\"position: relative; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; padding: 4px; border-radius: 14px; background: #EFE6D6\"><span aria-hidden=\"true\" class=\"bm-rib\" style=\"{{tabRib}}\"></span><sc-for list=\"{{topTabs}}\" as=\"tt\" hint-placeholder-count=\"4\"><button type=\"button\" role=\"tab\" onClick=\"{{tt.pick}}\" aria-selected=\"{{tt.sel}}\" style=\"{{tt.style}}\">{{tt.name}}</button></sc-for></div>\n<sc-if value=\"{{yearOn}}\" hint-placeholder-val=\"{{ false }}\"><button type=\"button\" onClick=\"{{goHome}}\" aria-label=\"Back to home\" style=\"display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0; border: 0; background: transparent; color: #1E2341; font-size: 15px; font-weight: 600; cursor: pointer\"><svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M15 5l-7 7 7 7\"></path></svg>Home</button></sc-if>\n<sc-if value=\"{{sectionOn}}\" hint-placeholder-val=\"{{ false }}\"><button type=\"button\" onClick=\"{{goHome}}\" aria-label=\"Back to home\" style=\"display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0; border: 0; background: transparent; color: #1E2341; font-size: 15px; font-weight: 600; cursor: pointer\"><svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M15 5l-7 7 7 7\"></path></svg>Home</button></sc-if>\n<sc-if value=\"{{settingsOn}}\" hint-placeholder-val=\"{{ false }}\"><h1 style=\"margin: 0; font-size: 26px; font-weight: 600; letter-spacing: -0.01em\">Settings</h1></sc-if>\n</header>\n<sc-if value=\"{{homeOn}}\" hint-placeholder-val=\"{{ true }}\">\n<sc-if value=\"{{lastCard.has}}\" hint-placeholder-val=\"{{ true }}\"><div class=\"lb-now\"><small>Last logged \u00b7 {{lastCard.date}}</small><button type=\"button\" class=\"t\" onClick=\"{{lastCard.open}}\" aria-label=\"{{lastCard.label}}\">{{lastCard.title}}</button><span class=\"c\"><span class=\"r\">\u2605 {{lastCard.rating}}</span><span>{{lastCard.cat}}</span></span></div></sc-if>\n<sc-if value=\"{{topFour.length}}\" hint-placeholder-val=\"{{ true }}\"><section id=\"top4\" aria-label=\"Top 4\" style=\"display: flex; flex-direction: column; gap: 14px\">\n<div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">My top 4</h2><span style=\"font-size: 13px; color: #5F6178\">{{topNote}}</span></div>\n<div style=\"display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px\">\n<sc-for list=\"{{topFour}}\" as=\"c\" hint-placeholder-count=\"4\">\n<button type=\"button\" data-rise onClick=\"{{c.open}}\" aria-label=\"{{c.label}}\" style=\"flex: none; width: auto; display: flex; flex-direction: column; gap: 8px; padding: 0; border: 0; background: transparent; color: #1E2341; text-align: left; cursor: pointer; min-width: 0\">\n<span style=\"{{c.poster}}\"><sc-if value=\"{{c.cover}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{c.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if><sc-if value=\"{{c.noCover}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"display: block; padding: 8px; font-size: 12px; font-weight: 600; color: #F3EADB\">{{c.title}}</span></sc-if></span>\n<span style=\"display: flex; align-items: center; gap: 4px; font-size: 13px; color: #5F6178\"><sc-if value=\"{{c.hasRating}}\" hint-placeholder-val=\"{{ true }}\"><svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z\" fill=\"#D63A35\"></path></svg></sc-if>{{c.rating}}{{c.sub}}</span>\n</button>\n</sc-for>\n</div>\n</section></sc-if>\n<bm-light><div class=\"lb-sheet\">\n<section aria-label=\"Recent activity\" style=\"display: flex; flex-direction: column; gap: 12px\">\n<div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">Recent activity</h2><button type=\"button\" onClick=\"{{prof.openDiary}}\" style=\"border: 0; background: transparent; padding: 0; min-height: 32px; color: #D63A35; font-size: 14px; font-weight: 600; cursor: pointer; font-family: inherit\">Diary</button></div>\n<sc-if value=\"{{prof.hasRecent}}\" hint-placeholder-val=\"{{ true }}\"><div style=\"display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 9px\"><sc-for list=\"{{prof.recent}}\" as=\"r\" hint-placeholder-count=\"4\"><button type=\"button\" onClick=\"{{r.open}}\" aria-label=\"{{r.label}}\" style=\"display: flex; flex-direction: column; gap: 6px; padding: 0; border: 0; background: transparent; cursor: pointer; text-align: left; min-width: 0; font-family: inherit\"><span style=\"{{r.poster}}\"><sc-if value=\"{{r.cover}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{r.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if><sc-if value=\"{{r.noCover}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"display: block; padding: 7px; font-size: 11px; font-weight: 600; color: #F3EADB; line-height: 1.2\">{{r.title}}</span></sc-if></span><span aria-hidden=\"true\" style=\"font-size: 12px; color: #D63A35; letter-spacing: -0.5px\">{{r.stars}}</span></button></sc-for></div>\n<button type=\"button\" onClick=\"{{prof.more}}\" style=\"display: flex; align-items: center; justify-content: space-between; min-height: 52px; padding: 0 16px; border: 0; border-radius: 12px; background: #FFFFFF; color: #1E2341; font-size: 15px; font-weight: 600; cursor: pointer; font-family: inherit\">More activity<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#5F6178\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M9 5l7 7-7 7\"></path></svg></button></sc-if>\n<sc-if value=\"{{prof.noRecent}}\" hint-placeholder-val=\"{{ false }}\"><div style=\"padding: 14px 16px; border-radius: 12px; background: #FFFFFF; font-size: 14px; color: #5F6178; line-height: 1.45\">Nothing logged yet. Tap + to log your first.</div></sc-if>\n</section>\n<sc-if value=\"{{prof.hasRecent}}\" hint-placeholder-val=\"{{ true }}\"><section aria-label=\"Ratings\" style=\"display: flex; flex-direction: column; gap: 12px\">\n<div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">Ratings</h2><span style=\"font-size: 13px; color: #5F6178\">{{prof.rated}}</span></div>\n<div role=\"group\" aria-label=\"Ratings. Tap a bar to see those titles\" style=\"display: flex; align-items: flex-end; gap: 8px\"><span aria-hidden=\"true\" style=\"font-size: 12px; color: #D63A35\">\u2605</span><div style=\"flex: 1 1 auto; display: flex; align-items: flex-end; gap: 3px; height: 64px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><sc-for list=\"{{prof.bars}}\" as=\"b\" hint-placeholder-count=\"10\"><button type=\"button\" onClick=\"{{b.pick}}\" aria-label=\"{{b.label}}\" aria-pressed=\"{{b.pressed}}\" style=\"flex: 1 1 0; height: 100%; min-width: 0; padding: 0; border: 0; background: transparent; cursor: pointer; display: flex; align-items: flex-end\"><span style=\"{{b.style}}\"></span></button></sc-for></div><span aria-hidden=\"true\" style=\"font-size: 12px; color: #D63A35; letter-spacing: -0.5px\">\u2605\u2605\u2605\u2605\u2605</span></div>\n<div style=\"display: flex; justify-content: space-between; font-size: 12px; color: #5F6178\"><span>{{prof.common}}</span><span>{{prof.avgText}}</span></div>\n<sc-if value=\"{{prof.picked}}\" hint-placeholder-val=\"{{ false }}\"><div role=\"region\" aria-label=\"{{prof.pickTitle}}\" style=\"display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 14px; background: #FFFFFF\"><div style=\"display: flex; align-items: center; justify-content: space-between; gap: 10px\"><span style=\"font-size: 15px; font-weight: 700; color: #1E2341\">{{prof.pickTitle}}</span><span style=\"display: flex; align-items: center; gap: 10px\"><span style=\"font-size: 13px; font-weight: 600; color: #D63A35\">{{prof.pickCount}}</span><button type=\"button\" onClick=\"{{prof.closePick}}\" aria-label=\"Close\" style=\"width: 32px; height: 32px; border: 0; border-radius: 99px; background: rgba(30,35,65,0.08); color: #1E2341; font-size: 16px; cursor: pointer; font-family: inherit\">\u2715</button></span></div><sc-for list=\"{{prof.pickList}}\" as=\"pk\" hint-placeholder-count=\"2\"><button type=\"button\" onClick=\"{{pk.open}}\" aria-label=\"Open {{pk.title}}\" style=\"display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 4px 0; border: 0; border-top: 1px solid rgba(30,35,65,0.08); background: transparent; color: #1E2341; text-align: left; cursor: pointer; font-family: inherit\"><span style=\"{{pk.thumb}}\"><sc-if value=\"{{pk.cover}}\" hint-placeholder-val=\"{{ false }}\"><img src=\"{{pk.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if></span><span style=\"flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px\"><span style=\"font-size: 14px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap\">{{pk.title}}</span><span style=\"font-size: 12px; color: #5F6178\">{{pk.sub}}</span></span></button></sc-for><sc-if value=\"{{prof.pickNone}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"font-size: 13px; color: #5F6178\">Nothing rated this yet.</span></sc-if></div></sc-if>\n</section></sc-if>\n<sc-if value=\"{{yr.total}}\" hint-placeholder-val=\"{{ true }}\"><button type=\"button\" data-rise onClick=\"{{openYear}}\" style=\"position: relative; display: block; height: 150px; padding: 0; border: 0; border-radius: 14px; overflow: hidden; background: #1E2341; color: #FFFFFF; text-align: left; cursor: pointer; font-family: inherit\">\n<sc-if value=\"{{yearCard.img}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{yearCard.img}}\" alt=\"\" style=\"{{yearCard.imgStyle}}\"></sc-if>\n<span style=\"position: absolute; inset: 0; background: linear-gradient(90deg, rgba(30,35,65,0.95) 0%, rgba(30,35,65,0.4) 100%)\"></span>\n<span style=\"position: absolute; left: 18px; right: 18px; bottom: 16px; display: flex; flex-direction: column; gap: 2px\"><span style=\"font-size: 12px; font-weight: 600; letter-spacing: 0.14em; color: #F4B5A8\">YOUR YEAR</span><span style=\"font-size: 28px; font-weight: 600\">{{yearCard.title}}</span><span style=\"font-size: 13px; color: #DCDDEA\">{{yearCard.sub}}</span></span>\n</button></sc-if>\n<section aria-label=\"Profile\" style=\"display: flex; flex-direction: column; align-items: center; gap: 12px; padding-top: 4px\">\n<button type=\"button\" onClick=\"{{pokeMascot}}\" aria-label=\"Say hi to Tsuki\" style=\"width: 98px; height: 98px; padding: 0; border-radius: 50%; border: 3px solid #D63A35; background: #FFFFFF; display: flex; align-items: center; justify-content: center; cursor: pointer\"><svg width=\"74\" height=\"74\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"57\" cy=\"36\" r=\"6\" fill=\"#D63A35\"></circle><circle cx=\"8\" cy=\"30\" r=\"4.5\" fill=\"#D63A35\"></circle><circle cx=\"32\" cy=\"32\" r=\"25\" fill=\"#D63A35\"></circle><ellipse cx=\"{{mascot.lx}}\" cy=\"{{mascot.ly}}\" rx=\"5.5\" ry=\"7\" fill=\"#FFFFFF\"></ellipse><ellipse cx=\"{{mascot.rx}}\" cy=\"{{mascot.ry}}\" rx=\"5\" ry=\"6.5\" fill=\"#FFFFFF\"></ellipse></svg></button>\n<sc-if value=\"{{mascot.said}}\" hint-placeholder-val=\"{{ false }}\"><div role=\"status\" style=\"padding: 8px 12px; border-radius: 14px; background: #1E2341; color: #F3EADB; font-size: 13px; line-height: 1.3\">{{mascot.said}}</div></sc-if>\n<div style=\"display: flex; flex-wrap: wrap; justify-content: center; gap: 8px\"><sc-for list=\"{{prof.stats}}\" as=\"ps\" hint-placeholder-count=\"3\"><span style=\"font-size: 13px; font-weight: 600; padding: 7px 12px; border-radius: 99px; background: #FFFFFF\"><span style=\"color: #D63A35\">{{ps.n}}</span> {{ps.label}}</span></sc-for></div>\n</section>\n</div></bm-light>\n</sc-if>\n<sc-if value=\"{{shelvesOn}}\" hint-placeholder-val=\"{{ false }}\">\n<section aria-label=\"Shelves\" style=\"display: flex; flex-direction: column; gap: 18px; margin-top: -12px\">\n<div class=\"lb-secs\"><sc-for list=\"{{shv.cards}}\" as=\"sc\" hint-placeholder-count=\"4\"><button type=\"button\" onClick=\"{{sc.open}}\" style=\"{{sc.bg}}\"><sc-if value=\"{{sc.img}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{sc.img}}\" alt=\"\"></sc-if><span>{{sc.name}}</span><small>{{sc.sub}}</small></button></sc-for></div>\n<div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">Everything</h2><span style=\"font-size: 13px; color: #5F6178\">{{shv.count}}</span></div>\n<div role=\"group\" aria-label=\"Filter\" style=\"display: flex; gap: 6px; flex-wrap: wrap; margin-top: -6px\"><sc-for list=\"{{shv.chips}}\" as=\"ch\" hint-placeholder-count=\"3\"><button type=\"button\" onClick=\"{{ch.pick}}\" aria-pressed=\"{{ch.pressed}}\" style=\"{{ch.style}}\">{{ch.name}}</button></sc-for></div>\n<sc-if value=\"{{shv.has}}\" hint-placeholder-val=\"{{ true }}\"><div style=\"display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px\"><sc-for list=\"{{shv.items}}\" as=\"si\" hint-placeholder-count=\"6\"><button type=\"button\" onClick=\"{{si.open}}\" aria-label=\"{{si.label}}\" style=\"display: flex; flex-direction: column; gap: 5px; padding: 0; border: 0; background: transparent; cursor: pointer; text-align: left; min-width: 0; font-family: inherit\"><span style=\"{{si.poster}}\"><sc-if value=\"{{si.cover}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{si.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if><sc-if value=\"{{si.noCover}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"display: block; padding: 7px; font-size: 11px; font-weight: 600; color: #F3EADB; line-height: 1.2\">{{si.title}}</span></sc-if></span><span aria-hidden=\"true\" style=\"font-size: 12px; color: #D63A35; letter-spacing: -0.5px\">{{si.stars}}</span></button></sc-for></div></sc-if>\n<sc-if value=\"{{shv.empty}}\" hint-placeholder-val=\"{{ false }}\"><div style=\"padding: 14px 16px; border-radius: 12px; background: #FFFFFF; font-size: 14px; color: #5F6178\">{{shv.emptyText}}</div></sc-if>\n</section>\n</sc-if>\n<sc-if value=\"{{wantOn}}\" hint-placeholder-val=\"{{ false }}\">\n<div class=\"lb-big\" style=\"margin-top: -10px\"><b>{{wantPage.total}}</b><span>on the go<small>{{wantPage.sub}}</small></span></div>\n<bm-light><div class=\"lb-sheet\" style=\"gap: 14px; margin-top: 0\">\n<section aria-label=\"Want to\" style=\"display: flex; flex-direction: column; gap: 14px\">\n<sc-for list=\"{{wantPage.groups}}\" as=\"wg\" hint-placeholder-count=\"3\">\n<div style=\"display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px\">\n<div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">{{wg.name}}</h2><span style=\"font-size: 13px; color: #5F6178\">{{wg.count}}</span></div>\n<sc-for list=\"{{wg.items}}\" as=\"wi\" hint-placeholder-count=\"2\"><div style=\"display: flex; align-items: center; gap: 12px; padding: 10px; border-radius: 14px; background: #FFFFFF\">\n<button type=\"button\" onClick=\"{{wi.open}}\" aria-label=\"{{wi.title}}\" style=\"flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 0; border: 0; background: transparent; color: #1E2341; text-align: left; cursor: pointer; font-family: inherit\"><span style=\"{{wi.thumb}}\"><sc-if value=\"{{wi.cover}}\" hint-placeholder-val=\"{{ false }}\"><img src=\"{{wi.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if></span><span style=\"flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px\"><span style=\"font-size: 15px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap\">{{wi.title}}</span><span style=\"font-size: 12px; color: #5F6178\">{{wi.sub}}</span><sc-if value=\"{{wi.hasBar}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"display: block; height: 4px; border-radius: 9px; background: rgba(30,35,65,0.1); margin-top: 4px\"><span style=\"{{wi.bar}}\"></span></span></sc-if></span></button>\n<button type=\"button\" onClick=\"{{wi.act}}\" aria-label=\"{{wi.actLabel}}\" style=\"{{wi.actStyle}}\">{{wi.actText}}</button><button type=\"button\" onClick=\"{{wi.rm}}\" aria-label=\"{{wi.rmLabel}}\" style=\"flex: none; width: 36px; height: 36px; border: 0; border-radius: 99px; background: rgba(30,35,65,0.08); color: #1E2341; font-size: 16px; line-height: 1; cursor: pointer; display: inline-flex; align-items: center; justify-content: center\">\u2715</button>\n</div></sc-for>\n<sc-if value=\"{{wg.empty}}\" hint-placeholder-val=\"{{ false }}\"><div style=\"padding: 12px 14px; border-radius: 12px; background: #FFFFFF; font-size: 13px; color: #5F6178; line-height: 1.45\">{{wg.emptyText}}</div></sc-if>\n</div>\n</sc-for>\n</section>\n</div></bm-light>\n</sc-if>\n<sc-if value=\"{{yearOn}}\" hint-placeholder-val=\"{{ false }}\">\n<section aria-label=\"Year in review\" style=\"display: flex; flex-direction: column; gap: 22px; margin-top: -14px\">\n<div style=\"position: relative; border-radius: 16px; overflow: hidden; background: #1E2341; color: #FFFFFF\">\n<sc-if value=\"{{yr.img}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{yr.img}}\" alt=\"\" style=\"{{yr.imgStyle}}\"></sc-if>\n<span style=\"position: absolute; left: 0; right: 0; top: 0; height: 220px; background: linear-gradient(180deg, rgba(30,35,65,0) 25%, #1E2341 100%)\"></span>\n<div style=\"position: relative; padding: 140px 18px 20px; display: flex; flex-direction: column; gap: 18px\">\n<div><div style=\"font-size: 12px; font-weight: 600; letter-spacing: 0.14em; color: #F4B5A8\">YOUR YEAR</div><div style=\"font-size: 36px; font-weight: 600; line-height: 1.05\">{{yr.title}}</div></div>\n<div style=\"display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; text-align: center\"><sc-for list=\"{{yr.stats}}\" as=\"ys\" hint-placeholder-count=\"3\"><div style=\"padding: 12px 4px; border-radius: 10px; background: rgba(255,255,255,0.1)\"><div style=\"font-size: 24px; font-weight: 600\">{{ys.n}}</div><div style=\"font-size: 11px; color: #DCDDEA\">{{ys.l}}</div></div></sc-for></div>\n</div>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 14px\"><div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">Your top 3</h2></div>\n<div style=\"display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px\"><sc-for list=\"{{yr.top}}\" as=\"c\" hint-placeholder-count=\"3\"><button type=\"button\" data-rise onClick=\"{{c.open}}\" aria-label=\"{{c.label}}\" style=\"display: flex; flex-direction: column; gap: 6px; padding: 0; border: 0; background: transparent; color: #1E2341; text-align: left; cursor: pointer; min-width: 0; font-family: inherit\"><span style=\"{{c.poster}}\"><sc-if value=\"{{c.cover}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{c.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if></span><span style=\"font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis\">{{c.rank}}. {{c.title}}</span></button></sc-for></div></div>\n<div style=\"display: flex; flex-direction: column; gap: 12px\"><div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">By section</h2><span style=\"font-size: 13px; color: #5F6178\">{{yr.ringNote}}</span></div>\n<div style=\"display: flex; align-items: center; gap: 18px; padding: 16px; border-radius: 18px; background: #FFFFFF\">\n<span role=\"img\" aria-label=\"{{yr.ringAria}}\" style=\"position: relative; flex: none; width: 168px; height: 168px\">\n<svg width=\"168\" height=\"168\" viewBox=\"0 0 168 168\" aria-hidden=\"true\" style=\"transform: rotate(-90deg)\"><sc-for list=\"{{yr.rings}}\" as=\"nr\" hint-placeholder-count=\"4\"><circle cx=\"84\" cy=\"84\" r=\"{{nr.r}}\" fill=\"none\" stroke=\"#F0EAE1\" stroke-width=\"12\"></circle><circle cx=\"84\" cy=\"84\" r=\"{{nr.r}}\" fill=\"none\" stroke=\"{{nr.color}}\" stroke-width=\"12\" stroke-linecap=\"round\" stroke-dasharray=\"{{nr.dash}}\"></circle></sc-for></svg>\n<span style=\"position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center\"><span style=\"font-size: 22px; font-weight: 700; line-height: 1\">{{yr.total}}</span><span style=\"font-size: 10px; color: #5F6178\">logged</span></span>\n</span>\n<div style=\"flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 10px\"><sc-for list=\"{{yr.rings}}\" as=\"nr\" hint-placeholder-count=\"4\"><div style=\"display: flex; align-items: center; gap: 8px\"><span style=\"{{nr.dot}}\"></span><span style=\"flex: 1 1 auto; font-size: 14px; font-weight: 600\">{{nr.name}}</span><span style=\"font-size: 16px; font-weight: 700\">{{nr.n}}</span></div></sc-for></div>\n</div>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 12px\"><div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">How you rated</h2><span style=\"font-size: 13px; color: #5F6178\">{{yr.fanNote}}</span></div>\n<div style=\"display: flex; flex-direction: column; gap: 12px; padding: 16px; border-radius: 18px; background: #FFFFFF\">\n<div style=\"display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 14px\"><sc-for list=\"{{yr.fan}}\" as=\"fw\" hint-placeholder-count=\"4\"><span style=\"display: inline-flex; align-items: center; gap: 6px; font-size: 13px\"><span style=\"{{fw.dot}}\"></span>{{fw.name}} \u00b7 {{fw.n}}</span></sc-for></div>\n<span role=\"img\" aria-label=\"{{yr.fanAria}}\" style=\"position: relative; display: block; width: 100%; max-width: 320px; margin: 0 auto\">\n<svg width=\"100%\" viewBox=\"0 0 320 168\" aria-hidden=\"true\" style=\"display: block\"><sc-for list=\"{{yr.fan}}\" as=\"fw\" hint-placeholder-count=\"4\"><path d=\"{{fw.d}}\" fill=\"{{fw.color}}\" stroke=\"#FFFFFF\" stroke-width=\"2\"></path></sc-for><circle cx=\"160\" cy=\"160\" r=\"40\" fill=\"#FFFFFF\"></circle></svg>\n<span style=\"position: absolute; left: 50%; bottom: 0; transform: translateX(-50%); text-align: center; line-height: 1.1\"><span style=\"display: block; font-size: 22px; font-weight: 700\">{{yr.avg}}</span><span style=\"font-size: 10px; color: #5F6178\">average \u2605</span></span>\n</span>\n</div>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 12px\"><div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">When you logged</h2><span style=\"font-size: 13px; color: #5F6178\">{{yr.year}}</span></div>\n<div style=\"display: flex; flex-direction: column; gap: 10px; padding: 16px; border-radius: 18px; background: #FFFFFF\">\n<div style=\"position: relative; display: flex; flex-direction: column; gap: 10px; padding: 6px 0\">\n<div aria-hidden=\"true\" style=\"position: absolute; inset: 0; display: grid; grid-template-columns: repeat(12, 1fr)\"><sc-for list=\"{{yr.axis}}\" as=\"ax\" hint-placeholder-count=\"12\"><span style=\"border-left: 1px dashed #E7DED2\"></span></sc-for></div>\n<sc-for list=\"{{yr.lanes}}\" as=\"ln\" hint-placeholder-count=\"4\"><div role=\"img\" aria-label=\"{{ln.aria}}\" style=\"position: relative; height: 26px\"><span style=\"{{ln.bar}}\"></span></div></sc-for>\n</div>\n<div aria-hidden=\"true\" style=\"display: grid; grid-template-columns: repeat(12, 1fr); font-size: 10px; color: #5F6178\"><sc-for list=\"{{yr.axis}}\" as=\"ax\" hint-placeholder-count=\"12\"><span>{{ax.l}}</span></sc-for></div>\n<div style=\"display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 14px\"><sc-for list=\"{{yr.rings}}\" as=\"nr\" hint-placeholder-count=\"4\"><span style=\"display: inline-flex; align-items: center; gap: 6px; font-size: 12px\"><span style=\"{{nr.dot}}\"></span>{{nr.name}}</span></sc-for></div>\n</div>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 10px\"><div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">Insights</h2></div>\n<sc-for list=\"{{yr.insights}}\" as=\"ins\" hint-placeholder-count=\"4\"><div style=\"display: flex; align-items: center; gap: 14px; padding: 12px 14px; border-radius: 18px; background: #FFFFFF\"><span style=\"{{ins.icon}}\">{{ins.glyph}}</span><span style=\"flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px\"><span style=\"font-size: 15px; font-weight: 700\">{{ins.title}}</span><span style=\"font-size: 13px; color: #5F6178\">{{ins.sub}}</span></span></div></sc-for>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 10px\"><div style=\"display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">Your tags</h2></div><div style=\"display: flex; gap: 6px; flex-wrap: wrap\"><sc-for list=\"{{yr.tags}}\" as=\"tg\" hint-placeholder-count=\"3\"><span style=\"padding: 8px 12px; border-radius: 99px; background: #FFFFFF; font-size: 14px; font-weight: 600\">#{{tg.name}} \u00b7 {{tg.n}}</span></sc-for></div></div>\n</section>\n</sc-if>\n<sc-if value=\"{{diaryOn}}\" hint-placeholder-val=\"{{ false }}\">\n<section id=\"diary\" aria-label=\"Diary\" style=\"display: flex; flex-direction: column; gap: 14px; margin-top: -14px\">\n\n<div class=\"lb-big\"><b>{{diaryHero.count}}</b><span>logged<small>{{diaryHero.line}}</small></span></div>\n<div style=\"display: flex; align-items: center; gap: 8px\"><div role=\"group\" aria-label=\"Show\" style=\"flex: 1 1 auto; min-width: 0; display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none\"><sc-for list=\"{{diaryCats}}\" as=\"o\" hint-placeholder-count=\"5\"><button type=\"button\" onClick=\"{{o.pick}}\" aria-pressed=\"{{o.pressed}}\" style=\"{{o.style}}\">{{o.name}}</button></sc-for></div><span role=\"group\" aria-label=\"View\" style=\"flex: none; display: inline-flex; padding: 3px; border-radius: 10px; background: rgba(30,35,65,0.08)\"><button type=\"button\" onClick=\"{{setCal}}\" aria-pressed=\"{{calPressed}}\" style=\"{{calBtn}}\">Calendar</button><button type=\"button\" onClick=\"{{setList}}\" aria-pressed=\"{{listPressed}}\" style=\"{{listBtn}}\">List</button></span></div>\n<div style=\"display: flex; align-items: center; justify-content: space-between\">\n<button type=\"button\" onClick=\"{{calPrev}}\" aria-label=\"Previous month\" style=\"width: 44px; height: 44px; border: 0; background: transparent; cursor: pointer; font-size: 20px; color: #1E2341\">\u2039</button>\n<div style=\"display: flex; align-items: center; gap: 8px\"><span style=\"position: relative; display: inline-flex\"><label for=\"cal-m\" style=\"position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)\">Month</label><select id=\"cal-m\" value=\"{{calM}}\" onChange=\"{{setCalM}}\" style=\"appearance: none; -webkit-appearance: none; height: 42px; padding: 0 32px 0 14px; border-radius: 10px; border: 1.5px solid rgba(30,35,65,0.18); background: #FFFFFF; color: #1E2341; font-size: 16px; font-weight: 600; font-family: inherit; cursor: pointer\"><sc-for list=\"{{calMonths}}\" as=\"o\" hint-placeholder-count=\"12\"><option value=\"{{o.v}}\">{{o.n}}</option></sc-for></select><svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"position: absolute; right: 12px; top: 14px; pointer-events: none\"><path d=\"M6 9l6 6 6-6\"></path></svg></span><span style=\"position: relative; display: inline-flex\"><label for=\"cal-y\" style=\"position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)\">Year</label><select id=\"cal-y\" value=\"{{calY}}\" onChange=\"{{setCalY}}\" style=\"appearance: none; -webkit-appearance: none; height: 42px; padding: 0 32px 0 14px; border-radius: 10px; border: 1.5px solid rgba(30,35,65,0.18); background: #FFFFFF; color: #1E2341; font-size: 16px; font-weight: 600; font-family: inherit; cursor: pointer\"><sc-for list=\"{{calYears}}\" as=\"o\" hint-placeholder-count=\"2\"><option value=\"{{o.v}}\">{{o.n}}</option></sc-for></select><svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"position: absolute; right: 12px; top: 14px; pointer-events: none\"><path d=\"M6 9l6 6 6-6\"></path></svg></span></div>\n<button type=\"button\" onClick=\"{{calNext}}\" aria-label=\"Next month\" style=\"width: 44px; height: 44px; border: 0; background: transparent; cursor: pointer; font-size: 20px; color: #1E2341\">\u203a</button>\n</div>\n<sc-if value=\"{{diaryCal}}\" hint-placeholder-val=\"{{ true }}\">\n<div style=\"display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px\">\n<sc-for list=\"{{weekdays}}\" as=\"w\" hint-placeholder-count=\"7\"><div style=\"text-align: center; font-size: 11px; font-weight: 600; color: #5F6178; padding-bottom: 4px\">{{w.n}}</div></sc-for>\n<sc-for list=\"{{calCells}}\" as=\"cc\" hint-placeholder-count=\"31\">\n<sc-if value=\"{{cc.has}}\" hint-placeholder-val=\"{{ false }}\"><button type=\"button\" onClick=\"{{cc.open}}\" aria-label=\"{{cc.label}}\" aria-pressed=\"{{cc.pressed}}\" style=\"{{cc.style}}\"><img src=\"{{cc.cover}}\" alt=\"\" style=\"position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover\"><sc-if value=\"{{cc.noted}}\" hint-placeholder-val=\"{{ false }}\"><span aria-hidden=\"true\" style=\"position: absolute; left: 3px; bottom: 3px; width: 16px; height: 16px; border-radius: 4px; background: #FFFFFF; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"11\" height=\"11\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 5h16v11H10l-5 4v-4H4z\"></path></svg></span></sc-if><sc-if value=\"{{cc.more}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"position: absolute; right: 3px; bottom: 3px; padding: 1px 4px; border-radius: 4px; background: #D63A35; color: #FFFFFF; font-size: 10px; font-weight: 600\">{{cc.more}}</span></sc-if><span style=\"position: absolute; left: 3px; top: 3px; min-width: 16px; height: 16px; padding: 0 3px; box-sizing: border-box; border-radius: 4px; background: rgba(30,35,65,0.85); color: #FFFFFF; font-size: 10px; font-weight: 600; display: inline-flex; align-items: center; justify-content: center\">{{cc.day}}</span></button></sc-if>\n<sc-if value=\"{{cc.empty}}\" hint-placeholder-val=\"{{ true }}\"><div style=\"{{cc.style}}\"><span style=\"font-size: 12px; color: #6E7290\">{{cc.day}}</span></div></sc-if>\n</sc-for>\n</div>\n<sc-if value=\"{{dayPanel.has}}\" hint-placeholder-val=\"{{ true }}\">\n<div role=\"status\" style=\"display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 10px; border-radius: 12px; background: #FFFFFF\">\n<span style=\"font-size: 12px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: #5F6178; padding: 0 4px\">{{dayPanel.title}}</span>\n<sc-for list=\"{{dayPanel.rows}}\" as=\"r\" hint-placeholder-count=\"1\">\n<button type=\"button\" onClick=\"{{r.open}}\" aria-label=\"{{r.label}}\" style=\"display: inline-flex; align-items: center; gap: 6px; min-height: 34px; max-width: 100%; padding: 0 10px 0 4px; border: 0; border-radius: 99px; background: rgba(30,35,65,0.07); color: #1E2341; font-family: inherit; font-size: 13px; font-weight: 600; cursor: pointer\">\n<span style=\"{{r.dot}}\"><sc-if value=\"{{r.cover}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{r.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if></span>\n<span style=\"white-space: nowrap; overflow: hidden; text-overflow: ellipsis\">{{r.title}}</span><span aria-hidden=\"true\" style=\"color: #D63A35\">{{r.rating}}\u2605</span>\n</button>\n</sc-for>\n</div>\n</sc-if>\n</sc-if>\n<sc-if value=\"{{diaryList}}\" hint-placeholder-val=\"{{ false }}\">\n<div style=\"display: flex; flex-direction: column\">\n<sc-for list=\"{{diaryRows}}\" as=\"r\" hint-placeholder-count=\"4\">\n<button type=\"button\" data-rise onClick=\"{{r.open}}\" style=\"display: flex; align-items: center; gap: 14px; padding: 10px 0; border: 0; border-bottom: 1px solid rgba(30,35,65,0.1); background: transparent; color: #1E2341; text-align: left; cursor: pointer\">\n<span style=\"flex: none; width: 34px; text-align: center; display: flex; flex-direction: column\"><span style=\"font-size: 20px; font-weight: 600; line-height: 1\">{{r.day}}</span><span style=\"font-size: 11px; color: #5F6178\">{{r.wd}}</span></span>\n<span style=\"{{r.thumb}}\"><sc-if value=\"{{r.cover}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{r.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if></span>\n<span style=\"flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px\"><span style=\"font-weight: 600\">{{r.title}}</span><span style=\"font-size: 13px; color: #5F6178\">{{r.meta}}</span></span>\n<span style=\"flex: none; display: flex; align-items: center; gap: 3px; font-size: 13px; color: #5F6178\"><svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z\" fill=\"#D63A35\"></path></svg>{{r.rating}}</span>\n</button>\n</sc-for>\n</div>\n</sc-if>\n<sc-if value=\"{{diaryEmpty}}\" hint-placeholder-val=\"{{ false }}\"><div style=\"display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 26px 16px; border-radius: 18px; background: #FFFFFF; text-align: center\"><span aria-hidden=\"true\" style=\"display: inline-flex; animation: rpFloat 3.6s ease-in-out infinite\"><svg width=\"56\" height=\"56\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"57\" cy=\"36\" r=\"6\" fill=\"#D63A35\"></circle><circle cx=\"8\" cy=\"30\" r=\"4.5\" fill=\"#D63A35\"></circle><circle cx=\"32\" cy=\"32\" r=\"25\" fill=\"#D63A35\"></circle><ellipse cx=\"24\" cy=\"30\" rx=\"5.5\" ry=\"7\" fill=\"#FFFFFF\"></ellipse><ellipse cx=\"40\" cy=\"30\" rx=\"5\" ry=\"6.5\" fill=\"#FFFFFF\"></ellipse><path d=\"M25 42q7 5 14 0\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"3\" stroke-linecap=\"round\"></path></svg></span><span style=\"font-size: 16px; font-weight: 600\">{{diaryEmptyText}}</span><button type=\"button\" onClick=\"{{openLog}}\" style=\"min-height: 42px; padding: 0 18px; border: 0; border-radius: 99px; background: #D63A35; color: #FFFFFF; font-size: 14px; font-weight: 600; cursor: pointer\">Log something</button></div></sc-if>\n</section>\n</sc-if>\n<sc-if value=\"{{sectionOn}}\" hint-placeholder-val=\"{{ false }}\">\n<section aria-label=\"{{secTitle}}\" style=\"display: flex; flex-direction: column; gap: 16px; margin-top: -18px\">\n<div style=\"position: relative; height: 200px; margin: 0 -20px; overflow: hidden; background: #1E2341\">\n<sc-if value=\"{{pageHero.img}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{pageHero.img}}\" alt=\"\" style=\"{{pageHero.style}}\"></sc-if>\n<span style=\"position: absolute; inset: 0; background: linear-gradient(180deg, rgba(30,35,65,0.1) 30%, rgba(30,35,65,0.85) 100%)\"></span>\n<span style=\"position: absolute; left: 20px; right: 20px; bottom: 16px; display: flex; flex-direction: column; gap: 2px; color: #FFFFFF\"><span style=\"font-size: 32px; font-weight: 600; line-height: 1.1\">{{secTitle}}</span><span style=\"font-size: 14px; color: #DCDDEA\">{{secStat}}</span></span>\n</div>\n<div style=\"display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap\">\n<div role=\"group\" aria-label=\"Filter\" style=\"display: flex; gap: 6px; flex-wrap: wrap\"><sc-for list=\"{{pills}}\" as=\"f\" hint-placeholder-count=\"3\"><button type=\"button\" onClick=\"{{f.pick}}\" aria-pressed=\"{{f.pressed}}\" style=\"{{f.style}}\">{{f.name}} {{f.count}}</button></sc-for></div>\n<div role=\"group\" aria-label=\"Sort\" style=\"display: inline-flex; padding: 3px; border-radius: 10px; background: rgba(30,35,65,0.08)\"><sc-for list=\"{{sorts}}\" as=\"so\" hint-placeholder-count=\"2\"><button type=\"button\" onClick=\"{{so.pick}}\" aria-pressed=\"{{so.pressed}}\" style=\"{{so.style}}\">{{so.name}}</button></sc-for></div>\n</div>\n<div style=\"display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px 10px\">\n<sc-for list=\"{{grid}}\" as=\"c\" hint-placeholder-count=\"6\">\n<button type=\"button\" data-rise onClick=\"{{c.open}}\" aria-label=\"{{c.label}}\" style=\"flex: none; width: auto; display: flex; flex-direction: column; gap: 8px; padding: 0; border: 0; background: transparent; color: #1E2341; text-align: left; cursor: pointer; min-width: 0\">\n<span style=\"{{c.poster}}\"><sc-if value=\"{{c.cover}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{c.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if><sc-if value=\"{{c.noCover}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"display: block; padding: 8px; font-size: 12px; font-weight: 600; color: #F3EADB\">{{c.title}}</span></sc-if></span>\n<span style=\"display: flex; align-items: center; gap: 4px; font-size: 13px; color: #5F6178\"><svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z\" fill=\"#D63A35\"></path></svg>{{c.rating}}</span>\n</button>\n</sc-for>\n</div>\n<sc-if value=\"{{gridEmpty}}\" hint-placeholder-val=\"{{ false }}\"><div style=\"display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 26px 16px; border-radius: 18px; background: #FFFFFF; text-align: center\"><span aria-hidden=\"true\" style=\"display: inline-flex; animation: rpFloat 3.6s ease-in-out infinite\"><svg width=\"56\" height=\"56\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><circle cx=\"57\" cy=\"36\" r=\"6\" fill=\"#D63A35\"></circle><circle cx=\"8\" cy=\"30\" r=\"4.5\" fill=\"#D63A35\"></circle><circle cx=\"32\" cy=\"32\" r=\"25\" fill=\"#D63A35\"></circle><ellipse cx=\"24\" cy=\"30\" rx=\"5.5\" ry=\"7\" fill=\"#FFFFFF\"></ellipse><ellipse cx=\"40\" cy=\"30\" rx=\"5\" ry=\"6.5\" fill=\"#FFFFFF\"></ellipse><path d=\"M25 42q7 5 14 0\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"3\" stroke-linecap=\"round\"></path></svg></span><span style=\"font-size: 16px; font-weight: 700\">{{gridEmptyText}}</span><span style=\"font-size: 13px; color: #5F6178\">Tap + to log your first one.</span><button type=\"button\" onClick=\"{{openLog}}\" style=\"min-height: 42px; padding: 0 18px; border: 0; border-radius: 99px; background: #D63A35; color: #FFFFFF; font-size: 14px; font-weight: 600; cursor: pointer\">Log something</button></div></sc-if>\n</section>\n</sc-if>\n<sc-if value=\"{{settingsHeld}}\" hint-placeholder-val=\"{{ false }}\">\n<section aria-label=\"Settings\" style=\"display: flex; flex-direction: column; align-items: center; gap: 12px; margin-top: 10px; padding: 40px 24px; border-radius: 16px; background: #FFFFFF; text-align: center\">\n<svg width=\"34\" height=\"34\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#D63A35\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3\"></path></svg>\n<div style=\"font-size: 20px; font-weight: 600\">Settings is on hold</div>\n<div style=\"font-size: 14px; color: #5F6178; line-height: 1.5; max-width: 280px\">This page will be built later, with your name, theme, rating style and backups.</div>\n</section>\n</sc-if>\n<sc-if value=\"{{settingsReady}}\" hint-placeholder-val=\"{{ false }}\">\n<section aria-label=\"Settings\" style=\"display: flex; flex-direction: column; gap: 34px; margin-top: -14px\">\n<div style=\"display: flex; align-items: center; gap: 16px; padding: 18px; border-radius: 14px; background: #FFFFFF\">\n<span aria-hidden=\"true\" style=\"flex: none; width: 56px; height: 56px; border-radius: 99px; background: #D63A35; color: #FFFFFF; font-size: 24px; font-weight: 600; display: inline-flex; align-items: center; justify-content: center\">{{set.initial}}</span>\n<span style=\"display: flex; flex-direction: column; gap: 2px; min-width: 0\"><span style=\"font-size: 20px; font-weight: 600\">{{set.name}}</span><span style=\"font-size: 13px; color: #5F6178; line-height: 1.45\">{{set.since}}</span></span>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 14px\">\n<h2 style=\"font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341; margin: 0; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\">Profile</h2>\n<label for=\"s-name\" style=\"font-size: 14px; font-weight: 600\">Display name</label>\n<input id=\"s-name\" type=\"text\" value=\"{{set.nameValue}}\" onInput=\"{{set.setName}}\" placeholder=\"Your name\" style=\"height: 48px; padding: 0 14px; border-radius: 12px; border: 1.5px solid rgba(30,35,65,0.18); background: #FFFFFF; color: #1E2341; font-size: 16px; box-sizing: border-box; width: 100%\">\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 14px\">\n<h2 style=\"font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341; margin: 0; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\">My top 8</h2>\n<span style=\"font-size: 13px; color: #5F6178\">{{set.topHint}}</span>\n<div role=\"group\" aria-label=\"Top 8 spots\" style=\"display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px\"><sc-for list=\"{{set.slots}}\" as=\"sl\" hint-placeholder-count=\"4\"><button type=\"button\" onClick=\"{{sl.pick}}\" aria-pressed=\"{{sl.pressed}}\" aria-label=\"{{sl.label}}\" style=\"{{sl.style}}\"><sc-if value=\"{{sl.cover}}\" hint-placeholder-val=\"{{ false }}\"><img src=\"{{sl.cover}}\" alt=\"\" style=\"position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover\"></sc-if><span style=\"position: relative; display: flex; flex-direction: column; gap: 2px; width: 100%; padding: 18px 6px 6px; background: linear-gradient(transparent, rgba(0,0,0,0.55)); line-height: 1.2\"><span style=\"font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.85\">{{sl.text}}</span><span style=\"font-size: 12px; font-weight: 700\">{{sl.title}}</span></span></button></sc-for></div>\n<sc-if value=\"{{set.picking}}\" hint-placeholder-val=\"{{ false }}\"><div style=\"display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 14px; background: #FFFFFF\">\n<div style=\"display: flex; align-items: center; justify-content: space-between; gap: 8px\"><span style=\"font-size: 14px; font-weight: 700\">{{set.pickTitle}}</span><button type=\"button\" onClick=\"{{set.closePick}}\" style=\"min-height: 36px; padding: 0 12px; border: 0; border-radius: 99px; background: rgba(30,35,65,0.08); color: #1E2341; font-size: 13px; font-weight: 600; cursor: pointer; font-family: inherit\">Done</button></div>\n<input id=\"top-q\" type=\"search\" value=\"{{set.topQ}}\" onInput=\"{{set.setTopQ}}\" placeholder=\"Search any title\" aria-label=\"Search any title\" style=\"height: 44px; padding: 0 12px; border-radius: 10px; border: 1.5px solid rgba(30,35,65,0.18); background: #FFFFFF; color: #1E2341; font-size: 16px; box-sizing: border-box; width: 100%\">\n<div style=\"display: flex; flex-direction: column; max-height: 300px; overflow-y: auto\"><sc-for list=\"{{set.pickList}}\" as=\"pe\" hint-placeholder-count=\"3\"><button type=\"button\" onClick=\"{{pe.choose}}\" style=\"display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 4px 2px; border: 0; border-bottom: 1px solid rgba(30,35,65,0.08); background: transparent; color: #1E2341; text-align: left; cursor: pointer; font-family: inherit\"><span style=\"{{pe.thumb}}\"><sc-if value=\"{{pe.cover}}\" hint-placeholder-val=\"{{ false }}\"><img src=\"{{pe.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if></span><span style=\"flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column\"><span style=\"font-size: 15px; font-weight: 600\">{{pe.title}}</span><span style=\"font-size: 12px; color: #5F6178\">{{pe.sub}}</span></span></button></sc-for><sc-if value=\"{{set.pickEmpty}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"padding: 10px 2px; font-size: 13px; color: #5F6178\">Nothing matches yet. Try another spelling.</span></sc-if></div>\n<div style=\"display: flex; flex-wrap: wrap; gap: 8px\"><sc-if value=\"{{set.slotHas}}\" hint-placeholder-val=\"{{ false }}\"><button type=\"button\" onClick=\"{{set.removeSlot}}\" style=\"min-height: 36px; padding: 0 14px; border: 0; border-radius: 99px; background: #D63A35; color: #FFFFFF; font-size: 13px; font-weight: 700; cursor: pointer; font-family: inherit\">Remove from top 8</button></sc-if><sc-if value=\"{{set.slotFilled}}\" hint-placeholder-val=\"{{ false }}\"><button type=\"button\" onClick=\"{{set.clearSlot}}\" style=\"min-height: 36px; padding: 0 12px; border: 1px solid rgba(30,35,65,0.2); border-radius: 99px; background: transparent; color: #5F6178; font-size: 13px; font-weight: 600; cursor: pointer; font-family: inherit\">Use best rated here</button></sc-if></div>\n</div></sc-if>\n<sc-if value=\"{{set.hasPicks}}\" hint-placeholder-val=\"{{ false }}\"><button type=\"button\" onClick=\"{{set.autoTop}}\" style=\"align-self: flex-start; min-height: 40px; padding: 0 14px; border: 0; border-radius: 99px; background: #1E2341; color: #F6EFE3; font-size: 14px; font-weight: 700; cursor: pointer; font-family: inherit\">Use best rated for all</button></sc-if>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 14px\">\n<h2 style=\"font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341; margin: 0; padding-bottom: 10px; border-bottom: 1px solid rgba(30,35,65,0.14)\">Your data</h2>\n<button type=\"button\" onClick=\"{{set.exportData}}\" style=\"display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 52px; padding: 0 16px; border: 0; border-radius: 12px; background: #FFFFFF; color: #1E2341; cursor: pointer; text-align: left\"><span style=\"display: flex; flex-direction: column; gap: 2px\"><span style=\"font-size: 14px; font-weight: 600\">Back up my log</span><span style=\"font-size: 13px; color: #5F6178; line-height: 1.45\">Download everything as a file</span></span><span style=\"font-size: 14px; font-weight: 600; color: #D63A35\">Download</span></button>\n<label style=\"display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 52px; padding: 0 16px; border-radius: 12px; background: #FFFFFF; cursor: pointer\"><span style=\"display: flex; flex-direction: column; gap: 2px\"><span style=\"font-size: 15px; font-weight: 600\">Restore a backup</span><span style=\"font-size: 13px; color: #5F6178\">Bring your log onto this phone</span></span><span style=\"font-size: 14px; font-weight: 600; color: #D63A35\">Choose file</span><input type=\"file\" accept=\"application/json,.json\" onChange=\"{{set.restore}}\" style=\"position: absolute; width: 1px; height: 1px; opacity: 0\"></label>\n<section aria-label=\"Online backup\" style=\"display: flex; flex-direction: column; gap: 10px; padding: 16px; border-radius: 14px; background: #FFFFFF; color: #1E2341\"><div style=\"display: flex; align-items: center; justify-content: space-between; gap: 10px\"><span style=\"font-size: 16px; font-weight: 700\">Online backup</span><span style=\"{{set.cloud.pill}}\">{{set.cloud.pillText}}</span></div><span style=\"font-size: 13px; color: #5F6178; line-height: 1.45\">{{set.cloud.status}}</span><sc-if value=\"{{set.cloud.off}}\" hint-placeholder-val=\"{{ true }}\"><ol style=\"margin: 0; padding-left: 20px; font-size: 14px; line-height: 1.5; display: flex; flex-direction: column; gap: 4px\"><li><a href=\"{{set.cloud.link}}\" target=\"_blank\" rel=\"noopener\" style=\"color: #D63A35; font-weight: 700\">Get a backup key on GitHub</a></li><li>Under Repository access, pick <b>Only select repositories</b> and choose <b>bookmarkd-backup</b>.</li><li>Tap <b>Generate token</b>, copy it, and paste it here.</li></ol><div style=\"display: flex; gap: 8px\"><label for=\"cloud-key\" style=\"position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)\">Backup key</label><input id=\"cloud-key\" type=\"password\" autocomplete=\"off\" value=\"{{set.cloud.draft}}\" onInput=\"{{set.cloud.setDraft}}\" placeholder=\"Paste the key\" style=\"flex: 1 1 auto; min-width: 0; height: 44px; padding: 0 14px; border-radius: 12px; border: 1.5px solid rgba(30,35,65,0.18); background: #FFFFFF; color: #1E2341; font-size: 15px; font-family: inherit\"><button type=\"button\" onClick=\"{{set.cloud.connect}}\" style=\"flex: none; height: 44px; padding: 0 16px; border: 0; border-radius: 12px; background: #D63A35; color: #FFFFFF; font-size: 14px; font-weight: 700; cursor: pointer; font-family: inherit\">Turn on</button></div></sc-if><sc-if value=\"{{set.cloud.on}}\" hint-placeholder-val=\"{{ false }}\"><div style=\"display: flex; gap: 8px; flex-wrap: wrap\"><button type=\"button\" onClick=\"{{set.cloud.now}}\" style=\"min-height: 40px; padding: 0 14px; border: 0; border-radius: 99px; background: #1E2341; color: #FFFFFF; font-size: 14px; font-weight: 700; cursor: pointer; font-family: inherit\">Back up now</button><button type=\"button\" onClick=\"{{set.cloud.restore}}\" style=\"min-height: 40px; padding: 0 14px; border: 1.5px solid rgba(30,35,65,0.18); border-radius: 99px; background: transparent; color: #1E2341; font-size: 14px; font-weight: 700; cursor: pointer; font-family: inherit\">{{set.cloud.restoreText}}</button><button type=\"button\" onClick=\"{{set.cloud.turnOff}}\" style=\"min-height: 40px; padding: 0 14px; border: 0; border-radius: 99px; background: transparent; color: #5F6178; font-size: 14px; cursor: pointer; font-family: inherit\">Turn off</button></div></sc-if><sc-if value=\"{{set.cloud.note}}\" hint-placeholder-val=\"{{ false }}\"><span role=\"status\" style=\"font-size: 13px; font-weight: 600; color: #D63A35\">{{set.cloud.note}}</span></sc-if></section>\n<button type=\"button\" onClick=\"{{set.reset}}\" style=\"display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 52px; padding: 0 16px; border: 0; border-radius: 12px; background: #FFFFFF; cursor: pointer; font-family: inherit; text-align: left; color: #1E2341\"><span style=\"display: flex; flex-direction: column; gap: 2px\"><span style=\"font-size: 15px; font-weight: 600\">Start over</span><span style=\"font-size: 13px; color: #5F6178\">{{set.resetSub}}</span></span><span style=\"font-size: 14px; font-weight: 700; color: #B4232A\">{{set.resetText}}</span></button>\n<sc-if value=\"{{set.dataNote}}\" hint-placeholder-val=\"{{ false }}\"><div role=\"status\" style=\"font-size: 14px; color: #1E2341; padding: 12px 14px; border-radius: 12px; background: rgba(214,58,53,0.08)\">{{set.dataNote}}</div></sc-if>\n</div>\n</section>\n</sc-if>\n<nav aria-label=\"Main\" style=\"position: sticky; bottom: 18px; z-index: 50; display: flex; justify-content: center; pointer-events: none\"><div class=\"lb-pill\"><button type=\"button\" onClick=\"{{pill.home}}\" aria-current=\"{{pill.homeOn}}\">Home</button><button type=\"button\" class=\"plus\" onClick=\"{{openLog}}\" aria-label=\"Search or log\"><svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"2.6\" stroke-linecap=\"round\"><path d=\"M12 5v14M5 12h14\"></path></svg></button><button type=\"button\" onClick=\"{{pill.diary}}\" aria-current=\"{{pill.diaryOn}}\">Diary</button></div></nav>\n<sc-if value=\"{{footerOn}}\" hint-placeholder-val=\"{{ true }}\"><footer style=\"color: var(--sub); font-size: 12px\">Cover and backdrop pictures from <a href=\"https://www.tvmaze.com\">TVmaze</a> (CC BY-SA) and <a href=\"https://openlibrary.org\">Open Library</a>.</footer></sc-if>\n</div>\n</sc-if>\n<sc-if value=\"{{logScreen}}\" hint-placeholder-val=\"{{ false }}\">\n<div style=\"position: relative; max-width: 520px; margin: 0 auto; min-height: 100vh; padding: 0 0 120px; box-sizing: border-box; display: flex; flex-direction: column; background: #F3EADB\">\n<sc-if value=\"{{log.notPicking}}\" hint-placeholder-val=\"{{ false }}\"><header style=\"position: sticky; top: 0; z-index: 30; display: grid; grid-template-columns: 44px 1fr 44px; align-items: center; gap: 8px; padding: 12px 16px; background: #F3EADB; border-bottom: 1px solid rgba(30,35,65,0.1)\">\n<button type=\"button\" onClick=\"{{log.back}}\" aria-label=\"{{log.backLabel}}\" style=\"width: 44px; height: 44px; border-radius: 12px; border: 0; background: transparent; cursor: pointer; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"{{log.backIcon}}\"></path></svg></button>\n<div style=\"text-align: center; font-size: 17px; font-weight: 600\">{{log.heading}}</div>\n<span></span>\n</header></sc-if>\n<sc-if value=\"{{log.picking}}\" hint-placeholder-val=\"{{ true }}\">\n<div style=\"position: sticky; top: 0; z-index: 30; background: var(--bgsolid); padding: 12px 16px 0; box-shadow: 0 1px 0 rgba(30,35,65,0.1)\">\n<div style=\"display: flex; align-items: center; gap: 10px\">\n<div style=\"position: relative; flex: 1 1 auto; min-width: 0\">\n<label for=\"log-q\" style=\"position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)\">Search titles</label>\n<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#5F6178\" stroke-width=\"2.4\" stroke-linecap=\"round\" style=\"position: absolute; left: 12px; top: 12px\"><circle cx=\"11\" cy=\"11\" r=\"6.5\"></circle><path d=\"M16 16l4.5 4.5\"></path></svg>\n<input id=\"log-q\" type=\"search\" autofocus value=\"{{log.q}}\" onInput=\"{{log.setQ}}\" placeholder=\"Find novels, manga, anime, shows\" style=\"width: 100%; box-sizing: border-box; height: 42px; padding: 0 38px 0 38px; border-radius: 12px; border: 0; background: #FFFFFF; color: #1E2341; font-size: 16px; font-family: inherit\">\n<sc-if value=\"{{log.q}}\" hint-placeholder-val=\"{{ false }}\"><button type=\"button\" onClick=\"{{log.clearQ}}\" aria-label=\"Clear search\" style=\"position: absolute; right: 6px; top: 7px; width: 28px; height: 28px; border: 0; border-radius: 99px; background: rgba(30,35,65,0.12); cursor: pointer; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"3\" stroke-linecap=\"round\"><path d=\"M6 6l12 12M18 6L6 18\"></path></svg></button></sc-if>\n</div>\n<button type=\"button\" onClick=\"{{log.cancel}}\" style=\"flex: none; min-height: 42px; padding: 0 4px; border: 0; background: transparent; color: #D63A35; font-size: 16px; font-weight: 600; cursor: pointer; font-family: inherit\">Cancel</button>\n</div>\n<div role=\"tablist\" aria-label=\"Look in\" style=\"display: flex; gap: 18px; overflow-x: auto; scrollbar-width: none; padding-top: 8px\"><sc-for list=\"{{log.cats}}\" as=\"o\" hint-placeholder-count=\"5\"><button type=\"button\" role=\"tab\" onClick=\"{{o.pick}}\" aria-selected=\"{{o.pressed}}\" style=\"{{o.tab}}\">{{o.name}}</button></sc-for></div>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 22px; padding: 16px 20px 0\">\n<sc-if value=\"{{log.showRecent}}\" hint-placeholder-val=\"{{ true }}\">\n<section aria-label=\"Recent searches\" style=\"display: flex; flex-direction: column\">\n<div style=\"display: flex; align-items: baseline; justify-content: space-between; padding-bottom: 6px\"><h2 style=\"margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">Recent searches</h2><button type=\"button\" onClick=\"{{log.clearRecent}}\" style=\"border: 0; background: transparent; color: #5F6178; font-size: 13px; cursor: pointer; font-family: inherit\">Clear all</button></div>\n<sc-for list=\"{{log.recent}}\" as=\"rc\" hint-placeholder-count=\"5\"><div style=\"display: flex; align-items: center; gap: 6px; border-bottom: 1px solid rgba(30,35,65,0.08)\"><button type=\"button\" onClick=\"{{rc.pick}}\" style=\"flex: 1 1 auto; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 48px; padding: 0; border: 0; background: transparent; color: #1E2341; font-size: 15px; text-align: left; cursor: pointer; font-family: inherit\"><span style=\"overflow: hidden; text-overflow: ellipsis; white-space: nowrap\">{{rc.q}}</span><span style=\"{{rc.badge}}\">{{rc.tag}}</span></button><button type=\"button\" onClick=\"{{rc.remove}}\" aria-label=\"{{rc.removeLabel}}\" style=\"flex: none; width: 40px; height: 40px; border: 0; border-radius: 99px; background: transparent; color: #5F6178; cursor: pointer; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.4\" stroke-linecap=\"round\"><path d=\"M6 6l12 12M18 6L6 18\"></path></svg></button></div></sc-for>\n</section>\n</sc-if>\n<sc-if value=\"{{log.top.has}}\" hint-placeholder-val=\"{{ false }}\"><button type=\"button\" onClick=\"{{log.top.go}}\" aria-label=\"{{log.top.label}}\" style=\"display: flex; align-items: center; gap: 14px; padding: 12px; border: 0; border-radius: 18px; background: #FFFFFF; color: #1E2341; text-align: left; cursor: pointer; font-family: inherit; box-shadow: 0 4px 14px rgba(30,35,65,0.1); animation: rpPopA 0.35s ease-out\">\n<span style=\"{{log.top.poster}}\"><img src=\"{{log.top.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></span>\n<span style=\"flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px\"><span style=\"font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #D63A35\">Top match</span><span style=\"font-size: 18px; font-weight: 700; line-height: 1.2\">{{log.top.title}}</span><span style=\"font-size: 12px; color: #5F6178\">{{log.top.sub}}</span><span style=\"align-self: flex-start; margin-top: 6px; padding: 6px 12px; border-radius: 99px; background: #D63A35; color: #FFFFFF; font-size: 12px; font-weight: 700\">{{log.top.cta}}</span></span>\n</button></sc-if>\n<section aria-label=\"{{log.resultsTitle}}\" style=\"display: flex; flex-direction: column\">\n<h2 style=\"margin: 0; padding-bottom: 6px; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; color: #1E2341\">{{log.resultsTitle}}</h2>\n<sc-for list=\"{{log.results}}\" as=\"rs\" hint-placeholder-count=\"4\"><button type=\"button\" onClick=\"{{rs.go}}\" aria-label=\"{{rs.label}}\" style=\"display: flex; align-items: center; gap: 12px; padding: 9px 0; border: 0; border-bottom: 1px solid rgba(30,35,65,0.08); background: transparent; color: #1E2341; text-align: left; cursor: pointer; font-family: inherit\">\n<span style=\"{{rs.thumb}}\"><sc-if value=\"{{rs.cover}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{rs.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if></span>\n<span style=\"flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px\"><span style=\"font-size: 15px; font-weight: 700\">{{rs.title}}</span><span style=\"font-size: 12px; color: #5F6178\">{{rs.sub}}</span></span>\n<span style=\"{{rs.badge}}\">{{rs.tag}}</span>\n</button></sc-for>\n<sc-if value=\"{{log.noResults}}\" hint-placeholder-val=\"{{ false }}\"><div style=\"font-size: 14px; color: #5F6178; padding: 14px 0\">{{log.freshEmptyText}}</div></sc-if>\n</section>\n<button type=\"button\" onClick=\"{{log.byHand}}\" style=\"display: flex; align-items: center; gap: 12px; min-height: 50px; padding: 0 16px; border-radius: 12px; border: 1.5px dashed rgba(30,35,65,0.3); background: transparent; color: #1E2341; font-size: 15px; font-weight: 600; cursor: pointer; text-align: left; font-family: inherit\"><svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.4\" stroke-linecap=\"round\"><path d=\"M12 5v14M5 12h14\"></path></svg>{{log.byHandText}}</button>\n<div style=\"font-size: 12px; color: #8A8B9E\">Covers and details come from Open Library, AniList, MyAnimeList (through Jikan) and TVmaze.</div>\n</div>\n</sc-if>\n<sc-if value=\"{{log.previewing}}\" hint-placeholder-val=\"{{ false }}\">\n<div style=\"position: relative; overflow: hidden; padding: 24px 20px 22px; background: #1E2341; color: #FFFFFF; display: flex; gap: 16px; align-items: flex-end\">\n<span aria-hidden=\"true\" style=\"position: absolute; right: -10px; bottom: -40px; font-size: 180px; font-weight: 700; line-height: 1; letter-spacing: -0.05em; color: #D63A35; opacity: 0.22; white-space: nowrap\">{{log.bigWord}}</span><sc-if value=\"{{log.bg}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{log.bg}}\" alt=\"\" style=\"{{log.bgStyle}}\"><span style=\"position: absolute; inset: 0; background: linear-gradient(90deg, rgba(20,22,40,0.55) 0%, rgba(20,22,40,0.72) 45%, rgba(20,22,40,0.35) 100%)\"></span></sc-if>\n<span style=\"position: relative; flex: none; width: 108px; aspect-ratio: 2 / 3; border-radius: 10px; overflow: hidden; box-shadow: 0 10px 24px rgba(0,0,0,0.35); background: #D63A35\"><sc-if value=\"{{log.cover}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{log.cover}}\" alt=\"\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if></span>\n<div style=\"position: relative; display: flex; flex-direction: column; gap: 4px; min-width: 0\"><span style=\"font-size: 12px; font-weight: 600; letter-spacing: 0.1em; text-transform: uppercase; color: #F4B5A8\">{{log.pv.cat}}</span><span style=\"font-size: 24px; font-weight: 700; line-height: 1.15\">{{log.pv.title}}</span><span style=\"font-size: 13px; color: #DCDDEA\">{{log.pv.by}}</span><span style=\"font-size: 12px; color: #DCDDEA\">{{log.pv.meta}}</span></div>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 16px; padding: 18px 20px 0\">\n<p style=\"margin: 0; font-size: 15px; line-height: 1.5\">{{log.pv.blurb}}</p>\n<button type=\"button\" onClick=\"{{log.toEdit}}\" style=\"display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 0 16px; border: 0; border-radius: 14px; background: #FFFFFF; color: #1E2341; font-size: 15px; font-weight: 700; cursor: pointer; text-align: left; font-family: inherit; box-shadow: 0 2px 8px rgba(30,35,65,0.08)\"><span style=\"flex: none; width: 30px; height: 30px; border-radius: 99px; background: #D63A35; color: #FFFFFF; display: inline-flex; align-items: center; justify-content: center\"><svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z\" fill=\"currentColor\"></path></svg></span><span style=\"flex: 1 1 auto\">Rate, log, review + more</span><svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.4\" stroke-linecap=\"round\"><path d=\"M9 5l7 7-7 7\"></path></svg></button>\n<div style=\"display: grid; grid-template-columns: 1fr 1fr; gap: 10px\"><button type=\"button\" onClick=\"{{log.saveWant}}\" style=\"min-height: 46px; border: 1.5px solid rgba(30,35,65,0.18); border-radius: 12px; background: transparent; color: #1E2341; font-size: 14px; font-weight: 600; cursor: pointer; font-family: inherit\">Save for later</button><button type=\"button\" onClick=\"{{log.startNow}}\" style=\"min-height: 46px; border: 1.5px solid rgba(30,35,65,0.18); border-radius: 12px; background: transparent; color: #1E2341; font-size: 14px; font-weight: 600; cursor: pointer; font-family: inherit\">{{log.nowText}}</button></div>\n</div>\n</sc-if>\n<sc-if value=\"{{log.editing}}\" hint-placeholder-val=\"{{ false }}\">\n<div style=\"position: relative; overflow: hidden; padding: 26px 20px 22px; background: #1E2341; color: #FFFFFF; display: flex; gap: 18px; align-items: flex-end\">\n<span aria-hidden=\"true\" style=\"position: absolute; right: -10px; bottom: -40px; font-size: 180px; font-weight: 700; line-height: 1; letter-spacing: -0.05em; color: #D63A35; opacity: 0.22; white-space: nowrap\">{{log.bigWord}}</span><sc-if value=\"{{log.bg}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{log.bg}}\" alt=\"\" style=\"{{log.bgStyle}}\"><span style=\"position: absolute; inset: 0; background: linear-gradient(90deg, rgba(20,22,40,0.55) 0%, rgba(20,22,40,0.72) 45%, rgba(20,22,40,0.35) 100%)\"></span></sc-if>\n<span style=\"{{log.bigCover}}\"><sc-if value=\"{{log.cover}}\" hint-placeholder-val=\"{{ true }}\"><img src=\"{{log.cover}}\" alt=\"{{log.coverAlt}}\" style=\"display: block; width: 100%; height: 100%; object-fit: cover\"></sc-if><sc-if value=\"{{log.noCover}}\" hint-placeholder-val=\"{{ false }}\"><span style=\"font-size: 44px; font-weight: 600; color: #F3EADB\">{{log.initial}}</span></sc-if></span>\n<div style=\"position: relative; display: flex; flex-direction: column; gap: 6px; min-width: 0; padding-bottom: 4px\">\n<span style=\"font-size: 12px; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; color: #F4B5A8\">{{log.typeText}}</span>\n<span style=\"font-size: 24px; font-weight: 600; line-height: 1.15\">{{log.titleText}}</span>\n<button type=\"button\" onClick=\"{{log.change}}\" style=\"align-self: flex-start; min-height: 36px; margin-top: 6px; padding: 0 14px; border-radius: 99px; border: 1.5px solid rgba(255,255,255,0.5); background: transparent; color: #FFFFFF; font-size: 13px; font-weight: 600; cursor: pointer\">Change title</button>\n</div>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 30px; padding: 24px 20px 0\">\n<sc-if value=\"{{log.manual}}\" hint-placeholder-val=\"{{ false }}\">\n<div style=\"display: flex; flex-direction: column; gap: 10px\">\n<label for=\"log-title\" style=\"font-size: 14px; font-weight: 600\">Title</label>\n<input id=\"log-title\" type=\"text\" value=\"{{title}}\" onInput=\"{{log.setTitle}}\" placeholder=\"What did you watch or read?\" style=\"height: 48px; padding: 0 14px; border-radius: 12px; border: 1.5px solid rgba(30,35,65,0.18); background: #FFFFFF; color: #1E2341; font-size: 16px; box-sizing: border-box; width: 100%\">\n<sc-if value=\"{{log.autoMatch}}\" hint-placeholder-val=\"{{ false }}\"><div role=\"status\" style=\"display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 12px; background: rgba(214,58,53,0.16)\"><span style=\"flex: 1 1 auto; min-width: 0; font-size: 13px; color: #1E2341\">Picture found: <b>{{log.autoMatch}}</b></span><button type=\"button\" onClick=\"{{log.useMatch}}\" style=\"flex: none; min-height: 32px; padding: 0 12px; border: 0; border-radius: 99px; background: #1E2341; color: #FFFFFF; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit\">Use name</button><button type=\"button\" onClick=\"{{log.dropMatch}}\" style=\"flex: none; min-height: 32px; padding: 0 10px; border: 0; background: transparent; color: #5F6178; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit\">Not it</button></div></sc-if>\n</div>\n</sc-if>\n<div style=\"display: flex; flex-direction: column; gap: 14px; align-items: center; padding: 20px 12px; border-radius: 14px; background: #FFFFFF\">\n<span style=\"font-size: 52px; font-weight: 800; line-height: 1; letter-spacing: -0.02em\">{{log.rateBig}}</span>\n<span style=\"font-size: 14px; font-weight: 600; color: #5F6178; margin-top: -6px\">{{log.rateText}}</span>\n<div id=\"rate-row\" role=\"group\" aria-label=\"Rating out of 5\" onTouchStart=\"{{log.slide}}\" onTouchMove=\"{{log.slide}}\" style=\"display: flex; gap: 6px; touch-action: none; padding: 4px 0\">\n<sc-for list=\"{{log.stars}}\" as=\"st\" hint-placeholder-count=\"5\">\n<span style=\"position: relative; display: inline-block; width: 52px; height: 52px\">\n<svg width=\"52\" height=\"52\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" style=\"position: absolute; inset: 0\"><path d=\"M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z\" fill=\"#E5DCCB\"></path></svg>\n<span style=\"{{st.fillStyle}}\"><svg width=\"52\" height=\"52\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z\" fill=\"#D63A35\"></path></svg></span>\n<button type=\"button\" onClick=\"{{st.left}}\" aria-label=\"{{st.leftLabel}}\" style=\"position: absolute; left: 0; top: 0; width: 50%; height: 100%; background: transparent; border: 0; padding: 0; cursor: pointer\"></button>\n<button type=\"button\" onClick=\"{{st.right}}\" aria-label=\"{{st.rightLabel}}\" style=\"position: absolute; right: 0; top: 0; width: 50%; height: 100%; background: transparent; border: 0; padding: 0; cursor: pointer\"></button>\n</span>\n</sc-for>\n</div>\n<div aria-hidden=\"true\" style=\"position: relative; width: 284px; max-width: 100%; height: 4px; border-radius: 2px; background: #E5DCCB\"><span style=\"{{log.rateBar}}\"></span><span style=\"{{log.rateKnob}}\"></span></div>\n<span style=\"font-size: 13px; color: #5F6178\">{{log.rateHint}}</span>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 10px\">\n<span style=\"font-size: 14px; font-weight: 600\">Type</span>\n<div role=\"group\" aria-label=\"Type\" style=\"display: flex; gap: 6px; flex-wrap: wrap\"><sc-for list=\"{{log.kinds}}\" as=\"o\" hint-placeholder-count=\"4\"><button type=\"button\" onClick=\"{{o.pick}}\" aria-pressed=\"{{o.pressed}}\" style=\"{{o.style}}\">{{o.name}}</button></sc-for></div>\n<sc-if value=\"{{log.hasSubs}}\" hint-placeholder-val=\"{{ false }}\"><div role=\"group\" aria-label=\"Kind of show\" style=\"display: flex; gap: 6px; flex-wrap: wrap\"><sc-for list=\"{{log.subs}}\" as=\"o\" hint-placeholder-count=\"3\"><button type=\"button\" onClick=\"{{o.pick}}\" aria-pressed=\"{{o.pressed}}\" style=\"{{o.style}}\">{{o.name}}</button></sc-for></div></sc-if>\n<div style=\"display: flex; align-items: center; gap: 10px; flex-wrap: wrap\"><button type=\"button\" onClick=\"{{log.findPic}}\" style=\"min-height: 40px; padding: 0 16px; border: 0; border-radius: 99px; background: #1E2341; color: #FFFFFF; font-size: 14px; font-weight: 700; cursor: pointer; font-family: inherit\">{{log.findText}}</button><span role=\"status\" style=\"font-size: 13px; color: #5F6178\">{{log.picNote}}</span></div>\n</div>\n<sc-if value=\"{{log.isShow}}\" hint-placeholder-val=\"{{ true }}\">\n<div style=\"display: flex; flex-direction: column; gap: 10px\">\n<span style=\"font-size: 14px; font-weight: 600\">Where are you up to?</span>\n<div role=\"group\" aria-label=\"Status\" style=\"display: grid; grid-template-columns: 1fr 1fr; padding: 3px; border-radius: 12px; background: rgba(30,35,65,0.08)\"><sc-for list=\"{{log.statuses}}\" as=\"o\" hint-placeholder-count=\"2\"><button type=\"button\" onClick=\"{{o.pick}}\" aria-pressed=\"{{o.pressed}}\" style=\"{{o.style}}\">{{o.name}}</button></sc-for></div>\n</div>\n</sc-if>\n<div style=\"display: flex; flex-direction: column; gap: 10px\">\n<span style=\"font-size: 14px; font-weight: 600\">When</span>\n<div style=\"display: flex; gap: 6px; flex-wrap: wrap; align-items: center\"><sc-for list=\"{{log.days}}\" as=\"o\" hint-placeholder-count=\"2\"><button type=\"button\" onClick=\"{{o.pick}}\" aria-pressed=\"{{o.pressed}}\" style=\"{{o.style}}\">{{o.name}}</button></sc-for>\n<label for=\"log-date\" style=\"position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)\">Pick a date</label>\n<input id=\"log-date\" type=\"date\" value=\"{{date}}\" onChange=\"{{log.setDate}}\" style=\"height: 40px; padding: 0 12px; border-radius: 99px; border: 1.5px solid rgba(30,35,65,0.18); background: #FFFFFF; color: #1E2341; font-size: 14px; font-family: inherit\">\n</div>\n</div>\n<div style=\"display: flex; flex-direction: column; gap: 10px\">\n<label for=\"log-note\" style=\"font-size: 14px; font-weight: 600\">Review <span style=\"font-weight: 400; color: #5F6178\">(optional)</span></label>\n<textarea id=\"log-note\" rows=\"4\" value=\"{{note}}\" onInput=\"{{log.setNote}}\" placeholder=\"What did you think?\" style=\"padding: 12px 14px; border-radius: 12px; border: 1.5px solid rgba(30,35,65,0.18); background: #FFFFFF; color: #1E2341; font-size: 16px; font-family: inherit; resize: vertical\"></textarea>\n</div>\n<label style=\"align-self: flex-start; display: inline-flex; align-items: center; gap: 8px; min-height: 40px; color: #1E2341; font-size: 14px; font-weight: 600; cursor: pointer\"><svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#1E2341\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4\"></path></svg>Use my own picture<input type=\"file\" accept=\"image/*\" onChange=\"{{pickCover}}\" style=\"position: absolute; width: 1px; height: 1px; opacity: 0\"></label>\n<sc-if value=\"{{error}}\" hint-placeholder-val=\"{{ false }}\"><div role=\"alert\" style=\"color: #B3261E; font-size: 14px; font-weight: 600\">{{error}}</div></sc-if>\n</div>\n<div style=\"position: sticky; bottom: 0; margin-top: 28px; padding: 14px 20px 18px; background: linear-gradient(180deg, rgba(243,234,219,0) 0%, #F3EADB 30%)\">\n<button type=\"button\" onClick=\"{{add}}\" style=\"width: 100%; height: 54px; border: 0; border-radius: 14px; background: #D63A35; color: #FFFFFF; font-size: 17px; font-weight: 600; cursor: pointer; box-shadow: 0 8px 20px rgba(214,58,53,0.3)\">{{log.saveText}}</button>\n<sc-if value=\"{{log.canPark}}\" hint-placeholder-val=\"{{ true }}\"><div style=\"display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px\"><button type=\"button\" onClick=\"{{log.saveWant}}\" style=\"min-height: 44px; border: 1.5px solid rgba(30,35,65,0.2); border-radius: 12px; background: #FFFFFF; color: #1E2341; font-size: 14px; font-weight: 600; cursor: pointer\">Save for later</button><button type=\"button\" onClick=\"{{log.startNow}}\" style=\"min-height: 44px; border: 1.5px solid rgba(30,35,65,0.2); border-radius: 12px; background: #FFFFFF; color: #1E2341; font-size: 14px; font-weight: 600; cursor: pointer\">{{log.startText}}</button></div></sc-if>\n</div>\n</sc-if>\n</div>\n<sc-if value=\"{{logNav}}\" hint-placeholder-val=\"{{ false }}\">\n<nav aria-label=\"Main\" style=\"position: fixed; left: 0; right: 0; bottom: 18px; z-index: 50; display: flex; justify-content: center; pointer-events: none\">\n<button type=\"button\" onClick=\"{{openLog}}\" aria-label=\"Search or log\" style=\"pointer-events: auto; width: 60px; height: 60px; border: 0; border-radius: 99px; background: #D63A35; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 8px 20px rgba(214,58,53,0.4)\"><svg width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"2.6\" stroke-linecap=\"round\"><path d=\"M12 5v14M5 12h14\"></path></svg></button>\n</nav>\n</sc-if>\n</sc-if>\n</div>\n";
window.APP = mountDC(document.getElementById("app"), TEMPLATE, Component);
/* Deep links for iPhone Shortcuts: #log, #log-anime, #log-manga, #log-novel, #log-show, #diary,
   and section pages for widgets: #section-novel, #section-manga, #section-anime, #section-series (or -show) */
(function () {
  const CAT = { anime: 'Anime', manga: 'Manga', novel: 'Novel', show: 'Series', series: 'Series' };
  function go() {
    const h = (location.hash || '').slice(1).toLowerCase();
    if (!h) return;
    const nav = document.querySelector('nav');
    const btn = (re) => nav && Array.from(nav.querySelectorAll('button')).find((b) => re.test((b.getAttribute('aria-label') || '') + ' ' + b.textContent));
    if (h === 'diary') { if (!window.APP) return; window.APP.setState({ logOpen: false, screen: 'diary', section: 'All', filter: 'All', openId: null }); try { window.scrollTo(0, 0); } catch (e) {} }
    else if (h.indexOf('log') === 0) {
      const b = btn(/search or log/i); if (!b) return;
      b.click();
      const c = CAT[h.split('-')[1]];
      if (c) setTimeout(() => window.APP && window.APP.setState({ logCat: c }), 0);
      setTimeout(() => { const q = document.getElementById('log-q'); q && q.focus(); }, 300);
    } else if (h.indexOf('section-') === 0) {
      const c = CAT[h.slice(8)]; if (!c || !window.APP) return;
      window.APP.setState({ logOpen: false, section: c, filter: 'All', openId: null, screen: '', stackHold: true });
      try { window.scrollTo(0, 0); } catch (e) {}
    } else return;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  }
  window.addEventListener('hashchange', go);
  setTimeout(go, 50);
})();

/* Keep the app up to date: check for a new version on open and whenever the app comes back to the front.
   When a new version takes over, reload once (unless you're in the middle of logging). */
if ('serviceWorker' in navigator) {
  const hadSW = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    const check = () => { reg.update().catch(() => {}); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    check();
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadSW || reloaded) return;
    const busy = window.APP && window.APP.state && window.APP.state.logOpen && window.APP.state.logStep !== 'search';
    if (busy) return;
    reloaded = true; location.reload();
  });
}
/* Keep the log safe: ask the phone to never clear this site's storage, and warn when the page is open
   in a browser tab (or a mini browser inside another app), where iPhone may throw the log away. */
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}
(function () {
  const standalone = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  let hid = false; try { hid = sessionStorage.getItem('bookmarkd.keepHint') === '1'; } catch (e) {}
  if (standalone || hid) return;
  const show = () => {
    if (document.getElementById('bm-keep')) return;
    const b = document.createElement('div');
    b.id = 'bm-keep'; b.setAttribute('role', 'note');
    b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(88px + env(safe-area-inset-bottom));z-index:9000;max-width:496px;margin:0 auto;display:flex;gap:10px;align-items:flex-start;padding:12px 12px 12px 14px;border-radius:14px;background:#1E2341;color:#F3EADB;font:500 13px/1.4 Outfit,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);border-left:4px solid #D63A35';
    b.innerHTML = '<span style="flex:1"><b style="display:block;font-size:14px;margin-bottom:2px">Your log may not be kept here</b>Open this page in Safari, tap Share, then \u201cAdd to Home Screen\u201d. Use that icon from now on.</span><button type="button" aria-label="Hide this note" style="flex:none;width:32px;height:32px;border:0;border-radius:99px;background:rgba(255,255,255,.12);color:#F3EADB;font-size:15px;cursor:pointer">\u2715</button>';
    b.querySelector('button').onclick = () => { try { sessionStorage.setItem('bookmarkd.keepHint', '1'); } catch (e) {} b.remove(); };
    document.body.appendChild(b);
  };
  const wait = () => (document.documentElement.classList.contains('bm-locked') ? setTimeout(wait, 800) : show());
  setTimeout(wait, 1500);
})();
