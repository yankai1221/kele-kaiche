/* ============================================================
   可乐开车 Kele Driving —— 给小朋友的俯视角开车小游戏
   小车自动向前开，左右转弯捡星星，没有失败，只有快乐
   ============================================================ */
'use strict';

// ---------- 工具 ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const TAU = Math.PI * 2;

// ---------- 画布 ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ---------- 音效（WebAudio 合成，无需素材） ----------
const Sound = {
  ctx: null, muted: false,
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },
  tone(freq, dur, type, vol, slide) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    g.gain.setValueAtTime(vol || 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + dur);
  },
  star() { this.tone(880, 0.1, 'sine', 0.09, 500); this.tone(1320, 0.15, 'sine', 0.06, 300); },
  bump() { this.tone(120, 0.15, 'sawtooth', 0.08, -40); },
  horn() { this.tone(440, 0.22, 'square', 0.1); setTimeout(() => this.tone(554, 0.3, 'square', 0.1), 180); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => this.tone(f, 0.2, 'triangle', 0.09), i * 130)); },
};

// ---------- 存档 ----------
const SAVE_KEY = 'kele-kaiche-v1';
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s && typeof s === 'object') return s;
  } catch (e) { /* 坏存档忽略 */ }
  return null;
}
function writeSave() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ level: S.level, totalStars: S.totalStars }));
  } catch (e) { /* 忽略 */ }
}

// ---------- 游戏状态 ----------
const S = {
  mode: 'start',        // start | play | win
  level: 1,
  totalStars: 0,        // 累计捡到的星星
  stars: [],            // 本关星星
  got: 0, need: 10,
  trees: [], flowers: [], puddles: [],
  particles: [], texts: [], confetti: [],
  time: 0,
  worldW: 2000, worldH: 2000,
  camX: 0, camY: 0,
};
{
  const s = loadSave();
  if (s) { S.level = s.level || 1; S.totalStars = s.totalStars || 0; }
}

// ---------- 小车 ----------
const car = {
  x: 1000, y: 1000,
  angle: -Math.PI / 2,   // 朝上
  speed: 0,
  maxSpeed: 260,
  turnSpeed: 2.6,        // 转弯角速度（弧度/秒）
  w: 46, h: 78,
  color: '#ff5c5c',
  bump: 0,               // 撞树后的小抖动
  trail: [],             // 轮胎印
};

// ---------- 输入 ----------
const input = { left: false, right: false, boost: false };
window.addEventListener('keydown', e => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') input.left = true;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') input.right = true;
  if (e.code === 'ArrowUp' || e.code === 'KeyW') input.boost = true;
  if (e.code === 'Space') doHorn();
});
window.addEventListener('keyup', e => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') input.left = false;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') input.right = false;
  if (e.code === 'ArrowUp' || e.code === 'KeyW') input.boost = false;
});

// 触屏按钮：按住转弯
function bindHold(id, key) {
  const btn = document.getElementById(id);
  const on = e => { e.preventDefault(); input[key] = true; btn.classList.add('pressed'); Sound.ensure(); };
  const off = e => { e.preventDefault(); input[key] = false; btn.classList.remove('pressed'); };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointerleave', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('touchstart', on, { passive: false });
  btn.addEventListener('touchend', off);
}
bindHold('btn-left', 'left');
bindHold('btn-right', 'right');

function doHorn() {
  Sound.ensure();
  Sound.horn();
  floatText(car.x, car.y - 60, '📣 嘀嘀！', '#ffffff', 26);
  // 喇叭会把附近的小鸟吓飞（纯视觉彩蛋）
  for (const bird of birds) {
    if (Math.hypot(bird.x - car.x, bird.y - car.y) < 300) bird.fly = true;
  }
}
document.getElementById('btn-horn').addEventListener('pointerdown', e => { e.preventDefault(); doHorn(); });

