/* Barbers page app — ONE folder for every barber shop.
   The shop comes from its own private link, and its services, info,
   and bookings live in the database — there is no data.json file here.
   Visitors see the last APPROVED services. Anyone can book an
   appointment (no login); Serving Now is public too, but it shows
   INITIALS ONLY — the server never sends names, phones, emails or
   notes to that page, so customer privacy cannot leak through it.
   The shop's own username + password open Setup (draft + Upload
   for approval, as diner); one shared employee password opens
   Bookings, where the barber runs the Stopwatch beside every
   Cancel button. All credentials live in memory only: a reload
   asks again, exactly like the barber intake form. */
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
  var SLUG = String(params.s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
  var SLUG_FROM_PATH = false;
  var slugResolved = false;
  if (!SLUG) {
    // Clean link (yently.com/<slug>): the middleware rewrites the
    // page server-side, so location.search is empty in the browser.
    // The shop slug is then the last path segment. Ignore this
    // system's own folder name, so a bare /barbers visit still
    // shows "not found" by design.
    var segs = location.pathname.split('/').filter(function (s) { return s; });
    var lastSeg = (segs[segs.length - 1] || '').toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
    if (lastSeg && lastSeg !== 'barbers') { SLUG = lastSeg; SLUG_FROM_PATH = true; }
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

  var data = null; // live services/info (visitors)
  var draft = null; // staff draft (Setup)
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
  var staffCreds = null; // {u, p} in memory only, never stored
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
    window.ShopChat.mountBubble(wrap, { ownerType: 'barbers', ownerKey: SLUG, shopName: shopName || 'this shop', ownerEmail: ownerEmail || '' });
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
  var ADDONS_SYSTEM = 'barbers';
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
      if (cleanAdd) cleanAdd.onclick = function () { var t = $('setup-addons-clean-type'); window.location.href = '/?add=' + encodeURIComponent(t ? t.value : 'clean:website') + '&shop=barbers&slug=' + encodeURIComponent(SLUG) + '&addon=1'; };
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
          window.ShopChat.mountInbox(inbox, { ownerType: 'barbers', ownerKey: SLUG, creds: { u: staffCreds.u, p: staffCreds.p } });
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
    return rpc('tv_gallery_save', { p_system: ADDONS_SYSTEM, p_slug: SLUG, p_u: staffCreds.u, p_p: staffCreds.p, p_message: message, p_pics: pics });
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
      fetch(SUPABASE_URL + '/rest/v1/clean_links?system=eq.barbers&shop_slug=eq.' + encodeURIComponent(SLUG) + '&select=slug', {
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
  var empUnlocked = false; // true once the employee password is entered, or when the shop has none set
  var bookings = []; // employee view (full details)
  var cancelBookingId = null; // booking id awaiting an in-page cancel confirmation
  var delBookingId = null; // booking id awaiting an in-page delete confirmation
  var clearBookingsConfirm = false; // true while the clear-all-bookings confirm is showing
  var serving = []; // public Serving Now rows (initials only)
  var bookingsTimer = null;
  var servingTimer = null;
  var servingClock = null;
  var currentView = 'book';
  var bookSearch = ''; // public services search text, kept while typing
  var bkSelectedTime = ''; // chosen time-slot button ('' = none yet)
  var bkBooked = []; // active bookings that day: [{time, duration}] only
  var bkBookedDate = ''; // date bkBooked belongs to

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return '$' + Number(n || 0).toFixed(2); }
  function todayLocal() {
    var d = new Date();
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function updateBadges() {
    var bc = $('bookings-count');
    var active = bookings.filter(function (b) { return b.status === 'active'; }).length;
    bc.hidden = active === 0;
    bc.textContent = active;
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
      return rpc('shop_is_visible', { p_system: 'barbers', p_slug: SLUG }).then(function (v) {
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
          if (rows[i] && rows[i].system === 'barbers') return rows[i].visible === false;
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
/* ---------- Private demo copies (2026-12-26) ----------
     Master demo: banner + "Get your own private copy" button.
     A copy: banner with hours left; notifyEmail is skipped.
     Expired copy: banner says so (cleanup deletes it lazily). */
  var DEMO_SYSTEM = 'barbers';
  var DEMO_MASTER_SLUG = 'demo-barber';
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
      var div = demoBanner('<b>This is the Yently Barber demo.</b> ' +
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
     the original file). */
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
  /* One small picture per service, same shrink as the icon (200px,
     JPEG 0.8, PNGs stay PNG). Uploaded at once to store/barber-items/
     and stored on the draft service as `pic` — a public URL or ''. */
  function uploadItemPicture(file) {
    return shrinkIconImage(file).then(function (up) {
      var safe = up.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      var path = 'store/barber-items/' + SLUG + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + safe;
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
        var urlField = $('setup-icon-url');
        if (urlField) urlField.value = url;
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
      var urlField = $('setup-icon-url');
      if (urlField) urlField.value = '';
      var out = $('setup-icon-out');
      if (out) out.textContent = 'Icon removed — save the draft to keep it removed.';
      var file = $('setup-icon-file');
      if (file) file.value = '';
    });
  }

  /* ---------- Staff sign-in (owner, Setup only) ---------- */
  function staffUnlocked() { return !!staffCreds; }
  function renderStaffLogin(el, heading, after) {
    el.innerHTML = '<h2>' + heading + '</h2><div class="card">' +
      '<p class="info">Enter the username and password Yently gave this shop.</p>' +
      '<label>Username</label><input id="st-user" type="text" autocomplete="username">' +
      '<label>Password</label><input id="st-pass" type="password" autocomplete="current-password">' +
      '<div class="row"><button id="st-go">Sign in</button></div>' +
      '<div id="st-out" style="margin-top:12px"></div></div>';
    $('st-go').addEventListener('click', function () {
      var out = $('st-out');
      var u = $('st-user').value.trim();
      var p = $('st-pass').value;
      out.innerHTML = '<p class="info">Checking…</p>';
      rpc('check_barbershop_login', { p_slug: SLUG, p_username: u, p_password: p }).then(function (ok) {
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

  /* ---------- Employee unlock (Bookings only) ---------- */
  /* Bookings need the shop's shared employee password — one password
     for everybody, set by the admin. Nothing is stored: a reload
     asks again. Shops with no password set skip this entirely
     (empUnlocked starts true for them, see the start block). */
  function renderEmpPrompt(el, after) {
    el.innerHTML = '<h2>Bookings</h2><div class="card">' +
      '<p class="info">Enter the employee password for this shop to see bookings.</p>' +
      '<label>Employee password</label><input id="emp-pass" type="password" autocomplete="current-password">' +
      '<div class="row"><button id="emp-go">Unlock</button></div>' +
      '<div id="emp-out" style="margin-top:12px"></div></div>';
    $('emp-go').addEventListener('click', function () {
      var out = $('emp-out');
      var p = $('emp-pass').value;
      out.innerHTML = '<p class="info">Checking…</p>';
      rpc('check_barbershop_employee_pass', { p_slug: SLUG, p_password: p }).then(function (ok) {
        if (ok === true) {
          empPass = p;
          empUnlocked = true;
          after();
        } else {
          out.innerHTML = '<p class="error">Wrong employee password.</p>';
        }
      }).catch(function () {
        out.innerHTML = '<p class="error">Could not reach the sign-in check. Please try again in a moment.</p>';
      });
    });
  }
  function needEmp(el, view) {
    if (empUnlocked) return false;
    renderEmpPrompt(el, function () { show(view); });
    return true;
  }

  function stopBookingsPoll() {
    if (bookingsTimer) { clearInterval(bookingsTimer); bookingsTimer = null; }
  }
  function stopServingPoll() {
    if (servingTimer) { clearInterval(servingTimer); servingTimer = null; }
    if (servingClock) { clearInterval(servingClock); servingClock = null; }
  }

  function show(view) {
    currentView = view;
    if (view !== 'setup') stopShopChat();
    if (view !== 'bookings') stopBookingsPoll();
    if (view !== 'serving') stopServingPoll();
    ['book', 'bookings', 'serving', 'setup'].forEach(function (v) {
      $('view-' + v).hidden = v !== view;
    });
    document.querySelectorAll('#tabs button').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-view') === view);
    });
    if (view === 'book') renderBook();
    if (view === 'bookings') openBookings();
    if (view === 'serving') openServing();
    if (view === 'setup') openSetup();
    window.scrollTo(0, 0);
  }

  /* ---------- Book (public, no login) ---------- */
  function serviceMatches(s, q) {
    if (!q) return true;
    return String(s.name || '').toLowerCase().indexOf(q) !== -1;
  }
  /* The services grid alone, re-rendered as the visitor types in the
     search box, so the search input never loses focus. Each service
     shows its small picture on the right (96×72, the same size as
     the dealer Setup thumbnails); services without one show none. */
  function renderBookGrid() {
    var grid = $('book-grid');
    if (!grid) return;
    var q = (bookSearch || '').toLowerCase();
    var services = (data.services || []).filter(function (s) { return serviceMatches(s, q); });
    if (!services.length) {
      grid.innerHTML = '<p class="info">' + (bookSearch ? 'No services match your search.' : 'No services listed yet — check back soon.') + '</p>';
      return;
    }
    var html = '<div class="menu-grid">';
    services.forEach(function (s) {
      html += '<div class="menu-item"><div class="item-top"><div class="item-text"><h3>' + esc(s.name) + '</h3>' +
        (s.description ? '<div class="desc">' + esc(s.description) + '</div>' : '') + '</div>' +
        (s.pic ? '<img class="item-pic" src="' + esc(s.pic) + '" alt="">' : '') +
        '</div><div class="row"><span class="price">' + money(s.price) + '</span>' +
        '<span class="info">' + (s.duration ? s.duration + ' min' : '') + '</span></div></div>';
    });
    html += '</div>';
    grid.innerHTML = html;
  }
  /* ---------- Booking slots ----------
     Settings live in the shop JSON as data.booking (draft -> live with
     everything else). Shops that never set them get the defaults:
     30 minutes, 1 chair, 9:00-19:00, closed Sunday, 1 hour notice.
     The server re-checks capacity inside place_barbershop_booking
     (shop row lock), so these buttons are guidance, not the guard. */
  function bookingSettings(src) {
    var b = (src && src.booking) || {};
    function num(v, d) { var n = Number(v); return isFinite(n) && n > 0 ? n : d; }
    function tm(v, d) { return /^\d{2}:\d{2}$/.test(v || '') ? v : d; }
    var slot = num(b.slotMinutes, 30);
    if ([15, 20, 30, 45, 60].indexOf(slot) === -1) slot = 30;
    return {
      slotMinutes: slot,
      chairs: Math.min(20, Math.max(1, Math.round(num(b.chairs, 1)))),
      open: tm(b.open, '09:00'),
      close: tm(b.close, '19:00'),
      lunchStart: tm(b.lunchStart, ''),
      lunchEnd: tm(b.lunchEnd, ''),
      closedDays: Array.isArray(b.closedDays) ? b.closedDays.map(Number) : [0],
      minNoticeMinutes: b.minNoticeMinutes == null ? 60 : Math.max(0, Number(b.minNoticeMinutes) || 0)
    };
  }
  function toMin(t) { var a = String(t || '').split(':'); return Number(a[0]) * 60 + Number(a[1] || 0); }
  function toTime(m) { var h = Math.floor(m / 60), mm = m % 60; return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm; }
  function fmtTime(t) {
    var m = toMin(t), h = Math.floor(m / 60), mm = m % 60;
    var ap = h >= 12 ? 'PM' : 'AM'; var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + (mm < 10 ? '0' : '') + mm + ' ' + ap;
  }
  /* Is [start, start+dur) bookable? Every slot-sized piece of it must
     have fewer overlapping active bookings than chairs. */
  function slotFree(cfg, start, dur) {
    for (var seg = start; seg < start + dur; seg += cfg.slotMinutes) {
      var segEnd = Math.min(seg + cfg.slotMinutes, start + dur);
      var count = 0;
      bkBooked.forEach(function (b) {
        var bs = toMin(b.time), bd = Number(b.duration) > 0 ? Number(b.duration) : cfg.slotMinutes;
        if (bs < segEnd && seg < bs + bd) count++;
      });
      if (count >= cfg.chairs) return false;
    }
    return true;
  }
  function renderTimeSlots() {
    var box = $('bk-times');
    if (!box) return;
    var cfg = bookingSettings(data);
    var date = $('bk-date') ? $('bk-date').value : '';
    var si = $('bk-service') ? $('bk-service').value : '';
    var svc = si === '' ? null : (data.services || [])[Number(si)];
    var dur = svc && Number(svc.duration) > 0 ? Number(svc.duration) : cfg.slotMinutes;
    if (!date) { box.innerHTML = '<p class="info">Pick a date to see available times.</p>'; return; }
    var dow = new Date(date + 'T12:00:00').getDay();
    if (cfg.closedDays.indexOf(dow) !== -1) {
      bkSelectedTime = '';
      box.innerHTML = '<p class="info">Closed that day — please pick another date.</p>';
      return;
    }
    if (bkBookedDate !== date) { box.innerHTML = '<p class="info">Loading times…</p>'; return; }
    var open = toMin(cfg.open), close = toMin(cfg.close);
    var lunchS = cfg.lunchStart ? toMin(cfg.lunchStart) : -1;
    var lunchE = cfg.lunchEnd ? toMin(cfg.lunchEnd) : -1;
    var now = new Date();
    var isToday = date === todayLocal();
    var earliest = isToday ? now.getHours() * 60 + now.getMinutes() + cfg.minNoticeMinutes : -1;
    var html = '', any = false;
    for (var t = open; t + dur <= close; t += cfg.slotMinutes) {
      if (lunchS >= 0 && lunchE > lunchS && t < lunchE && lunchS < t + dur) continue;
      if (t < earliest) continue;
      any = true;
      var free = slotFree(cfg, t, dur);
      var time = toTime(t);
      if (!free && bkSelectedTime === time) bkSelectedTime = '';
      html += '<button type="button" class="slot-btn' + (bkSelectedTime === time ? ' selected' : '') + '" data-slot="' + time + '"' + (free ? '' : ' disabled') + '>' + fmtTime(time) + '</button>';
    }
    if (!any) { box.innerHTML = '<p class="info">No times left that day — please pick another date.</p>'; return; }
    box.innerHTML = '<div class="slot-grid">' + html + '</div>' +
      '<p class="info">Grey times are fully booked.' + (dur > cfg.slotMinutes ? ' This service takes ' + dur + ' minutes.' : '') + '</p>';
    box.querySelectorAll('[data-slot]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        bkSelectedTime = btn.getAttribute('data-slot');
        renderTimeSlots();
      });
    });
  }
  function refreshBookedSlots() {
    var date = $('bk-date') ? $('bk-date').value : '';
    if (!date) { renderTimeSlots(); return; }
    bkBookedDate = '';
    renderTimeSlots();
    rpc('list_barbershop_booked_slots', { p_slug: SLUG, p_date: date }).then(function (rows) {
      bkBooked = rows || [];
      bkBookedDate = date;
      renderTimeSlots();
    }).catch(function () {
      /* If the slots check is unreachable, show the times anyway —
         the server still re-checks capacity on submit. */
      bkBooked = [];
      bkBookedDate = date;
      renderTimeSlots();
    });
  }
  function renderBook() {
    var el = $('view-book');
    if (!data) { el.innerHTML = '<p class="info">Loading…</p>'; return; }
    var info = '<div class="card info">';
    if (data.address) info += '<p>📍 ' + esc(data.address) + '</p>';
    if (data.phone) info += '<p>📞 ' + esc(data.phone) + '</p>';
    if (data.email) info += '<p>✉️ ' + esc(data.email) + '</p>';
    if (data.hours) info += '<p>🕐 ' + esc(data.hours) + '</p>';
    info += '</div>';
    var services = data.services || [];
    var html = info + '<h2>Services</h2>' +
      '<input id="book-search" type="text" placeholder="Search services…" value="' + esc(bookSearch) + '">' +
      '<div id="book-grid"></div>';
    var today = todayLocal();
    html += '<h2>Book an appointment</h2><div class="card">' +
      '<label>Your name</label><input id="bk-name" type="text" autocomplete="name">' +
      '<label>Phone</label><input id="bk-phone" type="text" autocomplete="tel">' +
      '<label>Email (optional)</label><input id="bk-email" type="email" autocomplete="email">' +
      '<label>Service</label><select id="bk-service"><option value="">Choose a service…</option>';
    services.forEach(function (s, i) {
      html += '<option value="' + i + '">' + esc(s.name) + ' — ' + money(s.price) +
        (s.duration ? ' · ' + s.duration + ' min' : '') + '</option>';
    });
    html += '</select>' +
      '<label>Date</label><input id="bk-date" type="date" min="' + today + '" value="' + today + '">' +
      '<label>Time</label><div id="bk-times"></div>' +
      '<label>Note (optional)</label><input id="bk-note" type="text">' +
      '<div class="row"><button id="bk-go">Book appointment</button><button id="bk-clear" class="secondary">Clear</button></div>' +
      '<div id="bk-out" style="margin-top:12px"></div></div>';
    el.innerHTML = html;
    var search = $('book-search');
    if (search) search.addEventListener('input', function () {
      bookSearch = search.value;
      renderBookGrid();
    });
    renderBookGrid();
    bkSelectedTime = '';
    $('bk-date').addEventListener('change', function () { bkSelectedTime = ''; refreshBookedSlots(); });
    $('bk-service').addEventListener('change', function () { renderTimeSlots(); });
    refreshBookedSlots();
    $('bk-go').addEventListener('click', function () {
      var out = $('bk-out');
      var name = $('bk-name').value.trim();
      var phone = $('bk-phone').value.trim();
      var si = $('bk-service').value;
      var date = $('bk-date').value;
      var time = bkSelectedTime;
      if (!name || !phone || si === '' || !date || !time) {
        out.innerHTML = '<p class="error">Please fill in your name, phone and service, then pick a date and an available time.</p>';
        return;
      }
      var s = services[Number(si)];
      var booking = {
        name: name, phone: phone, email: $('bk-email').value.trim(),
        note: $('bk-note').value.trim(), service: s.name, price: s.price,
        duration: s.duration || null, date: date, time: time
      };
      out.innerHTML = '<p class="info">Booking…</p>';
      rpc('place_barbershop_booking', { p_slug: SLUG, p_booking: booking }).then(function (id) {
        // Owner email, like the other systems' booking/order emails:
        // the booking is saved already, so this is best-effort only.
        notifyEmail('Barber booking: ' + s.name + ' — ' + name, 'barbershop_booking', { slug: SLUG, booking_id: id, name: booking.name, phone: booking.phone, email: booking.email, service: booking.service, price: booking.price, duration: booking.duration, date: booking.date, time: booking.time, note: booking.note });
        out.innerHTML = '<div class="note">✓ Booked — booking #' + id + ': ' + esc(s.name) +
          ' on ' + esc(date) + ' at ' + esc(time) + ' for ' + esc(name) +
          '. Show your name at the shop when you arrive.</div>';
        bkSelectedTime = '';
        refreshBookedSlots();
      }).catch(function (err) {
        var msg = err && err.message ? err.message : '';
        if (/just taken|fully booked/i.test(msg)) {
          bkSelectedTime = '';
          out.innerHTML = '<p class="error">Sorry — that time was just taken. Please pick another time.</p>';
          refreshBookedSlots();
        } else {
          out.innerHTML = '<p class="error">Could not book: ' + esc(msg) + ' Please try again.</p>';
        }
      });
    });
    $('bk-clear').addEventListener('click', function () {
      $('bk-name').value = '';
      $('bk-phone').value = '';
      $('bk-email').value = '';
      $('bk-service').selectedIndex = 0;
      $('bk-date').value = today;
      bkSelectedTime = '';
      refreshBookedSlots();
      $('bk-note').value = '';
      $('bk-out').innerHTML = '';
    });
  }

  /* ---------- Bookings (employee password, shared across devices) ---------- */
  function openBookings() {
    if (needEmp($('view-bookings'), 'bookings')) return;
    fetchBookings();
    stopBookingsPoll();
    bookingsTimer = setInterval(fetchBookings, 5000);
  }
  function fetchBookings() {
    rpc('list_barbershop_bookings_open', { p_slug: SLUG, p_epass: empPass }).then(function (rows) {
      bookings = rows || [];
      updateBadges();
      if (currentView === 'bookings') renderBookings();
    }).catch(function () {
      if (currentView === 'bookings' && !bookings.length) {
        $('view-bookings').innerHTML = '<h2>Bookings</h2><p class="error">Could not load bookings. Please try again in a moment.</p>';
      }
    });
  }
  function renderBookings() {
    var el = $('view-bookings');
    var active = bookings.filter(function (b) { return b.status === 'active'; });
    var past = bookings.filter(function (b) { return b.status !== 'active'; });
    var finished = bookings.filter(function (b) { return b.status === 'done' || b.status === 'cancelled'; }).length;
    var staying = bookings.length - finished;
    var html = '<h2>Bookings</h2><p class="info">Bookings refresh on their own every few seconds.</p>';
    /* Clear all: two-step confirm, same pattern as Cancel below. */
    if (clearBookingsConfirm) {
      html += '<p><b>Clear all ' + finished + ' finished booking' + (finished === 1 ? '' : 's') + '?</b> ' + staying + ' active booking' + (staying === 1 ? '' : 's') + ' will stay.</p><div class="row"><button class="small danger" data-clear-yes>Yes, clear all</button><button class="small secondary" data-clear-no>Keep them</button></div>';
    } else if (bookings.length) {
      html += '<div class="row"><button class="small danger" data-clear>Clear all bookings</button></div>';
    }
    if (active.length === 0) {
      html += '<p class="info">No active bookings right now.</p>';
    }
    active.forEach(function (b) {
      var d = b.data || {};
      var running = !!b.started_at;
      html += '<div class="card"><h3>' + esc(d.name) + ' — ' + esc(d.service) + '</h3>' +
        '<p class="info">' + esc(d.date || '') + (d.time ? ' at ' + esc(d.time) : '') +
        (d.price != null ? ' · ' + money(d.price) : '') +
        (d.duration ? ' · ' + d.duration + ' min' : '') + '</p>' +
        (d.phone ? '<p>📞 ' + esc(d.phone) + '</p>' : '') +
        (d.email ? '<p>✉️ ' + esc(d.email) + '</p>' : '') +
        (d.note ? '<p>📝 ' + esc(d.note) + '</p>' : '') +
        (running ? '<p class="info">⏱ Serving since ' + new Date(b.started_at).toLocaleTimeString() + ' — see Serving Now for the running time.</p>' : '') +
        '<div class="row" style="margin-top:10px">' +
        '<button data-watch="' + b.id + '">' + (running ? 'Stop' : 'Stopwatch') + '</button>' +
        '<button class="secondary" data-done="' + b.id + '">Mark done</button>' +
        (cancelBookingId === b.id
          ? '<span><b>Cancel this booking?</b> <button class="danger" data-cancel-yes="' + b.id + '">Yes, cancel</button> <button class="secondary" data-cancel-no="' + b.id + '">Keep it</button></span>'
          : '<button class="danger" data-cancel="' + b.id + '">Cancel</button>') +
        (delBookingId === b.id
          ? '<span><b>Delete this booking?</b> <button class="small danger" data-del-yes="' + b.id + '">Yes, delete</button> <button class="small secondary" data-del-no="' + b.id + '">Keep it</button></span>'
          : '<button class="small danger" data-del="' + b.id + '">Delete</button>') + '</div></div>';
    });
    if (past.length > 0) {
      html += '<h2>Past bookings</h2>';
      past.forEach(function (b) {
        var d = b.data || {};
        html += '<div class="card"><h3>' + esc(d.name) + ' — ' + esc(d.service) + '</h3>' +
          '<p class="info">' + esc(d.date || '') + (d.time ? ' at ' + esc(d.time) : '') +
          ' · ' + esc(b.status) + '</p>' +
          '<div class="row" style="margin-top:10px">' +
          (delBookingId === b.id
            ? '<span><b>Delete this booking?</b> <button class="small danger" data-del-yes="' + b.id + '">Yes, delete</button> <button class="small secondary" data-del-no="' + b.id + '">Keep it</button></span>'
            : '<button class="small danger" data-del="' + b.id + '">Delete</button>') + '</div></div>';
      });
    }
    el.innerHTML = html;
    function update(id, status, startedAt) {
      var b = bookings.filter(function (x) { return String(x.id) === String(id); })[0];
      if (!b) return;
      rpc('update_barbershop_booking_open', { p_slug: SLUG, p_booking_id: b.id, p_data: b.data, p_status: status, p_started_at: startedAt, p_epass: empPass }).then(fetchBookings).catch(fetchBookings);
    }
    el.querySelectorAll('[data-watch]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var b = bookings.filter(function (x) { return String(x.id) === btn.getAttribute('data-watch'); })[0];
        if (!b) return;
        update(b.id, 'active', b.started_at ? null : new Date().toISOString());
      });
    });
    el.querySelectorAll('[data-done]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        update(btn.getAttribute('data-done'), 'done', null);
      });
    });
    el.querySelectorAll('[data-cancel]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        cancelBookingId = Number(btn.getAttribute('data-cancel'));
        renderBookings();
      });
    });
    el.querySelectorAll('[data-cancel-no]').forEach(function (btn) {
      btn.addEventListener('click', function () { cancelBookingId = null; renderBookings(); });
    });
    el.querySelectorAll('[data-cancel-yes]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-cancel-yes');
        cancelBookingId = null;
        update(id, 'cancelled', null);
      });
    });
    el.querySelectorAll('[data-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        delBookingId = Number(btn.getAttribute('data-del'));
        renderBookings();
      });
    });
    el.querySelectorAll('[data-del-no]').forEach(function (btn) {
      btn.addEventListener('click', function () { delBookingId = null; renderBookings(); });
    });
    el.querySelectorAll('[data-del-yes]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-del-yes');
        delBookingId = null;
        rpc('delete_barbershop_booking', { p_slug: SLUG, p_booking_id: Number(id), p_epass: empPass }).then(fetchBookings).catch(fetchBookings);
      });
    });
    el.querySelectorAll('[data-clear]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        clearBookingsConfirm = true;
        renderBookings();
      });
    });
    el.querySelectorAll('[data-clear-no]').forEach(function (btn) {
      btn.addEventListener('click', function () { clearBookingsConfirm = false; renderBookings(); });
    });
    el.querySelectorAll('[data-clear-yes]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        clearBookingsConfirm = false;
        rpc('clear_barbershop_bookings', { p_slug: SLUG, p_epass: empPass }).then(fetchBookings).catch(fetchBookings);
      });
    });
  }

  /* ---------- Serving Now (public, initials only) ---------- */
  function openServing() {
    fetchServing();
    stopServingPoll();
    servingTimer = setInterval(fetchServing, 5000);
    servingClock = setInterval(function () {
      if (currentView === 'serving') renderServing();
    }, 1000);
  }
  function fetchServing() {
    rpc('list_barbershop_serving', { p_slug: SLUG, p_date: todayLocal() }).then(function (rows) {
      serving = rows || [];
      if (currentView === 'serving') renderServing();
    }).catch(function () {
      if (currentView === 'serving' && !serving.length) {
        $('view-serving').innerHTML = '<h2>Serving Now</h2><p class="error">Could not load the queue. Please try again in a moment.</p>';
      }
    });
  }
  function elapsed(startedAt) {
    var ms = Date.now() - new Date(startedAt).getTime();
    if (ms < 0) ms = 0;
    var s = Math.floor(ms / 1000);
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return h > 0 ? h + ':' + pad(m) + ':' + pad(sec) : m + ':' + pad(sec);
  }
  function renderServing() {
    var el = $('view-serving');
    var n = serving.length;
    var html = '<h2>Serving Now</h2>';
    if (n === 0) {
      html += '<p class="info">Nobody in line right now.</p>';
    } else {
      html += '<p class="info">' + n + (n === 1 ? ' person in line.' : ' people in line.') +
        ' Bookings refresh on their own every few seconds.</p>';
      serving.forEach(function (row) {
        if (row.status === 'serving') {
          html += '<div class="card serving-card"><div class="initials">' + esc(row.initials) + '</div>' +
            '<div><strong>' + esc(row.service) + '</strong></div>' +
            '<div class="serve-time">⏱ ' + elapsed(row.started_at) + '</div>' +
            '<div class="info">Now serving</div></div>';
        } else {
          html += '<div class="card"><div class="initials">' + esc(row.initials) + '</div>' +
            '<div><strong>' + esc(row.service) + '</strong></div>' +
            '<div class="info">Waiting</div></div>';
        }
      });
    }
    el.innerHTML = html;
  }

  /* ---------- Setup (login only: draft + Upload for approval) ---------- */
  function openSetup() {
    stopShopChat(); // the loading state replaces the Setup view, destroying the inbox container
    if (!staffUnlocked()) {
      renderStaffLogin($('view-setup'), 'Setup sign-in', function () { openSetup(); });
      return;
    }
    var el = $('view-setup');
    el.innerHTML = (systemOff ? '<p class="error">This system is currently switched off in Yently Admin — visitors see it as unavailable. Your data is still here.</p>' : shopOff ? '<p class="error">This shop is currently switched off in Yently Admin — visitors see it as unavailable. Your data is still here.</p>' : '') + '<h2>Setup</h2><div class="card"><p class="info">Loading your draft…</p></div>';
    rpc('get_barbershop_draft', { p_slug: SLUG, p_username: staffCreds.u, p_password: staffCreds.p }).then(function (res) {
      draft = res.data || {};
      draft.services = draft.services || [];
      draftStatus = res.status || 'editing';
      /* Direct Upload switch: see the note by directUploadOn. */
      return rpc('direct_upload_enabled', { p_owner_type: 'barbers', p_owner_key: SLUG }).then(function (on) {
        directUploadOn = (on === true);
      }).catch(function () { directUploadOn = false; }).then(function () {
        /* Direct Upload trial: the free first month's end date, when
           one is running — null otherwise; any failure leaves it
           null, so the details panel shows no trial line. */
        return rpc('direct_upload_trial_until', { p_owner_type: 'barbers', p_owner_key: SLUG }).then(function (until) {
          directUploadTrialUntil = until || null;
        }).catch(function () { directUploadTrialUntil = null; });
      }).then(function () {
        /* Reports switch: see the note by reportsOn. */
        return rpc('reports_enabled', { p_owner_type: 'barbers', p_owner_key: SLUG }).then(function (on) {
          reportsOn = (on === true);
        }).catch(function () { reportsOn = false; });
      }).then(function () {
        /* TV Gallery switch: see the note by tvGalleryOn. */
        return rpc('tv_gallery_enabled', { p_owner_type: 'barbers', p_owner_key: SLUG }).then(function (on) {
          tvGalleryOn = (on === true);
        }).catch(function () { tvGalleryOn = false; });
      }).then(function () {
        /* Live Chat switch: see the note by chatOn. */
        return rpc('shop_chat_enabled', { p_owner_type: 'barbers', p_owner_key: SLUG }).then(function (on) {
          chatOn = (on === true);
        }).catch(function () { chatOn = false; });
      }).then(function () {
        /* Clean Link: whether the shop already has one
           (clean_link_exists, public RPC) — for the Add-ons
           section's Clean Link panel and active list. */
        return rpc('clean_link_exists', { p_system: 'barbers', p_slug: SLUG }).then(function (has) {
          hasCleanLink = (has === true);
        }).catch(function () { hasCleanLink = false; });
      }).then(function () {
        /* Remove Branding switch: whether Yently switched the
           "Powered by YENTLY.com" banners off for this shop
           (branding_removed, public RPC) — for the Add-ons
           section's Remove Branding panel and active list. */
        return rpc('branding_removed', { p_owner_type: 'barbers', p_owner_key: SLUG }).then(function (on) {
          brandingRemoved = (on === true);
        }).catch(function () { brandingRemoved = false; });
      }).then(function () {
        /* Email notifications switch: whether the owner gets an email
           on every submission (email_notifications_enabled). Fail OPEN:
           any failure leaves them on, so a failed check never silences
           the owner. Yently's own copy is not gated by this switch. */
        return rpc('email_notifications_enabled', { p_owner_type: 'barbers', p_owner_key: SLUG }).then(function (on) {
          emailNotifOn = (on !== false);
        }).catch(function () { emailNotifOn = true; });
      });
    }).then(function () {
      renderSetup();
    }).catch(function () {
      el.innerHTML = '<h2>Setup</h2><div class="card"><p class="error">Could not load your draft. Please try again in a moment.</p></div>';
    });
  }
  function statusLine() {
    if (draftStatus === 'pending') return 'Your changes were sent to Yently and are waiting for approval. Visitors still see the approved services.';
    if (draftStatus === 'approved') return 'Your last upload was approved and is now live.';
    if (directUploadOn) return 'Direct Upload is on for this page — your changes go live the moment you upload them. Visitors still see the approved services.';
    return 'Your changes are saved as a draft. Visitors still see the approved services until you upload and Yently approves.';
  }
  /* Reports add-on: this shop's orders and bookings, from the
     generic get_system_report RPC (SECURITY DEFINER — anon REST
     reads nothing on these tables). Summary cards (totals, counts
     by status), one table per row set, FROM/TO date filters, and
     Print / Download as PDF. There is no vendored PDF library in
     the folder apps, so "Download as PDF" uses the same print path
     as the receipts: the report is copied into #print-area and
     window.print() is called — the browser's print window offers
     "Save as PDF". */
  var REPORTS_SYSTEM = 'barbers';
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
    rpc('get_system_report', { p_system: REPORTS_SYSTEM, p_slug: SLUG, p_from: from, p_to: to, p_u: staffCreds.u, p_p: staffCreds.p }).then(function (rep) {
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
    function field(label, id, value, type) {
      return '<label>' + label + '</label><input id="' + id + '" type="' + (type || 'text') + '" value="' + esc(value == null ? '' : value) + '">';
    }
    var html = (systemOff ? '<p class="error">This system is currently switched off in Yently Admin — visitors see it as unavailable. Your data is still here.</p>' : shopOff ? '<p class="error">This shop is currently switched off in Yently Admin — visitors see it as unavailable. Your data is still here.</p>' : '') + '<h2>Setup</h2>' +
      '<div class="note">' + esc(statusLine()) + '</div>' +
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
      '<p class="info" id="setup-email-notif-info">' + (emailNotifOn ? 'On — you get an email every time someone books on your page.' : 'Off — you will not get emails when someone books.') + '</p>' +
      '<div class="row"><button type="button" id="setup-email-notif-on" class="secondary">Turn on</button> <button type="button" id="setup-email-notif-off" class="secondary">Turn off</button></div>' +
      '<p class="info" id="setup-email-notif-out"></p></div>' +
      '<div class="card">' +
      field('Shop name', 'setup-name', draft.name) +
      '<label>Icon picture</label>' +
      '<div class="icon-field">' +
      '<img id="setup-icon-preview" class="icon-preview" src="' + esc(draft.icon || '') + '" alt=""' + (draft.icon ? '' : ' hidden') + '>' +
      '<input id="setup-icon-file" type="file" accept="image/*">' +
      '<button type="button" id="setup-icon-remove" class="small secondary">Remove icon</button>' +
      '</div>' +
      '<p class="info" id="setup-icon-out">One small picture shown next to the shop name. It is shrunk to 200px before uploading.</p>' +
      field('About text', 'setup-about', draft.about) +
      field('Phone', 'setup-phone', draft.phone) +
      field('Email', 'setup-email', draft.email, 'email') +
      field('Address', 'setup-address', draft.address) +
      field('Hours', 'setup-hours', draft.hours) +
      '</div>' + bookingSetupCard() + '<h2>Services</h2><div id="setup-services"></div>' +
      '<button id="setup-add" class="secondary">+ Add service</button>' +
      '<div class="row" style="margin-top:16px"><button id="setup-save" class="secondary">Save draft</button>' +
      '<button id="setup-upload">' + (directUploadOn ? 'Upload — goes live right away' : 'Upload for approval') + '</button></div>' +
      '<div id="setup-out" style="margin-top:12px"></div>';
    el.innerHTML = html;
    /* Add-ons section: the ☰ menu, the details panel and the
       active list (see renderAddonsSection). Replaces the old
       one-line-per-add-on Setup lines and the Chats card. */
    renderAddonsSection();
    var listEl = $('setup-services');
    function serviceRow(s, i) {
      var row = document.createElement('div');
      row.className = 'card';
      row.innerHTML =
        '<label>Service name</label><input data-f="name" value="' + esc(s.name) + '">' +
        '<label>Price</label><input data-f="price" type="number" step="0.01" min="0" value="' + esc(s.price) + '">' +
        '<label>Duration in minutes</label><input data-f="duration" type="number" min="0" value="' + esc(s.duration == null ? '' : s.duration) + '">' +
        '<label>Description</label><input data-f="description" value="' + esc(s.description || '') + '">' +
        '<label>Picture</label>' +
        '<div class="pic-thumbs">' +
        (s.pic ? '<div class="pic-thumb"><img src="' + esc(s.pic) + '" alt="Service picture"><button class="small danger" data-pic-remove="' + i + '">Remove</button></div>' : '') +
        '</div>' +
        '<input type="file" accept="image/*" data-pic-file="' + i + '">' +
        '<p class="info" data-pic-status="' + i + '" hidden></p>' +
        '<button class="small danger" data-remove="' + i + '">Remove service</button>';
      row.querySelectorAll('[data-f]').forEach(function (input) {
        input.addEventListener('input', function () {
          var f = input.getAttribute('data-f');
          s[f] = (f === 'price' || f === 'duration') ? Number(input.value) : input.value;
        });
      });
      row.querySelector('[data-remove]').addEventListener('click', function () {
        draft.services.splice(i, 1);
        renderSetup();
      });
      /* Picking a picture uploads it at once and stores the URL on the
         draft service; Remove clears it. The draft is only persisted
         when the owner saves it, like every other field. */
      var picFile = row.querySelector('[data-pic-file]');
      if (picFile) picFile.addEventListener('change', function () {
        var f = picFile.files && picFile.files[0];
        if (!f) return;
        var st = row.querySelector('[data-pic-status]');
        if (st) { st.hidden = false; st.textContent = 'Uploading picture…'; }
        uploadItemPicture(f).then(function (url) {
          s.pic = url;
          drawServices();
        }).catch(function (err) {
          if (st) { st.hidden = false; st.textContent = 'Could not upload the picture: ' + (err && err.message ? err.message : 'please try again.'); }
          picFile.value = '';
        });
      });
      var picRemove = row.querySelector('[data-pic-remove]');
      if (picRemove) picRemove.addEventListener('click', function () {
        s.pic = '';
        drawServices();
      });
      return row;
    }
    function drawServices() {
      listEl.innerHTML = '';
      draft.services.forEach(function (s, i) { listEl.appendChild(serviceRow(s, i)); });
    }
    drawServices();
    wireIconField();
    $('setup-add').addEventListener('click', function () {
      draft.services.push({ name: 'New service', price: 0, duration: 30, description: '', pic: '' });
      drawServices();
    });
    function bookingSetupCard() {
      var cfg = bookingSettings(draft);
      function sel(id, val, opts) {
        var h = '<select id="' + id + '">';
        opts.forEach(function (o) { h += '<option value="' + o[0] + '"' + (String(val) === String(o[0]) ? ' selected' : '') + '>' + o[1] + '</option>'; });
        return h + '</select>';
      }
      var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      var closed = '<div class="row">';
      days.forEach(function (d, i) {
        closed += '<label style="font-weight:400"><input type="checkbox" data-closed-day="' + i + '"' + (cfg.closedDays.indexOf(i) !== -1 ? ' checked' : '') + '> ' + d + '</label>';
      });
      closed += '</div>';
      return '<div class="card"><h3>Booking times</h3>' +
        '<p class="info">Customers pick from time buttons inside these hours. A time stops being offered once every chair is booked at that time. A longer service blocks the time it needs.</p>' +
        '<label>Minutes per customer</label>' + sel('setup-bk-slot', cfg.slotMinutes, [[15, '15 minutes'], [20, '20 minutes'], [30, '30 minutes'], [45, '45 minutes'], [60, '60 minutes']]) +
        '<label>Chairs / barbers at the same time</label><input id="setup-bk-chairs" type="number" min="1" max="20" value="' + cfg.chairs + '">' +
        '<label>Open</label><input id="setup-bk-open" type="time" value="' + cfg.open + '">' +
        '<label>Close</label><input id="setup-bk-close" type="time" value="' + cfg.close + '">' +
        '<label>Lunch break starts (leave empty for no break)</label><input id="setup-bk-lunch-start" type="time" value="' + cfg.lunchStart + '">' +
        '<label>Lunch break ends</label><input id="setup-bk-lunch-end" type="time" value="' + cfg.lunchEnd + '">' +
        '<label>Minimum notice before a booking</label>' + sel('setup-bk-notice', cfg.minNoticeMinutes, [[0, 'No minimum'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours'], [1440, '1 day']]) +
        '<label>Closed days</label>' + closed + '</div>';
    }
    function collectDraft() {
      return {
        name: $('setup-name').value.trim() || draft.name,
        about: $('setup-about').value,
        phone: $('setup-phone').value,
        email: $('setup-email').value,
        address: $('setup-address').value,
        hours: $('setup-hours').value,
        booking: {
          slotMinutes: Number($('setup-bk-slot').value) || 30,
          chairs: Math.min(20, Math.max(1, Number($('setup-bk-chairs').value) || 1)),
          open: $('setup-bk-open').value || '09:00',
          close: $('setup-bk-close').value || '19:00',
          lunchStart: $('setup-bk-lunch-start').value || '',
          lunchEnd: $('setup-bk-lunch-end').value || '',
          minNoticeMinutes: Number($('setup-bk-notice').value) || 0,
          closedDays: Array.prototype.slice.call(document.querySelectorAll('[data-closed-day]:checked')).map(function (c) { return Number(c.getAttribute('data-closed-day')); })
        },
        logo: draft.logo || '',
        icon: draft.icon || '',
        services: draft.services.filter(function (s) { return s.name.trim() !== ''; })
      };
    }
    $('setup-save').addEventListener('click', function () {
      var out = $('setup-out');
      out.innerHTML = '<p class="info">Saving…</p>';
      var d = collectDraft();
      rpc('save_barbershop_draft', { p_slug: SLUG, p_username: staffCreds.u, p_password: staffCreds.p, p_draft: d }).then(function () {
        draft = d;
        draftStatus = 'editing';
        out.innerHTML = '<p class="info">Draft saved. Visitors still see the approved services.</p>';
      }).catch(function (err) {
        out.innerHTML = '<p class="error">Could not save: ' + esc(err.message) + '</p>';
      });
    });
    $('setup-upload').addEventListener('click', function () {
      var out = $('setup-out');
      out.innerHTML = '<p class="info">Uploading…</p>';
      var d = collectDraft();
      rpc('submit_barbershop_draft', { p_slug: SLUG, p_username: staffCreds.u, p_password: staffCreds.p, p_draft: d }).then(function () {
        draft = d;
        draftStatus = directUploadOn ? 'approved' : 'pending';
        notifyEmail((directUploadOn ? 'Barbershop upload — live right away: ' : 'Barbershop draft for approval: ') + (d.name || SLUG), 'barbershop_draft', { shop: d.name || '', slug: SLUG, status: directUploadOn ? 'Live right away — no approval needed' : undefined });
        out.innerHTML = '<p class="info">' + (directUploadOn ? 'Uploaded! Your changes are live right away. ✅' : 'Uploaded! Your changes were sent to Yently and are waiting for approval. We will confirm once they are live.') + '</p>';
      }).catch(function (err) {
        out.innerHTML = '<p class="error">Could not upload: ' + esc(err.message) + '</p>';
      });
    });
    /* Email notifications: On/Off saved on their own — not part of
       the services draft. The switch only gates the owner's copy; Yently
       always gets one. */
    var emailNotifInfo = function () {
      var info = $('setup-email-notif-info');
      if (info) info.textContent = emailNotifOn ? 'On — you get an email every time someone books on your page.' : 'Off — you will not get emails when someone books.';
      var onBtn = $('setup-email-notif-on');
      var offBtn = $('setup-email-notif-off');
      if (onBtn) onBtn.disabled = emailNotifOn;
      if (offBtn) offBtn.disabled = !emailNotifOn;
    };
    emailNotifInfo();
    var emailNotifSave = function (on) {
      var out = $('setup-email-notif-out');
      if (out) out.textContent = 'Saving…';
      rpc('set_email_notifications', { p_owner_type: 'barbers', p_owner_key: SLUG, p_enabled: on, p_u: staffCreds.u, p_p: staffCreds.p }).then(function () {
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

  /* ---------- Start ---------- */
  document.querySelectorAll('#tabs button').forEach(function (btn) {
    btn.addEventListener('click', function () { show(btn.getAttribute('data-view')); });
  });
  /* Black ↑ Top pill at the bottom-left, exactly like the shop pages:
     always visible, tap it to jump back to the top. */
  var toTop = $('to-top');
  if (toTop) {
    toTop.addEventListener('click', function () { window.scrollTo(0, 0); });
  }
  if (!SLUG) {
    $('site-name').textContent = 'Shop not found';
    $('view-book').innerHTML = '<div class="error">This link doesn\'t point to a barber shop. Check the link and try again — ask Yently for your shop link.</div>';
  } else {
    resolveSlug().then(function () { return Promise.all([checkSystemOff(), checkShopOff()]); }).then(function (res) { var off = res[0] || res[1];
      if (off) {
        systemOff = res[0]; shopOff = res[1];
        $('site-name').textContent = 'Barber shop';
        $('view-book').innerHTML = shopOff ? '<div class="error">This shop is currently unavailable. Yently has switched it off for now — please check back later, or contact Yently if you need help.</div>' : '<div class="error">This system is currently unavailable. Yently has switched it off for now — please check back later, or contact Yently if you need help.</div>';
        return null;
      }
      return rpc('get_barbershop_live', { p_slug: SLUG });
    }).then(function (json) {
      if (!json) { if (systemOff || shopOff) return; throw new Error('not found'); } /* deleted shop (null) must show "not found", not hang on Loading */
      if (!json.name) throw new Error('not found');
      data = json;
      data.services = data.services || [];
      document.title = data.name || 'Barber shop';
      var logo = $('site-logo');
      if (data.logo) { logo.src = (/^https?:\/\//.test(data.logo) ? data.logo : BASE + data.logo); logo.hidden = false; }
      $('site-name').textContent = data.name || 'Barber shop';
      renderHeaderIcon(data.icon || '');
      $('site-about').textContent = data.about || '';
      var foot = [];
      if (data.address) foot.push(esc(data.address));
      if (data.phone) foot.push(esc(data.phone));
      if (data.hours) foot.push(esc(data.hours));
      var firstLine = foot.join('<br>');
      $('site-footer').innerHTML = (firstLine ? '<div>' + firstLine + '</div>' : '') +
        YENTLY_BADGE_HTML;
      showYentlyBadgeTop();
      hideYentlyBadgeIfRemoved();
      updateBadges();
      mountShopChatBubble(data.name, data.email);
      rpc('barbershop_pass_status', { p_slug: SLUG }).then(function (s) {
        empUnlocked = (s !== 'locked');
        renderBook();
      }).catch(function () {
        /* If the status check itself is unreachable, stay open rather
           than locking everyone out of a working shop. */
        empUnlocked = true;
        renderBook();
      });
    }).catch(function () {
      $('site-name').textContent = 'Shop not found';
      $('view-book').innerHTML = '<div class="error">This link doesn\'t point to a barber shop yet. Check the link and try again.</div>';
    });
  }
  initDemoCopy();
})();
