/* Yently Kids home page — ONE login for the whole family, then links
   to all 9 subjects. A bundle family (one username/password for
   Arabic, Math, English, French, Spanish, Science, Geography, Coding
   and Reading) signs in here once, picks a kid (PIN when the kid has
   one), and lands on 9 subject cards. Tapping a card opens that
   subject with the same school — the picked kid carries over through
   a same-origin localStorage session, so the subject never asks the
   kid to pick a name or re-enter a PIN. Each subject app has its own
   switcher back here and to the other subjects, so nobody gets lost
   among the subject links. The family login and the kid PIN live in
   memory only; localStorage holds only a "this family signed in"
   flag and the picked kid's name + verified PIN (no family password
   is ever stored). Setup stays in the subject apps, behind the
   family login typed there. */
(function () {
  'use strict';

  function folderBase() {
    var p = location.pathname;
    var last = p.split('/').pop();
    if (last.indexOf('.') !== -1) return p.replace(/\/[^\/]*$/, '/');
    return p.charAt(p.length - 1) === '/' ? p : p + '/';
  }
  var BASE = window.RMS_BASE || folderBase();
  var params = {};
  try {
    location.search.replace(/[?&]+([^=&]+)=([^&]*)/gi, function (m, k, v) {
      params[decodeURIComponent(k)] = decodeURIComponent(v);
    });
  } catch (e) {}
  var SLUG = String(params.s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
  var SLUG_FROM_PATH = false;
  var slugResolved = false;
  if (!SLUG) {
    // Clean link (yently.com/<slug>): the middleware rewrites the
    // page server-side, so location.search is empty in the browser.
    // The family slug is then the last path segment. Ignore this
    // system's own folder name, so a bare /kids visit still shows
    // "not found" by design.
    var segs = location.pathname.split('/').filter(function (s) { return s; });
    var lastSeg = (segs[segs.length - 1] || '').toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
    if (lastSeg && lastSeg !== 'kids') { SLUG = lastSeg; SLUG_FROM_PATH = true; }
  }
  /* Clean link (yently.com/<slug>): the name in the link is the CLEAN
     name, which usually differs from the family's own slug. Look the
     clean name up in clean_links (public read) and use the real slug.
     Only runs when the slug came from the path. Fails open: any error
     keeps the path slug, and the page just shows "not found". */
  function resolveSlug() {
    if (!SLUG_FROM_PATH || slugResolved || !SLUG) return Promise.resolve();
    slugResolved = true;
    return fetch(SUPABASE_URL + '/rest/v1/clean_links?slug=eq.' + encodeURIComponent(SLUG) + '&select=shop_slug', {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY }
    }).then(function (res) { return res.ok ? res.json() : []; }).then(function (rows) {
      if (rows && rows[0] && rows[0].shop_slug) SLUG = String(rows[0].shop_slug).toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
    }).catch(function () {});
  }
  var FAMILY_KEY = 'yently-kids-home-family'; // {slug} — this device's family signed in here (no password stored)
  var HOME_SESSION_KEY = 'yently-kids-home'; // {slug, student, pin} — picked kid, PIN verified here; subject apps read it

  /* Public by design: the same publishable key the main Yently site ships
     in its own pages. Used only for the database calls below. */
  var SUPABASE_URL = 'https://deykvlxikzwwrygmkdly.supabase.co';
  var SUPABASE_ANON_KEY = 'sb_publishable_e2uwGgFB0SvVQS-TZahArQ_mjypz9Vr';

  var data = null; // bundle account: {name, students, pin_students, bundle:true}
  var familyLoggedIn = false; // true once the family username/password checked out (or the flag says so)
  var student = ''; // picked kid
  var pinName = ''; // kid awaiting PIN entry on the picker

  var SUBJECTS = [
    { key: 'arabic', label: 'Arabic', icon: '🔤', line: 'Letters, words and numbers' },
    { key: 'math', label: 'Math', icon: '🔢', line: 'Adding, taking away and more' },
    { key: 'english', label: 'English', icon: '📖', line: 'Words and spelling games' },
    { key: 'french', label: 'French', icon: '🇫🇷', line: 'French words the fun way' },
    { key: 'spanish', label: 'Spanish', icon: '🇪🇸', line: 'Spanish words by playing' },
    { key: 'science', label: 'Science', icon: '🔬', line: 'Quizzes and amazing facts' },
    { key: 'geography', label: 'Geography', icon: '🌍', line: 'Countries, capitals and flags' },
    { key: 'coding', label: 'Coding', icon: '🤖', line: 'Help the robot find the star' },
    { key: 'reading', label: 'Reading', icon: '📚', line: 'A cosy reading corner' }
  ];

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function rpc(name, body) {
    return fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!res.ok) throw new Error((j && j.message) || 'request failed');
        return j;
      });
    });
  }
  var YENTLY_BADGE_HTML = '<div id="yently-badge" style="margin-top:10px;background:#161d44;border-radius:8px;padding:8px 12px;text-align:center;"><a href="https://yently.com" target="_blank" rel="noopener" style="color:#fff;text-decoration:none;display:inline-flex;align-items:center;gap:8px;font-size:13px;"><img src="/logo.webp" alt="Yently" style="height:20px;width:auto;border-radius:4px;">Powered by YENTLY.com</a></div>';
  var YENTLY_BADGE_TOP_HTML = '<div id="yently-badge-top" style="background:#161d44;padding:4px 12px;text-align:center;margin-bottom:0;"><a href="https://yently.com" target="_blank" rel="noopener" style="color:#fff;text-decoration:none;display:inline-flex;align-items:center;gap:6px;font-size:12px;"><img src="/logo.webp" alt="Yently" style="height:16px;width:auto;border-radius:3px;">Powered by YENTLY.com</a></div>';
  function showYentlyBadgeTop() {
    if ($('yently-badge-top')) return;
    var header = $('site-header');
    if (!header) return;
    header.insertAdjacentHTML('afterend', YENTLY_BADGE_TOP_HTML);
  }

  function writeKidSession(pin) {
    try { localStorage.setItem(HOME_SESSION_KEY, JSON.stringify({ slug: SLUG, student: student, pin: pin || '' })); } catch (e) {}
  }
  function clearKidSession() {
    try { localStorage.removeItem(HOME_SESSION_KEY); } catch (e) {}
  }
  function clearFamilyFlag() {
    try { localStorage.removeItem(FAMILY_KEY); } catch (e) {}
  }

  function renderHome() {
    var el = $('view-home');
    if (!data) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    var students = data.students || [];
    var html = '';
    if (!familyLoggedIn) {
      /* Step 1: the family signs in once with the username and
         password Yently gave them. */
      html += '<div class="card"><h2>👋 Welcome to Yently Kids!</h2>' +
        '<p class="info">Sign in with your family username and password to open your 9 subjects.</p>' +
        '<label>Username</label><input id="home-user" type="text" autocomplete="username">' +
        '<label>Password</label><input id="home-pass" type="password" autocomplete="current-password">' +
        '<div class="row"><button id="home-go">Sign in</button></div>' +
        '<div id="home-out" style="margin-top:12px"></div></div>';
      el.innerHTML = html;
      $('home-go').addEventListener('click', function () {
        var out = $('home-out');
        var u = $('home-user').value.trim();
        var p = $('home-pass').value;
        out.innerHTML = '<p class="info">Checking…</p>';
        rpc('check_kids_bundle_login', { p_slug: SLUG, p_username: u, p_password: p }).then(function (ok) {
          if (ok === true) {
            familyLoggedIn = true;
            try { localStorage.setItem(FAMILY_KEY, JSON.stringify({ slug: SLUG })); } catch (e) {}
            renderHome();
          } else {
            out.innerHTML = '<p class="error">Wrong username or password.</p>';
          }
        }).catch(function () {
          out.innerHTML = '<p class="error">Could not reach the sign-in check. Please try again in a moment.</p>';
        });
      });
      return;
    }
    if (!student) {
      /* Step 2: pick a kid. A kid with a PIN set must enter it. */
      html += '<div class="row" style="margin-bottom:12px"><button id="home-sign-out" class="secondary">Sign out</button></div>';
      html += '<div class="card"><h2>👋 Hello!</h2><p class="info">Who is playing today? — Pick your name:</p>';
      if (!students.length) {
        html += '<p class="info">No students yet. Ask your teacher to add names in a subject\'s Setup.</p>';
      } else {
        html += '<div class="student-grid">';
        students.forEach(function (s) {
          html += '<button class="student-btn" data-student="' + esc(s) + '">' + esc(s) + '</button>';
        });
        html += '</div>';
      }
      html += '</div>';
      /* PIN gate: a student with a PIN set must enter it before
         playing. The prompt is in-page, never a native prompt(). */
      if (pinName) {
        html += '<div class="card"><h2>🔒 PIN</h2>' +
          '<p class="info">Enter ' + esc(pinName) + '\'s 4-digit PIN:</p>' +
          '<label>PIN</label><input id="pin-input" type="password" inputmode="numeric" maxlength="4" autocomplete="off">' +
          '<div class="row"><button id="pin-ok">OK</button><button id="pin-cancel" class="secondary">Cancel</button></div>' +
          '<div id="pin-out" style="margin-top:12px"></div></div>';
      }
      el.innerHTML = html;
      el.querySelectorAll('[data-student]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var name = btn.getAttribute('data-student');
          if ((data.pin_students || []).indexOf(name) !== -1) {
            pinName = name;
            renderHome();
            return;
          }
          student = name;
          pinName = '';
          writeKidSession('');
          renderHome();
        });
      });
      var pinInput = $('pin-input');
      if (pinInput) {
        pinInput.addEventListener('input', function () {
          pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 4);
        });
        $('pin-ok').addEventListener('click', function () {
          var out = $('pin-out');
          var pin = pinInput.value;
          if (!/^\d{4}$/.test(pin)) {
            out.innerHTML = '<p class="error">Enter the 4-digit PIN.</p>';
            return;
          }
          out.innerHTML = '<p class="info">Checking…</p>';
          rpc('check_kids_bundle_student_pin', { p_slug: SLUG, p_student_name: pinName, p_pin: pin }).then(function (ok) {
            if (ok === true) {
              student = pinName;
              pinName = '';
              writeKidSession(pin);
              renderHome();
            } else {
              out.innerHTML = '<p class="error">Wrong PIN.</p>';
            }
          }).catch(function () {
            out.innerHTML = '<p class="error">Could not reach the PIN check. Please try again in a moment.</p>';
          });
        });
        $('pin-cancel').addEventListener('click', function () { pinName = ''; renderHome(); });
        pinInput.focus();
      }
      $('home-sign-out').addEventListener('click', function () {
        familyLoggedIn = false;
        student = '';
        pinName = '';
        clearKidSession();
        clearFamilyFlag();
        renderHome();
      });
      return;
    }
    /* Step 3: all 9 subjects, one tap each. The picked kid carries
       into every subject — no second login, no second PIN. */
    html += '<div class="row" style="margin-bottom:12px"><button id="home-switch-kid" class="secondary">Switch kid</button><button id="home-sign-out" class="secondary">Sign out</button></div>';
    html += '<div class="card"><h2>🎉 Hi ' + esc(student) + '! Pick a subject:</h2>' +
      '<p class="info">One login opens all 9 subjects — tap one to play. Use the subject dropdown menu at the top of any subject to switch, or come back here.</p></div>' +
      '<div class="subject-grid">';
    SUBJECTS.forEach(function (s) {
      html += '<a class="subject-card" href="/kids-' + s.key + '?s=' + encodeURIComponent(SLUG) + '">' +
        '<div class="subject-icon">' + s.icon + '</div>' +
        '<div class="subject-name">' + s.label + '</div>' +
        '<div class="subject-go">' + s.line + ' — Play →</div></a>';
    });
    html += '</div>';
    el.innerHTML = html;
    $('home-switch-kid').addEventListener('click', function () {
      student = '';
      pinName = '';
      clearKidSession();
      renderHome();
    });
    $('home-sign-out').addEventListener('click', function () {
      familyLoggedIn = false;
      student = '';
      pinName = '';
      clearKidSession();
      clearFamilyFlag();
      renderHome();
    });
  }

  /* ---------- Start ---------- */
  var toTop = $('to-top');
  if (toTop) {
    toTop.addEventListener('click', function () { window.scrollTo(0, 0); });
    /* Same as the subject apps: the button is fixed at the bottom of
       the screen, so always-visible it floats over content at the top
       of the page on phone width. Show it only once scrolled down. */
    var showToTop = function () { toTop.style.display = window.scrollY > 200 ? '' : 'none'; };
    window.addEventListener('scroll', showToTop, { passive: true });
    showToTop();
  }
  if (!SLUG) {
    $('site-name').textContent = 'Yently Kids — home not found';
    $('view-home').innerHTML = '<div class="error">This link doesn\'t point to a Yently Kids home. Check the link and try again — ask Yently for your family link.</div>';
  } else {
    resolveSlug().then(function () {
      return rpc('get_kids_bundle_live', { p_slug: SLUG });
    }).then(function (json) {
      if (!json || !json.name) throw new Error('not found');
      data = json;
      data.students = data.students || [];
      return rpc('get_kids_bundle_logo', { p_slug: SLUG }).then(function (logo) {
        data.logo = logo || '';
      }).catch(function () { data.logo = ''; });
    }).then(function () {
      /* Returning family: the flag skips the username/password form.
         Returning kid: the session skips the picker too. Neither
         stores a password — the family login is still asked on a
         fresh device, and a PIN is still asked for a PIN kid on a
         fresh device. */
      try {
        var flag = JSON.parse(localStorage.getItem(FAMILY_KEY) || 'null');
        if (flag && flag.slug === SLUG) familyLoggedIn = true;
      } catch (e) {}
      if (familyLoggedIn) {
        try {
          var hs = JSON.parse(localStorage.getItem(HOME_SESSION_KEY) || 'null');
          if (hs && hs.slug === SLUG && hs.student && data.students.indexOf(hs.student) !== -1) {
            student = hs.student;
          }
        } catch (e) {}
      }
      document.title = data.name || 'Yently Kids';
      var logo = $('site-logo');
      if (logo && data.logo) { logo.src = (/^https?:\/\//.test(data.logo) ? data.logo : BASE + data.logo); logo.hidden = false; }
      $('site-name').textContent = data.name || 'Yently Kids';
      $('site-about').textContent = 'All 9 subjects in one place — pick a subject and play!';
      $('site-footer').innerHTML = YENTLY_BADGE_HTML;
      showYentlyBadgeTop();
      renderHome();
    }).catch(function () {
      $('site-name').textContent = 'Yently Kids — home not found';
      $('view-home').innerHTML = '<div class="error">This link doesn\'t point to a Yently Kids home yet. Check the link and try again.</div>';
    });
  }
})();