// ---------- 小鸟彩蛋 ----------
let birds = [];
function makeBirds() {
  birds = [];
  for (let i = 0; i < 5; i++) {
    birds.push({
      x: rand(200, S.worldW - 200), y: rand(200, S.worldH - 200),
      fly: false, vy: 0, wing: rand(0, TAU),
      color: ['#5cc9ff', '#ff7eb3', '#ffd83d'][randInt(0, 2)],
    });
  }
}

// ---------- 关卡生成 ----------
function buildLevel(lv) {
  S.stars = []; S.trees = []; S.flowers = []; S.puddles = [];
  S.particles = []; S.texts = []; S.confetti = [];
  S.got = 0;
  S.need = Math.min(8 + lv * 2, 20);

  // 世界随关卡稍微变大
  S.worldW = S.worldH = 1800 + Math.min(lv * 100, 1200);

  car.x = S.worldW / 2; car.y = S.worldH / 2;
  car.angle = -Math.PI / 2;
  car.speed = 0;
  car.trail = [];

  // 树（障碍物，撞到只会轻轻弹开，不会失败）
  const treeCount = 14 + Math.min(lv * 2, 16);
  for (let i = 0; i < treeCount; i++) {
    let x, y, tries = 0;
    do {
      x = rand(120, S.worldW - 120);
      y = rand(120, S.worldH - 120);
      tries++;
    } while (Math.hypot(x - car.x, y - car.y) < 300 && tries < 20);
    S.trees.push({ x, y, r: rand(28, 42), shade: randInt(0, 2) });
  }

  // 星星：避开树
  for (let i = 0; i < S.need; i++) {
    let x, y, tries = 0, ok = false;
    while (!ok && tries < 40) {
      x = rand(140, S.worldW - 140);
      y = rand(140, S.worldH - 140);
      ok = Math.hypot(x - car.x, y - car.y) > 250 &&
        S.trees.every(t => Math.hypot(x - t.x, y - t.y) > t.r + 60);
      tries++;
    }
    S.stars.push({ x, y, t: rand(0, TAU), got: false });
  }

  // 花花草草（纯装饰）
  for (let i = 0; i < 60; i++) {
    S.flowers.push({
      x: rand(40, S.worldW - 40), y: rand(40, S.worldH - 40),
      kind: randInt(0, 3),
      color: ['#ff7eb3', '#ffd83d', '#ffffff', '#c98cff'][randInt(0, 3)],
    });
  }
  // 小水坑（开过去会溅水花，减速一点点）
  for (let i = 0; i < 4; i++) {
    S.puddles.push({ x: rand(200, S.worldW - 200), y: rand(200, S.worldH - 200), rx: rand(60, 100), ry: rand(40, 60) });
  }

  makeBirds();
  refreshHUD();
}

// ---------- 粒子 / 飘字 / 彩带 ----------
function spark(x, y, n, color) {
  for (let i = 0; i < n; i++) {
    S.particles.push({
      x, y, vx: rand(-200, 200), vy: rand(-260, 60),
      r: rand(2, 5), life: rand(0.3, 0.8), t: 0, color,
    });
  }
}
function floatText(x, y, str, color, size) {
  S.texts.push({ x, y, str, color, size: size || 20, t: 0, life: 1.3 });
}
function throwConfetti() {
  const colors = ['#ff5c5c', '#ffd83d', '#5ec26a', '#5cc9ff', '#c98cff', '#ff7eb3'];
  for (let i = 0; i < 90; i++) {
    S.confetti.push({
      sx: rand(0, W), sy: rand(-H * 0.4, 0),   // 屏幕坐标
      vx: rand(-60, 60), vy: rand(120, 320),
      w: rand(6, 12), h: rand(4, 8),
      rot: rand(0, TAU), rotSpd: rand(-6, 6),
      color: colors[randInt(0, colors.length - 1)],
    });
  }
}

