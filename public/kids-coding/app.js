/* Kids Coding page app — ONE folder for every school.
   The school comes from its own private link, and its students and
   puzzles live in the database — there is no data.json file here.
   Visitors see the last APPROVED puzzles. The school logs in with
   the username + password the admin created for it (that login is
   what Yently sells); Setup edits save as a draft, and the Upload
   button sends the draft to the admin for approval. Approval makes
   the draft live instantly — no file swap, no redeploy wait. Student names are the exception: adding or removing a student goes live at once, up to the school's student limit (3 included + paid extra kids).
   Play is PUBLIC: a child picks their name, picks a puzzle, and
   builds a program from blocks — Move forward, Turn left, Turn
   right, and Repeat 2× / 3× / 4×. A Repeat block repeats the NEXT
   block that many times (Repeat 3× + Move forward = 3 moves).
   No Blockly library is loaded: this is a small tap-to-add block
   system of our own, inspired by Blockly Games' Maze, so the
   folder stays self-contained and works offline of any CDN.
   The Teacher tab needs the school's shared teacher password
   (one password for everybody, set by the admin; schools with
   none set stay fully open). Solved puzzles are saved with the
   record RPC and shown as stars next to each puzzle. All
   credentials live in memory only: a reload asks again. */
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
    // The shop slug is then the last path segment. Ignore this
    // system's own folder name, so a bare /kids-coding visit still
    // shows "not found" by design.
    var segs = location.pathname.split('/').filter(function (s) { return s; });
    var lastSeg = (segs[segs.length - 1] || '').toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
    if (lastSeg && lastSeg !== 'kids-coding') { SLUG = lastSeg; SLUG_FROM_PATH = true; }
  }
  // Clean link (yently.com/<slug>): the name in the link is the CLEAN
  // name, which usually differs from the shop's own slug (e.g.
  // yently.com/testlink opens the Demo POS shop, slug demo-pos).
  // The middleware rewrites the page, but the browser address stays
  // clean, so look the clean name up in clean_links (public read)
  // and use the real shop slug. Only runs when the slug came from
  // the path (no ?s=/?r=/... query). Fails open: any error keeps
  // the path slug, and the shop just shows "not found" as before.
  function resolveSlug() {
    if (!SLUG_FROM_PATH || slugResolved || !SLUG) return Promise.resolve();
    slugResolved = true;
    return fetch(SUPABASE_URL + '/rest/v1/clean_links?slug=eq.' + encodeURIComponent(SLUG) + '&select=shop_slug', {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY }
    }).then(function (res) { return res.ok ? res.json() : []; }).then(function (rows) {
      if (rows && rows[0] && rows[0].shop_slug) SLUG = String(rows[0].shop_slug).toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
    }).catch(function () {});
  }
  var STUDENT_KEY = 'kids-coding-student-' + SLUG;
  var SOLVED_KEY = 'kids-coding-solved-' + SLUG;
  var HOME_SESSION_KEY = 'yently-kids-home'; // bundle home page: {slug, student, pin} written after the family picks a kid there (PIN verified on the home page)

  /* Public by design: the same publishable key the main Yently site ships
     in its own pages. Used only for the database calls below. */
  var SUPABASE_URL = 'https://deykvlxikzwwrygmkdly.supabase.co';
  var SUPABASE_ANON_KEY = 'sb_publishable_e2uwGgFB0SvVQS-TZahArQ_mjypz9Vr';

  var data = null; // live school info + puzzles (visitors)
  var systemOff = false; // Yently Admin kill switch (menu 4 → Systems On/Off): true while this system is switched off
  var shopOff = false; // per-shop switch (menu 4 → Shops On/Off): true while this shop is switched off
  var draft = null; // school draft (Setup)
  var draftStatus = 'editing';
  /* Direct Upload: when Yently has switched it on for this shop,
     an upload goes live straight away instead of waiting for
     approval. Checked once when Setup opens and cached for the
     session; any failure leaves it off, so the old wording stays. */
  var directUploadOn = false;
  var hasCleanLink = false; // the school already has a clean link — for the Add-ons section (clean_link_exists, fetched in openSetup)
  var chatOn = false; // live chat switched on for this school — for the Add-ons section (shop_chat_enabled, fetched in openSetup)
  var cleanLinkSlug = ''; // the school's live clean-link word, fetched on demand for the "Your live link" line
  var addonsSelected = ''; // the add-on whose details panel is open ('' = none)
  var brandingRemoved = false; // the "Powered by YENTLY.com" banners are off for this school — for the Add-ons section (branding_removed, fetched in openSetup)
  var emailNotifOn = true; // email notifications to the owner: ON unless the owner switched them off in Setup (email_notifications_enabled, fetched in openSetup; any failure leaves them on — Yently's own copy is never gated by this switch)
  var studentLimit = 3; // students included in the plan (3) + paid extra kids; fetched in openSetup, falls back to 3
  var staffCreds = null; // {u, p} in memory only, never stored
  var teacherPass = null; // teacher password in memory only, never stored
  var teacherUnlocked = false; // true once the teacher password is entered, or when the school has none set
  var schoolUnlocked = false; // true once the school password is entered, or when the school has none set
  var schoolPassSet = false; // true once the school-password status check says a password is set
  var currentView = 'play';

  /* ---------- Play state ---------- */
  var student = ''; // picked student name
  var puzzleId = null; // picked puzzle id
  var program = []; // blocks: {t:'fwd'|'left'|'right'|'rep', k:number}
  var robot = null; // {r, c, dir} — dir 0 up, 1 right, 2 down, 3 left
  var running = false;
  var runTimer = null;
  var runSteps = []; // expanded steps: {block, action}
  var runIdx = 0;
  var playMsg = ''; // message line under the grid (bump / win / try again)
  var playMsgKind = ''; // '', 'win', 'oops'
  var lastSolve = null; // session review sheet: the just-solved puzzle (name, par, blocks used, stars, block list) — in memory only
  var solved = loadSolved(); // {student: {puzzleId: stars}} — local copy of saved stars
  var delPuzzleIdx = null; // Setup puzzle index awaiting an in-page delete confirmation
  var editPuzzleIdx = null; // Setup puzzle index being edited, or -1 for a new puzzle
  var editPuzzle = null; // working copy of the puzzle being edited in Setup
  var studentPin = ''; // verified PIN for the current student, session only, never stored
  var pinName = ''; // student awaiting PIN entry on the picker
  var delScoreId = null; // teacher scores: score id awaiting an in-page delete confirmation
  var delScoreErr = ''; // teacher scores: delete error to show on the next list render
  var teacherList = null; // teacher scores: last fetched list — the list renders from here, so the filter and paging survive re-renders
  var teacherFilter = ''; // teacher scores: student filter ('' = all students)
  var teacherShown = 20; // teacher scores: how many rows are shown (20 per page + Show more)
  var teacherClearMsg = ''; // teacher scores: clear result to show on the next list render

  var ARROWS = ['⬆️', '➡️', '⬇️', '⬅️'];
  var DIRS = [[-1, 0], [0, 1], [1, 0], [0, -1]];

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* Speaker button (Nov 2026): tap the 🔊 button to hear a word read
     aloud with the browser's built-in speech (window.speechSynthesis).
     Never auto-plays — only on tap. Cancels any speech already playing
     first; a graceful no-op when speechSynthesis is unavailable. Words
     are passed as-is (Arabic harakat included, never stripped). */
  function speakWord(text, lang) {
    if (!text) return;
    try {
      if (!('speechSynthesis' in window) || !window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      var target = lang || 'en-US';
      var u = new SpeechSynthesisUtterance(String(text));
      u.lang = target;
      u.rate = 0.9;
      try {
        var prefix = target.split('-')[0].toLowerCase();
        var voices = window.speechSynthesis.getVoices() || [];
        for (var i = 0; i < voices.length; i++) {
          if (voices[i] && voices[i].lang && String(voices[i].lang).toLowerCase().indexOf(prefix) === 0) { u.voice = voices[i]; break; }
        }
      } catch (e) {}
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  function speakBtnHtml(text, lang) {
    return '<button type="button" class="speak-btn" data-speak="' + esc(text) + '"' + (lang ? ' data-speak-lang="' + esc(lang) + '"' : '') + ' aria-label="Hear it" title="Hear it" style="font-size:20px;padding:4px 8px;margin-left:8px;cursor:pointer;background:#fff;border:1px solid #ccc;border-radius:8px;line-height:1;vertical-align:middle">\uD83D\uDD0A</button>';
  }
  function wireSpeakButtons(scope) {
    if (!scope || !scope.querySelectorAll) return;
    scope.querySelectorAll('[data-speak]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        speakWord(btn.getAttribute('data-speak'), btn.getAttribute('data-speak-lang') || undefined);
      });
    });
  }
  /* Plain words for the robot blocks (no emoji), so the speaker
     reads "Move forward" instead of the emoji. */
  function speakLabel(b) {
    if (b.t === 'fwd') return 'Move forward';
    if (b.t === 'left') return 'Turn left';
    if (b.t === 'right') return 'Turn right';
    return 'Repeat ' + (b.k || 2) + ' times the next block';
  }
  function loadSolved() {
    try { return JSON.parse(localStorage.getItem(SOLVED_KEY) || '{}'); }
    catch (e) { return {}; }
  }
  function saveSolved() {
    try { localStorage.setItem(SOLVED_KEY, JSON.stringify(solved)); } catch (e) {}
  }
  try { student = localStorage.getItem(STUDENT_KEY) || ''; } catch (e) {}
  function rpc(name, body) {
    return fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
      body: JSON.stringify(body)
    }).then(function (res) {
      /* Some calls (save/upload/record) return no body at all — read
         text first and only parse when there is something to parse,
         so an empty success reply is not mistaken for a failure. */
      return res.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!res.ok) throw new Error((j && j.message) || 'request failed');
        return j;
      });
    });
  }
  /* System kill switch (Admin menu 4 → Systems On/Off): true only
     when list_system_switches has a row for this system with
     visible === false. Any error, missing row, or missing RPC
     means false (On) — the school stays up rather than going
     dark on a lookup failure. */
  /* Per-shop switch (Admin → menu 4 → Shops On/Off): true when this
     shop alone is switched off. Same fail-open shape as
     checkSystemOff — an RPC error or a missing row means On. */
  function checkShopOff() {
    try {
      if (typeof rpc !== 'function' || !SLUG) return Promise.resolve(false);
      return rpc('shop_is_visible', { p_system: 'kids-coding', p_slug: SLUG }).then(function (v) {
        return v === false;
      }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  function checkSystemOff() {
    try {
      if (typeof rpc !== 'function') return Promise.resolve(false);
      return rpc('list_system_switches', {}).then(function (rows) {
        try {
          rows = rows || [];
          for (var i = 0; i < rows.length; i++) {
            if (rows[i] && rows[i].system === 'kids-coding' && rows[i].visible === false) return true;
          }
        } catch (e) {}
        return false;
      }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function notifyEmail(subject, record) {
    try {
      fetch(SUPABASE_URL + '/functions/v1/send-notification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
        body: JSON.stringify({ subject: subject, table: 'kids_coding_draft', record: record })
      }).catch(function () {});
    } catch (e) {}
  }

  /* ---------- Puzzles ---------- */
  function getPuzzle(id) {
    var list = (data && data.puzzles) || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
    return null;
  }
  function puzzleStars(id) {
    if (!student || !solved[student]) return 0;
    return solved[student][String(id)] || 0;
  }
  function starsText(n) {
    if (n >= 3) return '⭐⭐⭐';
    if (n === 2) return '⭐⭐';
    if (n === 1) return '⭐';
    return '';
  }
  function isWall(p, r, c) {
    var walls = p.walls || [];
    for (var i = 0; i < walls.length; i++) {
      if (walls[i][0] === r && walls[i][1] === c) return true;
    }
    return false;
  }
  function resetRobot() {
    var p = getPuzzle(puzzleId);
    if (!p) { robot = null; return; }
    robot = { r: p.start.r, c: p.start.c, dir: p.start.dir };
  }
  /* Expand the block program into single actions. A Repeat block
     repeats the NEXT block that many times (Repeat 3× + Move
     forward = 3 moves). Repeats in a row multiply (Repeat 2× +
     Repeat 3× + Move forward = 6 moves). A Repeat with nothing
     after it does nothing. */
  function expandProgram(prog) {
    var steps = [];
    var i = 0;
    while (i < prog.length) {
      var b = prog[i];
      if (b.t === 'rep') {
        var mult = b.k || 2;
        var j = i + 1;
        while (j < prog.length && prog[j].t === 'rep') { mult *= (prog[j].k || 2); j++; }
        if (j < prog.length) {
          for (var n = 0; n < mult; n++) steps.push({ block: j, action: prog[j].t });
          i = j + 1;
        } else {
          i = j;
        }
      } else {
        steps.push({ block: i, action: b.t });
        i++;
      }
    }
    return steps;
  }
  function blockLabel(b) {
    if (b.t === 'fwd') return '➡️ Move forward';
    if (b.t === 'left') return '↩️ Turn left';
    if (b.t === 'right') return '↪️ Turn right';
    return '🔁 Repeat ' + (b.k || 2) + '× the next block';
  }
  /* How many stars a solve earns: 3 stars when the program uses at
     most the puzzle's par number of blocks, 2 stars within par + 2,
     otherwise 1 star. */
  function starsFor(blockCount, par) {
    if (blockCount <= par) return 3;
    if (blockCount <= par + 2) return 2;
    return 1;
  }

  /* ---------- Tabs ---------- */
  function show(view) {
    currentView = view;
    stopSetupChats();
    stopRun();
    ['play', 'teacher', 'setup'].forEach(function (v) {
      $('view-' + v).hidden = v !== view;
    });
    document.querySelectorAll('#tabs button').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-view') === view);
    });
    if (view === 'play') renderPlay();
    if (view === 'teacher') openTeacher();
    if (view === 'setup') openSetup();
    window.scrollTo(0, 0);
  }

  /* ---------- Play ---------- */
  function gridHtml(p, highlightBlock) {
    var h = '<div class="maze" style="grid-template-columns:repeat(' + p.cols + ',1fr)">';
    for (var r = 0; r < p.rows; r++) {
      for (var c = 0; c < p.cols; c++) {
        var cls = 'cell';
        var inner = '';
        if (isWall(p, r, c)) cls += ' wall';
        if (p.goal.r === r && p.goal.c === c) { cls += ' goal'; inner = '⭐'; }
        if (robot && robot.r === r && robot.c === c) {
          cls += ' robot';
          inner = '<span class="robot-arrow">' + ARROWS[robot.dir] + '</span>';
        }
        h += '<div class="' + cls + '">' + inner + '</div>';
      }
    }
    h += '</div>';
    return h;
  }
  function programHtml() {
    if (!program.length) return '<p class="info">Tap the blocks below to build your program. The robot will follow them in order, from top to bottom.</p>';
    var h = '<ol class="program-list">';
    program.forEach(function (b, i) {
      h += '<li class="' + (running && runSteps[runIdx] && runSteps[runIdx].block === i ? 'active-step' : '') + '">' +
        '<span>' + esc(blockLabel(b)) + '</span> ' + speakBtnHtml(speakLabel(b)) +
        '<button class="small danger" data-rm-block="' + i + '" aria-label="Remove block">✕</button></li>';
    });
    h += '</ol>';
    return h;
  }
  /* School password gate: when a school password is set, Play (and
     Learn, Math only) stay locked until the visitor types the school
     password or the teacher password. A family already signed in
     from the Kids home page is already authenticated — no second
     prompt. The check is UI-level, like the teacher gate: the score
     RPCs still check the student PIN server-side. */
  function hasHomeSession() {
    try {
      var hs = JSON.parse(localStorage.getItem(HOME_SESSION_KEY) || 'null');
      return !!(hs && hs.slug === SLUG && hs.student && data && data.students && data.students.indexOf(hs.student) !== -1);
    } catch (e) { return false; }
  }
  function finishBootSchoolGate(hasPass, after) {
    schoolPassSet = !!hasPass;
    schoolUnlocked = hasHomeSession() || !schoolPassSet;
    if (after) after(); else renderPlay();
  }
  function renderSchoolGate(el, view) {
    var html = '<div class="card"><h3>School password</h3>' +
      '<p class="info">This school is locked — type the school password to play.</p>' +
      '<div class="row"><input id="school-pass-input" type="password" autocomplete="off" placeholder="School password" style="flex:1;margin:0;font-size:16px">' +
      '<button id="school-pass-go" class="secondary">Unlock</button></div>' +
      '<p class="error" id="school-pass-err" hidden>Wrong school password — try again.</p></div>';
    el.innerHTML = html;
    var input = $('school-pass-input');
    var err = $('school-pass-err');
    function submit() {
      var v = input.value;
      if (!v) return;
      rpc('check_kids_coding_school_pass', { p_slug: SLUG, p_password: v }).then(function (ok) {
        if (ok === true) {
          schoolUnlocked = true;
          renderPlay();
        } else {
          if (err) err.hidden = false;
          input.value = '';
          input.focus();
        }
      }).catch(function () {
        if (err) { err.textContent = 'Could not check the password — try again.'; err.hidden = false; }
      });
    }
    $('school-pass-go').addEventListener('click', submit);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
    input.focus();
  }

  function renderPlay() {
    var el = $('view-play');
    if (schoolPassSet && !schoolUnlocked) { renderSchoolGate(el, 'play'); return; }
    if (!data) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    var students = data.students || [];
    var puzzles = data.puzzles || [];
    var html = '<h2>Play</h2>';
    /* Student picker */
    html += '<div class="card"><h3>Who is playing? 🙋</h3>';
    if (!students.length) {
      html += '<p class="info">No students yet — ask your teacher to add names in Setup.</p>';
    } else {
      html += '<div class="row student-row">';
      students.forEach(function (s) {
        html += '<button class="student-btn' + (student === s ? ' picked' : '') + '" data-student="' + esc(s) + '">' + esc(s) + '</button>';
      });
      html += '</div>';
    }
    /* Sign out: let the next child pick their own name (and enter
       their own PIN). Clears the session PIN too — nothing is
       stored on the device. */
    if (student) {
      html += '<div class="row"><button id="sign-out" class="secondary">Sign out</button></div>';
    }
    html += '</div>';
    /* PIN gate: a student with a PIN set must enter it before
       playing. The prompt is in-page, never a native prompt(). */
    if (pinName) {
      html += '<div class="card"><h3>🔒 Enter your PIN</h3>' +
        '<p class="info">Enter ' + esc(pinName) + '\'s 4-digit PIN:</p>' +
        '<label>PIN</label><input id="pin-input" type="password" inputmode="numeric" maxlength="4" autocomplete="off">' +
        '<div class="row"><button id="pin-ok">OK</button><button id="pin-cancel" class="secondary">Cancel</button></div>' +
        '<div id="pin-out" style="margin-top:12px"></div></div>';
    }
    if (!student) {
      html += '<div class="card"><p class="info">Pick your name above to start playing. Your stars are saved under your name. ✨</p></div>';
      el.innerHTML = html;
      wireStudentButtons(el);
      wireSignOut(el);
      wirePinBox(el);
      return;
    }
    /* Puzzle list */
    html += '<div class="card"><h3>Puzzles 🧩</h3><div class="puzzle-list">';
    if (!puzzles.length) {
      html += '<p class="info">No puzzles yet.</p>';
    }
    puzzles.forEach(function (p) {
      var st = puzzleStars(p.id);
      html += '<button class="puzzle-btn' + (String(puzzleId) === String(p.id) ? ' picked' : '') + '" data-puzzle="' + esc(String(p.id)) + '">' +
        '<span class="puzzle-name">' + esc(p.name) + '</span>' +
        '<span class="puzzle-meta">' + p.rows + '×' + p.cols + ' · par ' + p.par + '</span>' +
        (st ? '<span class="puzzle-stars">' + starsText(st) + '</span>' : '<span class="puzzle-stars dim">not solved yet</span>') +
        '</button>';
    });
    html += '</div></div>';
    var p = getPuzzle(puzzleId);
    if (!p) {
      html += '<div class="card"><p class="info">Pick a puzzle above and help the robot reach the ⭐!</p></div>';
      el.innerHTML = html;
      wireStudentButtons(el);
      wireSignOut(el);
      wirePuzzleButtons(el);
      wirePinBox(el);
      return;
    }
    /* Maze + program builder */
    html += '<div class="card"><h3>' + esc(p.name) + ' ' + speakBtnHtml(p.name) + ' ' + starsText(puzzleStars(p.id)) + '</h3>';
    if (p.hint) html += '<p class="info">💡 Hint: ' + esc(p.hint) + ' ' + speakBtnHtml(p.hint) + '</p>';
    html += '<p class="info">Get the robot to the ⭐ in ' + p.par + ' blocks or fewer for 3 stars!</p>';
    html += '<div id="maze-wrap">' + gridHtml(p) + '</div>';
    if (playMsg) html += '<div class="note' + (playMsgKind === 'win' ? ' win-note' : '') + '">' + esc(playMsg) + '</div>';
    /* Session review sheet (solved puzzle only): View opens the
       solution sheet on screen, Download saves it as a PDF. */
    if (playMsgKind === 'win' && lastSolve) html += '<div class="row" style="justify-content:center"><button id="review-view" class="secondary">📋 View my solution</button><button id="review-pdf" class="secondary">⬇️ Download as PDF</button></div>';
    html += '<h3>Your program</h3><div id="program-wrap">' + programHtml() + '</div>';
    html += '<div class="row">' +
      '<button id="run-btn"' + (running || !program.length ? ' disabled' : '') + '>▶ Run</button>' +
      '<button id="reset-robot-btn" class="secondary">↺ Reset robot</button>' +
      '<button id="clear-btn" class="secondary">Clear program</button></div>';
    html += '<h3>Add a block 👇</h3>' +
      '<p class="info">“Repeat” repeats the <b>next</b> block — for example, Repeat 3× then Move forward moves 3 steps.</p>' +
      '<div class="row palette">' +
      '<button data-add-block="fwd">➡️ Move forward</button>' + speakBtnHtml('Move forward') +
      '<button data-add-block="left">↩️ Turn left</button>' + speakBtnHtml('Turn left') +
      '<button data-add-block="right">↪️ Turn right</button>' + speakBtnHtml('Turn right') +
      '<button data-add-block="rep2">🔁 Repeat 2×</button>' + speakBtnHtml('Repeat 2 times the next block') +
      '<button data-add-block="rep3">🔁 Repeat 3×</button>' + speakBtnHtml('Repeat 3 times the next block') +
      '<button data-add-block="rep4">🔁 Repeat 4×</button>' + speakBtnHtml('Repeat 4 times the next block') +
      '</div></div>';
    el.innerHTML = html;
    wireStudentButtons(el);
    wireSignOut(el);
    wirePuzzleButtons(el);
    wirePinBox(el);
    wireSpeakButtons(el);
    /* Session review sheet (end of a solved puzzle only): View opens
       the sheet on screen, Download saves it as a PDF via the print
       window. */
    var reviewView = $('review-view');
    if (reviewView) reviewView.addEventListener('click', function () { openReviewSheet(); });
    var reviewPdf = $('review-pdf');
    if (reviewPdf) reviewPdf.addEventListener('click', function () { downloadReviewSheet(); });
    el.querySelectorAll('[data-add-block]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (running) return;
        var k = btn.getAttribute('data-add-block');
        if (k === 'fwd') program.push({ t: 'fwd' });
        else if (k === 'left') program.push({ t: 'left' });
        else if (k === 'right') program.push({ t: 'right' });
        else if (k === 'rep2') program.push({ t: 'rep', k: 2 });
        else if (k === 'rep3') program.push({ t: 'rep', k: 3 });
        else if (k === 'rep4') program.push({ t: 'rep', k: 4 });
        playMsg = ''; playMsgKind = '';
        renderPlay();
      });
    });
    el.querySelectorAll('[data-rm-block]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (running) return;
        program.splice(Number(btn.getAttribute('data-rm-block')), 1);
        renderPlay();
      });
    });
    var runBtn = $('run-btn');
    if (runBtn) runBtn.addEventListener('click', startRun);
    var resetBtn = $('reset-robot-btn');
    if (resetBtn) resetBtn.addEventListener('click', function () {
      stopRun();
      resetRobot();
      playMsg = ''; playMsgKind = '';
      renderPlay();
    });
    var clearBtn = $('clear-btn');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      if (running) return;
      program = [];
      playMsg = ''; playMsgKind = '';
      renderPlay();
    });
  }
  function wireStudentButtons(el) {
    el.querySelectorAll('[data-student]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var name = btn.getAttribute('data-student');
        /* Already verified for this student: no PIN prompt again. */
        if (name === student && studentPin) {
          if (!getPuzzle(puzzleId)) puzzleId = null;
          program = [];
          playMsg = ''; playMsgKind = '';
          resetRobot();
          renderPlay();
          return;
        }
        /* A student with a PIN set must enter it first. */
        if ((data.pin_students || []).indexOf(name) !== -1) {
          pinName = name;
          renderPlay();
          return;
        }
        student = name;
        studentPin = '';
        pinName = '';
        try { localStorage.setItem(STUDENT_KEY, student); } catch (e) {}
        if (!getPuzzle(puzzleId)) puzzleId = null;
        program = [];
        playMsg = ''; playMsgKind = '';
        resetRobot();
        loadScoresFromDb();
        renderPlay();
      });
    });
  }
  /* Sign out on the play page: clear the picked student, the
     session PIN and any puzzle in progress, and show the picker
     again. The next student must pick their name and enter their
     own PIN. Nothing is stored on the device. */
  function wireSignOut(el) {
    var btn = $('sign-out');
    if (!btn) return;
    btn.addEventListener('click', function () {
      /* Bundle school: signing out returns to the Kids home page,
         where the family picks another kid (or signs out there). */
      if (data && data.bundle) {
        try { localStorage.removeItem(STUDENT_KEY); } catch (e) {}
        try { localStorage.removeItem(HOME_SESSION_KEY); } catch (e) {}
        window.location.href = '/kids?s=' + encodeURIComponent(SLUG);
        return;
      }
      student = '';
      studentPin = '';
      pinName = '';
      puzzleId = null;
      program = [];
      playMsg = ''; playMsgKind = '';
      stopRun();
      resetRobot();
      try { localStorage.removeItem(STUDENT_KEY); } catch (e) {}
      renderPlay();
    });
  }
  /* PIN entry box on the picker: digits only, verified against the
     server. The verified PIN lives only in a session variable. */
  function wirePinBox(el) {
    var input = $('pin-input');
    if (!input) return;
    input.addEventListener('input', function () {
      input.value = input.value.replace(/\D/g, '').slice(0, 4);
    });
    $('pin-ok').addEventListener('click', function () {
      var out = $('pin-out');
      var pin = input.value;
      if (!/^\d{4}$/.test(pin)) {
        out.innerHTML = '<p class="error">Enter the 4-digit PIN.</p>';
        return;
      }
      out.innerHTML = '<p class="info">Checking…</p>';
      rpc('check_kids_coding_student_pin', { p_slug: SLUG, p_student_name: pinName, p_pin: pin }).then(function (ok) {
        if (ok === true) {
          student = pinName;
          studentPin = pin;
          pinName = '';
          try { localStorage.setItem(STUDENT_KEY, student); } catch (e) {}
          if (!getPuzzle(puzzleId)) puzzleId = null;
          program = [];
          playMsg = ''; playMsgKind = '';
          resetRobot();
          loadScoresFromDb();
          renderPlay();
        } else {
          out.innerHTML = '<p class="error">Wrong PIN — try again.</p>';
        }
      }).catch(function () {
        out.innerHTML = '<p class="error">Could not reach the PIN check. Please try again in a moment.</p>';
      });
    });
    $('pin-cancel').addEventListener('click', function () { pinName = ''; renderPlay(); });
    input.focus();
  }
  function wirePuzzleButtons(el) {
    el.querySelectorAll('[data-puzzle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        stopRun();
        puzzleId = btn.getAttribute('data-puzzle');
        program = [];
        playMsg = ''; playMsgKind = '';
        resetRobot();
        renderPlay();
      });
    });
  }
  /* Read the saved stars back from the scores list (teacher-pass
     RPC — works with the teacher password when the Teacher tab was
     unlocked, or with no password on schools with none set). When
     the list cannot be read (a locked school, child playing), the
     stars saved in this browser are used instead, so a child still
     sees their own stars right after solving. */
  function loadScoresFromDb() {
    rpc('list_kids_coding_scores', { p_slug: SLUG, p_epass: teacherPass || '' }).then(function (rows) {
      var list = rows || [];
      list.forEach(function (r) {
        if (!r.student_name || r.game == null) return;
        solved[r.student_name] = solved[r.student_name] || {};
        var prev = solved[r.student_name][String(r.game)] || 0;
        solved[r.student_name][String(r.game)] = Math.max(prev, Number(r.score) || 0);
      });
      saveSolved();
      if (currentView === 'play' && !running) renderPlay();
    }).catch(function () { /* locked school or offline — keep the browser copy */ });
  }
  function stopRun() {
    if (runTimer) { clearTimeout(runTimer); runTimer = null; }
    running = false;
    runSteps = [];
    runIdx = 0;
  }
  function startRun() {
    var p = getPuzzle(puzzleId);
    if (!p || !program.length || running) return;
    stopRun();
    resetRobot();
    playMsg = ''; playMsgKind = '';
    lastSolve = null; // a new run starts a new session — the old solution sheet is gone
    runSteps = expandProgram(program);
    if (!runSteps.length) {
      playMsg = 'Your program has only Repeat blocks — add a Move or Turn block after the Repeat and try again.';
      playMsgKind = 'oops';
      renderPlay();
      return;
    }
    running = true;
    renderPlay();
    runIdx = 0;
    stepRun();
  }
  function stepRun() {
    var p = getPuzzle(puzzleId);
    if (!running || !p) return;
    if (runIdx >= runSteps.length) {
      /* Program finished without reaching the goal. */
      running = false;
      if (!(robot.r === p.goal.r && robot.c === p.goal.c)) {
        playMsg = 'Not yet — the robot did not reach the ⭐. Try changing your blocks and run again!';
        playMsgKind = 'oops';
      }
      renderPlay();
      return;
    }
    var step = runSteps[runIdx];
    var bumped = false;
    if (step.action === 'left') robot.dir = (robot.dir + 3) % 4;
    else if (step.action === 'right') robot.dir = (robot.dir + 1) % 4;
    else if (step.action === 'fwd') {
      var nr = robot.r + DIRS[robot.dir][0];
      var nc = robot.c + DIRS[robot.dir][1];
      if (nr < 0 || nr >= p.rows || nc < 0 || nc >= p.cols) {
        bumped = true;
        playMsg = 'Oops — the robot can\'t leave the maze! Try a turn instead.';
        playMsgKind = 'oops';
      } else if (isWall(p, nr, nc)) {
        bumped = true;
        playMsg = 'Oops — the robot bumped into a wall! Try a different way.';
        playMsgKind = 'oops';
      } else {
        robot.r = nr; robot.c = nc;
      }
    }
    runIdx++;
    /* Re-paint just the maze + program so the robot visibly moves. */
    var mazeWrap = $('maze-wrap');
    if (mazeWrap) mazeWrap.innerHTML = gridHtml(p);
    var progWrap = $('program-wrap');
    if (progWrap) progWrap.innerHTML = programHtml();
    /* Re-wire the remove buttons after the program re-paint. */
    if (progWrap) progWrap.querySelectorAll('[data-rm-block]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (running) return;
        program.splice(Number(btn.getAttribute('data-rm-block')), 1);
        renderPlay();
      });
    });
    if (bumped) {
      running = false;
      renderPlay();
      return;
    }
    if (robot.r === p.goal.r && robot.c === p.goal.c) {
      running = false;
      var stars = starsFor(program.length, p.par);
      solved[student] = solved[student] || {};
      if ((solved[student][String(p.id)] || 0) < stars) solved[student][String(p.id)] = stars;
      saveSolved();
      playMsg = '🎉 You did it! ' + starsText(stars) + ' ' + (stars === 3 ? 'Amazing — you used ' + program.length + ' blocks!' : stars === 2 ? 'Great job — ' + program.length + ' blocks. Can you do it in ' + p.par + ' for 3 stars?' : 'Well done! Can you do it in fewer blocks for more stars?');
      playMsgKind = 'win';
      /* Session review sheet: remember the solved puzzle, the par,
         the blocks used and the stars earned — in memory only, for
         the just-solved puzzle. The block labels are copied now, so
         later edits to the program cannot rewrite the solution. */
      lastSolve = { puzzle: p.name, par: p.par, blocks: program.length, stars: stars, solution: program.map(function (b) { return blockLabel(b); }) };
      /* Save the solve in the database (game = puzzle id, score =
         stars, total = 3) so the teacher can see it. A save failure
         never takes the celebration away — the stars are already
         kept in this browser. */
      rpc('record_kids_coding_score', { p_slug: SLUG, p_student_name: student, p_game: String(p.id), p_level: 1, p_score: stars, p_total: 3, p_pin: studentPin || '' }).catch(function () {});
      renderPlay();
      return;
    }
    runTimer = setTimeout(stepRun, 400);
  }

  /* ---------- Session review sheet ---------- */
  /* After a puzzle is solved the child can see the solution again:
     the puzzle, the par, the blocks used, the stars earned, and the
     block list as the solution. In-memory only, for the just-solved
     puzzle — nothing is stored, and there is no gate: the puzzle is
     already solved, so seeing the solution cannot help cheat during
     play. */
  function reviewRowsHtml() {
    if (!lastSolve) return '';
    var html = '<div style="padding:10px 0;border-bottom:1px solid #f5f5f4;">' +
      '<div>Puzzle: <strong>' + esc(lastSolve.puzzle || '') + '</strong> &nbsp;•&nbsp; Par: <strong>' + esc(lastSolve.par) + '</strong> &nbsp;•&nbsp; Blocks used: <strong>' + esc(lastSolve.blocks) + '</strong> &nbsp;•&nbsp; Stars: <strong>' + starsText(lastSolve.stars || 0) + '</strong></div></div>';
    (lastSolve.solution || []).forEach(function (label, i) {
      html += '<div style="padding:10px 0;border-bottom:1px solid #f5f5f4;">' +
        '<div><strong>' + (i + 1) + '.</strong> ' + esc(label) + '</div></div>';
    });
    return html;
  }
  function reviewTitleHtml() {
    return '<h2 style="margin:0 0 4px;">📋 ' + esc(student) + ' — ' + esc(lastSolve ? lastSolve.puzzle : '') + '</h2>' +
      '<p class="info" style="margin:0 0 12px;">' + esc(data && data.name ? data.name : '') + ' — ' + (lastSolve ? lastSolve.stars : 0) + ' star' + ((lastSolve && lastSolve.stars === 1) ? '' : 's') + ' · ' + (lastSolve ? lastSolve.blocks : 0) + ' blocks (par ' + (lastSolve ? lastSolve.par : '') + ')</p>';
  }
  function openReviewSheet() {
    if ($('review-pop') || !lastSolve) return;
    var pop = document.createElement('div');
    pop.id = 'review-pop';
    pop.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;');
    pop.innerHTML =
      '<div style="background:#fff;color:#111827;border-radius:12px;max-width:560px;width:100%;max-height:90vh;overflow:auto;padding:20px;box-shadow:0 8px 30px rgba(0,0,0,0.25);">' +
      reviewTitleHtml() + reviewRowsHtml() +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;"><button type="button" id="review-pop-pdf" class="secondary">⬇️ Download as PDF</button>' +
      '<button type="button" id="review-pop-close" class="secondary">Close</button></div>' +
      '</div>';
    pop.onclick = function (ev) { if (ev.target === pop) document.body.removeChild(pop); };
    document.body.appendChild(pop);
    $('review-pop-close').onclick = function () { document.body.removeChild(pop); };
    $('review-pop-pdf').onclick = function () { document.body.removeChild(pop); downloadReviewSheet(); };
  }
  /* Download as PDF — the same print path as the site's Reports:
     the sheet is copied into #print-area and window.print() is
     called; the browser's print window offers "Save as PDF". The
     print stylesheet hides everything except #print-area. */
  function downloadReviewSheet() {
    if (!lastSolve) return;
    var area = $('print-area');
    if (!area) { return; }
    area.innerHTML = '<div style="font-family:system-ui,sans-serif;color:#111827;padding:8px;">' +
      reviewTitleHtml() + reviewRowsHtml() + '</div>';
    if (!$('review-print-style')) {
      var st = document.createElement('style');
      st.id = 'review-print-style';
      st.textContent = '@media print { body > *:not(#app) { display: none !important; } #app > *:not(#print-area) { display: none !important; } #print-area { display: block; position: absolute; left: 0; top: 0; width: 100%; } #print-area button { display: none !important; } }';
      document.head.appendChild(st);
    }
    window.print();
  }

  /* ---------- Teacher (shared teacher password) ---------- */
  function openTeacher() {
    var el = $('view-teacher');
    if (teacherUnlocked) { renderTeacher(); return; }
    el.innerHTML = '<h2>Teacher</h2><div class="card">' +
      '<p class="info">Enter the teacher password for this school to see everyone\'s progress.</p>' +
      '<label>Teacher password</label><input id="teach-pass" type="password" autocomplete="current-password">' +
      '<div class="row"><button id="teach-go">Unlock</button></div>' +
      '<div id="teach-out" style="margin-top:12px"></div></div>';
    $('teach-go').addEventListener('click', function () {
      var out = $('teach-out');
      var pw = $('teach-pass').value;
      out.innerHTML = '<p class="info">Checking…</p>';
      rpc('check_kids_coding_teacher_pass', { p_slug: SLUG, p_password: pw }).then(function (ok) {
        if (ok === true) {
          teacherPass = pw;
          teacherUnlocked = true;
          renderTeacher();
        } else {
          out.innerHTML = '<p class="error">Wrong teacher password.</p>';
        }
      }).catch(function () {
        out.innerHTML = '<p class="error">Could not reach the sign-in check. Please try again in a moment.</p>';
      });
    });
  }
  function renderTeacher() {
    var el = $('view-teacher');
    el.innerHTML = '<h2>Teacher</h2><div class="card"><p class="info">Loading progress…</p></div>';
    rpc('list_kids_coding_scores', { p_slug: SLUG, p_epass: teacherPass || '' }).then(function (rows) {
      teacherList = rows || [];
      renderTeacherList();
    }).catch(function (err) {
      el.innerHTML = '<h2>Teacher</h2><div class="card"><p class="error">Could not load progress: ' + esc(err.message) + '</p></div>';
    });
  }
  /* Teacher scores list: stacked rows (never a wide table — the old
     table spilled outside its card on phone width), a per-student
     filter, 20 rows per page with Show more, per-row Delete, and a
     Clear button (filtered = that student only, no filter = all
     scores). The list renders from teacherList so the filter and
     paging survive re-renders; renderTeacher re-fetches for fresh data. */
  function renderTeacherList() {
    var el = $('view-teacher');
    var list = teacherList || [];
    var html = '<h2>Teacher — progress</h2>';
    if (teacherClearMsg) {
      html += '<div class="card"><p class="info">' + esc(teacherClearMsg) + '</p></div>';
      teacherClearMsg = '';
    }
    if (delScoreErr) {
      html += '<div class="card"><p class="error">Could not delete score: ' + esc(delScoreErr) + '</p></div>';
      delScoreErr = '';
    }
    if (!list.length) {
      html += '<div class="card"><p class="info">No puzzles solved yet. When a child reaches the ⭐, their stars show up here.</p></div>';
      html += '<button id="teach-refresh" class="secondary">Refresh</button>';
      el.innerHTML = html;
      $('teach-refresh').addEventListener('click', renderTeacher);
      return;
    }
    /* Filter options come from the scores themselves, so a removed
       student's old scores stay filterable. */
    var names = [];
    list.forEach(function (r) {
      if (r.student_name && names.indexOf(r.student_name) === -1) names.push(r.student_name);
    });
    var filtered = teacherFilter ? list.filter(function (r) { return r.student_name === teacherFilter; }) : list;
    html += '<div class="card"><div class="row" style="margin-bottom:12px"><label for="teacher-filter" style="margin:0">Student:</label>' +
      '<select id="teacher-filter" style="flex:1;min-width:140px;margin:0"><option value="">All students</option>' +
      names.map(function (n) { return '<option value="' + esc(n) + '"' + (teacherFilter === n ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') +
      '</select><button id="teacher-clear" class="danger">' + (teacherFilter ? 'Clear ' + esc(teacherFilter) + '\'s scores' : 'Clear all scores') + '</button></div>' +
      '<p class="info" style="margin:0 0 8px">Showing ' + Math.min(teacherShown, filtered.length) + ' of ' + filtered.length + ' score' + (filtered.length === 1 ? '' : 's') + (teacherFilter ? ' for ' + esc(teacherFilter) : '') + ' (newest first).</p>';
    if (!filtered.length) {
      html += '<p class="info">No scores for this student yet.</p></div>';
    } else {
      filtered.slice(0, teacherShown).forEach(function (r) {
        var p = getPuzzle(r.game);
        var pname = p ? p.name : String(r.game);
        var when = r.created_at ? new Date(r.created_at).toLocaleString() : '';
        var delHtml;
        if (delScoreId === r.id) {
          delHtml = '<span>Delete this score?</span> <button class="danger small" data-score-del-yes="' + r.id + '">Yes</button> <button class="secondary small" data-score-del-no>Keep</button>';
        } else {
          delHtml = '<button class="small danger" data-score-del="' + r.id + '">Delete</button>';
        }
        html += '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;padding:12px 0;border-bottom:1px solid #f5f5f4;">' +
          '<div><strong>' + esc(r.student_name || '') + '</strong> — ' + esc(pname) + ' — <strong>' + starsText(Number(r.score) || 0) + '</strong><br>' +
          '<span style="color:#6b7280;font-size:15px">' + esc(when) + '</span></div>' +
          '<div>' + delHtml + '</div></div>';
      });
      if (filtered.length > teacherShown) {
        html += '<div class="row" style="margin-top:12px"><button id="teacher-more" class="secondary">Show more (' + (filtered.length - teacherShown) + ' more)</button></div>';
      }
      html += '</div>';
    }
    html += '<button id="teach-refresh" class="secondary">Refresh</button>';
    el.innerHTML = html;
    $('teach-refresh').addEventListener('click', renderTeacher);
    var filterSel = $('teacher-filter');
    if (filterSel) filterSel.addEventListener('change', function () {
      teacherFilter = filterSel.value;
      teacherShown = 20;
      renderTeacherList();
    });
    var moreBtn = $('teacher-more');
    if (moreBtn) moreBtn.addEventListener('click', function () {
      teacherShown += 20;
      renderTeacherList();
    });
    var clearBtn = $('teacher-clear');
    if (clearBtn) clearBtn.addEventListener('click', function () { openClearScoresDialog(); });
    /* Delete a score: in-page tap-again confirm, same pattern as
       the puzzle delete in Setup. Never a native confirm(). */
    el.querySelectorAll('[data-score-del]').forEach(function (b) {
      b.addEventListener('click', function () { delScoreId = Number(b.getAttribute('data-score-del')); renderTeacher(); });
    });
    el.querySelectorAll('[data-score-del-no]').forEach(function (b) {
      b.addEventListener('click', function () { delScoreId = null; renderTeacher(); });
    });
    el.querySelectorAll('[data-score-del-yes]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = Number(b.getAttribute('data-score-del-yes'));
        rpc('delete_kids_coding_score', { p_slug: SLUG, p_epass: teacherPass || '', p_score_id: id }).then(function () {
          delScoreId = null;
          renderTeacher();
        }).catch(function (err) {
          delScoreId = null;
          delScoreErr = err.message || 'request failed';
          renderTeacher();
        });
      });
    });
  }
  /* Clear scores: in-page confirmation dialog (never a native
     confirm()). With a student picked in the filter it clears only
     that student's scores; with no filter it clears all scores for
     this school. Behind the teacher-password gate (this only runs
     after openTeacher unlocked). */
  function openClearScoresDialog() {
    if ($('clear-scores-pop')) return;
    var scope = teacherFilter ? 'all scores for ' + teacherFilter : 'ALL scores for this school';
    var pop = document.createElement('div');
    pop.id = 'clear-scores-pop';
    pop.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;');
    pop.innerHTML =
      '<div style="background:#fff;color:#111827;border-radius:12px;max-width:420px;width:100%;padding:20px;box-shadow:0 8px 30px rgba(0,0,0,0.25);">' +
      '<h3 style="margin:0 0 8px;font-size:18px;">Clear scores?</h3>' +
      '<p style="margin:0 0 12px;">This clears ' + esc(scope) + '. This cannot be undone.</p>' +
      '<div id="clear-scores-out"></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;"><button type="button" id="clear-scores-cancel" class="secondary">Cancel</button>' +
      '<button type="button" id="clear-scores-yes" class="danger">Yes, clear</button></div>' +
      '</div>';
    pop.onclick = function (ev) { if (ev.target === pop) document.body.removeChild(pop); };
    document.body.appendChild(pop);
    $('clear-scores-cancel').onclick = function () { document.body.removeChild(pop); };
    $('clear-scores-yes').onclick = function () {
      var out = $('clear-scores-out');
      if (out) out.innerHTML = '<p class="info">Clearing…</p>';
      rpc('clear_kids_coding_scores', { p_slug: SLUG, p_epass: teacherPass || '', p_student_name: teacherFilter || null }).then(function (res) {
        var n = res && typeof res.deleted === 'number' ? res.deleted : 0;
        document.body.removeChild(pop);
        teacherClearMsg = 'Cleared ' + n + ' score' + (n === 1 ? '' : 's') + (teacherFilter ? ' for ' + teacherFilter : '') + '.';
        teacherFilter = '';
        teacherShown = 20;
        delScoreId = null;
        renderTeacher();
      }).catch(function (err) {
        if (out) out.innerHTML = '<p class="error">Could not clear scores: ' + esc(err.message || 'request failed') + '</p>';
      });
    };
  }

  /* ---------- Setup (login only: draft + Upload for approval) ---------- */
  function staffUnlocked() { return !!staffCreds; }
  function renderStaffLogin(el, heading, after) {
    el.innerHTML = '<h2>' + heading + '</h2><div class="card">' +
      '<p class="info">Enter the username and password Yently gave this school.</p>' +
      '<label>Username</label><input id="st-user" type="text" autocomplete="username">' +
      '<label>Password</label><input id="st-pass" type="password" autocomplete="current-password">' +
      '<div class="row"><button id="st-go">Sign in</button></div>' +
      '<div id="st-out" style="margin-top:12px"></div></div>';
    $('st-go').addEventListener('click', function () {
      var out = $('st-out');
      var u = $('st-user').value.trim();
      var p = $('st-pass').value;
      out.innerHTML = '<p class="info">Checking…</p>';
      rpc('check_kids_coding_login', { p_slug: SLUG, p_username: u, p_password: p }).then(function (ok) {
        if (ok === true) {
          staffCreds = { u: u, p: p };
          after();
        } else {
          out.innerHTML = '<p class="error">Wrong username or password.</p>';
        }
      }).catch(function () {
        out.innerHTML = '<p class="error">Could not reach the sign-in check. Please try again in a moment.</p>';
      });
    });
  }
  /* Per-shop live chat: stop the owner inbox poll when Setup is
     left or another add-on's panel is picked. No-op when chats were
     never opened. The inbox lives inside the Add-ons section's Live
     Chat details panel — there is no separate Chats section in
     Setup any more. */
  function stopSetupChats() {
    var box = $('setup-addons-chat-inbox');
    if (box && box._shopChatStop) { try { box._shopChatStop(); box._shopChatStop = null; } catch (e) {} }
  }

  /* ---------- Setup Add-ons section ---------- */
  /* One section for every add-on this school can take — Clean
     Link, Live Chat, Direct Upload, Extra Students — replacing the
     old one-line-per-add-on Setup lines and the standalone Chats
     card. The ☰ button opens the add-on list; picking one shows
     its details (what it does, what it costs, its action) below.
     The "Your add-ons" list shows each add-on's state. Add actions
     open the cart with the add-on line for this school — free for
     the rest of this month, charged from the next payment. No draft
     fields: the section only reads switches and writes cart lines.
     Live Chat is in the list because the chat inbox lives here now:
     the conversations + reply box mount inside the Live Chat
     details panel when chat is ON — when OFF there is no chat UI
     in Setup at all. Extra Students counts as active when the
     school has paid extra places (studentLimit above 3). */
  var ADDONS_SYSTEM = 'kids-coding';
  /* "Powered by YENTLY.com" banners: a thin navy strip under the main menu and a small navy strip at the bottom
     of the page, with the Yently logo, linking to yently.com. It is
     on by default. It hides only when the customer ordered the
     Remove Branding add-on ($5/month, first month free) and Yently
     switched it on for this school (branding_removed). The banners are
     the default: if the check errors or answers nothing, the
     banners stay — a failed check never takes the branding off. */
  var YENTLY_BADGE_HTML = '<div id="yently-badge" style="margin-top:10px;background:#161d44;border-radius:8px;padding:8px 12px;text-align:center;"><a href="https://yently.com" target="_blank" rel="noopener" style="color:#fff;text-decoration:none;display:inline-flex;align-items:center;gap:8px;font-size:13px;"><img src="/logo.webp" alt="Yently" style="height:20px;width:auto;border-radius:4px;">Powered by YENTLY.com</a></div>';
  var YENTLY_BADGE_TOP_HTML = '<div id="yently-badge-top" style="background:#161d44;padding:4px 12px;text-align:center;margin-bottom:0;"><a href="https://yently.com" target="_blank" rel="noopener" style="color:#fff;text-decoration:none;display:inline-flex;align-items:center;gap:6px;font-size:12px;"><img src="/logo.webp" alt="Yently" style="height:16px;width:auto;border-radius:3px;">Powered by YENTLY.com</a></div>';
  function hideYentlyBadgeIfRemoved() {
    if (!SLUG) return;
    rpc('branding_removed', { p_owner_type: ADDONS_SYSTEM, p_owner_key: SLUG }).then(function (removed) {
      if (removed) { var b = $('yently-badge'); if (b) b.style.display = 'none'; var t = $('yently-badge-top'); if (t) t.style.display = 'none'; var h = document.getElementById('site-header'); if (h) h.style.paddingBottom = '16px'; }
    }).catch(function () { /* banner stays */ });
  }

  /* Thin "Powered by YENTLY.com" banner under the main menu (#tabs):
     same navy strip as the bottom badge, thinner. It sits outside
     <main>, so view switches never wipe it, and it is inserted once
     (the guard) even when setHeader runs again. It hides with the
     bottom badge when Remove Branding is on (hideYentlyBadgeIfRemoved). */
  function showYentlyBadgeTop() {
    if ($('yently-badge-top')) return;
    var tabs = $('tabs');
    if (!tabs) return;
    tabs.insertAdjacentHTML('afterend', YENTLY_BADGE_TOP_HTML);
  }
  /* Bundle subject switcher: one login opens all 9 subjects, so a
     child never has to go back to the start to change subject. One
     compact dropdown button under the tabs — it shows the current
     subject — instead of the old 4-row chip row, which pushed the page
     content down on phone width. The menu is absolutely positioned
     under the button, so opening it overlays the page instead of
     pushing content down. "All subjects" goes back to the Kids home
     page, the other 8 jump straight into that subject with the same
     school — plain links, so the home session in localStorage carries
     the picked kid over with no second login, exactly like the old
     chips. Shown only for bundle schools (data.bundle); the standalone
     demo schools keep no switcher. Inline styles, like the Yently
     badge above, so it works without a stylesheet change. */
  var KIDS_SUBJECTS = [
    { key: 'arabic', label: 'Arabic', icon: '🔤' },
    { key: 'math', label: 'Math', icon: '🔢' },
    { key: 'english', label: 'English', icon: '📖' },
    { key: 'french', label: 'French', icon: '🇫🇷' },
    { key: 'spanish', label: 'Spanish', icon: '🇪🇸' },
    { key: 'science', label: 'Science', icon: '🔬' },
    { key: 'geography', label: 'Geography', icon: '🌍' },
    { key: 'coding', label: 'Coding', icon: '🤖' },
    { key: 'reading', label: 'Reading', icon: '📚' }
  ];
  function showSubjectSwitcher() {
    if ($('kids-subject-switcher')) return;
    if (!data || !data.bundle) return;
    var tabs = $('tabs');
    if (!tabs) return;
    var here = null;
    KIDS_SUBJECTS.forEach(function (s) { if (s.key === 'coding') here = s; });
    var btnStyle = 'border:0;background:#2563eb;color:#fff;border-radius:999px;padding:10px 18px;cursor:pointer;font-size:16px;font-weight:700;box-shadow:0 2px 8px rgba(37,99,235,.5);';
    var itemLink = 'display:block;padding:12px 14px;border-radius:10px;color:#1a1d26;text-decoration:none;font-size:17px;font-weight:700;';
    var itemHere = 'display:block;padding:12px 14px;border-radius:10px;background:#dbeafe;color:#1e3a8a;font-size:17px;font-weight:700;';
    var items = '<a href="/kids?s=' + encodeURIComponent(SLUG) + '" style="' + itemLink + '">🏠 All subjects</a>';
    KIDS_SUBJECTS.forEach(function (s) {
      if (s.key === 'coding') {
        items += '<span style="' + itemHere + '">✓ ' + s.icon + ' ' + s.label + '</span>';
      } else {
        items += '<a href="/kids-' + s.key + '?s=' + encodeURIComponent(SLUG) + '" style="' + itemLink + '">' + s.icon + ' ' + s.label + '</a>';
      }
    });
    tabs.insertAdjacentHTML('afterend',
      '<div id="kids-subject-switcher" style="position:relative;max-width:960px;margin:8px auto 0;padding:0 8px;display:flex;justify-content:center;">' +
      '<button id="kids-subject-menu-btn" type="button" aria-haspopup="true" aria-expanded="false" style="' + btnStyle + '">' + (here ? here.icon + ' ' + here.label : '📚 Subjects') + ' ▾</button>' +
      '<div id="kids-subject-menu" hidden style="position:absolute;top:calc(100% + 6px);left:50%;transform:translateX(-50%);min-width:230px;max-width:calc(100vw - 24px);max-height:70vh;overflow-y:auto;background:#fff;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.25);padding:6px;z-index:60;">' + items + '</div>' +
      '</div>');
    var menuBtn = $('kids-subject-menu-btn');
    var menu = $('kids-subject-menu');
    var setMenuOpen = function (open) {
      menu.hidden = !open;
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    menuBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      setMenuOpen(menu.hidden);
    });
    document.addEventListener('click', function (ev) {
      if (!menu.hidden && !$('kids-subject-switcher').contains(ev.target)) setMenuOpen(false);
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && !menu.hidden) setMenuOpen(false);
    });
  }
  function addonsExtraCount() { return Math.max(0, studentLimit - 3); }
  function addonsExtraText() {
    var extra = addonsExtraCount();
    return 'You have ' + draft.students.length + ' of ' + studentLimit + ' student places' + (extra > 0 ? ' — ' + extra + ' extra place' + (extra > 1 ? 's' : '') + ' paid' : ' — 3 included in your plan');
  }
  function addonsActiveRows() {
    var extra = addonsExtraCount();
    return '<li>Clean Link — <b>' + (hasCleanLink ? 'Active' : 'Not added') + '</b>' + addonRowLink('clean', hasCleanLink) + '</li>' +
      '<li>Live Chat — <b>' + (chatOn ? 'Active' : 'Not added') + '</b>' + addonRowLink('chat', chatOn) + '</li>' +
      '<li>Direct Upload — <b>' + (directUploadOn ? 'Active' : 'Not added') + '</b>' + addonRowLink('direct', directUploadOn) + '</li>' +
      '<li id="setup-addons-active-extra">Extra Students — <b>' + (extra > 0 ? 'Active (' + extra + ' extra place' + (extra > 1 ? 's' : '') + ')' : 'Not added') + '</b>' + addonRowLink('extra', extra > 0) + '</li>' +
      '<li>Remove Branding — <b>' + (brandingRemoved ? 'Active' : 'Not added') + '</b>' + addonRowLink('branding', brandingRemoved) + '</li>';
  }
  /* Action link for an ACTIVE add-on in the "Your add-ons" list:
     the customer should reach what they paid for from the list
     itself, not only from the details panel. Clean Link is the
     live URL itself; Live Chat opens the inbox panel; the rest
     open their details panel (they have no destination page).
     Not-added rows get no link. */
  function addonRowLink(key, active) {
    if (!active) return '';
    if (key === 'clean') {
      return cleanLinkSlug
        ? ' · <a href="/' + esc(cleanLinkSlug) + '">yently.com/' + esc(cleanLinkSlug) + '</a>'
        : ' · <a href="#" data-addon-link="clean">Details</a>';
    }
    if (key === 'chat') return ' · <a href="#" data-addon-link="chat">Open Chats</a>';
    if (key === 'direct') return ' · <a href="#" data-addon-link="direct">Details</a>';
    if (key === 'extra') return ' · <a href="#" data-addon-link="extra">Details</a>';
    if (key === 'branding') return ' · <a href="#" data-addon-link="branding">Details</a>';
    return '';
  }
  /* Wire the "Your add-ons" row links after every list render
     (the list is innerHTML, so the handlers must be re-attached
     each time). Row links also hide the dropdown menu, like the
     dropdown picks do. */
  function wireAddonRowLinks() {
    var list = $('setup-addons-active-list');
    if (!list) return;
    var links = list.querySelectorAll('[data-addon-link]');
    links.forEach(function (a) {
      a.onclick = function (e) {
        if (e) e.preventDefault();
        var menu = $('setup-addons-menu');
        if (menu) menu.style.display = 'none';
        renderAddonDetails(a.getAttribute('data-addon-link'));
      };
    });
  }
  function updateAddonsExtra() {
    var row = $('setup-addons-active-extra');
    if (row) {
      var extra = addonsExtraCount();
      row.innerHTML = 'Extra Students — <b>' + (extra > 0 ? 'Active (' + extra + ' extra place' + (extra > 1 ? 's' : '') + ')' : 'Not added') + '</b>' + addonRowLink('extra', extra > 0);
      wireAddonRowLinks();
    }
    if (addonsSelected === 'extra') {
      var line = $('setup-addons-detail-extra');
      if (line) line.textContent = addonsExtraText();
    }
  }
  function renderAddonDetails(key) {
    stopSetupChats(); // a chat inbox from another pick must stop polling first
    var box = $('setup-addons-details');
    if (!box) return;
    addonsSelected = key;
    var add = function (plan, label) {
      return '<a href="/?add=' + plan + '&shop=' + ADDONS_SYSTEM + '&slug=' + encodeURIComponent(SLUG) + '&addon=1">Add ' + label + '</a>';
    };
    var html = '';
    if (key === 'clean') {
      html = '<h4 style="margin:0 0 6px;">Clean Link — $5/month</h4>' +
        '<p class="info">A short, easy address for this page — yently.com/[name] — instead of the long system link.</p>';
      if (hasCleanLink) {
        html += cleanLinkSlug
          ? '<p class="info">Your live link: <a href="/' + esc(cleanLinkSlug) + '">yently.com/' + esc(cleanLinkSlug) + '</a> — it stays live while the plan is active.</p>'
          : '<p class="info">You already have a clean link for this page — it stays live while the plan is active.</p>';
      } else {
        html += '<p class="info"><select id="setup-addons-clean-type"><option value="clean:website">Clean Link — $5/month</option><option value="clean:golden" disabled>Golden Link — $10/month (Available soon)</option><option value="clean:domain" disabled>Your Own Domain — $20/month (Available soon)</option></select> <button type="button" id="setup-addons-clean-add" class="secondary">Add</button> — free for the rest of this month. <a href="#" id="setup-addons-clean-help" style="color:#2563eb">What is a clean link?</a></p>';
      }
    } else if (key === 'chat') {
      html = '<h4 style="margin:0 0 6px;">Live Chat — $3/month</h4>' +
        '<p class="info">A chat bubble on your school page — visitors tap it and message you, and every message reaches you by email.</p>';
      if (chatOn) {
        html += '<p class="info"><b>Live chat is on for this school</b> — visitors see the chat bubble. Answer them here:</p><div id="setup-addons-chat-inbox"></div>';
      } else {
        html += '<p class="info">' + add('chat:website', 'Live Chat') + ' — $3/month, first month free, free for the rest of this month.</p>';
      }
    } else if (key === 'direct') {
      html = '<h4 style="margin:0 0 6px;">Direct Upload — $5/month</h4>' +
        '<p class="info">Your uploads go live the moment you send them — no waiting for approval.</p>';
      if (directUploadOn) {
        html += '<p class="info"><b>Direct Upload is on for this school</b> — your uploads go live right away.</p>';
      } else {
        html += '<p class="info">' + add('direct:website', 'Direct Upload') + ' — $5/month, first month free, free for the rest of this month.</p>';
      }
    } else if (key === 'extra') {
      html = '<h4 style="margin:0 0 6px;">Extra Students — $1/month each</h4>' +
        '<p class="info" id="setup-addons-detail-extra">' + esc(addonsExtraText()) + '</p>' +
        '<p class="info">Need room for more students? <a href="/?system=kids-hub">Add extra students</a> to your Kids Bundle for $1/month each.</p>';
    } else if (key === 'branding') {
      html = '<h4 style="margin:0 0 6px;">Remove Branding — $5/month</h4>' +
        '<p class="info">Take the "Powered by YENTLY.com" banners off your school page — the one under your menu and the one at the bottom — visitors see only your school page, nothing about Yently.</p>';
      if (brandingRemoved) {
        html += '<p class="info"><b>The Yently banners are off for this school page.</b></p>';
      } else {
        html += '<p class="info">' + add('branding:website', 'Remove Branding') + ' — $5/month, first month free, free for the rest of this month.</p>';
      }
    }
    box.innerHTML = html;
    /* Wire the buttons inside the panel just rendered. */
    if (key === 'clean' && !hasCleanLink) {
      var cleanAdd = $('setup-addons-clean-add');
      if (cleanAdd) cleanAdd.onclick = function () { var t = $('setup-addons-clean-type'); window.location.href = '/?add=' + encodeURIComponent(t ? t.value : 'clean:website') + '&shop=kids-coding&slug=' + encodeURIComponent(SLUG) + '&addon=1'; };
      var cleanHelp = $('setup-addons-clean-help');
      if (cleanHelp) cleanHelp.onclick = function (e) { if (e) e.preventDefault(); openCleanLinkHelp(); };
    }
    if (key === 'chat' && chatOn) {
      var inbox = $('setup-addons-chat-inbox');
      if (inbox) {
        if (window.ShopChat) {
          window.ShopChat.mountInbox(inbox, { ownerType: 'kids-coding', ownerKey: SLUG, creds: { u: staffCreds.u, p: staffCreds.p } });
        } else {
          inbox.innerHTML = '<p class="error">Chat is not available right now. Please reload the page and try again.</p>';
        }
      }
    }
  }
  function renderAddonsSection() {
    addonsSelected = ''; // a fresh Setup render starts with no panel open
    var list = $('setup-addons-active-list');
    if (list) list.innerHTML = addonsActiveRows();
    wireAddonRowLinks();
    var btn = $('setup-addons-menu-btn');
    var menu = $('setup-addons-menu');
    if (btn && menu) {
      btn.onclick = function () {
        menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
      };
    }
    var picks = document.querySelectorAll('[data-addon-pick]');
    picks.forEach(function (b) {
      b.onclick = function () {
        if (menu) menu.style.display = 'none';
        renderAddonDetails(b.getAttribute('data-addon-pick'));
      };
    });
    /* Fetch the clean-link word for the "Your live link" line.
       Only when the school already has one — and only once per
       Setup visit. If the Clean Link panel is open when the answer
       lands, it re-renders so the link appears. */
    if (hasCleanLink && !cleanLinkSlug) {
      fetch(SUPABASE_URL + '/rest/v1/clean_links?system=eq.kids-coding&shop_slug=eq.' + encodeURIComponent(SLUG) + '&select=slug', {
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY }
      }).then(function (res) { return res.ok ? res.json() : []; }).then(function (rows) {
        if (rows && rows[0] && rows[0].slug) {
          cleanLinkSlug = String(rows[0].slug);
          /* The slug just landed: re-render the "Your add-ons"
             list so the Clean Link row shows the live URL, then
             re-wire its links. */
          var l2 = $('setup-addons-active-list');
          if (l2) { l2.innerHTML = addonsActiveRows(); wireAddonRowLinks(); }
          if (addonsSelected === 'clean') renderAddonDetails('clean');
        }
      }).catch(function () {});
    }
  }
  /* Clean Link help: "What is a clean link?" opens a small popup
     explaining the four link types. Built with inline styles so it
     works in every folder app without a stylesheet change. */
  function openCleanLinkHelp() {
    if ($('clean-link-help-pop')) return;
    var pop = document.createElement('div');
    pop.id = 'clean-link-help-pop';
    pop.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;');
    pop.innerHTML =
      '<div style="background:#fff;color:#111827;border-radius:12px;max-width:420px;width:100%;padding:20px;box-shadow:0 8px 30px rgba(0,0,0,0.25);">' +
      '<h3 style="margin:0 0 8px;font-size:18px;">What is a clean link?</h3>' +
      '<p style="margin:0 0 10px;">A clean link is a short, easy address for this page, instead of the long system link. Your link stays live while the plan is active. You can cancel anytime.</p>' +
      '<p style="margin:0 0 6px;"><b>Free Link — $0:</b> the standard system link, included with your system.</p>' +
      '<p style="margin:0 0 6px;"><b>Clean Link — $5/month:</b> yently.com/[name] — your own short address.</p>' +
      '<p style="margin:0 0 6px;"><b>Golden Link — $10/month:</b> [name].yently.com — coming soon.</p>' +
      '<p style="margin:0 0 12px;"><b>Your Own Domain — $20/month:</b> use your own domain name — coming soon.</p>' +
      '<button type="button" id="clean-link-help-close" class="secondary">Close</button>' +
      '</div>';
    pop.onclick = function (ev) { if (ev.target === pop) document.body.removeChild(pop); };
    document.body.appendChild(pop);
    var closeBtn = $('clean-link-help-close');
    if (closeBtn) closeBtn.onclick = function () { document.body.removeChild(pop); };
  }

  function openSetup() {
    if (!staffUnlocked()) {
      renderStaffLogin($('view-setup'), 'Setup sign-in', function () { openSetup(); });
      return;
    }
    var el = $('view-setup');
    el.innerHTML = '<h2>Setup</h2><div class="card"><p class="info">Loading your draft…</p></div>';
    rpc('get_kids_coding_draft', { p_slug: SLUG, p_username: staffCreds.u, p_password: staffCreds.p }).then(function (res) {
      draft = res.data || {};
      draft.students = draft.students || [];
      draft.student_pins = draft.student_pins || {};
      draft.puzzles = draft.puzzles || [];
      draftStatus = res.status || 'editing';
      delPuzzleIdx = null;
      editPuzzleIdx = null;
      editPuzzle = null;
      /* Student limit: 3 included + paid extra kids. Fetched fresh
         each time Setup opens; falls back to 3 if unavailable. */
      return rpc('kids_coding_student_limit', { p_slug: SLUG }).then(function (limit) {
        if (typeof limit === 'number' && isFinite(limit) && limit >= 3) studentLimit = limit;
      }).catch(function () {});
    }).then(function () {
      /* Direct Upload switch: see the note by directUploadOn. */
      return rpc('direct_upload_enabled', { p_owner_type: 'kids-coding', p_owner_key: SLUG }).then(function (on) {
        directUploadOn = (on === true);
      }).catch(function () { directUploadOn = false; });
    }).then(function () {
      /* Clean Link: whether the school already has one
         (clean_link_exists, public RPC). */
      return rpc('clean_link_exists', { p_system: 'kids-coding', p_slug: SLUG }).then(function (has) {
        hasCleanLink = (has === true);
      }).catch(function () { hasCleanLink = false; });
    }).then(function () {
      /* Live Chat switch: see the note by chatOn. */
      return rpc('shop_chat_enabled', { p_owner_type: 'kids-coding', p_owner_key: SLUG }).then(function (on) {
        chatOn = (on === true);
      }).catch(function () { chatOn = false; });
    }).then(function () {
      /* Remove Branding switch: whether Yently switched the
         "Powered by YENTLY.com" banners off for this school
         (branding_removed, public RPC) — for the Add-ons
         section's Remove Branding panel and active list. */
      return rpc('branding_removed', { p_owner_type: 'kids-coding', p_owner_key: SLUG }).then(function (on) {
        brandingRemoved = (on === true);
      }).catch(function () { brandingRemoved = false; });
    }).then(function () {
      /* Email notifications switch: whether the owner gets an email
         on student activity (email_notifications_enabled). Fail OPEN:
         any failure leaves them on, so a failed check never silences
         the owner. Yently's own copy is not gated by this switch. */
      return rpc('email_notifications_enabled', { p_owner_type: 'kids-coding', p_owner_key: SLUG }).then(function (on) {
        emailNotifOn = (on !== false);
      }).catch(function () { emailNotifOn = true; });
    }).then(function () {
      renderSetup();
    }).catch(function () {
      el.innerHTML = '<h2>Setup</h2><div class="card"><p class="error">Could not load your draft. Please try again in a moment.</p></div>';
    });
  }
  function statusLine() {
    if (draftStatus === 'pending') return 'Your changes were sent to Yently and are waiting for approval. Children still see the approved puzzles.';
    if (draftStatus === 'approved') return 'Your last upload was approved and is now live.';
    if (directUploadOn) return 'Direct Upload is on for this school — your changes go live the moment you upload them. Children still see the approved puzzles.';
    return 'Your changes are saved as a draft. Children still see the approved puzzles until you upload and Yently approves.';
  }
  function parseWalls(text) {
    var walls = [];
    String(text || '').split('\n').forEach(function (line) {
      var parts = line.trim().split(',');
      if (parts.length !== 2) return;
      var r = Number(parts[0]);
      var c = Number(parts[1]);
      if (isFinite(r) && isFinite(c)) walls.push([Math.floor(r), Math.floor(c)]);
    });
    return walls;
  }
  function wallsText(walls) {
    return (walls || []).map(function (w) { return w[0] + ',' + w[1]; }).join('\n');
  }
  /* Validate one puzzle: size 5–7, start and goal inside the grid
     and not on a wall, start and goal different cells, par at
     least 1. Reachability is NOT checked — a hard puzzle is fine. */
  function validatePuzzle(p) {
    var errs = [];
    if (!p.name || !String(p.name).trim()) errs.push('Give the puzzle a name.');
    if (!(p.rows >= 5 && p.rows <= 7)) errs.push('Rows must be between 5 and 7.');
    if (!(p.cols >= 5 && p.cols <= 7)) errs.push('Columns must be between 5 and 7.');
    if (!(p.par >= 1)) errs.push('Par must be at least 1 block.');
    var wallSet = {};
    (p.walls || []).forEach(function (w) { wallSet[w[0] + ',' + w[1]] = true; });
    function inBounds(r, c) { return r >= 0 && r < p.rows && c >= 0 && c < p.cols; }
    if (!inBounds(p.start.r, p.start.c)) errs.push('The start cell is outside the grid.');
    else if (wallSet[p.start.r + ',' + p.start.c]) errs.push('The start cell is on a wall.');
    if (!inBounds(p.goal.r, p.goal.c)) errs.push('The goal cell is outside the grid.');
    else if (wallSet[p.goal.r + ',' + p.goal.c]) errs.push('The goal cell is on a wall.');
    if (p.start.r === p.goal.r && p.start.c === p.goal.c) errs.push('Start and goal cannot be the same cell.');
    (p.walls || []).forEach(function (w) {
      if (!inBounds(w[0], w[1])) errs.push('Wall ' + w[0] + ',' + w[1] + ' is outside the grid.');
    });
    return errs;
  }
  function renderSetup() {
    var el = $('view-setup');
    function field(label, id, value, type) {
      return '<label>' + label + '</label><input id="' + id + '" type="' + (type || 'text') + '" value="' + esc(value == null ? '' : value) + '">';
    }
    var html = (systemOff ? '<div class="error">This system is currently switched off in Yently Admin — visitors see it as unavailable. Your data is still here.</div>' : shopOff ? '<div class="error">This shop is currently switched off in Yently Admin — visitors see it as unavailable. Your data is still here.</div>' : '') + '<h2>Setup</h2>' +
      '<div class="note">' + esc(statusLine()) + '</div>' +
      '<div class="card">' +
      field('School name', 'setup-name', draft.name) +
      '<label>About text</label><textarea id="setup-about" rows="3">' + esc(draft.about || '') + '</textarea>' +
      '<label>School logo</label>' +
      '<div class="row"><img id="setup-logo-preview" src="' + esc(draft.logo ? (/^https?:\/\//.test(draft.logo) ? draft.logo : BASE + draft.logo) : '') + '" alt="" style="width:56px;height:56px;object-fit:cover;border-radius:12px;flex:none"' + (draft.logo ? '' : ' hidden') + '>' +
      '<input id="setup-logo-file" type="file" accept="image/*" style="flex:1;min-width:0;margin:0">' +
      '<button type="button" id="setup-logo-remove" class="small secondary">Remove logo</button></div>' +
      '<p class="info" id="setup-logo-out">One small picture shown next to the school name. Choosing a picture saves it right away' + ((data && data.bundle) ? ' on the Kids home page and all 9 subjects' : '') + ' — no draft or approval needed. It is shrunk to 200px before uploading.</p>' +
      '</div>' +
      '<h2>Students</h2><div class="card"><p class="info" id="setup-student-count"></p><div id="setup-students"></div>' +
      '<p class="info">To change a student\'s name, click Remove next to that student, then add a new student with the right name.</p>' +
      '<div class="row"><input id="setup-new-student" type="text" placeholder="New student name" style="flex:1">' +
      '<button id="setup-add-student" class="secondary">+ Add student</button></div><div id="setup-student-out" style="margin-top:8px"></div></div>' +
      '<div class="card"><h3>School password</h3>' +
      '<p class="info">A password visitors need before they can play. Leave it empty and the school stays open to anyone with the link. The teacher password also opens it.</p>' +
      '<p class="info" id="setup-school-pass-state"></p>' +
      '<div class="row"><input id="setup-school-pass" type="password" autocomplete="new-password" placeholder="New school password" style="flex:1;margin:0">' +
      '<button id="setup-school-pass-save" class="secondary">Save password</button> <button id="setup-school-pass-remove" class="secondary">Remove</button></div>' +
      '<p class="info" id="setup-school-pass-out"></p></div>' +
      '<div class="card" id="setup-addons">' +
      '<h3>Add-ons</h3>' +
      '<p class="info">Add-ons add more to your school page — a short link, live chat, uploads that go live right away, or places for more students, or a school page without the Yently banner. Pick one below to see what it does and what it costs. Add-ons join the payment you already have — free for the rest of this month, charged from your next payment.</p>' +
      '<div class="row"><button type="button" id="setup-addons-menu-btn" class="secondary" aria-label="Add-ons menu">☰ Add-ons</button></div>' +
      '<div id="setup-addons-menu" style="display:none;margin-top:8px;">' +
      '<button type="button" class="secondary" data-addon-pick="clean" style="display:block;width:100%;text-align:left;margin-bottom:6px;">Clean Link — $5/month</button>' +
      '<button type="button" class="secondary" data-addon-pick="chat" style="display:block;width:100%;text-align:left;margin-bottom:6px;">Live Chat — $3/month</button>' +
      '<button type="button" class="secondary" data-addon-pick="direct" style="display:block;width:100%;text-align:left;margin-bottom:6px;">Direct Upload — $5/month</button>' +
      '<button type="button" class="secondary" data-addon-pick="extra" style="display:block;width:100%;text-align:left;margin-bottom:6px;">Extra Students — $1/month each</button>' +
      '<button type="button" class="secondary" data-addon-pick="branding" style="display:block;width:100%;text-align:left;">Remove Branding — $5/month</button>' +
      '</div>' +
      '<div id="setup-addons-details" style="margin-top:12px;"></div>' +
      '<div style="margin-top:12px;"><h4 style="margin:0 0 6px;">Your add-ons</h4><ul id="setup-addons-active-list" style="margin:0;padding-left:18px;"></ul></div>' +
      '</div>' +
      '<div class="card"><h3>Email notifications</h3>' +
      '<p class="info" id="setup-email-notif-info">' + (emailNotifOn ? 'On — you will get emails about student activity when they start.' : 'Off — you will not get emails about student activity.') + '</p>' +
      '<div class="row"><button type="button" id="setup-email-notif-on" class="secondary">Turn on</button> <button type="button" id="setup-email-notif-off" class="secondary">Turn off</button></div>' +
      '<p class="info" id="setup-email-notif-out"></p></div>' +
      '<h2>Puzzles</h2><div id="setup-puzzles"></div>' +
      '<button id="setup-add-puzzle" class="secondary">+ Add puzzle</button>' +
      '<div id="setup-puzzle-editor"></div>' +
      '<div class="row" style="margin-top:16px"><button id="setup-save" class="secondary">Save draft</button>' +
      '<button id="setup-upload">' + (directUploadOn ? 'Upload — goes live right away' : 'Upload for approval') + '</button></div>' +
      '<div id="setup-out" style="margin-top:12px"></div>';
    el.innerHTML = html;
    /* Yently content library: ready-to-use levels for this subject.
       Mounts only here in Setup, never in public play. The library
       adds items to the school's own list — nothing is removed. */
    if (window.KidsLibrary) {
      var libBox = document.createElement('div');
      libBox.id = 'setup-library';
      var saveRow = $('setup-save') && $('setup-save').parentNode;
      if (saveRow && saveRow.parentNode) saveRow.parentNode.insertBefore(libBox, saveRow);
      else el.appendChild(libBox);
      window.KidsLibrary.mount({ subject: 'coding', slug: SLUG, creds: staffCreds, container: libBox, onAdded: function () { openSetup(); } });
    }
    /* Add-ons section: the ☰ menu, the details panel and the
       active list (see renderAddonsSection). Replaces the old
       one-line-per-add-on Setup lines and the Chats card — the
       chat inbox now lives inside the Live Chat details panel. */
    renderAddonsSection();
    /* Keep name/about in the draft as the owner types. */
    $('setup-name').addEventListener('input', function () { draft.name = $('setup-name').value.trim(); });
    $('setup-about').addEventListener('input', function () { draft.about = $('setup-about').value; });
    drawStudents();
    /* School password: live save, like students/PINs — no draft, no
       approval. The password is never shown back (the input always
       starts blank); only Set / Not set is displayed. */
    function wireSchoolPassCard() {
      var stateEl = $('setup-school-pass-state');
      var input = $('setup-school-pass');
      var saveBtn = $('setup-school-pass-save');
      var removeBtn = $('setup-school-pass-remove');
      var out = $('setup-school-pass-out');
      if (!stateEl || !input || !saveBtn || !removeBtn) return;
      function refreshState() {
        rpc('kids_coding_school_pass_status', { p_slug: SLUG }).then(function (s) {
          if (stateEl) stateEl.textContent = (s && s.has_pass) ? 'A school password is set — visitors need it (or the teacher password) before they can play.' : 'No school password set — the school is open to anyone with the link.';
        }).catch(function () {
          if (stateEl) stateEl.textContent = 'Could not check the school password right now.';
        });
      }
      function saveSchoolPass(v) {
        if (out) out.innerHTML = '<p class="info">Saving…</p>';
        rpc((data && data.bundle) ? 'set_kids_bundle_school_pass' : 'set_kids_coding_school_pass', { p_slug: SLUG, p_u: staffCreds.u, p_p: staffCreds.p, p_school_pass: v }).then(function (ok) {
          if (ok !== true) throw new Error('not saved');
          input.value = '';
          if (out) out.innerHTML = '<p class="info">' + (v ? 'School password saved — live right away. ✅' : 'School password removed — the school is open again. ✅') + '</p>';
          refreshState();
        }).catch(function (err) {
          if (out) out.innerHTML = '<p class="error">Could not save the school password: ' + esc(err.message || 'request failed') + '</p>';
        });
      }
      refreshState();
      saveBtn.addEventListener('click', function () {
        var v = input.value;
        if (!v) { if (out) out.innerHTML = '<p class="error">Type a password first.</p>'; return; }
        saveSchoolPass(v);
      });
      removeBtn.addEventListener('click', function () { saveSchoolPass(''); });
    }
    wireSchoolPassCard();
    /* School logo: live save, like students/PINs and the school
       password — no draft, no approval. Picking a picture shrinks it
       to 200px (the business icon pattern), uploads it to the
       product-images bucket under kids/logos/, then saves the public
       URL through the set-logo RPC: a bundle family mirrors to all 9
       subjects (the home page reads the same logo), a standalone
       school sets only itself. The RPC also writes draft_data, and
       collectDraft carries draft.logo, so a later draft save/upload
       or approval can never revert the logo. Remove saves '' the
       same way; the render code hides a falsy logo. */
    function wireLogoField() {
      var fileInput = $('setup-logo-file');
      var removeBtn = $('setup-logo-remove');
      var preview = $('setup-logo-preview');
      var out = $('setup-logo-out');
      if (!fileInput || !removeBtn) return;
      function logoSrc(url) {
        return url ? (/^https?:\/\//.test(url) ? url : BASE + url) : '';
      }
      function showLogo(url) {
        if (preview) {
          preview.src = logoSrc(url);
          preview.hidden = !url;
        }
        var head = $('site-logo');
        if (head) {
          head.src = logoSrc(url);
          head.hidden = !url;
        }
      }
      function saveLogo(url, done) {
        rpc((data && data.bundle) ? 'set_kids_bundle_logo' : 'set_kids_coding_logo',
          { p_slug: SLUG, p_u: staffCreds.u, p_p: staffCreds.p, p_logo: url }).then(function (ok) {
          if (ok !== true) throw new Error('not saved');
          draft.logo = url;
          if (data) data.logo = url;
          showLogo(url);
          done(true);
        }).catch(function (err) {
          if (out) out.innerHTML = '<span class="error">Could not save the logo: ' + esc(err.message || 'request failed') + '</span>';
          done(false);
        });
      }
      function shrinkLogoImage(file) {
        try {
          return new Promise(function (resolve) {
            var url = URL.createObjectURL(file);
            var img = new Image();
            img.onload = function () {
              URL.revokeObjectURL(url);
              var w0 = img.naturalWidth, h0 = img.naturalHeight;
              if (!w0 || !h0 || Math.max(w0, h0) <= 200) { resolve(file); return; }
              var scale = 200 / Math.max(w0, h0);
              var canvas = document.createElement('canvas');
              canvas.width = Math.round(w0 * scale);
              canvas.height = Math.round(h0 * scale);
              canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
              var outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
              canvas.toBlob(function (blob) {
                if (!blob) { resolve(file); return; }
                var name = outType === 'image/jpeg' ? file.name.replace(/\.[^.]+$/, '') + '.jpg' : file.name;
                resolve(new File([blob], name, { type: outType }));
              }, outType, 0.8);
            };
            img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
            img.src = url;
          });
        } catch (e) {
          return Promise.resolve(file);
        }
      }
      function uploadLogoImage(file) {
        return shrinkLogoImage(file).then(function (up) {
          var safe = up.name.replace(/[^a-zA-Z0-9._-]/g, '_');
          var path = 'kids/logos/coding-' + SLUG + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + safe;
          return fetch(SUPABASE_URL + '/storage/v1/object/product-images/' + path, {
            method: 'POST',
            headers: { 'Content-Type': up.type || 'application/octet-stream', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
            body: up
          }).then(function (res) {
            if (!res.ok) throw new Error('upload failed (HTTP ' + res.status + ')');
            return SUPABASE_URL + '/storage/v1/object/public/product-images/' + path;
          });
        });
      }
      fileInput.addEventListener('change', function () {
        var f = fileInput.files && fileInput.files[0];
        if (!f) return;
        if (out) out.textContent = 'Uploading logo…';
        uploadLogoImage(f).then(function (url) {
          saveLogo(url, function (ok) {
            fileInput.value = '';
            if (ok && out) out.textContent = (data && data.bundle)
              ? 'Logo saved — live right away on the Kids home page and all 9 subjects. ✅'
              : 'Logo saved — live right away. ✅';
          });
        }).catch(function (err) {
          if (out) out.innerHTML = '<span class="error">Could not upload the logo: ' + esc(err && err.message ? err.message : 'please try again.') + '</span>';
          fileInput.value = '';
        });
      });
      removeBtn.addEventListener('click', function () {
        if (!draft.logo && !(data && data.logo)) {
          if (out) out.textContent = 'No logo is set.';
          return;
        }
        if (out) out.textContent = 'Removing logo…';
        saveLogo('', function (ok) {
          fileInput.value = '';
          if (ok && out) out.textContent = (data && data.bundle)
            ? 'Logo removed — gone from the Kids home page and all 9 subjects. ✅'
            : 'Logo removed. ✅';
        });
      });
    }
    wireLogoField();
    drawPuzzles();
    drawPuzzleEditor();
    $('setup-add-student').addEventListener('click', function () {
      var v = $('setup-new-student').value.trim();
      var out = $('setup-student-out');
      if (!v) return;
      if (draft.students.indexOf(v) !== -1) { out.innerHTML = '<p class="error">That name is already on the list.</p>'; return; }
      if (draft.students.length >= studentLimit) { out.innerHTML = '<p class="error">You are at your limit of ' + studentLimit + ' students. <a href="/?system=kids-hub">Add extra students</a> to your Kids Bundle for $1/month each.</p>'; return; }
      /* Adding a student goes live at once via the RPC — no draft,
         no approval. */
      saveStudentsLive(draft.students.concat([v]), out, function () {
        $('setup-new-student').value = '';
        out.innerHTML = '<p class="info">Student added — live right away. ✅</p>';
      });
    });
    $('setup-add-puzzle').addEventListener('click', function () {
      editPuzzleIdx = -1;
      editPuzzle = { id: 'p' + Date.now(), name: 'New puzzle', rows: 5, cols: 5, walls: [], start: { r: 4, c: 0, dir: 1 }, goal: { r: 0, c: 4 }, par: 4, hint: '' };
      drawPuzzles();
      drawPuzzleEditor();
      var ed = $('setup-puzzle-editor');
      if (ed) ed.scrollIntoView();
    });
    /* collectDraft must include EVERY editable field, or Setup
       silently drops it — name, about, students, student_pins and
       puzzles. PINs are pruned to current students and to exactly
       4 digits. Students come from draft.students, which the live
       student RPC keeps in sync — a later save/upload never reverts
       a student change. */
    function collectDraft() {
      var pins = {};
      Object.keys(draft.student_pins || {}).forEach(function (nm) {
        if ((draft.students || []).indexOf(nm) !== -1 && /^\d{4}$/.test(draft.student_pins[nm])) pins[nm] = draft.student_pins[nm];
      });
      return {
        name: ($('setup-name') ? $('setup-name').value.trim() : draft.name) || draft.name,
        about: $('setup-about') ? $('setup-about').value : (draft.about || ''),
        logo: draft.logo || '',
        students: (draft.students || []).filter(function (s) { return String(s).trim() !== ''; }),
        student_pins: pins,
        puzzles: (draft.puzzles || []).filter(function (p) { return p && String(p.name || '').trim() !== ''; })
      };
    }
    $('setup-save').addEventListener('click', function () {
      var out = $('setup-out');
      out.innerHTML = '<p class="info">Saving…</p>';
      var d = collectDraft();
      rpc('save_kids_coding_draft', { p_slug: SLUG, p_username: staffCreds.u, p_password: staffCreds.p, p_draft: d }).then(function () {
        draft = d;
        draftStatus = 'editing';
        out.innerHTML = '<p class="info">Draft saved. Children still see the approved puzzles.</p>';
      }).catch(function (err) {
        out.innerHTML = '<p class="error">Could not save: ' + esc(err.message) + '</p>';
      });
    });
    $('setup-upload').addEventListener('click', function () {
      var out = $('setup-out');
      out.innerHTML = '<p class="info">Uploading…</p>';
      var d = collectDraft();
      rpc('submit_kids_coding_draft', { p_slug: SLUG, p_username: staffCreds.u, p_password: staffCreds.p, p_draft: d }).then(function () {
        draft = d;
        draftStatus = directUploadOn ? 'approved' : 'pending';
        notifyEmail((directUploadOn ? 'Kids Coding upload — live right away: ' : 'Kids Coding draft for approval: ') + (d.name || SLUG), { school: d.name || '', slug: SLUG, status: directUploadOn ? 'Live right away — no approval needed' : undefined });
        out.innerHTML = '<p class="info">' + (directUploadOn ? 'Uploaded! Your changes are live right away. ✅' : 'Uploaded! Your changes were sent to Yently and are waiting for approval. We will email you once they are live.') + '</p>';
      }).catch(function (err) {
        out.innerHTML = '<p class="error">Could not upload: ' + esc(err.message) + '</p>';
      });
    });
    /* Students go live at once — no draft, no approval. The RPC
       writes the new list into BOTH live_data and draft_data, so a
       later draft save/upload (collectDraft reads draft.students)
       can never revert it. PINs are untouched by the RPC and still
       flow through the draft. On success both in-memory copies are
       refreshed from the saved list. */
    function saveStudentsLive(next, out, done) {
      if (out) out.innerHTML = '<p class="info">Saving…</p>';
      /* Bundle school (one login for all 9 subjects): students are
         shared, so the save goes through the bundle RPC, which
         mirrors the list into all 9 subject rows. Standalone
         schools keep their own per-subject RPC. */
      rpc((data && data.bundle) ? 'set_kids_bundle_students' : 'set_kids_coding_students', { p_slug: SLUG, p_u: staffCreds.u, p_p: staffCreds.p, p_students: next }).then(function (ok) {
        if (ok !== true) throw new Error('not saved');
        draft.students = next.slice();
        if (data) data.students = next.slice();
        if (out) out.innerHTML = '';
        drawStudents();
        if (done) done();
      }).catch(function (err) {
        if (out) out.innerHTML = '<p class="error">Could not save students: ' + esc(err.message || 'request failed') + '</p>';
      });
    }
    /* PINs go live at once — no draft, no approval. The RPC writes
       the pruned PIN map into BOTH live_data and draft_data, so a
       later draft save/upload (collectDraft includes pins) can never
       revert it. Called on the PIN box's change event (blur/Enter),
       never on every keystroke. Removing a PIN = blanking the box:
       the input handler already deleted the key from
       draft.student_pins, so the RPC writes the map without it. */
    function savePinsLive() {
      var out = $('setup-student-out');
      var pins = {};
      Object.keys(draft.student_pins || {}).forEach(function (nm) {
        if ((draft.students || []).indexOf(nm) !== -1 && /^\d{4}$/.test(draft.student_pins[nm])) pins[nm] = draft.student_pins[nm];
      });
      if (out) out.innerHTML = '<p class="info">Saving PIN…</p>';
      rpc((data && data.bundle) ? 'set_kids_bundle_student_pins' : 'set_kids_coding_student_pins', { p_slug: SLUG, p_u: staffCreds.u, p_p: staffCreds.p, p_pins: pins }).then(function (ok) {
        if (ok !== true) throw new Error('not saved');
        draft.student_pins = pins;
        if (data) data.pin_students = Object.keys(pins);
        if (out) out.innerHTML = '<p class="info">PIN saved — live right away ✓</p>';
      }).catch(function (err) {
        if (out) out.innerHTML = '<p class="error">Could not save PIN: ' + esc(err.message || 'request failed') + '</p>';
      });
    }
    function drawStudents() {
      /* Student limit: show "Students: X of Y" and disable Add at
         the limit — extra students are on the Extra Students page. */
      var countEl = $('setup-student-count');
      if (countEl) {
        countEl.textContent = draft.students.length >= studentLimit
          ? 'Students: ' + draft.students.length + ' of ' + studentLimit + ' — at your limit.'
          : 'Students: ' + draft.students.length + ' of ' + studentLimit + ' — changes go live right away, no approval needed.';
      }
      /* Extra Students count: the Add-ons section shows it — refresh
         its active-list row and its details panel (when open) so the
         numbers stay right as students are added or removed. */
      updateAddonsExtra();
      var addBtn = $('setup-add-student');
      if (addBtn) addBtn.disabled = draft.students.length >= studentLimit;
      var newStudentInput = $('setup-new-student');
      if (newStudentInput) newStudentInput.disabled = draft.students.length >= studentLimit;
      var box = $('setup-students');
      if (!box) return;
      if (!draft.students.length) { box.innerHTML = '<p class="info">No students yet — add names below.</p>'; return; }
      var h = '';
      draft.students.forEach(function (s, i) {
        /* PIN: 4 digits, optional. A student with no PIN plays
           without one, exactly as before. */
        h += '<div class="order-line"><span>' + esc(s) + '</span>' +
          '<input type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="PIN — optional" data-student-pin="' + i + '" value="' + esc((draft.student_pins[s]) || '') + '">' +
          '<button class="small danger" data-rm-student="' + i + '">Remove</button></div>';
      });
      box.innerHTML = h;
      box.querySelectorAll('[data-student-pin]').forEach(function (input) {
        input.addEventListener('input', function () {
          var v = input.value.replace(/\D/g, '').slice(0, 4);
          input.value = v;
          var name = draft.students[Number(input.getAttribute('data-student-pin'))];
          if (!name) return;
          if (v) draft.student_pins[name] = v; else delete draft.student_pins[name];
        });
        input.addEventListener('change', savePinsLive);
      });
      box.querySelectorAll('[data-rm-student]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var idx = Number(btn.getAttribute('data-rm-student'));
          var nm = draft.students[idx];
          var next = draft.students.slice();
          next.splice(idx, 1);
          /* Removing a student also goes live at once via the RPC. */
          saveStudentsLive(next, $('setup-student-out'), function () {
            if (nm) delete draft.student_pins[nm];
            var out = $('setup-student-out');
            if (out) out.innerHTML = '<p class="info">Student removed — live right away. ✅</p>';
          });
        });
      });
    }
    function drawPuzzles() {
      var box = $('setup-puzzles');
      if (!box) return;
      if (!draft.puzzles.length) { box.innerHTML = '<div class="card"><p class="info">No puzzles yet — add one below.</p></div>'; return; }
      var h = '';
      draft.puzzles.forEach(function (p, i) {
        h += '<div class="card"><h3>' + esc(p.name) + '</h3>' +
          '<p class="info">' + p.rows + '×' + p.cols + ' · par ' + p.par + ' · ' + (p.walls || []).length + ' wall(s)</p>' +
          '<div class="row"><button class="secondary" data-edit-puzzle="' + i + '">Edit</button>' +
          (delPuzzleIdx === i
            ? '<span><b>Delete this puzzle?</b> <button class="danger" data-del-puzzle-yes="' + i + '">Yes, delete</button> <button class="secondary" data-del-puzzle-no="' + i + '">Keep it</button></span>'
            : '<button class="danger" data-del-puzzle="' + i + '">Delete</button>') + '</div></div>';
      });
      box.innerHTML = h;
      box.querySelectorAll('[data-edit-puzzle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          editPuzzleIdx = Number(btn.getAttribute('data-edit-puzzle'));
          editPuzzle = JSON.parse(JSON.stringify(draft.puzzles[editPuzzleIdx]));
          delPuzzleIdx = null;
          drawPuzzles();
          drawPuzzleEditor();
        });
      });
      box.querySelectorAll('[data-del-puzzle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          delPuzzleIdx = Number(btn.getAttribute('data-del-puzzle'));
          drawPuzzles();
        });
      });
      box.querySelectorAll('[data-del-puzzle-no]').forEach(function (btn) {
        btn.addEventListener('click', function () { delPuzzleIdx = null; drawPuzzles(); });
      });
      box.querySelectorAll('[data-del-puzzle-yes]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var idx = Number(btn.getAttribute('data-del-puzzle-yes'));
          draft.puzzles.splice(idx, 1);
          delPuzzleIdx = null;
          if (editPuzzleIdx === idx) { editPuzzleIdx = null; editPuzzle = null; }
          drawPuzzles();
          drawPuzzleEditor();
        });
      });
    }
    function drawPuzzleEditor() {
      var box = $('setup-puzzle-editor');
      if (!box) return;
      if (!editPuzzle) { box.innerHTML = ''; return; }
      var p = editPuzzle;
      function numField(label, id, value) {
        return '<label>' + label + '</label><input id="' + id + '" type="number" min="0" value="' + esc(value) + '">';
      }
      box.innerHTML = '<div class="card"><h3>' + (editPuzzleIdx === -1 ? 'New puzzle' : 'Edit puzzle') + '</h3>' +
        field('Puzzle name', 'pz-name', p.name) +
        '<div class="row"><div style="flex:1">' + numField('Rows (5–7)', 'pz-rows', p.rows) + '</div>' +
        '<div style="flex:1">' + numField('Columns (5–7)', 'pz-cols', p.cols) + '</div></div>' +
        '<label>Walls — one “row,col” per line (e.g. 2,0)</label><textarea id="pz-walls" rows="4">' + esc(wallsText(p.walls)) + '</textarea>' +
        '<div class="row"><div style="flex:1">' + numField('Start row', 'pz-sr', p.start.r) + '</div>' +
        '<div style="flex:1">' + numField('Start column', 'pz-sc', p.start.c) + '</div></div>' +
        '<label>Start direction</label><select id="pz-dir">' +
        '<option value="0"' + (p.start.dir === 0 ? ' selected' : '') + '>⬆️ Up</option>' +
        '<option value="1"' + (p.start.dir === 1 ? ' selected' : '') + '>➡️ Right</option>' +
        '<option value="2"' + (p.start.dir === 2 ? ' selected' : '') + '>⬇️ Down</option>' +
        '<option value="3"' + (p.start.dir === 3 ? ' selected' : '') + '>⬅️ Left</option></select>' +
        '<div class="row"><div style="flex:1">' + numField('Goal row', 'pz-gr', p.goal.r) + '</div>' +
        '<div style="flex:1">' + numField('Goal column', 'pz-gc', p.goal.c) + '</div></div>' +
        numField('Par — blocks for 3 stars', 'pz-par', p.par) +
        '<label>Hint for the child</label><input id="pz-hint" type="text" value="' + esc(p.hint || '') + '">' +
        '<h3>Live preview</h3><div id="pz-preview"></div>' +
        '<div id="pz-err" style="margin-top:8px"></div>' +
        '<div class="row" style="margin-top:12px"><button id="pz-save">Save puzzle</button>' +
        '<button id="pz-cancel" class="secondary">Cancel</button></div></div>';
      function readEditor() {
        p.name = $('pz-name').value.trim();
        p.rows = Number($('pz-rows').value) || 5;
        p.cols = Number($('pz-cols').value) || 5;
        p.walls = parseWalls($('pz-walls').value);
        p.start = { r: Number($('pz-sr').value) || 0, c: Number($('pz-sc').value) || 0, dir: Number($('pz-dir').value) || 0 };
        p.goal = { r: Number($('pz-gr').value) || 0, c: Number($('pz-gc').value) || 0 };
        p.par = Number($('pz-par').value) || 1;
        p.hint = $('pz-hint').value;
      }
      function paintPreview() {
        readEditor();
        var errs = validatePuzzle(p);
        var savedRobot = robot;
        robot = { r: p.start.r, c: p.start.c, dir: p.start.dir };
        var prev = $('pz-preview');
        if (prev) prev.innerHTML = gridHtml(p);
        robot = savedRobot;
        var errEl = $('pz-err');
        if (errEl) errEl.innerHTML = errs.length ? '<p class="error">' + errs.map(esc).join('<br>') + '</p>' : '<p class="info">Looks good — save the puzzle, then Save draft below.</p>';
      }
      ['pz-name', 'pz-rows', 'pz-cols', 'pz-walls', 'pz-sr', 'pz-sc', 'pz-dir', 'pz-gr', 'pz-gc', 'pz-par', 'pz-hint'].forEach(function (id) {
        var f = $(id);
        if (f) f.addEventListener('input', paintPreview);
      });
      paintPreview();
      $('pz-save').addEventListener('click', function () {
        readEditor();
        var errs = validatePuzzle(p);
        if (errs.length) {
          $('pz-err').innerHTML = '<p class="error">' + errs.map(esc).join('<br>') + '</p>';
          return;
        }
        if (editPuzzleIdx === -1) draft.puzzles.push(JSON.parse(JSON.stringify(p)));
        else draft.puzzles[editPuzzleIdx] = JSON.parse(JSON.stringify(p));
        editPuzzleIdx = null;
        editPuzzle = null;
        drawPuzzles();
        drawPuzzleEditor();
      });
      $('pz-cancel').addEventListener('click', function () {
        editPuzzleIdx = null;
        editPuzzle = null;
        drawPuzzleEditor();
      });
    }
    /* Email notifications: On/Off saved on their own — not part of
       the school draft. The switch only gates the owner's copy; Yently
       always gets one. */
    var emailNotifInfo = function () {
      var info = $('setup-email-notif-info');
      if (info) info.textContent = emailNotifOn ? 'On — you will get emails about student activity when they start.' : 'Off — you will not get emails about student activity.';
      var onBtn = $('setup-email-notif-on');
      var offBtn = $('setup-email-notif-off');
      if (onBtn) onBtn.disabled = emailNotifOn;
      if (offBtn) offBtn.disabled = !emailNotifOn;
    };
    emailNotifInfo();
    var emailNotifSave = function (on) {
      var out = $('setup-email-notif-out');
      if (out) out.textContent = 'Saving…';
      rpc('set_email_notifications', { p_owner_type: 'kids-coding', p_owner_key: SLUG, p_enabled: on, p_u: staffCreds.u, p_p: staffCreds.p }).then(function () {
        emailNotifOn = on;
        emailNotifInfo();
        if (out) out.textContent = on ? 'Email notifications turned on — you will get emails about student activity when they start.' : 'Email notifications turned off — you will not get student activity emails.';
      }).catch(function (err) {
        if (out) out.textContent = 'Could not save: ' + err.message;
      });
    };
    var emailOnBtn = $('setup-email-notif-on');
    if (emailOnBtn) emailOnBtn.addEventListener('click', function () { emailNotifSave(true); });
    var emailOffBtn = $('setup-email-notif-off');
    if (emailOffBtn) emailOffBtn.addEventListener('click', function () { emailNotifSave(false); });
  }

  /* ---------- Start ---------- */
  document.querySelectorAll('#tabs button').forEach(function (btn) {
    btn.addEventListener('click', function () { show(btn.getAttribute('data-view')); });
  });
  var toTop = $('to-top');
  if (toTop) {
    toTop.addEventListener('click', function () { window.scrollTo(0, 0); });
    /* The button is fixed at the bottom of the screen, so when it is
       always visible it floats over the kid picker at the top of the
       page on phone width (it covered the Leo button). Show it only
       once the page has been scrolled down — at the top there is
       nothing to scroll back to, and the scroll event hides it again
       as soon as the page returns to the top. */
    var showToTop = function () { toTop.style.display = window.scrollY > 200 ? '' : 'none'; };
    window.addEventListener('scroll', showToTop, { passive: true });
    showToTop();
  }
  if (!SLUG) {
    $('site-name').textContent = 'School not found';
    $('view-play').innerHTML = '<div class="error">This link doesn\'t point to a school. Check the link and try again — ask Yently for your school link.</div>';
  } else {
    resolveSlug().then(function () { return Promise.all([checkSystemOff(), checkShopOff()]); }).then(function (res) { var off = res[0] || res[1];
      if (off) {
        systemOff = res[0]; shopOff = res[1];
        $('site-name').textContent = 'Kids Coding';
        $('view-play').innerHTML = shopOff ? '<div class="error">This shop is currently unavailable. Yently has switched it off for now — please check back later, or contact Yently if you need help.</div>' : '<div class="error">This system is currently unavailable. Yently has switched it off for now — please check back later, or contact Yently if you need help.</div>';
        return null;
      }
      return rpc('get_kids_coding_live', { p_slug: SLUG });
    }).then(function (json) {
      if (!json) { if (systemOff || shopOff) return; throw new Error('not found'); } // deleted school (null) must show "not found", not hang on Loading
      if (!json || !json.name) throw new Error('not found');
      data = json;
      /* Per-shop live chat: visitor bubble. ShopChat checks the
         switch itself and renders nothing while OFF. mountBubble
         writes into the element it is given, so it mounts into its
         own container div — never document.body, which would wipe
         the page. No owner email exists for Kids schools, so ''
         is passed and no email is attempted. */
      if (window.ShopChat) {
        var chatBox = document.createElement('div');
        chatBox.id = 'shop-chat-mount';
        document.body.appendChild(chatBox);
        window.ShopChat.mountBubble(chatBox, { ownerType: 'kids-coding', ownerKey: SLUG, shopName: data.name || 'Kids Coding', ownerEmail: '' });
      }
      data.students = data.students || [];
      data.puzzles = data.puzzles || [];
      document.title = data.name || 'Kids Coding';
      var logo = $('site-logo');
      if (data.logo) { logo.src = (/^https?:\/\//.test(data.logo) ? data.logo : BASE + data.logo); logo.hidden = false; }
      $('site-name').textContent = data.name || 'Kids Coding';
      $('site-about').textContent = data.about || '';
      var foot = [];
      if (data.about) foot.push(esc(data.about));
      var firstLine = foot.join(' · ');
      $('site-footer').innerHTML = (firstLine ? '<div>' + firstLine + '</div>' : '') +
        YENTLY_BADGE_HTML;
      showYentlyBadgeTop();
      showSubjectSwitcher();
      hideYentlyBadgeIfRemoved();
      /* If no teacher password is set, the Teacher tab stays open. */
      rpc('kids_coding_pass_status', { p_slug: SLUG }).then(function (s) {
        teacherUnlocked = !!(s && s.has_pass === false);
        if (student && data.students.indexOf(student) === -1) student = '';
        /* A stored name that now has a PIN must re-enter it: never
           auto-select a PIN student from localStorage. */
        if (student && (data.pin_students || []).indexOf(student) !== -1) {
          student = '';
          try { localStorage.removeItem(STUDENT_KEY); } catch (e) {}
        }
        /* Bundle home page: the family picked a kid there (PIN already
           verified on the home page) — carry that pick into this
           subject instead of asking again. The record RPC still checks
           the PIN server-side when the score is saved, so a stale or
           tampered session can play but never save a score. */
        if (data.bundle) {
          try {
            var hs = JSON.parse(localStorage.getItem(HOME_SESSION_KEY) || 'null');
            if (hs && hs.slug === SLUG && hs.student && data.students.indexOf(hs.student) !== -1) {
              student = hs.student;
              studentPin = (data.pin_students || []).indexOf(hs.student) !== -1 ? String(hs.pin || '') : '';
              try { localStorage.setItem(STUDENT_KEY, student); } catch (e) {}
            }
          } catch (e) {}
        }
        if (!getPuzzle(puzzleId)) puzzleId = null;
        rpc('kids_coding_school_pass_status', { p_slug: SLUG }).then(function (sp) {
          finishBootSchoolGate(sp && sp.has_pass, function () { renderPlay(); loadScoresFromDb(); });
        }).catch(function () {
          finishBootSchoolGate(false, function () { renderPlay(); loadScoresFromDb(); });
        });
      }).catch(function () {
        teacherUnlocked = false;
        finishBootSchoolGate(false, function () { renderPlay(); });
      });
    }).catch(function () {
      $('site-name').textContent = 'School not found';
      $('view-play').innerHTML = '<div class="error">This link doesn\'t point to a school yet. Check the link and try again.</div>';
    });
  }
})();
