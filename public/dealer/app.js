/* Dealer page app — ONE folder for every dealership.
   The dealership comes from its own private link, and its info,
   vehicles, and bookings live in the database — there is no data.json
   file here. Every dealership has its own vehicles and bookings, but
   they all use this same page.
   Visitors browse the vehicles, estimate financing, book a test drive,
   or ask for a valuation on their own car. The Finance tab is an
   estimate only — no credit check happens here and no financing is
   arranged online. Test drives and trade-ins are emailed to AutoFly.
   The Bookings tab needs the dealership's shared employee password
   (one password for all staff, set by the admin; dealerships with
   none set stay fully open). Setup needs the owner's own username +
   password. Setup edits save as a draft, and the Upload button sends
   the draft to the admin for approval — approval makes it live
   instantly. Vehicles are different: the owner adds, edits, and
   deletes vehicles live in Setup, no approval needed. All credentials
   live in memory only: a reload asks again, exactly like the diner,
   barbershop, and POS pages. */
(function () {
  'use strict';

  /* Sideways-scroll guard (Setup file inputs): Setup is the only page
     with <input type="file">, and a file input's intrinsic phone width
     can push the page past the viewport. The per-system style.css is a
     separate file, so these two rules are injected here instead — the
     same two rules as the diner fix: cap file inputs at the card width,
     and never let the page scroll sideways. The body rule is handed to
     the viewport, so the sticky header keeps working. */
  (function () {
    var st = document.createElement('style');
    st.textContent = 'input[type="file"]{max-width:100%}body{overflow-x:hidden}';
    (document.head || document.documentElement).appendChild(st);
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
  var SLUG = String(params.d || '').toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
  var SLUG_FROM_PATH = false;
  var slugResolved = false;
  if (!SLUG) {
    // Clean link (yently.com/<slug>): the middleware rewrites the
    // page server-side, so location.search is empty in the browser.
    // The shop slug is then the last path segment. Ignore this
    // system's own folder name, so a bare /dealer visit still
    // shows "not found" by design.
    var segs = location.pathname.split('/').filter(function (s) { return s; });
    var lastSeg = (segs[segs.length - 1] || '').toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
    if (lastSeg && lastSeg !== 'dealer') { SLUG = lastSeg; SLUG_FROM_PATH = true; }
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

  /* Public by design: the same publishable key the main AutoFly site ships
     in its own pages. Used only for the database calls below. */
  var SUPABASE_URL = 'https://deykvlxikzwwrygmkdly.supabase.co';
  var SUPABASE_ANON_KEY = 'sb_publishable_e2uwGgFB0SvVQS-TZahArQ_mjypz9Vr';

  var dealer = null; // live dealership info + vehicles (visitors)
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
    window.ShopChat.mountBubble(wrap, { ownerType: 'dealer', ownerKey: SLUG, shopName: shopName || 'this shop', ownerEmail: ownerEmail || '' });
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
  var ADDONS_SYSTEM = 'dealer';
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
      if (cleanAdd) cleanAdd.onclick = function () { var t = $('setup-addons-clean-type'); window.location.href = '/?add=' + encodeURIComponent(t ? t.value : 'clean:website') + '&shop=dealer&slug=' + encodeURIComponent(SLUG) + '&addon=1'; };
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
          window.ShopChat.mountInbox(inbox, { ownerType: 'dealer', ownerKey: SLUG, creds: { u: ownerCreds.u, p: ownerCreds.p } });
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
      fetch(SUPABASE_URL + '/rest/v1/clean_links?system=eq.dealer&shop_slug=eq.' + encodeURIComponent(SLUG) + '&select=slug', {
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
  var empUnlocked = false; // true once the employee password is entered, or when the dealership has none set
  var passLocked = false;
  var bookings = [];
  var bookingsTimer = null;
  var currentView = 'vehicles';
  var vehicleEditId = null; // vehicle being edited in Setup, null = adding
  var cancelConfirmId = null; // booking id awaiting an in-page cancel confirmation
  var delBookingId = null; // booking id awaiting an in-page delete confirmation
  var clearBookingsConfirm = false; // true while the clear-all-bookings confirm is showing
  var bookingsErr = ''; // last bookings error, shown inline above the list
  var bkSearch = ''; // list search text, kept while typing
  var delConfirmId = null; // vehicle id awaiting an in-page delete confirmation
  var vehicleSearch = ''; // public vehicles search text, kept while typing
  var slideIdx = {}; // vehicle id -> current slideshow picture index
  var detailVehicleId = null; // vehicle id shown in the details popup
  var pendingTestDriveVehicleId = null; // vehicle to preselect in Test Drive
  var tdSelectedTime = ''; // chosen time-slot button ('' = none yet)
  var tdBooked = []; // active test drives that vehicle+day: [{time, duration}]
  var tdBookedKey = ''; // vehicle label|date the tdBooked list belongs to
  var vehiclePics = []; // picture URLs for the vehicle being added/edited in Setup

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* Vehicle and finance amounts use thousands separators: $16,500, not
     $16500.00. Whole amounts stay plain ($3); amounts with cents show
     two decimals ($345.44, $312.50). */
  function money(n) {
    var v = Number(n || 0);
    return '$' + v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
  }
  function round2(n) { return Math.round(n * 100) / 100; }
  function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }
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
     switches this system off, visitors see it as unavailable and the
     shop data is never loaded, while the Setup tab stays reachable.
     Any error, missing row, or missing RPC means the system stays ON
     (fail open). */
  var systemOff = false;
  var shopOff = false;
  /* Per-shop switch (Admin → menu 4 → Shops On/Off): true when this
     shop alone is switched off. Same fail-open shape as
     checkSystemOff — an RPC error or a missing row means On. */
  function checkShopOff() {
    try {
      if (typeof rpc !== 'function' || !SLUG) return Promise.resolve(false);
      return rpc('shop_is_visible', { p_system: 'dealer', p_slug: SLUG }).then(function (v) {
        return v === false;
      }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  function checkSystemOff() {
    try {
      if (typeof rpc !== 'function') return Promise.resolve(false);
      return rpc('list_system_switches', {}).then(function (rows) {
        if (!rows || !rows.length) return false;
        for (var i = 0; i < rows.length; i++) {
          if (rows[i] && rows[i].system === 'dealer') return rows[i].visible === false;
        }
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
  /* Best-effort owner email, same shape as the diner and POS pages: the
     table differs per call (test drive, trade-in, draft approval). */
/* ---------- Private demo copies (2026-12-26) ----------
     Master demo: banner + "Get your own private copy" button.
     A copy: banner with hours left; notifyEmail is skipped.
     Expired copy: banner says so (cleanup deletes it lazily). */
  var DEMO_SYSTEM = 'dealer';
  var DEMO_MASTER_SLUG = 'demo-dealer';
  var DEMO_PARAM = 'd';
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
      var div = demoBanner('<b>This is the Yently Dealer demo.</b> ' +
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
  /* ---------- Icon picture (one small square image) ---------- */
  /* The icon lives in the draft/live data as `icon` — a public URL or ''.
     It is uploaded to the product-images bucket, shrunk to 200px on its
     long edge first (same rules as the shop picture uploads: JPEG 0.8,
     PNGs stay PNG, small pictures untouched, any failure falls back to
     the original file). Same pattern as the POS, diner, barbershop, and
     employee pages. */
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
  function vehicleById(id) {
    return (dealer.vehicles || []).filter(function (v) { return String(v.id) === String(id); })[0] || null;
  }
  function vehicleLabel(v) {
    return [v.year, v.make, v.model].filter(function (x) { return x !== '' && x != null; }).join(' ');
  }
  function loadDealer() {
    return rpc('get_dealer_live', { p_slug: SLUG }).then(function (d) {
      dealer = d;
      setHeader();
      return d;
    });
  }

  /* ---------- views ---------- */
  function show(view) {
    currentView = view;
    if (view !== 'setup') stopShopChat();
    ['vehicles', 'testdrive', 'sell', 'finance', 'bookings', 'setup'].forEach(function (v) {
      var el = $('view-' + v);
      if (el) el.hidden = v !== view;
    });
    var tabs = document.querySelectorAll('#tabs button');
    tabs.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === view); });
    if (bookingsTimer) { clearInterval(bookingsTimer); bookingsTimer = null; }
    if (view === 'vehicles') renderVehicles();
    if (view === 'testdrive') renderTestDrive();
    if (view === 'sell') renderSell();
    if (view === 'finance') renderFinance();
    if (view === 'bookings') { renderBookings(); bookingsTimer = setInterval(function () { if (currentView === 'bookings' && empUnlocked) loadBookings(true); }, 5000); }
    if (view === 'setup') renderSetup();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { show(b.getAttribute('data-view')); });
  });
  $('to-top').addEventListener('click', function () { window.scrollTo(0, 0); });

  function setHeader() {
    $('site-name').textContent = dealer ? dealer.name : 'Dealer';
    renderHeaderIcon(dealer && dealer.icon ? dealer.icon : '');
    $('site-about').innerHTML = dealer
      ? [esc(dealer.address), esc(dealer.phone)].filter(Boolean).join('<br>')
      : '';
    $('site-footer').innerHTML = dealer
      ? [esc(dealer.address), esc(dealer.phone)].filter(Boolean).join('<br>') + '<br>' + YENTLY_BADGE_HTML
      : YENTLY_BADGE_HTML;
    showYentlyBadgeTop();
    hideYentlyBadgeIfRemoved();
    document.title = (dealer ? dealer.name : 'Dealer') + ' — Car Dealership';
  }

  /* ---------- Vehicles (public inventory) ---------- */
  function vehiclePicsOf(v) { return (v && Array.isArray(v.pics)) ? v.pics : []; }
  function vehicleMatches(v, q) {
    if (!q) return true;
    var hay = [v.make, v.model, v.year, v.price, money(v.price), v.stock_no, v.description]
      .map(function (x) { return String(x == null ? '' : x).toLowerCase(); }).join(' ');
    return hay.indexOf(q) !== -1;
  }
  /* One picture shows static, 2+ get ‹ › arrows and a "1 of N" counter,
     none gets a plain grey placeholder block. The arrows keep their
     position per vehicle in slideIdx, so flipping through one car does
     not reset the others. */
  function vehicleSlideshowHtml(v) {
    var pics = vehiclePicsOf(v);
    if (!pics.length) return '<div class="slideshow"><div class="slide-empty">No picture yet</div></div>';
    var idx = slideIdx[v.id] || 0;
    if (idx >= pics.length) idx = 0;
    var h = '<div class="slideshow"><img class="slide-img" src="' + esc(pics[idx]) + '" alt="' + esc(vehicleLabel(v)) + '">';
    if (pics.length > 1) {
      h += '<button class="slide-btn prev" data-slide-prev="' + v.id + '" aria-label="Previous picture">‹</button>' +
        '<button class="slide-btn next" data-slide-next="' + v.id + '" aria-label="Next picture">›</button>' +
        '<span class="slide-count">' + (idx + 1) + ' of ' + pics.length + '</span>';
    }
    h += '</div>';
    return h;
  }
  function vehicleCardHtml(v) {
    var specs = [];
    if (v.mileage != null && v.mileage !== '') specs.push(fmtNum(v.mileage) + ' miles');
    if (v.fuel) specs.push(v.fuel);
    if (v.transmission) specs.push(v.transmission);
    if (v.body_style) specs.push(v.body_style);
    if (v.condition) specs.push(v.condition);
    if (v.drivetrain) specs.push(v.drivetrain);
    if (v.doors) specs.push(v.doors + ' doors');
    if (v.exterior) specs.push(v.exterior + ' exterior');
    if (v.interior) specs.push(v.interior + ' interior');
    return '<div class="item-card">' + vehicleSlideshowHtml(v) +
      '<h3>' + esc(vehicleLabel(v)) + '</h3>' +
      '<span class="price">' + money(v.price) + '</span>' +
      (specs.length ? '<span class="stock">' + esc(specs.join(' · ')) + '</span>' : '') +
      (v.stock_no ? '<span class="stock">Stock no. ' + esc(v.stock_no) + '</span>' : '') +
      (v.description ? '<p class="info">' + esc(v.description) + '</p>' : '') +
      '<div class="row"><button data-testdrive="' + v.id + '">Test Drive</button>' +
      '<button class="small btn-soft" data-details="' + v.id + '" aria-label="View details">→</button></div>' +
      '</div>';
  }
  function renderVehiclesGrid() {
    var grid = $('vehicles-grid');
    if (!grid) return;
    var q = (vehicleSearch || '').toLowerCase();
    var vehicles = (dealer.vehicles || []).filter(function (v) { return vehicleMatches(v, q); });
    if (!vehicles.length) {
      grid.innerHTML = '<div class="card"><p class="info">No vehicles match your search.</p></div>';
      return;
    }
    var h = '<div class="item-grid">';
    vehicles.forEach(function (v) { h += vehicleCardHtml(v); });
    h += '</div>';
    grid.innerHTML = h;
  }
  function attachVehicleCardListeners(root) {
    root.querySelectorAll('[data-slide-prev]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-slide-prev');
        var pics = vehiclePicsOf(vehicleById(id));
        if (!pics.length) return;
        slideIdx[id] = ((slideIdx[id] || 0) - 1 + pics.length) % pics.length;
        renderVehicles();
      });
    });
    root.querySelectorAll('[data-slide-next]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-slide-next');
        var pics = vehiclePicsOf(vehicleById(id));
        if (!pics.length) return;
        slideIdx[id] = ((slideIdx[id] || 0) + 1) % pics.length;
        renderVehicles();
      });
    });
    root.querySelectorAll('[data-testdrive]').forEach(function (b) {
      b.addEventListener('click', function () {
        pendingTestDriveVehicleId = Number(b.getAttribute('data-testdrive'));
        detailVehicleId = null;
        show('testdrive');
      });
    });
    root.querySelectorAll('[data-details]').forEach(function (b) {
      b.addEventListener('click', function () {
        detailVehicleId = Number(b.getAttribute('data-details'));
        renderVehicles();
      });
    });
  }
  /* Details popup, modelled on the Cars "I'm interested" popup: an
     overlay that closes on a backdrop tap, a card with a ✕ button,
     the pictures up top and every field below. */
  function vehicleDetailsHtml(v) {
    var rows = [
      ['Make', v.make], ['Model', v.model], ['Year', v.year],
      ['Price', money(v.price)],
      ['Mileage', (v.mileage != null && v.mileage !== '') ? fmtNum(v.mileage) + ' miles' : ''],
      ['Fuel', v.fuel], ['Transmission', v.transmission], ['Body style', v.body_style],
      ['Condition', v.condition], ['Exterior', v.exterior], ['Interior', v.interior],
      ['Doors', v.doors], ['Drivetrain', v.drivetrain], ['Stock no.', v.stock_no]
    ];
    var h = '<div class="modal-overlay" data-close-details><div class="modal">' +
      '<button class="modal-close" data-close-details aria-label="Close">✕</button>' +
      vehicleSlideshowHtml(v) +
      '<h3>' + esc(vehicleLabel(v)) + '</h3>' +
      '<span class="price">' + money(v.price) + '</span>' +
      '<div class="detail-list">';
    rows.forEach(function (r) {
      if (r[1] === '' || r[1] == null) return;
      h += '<div class="detail-row"><span>' + r[0] + '</span><b>' + esc(r[1]) + '</b></div>';
    });
    h += '</div>';
    if (v.description) h += '<p class="info">' + esc(v.description) + '</p>';
    h += '<div class="row"><button data-testdrive="' + v.id + '">Test Drive</button></div></div></div>';
    return h;
  }
  function renderVehicles() {
    var el = $('view-vehicles');
    if (!dealer) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    var h = '<h2>' + esc(dealer.name) + '</h2>';
    if (dealer.about) h += '<p class="info">' + esc(dealer.about) + '</p>';
    if (dealer.address || dealer.phone || dealer.hours) {
      h += '<div class="card info">';
      if (dealer.address) h += '<p>📍 ' + esc(dealer.address) + '</p>';
      if (dealer.phone) h += '<p>📞 ' + esc(dealer.phone) + '</p>';
      if (dealer.hours) h += '<p>🕐 ' + esc(dealer.hours) + '</p>';
      h += '</div>';
    }
    var vehicles = dealer.vehicles || [];
    if (!vehicles.length) {
      h += '<div class="card"><p class="info">No vehicles yet — the owner adds vehicles in Setup.</p></div>';
      el.innerHTML = h;
      return;
    }
    h += '<input id="veh-search" type="text" placeholder="Search vehicles…" value="' + esc(vehicleSearch) + '" class="veh-search">';
    h += '<div id="vehicles-grid"></div>';
    h += '<div class="card"><p class="info">Like one? Book a test drive from the <b>Test Drive</b> tab, or estimate the monthly payment on the <b>Finance</b> tab.</p></div>';
    if (detailVehicleId != null) {
      var dv = vehicleById(detailVehicleId);
      if (dv) h += vehicleDetailsHtml(dv);
      else detailVehicleId = null;
    }
    el.innerHTML = h;
    var search = $('veh-search');
    if (search) search.addEventListener('input', function () {
      vehicleSearch = search.value;
      renderVehiclesGrid();
      attachVehicleCardListeners($('vehicles-grid'));
    });
    renderVehiclesGrid();
    attachVehicleCardListeners(el);
    el.querySelectorAll('[data-close-details]').forEach(function (n) {
      n.addEventListener('click', function (e) {
        if (e && e.target && e.target !== n) return;
        detailVehicleId = null;
        renderVehicles();
      });
    });
  }

  /* ---------- Test Drive (public form) ---------- */
  /* ---------- Test-drive slots (mirrors Doctor) ----------
     Settings live in the dealership JSON as booking (draft -> live);
     get_dealer_live returns them. Defaults: 30-min slots,
     09:00-18:30 (keeps the old last 6:00 PM start), no closed
     days (the old page allowed Sundays), 1 hour notice (page
     only). The server re-checks inside place_dealer_testdrive:
     one active test drive per vehicle at a time. */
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
      closedDays: Array.isArray(b.closedDays) ? b.closedDays.map(Number).filter(function (d) { return d >= 0 && d <= 6; }) : [],
      minNoticeHours: b.minNoticeHours == null ? 1 : Math.max(0, Number(b.minNoticeHours) || 0)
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
  function renderTestDriveSlots() {
    var box = $('td-times');
    if (!box) return;
    var cfg = bookingSettings(dealer);
    var v = vehicleById($('td-vehicle') ? $('td-vehicle').value : '');
    var date = $('td-date') ? $('td-date').value : '';
    if (!v) { box.innerHTML = '<p class="info">Pick a vehicle first to see available times.</p>'; return; }
    if (!date) { box.innerHTML = '<p class="info">Pick a date to see available times.</p>'; return; }
    var dow = new Date(date + 'T12:00:00').getDay();
    if (cfg.closedDays.indexOf(dow) !== -1) {
      tdSelectedTime = '';
      box.innerHTML = '<p class="info">Closed that day — please pick another date.</p>';
      return;
    }
    if (tdBookedKey !== vehicleLabel(v) + '|' + date) { box.innerHTML = '<p class="info">Loading times…</p>'; return; }
    var dur = cfg.slotMinutes;
    var open = toMin(cfg.open), close = toMin(cfg.close);
    var lunchS = cfg.lunchStart ? toMin(cfg.lunchStart) : -1;
    var lunchE = cfg.lunchEnd ? toMin(cfg.lunchEnd) : -1;
    var now = new Date();
    var earliest = date === todayLocal() ? now.getHours() * 60 + now.getMinutes() + cfg.minNoticeHours * 60 : -1;
    var html = '', any = false;
    for (var t = open; t + dur <= close; t += cfg.slotMinutes) {
      if (lunchS >= 0 && lunchE > lunchS && t < lunchE && lunchS < t + dur) continue;
      if (t < earliest) continue;
      any = true;
      var free = !tdBooked.some(function (b) {
        var bs = toMin(b.time), bd = Number(b.duration) > 0 ? Number(b.duration) : 30;
        return bs >= 0 && bs < t + dur && t < bs + bd;
      });
      var time = fmtMin(t);
      if (!free && tdSelectedTime === time) tdSelectedTime = '';
      html += '<button type="button" class="slot-btn' + (tdSelectedTime === time ? ' selected' : '') + '" data-slot="' + time + '"' + (free ? '' : ' disabled') + '>' + time + '</button>';
    }
    if (!any) { box.innerHTML = '<p class="info">No times left that day — please pick another date.</p>'; return; }
    box.innerHTML = '<div class="slot-grid">' + html + '</div>' +
      '<p class="info">Grey times are already booked for this vehicle.</p>';
    box.querySelectorAll('[data-slot]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        tdSelectedTime = btn.getAttribute('data-slot');
        renderTestDriveSlots();
      });
    });
  }
  function refreshTestDriveSlots() {
    var v = vehicleById($('td-vehicle') ? $('td-vehicle').value : '');
    var date = $('td-date') ? $('td-date').value : '';
    if (!v || !date) { renderTestDriveSlots(); return; }
    var label = vehicleLabel(v);
    tdBookedKey = '';
    renderTestDriveSlots();
    rpc('list_dealer_booked_slots', { p_slug: SLUG, p_vehicle: label, p_date: date }).then(function (rows) {
      /* Ignore a stale answer if the vehicle/date changed meanwhile. */
      var cur = vehicleById($('td-vehicle') ? $('td-vehicle').value : '');
      if (!cur || vehicleLabel(cur) !== label || ($('td-date') ? $('td-date').value : '') !== date) return;
      tdBooked = rows || [];
      tdBookedKey = label + '|' + date;
      renderTestDriveSlots();
    }).catch(function () {
      var cur = vehicleById($('td-vehicle') ? $('td-vehicle').value : '');
      if (!cur || vehicleLabel(cur) !== label || ($('td-date') ? $('td-date').value : '') !== date) return;
      tdBooked = [];
      tdBookedKey = label + '|' + date;
      renderTestDriveSlots();
    });
  }
  function renderTestDrive() {
    var el = $('view-testdrive');
    if (!dealer) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    var vehicles = dealer.vehicles || [];
    var h = '<h2>Book a test drive — ' + esc(dealer.name) + '</h2><div class="card">' +
      '<label>Vehicle</label><select id="td-vehicle">' +
      (vehicles.length
        ? '<option value="">Choose a car</option>' + vehicles.map(function (v) { return '<option value="' + v.id + '">' + esc(vehicleLabel(v)) + ' — ' + money(v.price) + '</option>'; }).join('')
        : '<option value="">No vehicles yet</option>') +
      '</select>' +
      '<label>Your name</label><input id="td-name" type="text" placeholder="Full name">' +
      '<label>Phone</label><input id="td-phone" type="tel" placeholder="Phone number">' +
      '<label>Email (optional)</label><input id="td-email" type="email" placeholder="Email address">' +
      '<label>Date</label><input id="td-date" type="date" value="' + todayLocal() + '" min="' + todayLocal() + '">' +
      '<label>Time</label><div id="td-times"></div>' +
      '<div class="row"><button id="td-go">Book test drive</button><button id="td-clear" class="secondary">Clear</button></div>' +
      '<p class="error" id="td-err" hidden></p>' +
      '<div id="td-out" style="margin-top:12px"></div></div>';
    el.innerHTML = h;
    if (pendingTestDriveVehicleId != null) {
      var sel = $('td-vehicle');
      if (sel && vehicleById(pendingTestDriveVehicleId)) sel.value = pendingTestDriveVehicleId;
      pendingTestDriveVehicleId = null;
    }
    tdSelectedTime = '';
    $('td-vehicle').addEventListener('change', function () { tdSelectedTime = ''; refreshTestDriveSlots(); });
    $('td-date').addEventListener('change', function () { tdSelectedTime = ''; refreshTestDriveSlots(); });
    refreshTestDriveSlots();
    $('td-go').addEventListener('click', function () {
      var err = $('td-err');
      var out = $('td-out');
      var v = vehicleById($('td-vehicle').value);
      var name = $('td-name').value.trim();
      var phone = $('td-phone').value.trim();
      var email = $('td-email').value.trim();
      var date = $('td-date').value;
      var time = tdSelectedTime;
      if (!v) { err.hidden = false; err.textContent = 'Pick a vehicle first.'; return; }
      if (!name) { err.hidden = false; err.textContent = 'Your name is required.'; return; }
      if (!phone) { err.hidden = false; err.textContent = 'Your phone number is required.'; return; }
      if (!date) { err.hidden = false; err.textContent = 'Pick a date.'; return; }
      if (!time) { err.hidden = false; err.textContent = 'Pick an available time.'; return; }
      err.hidden = true;
      var label = vehicleLabel(v);
      rpc('place_dealer_testdrive', { p_slug: SLUG, p_vehicle: label, p_name: name, p_phone: phone, p_email: email, p_date: date, p_time: time }).then(function (res) {
        var id = (res && typeof res === 'object') ? (res.id != null ? res.id : res.booking_id) : res;
        out.innerHTML = '<p class="info">✓ Booked — test drive #' + esc(id) + ': ' + esc(label) + ' on ' + esc(date) + ' at ' + esc(time) + ' for ' + esc(name) + '. Show your name at the dealership when you arrive.</p>';
        notifyEmail('Dealer test drive: ' + label, 'dealer_testdrive', { slug: SLUG, name: name, phone: phone, email: email, vehicle: label, date: date, time: time });
        refreshTestDriveSlots();
      }).catch(function (e) {
        err.hidden = false;
        err.textContent = 'Error: ' + e.message;
        refreshTestDriveSlots();
      });
    });
    $('td-clear').addEventListener('click', function () {
      var veh = $('td-vehicle'); if (veh) veh.selectedIndex = 0;
      $('td-name').value = ''; $('td-phone').value = ''; $('td-email').value = '';
      $('td-date').value = todayLocal();
      tdSelectedTime = ''; refreshTestDriveSlots();
      $('td-err').hidden = true; $('td-out').innerHTML = '';
    });
  }

  /* ---------- Sell Your Car (public form) ---------- */
  function renderSell() {
    var el = $('view-sell');
    if (!dealer) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    var h = '<h2>Sell your car — ' + esc(dealer.name) + '</h2><div class="card">' +
      '<p class="info">Tell us about your car and we will be in touch with a valuation. This is a valuation request, not a purchase offer.</p>' +
      '<label>Your name</label><input id="tr-name" type="text" placeholder="Full name">' +
      '<label>Phone</label><input id="tr-phone" type="tel" placeholder="Phone number">' +
      '<label>Email (optional)</label><input id="tr-email" type="email" placeholder="Email address">' +
      '<label>Make</label><input id="tr-make" type="text" placeholder="e.g. Toyota">' +
      '<label>Model</label><input id="tr-model" type="text" placeholder="e.g. Camry LE">' +
      '<label>Year</label><input id="tr-year" type="number" min="1900" max="2100" step="1" inputmode="numeric" placeholder="e.g. 2018">' +
      '<label>Mileage</label><input id="tr-mileage" type="number" min="0" step="1" inputmode="numeric" placeholder="Miles on the car">' +
      '<label>Condition</label><select id="tr-condition"><option value="Excellent">Excellent</option><option value="Good" selected>Good</option><option value="Fair">Fair</option></select>' +
      '<label>Message (optional)</label><textarea id="tr-message" placeholder="Anything else about the car?"></textarea>' +
      '<div class="row"><button id="tr-go">Send valuation request</button><button id="tr-clear" class="secondary">Clear</button></div>' +
      '<p class="error" id="tr-err" hidden></p>' +
      '<div id="tr-out" style="margin-top:12px"></div></div>';
    el.innerHTML = h;
    $('tr-go').addEventListener('click', function () {
      var err = $('tr-err');
      var out = $('tr-out');
      var name = $('tr-name').value.trim();
      var phone = $('tr-phone').value.trim();
      var email = $('tr-email').value.trim();
      var make = $('tr-make').value.trim();
      var model = $('tr-model').value.trim();
      var year = $('tr-year').value.trim();
      var mileage = $('tr-mileage').value.trim();
      var condition = $('tr-condition').value;
      var message = $('tr-message').value.trim();
      if (!name) { err.hidden = false; err.textContent = 'Your name is required.'; return; }
      if (!phone) { err.hidden = false; err.textContent = 'Your phone number is required.'; return; }
      if (!make || !model) { err.hidden = false; err.textContent = 'Make and model are required.'; return; }
      err.hidden = true;
      rpc('place_dealer_tradein', { p_slug: SLUG, p_name: name, p_phone: phone, p_make: make, p_model: model, p_email: email, p_year: year ? Number(year) : 0, p_mileage: mileage ? Number(mileage) : 0, p_condition: condition, p_message: message }).then(function (res) {
        var id = (res && typeof res === 'object') ? (res.id != null ? res.id : res.tradein_id) : res;
        out.innerHTML = '<p class="info">✓ Received — trade-in #' + esc(id) + ': ' + esc(make) + ' ' + esc(model) + (year ? ' (' + esc(year) + ')' : '') + '. Thanks, ' + esc(name) + ' — the dealership will be in touch about your car.</p>';
        notifyEmail('Dealer trade-in: ' + make + ' ' + model, 'dealer_tradein', { slug: SLUG, name: name, phone: phone, email: email, make: make, model: model, year: year, mileage: mileage, condition: condition, message: message });
      }).catch(function (e) {
        err.hidden = false;
        err.textContent = 'Error: ' + e.message;
      });
    });
    $('tr-clear').addEventListener('click', function () {
      ['tr-name', 'tr-phone', 'tr-email', 'tr-make', 'tr-model', 'tr-year', 'tr-mileage', 'tr-message'].forEach(function (id) { $(id).value = ''; });
      $('tr-condition').value = 'Good';
      $('tr-err').hidden = true;
      $('tr-out').innerHTML = '';
    });
  }

  /* ---------- Finance (public calculator, no database) ---------- */
  function monthlyPayment(price, down, ratePct, months) {
    var principal = Math.max(0, Number(price || 0) - Number(down || 0));
    var n = Math.max(1, Math.floor(Number(months || 0)));
    var r = Number(ratePct || 0) / 100 / 12;
    if (r === 0) return round2(principal / n);
    return round2(principal * r / (1 - Math.pow(1 + r, -n)));
  }
  function renderFinance() {
    var el = $('view-finance');
    if (!dealer) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    var vehicles = dealer.vehicles || [];
    var h = '<h2>Finance estimator — ' + esc(dealer.name) + '</h2><div class="card">' +
      '<div class="note">Estimate only: this calculator shows what a monthly payment could look like. No credit check happens here and no financing is arranged online — talk to the dealership for the real offer.</div>' +
      '<label>Vehicle (fills in the price)</label><select id="fin-vehicle">' +
      '<option value="">— Type a price instead —</option>' +
      vehicles.map(function (v) { return '<option value="' + v.id + '">' + esc(vehicleLabel(v)) + ' — ' + money(v.price) + '</option>'; }).join('') +
      '</select>' +
      '<label>Vehicle price</label><input id="fin-price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0">' +
      '<label>Down payment</label><input id="fin-down" type="number" min="0" step="0.01" inputmode="decimal" value="0">' +
      '<label>Annual interest rate (%)</label><input id="fin-rate" type="number" min="0" step="0.1" inputmode="decimal" value="6">' +
      '<label>Term (months)</label><input id="fin-months" type="number" min="1" step="1" inputmode="numeric" value="48">' +
      '<div class="row"><button id="fin-go">Calculate</button><button id="fin-clear" class="secondary">Clear</button></div>' +
      '<p class="error" id="fin-err" hidden></p>' +
      '<div id="fin-out" style="margin-top:12px"></div></div>';
    el.innerHTML = h;
    $('fin-vehicle').addEventListener('change', function () {
      var v = vehicleById($('fin-vehicle').value);
      if (v) $('fin-price').value = v.price;
    });
    $('fin-go').addEventListener('click', function () {
      var err = $('fin-err');
      var out = $('fin-out');
      var price = Number($('fin-price').value || 0);
      var down = Number($('fin-down').value || 0);
      var rate = Number($('fin-rate').value || 0);
      var months = Math.floor(Number($('fin-months').value || 0));
      if (!(price > 0)) { err.hidden = false; err.textContent = 'Enter a vehicle price above 0.'; return; }
      if (down < 0) { err.hidden = false; err.textContent = 'Down payment cannot be negative.'; return; }
      if (down >= price) { err.hidden = false; err.textContent = 'Down payment must be less than the price.'; return; }
      if (!(months >= 1)) { err.hidden = false; err.textContent = 'Term must be at least 1 month.'; return; }
      err.hidden = true;
      var pay = monthlyPayment(price, down, rate, months);
      var principal = price - down;
      var totalPaid = round2(pay * months + down);
      var interest = round2(pay * months - principal);
      out.innerHTML = '<div class="total">Monthly payment <span class="big">' + money(pay) + '</span><br>' +
        'Total paid ' + money(totalPaid) + '<br>' +
        'Total interest ' + money(interest) + '<br>' +
        '<span class="info">' + months + ' payments of ' + money(pay) + ' + ' + money(down) + ' down</span></div>';
    });
    $('fin-clear').addEventListener('click', function () {
      $('fin-vehicle').selectedIndex = 0;
      $('fin-price').value = '';
      $('fin-down').value = '0';
      $('fin-rate').value = '6';
      $('fin-months').value = '48';
      $('fin-err').hidden = true;
      $('fin-out').innerHTML = '';
    });
  }

  /* ---------- Bookings (employee password) ---------- */
  function empGate(el, heading, after) {
    el.innerHTML = '<h2>' + heading + '</h2><div class="card">' +
      '<p class="info">Enter the employee password for this dealership to see bookings.</p>' +
      '<label>Employee password</label><input id="emp-pass" type="password" autocomplete="current-password">' +
      '<div class="row"><button id="emp-go">Unlock</button></div>' +
      '<p class="error" id="emp-err" hidden></p></div>';
    $('emp-go').addEventListener('click', function () {
      var pw = $('emp-pass').value;
      rpc('check_dealer_employee_pass', { p_slug: SLUG, p_password: pw }).then(function (ok) {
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
    return rpc('list_dealer_bookings', { p_slug: SLUG, p_epass: empPass }).then(function (d) {
      bookings = d || [];
      if (currentView === 'bookings') renderBookingsList();
      return bookings;
    }).catch(function (e) { if (!quiet) throw e; });
  }
  function renderBookings() {
    var el = $('view-bookings');
    if (!dealer) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    if (passLocked && !empUnlocked) { empGate(el, 'Bookings', renderBookings); return; }
    el.innerHTML = '<h2>Bookings — ' + esc(dealer.name) + '</h2><p class="info">Test drives and trade-in requests refresh on their own every few seconds.</p><div class="card search-bar"><input id="bk-search" type="text" placeholder="Search bookings by name, phone, email, car or anything\u2026" value="' + esc(bkSearch) + '"></div><div id="bookings-list"><p class="info">Loading…</p></div>';
    $('bk-search').addEventListener('input', function (e) { bkSearch = e.target.value; renderBookingsList(); });
    loadBookings().catch(function (e) {
      var l = $('bookings-list');
      if (l) l.innerHTML = '<p class="error">Error: ' + esc(e.message) + '</p>';
    });
  }
  function bookingDetails(b) {
    var d = b.data || {};
    var lines = [];
    if (d.name) lines.push('<b>' + esc(d.name) + '</b>');
    if (d.phone) lines.push('Phone: ' + esc(d.phone));
    if (d.email) lines.push('Email: ' + esc(d.email));
    if (b.kind === 'testdrive') {
      if (d.vehicle) lines.push('Vehicle: ' + esc(d.vehicle));
      if (d.date) lines.push('When: ' + esc(d.date) + (d.time ? ' at ' + esc(d.time) : ''));
    } else {
      if (d.make || d.model) lines.push('Car: ' + esc([d.year, d.make, d.model].filter(Boolean).join(' ')));
      if (d.mileage != null && d.mileage !== '') lines.push('Mileage: ' + fmtNum(d.mileage) + ' miles');
      if (d.condition) lines.push('Condition: ' + esc(d.condition));
      if (d.message) lines.push('Message: ' + esc(d.message));
    }
    return lines.join('<br>');
  }
  function renderBookingsList() {
    var el = $('bookings-list');
    if (!el) return;
    if (!bookings.length) { el.innerHTML = '<div class="card"><p class="info">No bookings yet.</p></div>'; return; }
    var q = bkSearch.trim().toLowerCase();
    var shown = !q ? bookings : bookings.filter(function (b) {
      var d = b.data || {};
      var hay = [bookingDetails(b).replace(/<[^>]+>/g, ' '), b.kind, (b.kind === 'tradein' ? 'Trade-in' : 'Test drive'), b.status, fmtDT(b.created_at), JSON.stringify(Object.keys(d).map(function (k) { return d[k]; }))]
        .map(function (x) { return String(x == null ? '' : x).toLowerCase(); }).join(' ');
      return hay.indexOf(q) !== -1;
    });
    if (q && !shown.length) { el.innerHTML = '<div class="card"><p class="info">No bookings match that search.</p></div>'; return; }
    var h = '';
    var finishedCount = bookings.filter(function (b) { return b.status === 'done' || b.status === 'cancelled'; }).length;
    var stayingCount = bookings.length - finishedCount;
    if (bookingsErr) h += '<p class="error">' + esc(bookingsErr) + '</p>';
    /* Clear all: two-step confirm, same pattern as Cancel below. */
    if (clearBookingsConfirm) {
      h += '<p><b>Clear all ' + finishedCount + ' finished booking' + (finishedCount === 1 ? '' : 's') + '?</b> ' + stayingCount + ' active booking' + (stayingCount === 1 ? '' : 's') + ' will stay.</p><div class="row"><button class="small danger" data-clear-yes>Yes, clear all</button><button class="small secondary" data-clear-no>Keep them</button></div>';
    } else {
      h += '<div class="row"><button class="small danger" data-clear>Clear all bookings</button></div>';
    }
    shown.forEach(function (b) {
      var kindLabel = b.kind === 'tradein' ? 'Trade-in' : 'Test drive';
      h += '<div class="card"><h3>' + kindLabel + ' #' + esc(b.id) +
        (b.status && b.status !== 'active' ? ' <span class="voided">(' + esc(b.status) + ')</span>' : '') + '</h3>' +
        '<p class="info">' + esc(fmtDT(b.created_at)) + '</p>' +
        '<p>' + bookingDetails(b) + '</p>' +
        (b.status === 'active'
          ? (cancelConfirmId === b.id
            ? '<p><b>Cancel this booking?</b></p><div class="row"><button class="small danger" data-cancel-yes="' + b.id + '" data-kind="' + b.kind + '">Yes, cancel</button><button class="small secondary" data-cancel-no="' + b.id + '">Keep it</button></div>'
            : '<div class="row"><button class="small" data-done="' + b.id + '" data-kind="' + b.kind + '">Mark done</button><button class="small danger" data-cancel="' + b.id + '" data-kind="' + b.kind + '">Cancel</button></div>')
          : '') +
        (delBookingId === b.id
          ? '<p><b>Delete this booking?</b></p><div class="row"><button class="small danger" data-del-yes="' + b.id + '" data-kind="' + b.kind + '">Yes, delete</button><button class="small secondary" data-del-no="' + b.id + '">Keep it</button></div>'
          : '<div class="row"><button class="small danger" data-del="' + b.id + '" data-kind="' + b.kind + '">Delete</button></div>') +
        '</div>';
    });
    el.innerHTML = h;
    el.querySelectorAll('[data-done]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = Number(btn.getAttribute('data-done'));
        var kind = btn.getAttribute('data-kind');
        btn.disabled = true;
        rpc('update_dealer_booking', { p_slug: SLUG, p_epass: empPass, p_kind: kind, p_id: id, p_status: 'done' })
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
        var kind = btn.getAttribute('data-kind');
        btn.disabled = true;
        rpc('update_dealer_booking', { p_slug: SLUG, p_epass: empPass, p_kind: kind, p_id: id, p_status: 'cancelled' })
          .then(function () { cancelConfirmId = null; bookingsErr = ''; return loadBookings(); })
          .catch(function (e) { cancelConfirmId = null; bookingsErr = 'Error: ' + e.message; renderBookingsList(); });
      });
    });
    el.querySelectorAll('[data-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        delBookingId = Number(btn.getAttribute('data-del'));
        bookingsErr = '';
        renderBookingsList();
      });
    });
    el.querySelectorAll('[data-del-no]').forEach(function (btn) {
      btn.addEventListener('click', function () { delBookingId = null; renderBookingsList(); });
    });
    el.querySelectorAll('[data-del-yes]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = Number(btn.getAttribute('data-del-yes'));
        var kind = btn.getAttribute('data-kind');
        btn.disabled = true;
        rpc('delete_dealer_booking', { p_slug: SLUG, p_epass: empPass, p_kind: kind, p_id: id })
          .then(function () { delBookingId = null; bookingsErr = ''; return loadBookings(); })
          .catch(function (e) { delBookingId = null; bookingsErr = 'Error: ' + e.message; renderBookingsList(); });
      });
    });
    el.querySelectorAll('[data-clear]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        clearBookingsConfirm = true;
        renderBookingsList();
      });
    });
    el.querySelectorAll('[data-clear-no]').forEach(function (btn) {
      btn.addEventListener('click', function () { clearBookingsConfirm = false; renderBookingsList(); });
    });
    el.querySelectorAll('[data-clear-yes]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        btn.disabled = true;
        rpc('clear_dealer_bookings', { p_slug: SLUG, p_epass: empPass })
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
  var REPORTS_SYSTEM = 'dealer';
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
    /* Setup while Off (2026-11-26): Setup stays reachable while the
       system or this shop is switched off — the other 17 apps
       already worked this way; these 4 showed only a notice
       because the shop was never loaded at boot. Load it now, for
       Setup only: the boot gate is untouched, init() never runs
       while off, and customer pages stay down. The login still
       gates every edit. */
    var offNotice = shopOff ? '<p class="error">This shop is currently switched off in Yently Admin — visitors see it as unavailable. Your data is still here.</p>' : systemOff ? '<p class="error">This system is currently switched off in Yently Admin — visitors see it as unavailable. Your data is still here.</p>' : '';
    if ((systemOff || shopOff) && !dealer) {
      el.innerHTML = offNotice + '<p class="info">Loading your setup…</p>';
      loadDealer().then(function (d) {
        if (!d || !d.name) {
          el.innerHTML = offNotice + '<p class="error">Dealership not found.</p>';
          return;
        }
        renderSetup();
      }).catch(function (e) {
        el.innerHTML = offNotice + '<p class="error">Error: ' + esc(e.message) + '</p>';
      });
      return;
    }
    if (!dealer) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    if (!ownerCreds) {
      el.innerHTML = offNotice + '<h2>Setup</h2><div class="card">' +
        '<p class="info">Enter the username and password Yently gave this dealership.</p>' +
        '<label>Username</label><input id="st-user" type="text" autocomplete="username">' +
        '<label>Password</label><input id="st-pass" type="password" autocomplete="current-password">' +
        '<div class="row"><button id="st-go">Log in</button></div>' +
        '<p class="error" id="st-err" hidden></p></div>';
      $('st-go').addEventListener('click', function () {
        var u = $('st-user').value.trim();
        var p = $('st-pass').value;
        rpc('check_dealer_login', { p_slug: SLUG, p_u: u, p_p: p }).then(function (ok) {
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
      el.innerHTML = '<p class="info">Loading your setup…</p>';
      loadDraft();
      return;
    }
    var h = offNotice + '<h2>Setup — ' + esc(dealer.name) + '</h2>' +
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
      '<p class="info" id="setup-email-notif-info">' + (emailNotifOn ? 'On — you get an email every time someone books a test drive or sends a trade-in on your page.' : 'Off — you will not get emails when someone books a test drive or sends a trade-in.') + '</p>' +
      '<div class="row"><button type="button" id="setup-email-notif-on" class="secondary">Turn on</button> <button type="button" id="setup-email-notif-off" class="secondary">Turn off</button></div>' +
      '<p class="info" id="setup-email-notif-out"></p></div>' +
      '<div class="card"><h3>Dealership details</h3>' +
      '<p class="info">' + (directUploadOn ? 'Direct Upload is on for this page — your changes go live the moment you upload them.' : 'Changes save as a draft. Upload for approval and the admin makes them live.') + '</p>' +
      '<label>Dealership name</label><input id="d-name" type="text" value="' + esc(draft.name || '') + '">' +
      '<label>Icon picture</label>' +
      '<div class="icon-field">' +
      '<img id="setup-icon-preview" class="icon-preview" src="' + esc(draft.icon || '') + '" alt=""' + (draft.icon ? '' : ' hidden') + '>' +
      '<input id="setup-icon-file" type="file" accept="image/*">' +
      '<button type="button" id="setup-icon-remove" class="small secondary">Remove icon</button>' +
      '</div>' +
      '<p class="info" id="setup-icon-out">One small picture shown next to the dealership name. It is shrunk to 200px before uploading.</p>' +
      '<label>Address</label><input id="d-address" type="text" value="' + esc(draft.address || '') + '">' +
      '<label>Phone</label><input id="d-phone" type="tel" value="' + esc(draft.phone || '') + '">' +
      '<label>Hours</label><input id="d-hours" type="text" value="' + esc(draft.hours || '') + '">' +
      '<label>About</label><textarea id="d-about">' + esc(draft.about || '') + '</textarea>' +
      '</div>' +
      '<div class="card"><h3>Vehicles</h3>' +
      '<p class="info">Vehicles are part of your draft — add or edit them below, then use Save draft or Upload for approval at the bottom of this page.</p>' +
      '<div id="vehicles-list"></div>' +
      '<h3 id="vehicle-form-title">Add a vehicle</h3>' +
      '<label>Make</label><input id="v-make" type="text" placeholder="e.g. Toyota">' +
      '<label>Model</label><input id="v-model" type="text" placeholder="e.g. Camry LE">' +
      '<label>Year</label><input id="v-year" type="number" min="1900" max="2100" step="1" inputmode="numeric">' +
      '<label>Price</label><input id="v-price" type="number" min="0" step="0.01" inputmode="decimal">' +
      '<label>Mileage</label><input id="v-mileage" type="number" min="0" step="1" inputmode="numeric">' +
      '<label>Fuel</label><input id="v-fuel" type="text" placeholder="Petrol, Diesel, Electric, Hybrid…">' +
      '<label>Transmission</label><input id="v-transmission" type="text" placeholder="Automatic, Manual…">' +
      '<label>Body style</label><input id="v-body" type="text" placeholder="Sedan, SUV, Pickup…">' +
      '<label>Condition</label><select id="v-condition"><option value="Used" selected>Used</option><option value="New">New</option></select>' +
      '<label>Exterior colour</label><input id="v-exterior" type="text">' +
      '<label>Interior colour</label><input id="v-interior" type="text">' +
      '<label>Doors</label><input id="v-doors" type="number" min="0" step="1" inputmode="numeric">' +
      '<label>Drivetrain</label><input id="v-drivetrain" type="text" placeholder="Front Wheel Drive…">' +
      '<label>Stock no.</label><input id="v-stock" type="text" placeholder="e.g. DL-001">' +
      '<label>Description</label><textarea id="v-desc"></textarea>' +
      '<label>Pictures (up to 7)</label>' +
      '<input id="v-pics" type="file" accept="image/*" multiple>' +
      '<div id="v-pics-list"></div>' +
      '<p class="error" id="v-pics-status" hidden></p>' +
      '<div class="row"><button id="v-save">Save vehicle</button>' +
      '<button id="v-cancel" class="secondary" hidden>Cancel edit</button></div>' +
      '<p class="error" id="v-err" hidden></p></div>' +
      '<div class="card"><h3>Test drive times</h3>' +
      '<p class="info">Customers pick from these times; a time already booked for a vehicle is greyed out and cannot be booked twice for that vehicle. Changes save with the draft below.</p>' +
      '<label>Test-drive slots</label><select id="setup-bk-slot">' +
      [15, 20, 30, 45, 60].map(function (n) { return '<option value="' + n + '"' + (bookingSettings(draft).slotMinutes === n ? ' selected' : '') + '>Every ' + n + ' minutes</option>'; }).join('') +
      '</select>' +
      '<label>First test drive</label><input id="setup-bk-open" type="time" value="' + bookingSettings(draft).open + '">' +
      '<label>Closing time (last test drive must end by)</label><input id="setup-bk-close" type="time" value="' + bookingSettings(draft).close + '">' +
      '<label>Lunch break start (optional)</label><input id="setup-bk-lunch-start" type="time" value="' + bookingSettings(draft).lunchStart + '">' +
      '<label>Lunch break end (optional)</label><input id="setup-bk-lunch-end" type="time" value="' + bookingSettings(draft).lunchEnd + '">' +
      '<label>Minimum notice (hours)</label><input id="setup-bk-notice" type="number" min="0" step="0.5" inputmode="decimal" value="' + bookingSettings(draft).minNoticeHours + '">' +
      '<label>Closed days</label><div class="row">' +
      ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(function (name, i) {
        return '<label style="display:inline-flex;gap:4px;align-items:center;margin-right:10px;"><input type="checkbox" data-closed-day="' + i + '"' + (bookingSettings(draft).closedDays.indexOf(i) !== -1 ? ' checked' : '') + '> ' + name + '</label>';
      }).join('') +
      '</div></div>' +
      '<div class="card"><h3>Save your changes</h3>' +
      '<p class="info">This sends the whole page for approval — dealership details and test drive times together.</p>' +
      '<div class="row"><button id="d-save">Save draft</button>' +
      '<button id="d-upload" class="secondary">' + (directUploadOn ? 'Upload — goes live right away' : 'Upload for approval') + '</button></div>' +
      '<p class="info" id="d-status">Draft status: ' + esc(draftStatus) + (draftStatus === 'pending' ? ' — waiting for Yently to approve it.' : draftStatus === 'approved' ? ' — approved, live now.' : ' — not sent yet.') + '</p>' +
      '<p class="error" id="d-err" hidden></p></div>';
    el.innerHTML = h;
    /* Add-ons section: the ☰ menu, the details panel and the
       active list (see renderAddonsSection). Replaces the old
       one-line-per-add-on Setup lines and the Chats card. */
    renderAddonsSection();
    renderVehiclesList();
    $('d-save').addEventListener('click', function () { saveDraft(false); });
    $('d-upload').addEventListener('click', function () { saveDraft(true); });
    $('v-save').addEventListener('click', saveVehicle);
    $('v-cancel').addEventListener('click', function () { vehicleEditId = null; renderSetup(); });
    if (!vehicleEditId) vehiclePics = [];
    renderVehiclePics();
    $('v-pics').addEventListener('change', onVehiclePicsChosen);
    wireIconField();
    /* Email notifications: On/Off saved on their own — not part of
       the vehicles draft. The switch only gates the owner's copy; Yently
       always gets one. */
    var emailNotifInfo = function () {
      var info = $('setup-email-notif-info');
      if (info) info.textContent = emailNotifOn ? 'On — you get an email every time someone books a test drive or sends a trade-in on your page.' : 'Off — you will not get emails when someone books a test drive or sends a trade-in.';
      var onBtn = $('setup-email-notif-on');
      var offBtn = $('setup-email-notif-off');
      if (onBtn) onBtn.disabled = emailNotifOn;
      if (offBtn) offBtn.disabled = !emailNotifOn;
    };
    emailNotifInfo();
    var emailNotifSave = function (on) {
      var out = $('setup-email-notif-out');
      if (out) out.textContent = 'Saving…';
      rpc('set_email_notifications', { p_owner_type: 'dealer', p_owner_key: SLUG, p_enabled: on, p_u: ownerCreds.u, p_p: ownerCreds.p }).then(function () {
        emailNotifOn = on;
        emailNotifInfo();
        if (out) out.textContent = on ? 'Email notifications turned on — you will get an email on every test drive or trade-in.' : 'Email notifications turned off — you will not get test drive or trade-in emails.';
      }).catch(function (err) {
        if (out) out.textContent = 'Could not save: ' + err.message;
      });
    };
    var emailOnBtn = $('setup-email-notif-on');
    if (emailOnBtn) emailOnBtn.addEventListener('click', function () { emailNotifSave(true); });
    var emailOffBtn = $('setup-email-notif-off');
    if (emailOffBtn) emailOffBtn.addEventListener('click', function () { emailNotifSave(false); });
  }
  function renderVehiclesList() {
    var el = $('vehicles-list');
    if (!el) return;
    var vehicles = (draft && draft.vehicles) || [];
    if (!vehicles.length) { el.innerHTML = '<p class="info">No vehicles yet.</p>'; return; }
    var h = '';
    vehicles.forEach(function (v) {
      h += '<div class="cart-line"><div><b>' + esc(vehicleLabel(v)) + '</b><br><span class="info">' + money(v.price) + (v.mileage != null && v.mileage !== '' ? ' · ' + fmtNum(v.mileage) + ' miles' : '') + (v.stock_no ? ' · ' + esc(v.stock_no) : '') + '</span></div>' +
        '<div class="row"><button class="small secondary" data-edit="' + v.id + '">Edit</button>' +
        (delConfirmId === v.id
          ? '<span><b>Delete "' + esc(vehicleLabel(v)) + '"?</b> <button class="small danger" data-del-yes="' + v.id + '">Yes, delete</button> <button class="small secondary" data-del-no="' + v.id + '">Keep it</button></span>'
          : '<button class="small danger" data-del="' + v.id + '">Delete</button>') + '</div></div>';
    });
    el.innerHTML = h;
    el.querySelectorAll('[data-edit]').forEach(function (b) {
      b.addEventListener('click', function () {
        var v = ((draft && draft.vehicles) || []).filter(function (x) { return Number(x.id) === Number(b.getAttribute('data-edit')); })[0] || null;
        if (!v) return;
        vehicleEditId = v.id;
        $('v-make').value = v.make || '';
        $('v-model').value = v.model || '';
        $('v-year').value = v.year == null ? '' : v.year;
        $('v-price').value = v.price == null ? '' : v.price;
        $('v-mileage').value = v.mileage == null ? '' : v.mileage;
        $('v-fuel').value = v.fuel || '';
        $('v-transmission').value = v.transmission || '';
        $('v-body').value = v.body_style || '';
        $('v-condition').value = v.condition || 'Used';
        $('v-exterior').value = v.exterior || '';
        $('v-interior').value = v.interior || '';
        $('v-doors').value = v.doors == null ? '' : v.doors;
        $('v-drivetrain').value = v.drivetrain || '';
        $('v-stock').value = v.stock_no || '';
        $('v-desc').value = v.description || '';
        vehiclePics = (v.pics || []).slice();
        renderVehiclePics();
        $('vehicle-form-title').textContent = 'Edit vehicle — ' + vehicleLabel(v);
        $('v-cancel').hidden = false;
        window.scrollTo(0, document.getElementById('vehicle-form-title').offsetTop - 80);
      });
    });
    el.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        delConfirmId = Number(b.getAttribute('data-del'));
        renderVehiclesList();
      });
    });
    el.querySelectorAll('[data-del-no]').forEach(function (b) {
      b.addEventListener('click', function () { delConfirmId = null; renderVehiclesList(); });
    });
    el.querySelectorAll('[data-del-yes]').forEach(function (b) {
      b.addEventListener('click', function () {
        var vid = Number(b.getAttribute('data-del-yes'));
        draft = collectDraft();
        draft.vehicles = (draft.vehicles || []).filter(function (x) { return Number(x.id) !== vid; });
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
      vehicles: (draft.vehicles || []).slice(),
      booking: {
        slotMinutes: Number($('setup-bk-slot').value) || 30,
        open: $('setup-bk-open').value || '09:00',
        close: $('setup-bk-close').value || '18:30',
        lunchStart: $('setup-bk-lunch-start').value || '',
        lunchEnd: $('setup-bk-lunch-end').value || '',
        minNoticeHours: $('setup-bk-notice').value.trim() === '' ? 1 : Math.max(0, Number($('setup-bk-notice').value) || 0),
        closedDays: Array.prototype.slice.call(document.querySelectorAll('[data-closed-day]:checked')).map(function (c) { return Number(c.getAttribute('data-closed-day')); })
      }
    };
  }
  function saveDraft(upload) {
    var d = collectDraft();
    var err = $('d-err');
    if (!d.name) { err.hidden = false; err.textContent = 'Dealership name is required.'; return; }
    err.hidden = true;
    rpc('save_dealer_draft', { p_slug: SLUG, p_u: ownerCreds.u, p_p: ownerCreds.p, p_draft: d })
      .then(function () {
        draft = d;
        draftStatus = 'editing';
        if (!upload) {
          $('d-status').textContent = 'Draft status: editing — saved, not sent yet.';
          return;
        }
        return rpc('submit_dealer_draft', { p_slug: SLUG, p_u: ownerCreds.u, p_p: ownerCreds.p }).then(function () {
          draftStatus = directUploadOn ? 'approved' : 'pending';
          $('d-status').textContent = directUploadOn ? 'Draft status: approved — live right away.' : 'Draft status: pending — waiting for Yently to approve it.';
          notifyEmail((directUploadOn ? 'Dealer upload — live right away: ' : 'Dealer draft for approval: ') + d.name, 'dealer_draft', { slug: SLUG, name: d.name, status: directUploadOn ? 'Live right away — no approval needed' : undefined });
        });
      })
      .catch(function (e) { err.hidden = false; err.textContent = 'Error: ' + e.message; });
  }
  /* ---------- Vehicle pictures (Setup) ---------- */
  /* Shrink a picture in the browser before it is stored. Vehicle
     pictures are shrunk to 800px on the long edge at JPEG quality 0.8
     — big enough to see the car, not high quality. PNGs stay PNG,
     small pictures untouched, and anything that fails falls back to
     the original file. */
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
  /* Upload one picture to the product-images bucket, under store/dealer/,
     and return its public URL. Anon uploads are only allowed under
     store/ — this path qualifies, and the bucket is publicly readable. */
  function uploadVehiclePicture(file) {
    return shrinkImage(file, 800, 0.8).then(function (up) {
      var safe = up.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      var path = 'store/dealer/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + safe;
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
  function renderVehiclePics() {
    var el = $('v-pics-list');
    if (!el) return;
    var h = '<p class="info">' + vehiclePics.length + ' of 7 pictures</p>';
    if (vehiclePics.length) {
      h += '<div class="pic-thumbs">';
      vehiclePics.forEach(function (url, i) {
        h += '<div class="pic-thumb"><img src="' + esc(url) + '" alt="Vehicle picture ' + (i + 1) + '"><button class="small danger" data-pic-remove="' + i + '">Remove</button></div>';
      });
      h += '</div>';
    }
    el.innerHTML = h;
    el.querySelectorAll('[data-pic-remove]').forEach(function (b) {
      b.addEventListener('click', function () {
        vehiclePics.splice(Number(b.getAttribute('data-pic-remove')), 1);
        renderVehiclePics();
      });
    });
  }
  function onVehiclePicsChosen() {
    var input = $('v-pics');
    var status = $('v-pics-status');
    var files = (input && input.files) ? Array.prototype.slice.call(input.files) : [];
    if (!files.length) return;
    var room = 7 - vehiclePics.length;
    if (room <= 0) {
      if (status) { status.hidden = false; status.textContent = 'This vehicle already has 7 pictures — remove one to add another.'; }
      input.value = '';
      return;
    }
    if (files.length > room) {
      if (status) { status.hidden = false; status.textContent = 'Only 7 pictures per vehicle — the extra ' + (files.length - room) + ' picture(s) were not added.'; }
    } else if (status) { status.hidden = true; }
    input.value = '';
    var chain = Promise.resolve();
    files.slice(0, room).forEach(function (file) {
      chain = chain.then(function () { return uploadVehiclePicture(file); }).then(function (url) {
        vehiclePics.push(url);
        renderVehiclePics();
      }).catch(function (err) {
        if (status) { status.hidden = false; status.textContent = 'Upload failed: ' + err.message; }
      });
    });
  }
  function collectVehicle() {
    var year = $('v-year').value.trim();
    var price = $('v-price').value.trim();
    var mileage = $('v-mileage').value.trim();
    var doors = $('v-doors').value.trim();
    return {
      make: $('v-make').value.trim(),
      model: $('v-model').value.trim(),
      year: year === '' ? null : Math.floor(Number(year)),
      price: price === '' ? 0 : Number(price),
      mileage: mileage === '' ? null : Math.floor(Number(mileage)),
      fuel: $('v-fuel').value.trim(),
      transmission: $('v-transmission').value.trim(),
      body_style: $('v-body').value.trim(),
      condition: $('v-condition').value,
      exterior: $('v-exterior').value.trim(),
      interior: $('v-interior').value.trim(),
      doors: doors === '' ? null : Math.floor(Number(doors)),
      drivetrain: $('v-drivetrain').value.trim(),
      stock_no: $('v-stock').value.trim(),
      description: $('v-desc').value.trim(),
      pics: vehiclePics.slice()
    };
  }
  function saveVehicle() {
    var err = $('v-err');
    var v = collectVehicle();
    if (!v.make || !v.model) { err.hidden = false; err.textContent = 'Make and model are required.'; return; }
    if (!(v.price >= 0)) { err.hidden = false; err.textContent = 'Price must be 0 or more.'; return; }
    err.hidden = true;
    draft = collectDraft();
    draft.vehicles = draft.vehicles || [];
    if (vehicleEditId) {
      v.id = vehicleEditId;
      draft.vehicles = draft.vehicles.map(function (x) { return Number(x.id) === Number(vehicleEditId) ? v : x; });
    } else {
      v.id = -Date.now();
      draft.vehicles.push(v);
    }
    vehicleEditId = null;
    renderSetup();
  }
  function loadDraft() {
    rpc('get_dealer_draft', { p_slug: SLUG, p_u: ownerCreds.u, p_p: ownerCreds.p })
      .then(function (d) {
        draft = d || {};
        /* Vehicles live in the draft too (submit-for-approval rework):
           a draft with no vehicle list starts from the live list, so
           the owner edits from what visitors see now. */
        if (!Array.isArray(draft.vehicles)) draft.vehicles = JSON.parse(JSON.stringify((dealer && dealer.vehicles) || []));
        draftStatus = 'editing';
        /* Direct Upload switch: see the note by directUploadOn. */
        return rpc('direct_upload_enabled', { p_owner_type: 'dealer', p_owner_key: SLUG }).then(function (on) {
          directUploadOn = (on === true);
        }).catch(function () { directUploadOn = false; }).then(function () {
          /* Direct Upload trial: the free first month's end date, when
             one is running — null otherwise; any failure leaves it
             null, so the details panel shows no trial line. */
          return rpc('direct_upload_trial_until', { p_owner_type: 'dealer', p_owner_key: SLUG }).then(function (until) {
            directUploadTrialUntil = until || null;
          }).catch(function () { directUploadTrialUntil = null; });
        }).then(function () {
          /* Reports switch: see the note by reportsOn. */
          return rpc('reports_enabled', { p_owner_type: 'dealer', p_owner_key: SLUG }).then(function (on) {
            reportsOn = (on === true);
          }).catch(function () { reportsOn = false; });
        }).then(function () {
          /* TV Gallery switch: see the note by tvGalleryOn. */
          return rpc('tv_gallery_enabled', { p_owner_type: 'dealer', p_owner_key: SLUG }).then(function (on) {
            tvGalleryOn = (on === true);
          }).catch(function () { tvGalleryOn = false; });
        }).then(function () {
          /* Live Chat switch: see the note by chatOn. */
          return rpc('shop_chat_enabled', { p_owner_type: 'dealer', p_owner_key: SLUG }).then(function (on) {
            chatOn = (on === true);
          }).catch(function () { chatOn = false; });
        }).then(function () {
          /* Clean Link: whether the shop already has one
             (clean_link_exists, public RPC) — for the Add-ons
             section's Clean Link panel and active list. */
          return rpc('clean_link_exists', { p_system: 'dealer', p_slug: SLUG }).then(function (has) {
            hasCleanLink = (has === true);
          }).catch(function () { hasCleanLink = false; });
        }).then(function () {
          /* Remove Branding switch: whether Yently switched the
             "Powered by YENTLY.com" banners off for this shop
             (branding_removed, public RPC) — for the Add-ons
             section's Remove Branding panel and active list. */
          return rpc('branding_removed', { p_owner_type: 'dealer', p_owner_key: SLUG }).then(function (on) {
            brandingRemoved = (on === true);
          }).catch(function () { brandingRemoved = false; });
        }).then(function () {
          /* Email notifications switch: whether the owner gets an email
             on every submission (email_notifications_enabled). Fail OPEN:
             any failure leaves them on, so a failed check never silences
             the owner. Yently's own copy is not gated by this switch. */
          return rpc('email_notifications_enabled', { p_owner_type: 'dealer', p_owner_key: SLUG }).then(function (on) {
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
      $('site-name').textContent = 'Dealer';
      $('view-vehicles').innerHTML = '<div class="card"><h2>Dealer not found</h2><p class="info">This dealer page needs your own dealership link — ask Yently for it.</p></div>';
      return;
    }
    loadDealer().then(function (d) {
      if (!d) {
        $('site-name').textContent = 'Dealer';
        $('view-vehicles').innerHTML = '<div class="card"><h2>Dealer not found</h2><p class="info">No dealership with this link yet. Ask Yently to set it up.</p></div>';
        return;
      }
      mountShopChatBubble(d.name, '');
      return rpc('dealer_pass_status', { p_slug: SLUG }).then(function (st) {
        passLocked = st === 'locked';
        empUnlocked = !passLocked;
        renderVehicles();
      });
    }).catch(function (e) {
      $('view-vehicles').innerHTML = '<p class="error">Error: ' + esc(e.message) + '</p>';
    });
  }
  resolveSlug().then(function () { return Promise.all([checkSystemOff(), checkShopOff()]); }).then(function (res) { var off = res[0] || res[1];
    if (off) {
      systemOff = res[0]; shopOff = res[1];
      $('site-name').textContent = 'Dealer';
      $('view-vehicles').innerHTML = shopOff ? '<div class="error">This shop is currently unavailable. Yently has switched it off for now — please check back later, or contact Yently if you need help.</div>' : '<div class="error">This system is currently unavailable. Yently has switched it off for now — please check back later, or contact Yently if you need help.</div>';
      return;
    }
    init();
  });
  initDemoCopy();
})();
