/* Doctor page app — ONE folder for every clinic.
   The clinic comes from its own private link, and its info,
   doctors, and appointments live in the database — there is no data.json
   file here. Every clinic has its own doctors and appointments, but
   they all use this same page.
   Visitors browse the doctors, see the fee and visit length, and book
   an appointment. This page books appointments only — it does not
   diagnose, treat, or give medical advice, and no payment is taken
   online: you pay at the clinic. Appointments are emailed to Yently.
   The Bookings tab needs the clinic's shared employee password
   (one password for all staff, set by the admin; clinics with
   none set stay fully open). Setup needs the owner's own username +
   password. Setup edits save as a draft, and the Upload button sends
   the draft to the admin for approval — approval makes it live
   instantly. Doctors are different: the owner adds, edits, and
   deletes doctors live in Setup, no approval needed. All credentials
   live in memory only: a reload asks again, exactly like the dealer,
   diner, barbershop, and POS pages. */
(function () {
  'use strict';

  /* Second-pass fix (2026-11-18, diner root-cause sweep, mechanism 3):
     Setup sideways scroll. The icon file input has min-width: 180px in
     style.css with no max-width cap, and body has no overflow-x guard.
     style.css is outside this pass's scope, so the guard is injected
     here instead of in the stylesheet. */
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
  var SLUG = String(params.doc || '').toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
  var SLUG_FROM_PATH = false;
  var slugResolved = false;
  if (!SLUG) {
    // Clean link (yently.com/<slug>): the middleware rewrites the
    // page server-side, so location.search is empty in the browser.
    // The shop slug is then the last path segment. Ignore this
    // system's own folder name, so a bare /doctor visit still
    // shows "not found" by design.
    var segs = location.pathname.split('/').filter(function (s) { return s; });
    var lastSeg = (segs[segs.length - 1] || '').toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
    if (lastSeg && lastSeg !== 'doctor') { SLUG = lastSeg; SLUG_FROM_PATH = true; }
  }
  // Clean link (yently.com/<slug>): the name in the link is the CLEAN
  // name, which usually differs from the shop's own slug. The middleware
  // rewrites the page, but the browser address stays clean, so look the
  // clean name up in clean_links (public read) and use the real shop
  // slug. Only runs when the slug came from the path (no ?doc= query).
  // Fails open: any error keeps the path slug, and the shop just shows
  // "not found" as before.
  function resolveSlug() {
    if (!SLUG_FROM_PATH || slugResolved || !SLUG) return Promise.resolve();
    slugResolved = true;
    return fetch(SUPABASE_URL + '/rest/v1/clean_links?slug=eq.' + encodeURIComponent(SLUG) + '&select=shop_slug', {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY }
    }).then(function (res) { return res.ok ? res.json() : []; }).then(function (rows) {
      if (rows && rows[0] && rows[0].shop_slug) SLUG = String(rows[0].shop_slug).toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
    }).catch(function () {});
  }

  /* Public by design: the same publishable key the main AutoFly site ships
     in its own pages. Used only for the database calls below. */
  var SUPABASE_URL = 'https://deykvlxikzwwrygmkdly.supabase.co';
  var SUPABASE_ANON_KEY = 'sb_publishable_e2uwGgFB0SvVQS-TZahArQ_mjypz9Vr';

  var SPECIALTIES = ['General Practice', 'Cardiology', 'Pediatrics', 'Dermatology', 'Other'];

  var clinic = null; // live clinic info + doctors (visitors)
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
    window.ShopChat.mountBubble(wrap, { ownerType: 'doctor', ownerKey: SLUG, shopName: shopName || 'this shop', ownerEmail: ownerEmail || '' });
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
  var ADDONS_SYSTEM = 'doctor';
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
      if (cleanAdd) cleanAdd.onclick = function () { var t = $('setup-addons-clean-type'); window.location.href = '/?add=' + encodeURIComponent(t ? t.value : 'clean:website') + '&shop=doctor&slug=' + encodeURIComponent(SLUG) + '&addon=1'; };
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
          window.ShopChat.mountInbox(inbox, { ownerType: 'doctor', ownerKey: SLUG, creds: { u: ownerCreds.u, p: ownerCreds.p } });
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
      fetch(SUPABASE_URL + '/rest/v1/clean_links?system=eq.doctor&shop_slug=eq.' + encodeURIComponent(SLUG) + '&select=slug', {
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
  var empUnlocked = false; // true once the employee password is entered, or when the clinic has none set
  var passLocked = false;
  var bookings = [];
  var bookingsTimer = null;
  var currentView = 'doctors';
  var doctorEditId = null; // doctor being edited in Setup, null = adding
  var cancelConfirmId = null; // booking id awaiting an in-page cancel confirmation
  var bookingsErr = ''; // last bookings error, shown inline above the list
  var bkSearch = ''; // list search text, kept while typing
  var delBookingId = null; // booking id awaiting an in-page delete confirmation
  var clearBookingsConfirm = false; // true while the clear-all bookings confirmation is showing
  var delConfirmId = null; // doctor id awaiting an in-page delete confirmation
  var specialtyEditName = null; // specialty being renamed in Setup, null = adding
  var delSpecConfirm = null; // specialty name awaiting an in-page delete confirmation
  var pendingBookDoctorId = null; // doctor to preselect in Book
  var bkSelectedTime = ''; // chosen time-slot button ('' = none yet)
  var bkBooked = []; // active appointments that doctor+day: [{time, duration}]
  var bkBookedKey = ''; // doctor|date the bkBooked list belongs to

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* Amounts use thousands separators: $1,200, not $1200.00. Whole
     amounts stay plain ($80); amounts with cents show two decimals. */
  function money(n) {
    var v = Number(n || 0);
    return '$' + v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
  }
  function fmtDT(iso) {
    var d = new Date(iso);
    var p = function (n) { return ('0' + n).slice(-2); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function todayLocal() {
    var d = new Date();
    var p = function (n) { return ('0' + n).slice(-2); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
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
      return rpc('shop_is_visible', { p_system: 'doctor', p_slug: SLUG }).then(function (v) {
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
            if (list[i] && list[i].system === 'doctor' && list[i].visible === false) return true;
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
  /* Best-effort owner email, same shape as the dealer page: the
     table differs per call (appointment, draft approval). */
  /* ---------- Private demo copies (2026-12-26) ----------
     Master demo: banner + "Get your own private copy" button.
     A copy: banner with hours left; notifyEmail is skipped.
     Expired copy: banner says so (cleanup deletes it lazily). */
  var DEMO_SYSTEM = 'doctor';
  var DEMO_MASTER_SLUG = 'demo-doctor';
  var DEMO_PARAM = 'doc';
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
      var div = demoBanner('<b>This is the Yently Doctor demo.</b> ' +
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
  /* Same pattern as the Direct Upload form on the main site: a small
     "?" next to a field label opens a short explanation under the
     label; tap again, or anywhere else, to close it. The popup is
     anchored to the field label (see .direct-help in style.css), so
     it can never run past the page edge and zoom the page on a phone. */
  function helpHtml(text) {
    return '<span class="help"><button type="button" class="help-btn" aria-label="Help">?</button>' +
      '<span class="help-pop" hidden>' + esc(text) + '</span></span>';
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var btn = t.closest('.help-btn');
    if (btn) {
      var pop = btn.parentNode.querySelector('.help-pop');
      var wasHidden = pop ? pop.hidden : true;
      document.querySelectorAll('.help-pop').forEach(function (p) { p.hidden = true; });
      if (pop) pop.hidden = !wasHidden;
      return;
    }
    if (!t.closest('.help')) {
      document.querySelectorAll('.help-pop').forEach(function (p) { p.hidden = true; });
    }
  });
  /* ---------- Icon picture (one small square image) ---------- */
  /* The icon lives in the draft/live data as `icon` — a public URL or ''.
     It is uploaded to the product-images bucket, shrunk to 200px on its
     long edge first (same rules as the shop picture uploads: JPEG 0.8,
     PNGs stay PNG, small pictures untouched, any failure falls back to
     the original file). Same pattern as the dealer, POS, diner,
     barbershop, and employee pages. */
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
  function doctorById(id) {
    return (clinic.doctors || []).filter(function (d) { return String(d.id) === String(id); })[0] || null;
  }
  /* The clinic's own specialties (from get_doctor_live), or the 5
     built-in ones while the clinic has not saved its own list yet. */
  function shopSpecialties() {
    var list = (clinic && clinic.specialties) || [];
    return list.length ? list.slice() : SPECIALTIES.slice();
  }
  function loadClinic() {
    return rpc('get_doctor_live', { p_slug: SLUG }).then(function (d) {
      clinic = d;
      setHeader();
      return d;
    });
  }

  /* ---------- views ---------- */
  function show(view) {
    currentView = view;
    if (view !== 'setup') stopShopChat();
    ['doctors', 'book', 'bookings', 'setup'].forEach(function (v) {
      var el = $('view-' + v);
      if (el) el.hidden = v !== view;
    });
    var tabs = document.querySelectorAll('#tabs button');
    tabs.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === view); });
    if (bookingsTimer) { clearInterval(bookingsTimer); bookingsTimer = null; }
    if (view === 'doctors') renderDoctors();
    if (view === 'book') renderBook();
    if (view === 'bookings') { renderBookings(); bookingsTimer = setInterval(function () { if (currentView === 'bookings' && empUnlocked) loadBookings(true); }, 5000); }
    if (view === 'setup') renderSetup();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { show(b.getAttribute('data-view')); });
  });
  $('to-top').addEventListener('click', function () { window.scrollTo(0, 0); });

  function setHeader() {
    $('site-name').textContent = clinic ? clinic.name : 'Doctor';
    renderHeaderIcon(clinic && clinic.icon ? clinic.icon : '');
    $('site-about').innerHTML = clinic
      ? [esc(clinic.address), esc(clinic.phone)].filter(Boolean).join('<br>')
      : '';
    $('site-footer').innerHTML = clinic
      ? [esc(clinic.address), esc(clinic.phone)].filter(Boolean).join('<br>') + '<br>' + YENTLY_BADGE_HTML
      : YENTLY_BADGE_HTML;
    showYentlyBadgeTop();
    hideYentlyBadgeIfRemoved();
    document.title = (clinic ? clinic.name : 'Doctor') + ' — Doctor booking';
  }

  /* ---------- Doctors (public list) ---------- */
  function renderDoctors() {
    var el = $('view-doctors');
    if (!clinic) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    var h = '<h2>' + esc(clinic.name) + '</h2>';
    if (clinic.about) h += '<p class="info">' + esc(clinic.about) + '</p>';
    if (clinic.address || clinic.phone || clinic.hours) {
      h += '<div class="card info">';
      if (clinic.address) h += '<p>📍 ' + esc(clinic.address) + '</p>';
      if (clinic.phone) h += '<p>📞 ' + esc(clinic.phone) + '</p>';
      if (clinic.hours) h += '<p>🕐 ' + esc(clinic.hours) + '</p>';
      h += '</div>';
    }
    var doctors = clinic.doctors || [];
    if (!doctors.length) {
      h += '<div class="card"><p class="info">No doctors listed yet — the owner adds doctors in Setup.</p></div>';
      el.innerHTML = h;
      return;
    }
    h += '<div class="item-grid">';
    doctors.forEach(function (d) {
      h += '<div class="item-card">' +
        '<span class="cat">' + esc(d.specialty || 'Other') + '</span>' +
        '<h3>' + esc(d.name) + '</h3>' +
        (d.description ? '<p class="info">' + esc(d.description) + '</p>' : '') +
        '<span class="price">' + money(d.price) + '</span>' +
        '<span class="stock">about ' + esc(d.duration) + ' min</span>' +
        '<div class="row doc-actions"><button data-book="' + d.id + '">Book with this doctor</button></div>' +
        '</div>';
    });
    h += '</div>';
    h += '<div class="card"><p class="info">Pick a doctor above, or book from the <b>Book</b> tab. Pay at the clinic — no payment is taken online, and this page does not give medical advice.</p></div>';
    el.innerHTML = h;
    el.querySelectorAll('[data-book]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        pendingBookDoctorId = Number(btn.getAttribute('data-book'));
        show('book');
      });
    });
  }

  /* ---------- Booking slots (mirrors Barber) ----------
     Settings live in the clinic JSON as booking (draft -> live);
     get_doctor_live returns them. Defaults: 30-min slots,
     09:00-18:30 (keeps the old last 6:00 PM start), no closed
     days (the old page allowed Sundays), 1 hour notice. The
     server re-checks inside place_doctor_appointment. */
  function bookingSettings(src) {
    var b = (src && src.booking) || {};
    function num(v, d) { var n = Number(v); return isFinite(n) && n > 0 ? n : d; }
    function tm(v, d) { return /^\d{2}:\d{2}$/.test(v || '') ? v : d; }
    var slot = num(b.slotMinutes, 30);
    if ([15, 20, 30, 45, 60].indexOf(slot) === -1) slot = 30;
    return {
      slotMinutes: slot,
      open: tm(b.open, '09:00'),
      close: tm(b.close, '18:30'),
      lunchStart: tm(b.lunchStart, ''),
      lunchEnd: tm(b.lunchEnd, ''),
      closedDays: Array.isArray(b.closedDays) ? b.closedDays.map(Number) : [],
      minNoticeMinutes: b.minNoticeMinutes == null ? 60 : Math.max(0, Number(b.minNoticeMinutes) || 0)
    };
  }
  function toMin(t) {
    var m = String(t || '').match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])?$/);
    if (!m) return -1;
    var h = Number(m[1]);
    if (m[3]) { h = h % 12; if (m[3].toLowerCase() === 'pm') h += 12; }
    return h * 60 + Number(m[2]);
  }
  function fmtMin(min) {
    var h = Math.floor(min / 60), mm = min % 60;
    var ap = h >= 12 ? 'PM' : 'AM'; var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + (mm < 10 ? '0' : '') + mm + ' ' + ap;
  }
  function renderTimeSlots() {
    var box = $('bk-times');
    if (!box) return;
    var cfg = bookingSettings(clinic);
    var d = doctorById($('bk-doctor') ? $('bk-doctor').value : '');
    var date = $('bk-date') ? $('bk-date').value : '';
    if (!d) { box.innerHTML = '<p class="info">Pick a doctor first to see available times.</p>'; return; }
    if (!date) { box.innerHTML = '<p class="info">Pick a date to see available times.</p>'; return; }
    var dow = new Date(date + 'T12:00:00').getDay();
    if (cfg.closedDays.indexOf(dow) !== -1) {
      bkSelectedTime = '';
      box.innerHTML = '<p class="info">Closed that day — please pick another date.</p>';
      return;
    }
    if (bkBookedKey !== d.name + '|' + date) { box.innerHTML = '<p class="info">Loading times…</p>'; return; }
    var dur = Number(d.duration) > 0 ? Number(d.duration) : cfg.slotMinutes;
    var open = toMin(cfg.open), close = toMin(cfg.close);
    var lunchS = cfg.lunchStart ? toMin(cfg.lunchStart) : -1;
    var lunchE = cfg.lunchEnd ? toMin(cfg.lunchEnd) : -1;
    var now = new Date();
    var earliest = date === todayLocal() ? now.getHours() * 60 + now.getMinutes() + cfg.minNoticeMinutes : -1;
    var html = '', any = false;
    for (var t = open; t + dur <= close; t += cfg.slotMinutes) {
      if (lunchS >= 0 && lunchE > lunchS && t < lunchE && lunchS < t + dur) continue;
      if (t < earliest) continue;
      any = true;
      var free = !bkBooked.some(function (b) {
        var bs = toMin(b.time), bd = Number(b.duration) > 0 ? Number(b.duration) : 30;
        return bs >= 0 && bs < t + dur && t < bs + bd;
      });
      var time = fmtMin(t);
      if (!free && bkSelectedTime === time) bkSelectedTime = '';
      html += '<button type="button" class="slot-btn' + (bkSelectedTime === time ? ' selected' : '') + '" data-slot="' + time + '"' + (free ? '' : ' disabled') + '>' + time + '</button>';
    }
    if (!any) { box.innerHTML = '<p class="info">No times left that day — please pick another date.</p>'; return; }
    box.innerHTML = '<div class="slot-grid">' + html + '</div>' +
      '<p class="info">Grey times are already booked for this doctor.</p>';
    box.querySelectorAll('[data-slot]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        bkSelectedTime = btn.getAttribute('data-slot');
        renderTimeSlots();
      });
    });
  }
  function refreshBookedSlots() {
    var d = doctorById($('bk-doctor') ? $('bk-doctor').value : '');
    var date = $('bk-date') ? $('bk-date').value : '';
    if (!d || !date) { renderTimeSlots(); return; }
    bkBookedKey = '';
    renderTimeSlots();
    rpc('list_doctor_booked_slots', { p_slug: SLUG, p_doctor: d.name, p_date: date }).then(function (rows) {
      bkBooked = rows || [];
      bkBookedKey = d.name + '|' + date;
      renderTimeSlots();
    }).catch(function () {
      bkBooked = [];
      bkBookedKey = d.name + '|' + date;
      renderTimeSlots();
    });
  }
  /* ---------- Book (public form) ---------- */
  function renderBook() {
    var el = $('view-book');
    if (!clinic) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    var doctors = clinic.doctors || [];
    var h = '<h2>Book an appointment — ' + esc(clinic.name) + '</h2><div class="card direct-help">' +
      '<div class="note">Pay at the clinic. Booking here reserves your appointment — no payment is taken online, and this page does not give medical advice.</div>' +
      '<span class="field-label">Doctor ' + helpHtml('Pick the doctor you want to see. The fee and visit length are shown next to each name.') + '</span>' +
      '<select id="bk-doctor">' +
      (doctors.length
        ? '<option value="">Choose a doctor</option>' + doctors.map(function (d) { return '<option value="' + d.id + '"' + (String(pendingBookDoctorId) === String(d.id) ? ' selected' : '') + '>' + esc(d.name) + ' — ' + esc(d.specialty || 'Other') + ' — ' + money(d.price) + '</option>'; }).join('')
        : '<option value="">No doctors yet</option>') +
      '</select>' +
      '<span class="field-label">Your name ' + helpHtml('Your full name, so the clinic knows who the appointment is for.') + '</span>' +
      '<input id="bk-name" type="text" placeholder="Full name">' +
      '<span class="field-label">Phone ' + helpHtml('A phone number the clinic can reach you on to confirm or change the appointment.') + '</span>' +
      '<input id="bk-phone" type="tel" placeholder="Phone number">' +
      '<span class="field-label">Your email (optional) ' + helpHtml('Optional — the clinic can send you a confirmation here.') + '</span>' +
      '<input id="bk-email" type="email" placeholder="Email address">' +
      '<span class="field-label">Date ' + helpHtml('Pick the day you want to come in.') + '</span>' +
      '<input id="bk-date" type="date" value="' + todayLocal() + '">' +
      '<span class="field-label">Time ' + helpHtml('Pick an available time. Grey times are already booked for this doctor.') + '</span>' +
      '<div id="bk-times"></div>' +
      '<span class="field-label">Reason for visit (optional) ' + helpHtml('Optional — a short reason for your visit, so the doctor is ready.') + '</span>' +
      '<textarea id="bk-note" rows="3"></textarea>' +
      '<div class="row"><button id="bk-go">Confirm booking</button><button id="bk-clear" class="secondary">Clear</button></div>' +
      '<p class="error" id="bk-err" hidden></p>' +
      '<div id="bk-out" style="margin-top:12px"></div></div>';
    el.innerHTML = h;
    pendingBookDoctorId = null;
    bkSelectedTime = '';
    $('bk-doctor').addEventListener('change', function () { bkSelectedTime = ''; refreshBookedSlots(); });
    $('bk-date').addEventListener('change', function () { bkSelectedTime = ''; refreshBookedSlots(); });
    refreshBookedSlots();
    $('bk-go').addEventListener('click', function () {
      var err = $('bk-err');
      var out = $('bk-out');
      var d = doctorById($('bk-doctor').value);
      var name = $('bk-name').value.trim();
      var phone = $('bk-phone').value.trim();
      var email = $('bk-email').value.trim();
      var date = $('bk-date').value;
      var time = bkSelectedTime;
      var note = $('bk-note').value.trim();
      if (!d) { err.hidden = false; err.textContent = 'Pick a doctor first.'; return; }
      if (!name) { err.hidden = false; err.textContent = 'Your name is required.'; return; }
      if (!phone) { err.hidden = false; err.textContent = 'Your phone number is required.'; return; }
      if (!date) { err.hidden = false; err.textContent = 'Pick a date.'; return; }
      if (!time) { err.hidden = false; err.textContent = 'Pick an available time.'; return; }
      err.hidden = true;
      rpc('place_doctor_appointment', { p_slug: SLUG, p_doctor: d.name, p_name: name, p_phone: phone, p_email: email, p_date: date, p_time: time, p_note: note }).then(function (res) {
        var bid = (res && typeof res === 'object') ? (res.id != null ? res.id : res.booking_id) : res;
        var ref = 'AP-' + String(bid).padStart(6, '0');
        out.innerHTML = '<div class="receipt"><h3>Booking confirmed</h3>' +
          '<p><strong>Reference:</strong> ' + esc(ref) + '<br>' +
          '<strong>Doctor:</strong> ' + esc(d.name) + ' — ' + money(d.price) + ' (about ' + esc(d.duration) + ' min)<br>' +
          '<strong>When:</strong> ' + esc(date) + ' at ' + esc(time) + '<br>' +
          '<strong>Name:</strong> ' + esc(name) + '<br>' +
          '<strong>Phone:</strong> ' + esc(phone) + '</p>' +
          '<p class="hint">Pay at the clinic. Find this booking any time in the Bookings tab.</p>' +
          '<p id="bk-mail" class="hint">Sending the clinic a copy…</p></div>';
        notifyEmail('Doctor appointment: ' + d.name, 'doctor_booking', { slug: SLUG, name: name, phone: phone, email: email, doctor: d.name, date: date, time: time, note: note });
      }).catch(function (e) {
        err.hidden = false;
        err.textContent = 'Error: ' + e.message;
      });
    });
    $('bk-clear').addEventListener('click', function () {
      var doc = $('bk-doctor'); if (doc) doc.selectedIndex = 0;
      $('bk-name').value = ''; $('bk-phone').value = ''; $('bk-email').value = '';
      $('bk-date').value = todayLocal();
      bkSelectedTime = ''; refreshBookedSlots();
      $('bk-note').value = '';
      $('bk-err').hidden = true; $('bk-out').innerHTML = '';
    });
  }

  /* ---------- Bookings (employee password) ---------- */
  function empGate(el, heading, after) {
    el.innerHTML = '<h2>' + heading + '</h2><div class="card">' +
      '<p class="info">Enter the employee password for this clinic to see bookings.</p>' +
      '<label>Employee password</label><input id="emp-pass" type="password" autocomplete="current-password">' +
      '<div class="row"><button id="emp-go">Unlock</button></div>' +
      '<p class="error" id="emp-err" hidden></p></div>';
    $('emp-go').addEventListener('click', function () {
      var pw = $('emp-pass').value;
      rpc('check_doctor_employee_pass', { p_slug: SLUG, p_password: pw }).then(function (ok) {
        if (!ok) {
          var e = $('emp-err');
          e.hidden = false;
          e.textContent = 'Wrong employee password.';
          return;
        }
        empPass = pw;
        empUnlocked = true;
        after();
      }).catch(function (err) {
        var e = $('emp-err');
        e.hidden = false;
        e.textContent = 'Error: ' + err.message;
      });
    });
  }
  function loadBookings(quiet) {
    return rpc('list_doctor_bookings', { p_slug: SLUG, p_epass: empPass }).then(function (d) {
      bookings = d || [];
      if (currentView === 'bookings') renderBookingsList();
      return bookings;
    }).catch(function (e) { if (!quiet) throw e; });
  }
  function renderBookings() {
    var el = $('view-bookings');
    if (!clinic) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    if (passLocked && !empUnlocked) { empGate(el, 'Bookings', renderBookings); return; }
    el.innerHTML = '<h2>Bookings — ' + esc(clinic.name) + '</h2><p class="info">Appointments refresh on their own every few seconds.</p><div class="card search-bar"><input id="bk-search" type="text" placeholder="Search appointments by name, phone, email, doctor or anything\u2026" value="' + esc(bkSearch) + '"></div><div id="bookings-list"><p class="info">Loading…</p></div>';
    $('bk-search').addEventListener('input', function (e) { bkSearch = e.target.value; renderBookingsList(); });
    loadBookings().catch(function (e) {
      var l = $('bookings-list');
      if (l) l.innerHTML = '<p class="error">Error: ' + esc(e.message) + '</p>';
    });
  }
  function bookingDetails(b) {
    var d = b.data || {};
    var lines = [];
    if (d.doctor) lines.push('Doctor: <b>' + esc(d.doctor) + '</b>');
    if (d.date) lines.push('When: ' + esc(d.date) + (d.time ? ' at ' + esc(d.time) : ''));
    if (d.name) lines.push('<b>' + esc(d.name) + '</b>');
    if (d.phone) lines.push('Phone: ' + esc(d.phone));
    if (d.email) lines.push('Email: ' + esc(d.email));
    if (d.note) lines.push('Reason: ' + esc(d.note));
    return lines.join('<br>');
  }
  function renderBookingsList() {
    var el = $('bookings-list');
    if (!el) return;
    if (!bookings.length) { el.innerHTML = '<div class="card"><p class="info">No bookings yet.</p></div>'; return; }
    var q = bkSearch.trim().toLowerCase();
    var shown = !q ? bookings : bookings.filter(function (b) {
      var d = b.data || {};
      var hay = [bookingDetails(b).replace(/<[^>]+>/g, ' '), 'AP-' + b.id, 'AP-' + String(b.id).padStart(6, '0'), b.status, fmtDT(b.created_at), JSON.stringify(Object.keys(d).map(function (k) { return d[k]; }))]
        .map(function (x) { return String(x == null ? '' : x).toLowerCase(); }).join(' ');
      return hay.indexOf(q) !== -1;
    });
    if (q && !shown.length) { el.innerHTML = '<div class="card"><p class="info">No appointments match that search.</p></div>'; return; }
    var h = '';
    var finishedCount = bookings.filter(function (b) { return b.status === 'done' || b.status === 'cancelled'; }).length;
    var stayingCount = bookings.length - finishedCount;
    if (bookingsErr) h += '<p class="error">' + esc(bookingsErr) + '</p>';
    if (clearBookingsConfirm) {
      h += '<p><b>Clear all ' + finishedCount + ' finished appointment' + (finishedCount === 1 ? '' : 's') + '?</b> ' + stayingCount + ' active appointment' + (stayingCount === 1 ? '' : 's') + ' will stay.</p><div class="row"><button class="small danger" data-clear-bookings-yes>Yes, clear all</button><button class="small secondary" data-clear-bookings-no>Keep them</button></div>';
    } else {
      h += '<div class="row"><button class="small danger" data-clear-bookings>Clear all appointments</button></div>';
    }
    shown.forEach(function (b) {
      var delBtn = (delBookingId === b.id
        ? '<span><b>Delete this appointment?</b> <button class="small danger" data-del-booking-yes="' + b.id + '" data-kind="appointment">Yes, delete</button> <button class="small secondary" data-del-booking-no="' + b.id + '">Keep it</button></span>'
        : '<button class="small danger" data-del-booking="' + b.id + '">Delete</button>');
      h += '<div class="card"><h3>Appointment #' + esc(b.id) +
        (b.status && b.status !== 'active' ? ' <span class="voided">(' + esc(b.status) + ')</span>' : '') + '</h3>' +
        '<p class="info">' + esc(fmtDT(b.created_at)) + '</p>' +
        '<p>' + bookingDetails(b) + '</p>' +
        (b.status === 'active'
          ? (cancelConfirmId === b.id
            ? '<p><b>Cancel this booking?</b></p><div class="row"><button class="small danger" data-cancel-yes="' + b.id + '" data-kind="appointment">Yes, cancel</button><button class="small secondary" data-cancel-no="' + b.id + '">Keep it</button></div>'
            : '<div class="row"><button class="small" data-done="' + b.id + '" data-kind="appointment">Mark done</button><button class="small danger" data-cancel="' + b.id + '" data-kind="appointment">Cancel</button>' + delBtn + '</div>')
          : '<div class="row">' + delBtn + '</div>') +
        '</div>';
    });
    el.innerHTML = h;
    el.querySelectorAll('[data-done]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = Number(btn.getAttribute('data-done'));
        var kind = btn.getAttribute('data-kind');
        btn.disabled = true;
        rpc('update_doctor_booking', { p_slug: SLUG, p_epass: empPass, p_kind: kind, p_id: id, p_status: 'done' })
          .then(function () { bookingsErr = ''; return loadBookings(); })
          .catch(function (e) { bookingsErr = 'Error: ' + e.message; renderBookingsList(); });
      });
    });
    el.querySelectorAll('[data-cancel]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        cancelConfirmId = Number(btn.getAttribute('data-cancel'));
        delBookingId = null;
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
        var kind = btn.getAttribute('data-kind');
        btn.disabled = true;
        rpc('update_doctor_booking', { p_slug: SLUG, p_epass: empPass, p_kind: kind, p_id: id, p_status: 'cancelled' })
          .then(function () { cancelConfirmId = null; bookingsErr = ''; return loadBookings(); })
          .catch(function (e) { cancelConfirmId = null; bookingsErr = 'Error: ' + e.message; renderBookingsList(); });
      });
    });
    el.querySelectorAll('[data-del-booking]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        delBookingId = Number(btn.getAttribute('data-del-booking'));
        cancelConfirmId = null;
        bookingsErr = '';
        renderBookingsList();
      });
    });
    el.querySelectorAll('[data-del-booking-no]').forEach(function (btn) {
      btn.addEventListener('click', function () { delBookingId = null; renderBookingsList(); });
    });
    el.querySelectorAll('[data-del-booking-yes]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = Number(btn.getAttribute('data-del-booking-yes'));
        var kind = btn.getAttribute('data-kind');
        btn.disabled = true;
        rpc('delete_doctor_booking', { p_slug: SLUG, p_epass: empPass, p_kind: kind, p_id: id })
          .then(function () { delBookingId = null; bookingsErr = ''; return loadBookings(); })
          .catch(function (e) { delBookingId = null; bookingsErr = 'Error: ' + e.message; renderBookingsList(); });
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
        rpc('clear_doctor_bookings', { p_slug: SLUG, p_epass: empPass })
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
  var REPORTS_SYSTEM = 'doctor';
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
    if (!clinic && !systemOff && !shopOff) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    if (!ownerCreds) {
      el.innerHTML = (shopOff ? SHOP_OFF_SETUP_NOTICE : systemOff ? SYSTEM_OFF_SETUP_NOTICE : '') + '<h2>Setup</h2><div class="card">' +
        '<p class="info">Enter the username and password Yently gave this clinic.</p>' +
        '<label>Username</label><input id="st-user" type="text" autocomplete="username">' +
        '<label>Password</label><input id="st-pass" type="password" autocomplete="current-password">' +
        '<div class="row"><button id="st-go">Log in</button></div>' +
        '<p class="error" id="st-err" hidden></p></div>';
      $('st-go').addEventListener('click', function () {
        var u = $('st-user').value.trim();
        var p = $('st-pass').value;
        rpc('check_doctor_login', { p_slug: SLUG, p_u: u, p_p: p }).then(function (ok) {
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
    var specOpts = function (sel) {
      var list = (draft && draft.specialties && draft.specialties.length) ? draft.specialties.slice() : shopSpecialties();
      /* A doctor whose specialty was deleted from the list keeps it:
         include it so editing that doctor does not silently change it. */
      if (sel && list.indexOf(sel) === -1) list = [sel].concat(list);
      return list.map(function (s) {
        return '<option value="' + esc(s) + '"' + (s === sel ? ' selected' : '') + '>' + esc(s) + '</option>';
      }).join('');
    };
    var h = (shopOff ? SHOP_OFF_SETUP_NOTICE : systemOff ? SYSTEM_OFF_SETUP_NOTICE : '') + '<h2>Setup — ' + esc(clinic ? clinic.name : 'Doctor') + '</h2>' +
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
      '<p class="info" id="setup-email-notif-info">' + (emailNotifOn ? 'On — you get an email every time someone books an appointment on your page.' : 'Off — you will not get emails when someone books an appointment.') + '</p>' +
      '<div class="row"><button type="button" id="setup-email-notif-on" class="secondary">Turn on</button> <button type="button" id="setup-email-notif-off" class="secondary">Turn off</button></div>' +
      '<p class="info" id="setup-email-notif-out"></p></div>' +
      '<div class="card"><h3>Clinic details</h3>' +
      '<p class="info">' + (directUploadOn ? 'Direct Upload is on for this page — your changes go live the moment you upload them.' : 'Changes save as a draft. Upload for approval and the admin makes them live.') + '</p>' +
      '<label>Clinic name</label><input id="d-name" type="text" value="' + esc(draft.name || '') + '">' +
      '<label>Icon picture</label>' +
      '<div class="icon-field">' +
      '<img id="setup-icon-preview" class="icon-preview" src="' + esc(draft.icon || '') + '" alt=""' + (draft.icon ? '' : ' hidden') + '>' +
      '<input id="setup-icon-file" type="file" accept="image/*">' +
      '<button type="button" id="setup-icon-remove" class="small secondary">Remove icon</button>' +
      '</div>' +
      '<p class="info" id="setup-icon-out">One small picture shown next to the clinic name. It is shrunk to 200px before uploading.</p>' +
      '<label>Address</label><input id="d-address" type="text" value="' + esc(draft.address || '') + '">' +
      '<label>Phone</label><input id="d-phone" type="tel" value="' + esc(draft.phone || '') + '">' +
      '<label>Hours</label><input id="d-hours" type="text" value="' + esc(draft.hours || '') + '">' +
      '<label>About</label><textarea id="d-about">' + esc(draft.about || '') + '</textarea>' +
      '</div>' +
      '<div class="card"><h3>Doctors</h3>' +
      '<p class="info">Doctors are part of your draft — add or edit them below, then use Save draft or Upload for approval at the bottom of this page.</p>' +
      '<div id="doctors-list"></div>' +
      '<h3 id="doctor-form-title">Add a doctor</h3>' +
      '<label>Doctor name</label><input id="dc-name" type="text" placeholder="e.g. Dr. Robin Fox">' +
      '<label>Specialty</label><select id="dc-spec">' + specOpts('Other') + '</select>' +
      '<label>Consultation fee ($)</label><input id="dc-price" type="number" min="0" step="0.01" inputmode="decimal">' +
      '<label>Duration (minutes)</label><input id="dc-dur" type="number" min="1" step="1" inputmode="numeric" value="30">' +
      '<label>Description</label><textarea id="dc-desc"></textarea>' +
      '<div class="row"><button id="dc-save">Save doctor</button>' +
      '<button id="dc-cancel" class="secondary" hidden>Cancel edit</button></div>' +
      '<p class="error" id="dc-err" hidden></p></div>' +
      '<div class="card"><h3>Specialties</h3>' +
      '<p class="info">Specialties are part of your draft too — they are the choices in the Specialty list when you add or edit a doctor. Save or upload the whole page at the bottom to make them live.</p>' +
      '<div id="specialties-list"></div>' +
      '<h3 id="specialty-form-title">Add a specialty</h3>' +
      '<label>Specialty name</label><input id="sp-name" type="text" placeholder="e.g. Neurology">' +
      '<div class="row"><button id="sp-save">Add specialty</button>' +
      '<button id="sp-cancel" class="secondary" hidden>Cancel</button></div>' +
      '<p class="error" id="sp-err" hidden></p></div>' +
      '<div class="card"><h3>Booking times</h3>' +
      '<p class="info">Customers pick from these times; a time already booked for a doctor is greyed out and cannot be booked twice. Changes save with the draft below.</p>' +
      '<label>Appointment slots</label><select id="setup-bk-slot">' +
      [15, 20, 30, 45, 60].map(function (n) { return '<option value="' + n + '"' + (bookingSettings(draft).slotMinutes === n ? ' selected' : '') + '>Every ' + n + ' minutes</option>'; }).join('') +
      '</select>' +
      '<label>First appointment</label><input id="setup-bk-open" type="time" value="' + bookingSettings(draft).open + '">' +
      '<label>Closing time (last visit must end by)</label><input id="setup-bk-close" type="time" value="' + bookingSettings(draft).close + '">' +
      '<label>Lunch break start (optional)</label><input id="setup-bk-lunch-start" type="time" value="' + bookingSettings(draft).lunchStart + '">' +
      '<label>Lunch break end (optional)</label><input id="setup-bk-lunch-end" type="time" value="' + bookingSettings(draft).lunchEnd + '">' +
      '<label>Minimum notice (minutes)</label><input id="setup-bk-notice" type="number" min="0" step="15" inputmode="numeric" value="' + bookingSettings(draft).minNoticeMinutes + '">' +
      '<label>Closed days</label><div class="row">' +
      ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(function (name, i) {
        return '<label style="display:inline-flex;gap:4px;align-items:center;margin-right:10px;"><input type="checkbox" data-closed-day="' + i + '"' + (bookingSettings(draft).closedDays.indexOf(i) !== -1 ? ' checked' : '') + '> ' + name + '</label>';
      }).join('') +
      '</div></div>' +
      '<div class="card"><h3>Save your changes</h3>' +
      '<p class="info">This sends the whole page for approval — clinic details, doctors and specialties together.</p>' +
      '<div class="row"><button id="d-save">Save draft</button>' +
      '<button id="d-upload" class="secondary">' + (directUploadOn ? 'Upload — goes live right away' : 'Upload for approval') + '</button></div>' +
      '<p class="info" id="d-status">Draft status: ' + esc(draftStatus) + (draftStatus === 'pending' ? ' — waiting for Yently to approve it.' : draftStatus === 'approved' ? ' — approved, live now.' : ' — not sent yet.') + '</p>' +
      '<p class="error" id="d-err" hidden></p>' +
      '</div>';
    el.innerHTML = h;
    /* Add-ons section: the ☰ menu, the details panel and the
       active list (see renderAddonsSection). Replaces the old
       one-line-per-add-on Setup lines and the Chats card. */
    renderAddonsSection();
    renderDoctorsList();
    renderSpecialtiesList();
    $('d-save').addEventListener('click', function () { saveDraft(false); });
    $('d-upload').addEventListener('click', function () { saveDraft(true); });
    $('dc-save').addEventListener('click', saveDoctor);
    $('dc-cancel').addEventListener('click', function () { doctorEditId = null; renderSetup(); });
    $('sp-save').addEventListener('click', saveSpecialty);
    $('sp-cancel').addEventListener('click', function () { specialtyEditName = null; renderSetup(); });
    wireIconField();
    /* Email notifications: On/Off saved on their own — not part of
       the doctors draft. The switch only gates the owner's copy; Yently
       always gets one. */
    var emailNotifInfo = function () {
      var info = $('setup-email-notif-info');
      if (info) info.textContent = emailNotifOn ? 'On — you get an email every time someone books an appointment on your page.' : 'Off — you will not get emails when someone books an appointment.';
      var onBtn = $('setup-email-notif-on');
      var offBtn = $('setup-email-notif-off');
      if (onBtn) onBtn.disabled = emailNotifOn;
      if (offBtn) offBtn.disabled = !emailNotifOn;
    };
    emailNotifInfo();
    var emailNotifSave = function (on) {
      var out = $('setup-email-notif-out');
      if (out) out.textContent = 'Saving…';
      rpc('set_email_notifications', { p_owner_type: 'doctor', p_owner_key: SLUG, p_enabled: on, p_u: ownerCreds.u, p_p: ownerCreds.p }).then(function () {
        emailNotifOn = on;
        emailNotifInfo();
        if (out) out.textContent = on ? 'Email notifications turned on — you will get an email on every booking.' : 'Email notifications turned off — you will not get booking emails.';
      }).catch(function (err) {
        if (out) out.textContent = 'Could not save: ' + err.message;
      });
    };
    var emailOnBtn = $('setup-email-notif-on');
    if (emailOnBtn) emailOnBtn.addEventListener('click', function () { emailNotifSave(true); });
    var emailOffBtn = $('setup-email-notif-off');
    if (emailOffBtn) emailOffBtn.addEventListener('click', function () { emailNotifSave(false); });
  }
  function renderDoctorsList() {
    var el = $('doctors-list');
    if (!el) return;
    var doctors = (draft && draft.doctors) || [];
    if (!doctors.length) { el.innerHTML = '<p class="info">No doctors yet.</p>'; return; }
    var h = '';
    doctors.forEach(function (d) {
      h += '<div class="cart-line"><div><b>' + esc(d.name) + '</b><br><span class="info">' + esc(d.specialty || 'Other') + ' · ' + money(d.price) + ' · about ' + esc(d.duration) + ' min</span></div>' +
        '<div class="row"><button class="small secondary" data-edit="' + d.id + '">Edit</button>' +
        (delConfirmId === d.id
          ? '<span><b>Delete "' + esc(d.name) + '"?</b> <button class="small danger" data-del-yes="' + d.id + '">Yes, delete</button> <button class="small secondary" data-del-no="' + d.id + '">Keep it</button></span>'
          : '<button class="small danger" data-del="' + d.id + '">Delete</button>') + '</div></div>';
    });
    el.innerHTML = h;
    el.querySelectorAll('[data-edit]').forEach(function (b) {
      b.addEventListener('click', function () {
        var d = ((draft && draft.doctors) || []).filter(function (x) { return String(x.id) === String(b.getAttribute('data-edit')); })[0] || null;
        if (!d) return;
        doctorEditId = d.id;
        $('dc-name').value = d.name || '';
        $('dc-spec').value = d.specialty || 'Other';
        $('dc-price').value = d.price == null ? '' : d.price;
        $('dc-dur').value = d.duration == null ? '' : d.duration;
        $('dc-desc').value = d.description || '';
        $('doctor-form-title').textContent = 'Edit doctor — ' + d.name;
        $('dc-cancel').hidden = false;
        window.scrollTo(0, document.getElementById('doctor-form-title').offsetTop - 80);
      });
    });
    el.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        delConfirmId = Number(b.getAttribute('data-del'));
        renderDoctorsList();
      });
    });
    el.querySelectorAll('[data-del-no]').forEach(function (b) {
      b.addEventListener('click', function () { delConfirmId = null; renderDoctorsList(); });
    });
    el.querySelectorAll('[data-del-yes]').forEach(function (b) {
      b.addEventListener('click', function () {
        var d = ((draft && draft.doctors) || []).filter(function (x) { return String(x.id) === String(b.getAttribute('data-del-yes')); })[0] || null;
        if (!d) return;
        /* Draft-only: the doctor leaves the draft; approval removes it live. */
        draft.doctors = (draft.doctors || []).filter(function (x) { return String(x.id) !== String(d.id); });
        delConfirmId = null;
        renderSetup();
      });
    });
  }
  function collectDraft() {
    return {
      name: $('d-name').value.trim(),
      address: $('d-address').value.trim(),
      phone: $('d-phone').value.trim(),
      hours: $('d-hours').value.trim(),
      about: $('d-about').value.trim(),
      icon: draft.icon || '',
      doctors: (draft.doctors || []).slice(),
      specialties: (draft.specialties || []).slice(),
      booking: {
        slotMinutes: Number($('setup-bk-slot').value) || 30,
        open: $('setup-bk-open').value || '09:00',
        close: $('setup-bk-close').value || '18:30',
        lunchStart: $('setup-bk-lunch-start').value || '',
        lunchEnd: $('setup-bk-lunch-end').value || '',
        minNoticeMinutes: Number($('setup-bk-notice').value) || 0,
        closedDays: Array.prototype.slice.call(document.querySelectorAll('[data-closed-day]:checked')).map(function (c) { return Number(c.getAttribute('data-closed-day')); })
      }
    };
  }
  function saveDraft(upload) {
    var d = collectDraft();
    var err = $('d-err');
    if (!d.name) { err.hidden = false; err.textContent = 'Clinic name is required.'; return; }
    err.hidden = true;
    rpc('save_doctor_draft', { p_slug: SLUG, p_u: ownerCreds.u, p_p: ownerCreds.p, p_draft: d })
      .then(function () {
        draft = d;
        draftStatus = 'editing';
        if (!upload) {
          $('d-status').textContent = 'Draft status: editing — saved, not sent yet.';
          return;
        }
        return rpc('submit_doctor_draft', { p_slug: SLUG, p_u: ownerCreds.u, p_p: ownerCreds.p }).then(function () {
          draftStatus = directUploadOn ? 'approved' : 'pending';
          $('d-status').textContent = directUploadOn ? 'Draft status: approved — live right away.' : 'Draft status: pending — waiting for Yently to approve it.';
          notifyEmail((directUploadOn ? 'Doctor upload — live right away: ' : 'Doctor draft for approval: ') + d.name, 'doctor_draft', { slug: SLUG, name: d.name, status: directUploadOn ? 'Live right away — no approval needed' : undefined });
        });
      })
      .catch(function (e) { err.hidden = false; err.textContent = 'Error: ' + e.message; });
  }
  function collectDoctor() {
    var price = $('dc-price').value.trim();
    var dur = $('dc-dur').value.trim();
    return {
      name: $('dc-name').value.trim(),
      specialty: $('dc-spec').value,
      price: price === '' ? 0 : Number(price),
      duration: dur === '' ? 30 : Math.floor(Number(dur)),
      description: $('dc-desc').value.trim()
    };
  }
  function saveDoctor() {
    var err = $('dc-err');
    var d = collectDoctor();
    if (!d.name) { err.hidden = false; err.textContent = 'Doctor name is required.'; return; }
    if (!(d.price >= 0)) { err.hidden = false; err.textContent = 'Price must be 0 or more.'; return; }
    err.hidden = true;
    /* Draft-only: the doctor joins the draft; approval makes it live. */
    if (!draft.doctors) draft.doctors = [];
    if (doctorEditId) {
      d.id = doctorEditId;
      draft.doctors = draft.doctors.map(function (x) { return String(x.id) === String(doctorEditId) ? d : x; });
    } else {
      d.id = -Date.now();
      draft.doctors = draft.doctors.concat([d]);
    }
    doctorEditId = null;
    renderSetup();
  }
  function renderSpecialtiesList() {
    var el = $('specialties-list');
    if (!el) return;
    var list = (draft && draft.specialties) || [];
    var doctors = (draft && draft.doctors) || [];
    var h = '';
    list.forEach(function (s) {
      var used = doctors.filter(function (d) { return d.specialty === s; }).length;
      h += '<div class="cart-line"><div><b>' + esc(s) + '</b>' +
        (used ? '<br><span class="info">' + used + ' doctor' + (used === 1 ? '' : 's') + '</span>' : '') + '</div>' +
        '<div class="row"><button class="small secondary" data-sp-edit="' + esc(s) + '">Edit</button>' +
        (delSpecConfirm === s
          ? '<span><b>Delete "' + esc(s) + '"?</b>' +
            (used ? ' ' + used + ' doctor' + (used === 1 ? '' : 's') + ' ha' + (used === 1 ? 's' : 've') + ' this specialty — they will keep it until you change them.' : '') +
            ' <button class="small danger" data-sp-del-yes="' + esc(s) + '">Yes, delete</button> <button class="small secondary" data-sp-del-no>Keep it</button></span>'
          : '<button class="small danger" data-sp-del="' + esc(s) + '">Delete</button>') + '</div></div>';
    });
    el.innerHTML = h || '<p class="info">No specialties yet.</p>';
    el.querySelectorAll('[data-sp-edit]').forEach(function (b) {
      b.addEventListener('click', function () {
        specialtyEditName = b.getAttribute('data-sp-edit');
        $('sp-name').value = specialtyEditName;
        $('specialty-form-title').textContent = 'Edit specialty — ' + specialtyEditName;
        $('sp-save').textContent = 'Save changes';
        $('sp-cancel').hidden = false;
        window.scrollTo(0, document.getElementById('specialty-form-title').offsetTop - 80);
      });
    });
    el.querySelectorAll('[data-sp-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (((draft && draft.specialties) || []).length <= 1) {
          var err = $('sp-err');
          err.hidden = false;
          err.textContent = 'A clinic needs at least one specialty — add another one first.';
          return;
        }
        delSpecConfirm = b.getAttribute('data-sp-del');
        renderSpecialtiesList();
      });
    });
    el.querySelectorAll('[data-sp-del-no]').forEach(function (b) {
      b.addEventListener('click', function () { delSpecConfirm = null; renderSpecialtiesList(); });
    });
    el.querySelectorAll('[data-sp-del-yes]').forEach(function (b) {
      b.addEventListener('click', function () {
        var name = b.getAttribute('data-sp-del-yes');
        var next = ((draft && draft.specialties) || []).filter(function (s) { return s !== name; });
        /* Draft-only: doctors keep the deleted specialty until changed. */
        draft.specialties = next;
        delSpecConfirm = null;
        renderSetup();
      });
    });
  }
  function saveSpecialty() {
    var err = $('sp-err');
    var name = $('sp-name').value.trim();
    if (!name) { err.hidden = false; err.textContent = 'Specialty name is required.'; return; }
    var list = (draft && draft.specialties) || [];
    var lower = name.toLowerCase();
    var dup = list.some(function (s) { return s.toLowerCase() === lower; });
    if (dup && (!specialtyEditName || specialtyEditName.toLowerCase() !== lower)) { err.hidden = false; err.textContent = '"' + name + '" is already in the list.'; return; }
    var next = list.slice();
    var renameFrom = null;
    if (specialtyEditName) {
      var idx = next.indexOf(specialtyEditName);
      if (idx === -1) { err.hidden = false; err.textContent = 'That specialty is no longer in the list.'; return; }
      if (next[idx] === name) { specialtyEditName = null; renderSetup(); return; }
      next[idx] = name;
      renameFrom = specialtyEditName;
    } else {
      next.push(name);
    }
    err.hidden = true;
    /* Draft-only: the rename also moves every draft doctor on the old name. */
    draft.specialties = next;
    if (renameFrom) {
      (draft.doctors || []).forEach(function (x) { if (x.specialty === renameFrom) x.specialty = name; });
    }
    specialtyEditName = null; delSpecConfirm = null;
    renderSetup();
  }
  function loadDraft() {
    rpc('get_doctor_draft', { p_slug: SLUG, p_u: ownerCreds.u, p_p: ownerCreds.p })
      .then(function (d) {
        draft = d || {};
        if (!draft.doctors) draft.doctors = (clinic && clinic.doctors ? clinic.doctors : []).map(function (x) { return JSON.parse(JSON.stringify(x)); });
        if (!draft.specialties) {
          var liveSpecs = (clinic && clinic.specialties) || [];
          draft.specialties = liveSpecs.length ? liveSpecs.slice() : SPECIALTIES.slice();
        }
        draftStatus = 'editing';
        /* Direct Upload switch: see the note by directUploadOn. */
        return rpc('direct_upload_enabled', { p_owner_type: 'doctor', p_owner_key: SLUG }).then(function (on) {
          directUploadOn = (on === true);
        }).catch(function () { directUploadOn = false; }).then(function () {
          /* Direct Upload trial: the free first month's end date, when
             one is running — null otherwise; any failure leaves it
             null, so the details panel shows no trial line. */
          return rpc('direct_upload_trial_until', { p_owner_type: 'doctor', p_owner_key: SLUG }).then(function (until) {
            directUploadTrialUntil = until || null;
          }).catch(function () { directUploadTrialUntil = null; });
        }).then(function () {
          /* Reports switch: see the note by reportsOn. */
          return rpc('reports_enabled', { p_owner_type: 'doctor', p_owner_key: SLUG }).then(function (on) {
            reportsOn = (on === true);
          }).catch(function () { reportsOn = false; });
        }).then(function () {
          /* TV Gallery switch: see the note by tvGalleryOn. */
          return rpc('tv_gallery_enabled', { p_owner_type: 'doctor', p_owner_key: SLUG }).then(function (on) {
            tvGalleryOn = (on === true);
          }).catch(function () { tvGalleryOn = false; });
        }).then(function () {
          /* Live Chat switch: see the note by chatOn. */
          return rpc('shop_chat_enabled', { p_owner_type: 'doctor', p_owner_key: SLUG }).then(function (on) {
            chatOn = (on === true);
          }).catch(function () { chatOn = false; });
        }).then(function () {
          /* Clean Link: whether the shop already has one
             (clean_link_exists, public RPC) — for the Add-ons
             section's Clean Link panel and active list. */
          return rpc('clean_link_exists', { p_system: 'doctor', p_slug: SLUG }).then(function (has) {
            hasCleanLink = (has === true);
          }).catch(function () { hasCleanLink = false; });
        }).then(function () {
          /* Remove Branding switch: whether Yently switched the
             "Powered by YENTLY.com" banners off for this shop
             (branding_removed, public RPC) — for the Add-ons
             section's Remove Branding panel and active list. */
          return rpc('branding_removed', { p_owner_type: 'doctor', p_owner_key: SLUG }).then(function (on) {
            brandingRemoved = (on === true);
          }).catch(function () { brandingRemoved = false; });
        }).then(function () {
          /* Email notifications switch: whether the owner gets an email
             on every submission (email_notifications_enabled). Fail OPEN:
             any failure leaves them on, so a failed check never silences
             the owner. Yently's own copy is not gated by this switch. */
          return rpc('email_notifications_enabled', { p_owner_type: 'doctor', p_owner_key: SLUG }).then(function (on) {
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
      $('site-name').textContent = 'Doctor';
      $('view-doctors').innerHTML = '<div class="card"><h2>Doctor not found</h2><p class="info">This clinic page needs your own clinic link — ask Yently for it.</p></div>';
      return;
    }
    Promise.all([checkSystemOff(), checkShopOff()]).then(function (res) { var off = res[0] || res[1];
      if (off) {
        systemOff = res[0]; shopOff = res[1];
        $('site-name').textContent = 'Doctor';
        $('view-doctors').innerHTML = shopOff ? SHOP_OFF_NOTICE : SYSTEM_OFF_NOTICE;
        return;
      }
      loadClinic().then(function (d) {
        if (!d) {
          $('site-name').textContent = 'Doctor';
          $('view-doctors').innerHTML = '<div class="card"><h2>Doctor not found</h2><p class="info">No clinic with this link yet. Ask Yently to set it up.</p></div>';
          return;
        }
        mountShopChatBubble(d.name, '');
        return rpc('doctor_pass_status', { p_slug: SLUG }).then(function (st) {
          passLocked = st === 'locked';
          empUnlocked = !passLocked;
          renderDoctors();
        });
      }).catch(function (e) {
        $('view-doctors').innerHTML = '<p class="error">Error: ' + esc(e.message) + '</p>';
      });
    });
  }
  resolveSlug().then(function () { init(); });
  initDemoCopy();
})();
