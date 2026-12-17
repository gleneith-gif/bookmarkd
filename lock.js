/* Bookmark'd passcode lock. Runs before app.js. The PIN never leaves this phone:
   only a salted SHA-256 hash is kept in localStorage. Face ID uses WebAuthn (platform authenticator). */
(function () {
  var K = 'bookmarkd.lock';
  var RELOCK_MS = 60000;
  var root = document.documentElement;
  root.classList.add('bm-locked');

  function load() { try { return JSON.parse(localStorage.getItem(K)) || null; } catch (e) { return null; } }
  function save(v) { localStorage.setItem(K, JSON.stringify(v)); }
  function b64(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))); }
  function unb64(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  function rand(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return a; }
  function hash(salt, pin) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin)).then(b64);
  }
  var canBio = false; /* Face ID removed at Glen's request (2026-12-17) */

  var css = document.createElement('style');
  css.textContent =
    'html.bm-locked #app{visibility:hidden}' +
    '#bm-lock{position:fixed;inset:0;z-index:99999;background:#F3EADB;display:none;flex-direction:column;align-items:center;justify-content:center;' +
    'font-family:Outfit,system-ui,sans-serif;color:#1E2341;padding:env(safe-area-inset-top) 24px env(safe-area-inset-bottom);-webkit-user-select:none;user-select:none}' +
    'html.bm-locked #bm-lock{display:flex}' +
    '#bm-lock img{width:72px;height:72px;border-radius:18px;margin-bottom:14px}' +
    '#bm-lock h1{font-size:22px;font-weight:800;margin:0 0 4px}' +
    '#bm-lock p{font-size:14px;color:#5F6178;margin:0 0 20px;text-align:center;min-height:19px}' +
    '#bm-lock .dots{display:flex;gap:14px;margin-bottom:28px}' +
    '#bm-lock .dots i{width:14px;height:14px;border-radius:50%;border:2px solid #1E2341;display:block}' +
    '#bm-lock .dots i.on{background:#1E2341}' +
    '#bm-lock .dots.bad{animation:bmShake .35s}' +
    '@keyframes bmShake{25%{transform:translateX(-8px)}75%{transform:translateX(8px)}}' +
    '#bm-lock .pad{display:grid;grid-template-columns:repeat(3,72px);gap:14px 22px}' +
    '#bm-lock .pad button{width:72px;height:72px;border-radius:50%;border:0;background:#fff;color:#1E2341;font:700 26px Outfit,system-ui,sans-serif;box-shadow:0 1px 0 rgba(30,35,65,.08)}' +
    '#bm-lock .pad button:active{background:#D63A35;color:#fff}' +
    '#bm-lock .pad button.ghost{background:transparent;box-shadow:none;font-size:15px}' +
    '#bm-lock .pad button.ghost:active{background:rgba(30,35,65,.08);color:#1E2341}' +
    '#bm-lock .row{display:flex;gap:10px;margin-top:22px;flex-wrap:wrap;justify-content:center}' +
    '#bm-lock .btn{border:0;border-radius:999px;padding:12px 20px;font:700 15px Outfit,system-ui,sans-serif;background:#D63A35;color:#fff}' +
    '#bm-lock .btn.soft{background:#fff;color:#1E2341}' +
    '#bm-lock .link{border:0;background:none;color:#5F6178;font:600 13px Outfit,system-ui,sans-serif;margin-top:18px;text-decoration:underline}';
  document.head.appendChild(css);

  var el, mode, entry = '', firstPin = '', fails = 0, waitUntil = 0, lastHidden = 0;

  function $(s) { return el.querySelector(s); }
  function build() {
    el = document.createElement('div');
    el.id = 'bm-lock';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Passcode lock');
    document.body.appendChild(el);
  }
  function screen(title, sub, extra) {
    var keys = '';
    [1, 2, 3, 4, 5, 6, 7, 8, 9].forEach(function (n) { keys += '<button data-k="' + n + '" aria-label="' + n + '">' + n + '</button>'; });
    keys += (mode === 'unlock' && false ? '<button class="ghost" data-act="bio" aria-label="Unlock with Face ID">Face ID</button>' : '<span></span>') +
      '<button data-k="0" aria-label="0">0</button><button class="ghost" data-act="del" aria-label="Delete">Delete</button>';
    el.innerHTML = '<img src="icon-192.png" alt="">' +
      '<h1>' + title + '</h1><p id="bm-sub">' + sub + '</p>' +
      '<div class="dots" aria-hidden="true"><i></i><i></i><i></i><i></i></div>' +
      '<div class="pad">' + keys + '</div>' + (extra || '');
    entry = '';
    paint();
  }
  function paint() {
    var d = el.querySelectorAll('.dots i');
    for (var i = 0; i < d.length; i++) d[i].className = i < entry.length ? 'on' : '';
  }
  function sub(t) { var s = $('#bm-sub'); if (s) s.textContent = t; }
  function shake() { var d = $('.dots'); d.classList.remove('bad'); void d.offsetWidth; d.classList.add('bad'); }
  function cfg() { return load() || {}; }

  // A Shortcut link (#log, #diary...) keeps its page; otherwise unlocking always lands on the Home dashboard.
  var fromLink = /^#(log|diary|section-)/.test(location.hash);
  function home() {
    if (fromLink) { fromLink = false; return; }
    try { if (window.APP && window.APP.setState) { window.APP.setState({ logOpen: false, section: 'All', filter: 'All', openId: null, screen: '' }); window.scrollTo(0, 0); } } catch (e) {}
  }
  function open() { root.classList.remove('bm-locked'); el.innerHTML = ''; home(); }

  function showSetup() { mode = 'set1'; screen('Set a passcode', 'Pick 4 numbers to lock your log on this phone.'); }
  function showUnlock() {
    mode = 'unlock';
    screen('Bookmark’d is locked', 'Enter your passcode.', '<button class="link" data-act="forgot">Forgot passcode?</button>');
    if (false) setTimeout(bio, 250);
  }
  function showBioOffer() {
    mode = 'bio-offer';
    el.innerHTML = '<img src="icon-192.png" alt=""><h1>Use Face ID too?</h1>' +
      '<p>Unlock with your face, and keep the passcode as a backup.</p>' +
      '<div class="row"><button class="btn" data-act="bio-on">Turn on Face ID</button><button class="btn soft" data-act="bio-skip">Not now</button></div>';
  }
  function showForgot() {
    mode = 'forgot';
    el.innerHTML = '<img src="icon-192.png" alt=""><h1>Forgot passcode?</h1>' +
      '<p>Your log is only stored on this phone, so the passcode can’t be sent to you.' +
      (false ? ' Unlock with Face ID, then set a new passcode.' : ' The only way back in is to erase the log on this phone and start again.') + '</p>' +
      '<div class="row">' + (false ? '<button class="btn" data-act="bio-reset">Use Face ID</button>' : '<button class="btn" data-act="erase">Erase and start again</button>') +
      '<button class="btn soft" data-act="back">Back</button></div>';
  }

  function digit(k) {
    var w = Math.max(waitUntil, cfg().wait || 0);
    if (Date.now() < w) { sub('Too many tries. Wait ' + Math.ceil((w - Date.now()) / 1000) + ' seconds.'); return; }
    if (entry.length >= 4) return;
    entry += k; paint();
    if (entry.length === 4) setTimeout(done, 120);
  }
  function done() {
    var pin = entry;
    if (mode === 'set1') { firstPin = pin; mode = 'set2'; screen('Type it again', 'Enter the same 4 numbers to confirm.'); return; }
    if (mode === 'set2') {
      if (pin !== firstPin) { mode = 'set1'; screen('Set a passcode', 'Those didn’t match. Try again.'); shake(); return; }
      var salt = b64(rand(16));
      hash(salt, pin).then(function (h) {
        var c = cfg(); c.salt = salt; c.hash = h; save(c);
        if (canBio && !c.bio) showBioOffer(); else open();
      });
      return;
    }
    if (mode === 'unlock') {
      var c = cfg();
      hash(c.salt, pin).then(function (h) {
        // Wrong tries are saved, so reloading the page doesn't reset the wait. Each 5 wrong tries doubles it (30s, 1m, 2m... up to 15m).
        var c2 = cfg();
        if (h === c.hash) { fails = 0; if (c2.fails || c2.wait) { delete c2.fails; delete c2.wait; save(c2); } open(); return; }
        c2.fails = (c2.fails || 0) + 1; shake(); entry = ''; paint();
        if (c2.fails % 5 === 0) { var secs = Math.min(900, 30 * Math.pow(2, c2.fails / 5 - 1)); c2.wait = Date.now() + secs * 1000; waitUntil = c2.wait; save(c2); sub('Too many tries. Wait ' + (secs < 60 ? secs + ' seconds.' : Math.round(secs / 60) + ' minutes.')); }
        else { save(c2); sub('Wrong passcode. Try again.'); }
      });
    }
  }

  function bioOn() {
    var c = cfg();
    navigator.credentials.create({ publicKey: {
      challenge: rand(32),
      rp: { name: 'Bookmark’d' },
      user: { id: rand(16), name: 'bookmarkd', displayName: 'Bookmark’d' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000
    } }).then(function (cred) {
      c.bio = b64(cred.rawId); save(c); open();
    }).catch(function () { open(); });
  }
  function bio(after) {
    var c = cfg();
    if (!c.bio) return;
    navigator.credentials.get({ publicKey: {
      challenge: rand(32),
      allowCredentials: [{ type: 'public-key', id: unb64(c.bio) }],
      userVerification: 'required',
      timeout: 60000
    } }).then(function () { if (after) after(); else open(); })
      .catch(function () { if (mode === 'unlock') sub('Enter your passcode, or tap Face ID.'); });
  }

  function tap(e) {
    var b = e.target.closest('button');
    if (!b) return;
    var k = b.getAttribute('data-k'), a = b.getAttribute('data-act');
    if (k !== null) return digit(k);
    if (a === 'del') { entry = entry.slice(0, -1); paint(); }
    else if (a === 'bio') bio();
    else if (a === 'bio-on') bioOn();
    else if (a === 'bio-skip') open();
    else if (a === 'forgot') showForgot();
    else if (a === 'back') showUnlock();
    else if (a === 'bio-reset') bio(function () { var c = cfg(); delete c.hash; delete c.salt; save(c); showSetup(); });
    else if (a === 'erase') {
      if (b.getAttribute('data-sure')) { localStorage.clear(); location.reload(); }
      else { b.setAttribute('data-sure', '1'); b.textContent = 'Tap again to erase everything'; }
    }
  }
  function key(e) {
    if (!root.classList.contains('bm-locked')) return;
    if (/^[0-9]$/.test(e.key)) digit(e.key);
    else if (e.key === 'Backspace') { entry = entry.slice(0, -1); paint(); }
  }

  function lock() { root.classList.add('bm-locked'); if (cfg().hash) showUnlock(); else showSetup(); }

  function start() {
    build();
    el.addEventListener('click', tap);
    document.addEventListener('keydown', key);
    lock();
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) lastHidden = Date.now();
      else if (lastHidden && Date.now() - lastHidden > RELOCK_MS && cfg().hash && !root.classList.contains('bm-locked')) lock();
    });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  window.BMLOCK = { lock: lock };
})();
