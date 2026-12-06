/* Huebreaker: a color code-breaking game.
   Plain JavaScript, no build step. Works as a static site (e.g. GitHub Pages). */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Config
  // ---------------------------------------------------------------------------

  // Ordered so that small sets are the easiest to tell apart.
  var COLORS = ['Red', 'Blue', 'Yellow', 'Green', 'Purple', 'Orange'];
  var LIMITS = { colors: [3, 6], slots: [3, 8], attempts: [1, 20] };
  var DEFAULTS = { colors: 6, slots: 4, attempts: 10, repeats: true, numbers: false };
  var STORE_KEY = 'huebreaker.v1';

  var reduceMotion = mq('(prefers-reduced-motion: reduce)');

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  function mq(q) {
    return !!(window.matchMedia && window.matchMedia(q).matches);
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function range(a, b) { var out = []; for (var i = a; i <= b; i++) out.push(i); return out; }

  function rand(n) {
    if (window.crypto && window.crypto.getRandomValues) {
      var a = new Uint32Array(1);
      window.crypto.getRandomValues(a);
      return a[0] % n;
    }
    return Math.floor(Math.random() * n);
  }

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || null; } catch (e) { return null; }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ settings: settings, game: game })); } catch (e) { /* storage unavailable */ }
  }

  function sanitizeSettings(s) {
    s = s || {};
    function num(key) {
      var v = Math.round(Number(s[key]));
      return isFinite(v) ? clamp(v, LIMITS[key][0], LIMITS[key][1]) : DEFAULTS[key];
    }
    return {
      colors: num('colors'),
      slots: num('slots'),
      attempts: num('attempts'),
      repeats: s.repeats === undefined ? DEFAULTS.repeats : !!s.repeats,
      numbers: !!s.numbers
    };
  }

  function validGame(g) {
    if (!g || typeof g !== 'object') return false;
    var okNum = function (v, k) { return typeof v === 'number' && v >= LIMITS[k][0] && v <= LIMITS[k][1]; };
    var okPegs = function (arr, allowNull) {
      return Array.isArray(arr) && arr.length === g.slots && arr.every(function (c) {
        return (allowNull && c === null) || (typeof c === 'number' && c >= 0 && c < g.colors);
      });
    };
    return okNum(g.colors, 'colors') && okNum(g.slots, 'slots') && okNum(g.attempts, 'attempts') &&
      okPegs(g.secret, false) && okPegs(g.current, true) &&
      Array.isArray(g.guesses) && g.guesses.length <= g.attempts &&
      g.guesses.every(function (x) { return x && okPegs(x.pegs, false); }) &&
      ['playing', 'won', 'lost'].indexOf(g.status) !== -1;
  }

  function possibleCodes(k, n, repeats) {
    if (repeats) return Math.pow(k, n);
    var p = 1;
    for (var i = 0; i < n; i++) p *= (k - i);
    return p;
  }

  function fmt(n) {
    try { return n.toLocaleString('en-US'); } catch (e) { return String(n); }
  }

  // ---------------------------------------------------------------------------
  // Game logic
  // ---------------------------------------------------------------------------

  function createGame(s) {
    var repeats = s.repeats || s.slots > s.colors;
    return {
      colors: s.colors,
      slots: s.slots,
      attempts: s.attempts,
      repeats: repeats,
      secret: makeSecret(s.colors, s.slots, repeats),
      guesses: [],
      current: fill(s.slots, null),
      status: 'playing'
    };
  }

  function fill(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }

  function makeSecret(k, n, repeats) {
    var i;
    if (repeats) {
      var code = [];
      for (i = 0; i < n; i++) code.push(rand(k));
      return code;
    }
    var pool = range(0, k - 1);
    for (i = pool.length - 1; i > 0; i--) {
      var j = rand(i + 1);
      var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    return pool.slice(0, n);
  }

  // Exact = right color in right spot. Partial = right color, wrong spot.
  function score(guess, secret) {
    var exact = 0, total = 0, gc = {}, sc = {};
    for (var i = 0; i < guess.length; i++) {
      if (guess[i] === secret[i]) exact++;
      gc[guess[i]] = (gc[guess[i]] || 0) + 1;
      sc[secret[i]] = (sc[secret[i]] || 0) + 1;
    }
    for (var c in gc) if (sc[c]) total += Math.min(gc[c], sc[c]);
    return { exact: exact, partial: total - exact };
  }

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  var stored = load();
  var firstVisit = !stored;
  var settings = sanitizeSettings(stored && stored.settings);
  var game = stored && validGame(stored.game) ? stored.game : createGame(settings);
  var cursor = nextEmpty(0);

  // ---------------------------------------------------------------------------
  // DOM
  // ---------------------------------------------------------------------------

  var appEl = $('#app');
  var boardWrap = $('#boardWrap');
  var boardEl = $('#board');
  var paletteEl = $('#palette');
  var secretRow = $('#secretRow');
  var secretSlots = $('#secretSlots');
  var secretKeys = $('#secretKeys');
  var attemptLabel = $('#attemptLabel');
  var checkBtn = $('#checkBtn');
  var clearBtn = $('#clearBtn');
  var playActions = $('#playActions');
  var endActions = $('#endActions');
  var liveEl = $('#live');

  function pegHTML(c, cls, style) {
    return '<span class="peg c' + c + (cls ? ' ' + cls : '') + '" data-n="' + (c + 1) + '"' +
      (style ? ' style="' + style + '"' : '') + '></span>';
  }

  function keyCols(n) { return n === 3 ? 3 : Math.ceil(n / 2); }

  function keysHTML(exact, partial, n) {
    var out = '';
    for (var i = 0; i < n; i++) {
      var cls = i < exact ? ' exact' : i < exact + partial ? ' partial' : '';
      out += '<span class="key' + cls + '" style="--i:' + i + '"></span>';
    }
    return out;
  }

  function rowState(r) {
    if (r < game.guesses.length) return 'done';
    if (r === game.guesses.length && game.status === 'playing') return 'active';
    return 'future';
  }

  function activeRowEl() { return $('.row.is-active', boardEl); }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  function renderAll(intro) {
    document.body.classList.toggle('show-numbers', settings.numbers);
    appEl.style.setProperty('--kc', keyCols(game.slots));
    sizeBoard();
    renderSecret(game.status !== 'playing', false);
    renderBoard(-1, intro);
    renderPalette();
    renderMeta();
    renderDock();
  }

  function sizeBoard() {
    var n = game.slots;
    var kc = keyCols(n);
    var w = boardEl.clientWidth || (appEl.clientWidth - 24);
    var key = n >= 7 ? 7 : 8;
    var keysW = kc * key + (kc - 1) * 4;
    var colGap = w < 400 ? 10 : 16;
    var slotGap = n >= 7 ? 6 : n >= 5 ? 8 : 10;
    var rowPad = 2 * 10;

    // A spacer on the left mirrors the clue column so the slots sit centered.
    // On tight screens drop it to give the slots more room.
    function fit(spacer) {
      var avail = w - rowPad - keysW - colGap - (spacer ? keysW + colGap : 0);
      return Math.floor((avail - slotGap * (n - 1)) / n);
    }
    var spacer = fit(true) >= 30;
    var slot = clamp(fit(spacer), 20, 44);

    var st = appEl.style;
    st.setProperty('--slot', slot + 'px');
    st.setProperty('--slot-gap', slotGap + 'px');
    st.setProperty('--key', key + 'px');
    st.setProperty('--keys-w', keysW + 'px');
    st.setProperty('--col-gap', colGap + 'px');
    appEl.classList.toggle('no-spacer', !spacer);
  }

  function renderSecret(reveal, animate) {
    var html = '';
    for (var i = 0; i < game.slots; i++) {
      html += reveal
        ? '<span class="slot">' + pegHTML(game.secret[i], animate ? 'flip' : '', '--i:' + i) + '</span>'
        : '<span class="slot"><span class="q">?</span></span>';
    }
    secretSlots.innerHTML = html;
    secretKeys.innerHTML = keysHTML(0, 0, game.slots);
    secretRow.classList.toggle('is-open', reveal);
  }

  function renderBoard(scoredIndex, intro) {
    var html = '';
    for (var r = 0; r < game.attempts; r++) html += rowHTML(r, r === scoredIndex);
    boardEl.innerHTML = html;
    if (intro && !reduceMotion) {
      boardEl.classList.add('intro');
      setTimeout(function () { boardEl.classList.remove('intro'); }, 900);
    }
    scrollToCurrent(!intro);
  }

  function rowHTML(r, justScored) {
    var state = rowState(r);
    var n = game.slots;
    var slots = '', keys, keysAttr = ' aria-hidden="true"', label, extra = '';

    if (state === 'done') {
      var g = game.guesses[r];
      for (var i = 0; i < n; i++) slots += '<span class="slot">' + pegHTML(g.pegs[i]) + '</span>';
      keys = keysHTML(g.exact, g.partial, n);
      keysAttr = ' role="img" aria-label="' + g.exact + ' right spot, ' + g.partial + ' right color"';
      label = 'Guess ' + (r + 1) + ': ' + g.pegs.map(function (c) { return COLORS[c]; }).join(', ');
      if (g.exact === n) extra = ' is-winner';
    } else if (state === 'active') {
      slots = activeSlotsHTML(-1);
      keys = keysHTML(0, 0, n);
      label = 'Current guess, attempt ' + (r + 1);
    } else {
      for (var j = 0; j < n; j++) slots += '<span class="slot"></span>';
      keys = keysHTML(0, 0, n);
      label = 'Attempt ' + (r + 1) + ', not used yet';
    }

    return '<li class="row is-' + state + (justScored ? ' just-scored' : '') + extra + '" data-row="' + r +
      '" style="--r:' + r + '" aria-label="' + label + '">' +
      '<div class="slots">' + slots + '</div>' +
      '<div class="keys"' + keysAttr + '>' + keys + '</div>' +
      '</li>';
  }

  function activeSlotsHTML(pop) {
    return game.current.map(function (c, i) {
      var filled = c !== null;
      var cls = 'slot' + (filled ? ' is-filled' : '') + (i === cursor ? ' is-cursor' : '');
      var label = 'Slot ' + (i + 1) + ': ' + (filled ? COLORS[c] : 'empty');
      return '<button type="button" class="' + cls + '" data-slot="' + i + '" aria-label="' + label + '">' +
        (filled ? pegHTML(c, i === pop ? 'pop' : '') : '') + '</button>';
    }).join('');
  }

  // Re-renders only the slots of the row being edited.
  function updateActiveRow(pop) {
    var row = activeRowEl();
    if (row) {
      var focused = document.activeElement;
      var focusIdx = focused && focused.closest && focused.closest('.row.is-active .slot') ? focused.dataset.slot : null;
      $('.slots', row).innerHTML = activeSlotsHTML(pop === undefined ? -1 : pop);
      if (focusIdx !== null) {
        var again = $('.slot[data-slot="' + focusIdx + '"]', row);
        if (again) again.focus({ preventScroll: true });
      }
    }
    renderDock();
    save();
  }

  function renderPalette() {
    var html = '';
    for (var i = 0; i < game.colors; i++) {
      html += '<button type="button" class="swatch" data-color="' + i + '" aria-label="' + COLORS[i] +
        ' (key ' + (i + 1) + ')" title="' + COLORS[i] + ' (' + (i + 1) + ')">' + pegHTML(i) + '</button>';
    }
    paletteEl.innerHTML = html;
  }

  function renderMeta() {
    var used = game.guesses.length;
    if (game.status === 'playing') {
      attemptLabel.textContent = 'Attempt ' + (used + 1) + ' of ' + game.attempts;
    } else if (game.status === 'won') {
      attemptLabel.textContent = 'Solved in ' + used + ' of ' + game.attempts;
    } else {
      attemptLabel.textContent = 'Out of attempts';
    }
  }

  function renderDock() {
    var playing = game.status === 'playing';
    playActions.hidden = !playing;
    endActions.hidden = playing;
    paletteEl.classList.toggle('is-disabled', !playing);

    var filled = game.current.filter(function (c) { return c !== null; }).length;
    var full = filled === game.slots;
    checkBtn.disabled = !full;
    clearBtn.disabled = filled === 0;
  }

  // Keep the row being played (or the last guess) visible inside the board.
  function scrollToCurrent(smooth) {
    var idx = game.status === 'playing' ? game.guesses.length : Math.max(0, game.guesses.length - 1);
    var row = boardEl.children[idx];
    if (!row) return;
    var pad = 16;
    var top = row.offsetTop;
    var bottom = top + row.offsetHeight;
    var viewTop = boardWrap.scrollTop;
    var viewBottom = viewTop + boardWrap.clientHeight;
    var target = null;
    if (bottom + pad > viewBottom) target = bottom + pad - boardWrap.clientHeight;
    else if (top - pad < viewTop) target = top - pad;
    if (target === null) return;
    target = Math.max(0, target);
    if (boardWrap.scrollTo) {
      boardWrap.scrollTo({ top: target, behavior: smooth && !reduceMotion ? 'smooth' : 'auto' });
    } else {
      boardWrap.scrollTop = target;
    }
  }

  function announce(msg) {
    liveEl.textContent = '';
    setTimeout(function () { liveEl.textContent = msg; }, 30);
  }

  // A small shake: on the Check button when the row is full, otherwise on the row itself.
  function nudge() {
    var row = activeRowEl();
    var el = checkBtn.disabled && row ? $('.slots', row) : checkBtn;
    el.classList.remove('nudge');
    void el.offsetWidth; // restart the animation
    el.classList.add('nudge');
  }

  // ---------------------------------------------------------------------------
  // Editing the current guess
  // ---------------------------------------------------------------------------

  function nextEmpty(from) {
    var n = game.slots;
    for (var k = 0; k < n; k++) {
      var i = (from + k) % n;
      if (game.current[i] === null) return i;
    }
    return -1;
  }

  function refreshCursor(after) {
    if (cursor < 0 || game.current[cursor] !== null) cursor = nextEmpty(after);
  }

  // Click / key: put a color at the selected slot.
  function placeColor(color) {
    if (game.status !== 'playing') return;
    if (cursor < 0) { nudge(); return; }
    var at = cursor;
    game.current[at] = color;
    cursor = nextEmpty(at + 1);
    updateActiveRow(at);
  }

  // Drag from the palette onto a slot.
  function setSlot(i, color) {
    game.current[i] = color;
    refreshCursor(i + 1);
    updateActiveRow(i);
  }

  // Drag a placed color onto another slot: swap (or move into an empty one).
  function swapSlots(a, b) {
    var t = game.current[a];
    game.current[a] = game.current[b];
    game.current[b] = t;
    refreshCursor(b + 1);
    updateActiveRow(b);
  }

  function clearSlot(i) {
    game.current[i] = null;
    cursor = i;
    updateActiveRow();
  }

  function clickSlot(i) {
    if (cursor === i && game.current[i] !== null) { clearSlot(i); return; }
    cursor = i;
    updateActiveRow();
  }

  function backspace() {
    if (cursor >= 0 && game.current[cursor] !== null) { clearSlot(cursor); return; }
    var start = cursor < 0 ? game.slots - 1 : cursor - 1;
    for (var i = start; i >= 0; i--) {
      if (game.current[i] !== null) { clearSlot(i); return; }
    }
  }

  function moveCursor(d) {
    var n = game.slots;
    cursor = cursor < 0 ? (d > 0 ? 0 : n - 1) : (cursor + d + n) % n;
    updateActiveRow();
  }

  function clearRow() {
    if (game.status !== 'playing') return;
    game.current = fill(game.slots, null);
    cursor = 0;
    updateActiveRow();
  }

  function submit() {
    if (game.status !== 'playing') return;
    if (game.current.some(function (c) { return c === null; })) { nudge(); return; }

    var pegs = game.current.slice();
    var s = score(pegs, game.secret);
    var idx = game.guesses.length;
    game.guesses.push({ pegs: pegs, exact: s.exact, partial: s.partial });
    game.current = fill(game.slots, null);
    cursor = 0;

    if (s.exact === game.slots) game.status = 'won';
    else if (game.guesses.length >= game.attempts) game.status = 'lost';

    save();
    renderBoard(idx, false);
    renderMeta();
    renderDock();

    announce('Guess ' + (idx + 1) + ': ' + s.exact + ' right spot, ' + s.partial + ' right color.' +
      (game.status === 'won' ? ' You cracked the code!' : game.status === 'lost' ? ' Out of attempts.' : ''));

    if (game.status !== 'playing') finish();
  }

  function finish() {
    var wait = reduceMotion ? 0 : 420 + game.slots * 70;
    setTimeout(function () {
      renderSecret(true, true);
      setTimeout(openResult, reduceMotion ? 100 : 650 + game.slots * 90);
    }, wait);
  }

  function newGame() {
    game = createGame(settings);
    cursor = 0;
    save();
    renderAll(true);
    announce('New game: ' + game.colors + ' colors, ' + game.slots + ' slots, ' + game.attempts + ' attempts.');
  }

  function requestNewGame() {
    var started = game.guesses.length > 0 || game.current.some(function (c) { return c !== null; });
    if (game.status === 'playing' && started) openDialog(confirmDialog);
    else newGame();
  }

  // ---------------------------------------------------------------------------
  // Drag and drop (Pointer Events: mouse, touch and pen)
  // ---------------------------------------------------------------------------

  var drag = null;
  var suppressClick = false;
  var DRAG_THRESHOLD = 6;

  function onPointerDown(e) {
    if (game.status !== 'playing' || drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    var swatch = e.target.closest('.swatch');
    var slot = e.target.closest('.row.is-active .slot.is-filled');
    var color, fromSlot = null, src;

    if (swatch && paletteEl.contains(swatch)) {
      color = Number(swatch.dataset.color);
      src = swatch;
    } else if (slot) {
      fromSlot = Number(slot.dataset.slot);
      color = game.current[fromSlot];
      src = slot;
    } else {
      return;
    }

    suppressClick = false;
    drag = { id: e.pointerId, type: e.pointerType, color: color, fromSlot: fromSlot, src: src,
      x0: e.clientX, y0: e.clientY, active: false, over: null, ghost: null };

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }

  function beginDrag() {
    drag.active = true;
    var rect = drag.src.getBoundingClientRect();
    var size = Math.round(Math.max(rect.width, 40) * 1.12);
    var g = document.createElement('div');
    g.className = 'drag-ghost';
    g.style.width = size + 'px';
    g.style.height = size + 'px';
    g.innerHTML = pegHTML(drag.color);
    document.body.appendChild(g);
    drag.ghost = g;
    drag.size = size;
    // On touch, float the marble above the finger so it stays visible.
    drag.lift = drag.type === 'touch' ? Math.round(size * 0.8) : 0;
    document.body.classList.add('is-dragging');
    if (drag.fromSlot !== null) drag.src.classList.add('is-lifted');
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.active) {
      if (dx * dx + dy * dy < DRAG_THRESHOLD * DRAG_THRESHOLD) return;
      beginDrag();
    }
    e.preventDefault();
    var x = e.clientX, y = e.clientY - drag.lift;
    drag.ghost.style.transform = 'translate3d(' + (x - drag.size / 2) + 'px,' + (y - drag.size / 2) + 'px,0)';

    var target = nearestSlot(x, y);
    if (target !== drag.over) {
      if (drag.over) drag.over.classList.remove('is-drop');
      drag.over = target;
      if (target) target.classList.add('is-drop');
    }
  }

  // Forgiving hit test: the closest slot in the active row, within reach.
  function nearestSlot(x, y) {
    var row = activeRowEl();
    if (!row) return null;
    var best = null, bestD = Infinity, bestW = 0;
    $$('.slot', row).forEach(function (el) {
      var r = el.getBoundingClientRect();
      var d = Math.sqrt(Math.pow(x - (r.left + r.width / 2), 2) + Math.pow(y - (r.top + r.height / 2), 2));
      if (d < bestD) { bestD = d; best = el; bestW = r.width; }
    });
    return bestD <= Math.max(36, bestW * 0.9) ? best : null;
  }

  function stopListening() {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
  }

  function cleanupDrag(d) {
    document.body.classList.remove('is-dragging');
    if (d.over) d.over.classList.remove('is-drop');
    d.src.classList.remove('is-lifted');
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag;
    drag = null;
    stopListening();
    if (!d.active) return; // it was a tap: the click handler takes it from here

    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 350);
    cleanupDrag(d);

    var target = d.over ? Number(d.over.dataset.slot) : null;
    if (target !== null) {
      d.ghost.remove();
      if (d.fromSlot === null) setSlot(target, d.color);
      else if (target !== d.fromSlot) swapSlots(d.fromSlot, target);
      else updateActiveRow();
    } else {
      d.ghost.classList.add('is-gone');
      setTimeout(function () { d.ghost.remove(); }, 200);
      if (d.fromSlot !== null) clearSlot(d.fromSlot); // dragged off the row: remove
    }
  }

  function onPointerCancel(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag;
    drag = null;
    stopListening();
    if (d.active) {
      cleanupDrag(d);
      d.ghost.remove();
    }
  }

  // ---------------------------------------------------------------------------
  // Dialogs
  // ---------------------------------------------------------------------------

  var settingsDialog = $('#settingsDialog');
  var helpDialog = $('#helpDialog');
  var confirmDialog = $('#confirmDialog');
  var resultDialog = $('#resultDialog');

  function openDialog(d) {
    if (d.open) return;
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
  }
  function closeDialog(d) {
    if (typeof d.close === 'function') d.close();
    else d.removeAttribute('open');
  }

  $$('dialog').forEach(function (d) {
    // Click on the backdrop closes the dialog.
    d.addEventListener('click', function (e) { if (e.target === d) closeDialog(d); });
    $$('[data-close]', d).forEach(function (b) {
      b.addEventListener('click', function () { closeDialog(d); });
    });
  });

  // --- Settings -------------------------------------------------------------

  var draft = null;
  var attemptsRange = $('#attemptsRange');
  var attemptsVal = $('#attemptsVal');
  var repeatsToggle = $('#repeatsToggle');
  var repeatsNote = $('#repeatsNote');
  var numbersToggle = $('#numbersToggle');
  var summaryEl = $('#summary');
  var swatchPreview = $('#swatchPreview');

  // Build the segmented controls once.
  $$('.seg', settingsDialog).forEach(function (seg) {
    var key = seg.dataset.key;
    seg.innerHTML = range(LIMITS[key][0], LIMITS[key][1]).map(function (v) {
      return '<button type="button" data-value="' + v + '" aria-pressed="false">' + v + '</button>';
    }).join('');
    seg.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      draft[key] = Number(b.dataset.value);
      renderSettings();
    });
  });

  attemptsRange.addEventListener('input', function () {
    draft.attempts = Number(attemptsRange.value);
    renderSettings();
  });

  $$('.step', settingsDialog).forEach(function (b) {
    b.addEventListener('click', function () {
      draft.attempts = clamp(draft.attempts + Number(b.dataset.step), LIMITS.attempts[0], LIMITS.attempts[1]);
      renderSettings();
    });
  });

  repeatsToggle.addEventListener('change', function () {
    draft.repeats = repeatsToggle.checked;
    renderSettings();
  });

  numbersToggle.addEventListener('change', function () {
    settings.numbers = numbersToggle.checked;
    document.body.classList.toggle('show-numbers', settings.numbers);
    save();
  });

  $('#applyBtn').addEventListener('click', function () {
    settings.colors = draft.colors;
    settings.slots = draft.slots;
    settings.attempts = draft.attempts;
    settings.repeats = draft.repeats;
    closeDialog(settingsDialog);
    newGame();
  });

  function openSettings() {
    draft = { colors: settings.colors, slots: settings.slots, attempts: settings.attempts, repeats: settings.repeats };
    numbersToggle.checked = settings.numbers;
    renderSettings();
    openDialog(settingsDialog);
  }

  function renderSettings() {
    $$('.seg', settingsDialog).forEach(function (seg) {
      var v = draft[seg.dataset.key];
      $$('button', seg).forEach(function (b) {
        b.setAttribute('aria-pressed', String(Number(b.dataset.value) === v));
      });
    });

    attemptsRange.value = draft.attempts;
    attemptsVal.textContent = draft.attempts;
    var p = (draft.attempts - LIMITS.attempts[0]) / (LIMITS.attempts[1] - LIMITS.attempts[0]) * 100;
    attemptsRange.style.setProperty('--p', p + '%');

    var forced = draft.slots > draft.colors;
    var repeats = forced || draft.repeats;
    repeatsToggle.checked = repeats;
    repeatsToggle.disabled = forced;
    repeatsNote.textContent = forced
      ? 'Always on when there are more slots than colors'
      : repeats ? 'A color can appear more than once in the code' : 'Every color in the code is different';

    var preview = '';
    for (var i = 0; i < draft.colors; i++) preview += pegHTML(i);
    if (swatchPreview.dataset.count !== String(draft.colors)) {
      swatchPreview.innerHTML = preview;
      swatchPreview.dataset.count = String(draft.colors);
    }

    summaryEl.textContent = fmt(possibleCodes(draft.colors, draft.slots, repeats)) + ' possible codes';
  }

  // --- Result ---------------------------------------------------------------

  function openResult() {
    var won = game.status === 'won';
    var used = game.guesses.length;
    $('#resultTitle').textContent = won ? 'Solved' : 'Out of attempts';
    $('#resultText').textContent = won
      ? (used === 1 ? 'On the first try.' : 'In ' + used + ' of ' + game.attempts + ' attempts.')
      : 'The code was';
    $('#resultCode').innerHTML = game.secret.map(function (c, i) { return pegHTML(c, '', '--i:' + i); }).join('');
    openDialog(resultDialog);
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  paletteEl.addEventListener('pointerdown', onPointerDown);
  boardEl.addEventListener('pointerdown', onPointerDown);

  // Stop the browser's own image/text drag from interfering.
  document.addEventListener('dragstart', function (e) { e.preventDefault(); });

  paletteEl.addEventListener('click', function (e) {
    if (suppressClick) return;
    var b = e.target.closest('.swatch');
    if (b) placeColor(Number(b.dataset.color));
  });

  boardEl.addEventListener('click', function (e) {
    if (suppressClick) return;
    var s = e.target.closest('.row.is-active .slot');
    if (s) clickSlot(Number(s.dataset.slot));
  });

  checkBtn.addEventListener('click', submit);
  clearBtn.addEventListener('click', clearRow);
  $('#againBtn').addEventListener('click', newGame);
  $('#endSettingsBtn').addEventListener('click', openSettings);
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#helpBtn').addEventListener('click', function () { openDialog(helpDialog); });
  $('#newBtn').addEventListener('click', requestNewGame);
  $('#confirmNewBtn').addEventListener('click', function () { closeDialog(confirmDialog); newGame(); });
  $('#resultAgainBtn').addEventListener('click', function () { closeDialog(resultDialog); newGame(); });

  // Is focus on a control the user reached by keyboard? Then Enter should activate it.
  function keyboardFocusedControl(el) {
    if (!el || el === document.body || !el.matches) return false;
    if (!el.matches('button, input, select, textarea, a[href]')) return false;
    try { return el.matches(':focus-visible'); } catch (err) { return true; }
  }

  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if ($('dialog[open]')) return;
    if (game.status !== 'playing') return;

    var k = e.key;
    if (/^[1-9]$/.test(k)) {
      var c = Number(k) - 1;
      if (c < game.colors) { e.preventDefault(); placeColor(c); }
    } else if (k === 'Backspace' || k === 'Delete') {
      e.preventDefault();
      backspace();
    } else if (k === 'ArrowLeft') {
      e.preventDefault();
      moveCursor(-1);
    } else if (k === 'ArrowRight') {
      e.preventDefault();
      moveCursor(1);
    } else if (k === 'Enter') {
      if (keyboardFocusedControl(e.target)) return;
      e.preventDefault();
      submit();
    }
  });

  // Refit the board when the window changes size.
  var resizeRaf = 0;
  function onResize() {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(function () { sizeBoard(); scrollToCurrent(false); });
  }
  if (window.ResizeObserver) new ResizeObserver(onResize).observe(boardWrap);
  else window.addEventListener('resize', onResize);

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------

  renderAll(true);
  save();
  if (firstVisit) setTimeout(function () { openDialog(helpDialog); }, 350);
})();
