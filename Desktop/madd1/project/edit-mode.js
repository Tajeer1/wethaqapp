/* ============================================================
   Madd — In-place site editor
   When an employee logs in, the whole site becomes editable:
   click any text to rewrite it, click any image to replace it.
   Everything saves to the SAME localStorage keys the site reads
   (madd:cms:overrides / prodOverrides / content), so edits show
   up instantly here and, via the storage listener, in other tabs.
   ============================================================ */
(function () {
  "use strict";

  var PASS      = '226622';
  var EDIT_FLAG = 'madd:cms:edit';        // sessionStorage — per tab
  var K_OV      = 'madd:cms:overrides';
  var K_POV     = 'madd:cms:prodOverrides';
  var K_CONTENT = 'madd:cms:content';
  var K_WORKS   = 'madd:cms:works';
  var K_IDS     = 'madd:cms:identities';
  var K_SERVICES= 'madd:cms:services';
  var K_TEAM    = 'madd:cms:team';
  var K_HIDDEN  = 'madd:cms:hidden';
  var K_PROD    = 'madd:cms:products';
  var K_PHIDDEN = 'madd:cms:prodHidden';
  function readArr(k){ try { return JSON.parse(localStorage.getItem(k) || '[]') || []; } catch (e) { return []; } }
  function uid(p){ return p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function readObj(k){ try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch (e) { return {}; } }
  function writeObj(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { alert('تعذّر الحفظ — مساحة المتصفّح ممتلئة. احذف بعض العناصر القديمة.'); return false; } }
  function lang(){ return document.documentElement.lang === 'ar' ? 'ar' : 'en'; }
  function isOn(){ try { return sessionStorage.getItem(EDIT_FLAG) === '1'; } catch (e) { return false; } }
  function caseId(){ var m = location.search.match(/[?&]id=([^&]+)/); return m ? decodeURIComponent(m[1]) : null; }

  /* downscale a picked image to a data URL (keeps storage small) */
  function fileToURL(file, max, cb){
    var r = new FileReader();
    r.onload = function(){
      var img = new Image();
      img.onload = function(){
        var s = Math.min(1, max / Math.max(img.width, img.height));
        var w = Math.round(img.width * s), h = Math.round(img.height * s);
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        cb(c.toDataURL(/png/i.test(file.type) ? 'image/png' : 'image/jpeg', 0.85));
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  }

  /* ---------------- SAVE helpers ---------------- */
  function saveText(key, text){
    var C = readObj(K_CONTENT); C.text = C.text || {};
    var cur = C.text[key] || {}; cur[lang()] = text; C.text[key] = cur;
    writeObj(K_CONTENT, C);
  }
  function saveCardText(id, which, text){
    var OV = readObj(K_OV), o = OV[id] || {};
    o[(which === 'title' ? 'name' : 'cat') + (lang() === 'ar' ? 'Ar' : 'En')] = text;
    OV[id] = o; writeObj(K_OV, OV);
  }
  function saveImg(target, url){
    if (target.kind === 'content'){ var C = readObj(K_CONTENT); C.images = C.images || {}; C.images[target.key] = url; writeObj(K_CONTENT, C); }
    else if (target.kind === 'card' || target.kind === 'caseCover'){ var OV = readObj(K_OV), o = OV[target.id] || {}; o.img = url; OV[target.id] = o; writeObj(K_OV, OV); }
    else if (target.kind === 'product'){ var POV = readObj(K_POV), p = POV[target.id] || {}; p.img = url; POV[target.id] = p; writeObj(K_POV, POV); }
  }

  /* ---------------- image picker ---------------- */
  var picker, pendingTarget = null;
  function ensurePicker(){
    if (picker) return;
    picker = document.createElement('input');
    picker.type = 'file'; picker.accept = 'image/*'; picker.style.display = 'none';
    document.body.appendChild(picker);
    picker.addEventListener('change', function(){
      var f = picker.files[0]; if (!f || !pendingTarget) { picker.value=''; return; }
      var tgt = pendingTarget;
      fileToURL(f, 1600, function(url){
        if (tgt.el.tagName === 'IMG') tgt.el.src = url; else tgt.el.style.backgroundImage = 'url(' + url + ')';
        saveImg(tgt, url); flashSaved();
      });
      pendingTarget = null; picker.value = '';
    });
  }

  /* ---------------- mark editables ---------------- */
  function markText(){
    document.querySelectorAll('[data-i18n],[data-cms-key]').forEach(function(el){
      if (el.closest('.cms-bar') || el.hasAttribute('data-cms-skip') || el.classList.contains('cms-ed-text')) return;
      if (el.tagName === 'A') return;                   // keep links navigable
      if (el.children.length > 0) return;               // leaf text only
      if (!el.textContent.trim()) return;
      el.setAttribute('contenteditable', 'true'); el.classList.add('cms-ed-text');
      el.dataset.cmsTip = 'اضغط للكتابة';
    });
    document.querySelectorAll('a.project .project-title, a.project .project-cat').forEach(function(el){
      if (el.classList.contains('cms-ed-card')) return;
      el.setAttribute('contenteditable', 'true'); el.classList.add('cms-ed-card');
    });
    document.querySelectorAll('#products .drop-name[data-cms-prod]').forEach(function(el){
      if (el.classList.contains('cms-ed-prod')) return;
      el.setAttribute('contenteditable', 'true'); el.classList.add('cms-ed-prod', 'cms-ed-card');
    });
  }
  function tagImg(el, kind, id, key){
    if (el.classList.contains('cms-ed-img')) return;
    el.classList.add('cms-ed-img');
    el.setAttribute('data-cms-editkind', kind);
    if (id)  el.setAttribute('data-cms-editid', id);
    if (key) el.setAttribute('data-cms-editkey', key);
    if (kind === 'card') addCardTools(el, id);
    else if (kind === 'product') addProdTools(el, id);
    else addDelBtn(el);
  }
  function addProdTools(img, id){
    var p = img.closest('.drop-hero') || img.parentElement; if (!p) return;
    if (p.querySelector('.cms-card-tools')) return;
    if (getComputedStyle(p).position === 'static') p.style.position = 'relative';
    var wrap = document.createElement('div'); wrap.className = 'cms-card-tools';
    var eb = document.createElement('button'); eb.type='button'; eb.className='cms-del-btn edit'; eb.title='تعديل الصورة'; eb.innerHTML=_pencil;
    var db = document.createElement('button'); db.type='button'; db.className='cms-del-btn del'; db.title='حذف المنتج بالكامل'; db.innerHTML=_trash;
    eb.addEventListener('click', function(e){ e.preventDefault(); e.stopPropagation();
      ensurePicker(); pendingTarget = { el: img, kind: 'product', id: id }; picker.click();
    });
    db.addEventListener('click', function(e){ e.preventDefault(); e.stopPropagation(); deleteProduct(id); });
    wrap.appendChild(eb); wrap.appendChild(db); p.appendChild(wrap);
  }
  function deleteProduct(id){
    confirmDialog({
      title: 'حذف المنتج',
      body: 'سيُحذف هذا المنتج بالكامل من المتجر، مع صوره واسمه.',
      note: 'ملاحظة: لا يمكن التراجع عن هذا الإجراء بعد الحذف.',
      ok: 'حذف نهائيًا', cancel: 'إلغاء'
    }, function(){
      var arr = readArr(K_PROD), n = arr.filter(function(x){ return x.id !== id; });
      if (n.length !== arr.length){ writeObj(K_PROD, n); }
      else { var H = readArr(K_PHIDDEN); if (H.indexOf(id) === -1){ H.push(id); writeObj(K_PHIDDEN, H); } }
      var POV = readObj(K_POV); if (POV[id]){ delete POV[id]; writeObj(K_POV, POV); }
      location.reload();
    });
  }
  var _pencil = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
  var _trash  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg>';
  function addCardTools(img, id){
    var p = img.closest('.project-thumb') || img.parentElement; if (!p) return;
    if (p.querySelector('.cms-card-tools')) return;
    if (getComputedStyle(p).position === 'static') p.style.position = 'relative';
    var wrap = document.createElement('div'); wrap.className = 'cms-card-tools';
    var eb = document.createElement('button'); eb.type='button'; eb.className='cms-del-btn edit'; eb.title='تعديل الصورة'; eb.innerHTML=_pencil;
    var db = document.createElement('button'); db.type='button'; db.className='cms-del-btn del'; db.title='حذف العمل بالكامل'; db.innerHTML=_trash;
    eb.addEventListener('click', function(e){ e.preventDefault(); e.stopPropagation();
      ensurePicker(); pendingTarget = { el: img, kind: 'card', id: id }; picker.click();
    });
    db.addEventListener('click', function(e){ e.preventDefault(); e.stopPropagation(); deleteItem(id); });
    wrap.appendChild(eb); wrap.appendChild(db); p.appendChild(wrap);
  }
  function deleteItem(id){
    confirmDialog({
      title: 'حذف العنصر',
      body: 'سيُحذف هذا العمل/الهوية بالكامل من الموقع، مع صوره ومحتواه.',
      note: 'ملاحظة: لا يمكن التراجع عن هذا الإجراء بعد الحذف.',
      ok: 'حذف نهائيًا', cancel: 'إلغاء'
    }, function(){
      var removed = false;
      [K_WORKS, K_IDS].forEach(function(k){
        var arr = readArr(k), n = arr.filter(function(x){ return x.id !== id; });
        if (n.length !== arr.length){ writeObj(k, n); removed = true; }
      });
      if (!removed){ var H = readArr(K_HIDDEN); if (H.indexOf(id) === -1){ H.push(id); writeObj(K_HIDDEN, H); } }
      var OV = readObj(K_OV); if (OV[id]){ delete OV[id]; writeObj(K_OV, OV); }
      location.reload();
    });
  }
  function confirmDialog(opts, onOk){
    injectStyles();
    var wrap = document.createElement('div'); wrap.className = 'cms-gate';
    wrap.innerHTML =
      '<div class="cms-gate-card cms-confirm">' +
        '<div class="cms-confirm-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg></div>' +
        '<h3>' + opts.title + '</h3>' +
        '<p>' + opts.body + '</p>' +
        (opts.note ? '<div class="cms-confirm-note">' + opts.note + '</div>' : '') +
        '<div class="row"><button class="go danger" type="button">' + (opts.ok||'حذف') + '</button><button class="cx" type="button">' + (opts.cancel||'إلغاء') + '</button></div>' +
      '</div>';
    document.body.appendChild(wrap);
    function close(){ wrap.remove(); }
    wrap.querySelector('.go').addEventListener('click', function(){ close(); onOk(); });
    wrap.querySelector('.cx').addEventListener('click', close);
    wrap.addEventListener('click', function(e){ if (e.target === wrap) close(); });
  }
  function addDelBtn(img){
    var p = img.parentElement; if (!p) return;
    if (p.querySelector('.cms-del-btn')) return;
    if (getComputedStyle(p).position === 'static') p.style.position = 'relative';
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'cms-del-btn'; b.title = 'حذف الصورة (إرجاع الأصلية)';
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg>';
    b.addEventListener('click', function(e){ e.preventDefault(); e.stopPropagation(); deleteImg(img); });
    p.appendChild(b);
  }
  function deleteImg(img){
    if (!confirm('حذف هذه الصورة وإرجاع الصورة الأصلية؟')) return;
    var kind = img.getAttribute('data-cms-editkind'), id = img.getAttribute('data-cms-editid'), key = img.getAttribute('data-cms-editkey');
    if (kind === 'content'){ var C = readObj(K_CONTENT); if (C.images){ delete C.images[key]; writeObj(K_CONTENT, C); } }
    else if (kind === 'card' || kind === 'caseCover'){ var OV = readObj(K_OV); if (OV[id]){ delete OV[id].img; if (OV[id].gallery) delete OV[id].gallery; if (!Object.keys(OV[id]).length) delete OV[id]; writeObj(K_OV, OV); } }
    else if (kind === 'product'){ var POV = readObj(K_POV); if (POV[id]){ delete POV[id].img; if (POV[id].gallery) delete POV[id].gallery; if (!Object.keys(POV[id]).length) delete POV[id]; writeObj(K_POV, POV); } }
    location.reload();   // appliers restore the original image on reload
  }
  function markImages(){
    document.querySelectorAll('[data-cms-img]').forEach(function(el){ tagImg(el, 'content', null, el.getAttribute('data-cms-img')); });
    document.querySelectorAll('a.project .cms-thumb-img').forEach(function(img){
      var a = img.closest('a.project'); var m = a && a.getAttribute('href').match(/id=([^&]+)/);
      if (m) tagImg(img, 'card', decodeURIComponent(m[1]));
    });
    var cid = caseId();
    if (cid) document.querySelectorAll('.case-cover img').forEach(function(img){ tagImg(img, 'caseCover', cid); });
    // store product images are managed inside store.html itself (per-image gallery editing)
  }
  function markAll(){ markText(); markImages(); markCaseFields(); }

  /* Case-detail fields → editable, saved to per-id overrides (works for empty added items too) */
  var CASE_MAP = { caseEyebrow:'cat', caseTitle:'name', caseLead:'lead', metaClient:'client', metaRole:'role', metaDuration:'dur', metaScope:'scope', overviewLead:'ov' };
  function markCaseFields(){
    if (!caseId()) return;
    Object.keys(CASE_MAP).forEach(function(elId){
      var el = document.getElementById(elId);
      if (!el || el.classList.contains('cms-ed-case')) return;
      el.setAttribute('contenteditable', 'true'); el.classList.add('cms-ed-text', 'cms-ed-case');
      el.setAttribute('data-cms-casefield', CASE_MAP[elId]);
      if (!el.textContent.trim()) el.setAttribute('data-cms-empty', '1');
    });
  }

  /* ---------------- event wiring ---------------- */
  function onFocusOut(e){
    var el = e.target;
    if (!el.classList) return;
    if (el.classList.contains('cms-ed-case')){
      var base = el.getAttribute('data-cms-casefield'); var cid = caseId(); if (!base || !cid) return;
      var txt = el.textContent.trim();
      var OV = readObj(K_OV), o = OV[cid] || {};
      o[base + (lang() === 'ar' ? 'Ar' : 'En')] = txt;
      OV[cid] = o; writeObj(K_OV, OV);
      if (txt) el.removeAttribute('data-cms-empty'); else el.setAttribute('data-cms-empty', '1');
      flashSaved();
    } else if (el.classList.contains('cms-ed-prod')){
      var pid = el.getAttribute('data-cms-prod'); if (!pid) return;
      var POV = readObj(K_POV), po = POV[pid] || {};
      po[lang() === 'ar' ? 'nameAr' : 'nameEn'] = el.textContent.trim();
      POV[pid] = po; writeObj(K_POV, POV); flashSaved();
    } else if (el.classList.contains('cms-ed-card')){
      var a = el.closest('a.project'); var m = a && a.getAttribute('href').match(/id=([^&]+)/); if (!m) return;
      var id = decodeURIComponent(m[1]); var txt = el.textContent.trim();
      saveCardText(id, el.classList.contains('project-title') ? 'title' : 'cat', txt);
      el.setAttribute(lang() === 'ar' ? 'data-cms-ar' : 'data-cms-en', txt);
      flashSaved();
    } else if (el.classList.contains('cms-ed-text')){
      var key = el.getAttribute('data-i18n') || el.getAttribute('data-cms-key'); if (!key) return;
      saveText(key, el.textContent.trim()); flashSaved();
    }
  }
  function onClickCapture(e){
    if (!isOn()) return;
    var img = e.target.closest && e.target.closest('.cms-ed-img');
    if (img){
      // work/identity thumbnails: let the click navigate into the case detail (edit mode persists)
      if (img.getAttribute('data-cms-editkind') === 'card'){
        var a = img.closest('a.project'); if (a && a.href){ location.href = a.href; }
        return;
      }
      // content images (hero, logo, gallery…): click to replace with a new image
      if (img.getAttribute('data-cms-editkind') === 'content'){
        e.preventDefault(); e.stopPropagation();
        ensurePicker();
        pendingTarget = { el: img, kind: 'content', key: img.getAttribute('data-cms-editkey') || '' };
        picker.click();
        return;
      }
      // other images: click does nothing (use the delete button)
      e.preventDefault(); e.stopPropagation();
      return;
    }
    var ed = e.target.closest && e.target.closest('.cms-ed-text, .cms-ed-card');
    if (ed) e.preventDefault();   // keep caret, block link navigation while editing
  }
  function onKeyText(e){
    if (e.key === 'Enter' && e.target.classList && (e.target.classList.contains('cms-ed-text') || e.target.classList.contains('cms-ed-card')) && !e.shiftKey){
      e.preventDefault(); e.target.blur();
    }
  }

  /* ---------------- UI: toolbar + saved pill + login ---------------- */
  function injectStyles(){
    if (document.getElementById('cms-ed-style')) return;
    var s = document.createElement('style'); s.id = 'cms-ed-style';
    s.textContent =
      '.cms-ed-text{outline:1px dashed transparent;outline-offset:3px;border-radius:4px;transition:outline-color .15s,background .15s;cursor:text;}' +
      '.cms-ed-text:hover{outline-color:#DD6E2B;background:rgba(221,110,43,.06);}' +
      '.cms-ed-text:focus{outline:2px solid #DD6E2B;background:rgba(221,110,43,.08);}' +
      'html[data-cms-editing="1"] [data-cms-empty]{min-width:60px;min-height:1em;display:inline-block;}' +
      'html[data-cms-editing="1"] [data-cms-empty]:not(:focus)::before{content:"اكتب هنا…";opacity:.4;font-style:normal;}' +
      '.cms-ed-card{outline:1px dashed transparent;outline-offset:2px;border-radius:4px;cursor:text;}' +
      '.cms-ed-card:hover{outline-color:#DD6E2B;}' +
      '.cms-ed-card:focus{outline:2px solid #DD6E2B;}' +
      '.cms-ed-img{transition:outline-color .15s;outline:2px solid transparent;outline-offset:-2px;}' +
      '.cms-del-btn{position:absolute;top:8px;inset-inline-end:8px;z-index:60;width:34px;height:34px;border-radius:50%;border:2px solid #fff;cursor:pointer;background:rgba(224,83,59,.96);color:#fff;display:none;align-items:center;justify-content:center;padding:0;box-shadow:0 4px 14px rgba(0,0,0,.35);transition:transform .12s;}' +
      '.cms-del-btn svg{width:16px;height:16px;}' +
      '.cms-del-btn:hover{background:#E0533B;transform:scale(1.1);}' +
      'html[data-cms-editing="1"] *:hover>.cms-del-btn,html[data-cms-editing="1"] .cms-del-btn:hover{display:flex;}' +
      '.cms-card-tools{position:absolute;top:8px;inset-inline-end:8px;z-index:60;display:none;gap:6px;}' +
      'html[data-cms-editing="1"] .project-thumb:hover .cms-card-tools,html[data-cms-editing="1"] .cms-card-tools:hover{display:flex;}' +
      '.cms-card-tools .cms-del-btn{position:static;display:flex;}' +
      '.cms-del-btn.edit{background:rgba(221,110,43,.96);}' +
      '.cms-del-btn.edit:hover{background:#DD6E2B;}' +
      '.cms-confirm{width:min(400px,100%);text-align:center;}' +
      '.cms-confirm-ico{width:54px;height:54px;margin:0 auto 14px;border-radius:50%;background:rgba(224,83,59,.14);color:#E0533B;display:flex;align-items:center;justify-content:center;}' +
      '.cms-confirm-ico svg{width:26px;height:26px;}' +
      '.cms-confirm h3{margin:0 0 8px;}' +
      '.cms-confirm p{margin:0 0 12px;}' +
      '.cms-confirm-note{background:rgba(224,83,59,.08);border:1px solid rgba(224,83,59,.22);color:#E0533B;border-radius:11px;padding:10px 13px;font-size:12.5px;font-weight:600;margin-bottom:6px;line-height:1.5;}' +
      '.cms-gate-card .go.danger{background:#E0533B;color:#fff;}' +
      '.cms-add-tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:150px;cursor:pointer;text-decoration:none;border:2px dashed rgba(221,110,43,.5);border-radius:14px;background:rgba(221,110,43,.05);color:#DD6E2B;font-family:"FatimahArabic",sans-serif;font-weight:700;font-size:14px;transition:background .15s,border-color .15s;}' +
      '.cms-add-tile:hover{background:rgba(221,110,43,.12);border-color:#DD6E2B;}' +
      '.cms-add-plus{width:40px;height:40px;border-radius:50%;background:#DD6E2B;color:#fff;font-size:26px;line-height:38px;text-align:center;font-weight:400;}' +
      '.cms-add-card{width:min(460px,100%);max-height:88vh;overflow:auto;text-align:right;}' +
      '.cms-add-form{display:flex;flex-direction:column;gap:12px;margin:6px 0 4px;}' +
      '.cms-fld{display:flex;flex-direction:column;gap:5px;text-align:right;}' +
      '.cms-fld>span{font-size:12.5px;color:rgba(244,244,245,.6);font-weight:600;}' +
      '.cms-fld input,.cms-fld textarea{width:100%;background:#0A0A0A;border:1px solid rgba(255,255,255,.14);color:#F4F4F5;border-radius:10px;padding:11px 12px;font-size:14px;font-family:inherit;outline:none;box-sizing:border-box;}' +
      '.cms-fld textarea{min-height:70px;resize:vertical;}' +
      '.cms-fld input:focus,.cms-fld textarea:focus{border-color:#DD6E2B;}' +
      '.cms-fld input[dir="ltr"],.cms-fld textarea[dir="ltr"]{font-family:"FatimahArabic",sans-serif;text-align:left;}' +
      '.cms-pick{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:#F4F4F5;border-radius:10px;padding:11px;font-size:13.5px;font-family:inherit;font-weight:600;cursor:pointer;}' +
      '.cms-pick:hover{border-color:#DD6E2B;}' +
      '.cms-prev:empty{display:none;}' +
      '.cms-prev img{width:100%;max-height:150px;object-fit:cover;border-radius:10px;margin-top:8px;}' +
      '.cms-bar{position:fixed;z-index:99999;inset-inline:0;bottom:0;margin:0 auto 18px;width:max-content;max-width:94vw;display:flex;align-items:center;gap:14px;' +
        'background:#0A0A0A;color:#F4F4F5;border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:10px 12px 10px 20px;box-shadow:0 14px 44px rgba(0,0,0,.4);font-family:"FatimahArabic",sans-serif;}' +
      '.cms-bar .dot{width:8px;height:8px;border-radius:50%;background:#3CA05A;box-shadow:0 0 0 4px rgba(60,160,90,.18);}' +
      '.cms-bar .lbl{font-size:13.5px;font-weight:600;}' +
      '.cms-bar .hint{font-size:12px;color:rgba(244,244,245,.55);}' +
      '.cms-bar button,.cms-bar a{font-family:inherit;border:none;cursor:pointer;border-radius:999px;font-size:13px;font-weight:700;padding:9px 16px;text-decoration:none;}' +
      '.cms-bar .adv{background:transparent;color:#F4F4F5;border:1px solid rgba(255,255,255,.18);}' +
      '.cms-bar .exit{background:#DD6E2B;color:#fff;}' +
      '.cms-pill{position:fixed;z-index:99999;inset-inline-end:20px;bottom:78px;background:#3CA05A;color:#fff;font-family:inherit;font-size:13px;font-weight:700;padding:9px 16px;border-radius:999px;opacity:0;transform:translateY(8px);transition:opacity .25s,transform .25s;pointer-events:none;}' +
      '.cms-pill.show{opacity:1;transform:none;}' +
      '.cms-gate{position:fixed;inset:0;z-index:100000;background:rgba(6,6,6,.72);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:24px;}' +
      '.cms-gate-card{width:min(380px,100%);background:#161618;border:1px solid rgba(255,255,255,.12);border-radius:22px;padding:32px 28px;text-align:center;color:#F4F4F5;font-family:"FatimahArabic",sans-serif;}' +
      '.cms-gate-card h3{font-size:22px;font-weight:700;margin:0 0 6px;}' +
      '.cms-gate-card p{font-size:13.5px;color:rgba(244,244,245,.55);margin:0 0 22px;}' +
      '.cms-gate-card input{width:100%;text-align:center;letter-spacing:.3em;font-family:"FatimahArabic",sans-serif;background:#0A0A0A;border:1px solid rgba(255,255,255,.14);color:#F4F4F5;border-radius:12px;padding:14px;font-size:18px;outline:none;}' +
      '.cms-gate-card input:focus{border-color:#DD6E2B;}' +
      '.cms-gate-card .err{color:#E0533B;font-size:12.5px;min-height:16px;margin-top:10px;}' +
      '.cms-gate-card .cms-timer{color:rgba(244,244,245,.45);font-size:12px;margin-top:6px;font-family:"FatimahArabic",sans-serif;}' +
      '.cms-gate-card .row{display:flex;gap:10px;margin-top:16px;}' +
      '.cms-gate-card button{flex:1;font-family:inherit;border:none;cursor:pointer;border-radius:12px;font-size:15px;font-weight:700;padding:13px;}' +
      '.cms-gate-card .go{background:#F4F4F5;color:#0A0A0A;}' +
      '.cms-gate-card .cx{background:transparent;color:rgba(244,244,245,.6);border:1px solid rgba(255,255,255,.14);}';
    document.head.appendChild(s);
  }

  var pillTimer;
  function flashSaved(){
    var p = document.querySelector('.cms-pill');
    if (!p){ p = document.createElement('div'); p.className = 'cms-pill'; p.textContent = 'حُفِظ ✓'; document.body.appendChild(p); }
    p.classList.add('show'); clearTimeout(pillTimer); pillTimer = setTimeout(function(){ p.classList.remove('show'); }, 1400);
  }

  function buildToolbar(){
    if (document.querySelector('.cms-bar')) return;
    var bar = document.createElement('div'); bar.className = 'cms-bar';
    bar.innerHTML =
      '<span class="dot"></span>' +
      '<span class="lbl">وضع التعديل مفعّل</span>' +
      '<span class="hint">اضغط على أي نص أو صورة لتعديله — يُحفظ تلقائيًا</span>' +
      '<a class="adv" href="dashboard.html">لوحة متقدمة</a>' +
      '<button class="exit" type="button">إنهاء التعديل</button>';
    document.body.appendChild(bar);
    bar.querySelector('.exit').addEventListener('click', function(){
      try { sessionStorage.removeItem(EDIT_FLAG); } catch (e) {}
      location.reload();
    });
  }

  function enable(){
    injectStyles();
    buildToolbar();
    ensurePicker();
    markAll();
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('click', onClickCapture, true);
    document.addEventListener('keydown', onKeyText, true);
    // re-mark when the page re-renders (e.g. store products, language toggle)
    var pending = false;
    new MutationObserver(function(){
      if (pending) return; pending = true;
      requestAnimationFrame(function(){ pending = false; markAll(); mountAddButtons(); });
    }).observe(document.body, { childList: true, subtree: true });
    document.documentElement.setAttribute('data-cms-editing', '1');
    mountAddButtons();
  }

  /* ---------------- ADD new items (works / identities / services / team) ---------------- */
  var ADD_DEFS = {
    work:     { key: K_WORKS,    grid: '#worksGrid',                 label: 'إضافة عمل جديد',   img: true,
      fields: [['nameAr','اسم العمل (عربي)'],['nameEn','اسم العمل (إنجليزي)'],['catAr','التصنيف (عربي)'],['catEn','التصنيف (إنجليزي)']] },
    identity: { key: K_IDS,      grid: '#idsGrid',                   label: 'إضافة هوية جديدة', img: true,
      fields: [['nameAr','اسم الهوية (عربي)'],['nameEn','اسم الهوية (إنجليزي)'],['catAr','التصنيف (عربي)'],['catEn','التصنيف (إنجليزي)']] },
    service:  { key: K_SERVICES, grid: '#services .services-grid',   label: 'إضافة خدمة جديدة', img: true,
      fields: [['nameAr','اسم الخدمة (عربي)'],['nameEn','اسم الخدمة (إنجليزي)'],['descAr','الوصف (عربي)','area'],['descEn','الوصف (إنجليزي)','area']] },
    team:     { key: K_TEAM,     grid: '.team-block .team-grid',     label: 'إضافة عضو جديد',   img: false,
      fields: [['nameAr','الاسم (عربي)'],['nameEn','الاسم (إنجليزي)'],['roleAr','المنصب (عربي)'],['roleEn','المنصب (إنجليزي)'],['email','البريد الإلكتروني']] },
    product:  { key: K_PROD,     grid: '#products',                  label: 'إضافة لبس جديد',   img: true,
      fields: [['nameAr','اسم المنتج (عربي)'],['nameEn','اسم المنتج (إنجليزي)']] }
  };
  function mountAddButtons(){
    Object.keys(ADD_DEFS).forEach(function(type){
      var def = ADD_DEFS[type];
      var grid = document.querySelector(def.grid);
      if (!grid || grid.querySelector('.cms-add-tile[data-add="'+type+'"]')) return;
      var t = document.createElement(type === 'team' ? 'a' : 'div');
      t.className = 'cms-add-tile'; t.setAttribute('data-add', type); if (t.tagName === 'A') t.href = 'javascript:void 0';
      t.innerHTML = '<span class="cms-add-plus">+</span><span>' + def.label + '</span>';
      t.addEventListener('click', function(e){ e.preventDefault(); openAddModal(type); });
      grid.appendChild(t);
    });
  }
  function openAddModal(type){
    var def = ADD_DEFS[type];
    var pImg = null;
    var wrap = document.createElement('div'); wrap.className = 'cms-gate';
    var rows = def.fields.map(function(f){
      var ltr = /En$|email/.test(f[0]) ? ' dir="ltr"' : '';
      var input = f[2] === 'area' ? '<textarea data-f="'+f[0]+'"'+ltr+'></textarea>' : '<input type="text" data-f="'+f[0]+'"'+ltr+' />';
      return '<label class="cms-fld"><span>'+f[1]+'</span>'+input+'</label>';
    }).join('');
    var imgRow = def.img ? '<label class="cms-fld"><span>الصورة</span><button type="button" class="cms-pick">اختر صورة من جهازك</button><div class="cms-prev"></div></label>' : '';
    wrap.innerHTML =
      '<div class="cms-gate-card cms-add-card">' +
        '<h3>'+def.label+'</h3>' +
        '<div class="cms-add-form">'+imgRow+rows+'</div>' +
        '<div class="err"></div>' +
        '<div class="row"><button class="go" type="button">إضافة</button><button class="cx" type="button">إلغاء</button></div>' +
      '</div>';
    document.body.appendChild(wrap);
    var card = wrap.querySelector('.cms-add-card'), err = wrap.querySelector('.err');
    if (def.img){
      var picker2 = document.createElement('input'); picker2.type = 'file'; picker2.accept = 'image/*'; picker2.style.display = 'none';
      card.appendChild(picker2);
      card.querySelector('.cms-pick').addEventListener('click', function(){ picker2.click(); });
      picker2.addEventListener('change', function(){
        var f = picker2.files[0]; if (!f) return;
        fileToURL(f, 1400, function(url){ pImg = url; card.querySelector('.cms-prev').innerHTML = '<img src="'+url+'" alt="" />'; });
      });
    }
    function val(f){ var el = card.querySelector('[data-f="'+f+'"]'); return el ? el.value.trim() : ''; }
    function submit(){
      if (!val('nameAr') && !val('nameEn')){ err.textContent = 'أدخل الاسم على الأقل.'; return; }
      if (def.img && !pImg){ err.textContent = 'اختر صورة.'; return; }
      var rec = { id: uid(type) };
      def.fields.forEach(function(f){ rec[f[0]] = val(f[0]); });
      if (!rec.nameEn) rec.nameEn = rec.nameAr; if (!rec.nameAr) rec.nameAr = rec.nameEn;
      if (def.img) rec.img = pImg;
      if (type === 'work' || type === 'identity') rec.link = 'case.html?id=' + rec.id;
      if (type === 'product'){ rec.cat = 'apparel'; rec.price = 0; rec.tag = ''; rec.gallery = [pImg]; }
      var arr = readArr(def.key); arr.push(rec);
      if (!writeObj(def.key, arr)) return;
      wrap.remove(); location.reload();
    }
    wrap.querySelector('.go').addEventListener('click', submit);
    wrap.querySelector('.cx').addEventListener('click', function(){ wrap.remove(); });
    wrap.addEventListener('click', function(e){ if (e.target === wrap) wrap.remove(); });
    setTimeout(function(){ var fi = card.querySelector('[data-f]'); if (fi) fi.focus(); }, 30);
  }

  function login(){
    injectStyles();
    var gate = document.createElement('div'); gate.className = 'cms-gate';
    gate.innerHTML =
      '<div class="cms-gate-card">' +
        '<h3>دخول الموظفين</h3>' +
        '<p>دخول الموظفين شركة مَدّ فقط</p>' +
        '<input type="password" inputmode="numeric" maxlength="6" placeholder="• • • • • •" autocomplete="off" />' +
        '<div class="err"></div>' +
        '<div class="cms-timer" aria-live="polite"></div>' +
        '<div class="row"><button class="go" type="button">دخول</button><button class="cx" type="button">إلغاء</button></div>' +
      '</div>';
    document.body.appendChild(gate);
    var inp = gate.querySelector('input'), err = gate.querySelector('.err');
    setTimeout(function(){ inp.focus(); }, 30);

    // auto-close after 10s of inactivity (wrong code / no cancel) → return to site
    var idle, tick, remain, timerEl = gate.querySelector('.cms-timer');
    function paint(){ timerEl.textContent = 'يُغلق تلقائيًا خلال ' + remain + ' ثانية'; }
    function resetIdle(){
      clearTimeout(idle); clearInterval(tick); remain = 10; paint();
      tick = setInterval(function(){ remain--; if (remain <= 0){ paint(); closeGate(); return; } paint(); }, 1000);
      idle = setTimeout(closeGate, 10000);
    }
    function closeGate(){ clearTimeout(idle); clearInterval(tick); if (gate.parentNode) gate.remove(); }
    resetIdle();

    function tryIt(){
      if (inp.value.trim() === PASS){
        clearTimeout(idle); clearInterval(tick);
        try { sessionStorage.setItem(EDIT_FLAG, '1'); } catch (e) {}
        gate.remove(); enable(); flashSaved(); flashWelcome();
      } else { err.textContent = 'رمز غير صحيح، حاول مرة أخرى.'; inp.value = ''; inp.focus(); resetIdle(); }
    }
    gate.querySelector('.go').addEventListener('click', tryIt);
    gate.querySelector('.cx').addEventListener('click', closeGate);
    inp.addEventListener('keydown', function(e){ resetIdle(); if (e.key === 'Enter') tryIt(); });
    inp.addEventListener('input', resetIdle);
    gate.addEventListener('click', function(e){ if (e.target === gate) closeGate(); });
  }
  function flashWelcome(){
    var p = document.querySelector('.cms-pill');
    if (!p){ p = document.createElement('div'); p.className = 'cms-pill'; document.body.appendChild(p); }
    p.textContent = 'أهلًا — الموقع جاهز للتعديل';
    p.classList.add('show'); clearTimeout(pillTimer); pillTimer = setTimeout(function(){ p.classList.remove('show'); }, 2200);
  }

  window.MaddEdit = { login: login, enable: enable, isOn: isOn };

  /* auto-resume if the employee is already in an edit session (e.g. navigated to another page) */
  function boot(){ if (isOn()) enable(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
