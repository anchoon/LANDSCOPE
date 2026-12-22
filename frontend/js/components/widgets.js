/* 플로팅 위젯: 열기/닫기 · 최소화 · 크게/작게 · 드래그 이동 (위치·크기 기억) */
(function () {
  'use strict';
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  };

  function clamp(el) {
    var r = el.getBoundingClientRect(), pad = 8;
    var x = Math.min(Math.max(r.left, pad), Math.max(pad, innerWidth - r.width - pad));
    var y = Math.min(Math.max(r.top, pad), Math.max(pad, innerHeight - Math.min(r.height, 60) - pad));
    el.style.left = x + 'px'; el.style.top = y + 'px';
    el.style.right = 'auto'; el.style.bottom = 'auto';
  }

  function setup(el, dockBtn, key) {
    if (!el) return;
    var head = el.querySelector('.fw-head');
    var saved = store.get(key) || {};
    if (saved.size) el.setAttribute('data-size', saved.size);
    if (saved.x != null && saved.y != null) {
      el.style.left = saved.x + 'px'; el.style.top = saved.y + 'px';
      el.style.right = 'auto'; el.style.bottom = 'auto';
    }

    function sync() {
      var open = el.classList.contains('is-open');
      if (dockBtn) dockBtn.setAttribute('aria-pressed', open ? 'true' : 'false');
      if (open && saved.x != null) clamp(el);
    }
    function open() { el.classList.add('is-open'); if (el.getAttribute('data-size') === 'min') el.setAttribute('data-size', 'normal'); sync(); }
    function close() { el.classList.remove('is-open'); sync(); }
    function setSize(s) { el.setAttribute('data-size', s); saved.size = s; store.set(key, saved); if (saved.x != null) clamp(el); }

    if (dockBtn) dockBtn.addEventListener('click', function () {
      el.classList.contains('is-open') ? close() : open();
    });

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-fw]'); if (!b) return;
      var a = b.getAttribute('data-fw'), cur = el.getAttribute('data-size');
      if (a === 'close') close();
      if (a === 'min') setSize(cur === 'min' ? 'normal' : 'min');
      if (a === 'size') setSize(cur === 'large' ? 'normal' : 'large');
    });
    // 기존 app.js 가 쓰는 닫기 버튼(#aiCloseBtn)도 독 상태 동기화
    new MutationObserver(sync).observe(el, { attributes: true, attributeFilter: ['class'] });

    // 드래그 (마우스·터치·펜 공통)
    var sx, sy, ox, oy, drag = false;
    head.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      var r = el.getBoundingClientRect();
      drag = true; sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      head.classList.add('dragging'); head.setPointerCapture(e.pointerId);
    });
    head.addEventListener('pointermove', function (e) {
      if (!drag) return;
      el.style.left = (ox + e.clientX - sx) + 'px'; el.style.top = (oy + e.clientY - sy) + 'px';
      el.style.right = 'auto'; el.style.bottom = 'auto';
    });
    function end() {
      if (!drag) return; drag = false; head.classList.remove('dragging'); clamp(el);
      var r = el.getBoundingClientRect(); saved.x = Math.round(r.left); saved.y = Math.round(r.top); store.set(key, saved);
    }
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
    addEventListener('resize', function () { if (el.classList.contains('is-open') && el.style.left) clamp(el); });
    return { open: open, close: close };
  }

  var ai = setup(document.getElementById('aiWidget'), document.getElementById('dockAi'), 'zv-ai');
  var chat = setup(document.getElementById('chatWidget'), document.getElementById('dockChat'), 'zv-chat');

  // 메뉴의 "익명 채팅"(data-target="sec-chat")은 스크롤 대신 위젯을 열기
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-target="sec-chat"]');
    if (t && chat) { e.preventDefault(); chat.open(); }
  }, true);

  function makeDraggableButton(btn, key) {
    if (!btn) return;
    var saved = store.get(key) || {};
    var pad = 8;

    function clampBtn() {
      var r = btn.getBoundingClientRect();
      var x = Math.min(Math.max(r.left, pad), Math.max(pad, innerWidth - r.width - pad));
      var y = Math.min(Math.max(r.top, pad), Math.max(pad, innerHeight - r.height - pad));
      btn.style.left = x + 'px';
      btn.style.top = y + 'px';
      btn.style.right = 'auto';
      btn.style.bottom = 'auto';
    }

    if (saved.x != null && saved.y != null) {
      btn.classList.add('is-floating');
      btn.style.left = saved.x + 'px';
      btn.style.top = saved.y + 'px';
      btn.style.right = 'auto';
      btn.style.bottom = 'auto';
      requestAnimationFrame(clampBtn);
    }

    var sx = 0, sy = 0, ox = 0, oy = 0, drag = false, moved = false;

    btn.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      var r = btn.getBoundingClientRect();
      drag = true;
      moved = false;
      sx = e.clientX;
      sy = e.clientY;
      ox = r.left;
      oy = r.top;
      btn.classList.add('dragging');
      btn.setPointerCapture(e.pointerId);
    });

    btn.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - sx;
      var dy = e.clientY - sy;
      if (Math.hypot(dx, dy) > 5) moved = true;
      if (!moved) return;

      btn.classList.add('is-floating');
      var r = btn.getBoundingClientRect();
      var x = Math.min(Math.max(ox + dx, pad), Math.max(pad, innerWidth - r.width - pad));
      var y = Math.min(Math.max(oy + dy, pad), Math.max(pad, innerHeight - r.height - pad));
      btn.style.left = x + 'px';
      btn.style.top = y + 'px';
      btn.style.right = 'auto';
      btn.style.bottom = 'auto';
    });

    function finishDrag() {
      if (!drag) return;
      drag = false;
      btn.classList.remove('dragging');
      if (moved) {
        clampBtn();
        var r = btn.getBoundingClientRect();
        saved.x = Math.round(r.left);
        saved.y = Math.round(r.top);
        store.set(key, saved);
      }
    }

    btn.addEventListener('pointerup', finishDrag);
    btn.addEventListener('pointercancel', finishDrag);

    btn.addEventListener('click', function (e) {
      if (moved) {
        e.preventDefault();
        e.stopImmediatePropagation();
        moved = false;
      }
    }, true);

    addEventListener('resize', function () {
      if (btn.style.left) clampBtn();
    });
  }

  makeDraggableButton(document.getElementById('dockChat'), 'zv-dock-chat');
  makeDraggableButton(document.getElementById('dockAi'), 'zv-dock-ai');
})();
