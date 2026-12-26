'use strict';
/**
 * 俄罗斯方块核心逻辑（从桌面版 tetris_logic.py 逐行移植，不依赖任何界面/平台 API）。
 * 桌面版与微信小程序版规则完全一致。
 */

const COLS = 10;
const ROWS = 20;
const BAG = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

const LOCK_DELAY = 0.45;
const CLEAR_DELAY = 0.28;
const SCORES = { 1: 100, 2: 300, 3: 500, 4: 800 };

const PIECE_COLORS = { I: 1, O: 2, T: 3, S: 4, Z: 5, J: 6, L: 7, BOMB: 8 };

const BOMB_RADIUS = 2; // 5x5 爆炸范围

// 每个方块 4 个旋转状态，坐标基于包围盒（3x3 / 4x4 / 2x2）
const O_CELLS = [[0, 0], [1, 0], [0, 1], [1, 1]];
const SHAPES = {
  I: [
    [[0, 1], [1, 1], [2, 1], [3, 1]],
    [[2, 0], [2, 1], [2, 2], [2, 3]],
    [[0, 2], [1, 2], [2, 2], [3, 2]],
    [[1, 0], [1, 1], [1, 2], [1, 3]],
  ],
  O: [O_CELLS, O_CELLS, O_CELLS, O_CELLS],
  T: [
    [[1, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [1, 1], [2, 1], [1, 2]],
    [[0, 1], [1, 1], [2, 1], [1, 2]],
    [[1, 0], [0, 1], [1, 1], [1, 2]],
  ],
  S: [
    [[1, 0], [2, 0], [0, 1], [1, 1]],
    [[1, 0], [1, 1], [2, 1], [2, 2]],
    [[1, 1], [2, 1], [0, 2], [1, 2]],
    [[0, 0], [0, 1], [1, 1], [1, 2]],
  ],
  Z: [
    [[0, 0], [1, 0], [1, 1], [2, 1]],
    [[2, 0], [1, 1], [2, 1], [1, 2]],
    [[0, 1], [1, 1], [1, 2], [2, 2]],
    [[1, 0], [0, 1], [1, 1], [0, 2]],
  ],
  J: [
    [[0, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [1, 2]],
    [[0, 1], [1, 1], [2, 1], [2, 2]],
    [[1, 0], [1, 1], [0, 2], [1, 2]],
  ],
  L: [
    [[2, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [1, 1], [1, 2], [2, 2]],
    [[0, 1], [1, 1], [2, 1], [0, 2]],
    [[0, 0], [1, 0], [1, 1], [1, 2]],
  ],
  BOMB: [[[0, 0]], [[0, 0]], [[0, 0]], [[0, 0]]],
};

// SRS 踢墙表（已转换到屏幕坐标，y 向下为正），键为 "旧旋转,新旋转"
const KICKS_JLSTZ = {
  '0,1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '1,0': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '1,2': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '2,1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '2,3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '3,2': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '3,0': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '0,3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
};
const KICKS_I = {
  '0,1': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  '1,0': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  '1,2': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  '2,1': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  '2,3': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  '3,2': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  '3,0': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  '0,3': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
};

class Tetris {
  /** @param {() => number} [rng] 返回 [0,1) 的随机函数（测试时可注入种子随机） */
  constructor(rng) {
    this.rng = typeof rng === 'function' ? rng : Math.random;
    this.board = [];
    for (let y = 0; y < ROWS; y++) this.board.push(new Array(COLS).fill(0));
    this.score = 0;
    this.lines = 0;
    this.level = 1;
    this.bag = [];
    this.queue = [];
    this.hold = null;
    this.holdUsed = false;
    this.current = null;
    this.gameOver = false;
    this.clearing = [];
    this.clearTimer = 0.0;
    this.gravityTimer = 0.0;
    this.lockTimer = 0.0;
    this.lockResets = 0;
    this.bombs = 0;
    this.awardBombs = true;
    this.explosion = null;
    this.events = [];
    this._fillQueue();
    this._spawnNext();
  }

  // ---------- 队列 ----------
  _shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  }

  _fillQueue() {
    while (this.queue.length < 5) {
      if (!this.bag.length) {
        this.bag = BAG.slice();
        this._shuffle(this.bag);
      }
      this.queue.push(this.bag.pop());
    }
  }

  _spawnNext() {
    this._fillQueue();
    this._spawnPiece(this.queue.shift());
    this._fillQueue();
  }

  _spawnPiece(name) {
    const x = name === 'O' ? 4 : 3;
    this.current = { name, rot: 0, x, y: 0 };
    this.gravityTimer = 0.0;
    this.lockTimer = 0.0;
    this.lockResets = 0;
    if (this._collide(name, 0, x, 0) && !this.gameOver) {
      this.gameOver = true;
      this.events.push(['gameover']);
    }
  }

  // ---------- 碰撞 ----------
  _collide(name, rot, x, y) {
    const cells = SHAPES[name][rot];
    for (let i = 0; i < cells.length; i++) {
      const px = x + cells[i][0];
      const py = y + cells[i][1];
      if (px < 0 || px >= COLS || py >= ROWS) return true;
      if (py >= 0 && this.board[py][px]) return true;
    }
    return false;
  }

  currentCells() {
    const c = this.current;
    const cells = SHAPES[c.name][c.rot];
    const out = [];
    for (let i = 0; i < cells.length; i++) out.push([c.x + cells[i][0], c.y + cells[i][1]]);
    return out;
  }

  // ---------- 操作 ----------
  _touch() {
    if (this.lockResets < 12) {
      this.lockTimer = 0.0;
      this.lockResets += 1;
    }
  }

  move(dx, dy) {
    if (this.gameOver || this.clearing.length || !this.current) return false;
    const c = this.current;
    if (!this._collide(c.name, c.rot, c.x + dx, c.y + dy)) {
      c.x += dx;
      c.y += dy;
      if (dx !== 0) {
        this._touch();
        this.events.push(['move']);
      }
      return true;
    }
    return false;
  }

  softDrop() {
    if (this.move(0, 1)) {
      this.score += 1;
      this.events.push(['softdrop']);
      return true;
    }
    return false;
  }

  rotate(direction) {
    const dir = direction === undefined ? 1 : direction;
    if (this.gameOver || this.clearing.length || !this.current) return false;
    const c = this.current;
    const name = c.name;
    const oldRot = c.rot;
    const newRot = (oldRot + dir + 4) % 4;
    if (name === 'O') {
      c.rot = newRot;
      return true;
    }
    const table = name === 'I' ? KICKS_I : KICKS_JLSTZ;
    const kicks = table[oldRot + ',' + newRot] || [[0, 0]];
    for (let i = 0; i < kicks.length; i++) {
      const kx = kicks[i][0];
      const ky = kicks[i][1];
      if (!this._collide(name, newRot, c.x + kx, c.y + ky)) {
        c.rot = newRot;
        c.x += kx;
        c.y += ky;
        this._touch();
        this.events.push(['rotate']);
        return true;
      }
    }
    return false;
  }

  ghostY() {
    const c = this.current;
    let y = c.y;
    while (!this._collide(c.name, c.rot, c.x, y + 1)) y += 1;
    return y;
  }

  hardDrop() {
    if (this.gameOver || this.clearing.length || !this.current) return 0;
    const y = this.ghostY();
    const n = y - this.current.y;
    this.current.y = y;
    this.score += 2 * n;
    this.events.push(['drop', n]);
    this._lock();
    return n;
  }

  /** 把当前方块变成炸弹（消耗 1 个炸弹）。 */
  useBomb() {
    if (this.gameOver || this.clearing.length || !this.current || this.bombs <= 0) return false;
    if (this.current.name === 'BOMB') return false;
    const c = this.current;
    const bx = Math.min(Math.max(c.x + 1, 0), COLS - 1);
    let by = Math.max(c.y, 0);
    while (by > 0 && this.board[by][bx]) by -= 1;
    this.bombs -= 1;
    this.current = { name: 'BOMB', rot: 0, x: bx, y: by };
    this.gravityTimer = 0.0;
    this.lockTimer = 0.0;
    this.lockResets = 0;
    return true;
  }

  holdPiece() {
    if (this.gameOver || this.clearing.length || this.holdUsed || !this.current
      || this.current.name === 'BOMB') {
      return false;
    }
    let name = this.current.name;
    if (this.hold === null) {
      this.hold = name;
      this._spawnNext();
    } else {
      const tmp = this.hold;
      this.hold = name;
      name = tmp;
      this._spawnPiece(name);
      this._fillQueue();
    }
    this.holdUsed = true;
    this.events.push(['hold']);
    return true;
  }

  // ---------- 锁定 / 消行 ----------
  _lock() {
    const c = this.current;
    if (c.name === 'BOMB') {
      this._explode();
      return;
    }
    this.awardBombs = true;
    this.events.push(['lock']);
    const cells = this.currentCells();
    for (let i = 0; i < cells.length; i++) {
      const px = cells[i][0];
      const py = cells[i][1];
      if (py >= 0 && py < ROWS && px >= 0 && px < COLS) {
        this.board[py][px] = PIECE_COLORS[c.name];
      }
    }
    const rows = [];
    for (let r = 0; r < ROWS; r++) {
      if (this.board[r].every((v) => v)) rows.push(r);
    }
    if (rows.length) {
      this.clearing = rows;
      this.clearTimer = CLEAR_DELAY;
    } else {
      this._finishLock();
    }
  }

  /** 爆炸后让悬空的方块落到底部。 */
  _applyGravity() {
    for (let x = 0; x < COLS; x++) {
      const col = [];
      for (let y = 0; y < ROWS; y++) if (this.board[y][x]) col.push(this.board[y][x]);
      const pad = ROWS - col.length;
      for (let y = 0; y < ROWS; y++) this.board[y][x] = y < pad ? 0 : col[y - pad];
    }
  }

  _explode() {
    const c = this.current;
    const bx = c.x;
    const by = c.y;
    let destroyed = 0;
    const y0 = Math.max(0, by - BOMB_RADIUS);
    const y1 = Math.min(ROWS, by + BOMB_RADIUS + 1);
    const x0 = Math.max(0, bx - BOMB_RADIUS);
    const x1 = Math.min(COLS, bx + BOMB_RADIUS + 1);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (this.board[y][x]) {
          this.board[y][x] = 0;
          destroyed += 1;
        }
      }
    }
    this.score += 20 * destroyed;
    this.explosion = { x: bx, y: by, timer: 0.5 };
    this.events.push(['bomb']);
    this._applyGravity();
    const rows = [];
    for (let r = 0; r < ROWS; r++) {
      if (this.board[r].every((v) => v)) rows.push(r);
    }
    this.awardBombs = false; // 爆炸引发的消行不再奖励炸弹
    if (rows.length) {
      this.clearing = rows;
      this.clearTimer = CLEAR_DELAY;
    } else {
      this._finishLock();
    }
  }

  _finishLock() {
    this.holdUsed = false;
    this._spawnNext();
  }

  _removeRows(rows) {
    const keep = [];
    for (let i = 0; i < this.board.length; i++) {
      if (rows.indexOf(i) === -1) keep.push(this.board[i]);
    }
    const empty = [];
    for (let i = 0; i < rows.length; i++) empty.push(new Array(COLS).fill(0));
    this.board = empty.concat(keep);
    const n = rows.length;
    const oldLevel = this.level;
    this.score += (SCORES[n] || 0) * this.level;
    this.lines += n;
    this.level = 1 + Math.floor(this.lines / 10);
    if (this.level > oldLevel) this.events.push(['levelup']);
    this.events.push(['clear', n]);
    if (this.awardBombs && n >= 4) this.bombs += 1;
  }

  dropInterval() {
    return Math.max(0.05, 0.8 * Math.pow(0.85, this.level - 1));
  }

  update(dt) {
    if (this.explosion) {
      this.explosion.timer -= dt;
      if (this.explosion.timer <= 0) this.explosion = null;
    }
    if (this.gameOver || !this.current) return;
    if (this.clearing.length) {
      this.clearTimer -= dt;
      if (this.clearTimer <= 0) {
        const rows = this.clearing;
        this.clearing = [];
        this._removeRows(rows);
        this._finishLock();
      }
      return;
    }
    const c = this.current;
    if (!this._collide(c.name, c.rot, c.x, c.y + 1)) {
      this.gravityTimer += dt;
      if (this.gravityTimer >= this.dropInterval()) {
        this.gravityTimer = 0.0;
        this.move(0, 1);
      }
      this.lockTimer = 0.0;
    } else {
      this.lockTimer += dt;
      if (this.lockTimer >= LOCK_DELAY) this._lock();
    }
  }
}

const TetrisLogic = {
  COLS,
  ROWS,
  BAG,
  LOCK_DELAY,
  CLEAR_DELAY,
  SCORES,
  PIECE_COLORS,
  BOMB_RADIUS,
  SHAPES,
  KICKS_JLSTZ,
  KICKS_I,
  Tetris,
};
// 浏览器里挂到 window，Node 测试里走 module.exports
if (typeof module !== 'undefined' && module.exports) module.exports = TetrisLogic;
if (typeof window !== 'undefined') window.TetrisLogic = TetrisLogic;