// ---------- UI ----------
const $ = id => document.getElementById(id);
const ui = {
  level: $('level-num'), star: $('star-num'), starTotal: $('star-total'),
  total: $('total-star'),
  start: $('screen-start'), win: $('screen-win'), winInfo: $('win-info'),
};
function refreshHUD() {
  ui.level.textContent = S.level;
  ui.star.textContent = S.got;
  ui.starTotal.textContent = S.need;
  ui.total.textContent = S.totalStars;
}

$('btn-start').addEventListener('click', () => {
  Sound.ensure();
  ui.start.classList.remove('show');
  S.mode = 'play';
});
$('btn-next').addEventListener('click', () => {
  Sound.ensure();
  S.level++;
  writeSave();
  buildLevel(S.level);
  ui.win.classList.remove('show');
  S.mode = 'play';
});
$('btn-mute').addEventListener('click', e => {
  Sound.ensure();
  Sound.muted = !Sound.muted;
  e.target.textContent = Sound.muted ? '🔇' : '🔊';
});

function levelClear() {
  S.mode = 'win';
  throwConfetti();
  Sound.win();
  ui.winInfo.innerHTML = '第 ' + S.level + ' 关的星星全部捡到啦！<br>🌟 一共收集了 ' + S.totalStars + ' 颗星星';
  ui.win.classList.add('show');
  writeSave();
}

// ---------- 更新 ----------
function update(dt) {
  S.time += dt;
  updateFx(dt);
  if (S.mode !== 'play') return;

  // --- 小车驾驶：自动前进 + 左右转弯 ---
  const targetSpeed = car.maxSpeed * (input.boost ? 1.45 : 1);
  car.speed += (targetSpeed - car.speed) * clamp(dt * 2, 0, 1);

  let steer = 0;
  if (input.left) steer -= 1;
  if (input.right) steer += 1;
  // 速度越快转弯半径越大一点点，有开车的感觉但不难开
  car.angle += steer * car.turnSpeed * dt * (0.75 + 0.25 * (1 - car.speed / (car.maxSpeed * 1.45)));

  const vx = Math.cos(car.angle) * car.speed;
  const vy = Math.sin(car.angle) * car.speed;
  let nx = car.x + vx * dt;
  let ny = car.y + vy * dt;

  // 水坑减速 + 水花
  let inPuddle = false;
  for (const p of S.puddles) {
    const dx = (nx - p.x) / p.rx, dy = (ny - p.y) / p.ry;
    if (dx * dx + dy * dy < 1) {
      inPuddle = true;
      if (Math.random() < dt * 20) spark(nx, ny + 20, 2, '#9fd8ff');
    }
  }
  if (inPuddle) { nx = car.x + vx * dt * 0.6; ny = car.y + vy * dt * 0.6; }

  // 撞树：轻轻弹开 + 掉叶子，不算失败
  for (const t of S.trees) {
    const d = Math.hypot(nx - t.x, ny - t.y);
    const minD = t.r + 30;
    if (d < minD && d > 0.01) {
      const push = (minD - d);
      nx += (nx - t.x) / d * push;
      ny += (ny - t.y) / d * push;
      if (car.bump <= 0) {
        Sound.bump();
        spark(t.x, t.y - t.r, 6, '#5ea84e');
        car.bump = 0.4;
        car.speed *= 0.35;
      }
    }
  }
  if (car.bump > 0) car.bump -= dt;

  // 世界边界（花篱笆）
  nx = clamp(nx, 60, S.worldW - 60);
  ny = clamp(ny, 60, S.worldH - 60);
  car.x = nx; car.y = ny;

  // 轮胎印
  if (Math.abs(car.speed) > 40) {
    car.trail.push({ x: car.x, y: car.y, a: car.angle, t: 0 });
    if (car.trail.length > 90) car.trail.shift();
  }
  for (const tr of car.trail) tr.t += dt;

  // --- 捡星星 ---
  for (const st of S.stars) {
    if (st.got) continue;
    st.t += dt;
    if (Math.hypot(st.x - car.x, st.y - car.y) < 60) {
      st.got = true;
      S.got++;
      S.totalStars++;
      Sound.star();
      spark(st.x, st.y, 12, '#ffd83d');
      floatText(st.x, st.y - 30, '⭐ +1', '#ffd83d', 26);
      refreshHUD();
      if (S.got >= S.need) { levelClear(); return; }
    }
  }

  // --- 小鸟 ---
  for (const b of birds) {
    b.wing += dt * (b.fly ? 18 : 6);
    if (b.fly) {
      b.vy -= 300 * dt;
      b.y += b.vy * dt;
      if (b.y < -100) { b.fly = false; b.vy = 0; b.y = rand(200, S.worldH - 200); b.x = rand(200, S.worldW - 200); }
    } else if (Math.hypot(b.x - car.x, b.y - car.y) < 160) {
      b.fly = true; // 车开近了自己飞走
    }
  }

  // --- 摄像机跟随 ---
  S.camX += (car.x - W / 2 - S.camX) * clamp(dt * 5, 0, 1);
  S.camY += (car.y - H / 2 - S.camY) * clamp(dt * 5, 0, 1);
  S.camX = clamp(S.camX, 0, Math.max(0, S.worldW - W));
  S.camY = clamp(S.camY, 0, Math.max(0, S.worldH - H));
}

