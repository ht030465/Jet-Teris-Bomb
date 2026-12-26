/* 俄罗斯方块 · 网页版（H5）
 * 由微信小程序版移植：同样的玩法、数值、界面、双手按键布局、排行榜与音效。
 * 依赖：game/logic.js（window.TetrisLogic）、game/leaderboard.js（window.TetrisLeaderboard）
 */
(function () {
  'use strict';

  const L = window.TetrisLogic;
  const lb = window.TetrisLeaderboard;
  const { COLS, ROWS, SHAPES, PIECE_COLORS, BOMB_RADIUS, Tetris } = L;

  const LB_KEY = 'tetris_leaderboard_v1';
  const NAME_KEY = 'tetris_player_name';
  const MUTE_KEY = 'tetris_muted';
  const SWAP_KEY = 'tetris_swap'; // '1' 右手方向（默认，方向区在右下）/ '0' 左手方向
  const VIBE_KEY = 'tetris_vibe'; // '0' 关闭 / 其余开启

  // 桌面版已有的排行榜记录：首次打开时导入
  const SEED_LEADERBOARD = [
    { name: 'JET', score: 197118, date: '2026-12-15' },
    { name: '玩家', score: 156368, date: '' },
  ];

  const BLOCK_RGB = {
    1: [0, 214, 255],
    2: [255, 210, 74],
    3: [186, 124, 255],
    4: [86, 220, 140],
    5: [255, 98, 112],
    6: [86, 146, 255],
    7: [255, 156, 74],
  };
  const BLOCK_COLORS = {
    1: '#00d6ff', 2: '#ffd24a', 3: '#ba7cff', 4: '#56dc8c',
    5: '#ff6270', 6: '#5692ff', 7: '#ff9c4a',
  };

  const SOUND_FILES = {
    move: 'sounds/move.wav',
    rotate: 'sounds/rotate.wav',
    softdrop: 'sounds/softdrop.wav',
    drop: 'sounds/drop.wav',
    lock: 'sounds/lock.wav',
    hold: 'sounds/hold.wav',
    clear1: 'sounds/clear1.wav',
    clear2: 'sounds/clear2.wav',
    clear3: 'sounds/clear3.wav',
    clear4: 'sounds/clear4.wav',
    bomb: 'sounds/bomb.wav',
    levelup: 'sounds/levelup.wav',
    gameover: 'sounds/gameover.wav',
  };
  const SOUND_VOLUMES = {
    move: 0.25, rotate: 0.3, softdrop: 0.16, drop: 0.5, lock: 0.4, hold: 0.35,
    clear1: 0.45, clear2: 0.5, clear3: 0.55, clear4: 0.65,
    bomb: 0.7, levelup: 0.5, gameover: 0.5,
  };

  const DAS = 0.14;
  const ARR = 0.04;
  const SOFT_INTERVAL = 0.05;
  const VIBE_RANK = { light: 1, medium: 2, heavy: 3 };

  const $ = (id) => document.getElementById(id);

  // ---------- 小工具 ----------
  function rgba(rgb, a) {
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a + ')';
  }
  function lighten(c, f) {
    return c.map((v) => Math.min(255, Math.round(v + (255 - v) * f)));
  }
  function darken(c, f) {
    return c.map((v) => Math.round(v * (1 - f)));
  }
  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
  function idleInput() {
    return { dir: 0, dasTimer: 0, arrTimer: 0, soft: false, softTimer: 0 };
  }

  /** 把方块转成「暂存 / 下一个」的小格子网格（按包围盒裁紧）。 */
  function pieceGrid(name) {
    const cells = SHAPES[name][0];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < cells.length; i++) {
      const x = cells[i][0];
      const y = cells[i][1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const cols = maxX - minX + 1;
    const out = [];
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        let on = 0;
        for (let i = 0; i < cells.length; i++) {
          if (cells[i][0] === x && cells[i][1] === y) { on = 1; break; }
        }
        out.push(on);
      }
    }
    return { cells: out, cols, color: BLOCK_COLORS[PIECE_COLORS[name]] || '#8091ac' };
  }

  // ---------- 本地存储 ----------
  function readFlag(key, def) {
    try {
      const v = localStorage.getItem(key);
      if (v === '1') return true;
      if (v === '0') return false;
    } catch (e) { /* 隐私模式等 */ }
    return def;
  }
  function writeFlag(key, val) {
    try { localStorage.setItem(key, val ? '1' : '0'); } catch (e) { /* ignore */ }
  }
  function loadLeaderboard() {
    let stored = null;
    try {
      const raw = localStorage.getItem(LB_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) stored = lb.normalize(arr);
      }
    } catch (e) { /* ignore */ }
    if (!stored) {
      stored = lb.normalize(SEED_LEADERBOARD);
      saveLeaderboard(stored);
    }
    return stored;
  }
  function saveLeaderboard(entries) {
    try { localStorage.setItem(LB_KEY, JSON.stringify(entries)); } catch (e) { /* ignore */ }
  }

  // ---------- 音效（WebAudio，首次触摸后解锁） ----------
  const audio = { ctx: null, buffers: {}, loading: false };

  function initAudio() {
    if (audio.ctx) {
      if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { audio.ctx = new AC(); } catch (e) { return; }
    if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
    loadSounds();
  }

  function loadSounds() {
    if (audio.loading || !audio.ctx || typeof fetch === 'undefined') return;
    audio.loading = true;
    Object.keys(SOUND_FILES).forEach((name) => {
      fetch(SOUND_FILES[name])
        .then((r) => {
          if (!r.ok) throw new Error('http ' + r.status);
          return r.arrayBuffer();
        })
        .then((buf) => new Promise((resolve, reject) => {
          audio.ctx.decodeAudioData(buf, resolve, reject);
        }))
        .then((decoded) => { audio.buffers[name] = decoded; })
        .catch(() => { /* 某个音效加载失败不影响游戏 */ });
    });
  }

  function playSound(name) {
    if (S.muted || !audio.ctx || !audio.buffers[name]) return;
    try {
      const src = audio.ctx.createBufferSource();
      src.buffer = audio.buffers[name];
      const gain = audio.ctx.createGain();
      gain.gain.value = SOUND_VOLUMES[name] != null ? SOUND_VOLUMES[name] : 0.5;
      src.connect(gain);
      gain.connect(audio.ctx.destination);
      src.start(0);
    } catch (e) { /* ignore */ }
  }

  // ---------- 震动（安卓微信/浏览器有效，iPhone 浏览器不支持会自动忽略） ----------
  function vibrate(level) {
    if (!S.vibe) return;
    const lv = VIBE_RANK[level] ? level : 'light';
    const now = Date.now();
    if (now - S.lastVibeMs < 40) return;
    S.lastVibeMs = now;
    try {
      if (navigator.vibrate) navigator.vibrate(lv === 'heavy' ? 30 : lv === 'medium' ? 18 : 10);
    } catch (e) { /* ignore */ }
  }

  // ---------- 状态 ----------
  const S = {
    overlay: 'none', // name | leaderboard | paused | gameover | none
    awaitStart: true,
    canCancelName: false,
    nameWarning: false,
    playerName: '',
    leaderboard: [],
    newEntryIdx: -1,
    qualified: false,
    muted: false,
    swap: true,
    vibe: true,
    nameReturn: 'paused',
    lbReturn: 'none',
    gameOverHandled: false,
    time: 0,
    lastTs: 0,
    lastMoveMs: 0,
    lastVibeMs: 0,
    lastHudMs: 0,
    hud: {},
    input: idleInput(),
    gesture: null,
  };
  let game = new Tetris();

  let canvas = null;
  let ctx = null;
  let dpr = 1;
  let cellPx = 24;
  let canvasRect = { left: 0, top: 0 };

  // ---------- HUD / 小方块预览 ----------
  function makeMiniEl(grid, varName) {
    const mini = document.createElement('div');
    mini.className = 'mini';
    mini.style.width = 'calc(' + grid.cols + ' * var(' + varName + '))';
    grid.cells.forEach((on) => {
      const cell = document.createElement('div');
      cell.className = 'mini-cell';
      cell.style.background = on ? grid.color : 'transparent';
      mini.appendChild(cell);
    });
    return mini;
  }

  function renderHold() {
    const frame = $('hold-frame');
    frame.innerHTML = '';
    if (game.hold) frame.appendChild(makeMiniEl(pieceGrid(game.hold), '--mini'));
  }

  function renderNext() {
    const rowEl = $('next-row');
    rowEl.innerHTML = '';
    game.queue.slice(0, 3).forEach((name) => {
      const frame = document.createElement('div');
      frame.className = 'mini-frame next-frame';
      frame.appendChild(makeMiniEl(pieceGrid(name), '--mini2'));
      rowEl.appendChild(frame);
    });
  }

  function personalBest() {
    if (!S.playerName) return 0;
    let best = 0;
    for (let i = 0; i < S.leaderboard.length; i++) {
      const e = S.leaderboard[i];
      if (e.name === S.playerName && e.score > best) best = e.score;
    }
    return best;
  }

  function syncHud(force) {
    const now = Date.now();
    if (!force && now - S.lastHudMs < 80) return;
    S.lastHudMs = now;
    const c = S.hud;
    if (c.score !== game.score) { c.score = game.score; $('hud-score').textContent = String(game.score); }
    if (c.level !== game.level) { c.level = game.level; $('hud-level').textContent = String(game.level); }
    if (c.lines !== game.lines) { c.lines = game.lines; $('hud-lines').textContent = String(game.lines); }
    if (c.bombs !== game.bombs) {
      c.bombs = game.bombs;
      $('hud-bombs').textContent = '×' + game.bombs;
      $('bomb-count').textContent = String(game.bombs);
      $('btn-bomb').classList.toggle('disabled', game.bombs === 0);
    }
    const high = S.leaderboard.length ? S.leaderboard[0].score : 0;
    if (c.high !== high) { c.high = high; $('hud-high').textContent = String(high); }
    const key = [game.hold || '', game.queue[0] || '', game.queue[1] || '', game.queue[2] || ''].join('|');
    if (c.key !== key) {
      c.key = key;
      renderHold();
      renderNext();
    }
  }

  // ---------- 遮罩面板 ----------
  function updateLabels() {
    $('btn-pause').textContent = S.overlay === 'paused' ? '继续' : '暂停';
    $('btn-mute').textContent = S.muted ? '声音：关' : '声音：开';
    $('btn-lb').textContent = (S.overlay === 'leaderboard' && !S.awaitStart) ? '关闭榜单' : '排行榜';
    $('btn-swap').textContent = S.swap ? '右手方向' : '左手方向';
    $('both-row').classList.toggle('swap', S.swap);
    $('pause-vibe').textContent = '震动：' + (S.vibe ? '开' : '关');
  }

  function renderLeaderboard() {
    $('lb-player').textContent = S.playerName || '—';
    const pb = personalBest();
    $('lb-pb').textContent = pb ? String(pb) : '—';
    const list = $('lb-list');
    list.innerHTML = '';
    if (!S.leaderboard.length) {
      const empty = document.createElement('div');
      empty.className = 'lb-empty';
      empty.textContent = '还没有记录，快去创造第一条吧';
      list.appendChild(empty);
    }
    S.leaderboard.forEach((e, i) => {
      const row = document.createElement('div');
      row.className = 'lb-row' + (i === S.newEntryIdx ? ' hl' : '');
      const rank = document.createElement('span');
      rank.className = 'lb-rank';
      rank.textContent = String(i + 1);
      const name = document.createElement('span');
      name.className = 'lb-name';
      name.textContent = e.name;
      const score = document.createElement('span');
      score.className = 'lb-score';
      score.textContent = String(e.score);
      row.appendChild(rank);
      row.appendChild(name);
      row.appendChild(score);
      list.appendChild(row);
    });
    $('lb-start').classList.toggle('hidden', !S.awaitStart);
    $('lb-close').classList.toggle('hidden', S.awaitStart);
    $('lb-name-btn').classList.toggle('hidden', S.awaitStart);
  }

  function renderGameOver() {
    $('go-name').textContent = S.playerName || '—';
    $('go-score').textContent = String(game.score);
    $('go-rank').textContent = S.qualified
      ? ('进入排行榜第 ' + (S.newEntryIdx + 1) + ' 名')
      : '未进入排行榜前 10';
  }

  function renderNameModal() {
    $('name-title').textContent = S.playerName ? '修改玩家姓名' : '请输入玩家姓名';
    $('name-sub').textContent = S.playerName ? '改好后确认，将重新开始一局' : '进入游戏前需要先登记名字';
    $('name-cancel').classList.toggle('hidden', !S.canCancelName);
    const hint = $('name-hint');
    if (S.nameWarning) {
      hint.textContent = '名字不能为空';
      hint.classList.add('warn');
    } else {
      hint.textContent = '最多 12 个字符';
      hint.classList.remove('warn');
    }
  }

  function setOverlay(name) {
    S.overlay = name;
    ['paused', 'gameover', 'leaderboard', 'name'].forEach((k) => {
      const el = $('ov-' + k);
      if (el) el.classList.toggle('show', k === name);
    });
    if (name === 'gameover') renderGameOver();
    if (name === 'leaderboard') renderLeaderboard();
    if (name === 'name') renderNameModal();
    updateLabels();
  }

  // ---------- 游戏流程 ----------
  function newGame() {
    game = new Tetris();
    S.gameOverHandled = false;
    S.qualified = false;
    S.newEntryIdx = -1;
    S.input = idleInput();
    S.gesture = null;
    S.hud = {};
    syncHud(true);
  }

  function handleGameOver() {
    if (!game.game_over || S.gameOverHandled) return;
    S.gameOverHandled = true;
    let idx = -1;
    const qualified = !!S.playerName && lb.qualifies(S.leaderboard, game.score);
    if (qualified) {
      const res = lb.add(S.leaderboard, S.playerName, game.score);
      S.leaderboard = res.entries;
      idx = res.index;
      saveLeaderboard(S.leaderboard);
    }
    S.qualified = qualified;
    S.newEntryIdx = idx;
    S.hud.score = undefined;
    syncHud(true);
    setOverlay('gameover');
  }

  function canAct() {
    return S.overlay === 'none' && !game.game_over;
  }

  function confirmName() {
    const input = $('name-input');
    const name = String(input.value || '').trim().slice(0, lb.MAX_NAME);
    if (!name) {
      S.nameWarning = true;
      renderNameModal();
      return;
    }
    S.playerName = name;
    try { localStorage.setItem(NAME_KEY, name); } catch (e) { /* ignore */ }
    S.nameWarning = false;
    S.awaitStart = true;
    S.newEntryIdx = -1;
    S.qualified = false;
    S.lbReturn = 'none';
    S.canCancelName = false;
    try { input.blur(); } catch (e) { /* ignore */ }
    newGame();
    setOverlay('leaderboard');
  }

  function openNameModal(returnTo) {
    S.nameReturn = returnTo;
    S.canCancelName = true;
    S.nameWarning = false;
    $('name-input').value = S.playerName;
    setOverlay('name');
  }

  function cancelName() {
    S.canCancelName = false;
    S.nameWarning = false;
    setOverlay(S.nameReturn || 'paused');
  }

  function resumeGame() {
    if (S.overlay === 'paused') setOverlay('none');
  }

  function restartGame() {
    if (S.overlay === 'name') return;
    S.awaitStart = false;
    S.lbReturn = 'none';
    newGame();
    setOverlay('none');
  }

  function pauseTap() {
    if (S.overlay === 'none') {
      if (game.game_over) return;
      S.input = idleInput();
      S.gesture = null;
      setOverlay('paused');
    } else if (S.overlay === 'paused') {
      setOverlay('none');
    }
  }

  function openLeaderboard(returnTo) {
    S.input = idleInput();
    S.gesture = null;
    S.lbReturn = returnTo;
    S.awaitStart = false;
    setOverlay('leaderboard');
  }

  function leaderboardTap() {
    if (S.overlay === 'name') return;
    if (S.overlay === 'leaderboard' && !S.awaitStart) {
      setOverlay(S.lbReturn || 'none');
      return;
    }
    if (S.overlay === 'none' || S.overlay === 'paused' || S.overlay === 'gameover') {
      openLeaderboard(S.overlay);
    }
  }

  function muteTap() {
    S.muted = !S.muted;
    writeFlag(MUTE_KEY, S.muted);
    updateLabels();
  }

  function swapTap() {
    S.swap = !S.swap;
    S.input = idleInput();
    S.gesture = null;
    writeFlag(SWAP_KEY, S.swap);
    updateLabels();
  }

  function vibeTap() {
    S.vibe = !S.vibe;
    writeFlag(VIBE_KEY, S.vibe);
    updateLabels();
    if (S.vibe) vibrate('light');
  }

  // ---------- 操作按键 ----------
  function onLeftStart() {
    if (!canAct()) return;
    S.input.dir = -1;
    S.input.dasTimer = 0;
    S.input.arrTimer = 0;
    game.move(-1, 0);
  }
  function onRightStart() {
    if (!canAct()) return;
    S.input.dir = 1;
    S.input.dasTimer = 0;
    S.input.arrTimer = 0;
    game.move(1, 0);
  }
  function onSoftStart() {
    if (!canAct()) return;
    S.input.soft = true;
    S.input.softTimer = 0;
    game.softDrop();
  }
  function onMoveEnd() {
    S.input.dir = 0;
    S.input.soft = false;
    S.input.softTimer = 0;
  }
  function onRotateCW() { if (canAct()) game.rotate(1); }
  function onRotateCCW() { if (canAct()) game.rotate(-1); }
  function onHoldTap() { if (canAct()) game.holdPiece(); }
  function onBombTap() {
    if (canAct() && game.useBomb()) vibrate('medium');
  }

  // ---------- 棋盘手势：左右拖动=移动，下滑=软降，快速下滑=硬降，轻点=旋转 ----------
  function onBoardTouchStart(e) {
    if (S.overlay !== 'none') return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    S.gesture = {
      x0: t.clientX,
      y0: t.clientY,
      x: t.clientX,
      y: t.clientY,
      t0: Date.now(),
      moved: false,
    };
  }

  function onBoardTouchMove(e) {
    const gs = S.gesture;
    if (!gs || S.overlay !== 'none' || !canAct()) return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    if (e.cancelable) e.preventDefault();
    const cell = cellPx;
    const stepX = cell * 0.85;
    const stepY = cell * 0.9;
    let dx = t.clientX - gs.x;
    while (Math.abs(dx) >= stepX) {
      const dir = dx > 0 ? 1 : -1;
      if (!game.move(dir, 0)) break;
      dx -= dir * stepX;
      gs.x += dir * stepX;
      gs.moved = true;
    }
    let dy = t.clientY - gs.y;
    while (dy >= stepY) {
      if (!game.softDrop()) break;
      dy -= stepY;
      gs.y += stepY;
      gs.moved = true;
    }
  }

  function onBoardTouchEnd(e) {
    const gs = S.gesture;
    S.gesture = null;
    if (!gs || S.overlay !== 'none' || !canAct()) return;
    const t = (e.changedTouches && e.changedTouches[0]) || null;
    if (!t) return;
    const dt = Date.now() - gs.t0;
    const dx = t.clientX - gs.x0;
    const dy = t.clientY - gs.y0;
    const cell = cellPx;
    if (!gs.moved && dt < 260 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      game.rotate(1);
    } else if (dy > cell * 2.5 && dt < 260 && Math.abs(dx) < Math.abs(dy) * 0.8) {
      game.hardDrop();
    }
  }

  function onBoardTouchCancel() {
    S.gesture = null;
  }

  // ---------- 事件 → 音效 / 震动 ----------
  function vibeForEvent(ev, batchHasDrop) {
    switch (ev[0]) {
      case 'rotate':
      case 'hold':
      case 'lock':
        return batchHasDrop ? '' : 'light'; // 硬降自带震动，落地不再重复
      case 'drop':
        return 'medium';
      case 'clear':
        return ev[1] >= 3 ? 'heavy' : 'medium';
      case 'bomb':
      case 'gameover':
        return 'heavy';
      case 'levelup':
        return 'medium';
      default:
        return ''; // move / softdrop 太频繁，不震动
    }
  }

  function playEvent(ev) {
    let name = ev[0];
    if (name === 'clear') {
      name = 'clear' + Math.max(1, Math.min(4, ev[1]));
    } else if (name === 'move' || name === 'softdrop') {
      const now = Date.now();
      if (now - S.lastMoveMs < 30) return;
      S.lastMoveMs = now;
    }
    playSound(name);
  }

  function playEvents() {
    if (!game.events.length) return;
    const evs = game.events;
    game.events = [];
    let hasDrop = false;
    for (let i = 0; i < evs.length; i++) if (evs[i][0] === 'drop') hasDrop = true;
    let vibe = '';
    for (let i = 0; i < evs.length; i++) {
      playEvent(evs[i]);
      const lv = vibeForEvent(evs[i], hasDrop);
      if (lv && (!vibe || VIBE_RANK[lv] > VIBE_RANK[vibe])) vibe = lv;
    }
    if (vibe) vibrate(vibe);
  }

  // ---------- 主循环 ----------
  function updateInput(dt) {
    const inp = S.input;
    if (inp.dir !== 0) {
      inp.dasTimer += dt;
      if (inp.dasTimer >= DAS) {
        inp.arrTimer += dt;
        while (inp.arrTimer >= ARR) {
          inp.arrTimer -= ARR;
          if (!game.move(inp.dir, 0)) break;
        }
      }
    }
    if (inp.soft) {
      inp.softTimer += dt;
      while (inp.softTimer >= SOFT_INTERVAL) {
        inp.softTimer -= SOFT_INTERVAL;
        if (!game.softDrop()) break;
      }
    }
  }

  function tick(dt) {
    S.time += dt;
    const playing = S.overlay === 'none' && !game.game_over && !S.gameOverHandled;
    if (playing) {
      updateInput(dt);
      game.update(dt);
    }
    playEvents();
    handleGameOver();
    syncHud(false);
    draw();
  }

  function frame(ts) {
    const dt = S.lastTs ? Math.min(0.05, Math.max(0, (ts - S.lastTs) / 1000)) : 0;
    S.lastTs = ts;
    tick(dt);
    window.requestAnimationFrame(frame);
  }

  // ---------- 画布尺寸 ----------
  function layoutBoard() {
    const wrap = $('board-wrap');
    const rect = wrap.getBoundingClientRect();
    if (!rect.width || rect.height < 80) return;
    const cell = Math.max(8, Math.floor(Math.min(rect.width / COLS, rect.height / ROWS)));
    const boardW = cell * COLS;
    const boardH = cell * ROWS;
    const frameEl = $('board-frame');
    if (frameEl.dataset.w === String(boardW) && frameEl.dataset.h === String(boardH) && canvas.width === Math.round(boardW * dpr)) return;
    frameEl.dataset.w = String(boardW);
    frameEl.dataset.h = String(boardH);
    cellPx = cell;
    frameEl.style.width = boardW + 'px';
    frameEl.style.height = boardH + 'px';
    canvas.width = Math.round(boardW * dpr);
    canvas.height = Math.round(boardH * dpr);
    canvas.style.width = boardW + 'px';
    canvas.style.height = boardH + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cr = canvas.getBoundingClientRect();
    canvasRect = { left: cr.left, top: cr.top };
  }

  let layoutTimer = null;
  function scheduleLayout() {
    if (layoutTimer) clearTimeout(layoutTimer);
    layoutTimer = setTimeout(() => { layoutTimer = null; layoutBoard(); }, 80);
  }

  // ---------- 绘制 ----------
  function drawBlock(ctx, x, y, cell, colorId) {
    const rgb = BLOCK_RGB[colorId];
    if (!rgb) return;
    const s = cell / 32;
    roundRectPath(ctx, x + 1 * s, y + 1 * s, cell - 2 * s, cell - 2 * s, 6 * s);
    ctx.fillStyle = rgba(darken(rgb, 0.5), 1);
    ctx.fill();
    const ix = x + 3 * s;
    const iy = y + 3 * s;
    const iw = cell - 6 * s;
    const ih = cell - 6 * s;
    roundRectPath(ctx, ix, iy, iw, ih, 4 * s);
    ctx.fillStyle = rgba(rgb, 1);
    ctx.fill();
    roundRectPath(ctx, ix + 2 * s, iy + 2 * s, iw - 4 * s, ih * 0.4, 3 * s);
    ctx.fillStyle = rgba(lighten(rgb, 0.4), 1);
    ctx.fill();
    ctx.strokeStyle = rgba(lighten(rgb, 0.65), 1);
    ctx.lineWidth = Math.max(1, s);
    ctx.beginPath();
    ctx.moveTo(ix + 4 * s, iy + ih - 3 * s);
    ctx.lineTo(ix + iw - 4 * s, iy + ih - 3 * s);
    ctx.stroke();
  }

  function drawGhost(ctx, x, y, cell, rgb) {
    roundRectPath(ctx, x + 1, y + 1, cell - 2, cell - 2, Math.max(2, cell * 0.18));
    ctx.fillStyle = rgba(rgb, 28 / 255);
    ctx.fill();
    ctx.lineWidth = Math.max(1, cell * 0.06);
    ctx.strokeStyle = rgba(rgb, 150 / 255);
    ctx.stroke();
  }

  function drawBomb(ctx, x, y, cell) {
    const cx = x + cell / 2;
    const cy = y + cell / 2 + cell * 0.03;
    const r = Math.max(3, cell * 0.34);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#121218';
    ctx.fill();
    ctx.lineWidth = Math.max(1, cell * 0.06);
    ctx.strokeStyle = '#383a48';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx - r / 2, cy - r / 2, Math.max(1.5, r / 3), 0, Math.PI * 2);
    ctx.fillStyle = '#606478';
    ctx.fill();
    const fx = cx + r * 0.7;
    const fy = cy - r * 0.7;
    const sx = fx + cell * 0.125;
    const sy = fy - cell * 0.1875;
    ctx.strokeStyle = '#967850';
    ctx.lineWidth = Math.max(1, cell * 0.06);
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(sx, sy);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(2, cell * 0.095), 0, Math.PI * 2);
    ctx.fillStyle = '#ffc440';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(1, cell * 0.035), 0, Math.PI * 2);
    ctx.fillStyle = '#ff7830';
    ctx.fill();
  }

  function draw() {
    if (!ctx) return;
    const cell = cellPx;
    const W = COLS * cell;
    const H = ROWS * cell;

    // 棋盘底色
    ctx.fillStyle = '#101522';
    ctx.fillRect(0, 0, W, H);

    // 网格
    ctx.strokeStyle = '#1c2436';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= COLS; x++) {
      const px = Math.round(x * cell) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, H);
    }
    for (let y = 0; y <= ROWS; y++) {
      const py = Math.round(y * cell) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(W, py);
    }
    ctx.stroke();

    // 已固定的方块
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const v = game.board[y][x];
        if (v) drawBlock(ctx, x * cell, y * cell, cell, v);
      }
    }

    // 当前方块
    if (game.current && !game.game_over) {
      const name = game.current.name;
      if (name === 'BOMB') {
        const bx = game.current.x;
        const by = game.current.y;
        const gy = game.ghostY();
        const rx0 = Math.max(0, bx - BOMB_RADIUS);
        const ry0 = Math.max(0, gy - BOMB_RADIUS);
        const rx1 = Math.min(COLS - 1, bx + BOMB_RADIUS);
        const ry1 = Math.min(ROWS - 1, gy + BOMB_RADIUS);
        roundRectPath(ctx, rx0 * cell, ry0 * cell, (rx1 - rx0 + 1) * cell, (ry1 - ry0 + 1) * cell, cell * 0.25);
        ctx.fillStyle = 'rgba(255,120,60,0.15)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255,150,80,0.75)';
        ctx.stroke();
        drawBomb(ctx, bx * cell, by * cell, cell);
      } else {
        const colorId = PIECE_COLORS[name];
        const rgb = BLOCK_RGB[colorId];
        const gy = game.ghostY();
        const cells = SHAPES[name][game.current.rot];
        for (let i = 0; i < cells.length; i++) {
          const gx = game.current.x + cells[i][0];
          const gyy = gy + cells[i][1];
          if (gyy >= 0) drawGhost(ctx, gx * cell, gyy * cell, cell, rgb);
        }
        const cur = game.currentCells();
        for (let i = 0; i < cur.length; i++) {
          if (cur[i][1] >= 0) drawBlock(ctx, cur[i][0] * cell, cur[i][1] * cell, cell, colorId);
        }
      }
    }

    // 消行闪烁
    if (game.clearing && game.clearing.length) {
      const alpha = 70 + Math.round(110 * Math.abs(Math.sin(S.time * 18)));
      ctx.fillStyle = 'rgba(255,255,255,' + (alpha / 255).toFixed(3) + ')';
      for (let i = 0; i < game.clearing.length; i++) {
        ctx.fillRect(0, game.clearing[i] * cell, W, cell);
      }
    }

    // 爆炸特效
    if (game.explosion) {
      const ex = game.explosion;
      const p = 1.0 - Math.max(0.0, ex.timer) / 0.5;
      const cx = (ex.x + 0.5) * cell;
      const cy = (ex.y + 0.5) * cell;
      const r = Math.round((0.8 + p * 3.0) * cell);
      const a = Math.max(0, Math.round(190 * (1 - p)));
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(2, cell * 0.12);
      ctx.strokeStyle = 'rgba(255,255,210,' + (a / 255).toFixed(3) + ')';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1, r - cell * 0.25), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,150,60,' + (a / 510).toFixed(3) + ')';
      ctx.fill();
    }
  }

  // ---------- 事件绑定 ----------
  function bindPress(el, startFn, endFn) {
    if (!el) return;
    if (window.PointerEvent) {
      el.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.cancelable) e.preventDefault();
        startFn(e);
      });
      if (endFn) {
        el.addEventListener('pointerup', endFn);
        el.addEventListener('pointercancel', endFn);
      }
    } else {
      el.addEventListener('touchstart', (e) => {
        if (e.cancelable) e.preventDefault();
        startFn(e);
      }, { passive: false });
      el.addEventListener('mousedown', (e) => {
        if (e.button === 0) { e.preventDefault(); startFn(e); }
      });
      if (endFn) {
        el.addEventListener('touchend', endFn);
        el.addEventListener('touchcancel', endFn);
        el.addEventListener('mouseup', endFn);
      }
    }
  }

  function bindEvents() {
    // 首次触摸解锁音频
    document.addEventListener('touchstart', initAudio, { passive: true });
    document.addEventListener('pointerdown', initAudio, { passive: true });
    document.addEventListener('click', initAudio, { passive: true });

    // 操控按键
    bindPress($('btn-left'), onLeftStart, onMoveEnd);
    bindPress($('btn-right'), onRightStart, onMoveEnd);
    bindPress($('btn-soft'), onSoftStart, onMoveEnd);
    bindPress($('btn-cw'), onRotateCW);
    bindPress($('btn-ccw'), onRotateCCW);
    bindPress($('btn-hold'), onHoldTap);
    bindPress($('btn-bomb'), onBombTap);
    bindPress($('hold-frame'), onHoldTap);

    // 顶部工具行
    bindPress($('btn-pause'), pauseTap);
    bindPress($('btn-restart'), restartGame);
    bindPress($('btn-mute'), muteTap);
    bindPress($('btn-lb'), leaderboardTap);
    bindPress($('btn-swap'), swapTap);

    // 暂停面板
    bindPress($('pause-resume'), resumeGame);
    bindPress($('pause-vibe'), vibeTap);
    bindPress($('pause-restart'), restartGame);
    bindPress($('pause-lb'), () => openLeaderboard('paused'));
    bindPress($('pause-name'), () => openNameModal('paused'));

    // 游戏结束面板
    bindPress($('go-again'), restartGame);
    bindPress($('go-lb'), () => openLeaderboard('gameover'));
    bindPress($('go-name-btn'), () => openNameModal('gameover'));

    // 排行榜面板
    bindPress($('lb-start'), () => {
      S.awaitStart = false;
      setOverlay('none');
      syncHud(true);
    });
    bindPress($('lb-close'), () => setOverlay(S.lbReturn || 'none'));
    bindPress($('lb-name-btn'), () => openNameModal('leaderboard'));

    // 名字输入
    bindPress($('name-confirm'), confirmName);
    bindPress($('name-cancel'), cancelName);
    const nameInput = $('name-input');
    nameInput.addEventListener('input', () => {
      if (S.nameWarning) {
        S.nameWarning = false;
        renderNameModal();
      }
    });
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.keyCode === 13) {
        e.preventDefault();
        confirmName();
      }
    });

    // 棋盘手势
    canvas.addEventListener('touchstart', onBoardTouchStart, { passive: true });
    canvas.addEventListener('touchmove', onBoardTouchMove, { passive: false });
    canvas.addEventListener('touchend', onBoardTouchEnd, { passive: true });
    canvas.addEventListener('touchcancel', onBoardTouchCancel, { passive: true });

    // 窗口尺寸变化（旋转屏幕、键盘弹出等）
    window.addEventListener('resize', scheduleLayout);
    window.addEventListener('orientationchange', () => setTimeout(scheduleLayout, 200));

    // 切到后台自动暂停
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (S.overlay === 'none' && !game.game_over) {
          S.input = idleInput();
          S.gesture = null;
          setOverlay('paused');
        }
      } else {
        S.lastTs = 0;
      }
    });
  }

  // ---------- 启动 ----------
  function init() {
    S.muted = readFlag(MUTE_KEY, false);
    S.swap = readFlag(SWAP_KEY, true); // 默认右手方向：方向区在右下角，旋转/炸弹在左下角
    S.vibe = readFlag(VIBE_KEY, true);
    try { S.playerName = localStorage.getItem(NAME_KEY) || ''; } catch (e) { S.playerName = ''; }
    S.leaderboard = loadLeaderboard();

    canvas = $('board');
    ctx = canvas.getContext('2d');
    dpr = window.devicePixelRatio || 1;

    bindEvents();
    layoutBoard();
    $('name-input').value = S.playerName;
    newGame();
    S.canCancelName = false;
    setOverlay('name');
    window.requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
