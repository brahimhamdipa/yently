/* Gym page app — ONE folder for every gym.
   The gym comes from its own private link, and its info,
   plans, classes, trainers, members, and bookings live in the
   database. Every gym has its own plans and classes,
   but they all use this same page.
   Visitors browse the classes and plans, join as members, book a
   class, or check in with their member number. Payment is at the
   gym — nothing is charged online.
   The Members and Bookings tabs need the gym's shared employee
   password (one password for all staff, set by the admin; gyms with
   none set stay fully open). Setup needs the owner's own username +
   password. Setup edits save as a draft, and the Upload button sends
   the draft to the admin for approval — approval makes it live
   instantly. Joining, confirming members, and check-ins are
   operational: they write straight to the gym's live data, no
   approval needed. All credentials live in memory only: a reload
   asks again, exactly like the other folder pages. */
(function () {
  'use strict';

  /* Belt-and-braces against sideways scroll on phones (diner root
     cause, 2026-11-18): Setup has file inputs and style.css gives
     body no overflow-x guard and file inputs no max-width — the
     .icon-field override is width:auto + min-width:180px. Injected
     here so the guard ships with this file (style.css is separate). */
  (function () {
    var st = document.createElement('style');
    st.textContent = 'input[type="file"]{max-width:100%;}body{overflow-x:hidden;}';
    document.head.appendChild(st);
  })();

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
    // Clean link: the middleware rewrites the page server-side, so
    // location.search is empty in the browser. The gym slug is then
    // the last path segment. Ignore this system's own folder name,
    // so a bare /gym visit still shows "not found" by design.
    var segs = location.pathname.split('/').filter(function (s) { return s; });
    var lastSeg = (segs[segs.length - 1] || '').toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
    if (lastSeg && lastSeg !== 'gym') { SLUG = lastSeg; SLUG_FROM_PATH = true; }
  }
  // Clean link: the name in the link is the CLEAN name, which usually
  // differs from the gym's own slug. The middleware rewrites the
  // page, but the browser address stays clean, so look the clean
  // name up in clean_links (public read) and use the real gym slug.
  // Only runs when the slug came from the path (no query string).
  // Fails open: any error keeps the path slug, and the gym just
  // shows "not found" as before.
  function resolveSlug() {
    if (!SLUG_FROM_PATH || slugResolved || !SLUG) return Promise.resolve();
    slugResolved = true;
    return fetch(SUPABASE_URL + '/rest/v1/clean_links?slug=eq.' + encodeURIComponent(SLUG) + '&select=shop_slug', {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY }
    }).then(function (res) { return res.ok ? res.json() : []; }).then(function (rows) {
      if (rows && rows[0] && rows[0].shop_slug) SLUG = String(rows[0].shop_slug).toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
    }).catch(function () {});
  }

  /* Public by design: the same publishable key the main Yently site ships
     in its own pages. Used only for the database calls below. */
  var SUPABASE_URL = 'https://deykvlxikzwwrygmkdly.supabase.co';
  var SUPABASE_ANON_KEY = 'sb_publishable_e2uwGgFB0SvVQS-TZahArQ_mjypz9Vr';

  var gym = null; // live gym info + plans/classes/trainers (visitors)
  var draft = null; // owner draft (Setup)
  var draftStatus = 'editing';
  /* Direct Upload: when Yently has switched it on for this shop,
     an upload goes live straight away instead of waiting for
     approval. Checked once when Setup opens and cached for the
     session; any failure leaves it off, so the old wording stays. */
  var directUploadOn = false;
  /* Direct Upload trial: the free first month's end date, when one
     is running (direct_upload_trial_until) — fetched in openSetup
     alongside the switch; null when there is no trial, so the
     details panel shows no trial line. */
  var directUploadTrialUntil = null;
    var reportsOn = false;
  /* Add-ons section (see renderAddonsSection): TV Gallery and
     Live Chat switches + Clean Link state, fetched in openSetup
     and cached for the session; any failure leaves them off, so
     the section shows the add lines. cleanLinkSlug is the shop's
     live clean-link word, fetched on demand for the "Your live
     link" line. addonsSelected is the add-on whose details panel
     is open ('' = none). */
  var tvGalleryOn = false;
  var chatOn = false;
  var hasCleanLink = false;
  var cleanLinkSlug = '';
  var addonsSelected = '';
  var brandingRemoved = false; // the "Powered by YENTLY.com" banners are off for this shop — for the Add-ons section (branding_removed, fetched in openSetup)
  var emailNotifOn = true; // email notifications to the owner: ON unless the owner switched them off in Setup (email_notifications_enabled, fetched in openSetup; any failure leaves them on — Yently's own copy is never gated by this switch)
  var ownerCreds = null; // {u, p} in memory only, never stored
  /* ---------- Shop live chat (per-shop add-on) ---------- */
  /* The visitor bubble mounts once, after the shop's live data loads;
     the shared file checks the per-shop switch itself and renders
     nothing while it is OFF. The owner inbox lives in Setup, behind
     the owner login. NOTE: ShopChat.mountBubble sets its container's
     innerHTML, so it must NOT be given document.body - that would
     wipe the whole page. It gets a dedicated container div instead. */
  var shopChatMounted = false;
  function mountShopChatBubble(shopName, ownerEmail) {
    if (shopChatMounted || !window.ShopChat) return;
    shopChatMounted = true;
    var wrap = document.createElement('div');
    wrap.id = 'shop-chat-wrap';
    document.body.appendChild(wrap);
    window.ShopChat.mountBubble(wrap, { ownerType: 'gym', ownerKey: SLUG, shopName: shopName || 'this shop', ownerEmail: ownerEmail || '' });
  }
  function stopShopChat() {
    var box = $('setup-addons-chat-inbox');
    if (box && box._shopChatStop) { box._shopChatStop(); box._shopChatStop = null; }
  }
  /* ---------- Setup Add-ons section ---------- */
  /* One section for every add-on this page can take — Clean Link,
     TV Gallery, Live Chat, Direct Upload, Reports — replacing the
     old one-line-per-add-on Setup lines. The ☰ button opens the
     add-on list; picking one shows its details (what it does, what
     it costs, its action) below. The "Your add-ons" list shows each
     add-on's state, read from the switch RPCs fetched in openSetup.
     Add actions open the cart with the add-on line for this shop —
     free for the rest of this month, charged from the next payment.
     No draft fields: the section only reads switches and writes
     cart lines. The Live Chat conversations + reply box live inside
     the Live Chat details panel when chat is ON (mounted from
     ShopChat) — there is no separate Chats section in Setup any
     more, and when chat is OFF there is no chat UI in Setup at all.
     TV Gallery's link is yently.com/tv-<system>-<slug> — built from
     the system and the shop slug, so its ON state always shows the
     real gallery link, and the customer uploads their own pictures
     from the TV Gallery details panel (stored in the tv_gallery
     table, one row per shop). */
  var ADDONS_SYSTEM = 'gym';
  /* "Powered by YENTLY.com" banners: a thin navy strip under the main menu and a small navy strip at the bottom
     of the page, with the Yently logo, linking to yently.com. It is
     on by default. It hides only when the customer ordered the
     Remove Branding add-on ($5/month, first month free) and Yently
     switched it on for this shop (branding_removed). The banners are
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
  function addonsActiveRows() {
    var rows = [
      ['Clean Link', hasCleanLink],
      ['TV Gallery', tvGalleryOn],
      ['Live Chat', chatOn],
      ['Direct Upload', directUploadOn],
      ['Reports', reportsOn],
      ['Remove Branding', brandingRemoved],
    ];
    return rows.map(function (r) {
      return '<li>' + esc(r[0]) + ' — <b>' + (r[1] ? 'Active' : 'Not added') + '</b>' + addonRowLink(r[0], r[1]) + '</li>';
    }).join('');
  }
  /* Action link for an ACTIVE add-on in the "Your add-ons" list:
     the customer should reach what they paid for from the list
     itself, not only from the details panel. Reports opens its
     popup directly; Clean Link is the live URL itself; Live Chat
     opens the inbox panel; the rest open their details panel
     (they have no destination page — TV Gallery gets its real
     link with the database rework). Not-added rows get no link. */
  function addonRowLink(name, active) {
    if (!active) return '';
    if (name === 'Clean Link') {
      return cleanLinkSlug
        ? ' · <a href="/' + esc(cleanLinkSlug) + '">yently.com/' + esc(cleanLinkSlug) + '</a>'
        : ' · <a href="#" data-addon-link="clean">Details</a>';
    }
    if (name === 'Reports') return ' · <a href="#" data-addon-link="reports-view">View Reports</a>';
    if (name === 'Live Chat') return ' · <a href="#" data-addon-link="chat">Open Chats</a>';
    if (name === 'TV Gallery') return ' · <a href="/tv-' + ADDONS_SYSTEM + '-' + encodeURIComponent(SLUG) + '" target="_blank" rel="noopener">yently.com/tv-' + ADDONS_SYSTEM + '-' + esc(SLUG) + '</a>';
    if (name === 'Direct Upload') return ' · <a href="#" data-addon-link="direct">Details</a>';
    if (name === 'Remove Branding') return ' · <a href="#" data-addon-link="branding">Details</a>';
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
        var k = a.getAttribute('data-addon-link');
        if (k === 'reports-view') { openReportsModal(); }
        else { renderAddonDetails(k); }
      };
    });
  }
  function renderAddonDetails(key) {
    stopShopChat(); // a chat inbox from another pick must stop polling first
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
    } else if (key === 'tv') {
      html = '<h4 style="margin:0 0 6px;">TV Gallery — $2/month</h4>' +
        '<p class="info">Your pictures on the big screen — slideshow and one-picture display, up to 7 pictures, with your message rolling across the bottom.</p>';
      if (tvGalleryOn) {
        html += '<p class="info"><b>TV Gallery is on for this page.</b> Your gallery: <a href="/tv-' + ADDONS_SYSTEM + '-' + encodeURIComponent(SLUG) + '" target="_blank" rel="noopener">yently.com/tv-' + ADDONS_SYSTEM + '-' + esc(SLUG) + '</a> — open it on each TV.</p>' +
          '<div id="setup-addons-tv-manage"><p class="hint">Loading your pictures…</p></div>';
      } else {
        html += '<p class="info">' + add('tv:website', 'TV Gallery') + ' — $2/month, first month free, free for the rest of this month.</p>';
      }
    } else if (key === 'chat') {
      html = '<h4 style="margin:0 0 6px;">Live Chat — $3/month</h4>' +
        '<p class="info">A chat bubble on your page — visitors tap it and message you, and every message reaches you by email.</p>';
      if (chatOn) {
        html += '<p class="info"><b>Live chat is on for this page</b> — visitors see the chat bubble. Answer them here:</p><div id="setup-addons-chat-inbox"></div>';
      } else {
        html += '<p class="info">' + add('chat:website', 'Live Chat') + ' — $3/month, first month free, free for the rest of this month.</p>';
      }
    } else if (key === 'direct') {
      html = '<h4 style="margin:0 0 6px;">Direct Upload — $5/month</h4>' +
        '<p class="info">Your uploads go live the moment you send them — no waiting for approval.</p>';
      if (directUploadOn) {
        html += '<p class="info"><b>Direct Upload is on for this page</b> — your uploads go live right away.</p>';
        if (directUploadTrialUntil) html += '<p class="info">Free until ' + new Date(directUploadTrialUntil).toLocaleDateString() + '.</p>';
      } else {
        html += '<p class="info">' + add('direct:website', 'Direct Upload') + ' — $5/month, first month free, free for the rest of this month.</p>';
      }
    } else if (key === 'reports') {
      html = '<h4 style="margin:0 0 6px;">Reports — $5/month</h4>' +
        '<p class="info">Your orders and bookings in one clear view — totals, counts by status, date filters, print and PDF.</p>';
      if (reportsOn) {
        html += '<p class="info"><b>Reports is on for this page.</b> <button type="button" id="setup-addons-reports-open" class="secondary">View Reports</button></p>';
      } else {
        html += '<p class="info">' + add('reports:website', 'Reports') + ' — $5/month, first month free, free for the rest of this month.</p>';
      }
    } else if (key === 'branding') {
      html = '<h4 style="margin:0 0 6px;">Remove Branding — $5/month</h4>' +
        '<p class="info">Take the "Powered by YENTLY.com" banners off your page — the one under your menu and the one at the bottom — visitors see only your page, nothing about Yently.</p>';
      if (brandingRemoved) {
        html += '<p class="info"><b>The Yently banners are off for this page.</b></p>';
      } else {
        html += '<p class="info">' + add('branding:website', 'Remove Branding') + ' — $5/month, first month free, free for the rest of this month.</p>';
      }
    }
    box.innerHTML = html;
    /* Wire the buttons inside the panel just rendered. */
    if (key === 'clean' && !hasCleanLink) {
      var cleanAdd = $('setup-addons-clean-add');
      if (cleanAdd) cleanAdd.onclick = function () { var t = $('setup-addons-clean-type'); window.location.href = '/?add=' + encodeURIComponent(t ? t.value : 'clean:website') + '&shop=gym&slug=' + encodeURIComponent(SLUG) + '&addon=1'; };
      var cleanHelp = $('setup-addons-clean-help');
      if (cleanHelp) cleanHelp.onclick = function (e) { if (e) e.preventDefault(); openCleanLinkHelp(); };
    }
    if (key === 'reports' && reportsOn) {
      var roBtn = $('setup-addons-reports-open');
      if (roBtn) roBtn.onclick = function () { openReportsModal(); };
    }
    if (key === 'tv' && tvGalleryOn) {
      mountTvGalleryManage();
    }
    if (key === 'chat' && chatOn) {
      var inbox = $('setup-addons-chat-inbox');
      if (inbox) {
        if (window.ShopChat) {
          window.ShopChat.mountInbox(inbox, { ownerType: 'gym', ownerKey: SLUG, creds: { u: ownerCreds.u, p: ownerCreds.p } });
        } else {
          inbox.innerHTML = '<p class="error">Chat could not load. Please reload the page and try again.</p>';
        }
      }
    }
  }
  /* ---------- TV Gallery pictures (Setup) ---------- */
  /* The customer uploads their own pictures from this panel —
     no hand-made upload form, no Storage folder to create by
     hand. Pictures are shrunk to 1600px (TV fullscreen needs
     them big), stored in the product-images bucket under
     store/tv-gallery/, and listed on the shop's tv_gallery row
     (one row per shop: system + slug, pictures + message). The
     gallery page (yently.com/tv-<system>-<slug>) reads that row.
     Saving is owner-gated server-side: tv_gallery_save checks
     the shop login, like get_system_report. At most 7 pictures. */
  var tvGalleryPics = [];
  var tvGalleryMsg = '';
  var tvDeleteArm = -1;
  var tvReplaceIndex = -1;
  function tvGalleryLink() {
    return '/tv-' + ADDONS_SYSTEM + '-' + encodeURIComponent(SLUG);
  }
  function shrinkTvImage(file) {
    try {
      return new Promise(function (resolve) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          URL.revokeObjectURL(url);
          var w0 = img.naturalWidth, h0 = img.naturalHeight;
          if (!w0 || !h0 || Math.max(w0, h0) <= 1600) { resolve(file); return; }
          var scale = 1600 / Math.max(w0, h0);
          var canvas = document.createElement('canvas');
          canvas.width = Math.round(w0 * scale);
          canvas.height = Math.round(h0 * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          var outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          canvas.toBlob(function (blob) {
            if (!blob) { resolve(file); return; }
            var name = outType === 'image/jpeg' ? file.name.replace(/\.[^.]+$/, '') + '.jpg' : file.name;
            resolve(new File([blob], name, { type: outType }));
          }, outType, 0.85);
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
        img.src = url;
      });
    } catch (e) {
      return Promise.resolve(file);
    }
  }
  function uploadTvGalleryPicture(file) {
    return shrinkTvImage(file).then(function (up) {
      var safe = up.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      var path = 'store/tv-gallery/' + SLUG + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + safe;
      return fetch(SUPABASE_URL + '/storage/v1/object/product-images/' + path, {
        method: 'POST',
        headers: { 'Content-Type': up.type || 'application/octet-stream', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
        body: up
      }).then(function (res) {
        if (!res.ok) throw new Error('upload failed (HTTP ' + res.status + ')');
        return { name: path.split('/').pop(), url: SUPABASE_URL + '/storage/v1/object/public/product-images/' + path };
      });
    });
  }
  function tvGallerySave(pics, message) {
    return rpc('tv_gallery_save', { p_system: ADDONS_SYSTEM, p_slug: SLUG, p_u: ownerCreds.u, p_p: ownerCreds.p, p_message: message, p_pics: pics });
  }
  function tvGalleryStatus(text) {
    var el = $('setup-addons-tv-status');
    if (el) el.textContent = text;
  }
  function mountTvGalleryManage() {
    var box = $('setup-addons-tv-manage');
    if (!box) return;
    box.innerHTML = '<p class="hint">Loading your pictures…</p>';
    rpc('tv_gallery_get', { p_owner_type: ADDONS_SYSTEM, p_owner_key: SLUG }).then(function (g) {
      tvGalleryPics = (g && Array.isArray(g.pics)) ? g.pics : [];
      tvGalleryMsg = (g && g.message) || '';
      tvDeleteArm = -1;
      renderTvGalleryManage();
    }).catch(function () {
      box.innerHTML = '<p class="error">Could not load your gallery. Please close this panel and try again.</p>';
    });
  }
  function renderTvGalleryManage() {
    var box = $('setup-addons-tv-manage');
    if (!box) return;
    var h = '';
    if (tvGalleryPics.length === 0) {
      h += '<p class="hint">No pictures in your gallery yet — tap Upload to add some (up to 7).</p>';
    } else {
      h += '<p class="hint">' + tvGalleryPics.length + ' of 7 pictures in your gallery.</p>';
    }
    h += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px;">';
    tvGalleryPics.forEach(function (p, i) {
      h += '<div><img src="' + esc(p.url) + '" alt="" style="width:100%;height:110px;object-fit:cover;border-radius:10px;" />' +
        '<div style="display:flex;gap:4px;margin-top:4px;">' +
        '<button type="button" class="secondary" style="flex:1;padding:6px 4px;font-size:13px;" data-tv-replace="' + i + '">Replace</button>' +
        '<button type="button" class="secondary" style="flex:1;padding:6px 4px;font-size:13px;" data-tv-delete="' + i + '">' + (tvDeleteArm === i ? 'Tap again' : 'Delete') + '</button>' +
        '</div></div>';
    });
    h += '</div>';
    h += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">' +
      '<button type="button" id="setup-addons-tv-upload"' + (tvGalleryPics.length >= 7 ? ' disabled' : '') + '>Upload</button>' +
      '<button type="button" class="secondary" id="setup-addons-tv-view">View gallery</button></div>' +
      '<input type="file" id="setup-addons-tv-file" accept="image/*" multiple style="display:none;" />' +
      '<input type="file" id="setup-addons-tv-replace-file" accept="image/*" style="display:none;" />' +
      '<p class="hint" id="setup-addons-tv-status"></p>' +
      '<div style="margin-top:12px;"><label>Message on the fullscreen (optional)</label>' +
      '<input id="setup-addons-tv-message" placeholder="e.g. SALE — 20% off everything today!" value="' + esc(tvGalleryMsg) + '" maxlength="200" style="font-size:16px;" />' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="secondary" id="setup-addons-tv-save-msg">Save message</button></div>' +
      '<p class="hint">This rolls across the bottom of the fullscreen, like the urgent messages on TV. Leave it empty and nothing shows — just the pictures.</p></div>';
    box.innerHTML = h;
    var upBtn = $('setup-addons-tv-upload');
    if (upBtn) upBtn.onclick = function () { var f = $('setup-addons-tv-file'); if (f) f.click(); };
    var viewBtn = $('setup-addons-tv-view');
    if (viewBtn) viewBtn.onclick = function () { window.open(tvGalleryLink(), '_blank'); };
    var fileInput = $('setup-addons-tv-file');
    if (fileInput) fileInput.onchange = function (e) { tvGalleryUploadPicked(e.target.files, -1); e.target.value = ''; };
    var repInput = $('setup-addons-tv-replace-file');
    if (repInput) repInput.onchange = function (e) { tvGalleryUploadPicked(e.target.files, tvReplaceIndex); e.target.value = ''; };
    var saveBtn = $('setup-addons-tv-save-msg');
    if (saveBtn) saveBtn.onclick = function () {
      var inp = $('setup-addons-tv-message');
      var value = inp ? inp.value : tvGalleryMsg;
      tvGalleryStatus('Saving…');
      tvGallerySave(tvGalleryPics, value).then(function () {
        tvGalleryMsg = value;
        tvGalleryStatus(value ? '✓ Message saved — it rolls across the bottom of the fullscreen.' : '✓ Message cleared — the fullscreen shows just the pictures.');
      }).catch(function (err) { tvGalleryStatus('Could not save the message: ' + (err && err.message ? err.message : 'try again')); });
    };
    box.querySelectorAll('[data-tv-delete]').forEach(function (b) {
      b.onclick = function () {
        var i = Number(b.getAttribute('data-tv-delete'));
        if (tvDeleteArm !== i) { tvDeleteArm = i; renderTvGalleryManage(); tvGalleryStatus('Tap Delete again to remove this picture.'); return; }
        tvDeleteArm = -1;
        var next = tvGalleryPics.slice();
        next.splice(i, 1);
        tvGalleryStatus('Deleting…');
        tvGallerySave(next, tvGalleryMsg).then(function () {
          tvGalleryPics = next;
          renderTvGalleryManage();
          tvGalleryStatus('✓ Picture deleted — its place is free now.');
        }).catch(function (err) { renderTvGalleryManage(); tvGalleryStatus('Could not delete: ' + (err && err.message ? err.message : 'try again')); });
      };
    });
    box.querySelectorAll('[data-tv-replace]').forEach(function (b) {
      b.onclick = function () {
        tvReplaceIndex = Number(b.getAttribute('data-tv-replace'));
        var f = $('setup-addons-tv-replace-file');
        if (f) f.click();
      };
    });
  }
  function tvGalleryUploadPicked(files, replaceIndex) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    if (replaceIndex < 0 && tvGalleryPics.length + list.length > 7) {
      tvGalleryStatus('You can have up to 7 pictures — you have ' + tvGalleryPics.length + ', and you picked ' + list.length + '. Delete some first, or pick fewer.');
      return;
    }
    tvGalleryStatus('Uploading 0 of ' + list.length + '…');
    var done = 0;
    var uploaded = [];
    var chain = Promise.resolve();
    list.forEach(function (file) {
      chain = chain.then(function () {
        return uploadTvGalleryPicture(file).then(function (pic) {
          uploaded.push(pic);
          done += 1;
          tvGalleryStatus('Uploading ' + done + ' of ' + list.length + '…');
        });
      });
    });
    chain.then(function () {
      var next = tvGalleryPics.slice();
      if (replaceIndex >= 0) {
        next[replaceIndex] = uploaded[0];
      } else {
        next = next.concat(uploaded);
      }
      return tvGallerySave(next, tvGalleryMsg).then(function () {
        tvGalleryPics = next;
        tvReplaceIndex = -1;
        renderTvGalleryManage();
        tvGalleryStatus('✓ Uploaded ' + uploaded.length + ' picture' + (uploaded.length === 1 ? '' : 's') + '.');
      });
    }).catch(function (err) {
      tvReplaceIndex = -1;
      renderTvGalleryManage();
      tvGalleryStatus('Upload stopped at ' + done + ' of ' + list.length + ': ' + (err && err.message ? err.message : 'try again'));
    });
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
       Only when the shop already has one — and only once per
       Setup visit. If the Clean Link panel is open when the answer
       lands, it re-renders so the link appears. */
    if (hasCleanLink && !cleanLinkSlug) {
      fetch(SUPABASE_URL + '/rest/v1/clean_links?system=eq.gym&shop_slug=eq.' + encodeURIComponent(SLUG) + '&select=slug', {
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
  var empPass = null; // employee password in memory only, never stored
  var empUnlocked = false; // true once the employee password is entered, or when the gym has none set
  var passLocked = false;
  var bookings = [];
  var members = [];
  var checkins = [];
  var staffTimer = null;
  var currentView = 'classes';
  var planEditId = null; // plan being edited in Setup, null = adding
  var classEditId = null; // class being edited in Setup, null = adding
  var trainerEditId = null; // trainer being edited in Setup, null = adding
  var planDelId = null; // plan id awaiting an in-page delete confirmation
  var classDelId = null; // class id awaiting an in-page delete confirmation
  var trainerDelId = null; // trainer id awaiting an in-page delete confirmation
  var trainerPhoto = ''; // photo URL for the trainer being added/edited in Setup
  var cancelConfirmId = null; // booking id awaiting an in-page cancel confirmation
  var bookingDelId = null; // booking id awaiting an in-page delete confirmation
  var clearBookingsConfirm = false; // true while the clear-all-bookings confirmation is showing
  var checkinDelId = null; // check-in id awaiting an in-page delete confirmation
  var clearCheckinsConfirm = false; // true while the clear-all-check-ins confirmation is showing
  var removeConfirmId = null; // member id awaiting an in-page remove confirmation
  var bookingsErr = ''; // last bookings error, shown inline above the list
  var membersErr = ''; // last members error, shown inline above the list
  var memberEditId = null; // member id being edited in the Members tab, null = none
  var membersQuery = ''; // Members search text, kept across the 5s re-renders
  var membersStatusFilter = ''; // Members status filter: '' = all, 'active', 'pending'
  var bookingsQuery = ''; // Bookings search text, kept across the 5s re-renders
  var bookingsStatusFilter = ''; // Bookings status filter: '' = all, else a status
  var joinPresetPlan = null; // plan id picked with Add on the Classes tab, pre-selected in Join
  var bookPresetClass = null; // class id picked with Add on the Classes tab, pre-selected in Book
  var classCounts = null; // { classId: pending+confirmed bookings } from list_gym_class_counts; null = not loaded yet (spots unknown, server still guards)
  var classCountsLoading = false; // one counts fetch at a time
  var scanner = null; // running Html5Qrcode scanner, if any
  var lastScanCode = ''; // last scanned member number (repeats within 2s are ignored)
  var lastScanAt = 0;
  var scanOverlay = null; // fixed overlay holding the camera view

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* Amounts use thousands separators: $1,500, not $1500.00. Whole
     amounts stay plain ($45); amounts with cents show two decimals. */
  function money(n) {
    var v = Number(n || 0);
    return '$' + v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
  }
  function fmtDT(iso) {
    var d = new Date(iso);
    var p = function (n) { return ('0' + n).slice(-2); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function refOf(id) {
    return 'GY-' + String(id).padStart(6, '0');
  }
  function newId(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }
  /* System kill switch (Admin menu 4 -> Systems On/Off): when Yently
     switches this system off, visitors see it as unavailable while
     Setup stays reachable. Fails open -- any error, missing row, or
     missing RPC means the system stays on. */
  var systemOff = false;
  var shopOff = false;
  var SYSTEM_OFF_NOTICE = '<p class="error">This system is currently unavailable. Yently has switched it off for now — please check back later, or contact Yently if you need help.</p>';
  var SYSTEM_OFF_SETUP_NOTICE = '<p class="error">This system is currently switched off in Yently Admin — visitors see it as unavailable. Your data is still here.</p>';
  var SHOP_OFF_NOTICE = '<div class="error">This shop is currently unavailable. Yently has switched it off for now — please check back later, or contact Yently if you need help.</div>';
  var SHOP_OFF_SETUP_NOTICE = '<p class="error">This shop is currently switched off in Yently Admin — visitors see it as unavailable. Your data is still here.</p>';
  /* Per-shop switch (Admin → menu 4 → Shops On/Off): true when this
     shop alone is switched off. Same fail-open shape as
     checkSystemOff — an RPC error or a missing row means On. */
  function checkShopOff() {
    try {
      if (typeof rpc !== 'function' || !SLUG) return Promise.resolve(false);
      return rpc('shop_is_visible', { p_system: 'gym', p_slug: SLUG }).then(function (v) {
        return v === false;
      }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  function checkSystemOff() {
    try {
      if (typeof rpc !== 'function') return Promise.resolve(false);
      return rpc('list_system_switches', {}).then(function (rows) {
        try {
          var list = Array.isArray(rows) ? rows : [];
          for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].system === 'gym' && list[i].visible === false) return true;
          }
        } catch (e) {}
        return false;
      }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  function rpc(name, body) {
    return fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
      body: JSON.stringify(body)
    }).then(function (res) {
      /* Some calls (save/upload) return no body at all — read text first
         and only parse when there is something to parse, so an empty
         success reply is not mistaken for a failure. */
      return res.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!res.ok) throw new Error((j && j.message) || 'request failed');
        return j;
      });
    });
  }
  /* Best-effort owner email, same shape as the other folder pages: the
     table differs per call (booking, new member, draft approval). */
  /* ---------- Private demo copies (2026-12-26) ----------
     Master demo: banner + "Get your own private copy" button.
     A copy: banner with hours left; notifyEmail is skipped.
     Expired copy: banner says so (cleanup deletes it lazily). */
  var DEMO_SYSTEM = 'gym';
  var DEMO_MASTER_SLUG = 'demo-gym';
  var DEMO_PARAM = 's';
  var demoCopyInfo = null;
  function demoHoursLeft(expiresAt) {
    var ms = new Date(expiresAt).getTime() - Date.now();
    return Math.max(0, Math.ceil(ms / 3600000));
  }
  function demoBanner(html) {
    var old = document.getElementById('demo-copy-banner');
    if (old) old.remove();
    var div = document.createElement('div');
    div.id = 'demo-copy-banner';
    div.style.cssText = 'background:#161d44;color:#fff;padding:12px 16px;text-align:center;font-size:14px;line-height:1.5;';
    div.innerHTML = html;
    var header = document.getElementById('site-header');
    if (header && header.parentNode) header.parentNode.insertBefore(div, header.nextSibling);
    else document.body.insertBefore(div, document.body.firstChild);
    return div;
  }
  function initDemoCopy() {
    if (SLUG === DEMO_MASTER_SLUG) {
      demoCopyInfo = { master: true }; /* no emails from the master demo either */
      var div = demoBanner('<b>This is the Yently Gym demo.</b> ' +
        'Get your own private copy to change anything you like — ' +
        'it deletes itself in 48 hours and nobody else sees it. ' +
        '<button id="demo-copy-btn" style="margin-left:8px;background:#f5b301;color:#161d44;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer;">Get your own private copy</button>' +
        '<div id="demo-copy-result" style="margin-top:8px;"></div>');
      var btn = document.getElementById('demo-copy-btn');
      btn.addEventListener('click', function () {
        btn.disabled = true;
        btn.textContent = 'Creating your copy…';
        rpc('create_demo_copy', { p_system: DEMO_SYSTEM }).then(function (res) {
          var link = location.origin + location.pathname + '?' + DEMO_PARAM + '=' + encodeURIComponent(res.slug);
          document.getElementById('demo-copy-result').innerHTML =
            'Your private demo is ready (deletes itself in 48 hours):<br>' +
            '<a href="' + link + '" style="color:#f5b301;font-weight:700;">' + link + '</a><br>' +
            'Setup login: <b>' + esc(res.username) + '</b> / <b>' + esc(res.password) + '</b>' +
            ' &nbsp;·&nbsp; Employee password: <b>' + esc(res.employee_password) + '</b><br>' +
            'Save these — they are shown only once.';
          btn.textContent = 'Copy created';
        }).catch(function (e) {
          btn.disabled = false;
          btn.textContent = 'Get your own private copy';
          document.getElementById('demo-copy-result').textContent = 'Error: ' + e.message;
        });
      });
      return;
    }
    rpc('demo_copy_info', { p_system: DEMO_SYSTEM, p_slug: SLUG }).then(function (info) {
      if (!info) return;
      demoCopyInfo = info;
      if (info.expired) {
        demoBanner('<b>This private demo has expired.</b> Ask Yently for a fresh copy to keep playing.');
      } else {
        demoBanner('<b>Your private demo</b> — it deletes itself in about ' +
          demoHoursLeft(info.expires_at) + ' hours. Nothing you change affects anyone else.');
      }
    }).catch(function () {});
  }
  function notifyEmail(subject, table, record) {
    if (demoCopyInfo) return; /* private demo: no emails */
    try {
      fetch(SUPABASE_URL + '/functions/v1/send-notification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
        body: JSON.stringify({ subject: subject, table: table, record: record })
      }).catch(function () {});
    } catch (e) {}
  }
  /* ---------- "?" help popups (request forms) ---------- */
  /* Same pattern as the Direct Upload form on the main site: a "?"
     next to a field label opens a short explanation under it. Tap
     again — or anywhere else on the page — to close it. The popups
     anchor to the field label, so they can never run past the page
     edge and zoom the page on a phone. */
  var HELP_TEXT = {
    name: 'Your own name — the person joining or booking. The gym uses it to know who you are.',
    phone: 'Your phone number, so the gym can reach you about your membership or booking. Digits only is fine — spaces or dashes do no harm.',
    email: 'Your email address — optional. The gym can send your booking or membership details here.',
    plan: 'Pick the membership plan that fits you. The gym confirms your membership after you join.',
    cls: 'Pick the class you want to attend. Each class shows how many spots are left; a full class cannot be picked.',
    memberRef: 'Your member number (given when you joined) or your full name, exactly as you joined with.',
    note: 'Anything the gym should know — an injury, a first visit, or a question about the class.'
  };
  function helpHtml(key) {
    return '<span class="help"><button type="button" class="help-btn" data-help-btn aria-label="Help">?</button><span class="help-pop" hidden>' + esc(HELP_TEXT[key] || '') + '</span></span>';
  }
  function wireHelp(root) {
    root.querySelectorAll('[data-help-btn]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var pop = b.parentNode.querySelector('.help-pop');
        if (!pop) return;
        var wasHidden = pop.hidden;
        root.querySelectorAll('.help-pop').forEach(function (p) { p.hidden = true; });
        pop.hidden = !wasHidden;
      });
    });
  }
  document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('.help')) return;
    document.querySelectorAll('.help-pop').forEach(function (p) { p.hidden = true; });
  });
  /* ---------- Icon picture (one small square image) ---------- */
  /* The icon lives in the draft/live data as `icon` — a public URL or ''.
     It is uploaded to the product-images bucket, shrunk to 200px on its
     long edge first (same rules as the shop picture uploads: JPEG 0.8,
     PNGs stay PNG, small pictures untouched, any failure falls back to
     the original file). Same pattern as the other folder pages. */
  function shrinkIconImage(file) {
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
  function uploadIconImage(file) {
    return shrinkIconImage(file).then(function (up) {
      var safe = up.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      var path = 'store/icons/' + SLUG + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + safe;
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
  /* Show the live icon in the name strip below the header, next to
     the shop logo — only when there is one. Created once and re-used,
     so repeated header renders never duplicate it, and removing the
     icon restores the strip exactly as it was. The icon anchors to
     the shop-head strip directly and sits before the name, after the
     logo when a logo is shown. */
  function renderHeaderIcon(url) {
    var head = document.querySelector('.shop-head');
    if (!head) return;
    var img = head.querySelector('img.site-icon');
    if (!url) {
      if (img) img.remove();
      return;
    }
    if (!img) {
      img = document.createElement('img');
      img.className = 'site-icon';
      img.alt = '';
      /* Beside the logo, before the name: after the logo img when one
         exists, otherwise first in the strip. */
      var text = head.querySelector('.shop-head-text');
      if (text) head.insertBefore(img, text);
      else head.appendChild(img);
    }
    if (img.getAttribute('src') !== url) img.setAttribute('src', url);
  }
  /* Wire the icon field in Setup: picking a picture uploads it at once
     and stores the URL on the draft; Remove clears it. The draft is
     only persisted when the owner saves it, like every other field. */
  function wireIconField() {
    var iconFile = $('setup-icon-file');
    if (iconFile) iconFile.addEventListener('change', function () {
      var f = iconFile.files && iconFile.files[0];
      if (!f) return;
      var out = $('setup-icon-out');
      if (out) out.textContent = 'Uploading icon…';
      uploadIconImage(f).then(function (url) {
        draft.icon = url;
        var prev = $('setup-icon-preview');
        if (prev) { prev.src = url; prev.hidden = false; }
        if (out) out.textContent = 'Icon uploaded — save the draft to keep it.';
        iconFile.value = '';
      }).catch(function (err) {
        if (out) out.textContent = 'Could not upload the icon: ' + (err && err.message ? err.message : 'please try again.');
        iconFile.value = '';
      });
    });
    var iconRemove = $('setup-icon-remove');
    if (iconRemove) iconRemove.addEventListener('click', function () {
      draft.icon = '';
      var prev = $('setup-icon-preview');
      if (prev) { prev.src = ''; prev.hidden = true; }
      var out = $('setup-icon-out');
      if (out) out.textContent = 'Icon removed — save the draft to keep it removed.';
      var file = $('setup-icon-file');
      if (file) file.value = '';
    });
  }
  /* ---------- Trainer picture (one picture per trainer) ---------- */
  /* Same shrink + upload rules as the icon (800px long edge, JPEG 0.8,
     PNGs stay PNG, small pictures untouched, failure falls back to the
     original file). Stored under store/gym/ in the product-images
     bucket, which is publicly readable. */
  function shrinkImage(file, maxEdge, quality) {
    maxEdge = maxEdge || 1600;
    quality = quality || 0.85;
    try {
      return new Promise(function (resolve) {
        var url = URL.createObjectURL(file);
        var image = new Image();
        image.onload = function () {
          URL.revokeObjectURL(url);
          var w0 = image.naturalWidth, h0 = image.naturalHeight;
          if (!w0 || !h0 || Math.max(w0, h0) <= maxEdge) { resolve(file); return; }
          var scale = maxEdge / Math.max(w0, h0);
          var canvas = document.createElement('canvas');
          canvas.width = Math.round(w0 * scale);
          canvas.height = Math.round(h0 * scale);
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          var outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          canvas.toBlob(function (blob) {
            if (!blob) { resolve(file); return; }
            var name = outType === 'image/jpeg' ? file.name.replace(/\.[^.]+$/, '') + '.jpg' : file.name;
            resolve(new File([blob], name, { type: outType }));
          }, outType, quality);
        };
        image.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
        image.src = url;
      }).catch(function () { return file; });
    } catch (e) {
      return Promise.resolve(file);
    }
  }
  function uploadGymPicture(file) {
    return shrinkImage(file, 800, 0.8).then(function (up) {
      var safe = up.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      var path = 'store/gym/' + SLUG + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + safe;
      return fetch(SUPABASE_URL + '/storage/v1/object/product-images/' + path, {
        method: 'POST',
        headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
        body: up
      }).then(function (res) {
        if (!res.ok) throw new Error('Picture upload failed');
        return SUPABASE_URL + '/storage/v1/object/public/product-images/' + path;
      });
    });
  }
  var DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  function planById(id) {
    return (gym && gym.plans || []).filter(function (p) { return String(p.id) === String(id); })[0] || null;
  }
  function draftPlanById(id) {
    return (draft && draft.plans || []).filter(function (p) { return String(p.id) === String(id); })[0] || null;
  }
  function classById(id) {
    return (gym && gym.classes || []).filter(function (c) { return String(c.id) === String(id); })[0] || null;
  }
  function draftClassById(id) {
    return (draft && draft.classes || []).filter(function (c) { return String(c.id) === String(id); })[0] || null;
  }
  function draftTrainerById(id) {
    return (draft && draft.trainers || []).filter(function (t) { return String(t.id) === String(id); })[0] || null;
  }
  function trainerById(id, list) {
    return (list || (gym && gym.trainers) || []).filter(function (t) { return String(t.id) === String(id); })[0] || null;
  }
  /* A class links to its trainer by trainer_id; the name is resolved at
     render time, so renaming a trainer updates every class card and the
     Book dropdown at once. The stored trainer string is the fallback
     for legacy rows and for classes whose trainer was deleted. */
  function trainerName(c, list) {
    if (c && c.trainer_id) {
      var t = trainerById(c.trainer_id, list);
      if (t) return t.name;
    }
    return (c && c.trainer) || '';
  }
  /* Ordering is unlocked when the gym has no employee password, or once
     it has been entered (shared with the Members/Bookings gates). */
  function addUnlocked() {
    return !passLocked || empUnlocked;
  }
  function planName(id) {
    var p = planById(id);
    return p ? p.name : String(id || '');
  }
  function sortedClasses(list) {
    var arr = (list || []).slice();
    arr.sort(function (a, b) {
      var da = DAYS.indexOf(a.day), db = DAYS.indexOf(b.day);
      if (da !== db) return da - db;
      return String(a.time || '').localeCompare(String(b.time || ''));
    });
    return arr;
  }
  function loadGym() {
    return rpc('get_gym_live', { p_slug: SLUG }).then(function (d) {
      gym = d;
      setHeader();
      return d;
    });
  }

  /* ---------- views ---------- */
  function show(view) {
    currentView = view;
    if (view !== 'setup') stopShopChat();
    ['classes', 'join', 'book', 'checkin', 'members', 'bookings', 'setup'].forEach(function (v) {
      var el = $('view-' + v);
      if (el) el.hidden = v !== view;
    });
    var tabs = document.querySelectorAll('#tabs button');
    tabs.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === view); });
    if (staffTimer) { clearInterval(staffTimer); staffTimer = null; }
    if (view === 'classes') { renderClasses(); refetchThen(renderClasses); }
    if (view === 'join') { renderJoin(); refetchThen(renderJoin); }
    if (view === 'book') { renderBook(); refetchThen(renderBook); }
    if (view === 'checkin') { renderCheckin(); refetchThen(renderCheckin); }
    if (view === 'members') { renderMembers(); staffTimer = setInterval(function () { if (currentView === 'members' && empUnlocked && !memberEditId) loadMembers(true); }, 5000); }
    if (view === 'bookings') { renderBookings(); staffTimer = setInterval(function () { if (currentView === 'bookings' && empUnlocked) loadBookings(true); }, 5000); }
    if (view === 'setup') renderSetup();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { show(b.getAttribute('data-view')); });
  });
  $('to-top').addEventListener('click', function () { window.scrollTo(0, 0); });

  function setHeader() {
    $('site-name').textContent = gym ? gym.name : 'Gym';
    renderHeaderIcon(gym && gym.icon ? gym.icon : '');
    $('site-about').innerHTML = gym
      ? [esc(gym.address), esc(gym.phone)].filter(Boolean).join('<br>')
      : '';
    $('site-footer').innerHTML = gym
      ? [esc(gym.address), esc(gym.phone)].filter(Boolean).join('<br>') + '<br>' + YENTLY_BADGE_HTML
      : YENTLY_BADGE_HTML;
    showYentlyBadgeTop();
    hideYentlyBadgeIfRemoved();
    document.title = (gym ? gym.name : 'Gym') + ' — Gym';
  }

  /* Refetch the live gym document after the first render, so an
     approved Setup change (a new plan, a renamed trainer) shows
     without a page reload. Forms are only re-rendered when the data
     actually changed, so typing already in progress is never wiped. */
  function refetchThen(render) {
    if (!gym) return;
    var before = JSON.stringify({ p: gym.plans, c: gym.classes, t: gym.trainers });
    loadGym().then(function () {
      var after = JSON.stringify({ p: gym.plans, c: gym.classes, t: gym.trainers });
      if (before !== after) render();
    }, function () {});
  }

  /* ---------- Classes (public: gym info, plans, schedule, trainers) ---------- */
  function classPriceLabel(c) {
    var p = Number(c.price || 0);
    return p > 0 ? money(p) + ' per class' : 'Included in membership';
  }
  /* Spots left for a class, from the public counts (pending +
     confirmed bookings). Classes repeat on their day/time with no
     date, so a booking holds its spot until staff mark it done or
     cancelled. Returns null for an unlimited class (no capacity,
     or capacity 0 — Setup requires 1+, so that is legacy data
     only) and undefined while the counts have not loaded yet, so
     the page never shows a made-up number. The server recounts
     under a lock when a booking is sent, so this is display only. */
  function classCapacity(c) {
    var raw = c && c.capacity;
    if (typeof raw !== 'number' && typeof raw !== 'string') return null;
    var cap = Number(raw);
    /* Whole numbers only, matching the server: anything else is
       unlimited there, so it must not show spots here either. */
    return (isFinite(cap) && cap > 0 && Math.floor(cap) === cap) ? cap : null;
  }
  function spotsLeft(c) {
    var cap = classCapacity(c);
    if (cap === null) return null;
    if (!classCounts) return undefined;
    return Math.max(0, cap - (classCounts[String(c.id)] || 0));
  }
  function spotsLabel(c) {
    var left = spotsLeft(c);
    if (left === null || left === undefined) return '';
    if (left === 0) return 'Full';
    return left + (left === 1 ? ' spot left' : ' spots left');
  }
  /* Fetch the counts, then patch the spots already on screen in
     place (class cards, Add buttons, Book dropdown, availability
     line) instead of re-rendering, so typing in a form is never
     wiped. Any failure leaves the counts unknown and the page as
     it was — the server guard still applies at booking time. */
  function loadClassCounts() {
    if (classCountsLoading || !SLUG) return;
    classCountsLoading = true;
    rpc('list_gym_class_counts', { p_slug: SLUG }).then(function (rows) {
      var map = {};
      (rows || []).forEach(function (r) {
        if (r && r.class_id != null) map[String(r.class_id)] = Number(r.count) || 0;
      });
      classCounts = map;
      updateSpotsDom();
    }).catch(function () {}).then(function () { classCountsLoading = false; });
  }
  function updateSpotsDom() {
    document.querySelectorAll('[data-spots-for]').forEach(function (el) {
      var c = classById(el.getAttribute('data-spots-for'));
      el.textContent = c ? spotsLabel(c) : '';
    });
    document.querySelectorAll('[data-add-class]').forEach(function (b) {
      var c = classById(b.getAttribute('data-add-class'));
      b.disabled = !!c && spotsLeft(c) === 0;
    });
    var sel = $('b-class');
    if (sel) {
      Array.prototype.forEach.call(sel.options, function (opt) {
        var c = opt.value ? classById(opt.value) : null;
        if (!c) return;
        var label = spotsLabel(c);
        opt.textContent = (opt.getAttribute('data-label') || opt.textContent) + (label ? ' — ' + label : '');
        opt.disabled = spotsLeft(c) === 0;
      });
    }
    updateBookAvail();
  }
  /* The line under the Book class dropdown. */
  function updateBookAvail() {
    var line = $('b-avail');
    var sel = $('b-class');
    if (!line || !sel) return;
    var c = sel.value ? classById(sel.value) : null;
    var left = c ? spotsLeft(c) : undefined;
    if (!c || left === null || left === undefined) { line.textContent = ''; return; }
    line.textContent = left === 0
      ? 'This class is full — please pick another class.'
      : left + (left === 1 ? ' spot left' : ' spots left') + ' for this class.';
  }
  function classCardHtml(c) {
    var tr = trainerName(c);
    return '<div class="item-card class-card">' +
      '<h3>' + esc(c.name) + '</h3>' +
      '<span class="cat">' + esc(c.day || '') + ' · ' + esc(c.time || '') + '</span>' +
      (tr ? '<span class="info">Trainer: ' + esc(tr) + '</span>' : '') +
      '<span class="info">Capacity ' + esc(c.capacity != null ? c.capacity : '—') + '</span>' +
      (classCapacity(c) !== null ? '<span class="info" data-spots-for="' + esc(c.id) + '">' + esc(spotsLabel(c)) + '</span>' : '') +
      '<span class="price">' + esc(classPriceLabel(c)) + '</span>' +
      (c.description ? '<p class="info">' + esc(c.description) + '</p>' : '') +
      (addUnlocked() ? '<div class="row class-actions"><button class="small" data-add-class="' + esc(c.id) + '"' + (spotsLeft(c) === 0 ? ' disabled' : '') + '>Add</button></div>' : '') +
      '</div>';
  }
  function renderClasses() {
    var el = $('view-classes');
    if (!gym) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    var h = '<h2>' + esc(gym.name) + '</h2>';
    if (gym.about) h += '<p class="info">' + esc(gym.about) + '</p>';
    if (gym.address || gym.phone || gym.hours || gym.email) {
      h += '<div class="card info">';
      if (gym.address) h += '<p>📍 ' + esc(gym.address) + '</p>';
      if (gym.phone) h += '<p>📞 ' + esc(gym.phone) + '</p>';
      if (gym.hours) h += '<p>🕐 ' + esc(gym.hours) + '</p>';
      if (gym.email) h += '<p>✉️ ' + esc(gym.email) + '</p>';
      h += '</div>';
    }
    var plans = gym.plans || [];
    if (plans.length) {
      h += '<div class="gym-sec gym-plans"><h3 class="sec-title">Membership plans</h3><div class="item-grid">';
      plans.forEach(function (p) {
        h += '<div class="item-card plan-card"><h3>' + esc(p.name) + '</h3>' +
          '<span class="price">' + money(p.price) + '</span>' +
          (p.duration ? '<span class="cat">' + esc(p.duration) + '</span>' : '') +
          (p.description ? '<p class="info">' + esc(p.description) + '</p>' : '') +
          (addUnlocked() ? '<div class="row plan-actions"><button class="small" data-add-plan="' + esc(p.id) + '">Add</button></div>' : '') +
          '</div>';
      });
      h += '</div></div>';
    }
    var classes = sortedClasses(gym.classes || []);
    if (classes.length) {
      h += '<div class="gym-sec gym-schedule"><h3 class="sec-title">Class schedule</h3>';
      var days = [];
      var byDay = {};
      classes.forEach(function (c) {
        var d = c.day || 'Any day';
        if (!byDay[d]) { byDay[d] = []; days.push(d); }
        byDay[d].push(c);
      });
      days.forEach(function (d) {
        h += '<h3 class="day-head">' + esc(d) + '</h3><div class="item-grid">';
        byDay[d].forEach(function (c) { h += classCardHtml(c); });
        h += '</div>';
      });
      h += '</div>';
    } else {
      h += '<div class="card"><p class="info">No classes scheduled yet — the owner adds classes in Setup.</p></div>';
    }
    var trainers = gym.trainers || [];
    if (trainers.length) {
      h += '<div class="gym-sec gym-trainers"><h3 class="sec-title">Trainers</h3><div class="item-grid">';
      trainers.forEach(function (t) {
        h += '<div class="item-card trainer-card">' +
          (t.photo ? '<img class="trainer-photo" src="' + esc(t.photo) + '" alt="' + esc(t.name) + '">' : '') +
          '<h3>' + esc(t.name) + '</h3>' +
          (t.specialty ? '<span class="cat">' + esc(t.specialty) + '</span>' : '') +
          (t.phone ? '<span class="info">📞 ' + esc(t.phone) + '</span>' : '') +
          (t.bio ? '<p class="info">' + esc(t.bio) + '</p>' : '') +
          '</div>';
      });
      h += '</div></div>';
    }
    h += '<div class="card"><p class="info">Want to join? Pick a plan on the <b>Join</b> tab, or book a single class from the <b>Book a class</b> tab. You pay at the gym — nothing is charged online.' + (addUnlocked() ? ' Tap <b>Add</b> on any plan or class to jump straight to the form with it picked.' : '') + '</p></div>';
    /* Ordering (the Add buttons above) needs the employee password when
       the gym has one set — the same password that opens Members and
       Bookings. One unlock opens everything for this visit. */
    if (passLocked && !empUnlocked) {
      h += '<div class="card"><h3>Order</h3><p class="info">Enter the employee password to add a plan or book a class.</p>' +
        '<label>Employee password</label><input id="order-pass" type="password" autocomplete="current-password">' +
        '<div class="row"><button id="order-go">Order</button></div>' +
        '<p class="error" id="order-err" hidden></p></div>';
    } else if (passLocked) {
      h += '<div class="card"><p class="info">✓ Ordering is unlocked — tap Add on a plan to join with it, or Add on a class to book it.</p></div>';
    }
    el.innerHTML = h;
    el.querySelectorAll('[data-add-plan]').forEach(function (b) {
      b.addEventListener('click', function () {
        joinPresetPlan = b.getAttribute('data-add-plan');
        show('join'); // renderJoin pre-selects the plan and clears the preset
      });
    });
    el.querySelectorAll('[data-add-class]').forEach(function (b) {
      b.addEventListener('click', function () {
        bookPresetClass = b.getAttribute('data-add-class');
        show('book'); // renderBook pre-selects the class and clears the preset
      });
    });
    var orderGo = $('order-go');
    if (orderGo) orderGo.addEventListener('click', function () {
      var pw = $('order-pass').value;
      rpc('check_gym_employee_pass', { p_slug: SLUG, p_password: pw }).then(function (ok) {
        if (!ok) {
          var e = $('order-err');
          e.hidden = false;
          e.textContent = 'Wrong employee password.';
          return;
        }
        empPass = pw;
        empUnlocked = true;
        renderClasses();
      }).catch(function (err) {
        var e2 = $('order-err');
        e2.hidden = false;
        e2.textContent = 'Error: ' + err.message;
      });
    });
    loadClassCounts();
  }

  /* ---------- Join (public form) ---------- */
  function renderJoin() {
    var el = $('view-join');
    if (!gym) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    if (passLocked && !empUnlocked) { empGate(el, 'Join', renderJoin); return; }
    var plans = gym.plans || [];
    var h = '<h2>Join — ' + esc(gym.name) + '</h2><div class="card direct-help">' +
      '<span class="field-label">Your name ' + helpHtml('name') + '</span><input id="j-name" type="text" placeholder="Full name">' +
      '<span class="field-label">Phone ' + helpHtml('phone') + '</span><input id="j-phone" type="tel" placeholder="Phone number">' +
      '<span class="field-label">Email (optional) ' + helpHtml('email') + '</span><input id="j-email" type="email" placeholder="Email address">' +
      '<span class="field-label">Membership plan ' + helpHtml('plan') + '</span><select id="j-plan">';
    if (!plans.length) h += '<option value="">No plans yet</option>';
    plans.forEach(function (p) {
      h += '<option value="' + esc(p.id) + '">' + esc(p.name) + ' — ' + money(p.price) + (p.duration ? ' / ' + esc(p.duration) : '') + '</option>';
    });
    h += '</select>' +
      '<div class="row"><button id="j-go">Join the gym</button><button id="j-clear" class="secondary">Clear</button></div>' +
      '<p class="error" id="j-err" hidden></p>' +
      '<div id="j-out" style="margin-top:12px"></div></div>';
    el.innerHTML = h;
    wireHelp(el);
    if (joinPresetPlan) {
      var preset = $('j-plan');
      if (preset) preset.value = joinPresetPlan;
      joinPresetPlan = null;
    }
    $('j-clear').addEventListener('click', function () {
      $('j-name').value = '';
      $('j-phone').value = '';
      $('j-email').value = '';
      var sel = $('j-plan');
      if (sel) sel.selectedIndex = 0;
      $('j-err').hidden = true;
      $('j-out').innerHTML = '';
    });
    $('j-go').addEventListener('click', function () {
      var err = $('j-err');
      var out = $('j-out');
      var name = $('j-name').value.trim();
      var phone = $('j-phone').value.trim();
      var email = $('j-email').value.trim();
      var plan = $('j-plan').value;
      if (!name) { err.hidden = false; err.textContent = 'Your name is required.'; return; }
      if (!phone) { err.hidden = false; err.textContent = 'Your phone number is required.'; return; }
      if (!plan) { err.hidden = false; err.textContent = 'Pick a membership plan.'; return; }
      err.hidden = true;
      rpc('join_gym', { p_slug: SLUG, p_name: name, p_phone: phone, p_email: email, p_plan: plan }).then(function (res) {
        var memberId = (res && typeof res === 'object') ? (res.id != null ? res.id : res.member_id) : res;
        var planObj = planById(plan);
        out.innerHTML = '<div class="note"><p><b>✓ Welcome to ' + esc(gym.name) + '!</b></p>' +
          '<p>Your member number is <b>' + esc(memberId) + '</b> — keep it for check-in.</p>' +
          '<p>' + esc(name) + ' · ' + esc(planObj ? planObj.name : plan) + '</p>' +
          '<p>The gym will confirm your membership — show your member number at the front desk on your first visit.</p></div>';
        notifyEmail('New gym member: ' + name, 'gym_shops', { slug: SLUG, name: name, phone: phone, email: email, plan: plan, member_id: memberId });
      }).catch(function (e) {
        err.hidden = false;
        err.textContent = 'Error: ' + e.message;
      });
    });
  }

  /* ---------- Book a class (public form + receipt) ---------- */
  function renderBook() {
    var el = $('view-book');
    if (!gym) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    if (passLocked && !empUnlocked) { empGate(el, 'Book a class', renderBook); return; }
    var classes = sortedClasses(gym.classes || []);
    var h = '<h2>Book a class — ' + esc(gym.name) + '</h2><div class="card direct-help">' +
      '<span class="field-label">Class ' + helpHtml('cls') + '</span><select id="b-class">';
    if (!classes.length) h += '<option value="">No classes yet</option>';
    else h += '<option value="">Choose a class</option>';
    classes.forEach(function (c) {
      var base = c.name + ' — ' + (c.day || '') + ' ' + (c.time || '') + (trainerName(c) ? ' with ' + trainerName(c) : '') + ' — ' + classPriceLabel(c);
      var label = spotsLabel(c);
      h += '<option value="' + esc(c.id) + '" data-label="' + esc(base) + '"' + (spotsLeft(c) === 0 ? ' disabled' : '') + '>' + esc(base) + (label ? ' — ' + esc(label) : '') + '</option>';
    });
    h += '</select><p class="info" id="b-avail"></p>' +
      '<span class="field-label">Your name ' + helpHtml('name') + '</span><input id="b-name" type="text" placeholder="Full name">' +
      '<span class="field-label">Phone ' + helpHtml('phone') + '</span><input id="b-phone" type="tel" placeholder="Phone number">' +
      '<span class="field-label">Email (optional) ' + helpHtml('email') + '</span><input id="b-email" type="email" placeholder="Email address">' +
      '<span class="field-label">Note (optional) ' + helpHtml('note') + '</span><textarea id="b-note" placeholder="Anything the gym should know…"></textarea>' +
      '<div class="row"><button id="b-go">Book this class</button><button id="b-clear" class="secondary">Clear</button></div>' +
      '<p class="error" id="b-err" hidden></p>' +
      '<div id="b-out" style="margin-top:12px"></div></div>';
    el.innerHTML = h;
    wireHelp(el);
    if (bookPresetClass) {
      var preset = $('b-class');
      var presetClass = classById(bookPresetClass);
      /* Never pre-select a class already known to be full — its
         option is disabled; leave "Choose a class" showing. */
      if (preset && (!presetClass || spotsLeft(presetClass) !== 0)) preset.value = bookPresetClass;
      bookPresetClass = null;
    }
    $('b-class').addEventListener('change', updateBookAvail);
    updateBookAvail();
    loadClassCounts();
    $('b-clear').addEventListener('click', function () {
      var sel = $('b-class');
      if (sel) sel.selectedIndex = 0;
      updateBookAvail();
      $('b-name').value = '';
      $('b-phone').value = '';
      $('b-email').value = '';
      $('b-note').value = '';
      $('b-err').hidden = true;
      $('b-out').innerHTML = '';
    });
    $('b-go').addEventListener('click', function () {
      var err = $('b-err');
      var out = $('b-out');
      var classId = $('b-class').value;
      var name = $('b-name').value.trim();
      var phone = $('b-phone').value.trim();
      var email = $('b-email').value.trim();
      var note = $('b-note').value.trim();
      if (!classId) { err.hidden = false; err.textContent = 'Pick a class first.'; return; }
      if (!name) { err.hidden = false; err.textContent = 'Your name is required.'; return; }
      if (!phone) { err.hidden = false; err.textContent = 'Your phone number is required.'; return; }
      err.hidden = true;
      var c = classById(classId);
      rpc('place_gym_booking', { p_slug: SLUG, p_member_name: name, p_phone: phone, p_email: email, p_class_id: classId, p_note: note }).then(function (res) {
        var id = (res && typeof res === 'object') ? (res.id != null ? res.id : res.booking_id) : res;
        var ref = refOf(id);
        var total = c ? Number(c.price || 0) : 0;
        out.innerHTML = '<div class="note"><p><b>✓ Class booked — ' + esc(ref) + '</b></p>' +
          '<p>' + esc(c ? c.name : 'Class') + (c ? ' · ' + esc(c.day || '') + ' ' + esc(c.time || '') : '') + '<br>Total: <b>' + money(total) + '</b></p>' +
          '<p>' + esc(name) + ' · ' + esc(phone) + '</p>' +
          '<p>Pay at the gym — show your name and booking number when you arrive.</p></div>';
        notifyEmail('Gym booking ' + ref + ': ' + name, 'gym_bookings', { slug: SLUG, name: name, phone: phone, email: email, class_id: classId, class_name: c ? c.name : '', day: c ? c.day : '', time: c ? c.time : '', total: total, note: note });
        loadClassCounts();
      }).catch(function (e) {
        err.hidden = false;
        err.textContent = 'Error: ' + e.message;
        /* e.g. the class filled since the page loaded — refresh
           the spots so the dropdown and line agree with the server. */
        loadClassCounts();
      });
    });
  }

  /* ---------- Check-in (employee password form) ---------- */
  function renderCheckin() {
    var el = $('view-checkin');
    if (!gym) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    if (passLocked && !empUnlocked) { empGate(el, 'Check-in', renderCheckin); return; }
    var h = '<h2>Check-in — ' + esc(gym.name) + '</h2><div class="card direct-help">' +
      '<p class="info">Enter your member number or your full name to check in.</p>' +
      '<span class="field-label">Member number or name ' + helpHtml('memberRef') + '</span><input id="ci-ref" type="text" placeholder="e.g. m-20261114120000 or Alex" autocomplete="off">' +
      '<div id="ci-suggest"></div>' +
      '<div class="row"><button id="ci-go">Check in</button><button id="ci-scan" class="secondary">📷 Scan member card</button></div>' +
      '<p class="error" id="ci-err" hidden></p>' +
      '<div id="ci-out" style="margin-top:12px"></div></div>';
    el.innerHTML = h;
    wireHelp(el);
    /* Live member search: as you type, members matching the name or
       member number show below — tap one to fill the field. The list
       is loaded once the tab is unlocked (see loadMembers). */
    if (empUnlocked) loadMembers(true);
    $('ci-go').addEventListener('click', doCheckin);
    $('ci-scan').addEventListener('click', function () { openScanner(); });
    var refInput = $('ci-ref');
    refInput.addEventListener('input', function () {
      var q = refInput.value.trim().toLowerCase();
      var box = $('ci-suggest');
      if (!box) return;
      if (q.length < 2) { box.innerHTML = ''; return; }
      var hits = (members || []).filter(function (m) {
        return String(m.name || '').toLowerCase().indexOf(q) !== -1 || String(m.id || '').toLowerCase().indexOf(q) !== -1;
      }).slice(0, 6);
      if (!hits.length) { box.innerHTML = ''; return; }
      var sh = '';
      hits.forEach(function (m) {
        sh += '<div class="row"><button class="small secondary" data-ci-pick="' + esc(m.id) + '">' + esc(m.name) + ' · ' + esc(m.id) + '</button></div>';
      });
      box.innerHTML = sh;
      box.querySelectorAll('[data-ci-pick]').forEach(function (b) {
        b.addEventListener('click', function () {
          refInput.value = b.getAttribute('data-ci-pick');
          box.innerHTML = '';
          refInput.focus();
        });
      });
    });
  }
  function doCheckin() {
    var err = $('ci-err');
    var out = $('ci-out');
    if (!err || !out) return;
    var ref = $('ci-ref').value.trim();
    if (!ref) { err.hidden = false; err.textContent = 'Enter your member number or name.'; return; }
    err.hidden = true;
    rpc('checkin_gym_member', { p_slug: SLUG, p_member_ref: ref }).then(function (res) {
      var d = res || {};
      out.innerHTML = '<div class="note"><p><b>✓ Welcome back, ' + esc(d.member_name || ref) + '!</b></p>' +
        '<p>Plan: ' + esc(planName(d.plan)) + '</p>' +
        '<p>Check-ins today: <b>' + esc(d.checkins_today != null ? d.checkins_today : 1) + '</b></p>' +
        '<p>Have a great workout.</p></div>';
    }).catch(function (e) {
      err.hidden = false;
      err.textContent = 'Error: ' + e.message;
    });
  }

  /* ---------- Member-card scanner (phone camera) ---------- */
  /* The camera reads the member number off the member card with the
     phone itself — no extra hardware. A scanned number fills the
     check-in field and checks the member in right away; repeats
     within 2 seconds are ignored, so one scan never checks in twice. */
  function openScanner() {
    if (typeof window.Html5Qrcode === 'undefined') {
      var e = $('ci-err');
      if (e) { e.hidden = false; e.textContent = 'Scanner could not load — check your connection and try again.'; }
      return;
    }
    if (!scanOverlay) {
      scanOverlay = document.createElement('div');
      scanOverlay.id = 'scan-overlay';
      document.body.appendChild(scanOverlay);
    }
    scanOverlay.innerHTML = '<div class="scan-overlay"><h3>Scan member card</h3>' +
      '<div id="gym-scanner"></div>' +
      '<p class="scan-status" id="scan-status">Point the camera at the member barcode…</p>' +
      '<button id="scan-close">Close scanner</button></div>';
    scanOverlay.querySelector('#scan-close').addEventListener('click', closeScanner);
    scanner = new window.Html5Qrcode('gym-scanner');
    scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 250, height: 150 } },
      function (code) { onScan(String(code).trim()); },
      function () { /* scan errors (no code in frame) are normal — ignore */ }
    ).catch(function (e) {
      var st = scanOverlay.querySelector('#scan-status');
      if (st) st.textContent = 'Could not open the camera: ' + (e && e.message ? e.message : e) + ' — allow camera access and try again.';
    });
  }
  function closeScanner() {
    if (scanner) {
      var s = scanner;
      scanner = null;
      try { s.stop().then(function () { try { s.clear(); } catch (e) {} }).catch(function () {}); } catch (e) {}
    }
    if (scanOverlay) scanOverlay.innerHTML = '';
  }
  function onScan(code) {
    if (!code) return;
    var now = Date.now();
    if (code === lastScanCode && now - lastScanAt < 2000) return;
    lastScanCode = code;
    lastScanAt = now;
    var field = $('ci-ref');
    if (field) field.value = code;
    closeScanner();
    doCheckin();
  }

  /* ---------- Staff gate (employee password) ---------- */
  function empGate(el, heading, after) {
    /* FIX (diner root cause, 2026-11-18): this gate is rendered into TWO
       views — Members and Bookings — and both <section>s stay in the DOM
       at once. The old code wired the prompt with GLOBAL
       document.getElementById('emp-go'), which always returns the FIRST
       copy in DOM order: the second view's Unlock button had no listener
       (dead tap) and the listener landed on the first copy's button
       (unlocking the wrong tab). All lookups are now scoped to the
       container this copy was written into, so each copy wires itself. */
    el.innerHTML = '<h2>' + heading + '</h2><div class="card">' +
      '<p class="info">Enter the employee password for this gym to see this page.</p>' +
      '<label>Employee password</label><input id="emp-pass" type="password" autocomplete="current-password">' +
      '<div class="row"><button id="emp-go">Unlock</button></div>' +
      '<p class="error" id="emp-err" hidden></p></div>';
    el.querySelector('#emp-go').addEventListener('click', function () {
      var pw = el.querySelector('#emp-pass').value;
      rpc('check_gym_employee_pass', { p_slug: SLUG, p_password: pw }).then(function (ok) {
        if (!ok) {
          var e = el.querySelector('#emp-err');
          e.hidden = false;
          e.textContent = 'Wrong employee password.';
          return;
        }
        empPass = pw;
        empUnlocked = true;
        after();
      }).catch(function (err) {
        var e = el.querySelector('#emp-err');
        e.hidden = false;
        e.textContent = 'Error: ' + err.message;
      });
    });
  }
  function statusBadge(status) {
    var st = String(status || 'pending');
    return '<span class="status-badge st-' + esc(st) + '">' + esc(st) + '</span>';
  }

  /* ---------- Members (employee password) ---------- */
  function loadMembers(quiet) {
    return rpc('list_gym_members', { p_slug: SLUG, p_epass: empPass }).then(function (d) {
      members = d || [];
      return rpc('list_gym_checkins', { p_slug: SLUG, p_epass: empPass }).then(function (c) {
        checkins = c || [];
        if (currentView === 'members') renderMembersList();
        return members;
      });
    }).catch(function (e) { if (!quiet) throw e; });
  }
  function renderMembers() {
    var el = $('view-members');
    if (!gym) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    if (passLocked && !empUnlocked) { empGate(el, 'Members', renderMembers); return; }
    el.innerHTML = '<h2>Members — ' + esc(gym.name) + '</h2><p class="info">Members refresh on their own every few seconds.</p>' +
      '<div class="card"><div class="row"><input id="m-q" type="text" placeholder="Search name, member number or phone" value="' + esc(membersQuery) + '" style="flex:1" autocomplete="off">' +
      '<select id="m-filter" style="width:auto"><option value="">All statuses</option><option value="active"' + (membersStatusFilter === 'active' ? ' selected' : '') + '>Active</option><option value="pending"' + (membersStatusFilter === 'pending' ? ' selected' : '') + '>Pending</option></select></div>' +
      '<p class="info" id="m-count"></p></div>' +
      '<div id="members-list"><p class="info">Loading…</p></div><div class="card"><h3>Recent check-ins</h3><div id="checkins-list"><p class="info">Loading…</p></div></div>';
    $('m-q').addEventListener('input', function () { membersQuery = $('m-q').value; renderMembersList(); });
    $('m-filter').addEventListener('change', function () { membersStatusFilter = $('m-filter').value; renderMembersList(); });
    loadMembers().catch(function (e) {
      var l = $('members-list');
      if (l) l.innerHTML = '<p class="error">Error: ' + esc(e.message) + '</p>';
    });
  }
  function renderMembersList() {
    var el = $('members-list');
    if (!el) return;
    var h = '';
    if (membersErr) h += '<p class="error">' + esc(membersErr) + '</p>';
    /* Search + status filter (the controls live in renderMembers, so
       they survive these re-renders; the query is kept in memory). */
    var q = (membersQuery || '').trim().toLowerCase();
    var list = (members || []).filter(function (m) {
      if (membersStatusFilter && String(m.status || 'pending') !== membersStatusFilter) return false;
      if (!q) return true;
      return String(m.name || '').toLowerCase().indexOf(q) !== -1 || String(m.id || '').toLowerCase().indexOf(q) !== -1 || String(m.phone || '').indexOf(q) !== -1;
    });
    var countEl = $('m-count');
    if (countEl) {
      var active = (members || []).filter(function (m) { return String(m.status || '') === 'active'; }).length;
      var pending = (members || []).filter(function (m) { return String(m.status || 'pending') === 'pending'; }).length;
      countEl.textContent = members.length + ' member' + (members.length === 1 ? '' : 's') + ' · ' + active + ' active · ' + pending + ' pending' + (list.length !== members.length ? ' — showing ' + list.length : '');
    }
    if (!members.length) {
      h += '<div class="card"><p class="info">No members yet.</p></div>';
    } else if (!list.length) {
      h += '<div class="card"><p class="info">No members match this search.</p></div>';
    } else {
      list.forEach(function (m) {
        var st = String(m.status || 'pending');
        h += '<div class="card"><h3>' + esc(m.name) + ' ' + statusBadge(st) + '</h3>' +
          '<p class="info">Member ' + esc(m.id) + (m.joined ? ' · joined ' + esc(m.joined) : '') + '</p>' +
          '<p>Plan: ' + esc(planName(m.plan)) +
          (m.phone ? '<br>Phone: ' + esc(m.phone) : '') +
          (m.email ? '<br>Email: ' + esc(m.email) : '') + '</p>';
        if (memberEditId === m.id) {
          /* Inline edit: name, phone, email and plan — saved by the
             update_gym_member RPC (live, no draft involved). */
          var planOpts = (gym.plans || []).map(function (p) {
            return '<option value="' + esc(p.id) + '"' + (String(p.id) === String(m.plan) ? ' selected' : '') + '>' + esc(p.name) + ' — ' + money(p.price) + '</option>';
          }).join('');
          h += '<label>Name</label><input id="me-name" type="text" value="' + esc(m.name) + '">' +
            '<label>Phone</label><input id="me-phone" type="tel" value="' + esc(m.phone || '') + '">' +
            '<label>Email</label><input id="me-email" type="email" value="' + esc(m.email || '') + '">' +
            '<label>Plan</label><select id="me-plan">' + planOpts + '</select>' +
            '<div class="row"><button class="small" data-edit-save="' + esc(m.id) + '">Save changes</button><button class="small secondary" data-edit-cancel>Cancel</button></div>' +
            '<p class="error" id="me-err" hidden></p>';
        } else {
          if (st === 'pending') {
            h += '<div class="row"><button class="small" data-confirm-member="' + esc(m.id) + '">Confirm membership</button></div>';
          }
          h += '<div class="row"><button class="small secondary" data-edit-member="' + esc(m.id) + '">Edit</button><button class="small danger" data-remove-member="' + esc(m.id) + '">Remove</button></div>';
        }
        if (removeConfirmId === m.id) {
          h += '<p><b>Remove ' + esc(m.name) + ' from the gym?</b></p><div class="row"><button class="small danger" data-remove-yes="' + esc(m.id) + '">Yes, remove</button><button class="small secondary" data-remove-no="' + esc(m.id) + '">Keep</button></div>';
        }
        h += '</div>';
      });
    }
    el.innerHTML = h;
    el.querySelectorAll('[data-edit-member]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        memberEditId = btn.getAttribute('data-edit-member');
        membersErr = '';
        renderMembersList();
      });
    });
    el.querySelectorAll('[data-edit-cancel]').forEach(function (btn) {
      btn.addEventListener('click', function () { memberEditId = null; renderMembersList(); });
    });
    el.querySelectorAll('[data-edit-save]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-edit-save');
        var errEl = $('me-err');
        var name = $('me-name').value.trim();
        if (!name) { errEl.hidden = false; errEl.textContent = 'Name is required.'; return; }
        btn.disabled = true;
        rpc('update_gym_member', { p_slug: SLUG, p_epass: empPass, p_member_id: id, p_name: name, p_phone: $('me-phone').value.trim(), p_email: $('me-email').value.trim(), p_plan: $('me-plan').value })
          .then(function () { memberEditId = null; membersErr = ''; return loadMembers(); })
          .catch(function (e) { btn.disabled = false; errEl.hidden = false; errEl.textContent = 'Error: ' + e.message; });
      });
    });
    el.querySelectorAll('[data-confirm-member]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-confirm-member');
        btn.disabled = true;
        rpc('confirm_gym_member', { p_slug: SLUG, p_epass: empPass, p_member_id: id })
          .then(function () { membersErr = ''; return loadMembers(); })
          .catch(function (e) { membersErr = 'Error: ' + e.message; renderMembersList(); });
      });
    });
    el.querySelectorAll('[data-remove-member]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        removeConfirmId = btn.getAttribute('data-remove-member');
        membersErr = '';
        renderMembersList();
      });
    });
    el.querySelectorAll('[data-remove-no]').forEach(function (btn) {
      btn.addEventListener('click', function () { removeConfirmId = null; renderMembersList(); });
    });
    el.querySelectorAll('[data-remove-yes]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-remove-yes');
        btn.disabled = true;
        rpc('remove_gym_member', { p_slug: SLUG, p_epass: empPass, p_member_id: id })
          .then(function () { removeConfirmId = null; membersErr = ''; return loadMembers(); })
          .catch(function (e) { removeConfirmId = null; membersErr = 'Error: ' + e.message; renderMembersList(); });
      });
    });
    var cl = $('checkins-list');
    if (cl) {
      if (!checkins.length) {
        cl.innerHTML = '<p class="info">No check-ins yet.</p>';
      } else {
        var ch = '';
        if (clearCheckinsConfirm) {
          ch += '<p><b>Clear all check-ins? This deletes every check-in for this gym and cannot be undone.</b></p><div class="row"><button class="small danger" data-clear-checkins-yes>Yes, clear all</button><button class="small secondary" data-clear-checkins-no>Keep them</button></div>';
        } else {
          ch += '<div class="row"><button class="small danger" data-clear-checkins>Clear all check-ins</button></div>';
        }
        checkins.forEach(function (c) {
          ch += '<div class="cart-line"><div><b>' + esc(c.member_name) + '</b><br><span class="info">' + esc(c.member_id) + '</span></div><span class="info">' + esc(fmtDT(c.checked_in_at)) + '</span><button class="small danger" data-del-checkin="' + c.id + '">Delete</button></div>';
          if (checkinDelId === c.id) {
            ch += '<p><b>Delete this check-in?</b></p><div class="row"><button class="small danger" data-del-checkin-yes="' + c.id + '">Yes, delete</button><button class="small secondary" data-del-checkin-no="' + c.id + '">Keep it</button></div>';
          }
        });
        cl.innerHTML = ch;
        cl.querySelectorAll('[data-del-checkin]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            checkinDelId = Number(btn.getAttribute('data-del-checkin'));
            membersErr = '';
            renderMembersList();
          });
        });
        cl.querySelectorAll('[data-del-checkin-no]').forEach(function (btn) {
          btn.addEventListener('click', function () { checkinDelId = null; renderMembersList(); });
        });
        cl.querySelectorAll('[data-del-checkin-yes]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var id = Number(btn.getAttribute('data-del-checkin-yes'));
            btn.disabled = true;
            rpc('delete_gym_checkin', { p_slug: SLUG, p_epass: empPass, p_id: id })
              .then(function () { checkinDelId = null; membersErr = ''; return loadMembers(); })
              .catch(function (e) { checkinDelId = null; membersErr = 'Error: ' + e.message; renderMembersList(); });
          });
        });
        cl.querySelectorAll('[data-clear-checkins]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            clearCheckinsConfirm = true;
            membersErr = '';
            renderMembersList();
          });
        });
        cl.querySelectorAll('[data-clear-checkins-no]').forEach(function (btn) {
          btn.addEventListener('click', function () { clearCheckinsConfirm = false; renderMembersList(); });
        });
        cl.querySelectorAll('[data-clear-checkins-yes]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            btn.disabled = true;
            rpc('clear_gym_checkins', { p_slug: SLUG, p_epass: empPass })
              .then(function () { clearCheckinsConfirm = false; membersErr = ''; return loadMembers(); })
              .catch(function (e) { clearCheckinsConfirm = false; membersErr = 'Error: ' + e.message; renderMembersList(); });
          });
        });
      }
    }
  }

  /* ---------- Bookings (employee password) ---------- */
  function loadBookings(quiet) {
    return rpc('list_gym_bookings', { p_slug: SLUG, p_epass: empPass }).then(function (d) {
      bookings = d || [];
      if (currentView === 'bookings') renderBookingsList();
      return bookings;
    }).catch(function (e) { if (!quiet) throw e; });
  }
  function renderBookings() {
    var el = $('view-bookings');
    if (!gym) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    if (passLocked && !empUnlocked) { empGate(el, 'Bookings', renderBookings); return; }
    el.innerHTML = '<h2>Bookings — ' + esc(gym.name) + '</h2><p class="info">Bookings refresh on their own every few seconds.</p>' +
      '<div class="card"><div class="row"><input id="bk-q" type="text" placeholder="Search name, class or booking number" value="' + esc(bookingsQuery) + '" style="flex:1" autocomplete="off">' +
      '<select id="bk-filter" style="width:auto"><option value="">All statuses</option><option value="pending"' + (bookingsStatusFilter === 'pending' ? ' selected' : '') + '>Pending</option><option value="confirmed"' + (bookingsStatusFilter === 'confirmed' ? ' selected' : '') + '>Confirmed</option><option value="done"' + (bookingsStatusFilter === 'done' ? ' selected' : '') + '>Done</option><option value="cancelled"' + (bookingsStatusFilter === 'cancelled' ? ' selected' : '') + '>Cancelled</option></select></div>' +
      '<p class="info" id="bk-count"></p></div>' +
      '<div id="bookings-list"><p class="info">Loading…</p></div>';
    $('bk-q').addEventListener('input', function () { bookingsQuery = $('bk-q').value; renderBookingsList(); });
    $('bk-filter').addEventListener('change', function () { bookingsStatusFilter = $('bk-filter').value; renderBookingsList(); });
    loadBookings().catch(function (e) {
      var l = $('bookings-list');
      if (l) l.innerHTML = '<p class="error">Error: ' + esc(e.message) + '</p>';
    });
  }
  function bookingDetails(b) {
    var d = b.data || {};
    var lines = [];
    if (d.class_name) lines.push('<b>' + esc(d.class_name) + '</b>' + (d.day ? ' · ' + esc(d.day) : '') + (d.time ? ' ' + esc(d.time) : ''));
    if (d.trainer) lines.push('Trainer: ' + esc(d.trainer));
    if (d.member_name) lines.push('Member: ' + esc(d.member_name));
    if (d.phone) lines.push('Phone: ' + esc(d.phone));
    if (d.email) lines.push('Email: ' + esc(d.email));
    if (d.total != null && d.total !== '') lines.push('Total: ' + money(d.total));
    if (d.note) lines.push('Note: ' + esc(d.note));
    return lines.join('<br>');
  }
  function renderBookingsList() {
    var el = $('bookings-list');
    if (!el) return;
    /* Search + status filter (the controls live in renderBookings, so
       they survive these re-renders; the query is kept in memory). */
    var q = (bookingsQuery || '').trim().toLowerCase();
    var list = (bookings || []).filter(function (b) {
      if (bookingsStatusFilter && String(b.status || 'pending') !== bookingsStatusFilter) return false;
      if (!q) return true;
      var d = b.data || {};
      return refOf(b.id).toLowerCase().indexOf(q) !== -1 || String(d.member_name || '').toLowerCase().indexOf(q) !== -1 || String(d.class_name || '').toLowerCase().indexOf(q) !== -1 || String(d.phone || '').indexOf(q) !== -1;
    });
    var countEl = $('bk-count');
    if (countEl) {
      var open = (bookings || []).filter(function (b) { return String(b.status || '') === 'pending' || String(b.status || '') === 'confirmed'; }).length;
      countEl.textContent = bookings.length + ' booking' + (bookings.length === 1 ? '' : 's') + ' · ' + open + ' still open' + (list.length !== bookings.length ? ' — showing ' + list.length : '');
    }
    if (!bookings.length) { el.innerHTML = '<div class="card"><p class="info">No bookings yet.</p></div>'; return; }
    if (!list.length) { el.innerHTML = '<div class="card"><p class="info">No bookings match this search.</p></div>'; return; }
    var h = '';
    var finishedCount = bookings.filter(function (b) { return b.status === 'done' || b.status === 'cancelled'; }).length;
    var stayingCount = bookings.length - finishedCount;
    if (bookingsErr) h += '<p class="error">' + esc(bookingsErr) + '</p>';
    if (clearBookingsConfirm) {
      h += '<p><b>Clear all ' + finishedCount + ' finished booking' + (finishedCount === 1 ? '' : 's') + '?</b> ' + stayingCount + ' booking' + (stayingCount === 1 ? '' : 's') + ' still open will stay.</p><div class="row"><button class="small danger" data-clear-bookings-yes>Yes, clear all</button><button class="small secondary" data-clear-bookings-no>Keep them</button></div>';
    } else {
      h += '<div class="row"><button class="small danger" data-clear-bookings>Clear all bookings</button></div>';
    }
    list.forEach(function (b) {
      var st = String(b.status || 'pending');
      h += '<div class="card"><h3>Booking ' + esc(refOf(b.id)) + ' ' + statusBadge(st) + '</h3>' +
        '<p class="info">' + esc(fmtDT(b.created_at)) + '</p>' +
        '<p>' + bookingDetails(b) + '</p>';
      if (st === 'pending') {
        h += '<div class="row"><button class="small" data-advance="' + b.id + '" data-to="confirmed">Confirm</button>' +
          '<button class="small danger" data-cancel="' + b.id + '">Cancel</button></div>';
      } else if (st === 'confirmed') {
        h += '<div class="row"><button class="small" data-advance="' + b.id + '" data-to="done">Mark done</button>' +
          '<button class="small danger" data-cancel="' + b.id + '">Cancel</button></div>';
      }
      if (cancelConfirmId === b.id) {
        h += '<p><b>Cancel this booking?</b></p><div class="row"><button class="small danger" data-cancel-yes="' + b.id + '">Yes, cancel</button><button class="small secondary" data-cancel-no="' + b.id + '">Keep it</button></div>';
      }
      h += '<div class="row"><button class="small danger" data-del-booking="' + b.id + '">Delete</button></div>';
      if (bookingDelId === b.id) {
        h += '<p><b>Delete this booking?</b></p><div class="row"><button class="small danger" data-del-booking-yes="' + b.id + '">Yes, delete</button><button class="small secondary" data-del-booking-no="' + b.id + '">Keep it</button></div>';
      }
      h += '</div>';
    });
    el.innerHTML = h;
    el.querySelectorAll('[data-advance]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = Number(btn.getAttribute('data-advance'));
        var to = btn.getAttribute('data-to');
        btn.disabled = true;
        rpc('update_gym_booking', { p_slug: SLUG, p_epass: empPass, p_kind: 'booking', p_id: id, p_status: to })
          .then(function () { bookingsErr = ''; return loadBookings(); })
          .catch(function (e) { bookingsErr = 'Error: ' + e.message; renderBookingsList(); });
      });
    });
    el.querySelectorAll('[data-cancel]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        cancelConfirmId = Number(btn.getAttribute('data-cancel'));
        bookingsErr = '';
        renderBookingsList();
      });
    });
    el.querySelectorAll('[data-cancel-no]').forEach(function (btn) {
      btn.addEventListener('click', function () { cancelConfirmId = null; renderBookingsList(); });
    });
    el.querySelectorAll('[data-cancel-yes]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = Number(btn.getAttribute('data-cancel-yes'));
        btn.disabled = true;
        rpc('update_gym_booking', { p_slug: SLUG, p_epass: empPass, p_kind: 'booking', p_id: id, p_status: 'cancelled' })
          .then(function () { cancelConfirmId = null; bookingsErr = ''; return loadBookings(); })
          .catch(function (e) { cancelConfirmId = null; bookingsErr = 'Error: ' + e.message; renderBookingsList(); });
      });
    });
    el.querySelectorAll('[data-del-booking]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        bookingDelId = Number(btn.getAttribute('data-del-booking'));
        bookingsErr = '';
        renderBookingsList();
      });
    });
    el.querySelectorAll('[data-del-booking-no]').forEach(function (btn) {
      btn.addEventListener('click', function () { bookingDelId = null; renderBookingsList(); });
    });
    el.querySelectorAll('[data-del-booking-yes]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = Number(btn.getAttribute('data-del-booking-yes'));
        btn.disabled = true;
        rpc('delete_gym_booking', { p_slug: SLUG, p_epass: empPass, p_id: id })
          .then(function () { bookingDelId = null; bookingsErr = ''; return loadBookings(); })
          .catch(function (e) { bookingDelId = null; bookingsErr = 'Error: ' + e.message; renderBookingsList(); });
      });
    });
    el.querySelectorAll('[data-clear-bookings]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        clearBookingsConfirm = true;
        bookingsErr = '';
        renderBookingsList();
      });
    });
    el.querySelectorAll('[data-clear-bookings-no]').forEach(function (btn) {
      btn.addEventListener('click', function () { clearBookingsConfirm = false; renderBookingsList(); });
    });
    el.querySelectorAll('[data-clear-bookings-yes]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        btn.disabled = true;
        rpc('clear_gym_bookings', { p_slug: SLUG, p_epass: empPass })
          .then(function () { clearBookingsConfirm = false; bookingsErr = ''; return loadBookings(); })
          .catch(function (e) { clearBookingsConfirm = false; bookingsErr = 'Error: ' + e.message; renderBookingsList(); });
      });
    });
  }

  /* ---------- Setup (owner) ---------- */
  /* Reports add-on: this shop's orders and bookings, from the
     generic get_system_report RPC (SECURITY DEFINER — anon REST
     reads nothing on these tables). Summary cards (totals, counts
     by status), one table per row set, FROM/TO date filters, and
     Print / Download as PDF. There is no vendored PDF library in
     the folder apps, so "Download as PDF" uses the same print path
     as the receipts: the report is copied into #print-area and
     window.print() is called — the browser's print window offers
     "Save as PDF". */
  var REPORTS_SYSTEM = 'gym';
  var lastReports = null;
  var REPORTS_COL_FIELD = { '#': 'id', 'Customer': 'name', 'Details': 'detail', 'Amount': 'amount', 'Status': 'status', 'Date': 'date', 'Phone': 'phone', 'Vehicle': 'vehicle', 'Member': 'name', 'Plan': 'plan', 'Joined': 'date', 'Checked in': 'date' };
  function reportsISO(d) { var m = d.getMonth() + 1, day = d.getDate(); return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day; }
  function reportsCell(row, col, hasMoney) {
    var f = REPORTS_COL_FIELD[col] || 'detail';
    var v = row[f];
    if (v === null || v === undefined || v === '') return '';
    if (f === 'amount') {
      var n = Number(v);
      if (isNaN(n)) return esc(String(v));
      return hasMoney ? '$' + n.toFixed(2) : String(Math.round(n * 100) / 100);
    }
    return esc(String(v));
  }
  function openReportsModal() {
    var overlay = $('reports-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'reports-overlay';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:200;overflow:auto;padding:16px;box-sizing:border-box;';
      overlay.innerHTML = '<div id="reports-modal" style="background:#fff;max-width:900px;margin:0 auto;border-radius:14px;padding:20px;box-sizing:border-box;">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;"><h2 style="margin:0;">Reports</h2>' +
        '<button type="button" id="reports-close" class="secondary">Close</button></div>' +
        '<p class="info" id="reports-shop"></p>' +
        '<div class="row" style="margin:12px 0;"><span>From <input type="date" id="reports-from"></span> <span>To <input type="date" id="reports-to"></span> ' +
        '<button type="button" id="reports-filter" class="secondary">Filter</button></div>' +
        '<div id="reports-body"><p class="info">Loading…</p></div>' +
        '<div class="row" style="margin-top:16px;"><button type="button" id="reports-print" class="secondary">Print</button> ' +
        '<button type="button" id="reports-pdf" class="secondary">Download as PDF</button></div>' +
        '<p class="info">Download as PDF opens the print window — choose “Save as PDF” there. The printout shows only the report, not the rest of the page.</p>' +
        '</div>';
      document.body.appendChild(overlay);
      $('reports-close').onclick = function () { overlay.style.display = 'none'; };
      overlay.onclick = function (e) { if (e.target === overlay) overlay.style.display = 'none'; };
      $('reports-filter').onclick = function () { loadReports(); };
      $('reports-print').onclick = function () { printReports(); };
      $('reports-pdf').onclick = function () { printReports(); };
      if (!$('reports-print-style')) {
        var st = document.createElement('style');
        st.id = 'reports-print-style';
        st.textContent = '@media print { body > *:not(#app) { display: none !important; } #app > *:not(#print-area) { display: none !important; } #print-area { display: block; position: absolute; left: 0; top: 0; width: 100%; } #print-area button { display: none !important; } body.print-receipt #print-area { width: 80mm; } }';
        document.head.appendChild(st);
      }
    }
    overlay.style.display = 'block';
    var now = new Date();
    $('reports-from').value = reportsISO(new Date(now.getFullYear(), now.getMonth(), 1));
    $('reports-to').value = reportsISO(now);
    loadReports();
  }
  function loadReports() {
    var body = $('reports-body');
    if (body) body.innerHTML = '<p class="info">Loading…</p>';
    var from = $('reports-from') ? ($('reports-from').value || null) : null;
    var to = $('reports-to') ? ($('reports-to').value || null) : null;
    rpc('get_system_report', { p_system: REPORTS_SYSTEM, p_slug: SLUG, p_from: from, p_to: to, p_u: ownerCreds.u, p_p: ownerCreds.p }).then(function (rep) {
      lastReports = rep;
      renderReports(rep);
    }).catch(function (err) {
      if (body) body.innerHTML = '<p class="error">Could not load the report: ' + esc(err && err.message ? err.message : 'please try again in a moment.') + '</p>';
    });
  }
  function renderReports(rep) {
    var body = $('reports-body');
    if (!body) return;
    var shopEl = $('reports-shop');
    if (shopEl) shopEl.textContent = (rep.shop_name || SLUG) + ((rep.from || rep.to) ? ' — ' + (rep.from || '…') + ' to ' + (rep.to || '…') : '');
    var html = '';
    (rep.tables || []).forEach(function (t) {
      html += '<div class="card"><h3 style="margin-top:0;">' + esc(t.title) + ' — ' + t.count + '</h3>';
      if (t.has_money) html += '<p><b>' + esc(t.amount_label || 'Total sold') + ': $' + Number(t.revenue || 0).toFixed(2) + '</b></p>';
      else if (t.amount_label) html += '<p><b>' + esc(t.amount_label) + ': ' + String(Math.round(Number(t.revenue || 0) * 100) / 100) + '</b></p>';
      var counts = [];
      Object.keys(t.status_counts || {}).forEach(function (k) { counts.push(esc(k) + ': ' + t.status_counts[k]); });
      if (counts.length) html += '<p class="info">' + counts.join(' · ') + '</p>';
      html += '</div>';
      html += '<h3>' + esc(t.title) + ' (' + t.count + ')</h3>';
      if (!t.rows || !t.rows.length) { html += '<p class="info">No ' + esc(String(t.title).toLowerCase()) + ' in this period.</p>'; return; }
      html += '<div style="overflow:auto;max-height:520px;"><table style="width:100%;border-collapse:collapse;font-size:14px;"><thead><tr>';
      (t.columns || []).forEach(function (c) { html += '<th style="text-align:left;border-bottom:2px solid #e5e7eb;padding:8px 6px;">' + esc(c) + '</th>'; });
      html += '</tr></thead><tbody>';
      t.rows.forEach(function (row) {
        html += '<tr>';
        (t.columns || []).forEach(function (c) { html += '<td style="border-bottom:1px solid #f1f2f5;padding:8px 6px;vertical-align:top;">' + reportsCell(row, c, t.has_money) + '</td>'; });
        html += '</tr>';
      });
      html += '</tbody></table></div>';
      if (t.count > t.rows.length) html += '<p class="info">Showing ' + t.rows.length + ' of ' + t.count + ' rows — narrow the dates to see the rest.</p>';
    });
    body.innerHTML = html;
  }
  function printReports() {
    var body = $('reports-body');
    if (!body) return;
    var title = 'Reports' + (lastReports && lastReports.shop_name ? ' — ' + lastReports.shop_name : '');
    var range = (lastReports && (lastReports.from || lastReports.to)) ? ' (' + (lastReports.from || '…') + ' to ' + (lastReports.to || '…') + ')' : '';
    document.body.classList.remove('print-receipt'); // reports print full-width, never receipt-size
    var area = $('print-area');
    if (area) {
      area.innerHTML = '<div style="font-family:sans-serif;"><h2>' + esc(title) + '</h2><p>' + esc(range) + '</p>' + body.innerHTML + '</div>';
      window.print();
    } else {
      window.print();
    }
  }

  function renderSetup() {
    stopShopChat(); // re-render destroys the inbox container; stop its poll first
    var el = $('view-setup');
    if (!gym && !systemOff && !shopOff) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    if (!ownerCreds) {
      el.innerHTML = (shopOff ? SHOP_OFF_SETUP_NOTICE : systemOff ? SYSTEM_OFF_SETUP_NOTICE : '') + '<h2>Setup</h2><div class="card">' +
        '<p class="info">Enter the username and password Yently gave this gym.</p>' +
        '<label>Username</label><input id="st-user" type="text" autocomplete="username">' +
        '<label>Password</label><input id="st-pass" type="password" autocomplete="current-password">' +
        '<div class="row"><button id="st-go">Log in</button></div>' +
        '<p class="error" id="st-err" hidden></p></div>';
      $('st-go').addEventListener('click', function () {
        var u = $('st-user').value.trim();
        var p = $('st-pass').value;
        rpc('check_gym_login', { p_slug: SLUG, p_u: u, p_p: p }).then(function (ok) {
          if (!ok) {
            var e = $('st-err');
            e.hidden = false;
            e.textContent = 'Wrong username or password.';
            return;
          }
          ownerCreds = { u: u, p: p };
          loadDraft();
        }).catch(function (err) {
          var e = $('st-err');
          e.hidden = false;
          e.textContent = 'Error: ' + err.message;
        });
      });
      return;
    }
    if (!draft) {
      el.innerHTML = (shopOff ? SHOP_OFF_SETUP_NOTICE : systemOff ? SYSTEM_OFF_SETUP_NOTICE : '') + '<p class="info">Loading your setup…</p>';
      loadDraft();
      return;
    }
    var dayOpts = DAYS.map(function (d) { return '<option value="' + d + '">' + d + '</option>'; }).join('');
    /* Classes link to their trainer by id (not by name) — the class
       form's Trainer field is a dropdown of the draft's trainers, so
       renaming a trainer later updates every class at once. */
    var trainerOpts = '<option value="">— No trainer —</option>' + (draft.trainers || []).map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + (t.specialty ? ' — ' + esc(t.specialty) : '') + '</option>'; }).join('');
    var h = (shopOff ? SHOP_OFF_SETUP_NOTICE : systemOff ? SYSTEM_OFF_SETUP_NOTICE : '') + '<h2>Setup — ' + esc(gym ? gym.name : 'Gym') + '</h2>' +
      '<div class="card" id="setup-addons">' +
      '<h3>Add-ons</h3>' +
      '<p class="info">Add-ons add more to your page — a short link, a TV gallery, live chat, uploads that go live right away, or a clear view of your orders, or a page without the Yently banner. Pick one below to see what it does and what it costs. Add-ons join the payment you already have — free for the rest of this month, charged from your next payment.</p>' +
      '<div class="row"><button type="button" id="setup-addons-menu-btn" class="secondary" aria-label="Add-ons menu">☰ Add-ons</button></div>' +
      '<div id="setup-addons-menu" style="display:none;margin-top:8px;">' +
      '<button type="button" class="secondary" data-addon-pick="clean" style="display:block;width:100%;text-align:left;margin-bottom:6px;">Clean Link — $5/month</button>' +
      '<button type="button" class="secondary" data-addon-pick="tv" style="display:block;width:100%;text-align:left;margin-bottom:6px;">TV Gallery — $2/month</button>' +
      '<button type="button" class="secondary" data-addon-pick="chat" style="display:block;width:100%;text-align:left;margin-bottom:6px;">Live Chat — $3/month</button>' +
      '<button type="button" class="secondary" data-addon-pick="direct" style="display:block;width:100%;text-align:left;margin-bottom:6px;">Direct Upload — $5/month</button>' +
      '<button type="button" class="secondary" data-addon-pick="reports" style="display:block;width:100%;text-align:left;margin-bottom:6px;">Reports — $5/month</button>' +
      '<button type="button" class="secondary" data-addon-pick="branding" style="display:block;width:100%;text-align:left;">Remove Branding — $5/month</button>' +
      '</div>' +
      '<div id="setup-addons-details" style="margin-top:12px;"></div>' +
      '<div style="margin-top:12px;"><h4 style="margin:0 0 6px;">Your add-ons</h4><ul id="setup-addons-active-list" style="margin:0;padding-left:18px;"></ul></div>' +
      '</div>' +
      '<div class="card"><h3>Email notifications</h3>' +
      '<p class="info" id="setup-email-notif-info">' + (emailNotifOn ? 'On — you get an email every time someone joins or books on your page.' : 'Off — you will not get emails when someone joins or books.') + '</p>' +
      '<div class="row"><button type="button" id="setup-email-notif-on" class="secondary">Turn on</button> <button type="button" id="setup-email-notif-off" class="secondary">Turn off</button></div>' +
      '<p class="info" id="setup-email-notif-out"></p></div>' +
      '<div class="card"><h3>Gym details</h3>' +
      '<p class="info">' + (directUploadOn ? 'Direct Upload is on for this page — your changes go live the moment you upload them.' : 'Changes save as a draft. Upload for approval and the admin makes them live.') + '</p>' +
      '<label>Gym name</label><input id="d-name" type="text" value="' + esc(draft.name || '') + '">' +
      '<label>Icon picture</label>' +
      '<div class="icon-field">' +
      '<img id="setup-icon-preview" class="icon-preview" src="' + esc(draft.icon || '') + '" alt=""' + (draft.icon ? '' : ' hidden') + '>' +
      '<input id="setup-icon-file" type="file" accept="image/*">' +
      '<button type="button" id="setup-icon-remove" class="small secondary">Remove icon</button>' +
      '</div>' +
      '<p class="info" id="setup-icon-out">One small picture shown next to the gym name. It is shrunk to 200px before uploading.</p>' +
      '<label>Address</label><input id="d-address" type="text" value="' + esc(draft.address || '') + '">' +
      '<label>Phone</label><input id="d-phone" type="tel" value="' + esc(draft.phone || '') + '">' +
      '<label>Email</label><input id="d-email" type="email" value="' + esc(draft.email || '') + '">' +
      '<label>Hours</label><input id="d-hours" type="text" value="' + esc(draft.hours || '') + '">' +
      '<label>About</label><textarea id="d-about">' + esc(draft.about || '') + '</textarea>' +
      '</div>' +
      '<div class="card"><h3>Membership plans</h3>' +
      '<p class="info">Plans are part of the draft — save the draft to keep plan changes.</p>' +
      '<div id="plans-list"></div>' +
      '<h3 id="plan-form-title">Add a plan</h3>' +
      '<label>Name</label><input id="p-name" type="text" placeholder="e.g. Monthly">' +
      '<label>Price</label><input id="p-price" type="number" min="0" step="0.01" inputmode="decimal">' +
      '<label>Duration</label><input id="p-duration" type="text" placeholder="e.g. 1 month">' +
      '<label>Description</label><textarea id="p-desc"></textarea>' +
      '<div class="row"><button id="p-save">Save plan</button>' +
      '<button id="p-cancel" class="secondary" hidden>Cancel edit</button></div>' +
      '<p class="error" id="p-err" hidden></p></div>' +
      '<div class="card"><h3>Classes</h3>' +
      '<p class="info">Classes are part of the draft — save the draft to keep class changes.</p>' +
      '<div id="classes-list"></div>' +
      '<h3 id="class-form-title">Add a class</h3>' +
      '<label>Name</label><input id="c-name" type="text" placeholder="e.g. Yoga">' +
      '<label>Trainer</label><select id="c-trainer">' + trainerOpts + '</select>' +
      '<label>Day</label><select id="c-day">' + dayOpts + '</select>' +
      '<label>Time</label><input id="c-time" type="time" value="07:00">' +
      '<label>Capacity</label><input id="c-capacity" type="number" min="1" step="1" inputmode="numeric" value="20">' +
      '<label>Price (0 = included in membership)</label><input id="c-price" type="number" min="0" step="0.01" inputmode="decimal" value="0">' +
      '<label>Description</label><textarea id="c-desc"></textarea>' +
      '<div class="row"><button id="c-save">Save class</button>' +
      '<button id="c-cancel" class="secondary" hidden>Cancel edit</button></div>' +
      '<p class="error" id="c-err" hidden></p></div>' +
      '<div class="card"><h3>Trainers</h3>' +
      '<p class="info">Trainers are part of the draft — save the draft to keep trainer changes.</p>' +
      '<div id="trainers-list"></div>' +
      '<h3 id="trainer-form-title">Add a trainer</h3>' +
      '<label>Name</label><input id="t-name" type="text" placeholder="Trainer name">' +
      '<label>Specialty</label><input id="t-specialty" type="text" placeholder="e.g. Yoga &amp; Pilates">' +
      '<label>Phone</label><input id="t-phone" type="tel">' +
      '<label>Bio</label><textarea id="t-bio"></textarea>' +
      '<label>Photo</label>' +
      '<div class="icon-field">' +
      '<img id="t-photo-preview" class="icon-preview" src="" alt="" hidden>' +
      '<input id="t-photo-file" type="file" accept="image/*">' +
      '<button type="button" id="t-photo-remove" class="small secondary">Remove photo</button>' +
      '</div>' +
      '<p class="info" id="t-photo-out">One picture for this trainer. It is shrunk before uploading.</p>' +
      '<div class="row"><button id="t-save">Save trainer</button>' +
      '<button id="t-cancel" class="secondary" hidden>Cancel edit</button></div>' +
      '<p class="error" id="t-err" hidden></p></div>' +
      '<div class="card"><h3>Save your changes</h3>' +
      '<p class="info">This sends the whole page for approval — gym details, membership plans, classes and trainers together.</p>' +
      '<div class="row"><button id="d-save">Save draft</button>' +
      '<button id="d-upload" class="secondary">' + (directUploadOn ? 'Upload — goes live right away' : 'Upload for approval') + '</button></div>' +
      '<p class="info" id="d-status">Draft status: ' + esc(draftStatus) + (draftStatus === 'pending' ? ' — waiting for Yently to approve it.' : draftStatus === 'approved' ? ' — approved, live now.' : ' — not sent yet.') + '</p>' +
      '<p class="error" id="d-err" hidden></p></div>';
    el.innerHTML = h;
    /* Add-ons section: the ☰ menu, the details panel and the
       active list (see renderAddonsSection). Replaces the old
       one-line-per-add-on Setup lines and the Chats card. */
    renderAddonsSection();
    renderPlansList();
    renderClassesList();
    renderTrainersList();
    $('d-save').addEventListener('click', function () { saveDraft(false); });
    $('d-upload').addEventListener('click', function () { saveDraft(true); });
    $('p-save').addEventListener('click', savePlan);
    $('p-cancel').addEventListener('click', function () { planEditId = null; renderSetup(); });
    $('c-save').addEventListener('click', saveClass);
    $('c-cancel').addEventListener('click', function () { classEditId = null; renderSetup(); });
    $('t-save').addEventListener('click', saveTrainer);
    $('t-cancel').addEventListener('click', function () { trainerEditId = null; trainerPhoto = ''; renderSetup(); });
    if (!trainerEditId) trainerPhoto = '';
    renderTrainerPhoto();
    $('t-photo-file').addEventListener('change', onTrainerPhotoChosen);
    $('t-photo-remove').addEventListener('click', function () {
      trainerPhoto = '';
      renderTrainerPhoto();
      var out = $('t-photo-out');
      if (out) out.textContent = 'Photo removed — save the trainer to keep it removed.';
      var file = $('t-photo-file');
      if (file) file.value = '';
    });
    wireIconField();
    /* Email notifications: On/Off saved on their own — not part of
       the gym draft. The switch only gates the owner's copy; Yently
       always gets one. */
    var emailNotifInfo = function () {
      var info = $('setup-email-notif-info');
      if (info) info.textContent = emailNotifOn ? 'On — you get an email every time someone joins or books on your page.' : 'Off — you will not get emails when someone joins or books.';
      var onBtn = $('setup-email-notif-on');
      var offBtn = $('setup-email-notif-off');
      if (onBtn) onBtn.disabled = emailNotifOn;
      if (offBtn) offBtn.disabled = !emailNotifOn;
    };
    emailNotifInfo();
    var emailNotifSave = function (on) {
      var out = $('setup-email-notif-out');
      if (out) out.textContent = 'Saving…';
      rpc('set_email_notifications', { p_owner_type: 'gym', p_owner_key: SLUG, p_enabled: on, p_u: ownerCreds.u, p_p: ownerCreds.p }).then(function () {
        emailNotifOn = on;
        emailNotifInfo();
        if (out) out.textContent = on ? 'Email notifications turned on — you will get an email on every join or booking.' : 'Email notifications turned off — you will not get join or booking emails.';
      }).catch(function (err) {
        if (out) out.textContent = 'Could not save: ' + err.message;
      });
    };
    var emailOnBtn = $('setup-email-notif-on');
    if (emailOnBtn) emailOnBtn.addEventListener('click', function () { emailNotifSave(true); });
    var emailOffBtn = $('setup-email-notif-off');
    if (emailOffBtn) emailOffBtn.addEventListener('click', function () { emailNotifSave(false); });
  }
  /* Copy whatever the owner typed in the details fields into the draft
     in memory, so saving a plan/class/trainer (which re-renders Setup)
     never silently drops unsaved detail edits. The draft is only
     persisted when the owner clicks Save draft. */
  function syncDetails() {
    if (!draft) return;
    if ($('d-name')) draft.name = $('d-name').value.trim();
    if ($('d-address')) draft.address = $('d-address').value.trim();
    if ($('d-phone')) draft.phone = $('d-phone').value.trim();
    if ($('d-email')) draft.email = $('d-email').value.trim();
    if ($('d-hours')) draft.hours = $('d-hours').value.trim();
    if ($('d-about')) draft.about = $('d-about').value.trim();
  }
  function renderPlansList() {
    var el = $('plans-list');
    if (!el) return;
    var plans = draft.plans || [];
    if (!plans.length) { el.innerHTML = '<p class="info">No plans yet.</p>'; return; }
    var h = '';
    plans.forEach(function (p) {
      h += '<div class="cart-line"><div><b>' + esc(p.name) + '</b><br><span class="info">' + money(p.price) + (p.duration ? ' · ' + esc(p.duration) : '') + '</span></div>' +
        '<div class="row"><button class="small secondary" data-edit-plan="' + esc(p.id) + '">Edit</button>' +
        (planDelId === p.id
          ? '<span><b>Delete "' + esc(p.name) + '"?</b> <button class="small danger" data-del-plan-yes="' + esc(p.id) + '">Yes, delete</button> <button class="small secondary" data-del-plan-no="' + esc(p.id) + '">Keep it</button></span>'
          : '<button class="small danger" data-del-plan="' + esc(p.id) + '">Delete</button>') + '</div></div>';
    });
    el.innerHTML = h;
    el.querySelectorAll('[data-edit-plan]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = draftPlanById(b.getAttribute('data-edit-plan'));
        if (!p) return;
        planEditId = p.id;
        $('p-name').value = p.name || '';
        $('p-price').value = p.price == null ? '' : p.price;
        $('p-duration').value = p.duration || '';
        $('p-desc').value = p.description || '';
        $('plan-form-title').textContent = 'Edit plan — ' + p.name;
        $('p-cancel').hidden = false;
        window.scrollTo(0, document.getElementById('plan-form-title').offsetTop - 80);
      });
    });
    el.querySelectorAll('[data-del-plan]').forEach(function (b) {
      b.addEventListener('click', function () {
        planDelId = b.getAttribute('data-del-plan');
        renderPlansList();
      });
    });
    el.querySelectorAll('[data-del-plan-no]').forEach(function (b) {
      b.addEventListener('click', function () { planDelId = null; renderPlansList(); });
    });
    el.querySelectorAll('[data-del-plan-yes]').forEach(function (b) {
      b.addEventListener('click', function () {
        syncDetails();
        draft.plans = (draft.plans || []).filter(function (p) { return String(p.id) !== String(b.getAttribute('data-del-plan-yes')); });
        planDelId = null;
        renderSetup();
      });
    });
  }
  function collectPlan() {
    var price = $('p-price').value.trim();
    return {
      name: $('p-name').value.trim(),
      price: price === '' ? 0 : Number(price),
      duration: $('p-duration').value.trim(),
      description: $('p-desc').value.trim()
    };
  }
  function savePlan() {
    var err = $('p-err');
    var v = collectPlan();
    if (!v.name) { err.hidden = false; err.textContent = 'Plan name is required.'; return; }
    if (!(v.price >= 0)) { err.hidden = false; err.textContent = 'Price must be 0 or more.'; return; }
    err.hidden = true;
    syncDetails();
    if (!draft.plans) draft.plans = [];
    if (planEditId) {
      v.id = planEditId;
      var i = draft.plans.findIndex(function (p) { return String(p.id) === String(planEditId); });
      if (i >= 0) draft.plans[i] = v;
      planEditId = null;
    } else {
      v.id = newId('plan');
      draft.plans.push(v);
    }
    renderSetup();
  }
  function renderClassesList() {
    var el = $('classes-list');
    if (!el) return;
    var classes = sortedClasses(draft.classes || []);
    if (!classes.length) { el.innerHTML = '<p class="info">No classes yet.</p>'; return; }
    var h = '';
    classes.forEach(function (c) {
      h += '<div class="cart-line"><div><b>' + esc(c.name) + '</b><br><span class="info">' + esc(c.day || '') + ' ' + esc(c.time || '') + (trainerName(c, draft.trainers) ? ' · ' + esc(trainerName(c, draft.trainers)) : '') + ' · Capacity ' + esc(c.capacity != null ? c.capacity : '—') + ' · ' + esc(classPriceLabel(c)) + '</span></div>' +
        '<div class="row"><button class="small secondary" data-edit-class="' + esc(c.id) + '">Edit</button>' +
        (classDelId === c.id
          ? '<span><b>Delete "' + esc(c.name) + '"?</b> <button class="small danger" data-del-class-yes="' + esc(c.id) + '">Yes, delete</button> <button class="small secondary" data-del-class-no="' + esc(c.id) + '">Keep it</button></span>'
          : '<button class="small danger" data-del-class="' + esc(c.id) + '">Delete</button>') + '</div></div>';
    });
    el.innerHTML = h;
    el.querySelectorAll('[data-edit-class]').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = draftClassById(b.getAttribute('data-edit-class'));
        if (!c) return;
        classEditId = c.id;
        $('c-name').value = c.name || '';
        /* Prefill the trainer dropdown from the class's trainer_id;
           a legacy class with only a stored name matches by name. */
        var tid = c.trainer_id || '';
        if (!tid && c.trainer) {
          var mt = (draft.trainers || []).filter(function (t) { return t.name === c.trainer; })[0];
          if (mt) tid = mt.id;
        }
        $('c-trainer').value = tid;
        $('c-day').value = c.day || 'Monday';
        $('c-time').value = c.time || '07:00';
        $('c-capacity').value = c.capacity == null ? '' : c.capacity;
        $('c-price').value = c.price == null ? '' : c.price;
        $('c-desc').value = c.description || '';
        $('class-form-title').textContent = 'Edit class — ' + c.name;
        $('c-cancel').hidden = false;
        window.scrollTo(0, document.getElementById('class-form-title').offsetTop - 80);
      });
    });
    el.querySelectorAll('[data-del-class]').forEach(function (b) {
      b.addEventListener('click', function () {
        classDelId = b.getAttribute('data-del-class');
        renderClassesList();
      });
    });
    el.querySelectorAll('[data-del-class-no]').forEach(function (b) {
      b.addEventListener('click', function () { classDelId = null; renderClassesList(); });
    });
    el.querySelectorAll('[data-del-class-yes]').forEach(function (b) {
      b.addEventListener('click', function () {
        syncDetails();
        draft.classes = (draft.classes || []).filter(function (c) { return String(c.id) !== String(b.getAttribute('data-del-class-yes')); });
        classDelId = null;
        renderSetup();
      });
    });
  }
  function collectClass() {
    var price = $('c-price').value.trim();
    var cap = $('c-capacity').value.trim();
    var tid = $('c-trainer').value;
    var tr = tid ? draftTrainerById(tid) : null;
    return {
      name: $('c-name').value.trim(),
      trainer_id: tid || '',
      trainer: tr ? tr.name : '',
      day: $('c-day').value,
      time: $('c-time').value,
      capacity: cap === '' ? 0 : Number(cap),
      price: price === '' ? 0 : Number(price),
      description: $('c-desc').value.trim()
    };
  }
  function saveClass() {
    var err = $('c-err');
    var v = collectClass();
    if (!v.name) { err.hidden = false; err.textContent = 'Class name is required.'; return; }
    if (!(v.capacity >= 1)) { err.hidden = false; err.textContent = 'Capacity must be 1 or more.'; return; }
    if (!(v.price >= 0)) { err.hidden = false; err.textContent = 'Price must be 0 or more.'; return; }
    err.hidden = true;
    syncDetails();
    if (!draft.classes) draft.classes = [];
    if (classEditId) {
      v.id = classEditId;
      var i = draft.classes.findIndex(function (c) { return String(c.id) === String(classEditId); });
      if (i >= 0) draft.classes[i] = v;
      classEditId = null;
    } else {
      v.id = newId('class');
      draft.classes.push(v);
    }
    renderSetup();
  }
  function renderTrainersList() {
    var el = $('trainers-list');
    if (!el) return;
    var trainers = draft.trainers || [];
    if (!trainers.length) { el.innerHTML = '<p class="info">No trainers yet.</p>'; return; }
    var h = '';
    trainers.forEach(function (t) {
      h += '<div class="cart-line"><div><b>' + esc(t.name) + '</b><br><span class="info">' + esc(t.specialty || '') + (t.phone ? ' · ' + esc(t.phone) : '') + '</span></div>' +
        '<div class="row"><button class="small secondary" data-edit-trainer="' + esc(t.id) + '">Edit</button>' +
        (trainerDelId === t.id
          ? '<span><b>Delete "' + esc(t.name) + '"?</b> <button class="small danger" data-del-trainer-yes="' + esc(t.id) + '">Yes, delete</button> <button class="small secondary" data-del-trainer-no="' + esc(t.id) + '">Keep it</button></span>'
          : '<button class="small danger" data-del-trainer="' + esc(t.id) + '">Delete</button>') + '</div></div>';
    });
    el.innerHTML = h;
    el.querySelectorAll('[data-edit-trainer]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = draftTrainerById(b.getAttribute('data-edit-trainer'));
        if (!t) return;
        trainerEditId = t.id;
        trainerPhoto = t.photo || '';
        $('t-name').value = t.name || '';
        $('t-specialty').value = t.specialty || '';
        $('t-phone').value = t.phone || '';
        $('t-bio').value = t.bio || '';
        renderTrainerPhoto();
        $('trainer-form-title').textContent = 'Edit trainer — ' + t.name;
        $('t-cancel').hidden = false;
        window.scrollTo(0, document.getElementById('trainer-form-title').offsetTop - 80);
      });
    });
    el.querySelectorAll('[data-del-trainer]').forEach(function (b) {
      b.addEventListener('click', function () {
        trainerDelId = b.getAttribute('data-del-trainer');
        renderTrainersList();
      });
    });
    el.querySelectorAll('[data-del-trainer-no]').forEach(function (b) {
      b.addEventListener('click', function () { trainerDelId = null; renderTrainersList(); });
    });
    el.querySelectorAll('[data-del-trainer-yes]').forEach(function (b) {
      b.addEventListener('click', function () {
        syncDetails();
        draft.trainers = (draft.trainers || []).filter(function (t) { return String(t.id) !== String(b.getAttribute('data-del-trainer-yes')); });
        trainerDelId = null;
        renderSetup();
      });
    });
  }
  function renderTrainerPhoto() {
    var prev = $('t-photo-preview');
    if (!prev) return;
    if (trainerPhoto) { prev.src = trainerPhoto; prev.hidden = false; }
    else { prev.src = ''; prev.hidden = true; }
  }
  function onTrainerPhotoChosen() {
    var input = $('t-photo-file');
    var out = $('t-photo-out');
    var files = (input && input.files) ? Array.prototype.slice.call(input.files) : [];
    if (!files.length) return;
    input.value = '';
    if (out) out.textContent = 'Uploading photo…';
    uploadGymPicture(files[0]).then(function (url) {
      trainerPhoto = url;
      renderTrainerPhoto();
      if (out) out.textContent = 'Photo uploaded — save the trainer to keep it.';
    }).catch(function (err) {
      if (out) out.textContent = 'Could not upload the photo: ' + (err && err.message ? err.message : 'please try again.');
    });
  }
  function collectTrainer() {
    return {
      name: $('t-name').value.trim(),
      specialty: $('t-specialty').value.trim(),
      phone: $('t-phone').value.trim(),
      bio: $('t-bio').value.trim(),
      photo: trainerPhoto || ''
    };
  }
  function saveTrainer() {
    var err = $('t-err');
    var v = collectTrainer();
    if (!v.name) { err.hidden = false; err.textContent = 'Trainer name is required.'; return; }
    err.hidden = true;
    syncDetails();
    if (!draft.trainers) draft.trainers = [];
    if (trainerEditId) {
      v.id = trainerEditId;
      var i = draft.trainers.findIndex(function (t) { return String(t.id) === String(trainerEditId); });
      if (i >= 0) draft.trainers[i] = v;
      trainerEditId = null;
      trainerPhoto = '';
    } else {
      v.id = newId('t');
      draft.trainers.push(v);
      trainerPhoto = '';
    }
    renderSetup();
  }
  function collectDraft() {
    /* EVERY draft field must be here, or Setup save silently drops it.
       Members are NOT edited in Setup — they are operational (join /
       confirm / remove write live data directly) — but they are carried
       through from the loaded draft so saving a draft never wipes them. */
    /* Backfill trainer_id on legacy classes whose trainer was stored as
       a name only, so a rename after this save still follows the
       trainer. Rows whose name no longer matches any trainer keep
       their stored string (the render fallback). */
    (draft.classes || []).forEach(function (c) {
      if (!c.trainer_id && c.trainer) {
        var mt = (draft.trainers || []).filter(function (t) { return t.name === c.trainer; })[0];
        if (mt) c.trainer_id = mt.id;
      }
    });
    return {
      name: $('d-name').value.trim(),
      address: $('d-address').value.trim(),
      phone: $('d-phone').value.trim(),
      email: $('d-email').value.trim(),
      hours: $('d-hours').value.trim(),
      about: $('d-about').value.trim(),
      icon: draft.icon || '',
      plans: draft.plans || [],
      classes: draft.classes || [],
      trainers: draft.trainers || [],
      members: draft.members || []
    };
  }
  function saveDraft(upload) {
    var d = collectDraft();
    var err = $('d-err');
    if (!d.name) { err.hidden = false; err.textContent = 'Gym name is required.'; return; }
    err.hidden = true;
    rpc('save_gym_draft', { p_slug: SLUG, p_u: ownerCreds.u, p_p: ownerCreds.p, p_draft: d })
      .then(function () {
        draft = d;
        draftStatus = 'editing';
        if (!upload) {
          $('d-status').textContent = 'Draft status: editing — saved, not sent yet.';
          return;
        }
        return rpc('submit_gym_draft', { p_slug: SLUG, p_u: ownerCreds.u, p_p: ownerCreds.p }).then(function () {
          draftStatus = directUploadOn ? 'approved' : 'pending';
          $('d-status').textContent = directUploadOn ? 'Draft status: approved — live right away.' : 'Draft status: pending — waiting for Yently to approve it.';
          notifyEmail((directUploadOn ? 'Gym upload — live right away: ' : 'Gym draft for approval: ') + d.name, 'gym_draft', { slug: SLUG, name: d.name, status: directUploadOn ? 'Live right away — no approval needed' : undefined });
        });
      })
      .catch(function (e) { err.hidden = false; err.textContent = 'Error: ' + e.message; });
  }
  function loadDraft() {
    rpc('get_gym_draft', { p_slug: SLUG, p_u: ownerCreds.u, p_p: ownerCreds.p })
      .then(function (d) {
        draft = d || {};
        draftStatus = 'editing';
        /* Direct Upload switch: see the note by directUploadOn. */
        return rpc('direct_upload_enabled', { p_owner_type: 'gym', p_owner_key: SLUG }).then(function (on) {
          directUploadOn = (on === true);
        }).catch(function () { directUploadOn = false; }).then(function () {
          /* Direct Upload trial: the free first month's end date, when
             one is running — null otherwise; any failure leaves it
             null, so the details panel shows no trial line. */
          return rpc('direct_upload_trial_until', { p_owner_type: 'gym', p_owner_key: SLUG }).then(function (until) {
            directUploadTrialUntil = until || null;
          }).catch(function () { directUploadTrialUntil = null; });
        }).then(function () {
          /* Reports switch: see the note by reportsOn. */
          return rpc('reports_enabled', { p_owner_type: 'gym', p_owner_key: SLUG }).then(function (on) {
            reportsOn = (on === true);
          }).catch(function () { reportsOn = false; });
        }).then(function () {
          /* TV Gallery switch: see the note by tvGalleryOn. */
          return rpc('tv_gallery_enabled', { p_owner_type: 'gym', p_owner_key: SLUG }).then(function (on) {
            tvGalleryOn = (on === true);
          }).catch(function () { tvGalleryOn = false; });
        }).then(function () {
          /* Live Chat switch: see the note by chatOn. */
          return rpc('shop_chat_enabled', { p_owner_type: 'gym', p_owner_key: SLUG }).then(function (on) {
            chatOn = (on === true);
          }).catch(function () { chatOn = false; });
        }).then(function () {
          /* Clean Link: whether the shop already has one
             (clean_link_exists, public RPC) — for the Add-ons
             section's Clean Link panel and active list. */
          return rpc('clean_link_exists', { p_system: 'gym', p_slug: SLUG }).then(function (has) {
            hasCleanLink = (has === true);
          }).catch(function () { hasCleanLink = false; });
        }).then(function () {
          /* Remove Branding switch: whether Yently switched the
             "Powered by YENTLY.com" banners off for this shop
             (branding_removed, public RPC) — for the Add-ons
             section's Remove Branding panel and active list. */
          return rpc('branding_removed', { p_owner_type: 'gym', p_owner_key: SLUG }).then(function (on) {
            brandingRemoved = (on === true);
          }).catch(function () { brandingRemoved = false; });
        }).then(function () {
          /* Email notifications switch: whether the owner gets an email
             on every submission (email_notifications_enabled). Fail OPEN:
             any failure leaves them on, so a failed check never silences
             the owner. Yently's own copy is not gated by this switch. */
          return rpc('email_notifications_enabled', { p_owner_type: 'gym', p_owner_key: SLUG }).then(function (on) {
            emailNotifOn = (on !== false);
          }).catch(function () { emailNotifOn = true; });
        });
      })
      .then(function () { renderSetup(); })
      .catch(function (e) {
        var el = $('view-setup');
        el.innerHTML = '<p class="error">Error: ' + esc(e.message) + '</p>';
      });
  }

  /* ---------- start ---------- */
  function init() {
    if (!SLUG) {
      $('site-name').textContent = 'Gym';
      $('view-classes').innerHTML = '<div class="card"><h2>Gym not found</h2><p class="info">This gym page needs your own gym link — ask Yently for it.</p></div>';
      return;
    }
    Promise.all([checkSystemOff(), checkShopOff()]).then(function (res) { var off = res[0] || res[1];
      if (off) {
        systemOff = res[0]; shopOff = res[1];
        $('site-name').textContent = 'Gym';
        $('view-classes').innerHTML = shopOff ? SHOP_OFF_NOTICE : SYSTEM_OFF_NOTICE;
        return;
      }
      loadGym().then(function (d) {
        if (!d) {
          $('site-name').textContent = 'Gym';
          $('view-classes').innerHTML = '<div class="card"><h2>Gym not found</h2><p class="info">No gym with this link yet. Ask Yently to set it up.</p></div>';
          return;
        }
        mountShopChatBubble(d.name, '');
        return rpc('gym_pass_status', { p_slug: SLUG }).then(function (st) {
          passLocked = st === 'locked';
          empUnlocked = !passLocked;
          renderClasses();
        });
      }).catch(function (e) {
        $('view-classes').innerHTML = '<p class="error">Error: ' + esc(e.message) + '</p>';
      });
    });
  }
  resolveSlug().then(function () { init(); });
  initDemoCopy();
})();