function updateFx(dt) {
  for (let i = S.particles.length - 1; i >= 0; i--) {
    const p = S.particles[i];
    p.t += dt;
    if (p.t > p.life) { S.particles.splice(i, 1); continue; }
    p.vy += 500 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
  for (let i = S.texts.length - 1; i >= 0; i--) {
    const t = S.texts[i];
    t.t += dt;
    if (t.t > t.life) S.texts.splice(i, 1);
  }
  for (let i = S.confetti.length - 1; i >= 0; i--) {
    const c = S.confetti[i];
    c.sx += c.vx * dt + Math.sin(S.time * 4 + i) * 40 * dt;
    c.sy += c.vy * dt;
    c.rot += c.rotSpd * dt;
    if (c.sy > H + 20) S.confetti.splice(i, 1);
  }
}

// ---------- 绘制 ----------
function drawWorld() {
  // 草地底色 + 格子花纹
  ctx.fillStyle = '#7ec850';
  ctx.fillRect(0, 0, W, H);
  const grid = 160;
  ctx.fillStyle = '#77bf4a';
  const x0 = Math.floor(S.camX / grid) * grid, y0 = Math.floor(S.camY / grid) * grid;
  for (let gx = x0; gx < S.camX + W + grid; gx += grid) {
    for (let gy = y0; gy < S.camY + H + grid; gy += grid) {
      if (((gx + gy) / grid) % 2 === 0) ctx.fillRect(gx - S.camX, gy - S.camY, grid, grid);
    }
  }

  // 世界边界花篱笆
  ctx.strokeStyle = '#e2571d';
  ctx.lineWidth = 10;
  ctx.setLineDash([26, 16]);
  ctx.strokeRect(30 - S.camX, 30 - S.camY, S.worldW - 60, S.worldH - 60);
  ctx.setLineDash([]);

  // 水坑
  for (const p of S.puddles) {
    ctx.fillStyle = '#8fd0f5';
    ctx.beginPath();
    ctx.ellipse(p.x - S.camX, p.y - S.camY, p.rx, p.ry, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#b8e4ff';
    ctx.beginPath();
    ctx.ellipse(p.x - S.camX - p.rx * 0.2, p.y - S.camY - p.ry * 0.2, p.rx * 0.5, p.ry * 0.4, 0, 0, TAU);
    ctx.fill();
  }

  // 花草
  for (const f of S.flowers) {
    const x = f.x - S.camX, y = f.y - S.camY;
    if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
    if (f.kind === 3) {
      // 小草
      ctx.strokeStyle = '#4d9b33'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x - 4, y - 9);
      ctx.moveTo(x, y); ctx.lineTo(x + 1, y - 11);
      ctx.moveTo(x, y); ctx.lineTo(x + 5, y - 8);
      ctx.stroke();
    } else {
      ctx.fillStyle = f.color;
      for (let i = 0; i < 5; i++) {
        const a = i * TAU / 5 + f.kind;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * 5, y + Math.sin(a) * 5, 4, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = '#ffe97a';
      ctx.beginPath(); ctx.arc(x, y, 3.5, 0, TAU); ctx.fill();
    }
  }

  // 轮胎印
  ctx.strokeStyle = '#00000018';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  for (const tr of car.trail) {
    if (tr.t > 2) continue;
    const x = tr.x - S.camX, y = tr.y - S.camY;
    const px = Math.cos(tr.a + Math.PI / 2) * 14, py = Math.sin(tr.a + Math.PI / 2) * 14;
    ctx.globalAlpha = 1 - tr.t / 2;
    ctx.beginPath();
    ctx.moveTo(x - px, y - py); ctx.lineTo(x - px * 0.7, y - py * 0.7);
    ctx.moveTo(x + px * 0.7, y + py * 0.7); ctx.lineTo(x + px, y + py);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawStars() {
  for (const st of S.stars) {
    if (st.got) continue;
    const x = st.x - S.camX, y = st.y - S.camY;
    if (x < -60 || x > W + 60 || y < -60 || y > H + 60) continue;
    const bob = Math.sin(st.t * 3) * 6;
    const r = 22 + Math.sin(st.t * 3 + 1) * 2;
    // 光晕
    ctx.fillStyle = '#ffd83d33';
    ctx.beginPath(); ctx.arc(x, y + bob, r * 1.8, 0, TAU); ctx.fill();
    // 五角星
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.rotate(Math.sin(st.t * 2) * 0.2);
    ctx.fillStyle = '#ffd83d';
    ctx.strokeStyle = '#e8a020';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a1 = -Math.PI / 2 + i * TAU / 5;
      const a2 = a1 + TAU / 10;
      ctx.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
      ctx.lineTo(Math.cos(a2) * r * 0.45, Math.sin(a2) * r * 0.45);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 星星的小眼睛
    ctx.fillStyle = '#7a5200';
    ctx.beginPath(); ctx.arc(-5, -1, 2.2, 0, TAU); ctx.arc(5, -1, 2.2, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#7a5200'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 4, 4, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
    ctx.restore();
  }
}

function drawTrees() {
  // 按 y 排序让下面的树盖住上面的（伪深度）
  const sorted = [...S.trees].sort((a, b) => a.y - b.y);
  for (const t of sorted) {
    const x = t.x - S.camX, y = t.y - S.camY;
    if (x < -80 || x > W + 80 || y < -80 || y > H + 80) continue;
    // 影子
    ctx.fillStyle = '#00000022';
    ctx.beginPath(); ctx.ellipse(x, y + t.r * 0.5, t.r * 0.9, t.r * 0.35, 0, 0, TAU); ctx.fill();
    // 树干
    ctx.fillStyle = '#8a5a3a';
    ctx.beginPath(); ctx.roundRect(x - 7, y - 10, 14, t.r * 0.7, 5); ctx.fill();
    // 树冠（三层圆）
    const greens = [['#5ea84e', '#4d9b33'], ['#6cbf58', '#54a842'], ['#4f9e40', '#3f8a30']][t.shade];
    ctx.fillStyle = greens[1];
    ctx.beginPath(); ctx.arc(x, y - t.r * 0.6, t.r, 0, TAU); ctx.fill();
    ctx.fillStyle = greens[0];
    ctx.beginPath(); ctx.arc(x - t.r * 0.3, y - t.r * 0.8, t.r * 0.62, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff33';
    ctx.beginPath(); ctx.arc(x - t.r * 0.35, y - t.r * 0.95, t.r * 0.3, 0, TAU); ctx.fill();
  }
}

function drawBirds() {
  for (const b of birds) {
    const x = b.x - S.camX, y = b.y - S.camY;
    if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue;
    const flap = Math.sin(b.wing) * (b.fly ? 8 : 3);
    ctx.fillStyle = b.color;
    ctx.beginPath(); ctx.ellipse(x, y, 11, 8, 0, 0, TAU); ctx.fill();
    // 翅膀
    ctx.beginPath();
    ctx.moveTo(x - 2, y);
    ctx.quadraticCurveTo(x - 14, y - 10 - flap, x - 20, y - 2 - flap);
    ctx.quadraticCurveTo(x - 12, y + 4, x - 2, y + 2);
    ctx.fill();
    // 眼睛和嘴
    ctx.fillStyle = '#233';
    ctx.beginPath(); ctx.arc(x + 5, y - 2, 1.8, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f28118';
    ctx.beginPath();
    ctx.moveTo(x + 10, y - 1); ctx.lineTo(x + 16, y + 1); ctx.lineTo(x + 10, y + 3);
    ctx.closePath(); ctx.fill();
  }
}

function drawCar() {
  const x = car.x - S.camX, y = car.y - S.camY;
  ctx.save();
  ctx.translate(x, y);
  if (car.bump > 0) ctx.translate(rand(-2, 2), rand(-2, 2));
  ctx.rotate(car.angle + Math.PI / 2); // 车头朝 angle 方向

  const w = car.w, h = car.h;

  // 影子
  ctx.fillStyle = '#00000025';
  ctx.beginPath(); ctx.ellipse(3, 5, w * 0.62, h * 0.55, 0, 0, TAU); ctx.fill();

  // 轮子
  ctx.fillStyle = '#2b3a4a';
  for (const [wx, wy] of [[-w / 2 - 3, -h * 0.3], [w / 2 + 3, -h * 0.3], [-w / 2 - 3, h * 0.3], [w / 2 + 3, h * 0.3]]) {
    ctx.beginPath(); ctx.roundRect(wx - 5, wy - 11, 10, 22, 4); ctx.fill();
  }

  // 车身
  const body = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  body.addColorStop(0, '#ff7a7a');
  body.addColorStop(0.5, car.color);
  body.addColorStop(1, '#d63c3c');
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 16); ctx.fill();

  // 车头装饰条
  ctx.fillStyle = '#ffffff88';
  ctx.beginPath(); ctx.roundRect(-w / 2 + 6, -h / 2 + 4, w - 12, 8, 4); ctx.fill();

  // 挡风玻璃 + 司机（小熊）
  ctx.fillStyle = '#bfe8ff';
  ctx.beginPath(); ctx.roundRect(-w / 2 + 6, -h * 0.22, w - 12, h * 0.3, 8); ctx.fill();
  // 小熊脸
  ctx.fillStyle = '#c99155';
  ctx.beginPath(); ctx.arc(0, -h * 0.05, 9, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(-8, -h * 0.05 - 7, 4, 0, TAU); ctx.arc(8, -h * 0.05 - 7, 4, 0, TAU); ctx.fill();
  ctx.fillStyle = '#233';
  ctx.beginPath(); ctx.arc(-3, -h * 0.05 - 1, 1.5, 0, TAU); ctx.arc(3, -h * 0.05 - 1, 1.5, 0, TAU); ctx.fill();

  // 车尾
  ctx.fillStyle = '#a82a2a';
  ctx.beginPath(); ctx.roundRect(-w / 2 + 6, h / 2 - 12, w - 12, 8, 4); ctx.fill();

  // 车灯
  ctx.fillStyle = '#ffe97a';
  ctx.beginPath(); ctx.arc(-w / 2 + 9, -h / 2 + 7, 4, 0, TAU); ctx.arc(w / 2 - 9, -h / 2 + 7, 4, 0, TAU); ctx.fill();

  ctx.restore();

  // 加速时车尾的小风线
  if (input.boost && S.mode === 'play') {
    ctx.strokeStyle = '#ffffff66';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    const bx = x - Math.cos(car.angle) * 55, by = y - Math.sin(car.angle) * 55;
    for (let i = -1; i <= 1; i++) {
      const px = Math.cos(car.angle + Math.PI / 2) * i * 14;
      const py = Math.sin(car.angle + Math.PI / 2) * i * 14;
      ctx.beginPath();
      ctx.moveTo(bx + px, by + py);
      ctx.lineTo(bx + px - Math.cos(car.angle) * rand(12, 24), by + py - Math.sin(car.angle) * rand(12, 24));
      ctx.stroke();
    }
  }
}

function drawFx() {
  for (const p of S.particles) {
    ctx.globalAlpha = 1 - p.t / p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x - S.camX, p.y - S.camY, p.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (const t of S.texts) {
    const k = t.t / t.life;
    ctx.globalAlpha = 1 - k;
    ctx.font = '900 ' + t.size + 'px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#00000066'; ctx.lineWidth = 4;
    ctx.strokeText(t.str, t.x - S.camX, t.y - S.camY - k * 40);
    ctx.fillStyle = t.color;
    ctx.fillText(t.str, t.x - S.camX, t.y - S.camY - k * 40);
  }
  ctx.globalAlpha = 1;

  // 彩带用屏幕坐标
  for (const c of S.confetti) {
    ctx.save();
    ctx.translate(c.sx, c.sy);
    ctx.rotate(c.rot);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
    ctx.restore();
  }
}

// 屏幕边缘的星星指示箭头：告诉小朋友最近的星星在哪
function drawStarArrow() {
  if (S.mode !== 'play') return;
  let nearest = null, nd = Infinity;
  for (const st of S.stars) {
    if (st.got) continue;
    const d = Math.hypot(st.x - car.x, st.y - car.y);
    if (d < nd) { nd = d; nearest = st; }
  }
  if (!nearest) return;
  const sx = nearest.x - S.camX, sy = nearest.y - S.camY;
  if (sx > 0 && sx < W && sy > 0 && sy < H) return; // 星星在屏幕里就不用箭头

  const cx = W / 2, cy = H / 2;
  const a = Math.atan2(sy - cy, sx - cx);
  const edge = 60;
  const ex = clamp(cx + Math.cos(a) * 10000, edge, W - edge);
  const ey = clamp(cy + Math.sin(a) * 10000, edge + 50, H - edge - 60);

  ctx.save();
  ctx.translate(ex, ey);
  const pulse = 1 + Math.sin(S.time * 5) * 0.12;
  ctx.scale(pulse, pulse);
  ctx.rotate(a);
  ctx.fillStyle = '#ffd83d';
  ctx.strokeStyle = '#b8860b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(18, 0); ctx.lineTo(-8, -12); ctx.lineTo(-2, 0); ctx.lineTo(-8, 12);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

function draw() {
  drawWorld();
  drawStars();
  drawBirds();
  drawCar();
  drawTrees();   // 树最后画，车可以从树后面开过（伪深度）
  drawFx();
  drawStarArrow();
}

// ---------- 主循环 ----------
let lastT = performance.now();
function loop(now) {
  const dt = Math.min(0.033, (now - lastT) / 1000);
  lastT = now;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}
buildLevel(S.level);
S.camX = clamp(car.x - W / 2, 0, Math.max(0, S.worldW - W));
S.camY = clamp(car.y - H / 2, 0, Math.max(0, S.worldH - H));
requestAnimationFrame(loop);
