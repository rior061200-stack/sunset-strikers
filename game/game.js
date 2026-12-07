// Sunset Strikers — an original 5-a-side soccer game.
// Top-down canvas game, plain JS, no libraries, no network requests, no external assets.
// You are Ember FC (orange, attacking right). First to the final whistle wins:
// 2-minute match; a draw at full time goes to golden goal — next goal wins.
// Controls: WASD / arrows to move, Space to shoot (hold to charge), X or click to pass,
// Shift to sprint, P pause, M mute, R restart, Enter/click to start.
//
// Deterministic screenshot scenes (?shot=start|play|goal|end) render fixed states
// of the real game code, so the screenshots are true renders of this file.
'use strict';

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const statusEl = document.getElementById('status');

const W = 960, H = 640;
const SB_H = 52;                       // scoreboard strip height
const PITCH = { x: 36, y: SB_H + 16, w: W - 72, h: H - SB_H - 32 }; // 888 x 556
const GOAL_W = 96;                     // goal mouth height
const MATCH_LEN = 120;                 // seconds
const PLAYER_R = 13, BALL_R = 7;

const HOME = { name: 'Ember FC', short: 'EMB', color: '#ff7a1a', dark: '#c85a00', kit: '#ff9d45' };
const AWAY = { name: 'Tide FC', short: 'TID', color: '#1e90ff', dark: '#0d5cb8', kit: '#5cb3ff' };

// ---------- helpers ----------
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);

// ---------- audio (all synthesized WebAudio, no files) ----------
let AC = null, muted = false;
function audio() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
  if (AC && AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(freq, dur, type, vol, slideTo) {
  if (muted) return; const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, ac.currentTime);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
  g.gain.setValueAtTime(vol || 0.15, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
  o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + dur);
}
function noiseBurst(dur, vol, low) {
  if (muted) return; const ac = audio(); if (!ac) return;
  const len = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource(); src.buffer = buf;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = low || 1200;
  const g = ac.createGain(); g.gain.value = vol || 0.2;
  src.connect(f).connect(g).connect(ac.destination); src.start();
}
const sfx = {
  kick(p) { tone(160, 0.09, 'triangle', 0.22, 70); noiseBurst(0.05, 0.10, 900); },
  whistle(n) { for (let i = 0; i < (n || 1); i++) setTimeout(() => tone(2350, 0.28, 'square', 0.06), i * 340); },
  goal() { tone(523, 0.12, 'sine', 0.18); setTimeout(() => tone(659, 0.12, 'sine', 0.18), 110);
           setTimeout(() => tone(784, 0.3, 'sine', 0.2), 220); noiseBurst(0.9, 0.16, 2400); },
  click() { tone(660, 0.05, 'sine', 0.08); },
  bounce() { tone(110, 0.06, 'triangle', 0.12, 60); },
};

// ---------- game state ----------
function formation(team, attackingRight) {
  // 5 players: GK + 2 defenders + 2 forwards, in pitch coordinates.
  const x0 = PITCH.x, x1 = PITCH.x + PITCH.w;
  const cy = PITCH.y + PITCH.h / 2;
  const gx = attackingRight ? x0 + 26 : x1 - 26;
  const dx = attackingRight ? x0 + PITCH.w * 0.28 : x1 - PITCH.w * 0.28;
  const fx = attackingRight ? x0 + PITCH.w * 0.52 : x1 - PITCH.w * 0.52;
  return [
    { role: 'GK', x: gx, y: cy, hx: gx, hy: cy },
    { role: 'DF', x: dx, y: PITCH.y + PITCH.h * 0.30, hx: dx, hy: PITCH.y + PITCH.h * 0.30 },
    { role: 'DF', x: dx, y: PITCH.y + PITCH.h * 0.70, hx: dx, hy: PITCH.y + PITCH.h * 0.70 },
    { role: 'FW', x: fx, y: PITCH.y + PITCH.h * 0.32, hx: fx, hy: PITCH.y + PITCH.h * 0.32 },
    { role: 'FW', x: fx, y: PITCH.y + PITCH.h * 0.68, hx: fx, hy: PITCH.y + PITCH.h * 0.68 },
  ].map((p, i) => ({
    ...p, team, num: i + 1, vx: 0, vy: 0, fx: attackingRight ? 1 : -1, fy: 0,
    speed: p.role === 'GK' ? 2.5 : 2.7, hasBall: false, cool: 0, dive: 0, tired: 0,
  }));
}

const G = {
  phase: 'title',           // title | play | goal | end
  score: [0, 0],
  clock: MATCH_LEN,         // seconds left
  golden: false,
  players: [],
  ball: { x: 0, y: 0, vx: 0, vy: 0, z: 0, vz: 0, owner: null },
  controlled: 3,            // index into home players
  banner: '', bannerT: 0,
  confetti: [],
  kickoffTeam: 0,           // who kicks off next
  goalScorer: null,
  shot: null,               // ?shot= scene, if any
  charge: 0, charging: false,
  shake: 0, t: 0,
  msg: '',
};

function resetPositions(kickoffTeam) {
  G.players = [...formation(0, true), ...formation(1, false)];
  G.ball = { x: PITCH.x + PITCH.w / 2, y: PITCH.y + PITCH.h / 2, vx: 0, vy: 0, z: 0, vz: 0, owner: null };
  const taker = G.players[kickoffTeam === 0 ? 3 : 8];
  taker.x = PITCH.x + PITCH.w / 2 + (kickoffTeam === 0 ? -22 : 22);
  taker.y = PITCH.y + PITCH.h / 2;
  G.ball.owner = taker;
  G.controlled = kickoffTeam === 0 ? 3 : 8;
  G.confetti = [];
  G.safeT = 90; // no tackles right after kickoff, so a goal cannot follow instantly
}

function startMatch() {
  G.score = [0, 0]; G.clock = MATCH_LEN; G.golden = false;
  G.kickoffTeam = 0; resetPositions(0);
  G.phase = 'play'; G.banner = 'KICK OFF'; G.bannerT = 90;
  sfx.whistle(1); setStatus('Match started. Ember FC versus Tide FC.');
}
function fullTime() {
  G.phase = 'end'; G.banner = '';
  sfx.whistle(3);
  const [h, a] = G.score;
  G.msg = h > a ? 'EMBER FC WIN!' : a > h ? 'TIDE FC WIN!' : 'IT\'S A DRAW!';
  setStatus('Full time. ' + G.msg + ' ' + h + ' - ' + a);
}
function setStatus(s) { statusEl.textContent = s; }

// ---------- input ----------
const keys = {};
let mouse = { x: 0, y: 0, down: false };
addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  if (e.key === ' ') G.charging = G.phase === 'play';
  if (e.key.toLowerCase() === 'p' && (G.phase === 'play')) { G.phase = 'pause'; setStatus('Paused.'); }
  else if (e.key.toLowerCase() === 'p' && G.phase === 'pause') { G.phase = 'play'; }
  if (e.key.toLowerCase() === 'm') { muted = !muted; }
  if (e.key.toLowerCase() === 'r' && (G.phase === 'play' || G.phase === 'pause' || G.phase === 'end')) startMatch();
  if ((e.key === 'Enter' || e.key === ' ') && (G.phase === 'title' || G.phase === 'end')) startMatch();
});
addEventListener('keyup', e => {
  keys[e.key.toLowerCase()] = false;
  if (e.key === ' ' && G.charging) { G.charging = false; shoot(G.charge); G.charge = 0; }
});
cv.addEventListener('mousemove', e => { const r = cv.getBoundingClientRect(); mouse.x = (e.clientX - r.left) * W / r.width; mouse.y = (e.clientY - r.top) * H / r.height; });
cv.addEventListener('mousedown', e => {
  audio();
  if (G.phase === 'title' || G.phase === 'end') { startMatch(); return; }
  if (G.phase === 'play') passBall();
});

// ---------- actions ----------
function homePlayers() { return G.players.slice(0, 5); }
function awayPlayers() { return G.players.slice(5, 10); }
function ballOwner() { return G.ball.owner; }

function shoot(power) {
  const p = G.players[G.controlled];
  if (!p || G.ball.owner !== p) return;
  const goalY = PITCH.y + PITCH.h / 2;
  // Aim at the far goal, spread by charge: a full charge is powerful but less accurate.
  const spread = (1 - power) * 10 + power * 34;
  const ty = clamp(goalY + rand(-spread, spread), PITCH.y + PITCH.h / 2 - GOAL_W / 2 + 6, PITCH.y + PITCH.h / 2 + GOAL_W / 2 - 6);
  const tx = PITCH.x + PITCH.w;
  const d = dist(p.x, p.y, tx, ty), sp = 9 + power * 9;
  G.ball.vx = (tx - p.x) / d * sp; G.ball.vy = (ty - p.y) / d * sp;
  G.ball.vz = 2.2 + power * 2.4; G.ball.owner = null; p.cool = 18;
  sfx.kick(); G.shake = 3;
}
function passBall() {
  const p = G.players[G.controlled];
  if (!p || G.ball.owner !== p) return;
  // Best teammate: ahead toward the opponent goal and open.
  let best = null, bestScore = -1;
  for (const t of homePlayers()) {
    if (t === p) continue;
    const ahead = (t.x - p.x);                 // attacking right
    const d = dist(p.x, p.y, t.x, t.y);
    const score = ahead * 1.4 - d * 0.4 + (t.role === 'FW' ? 40 : 0);
    if (score > bestScore) { bestScore = score; best = t; }
  }
  if (!best) return;
  const d = dist(p.x, p.y, best.x, best.y), sp = clamp(d / 9, 5, 11);
  G.ball.vx = (best.x - p.x) / d * sp; G.ball.vy = (best.y - p.y) / d * sp;
  G.ball.vz = 1.2; G.ball.owner = null; p.cool = 12; p.passTarget = best;
  sfx.kick();
}
function aiShoot(p) {
  // Opponent shoot: aim at the home goal with some error.
  const goalY = PITCH.y + PITCH.h / 2;
  const ty = clamp(goalY + rand(-42, 42), PITCH.y + PITCH.h / 2 - GOAL_W / 2 + 8, PITCH.y + PITCH.h / 2 + GOAL_W / 2 - 8);
  const tx = PITCH.x;
  const d = dist(p.x, p.y, tx, ty), sp = rand(8, 13);
  G.ball.vx = (tx - p.x) / d * sp; G.ball.vy = (ty - p.y) / d * sp;
  G.ball.vz = rand(1.5, 3.5); G.ball.owner = null; p.cool = 22;
  sfx.kick();
}
function aiPass(p) {
  const mates = awayPlayers().filter(t => t !== p);
  let best = mates[0], bestScore = -1;
  for (const t of mates) {
    const ahead = (p.x - t.x);
    const d = dist(p.x, p.y, t.x, t.y);
    const score = ahead * 1.4 - d * 0.4 + (t.role === 'FW' ? 40 : 0);
    if (score > bestScore) { bestScore = score; best = t; }
  }
  const d = dist(p.x, p.y, best.x, best.y), sp = clamp(d / 9, 5, 11);
  G.ball.vx = (best.x - p.x) / d * sp; G.ball.vy = (best.y - p.y) / d * sp;
  G.ball.vz = 1.2; G.ball.owner = null; p.cool = 14; p.passTarget = best;
  sfx.kick();
}

// ---------- AI ----------
function steer(p, tx, ty, sp) {
  const d = dist(p.x, p.y, tx, ty);
  if (d < 2) { p.vx *= 0.8; p.vy *= 0.8; return; }
  const s = Math.min(sp, d * 0.12);
  p.vx = (tx - p.x) / d * s; p.vy = (ty - p.y) / d * s;
  p.fx = p.vx; p.fy = p.vy;
}
function homeSpot(p, ball) {
  // Teammates hold a shifted formation: push up when we attack.
  const shift = clamp((ball.x - (PITCH.x + PITCH.w / 2)) * 0.25, -70, 70);
  return { x: clamp(p.hx + shift, PITCH.x + 20, PITCH.x + PITCH.w - 20), y: p.hy + (ball.y - (PITCH.y + PITCH.h / 2)) * 0.12 };
}
function awaySpot(p, ball) {
  const shift = clamp((ball.x - (PITCH.x + PITCH.w / 2)) * 0.25, -70, 70);
  return { x: clamp(p.hx + shift, PITCH.x + 20, PITCH.x + PITCH.w - 20), y: p.hy + (ball.y - (PITCH.y + PITCH.h / 2)) * 0.12 };
}
function updateAI(dt) {
  const b = G.ball;
  const owner = b.owner;
  // --- goalkeepers track the ball along their line and rush loose balls close by ---
  for (const gk of [G.players[0], G.players[5]]) {
    const ownGoalX = gk.team === 0 ? PITCH.x + 14 : PITCH.x + PITCH.w - 14;
    const cy = PITCH.y + PITCH.h / 2;
    if (!owner && dist(b.x, b.y, ownGoalX, cy) < 150) { steer(gk, b.x, b.y, 3.1); }
    else { steer(gk, ownGoalX, clamp(b.y, cy - 70, cy + 70), 2.2); }
    if (gk.dive > 0) gk.dive--;
  }
  // --- outfield AI ---
  for (const p of G.players) {
    if (p.role === 'GK') continue;
    p.cool = Math.max(0, p.cool - 1);
    const isHome = p.team === 0;
    const controlled = isHome && G.players.indexOf(p) === G.controlled && G.phase === 'play';
    if (controlled) continue; // human drives this one
    const mates = isHome ? homePlayers() : awayPlayers();
    const foes = isHome ? awayPlayers() : homePlayers();
    const nearestMate = mates.filter(m => m.role !== 'GK')
      .sort((a, c) => dist(a.x, a.y, b.x, b.y) - dist(c.x, c.y, b.x, b.y))[0];
    if (owner === p) {
      // Dribbling with the ball: push toward the opponent goal, avoid the nearest foe.
      const gx = isHome ? PITCH.x + PITCH.w : PITCH.x, gy = PITCH.y + PITCH.h / 2;
      let tx = gx, ty = gy;
      const foe = foes.sort((a, c) => dist(a.x, a.y, p.x, p.y) - dist(c.x, c.y, p.x, p.y))[0];
      if (foe && dist(foe.x, foe.y, p.x, p.y) < 70) { ty += (p.y < foe.y ? -60 : 60); }
      steer(p, tx, ty, p.speed * 0.92);
      const goalD = dist(p.x, p.y, gx, gy);
      if (!isHome && goalD < 210 && p.cool === 0 && Math.random() < 0.05) aiShoot(p);
      else if (!isHome && p.cool === 0 && Math.random() < 0.012 && goalD > 320) aiPass(p);
    } else if (!owner) {
      // Loose ball: nearest mate chases, others take spots.
      if (p === nearestMate) steer(p, b.x, b.y, p.speed * 1.05);
      else { const s = isHome ? homeSpot(p, b) : awaySpot(p, b); steer(p, s.x, s.y, p.speed * 0.8); }
    } else if (owner.team === p.team) {
      // Teammate has it: make a run ahead.
      const s = isHome ? homeSpot(p, b) : awaySpot(p, b);
      steer(p, s.x + (isHome ? 40 : -40), s.y, p.speed * 0.85);
    } else {
      // Opponent has it: nearest presses, second cuts the passing lane, rest hold.
      const pressers = mates.filter(m => m.role !== 'GK')
        .sort((a, c) => dist(a.x, a.y, owner.x, owner.y) - dist(c.x, c.y, owner.x, owner.y));
      if (p === pressers[0]) steer(p, owner.x, owner.y, p.speed * 1.08);
      else if (p === pressers[1]) steer(p, (owner.x + (isHome ? PITCH.x + PITCH.w : PITCH.x)) / 2, (owner.y + PITCH.y + PITCH.h / 2) / 2, p.speed * 0.9);
      else { const s = isHome ? homeSpot(p, b) : awaySpot(p, b); steer(p, s.x, s.y, p.speed * 0.8); }
    }
  }
  // Human-controlled player auto-switches to the home player nearest the ball when we lose it.
  if (!owner || owner.team !== 0) {
    const cands = homePlayers().filter(p => p.role !== 'GK');
    const near = cands.sort((a, c) => dist(a.x, a.y, b.x, b.y) - dist(c.x, c.y, b.x, b.y))[0];
    if (near) G.controlled = G.players.indexOf(near);
  }
}

// ---------- physics & goals ----------
function updateBall(dt) {
  const b = G.ball;
  if (b.owner) {
    const o = b.owner;
    const d = Math.hypot(o.fx, o.fy) || 1;
    b.x = o.x + (o.fx / d) * 18; b.y = o.y + (o.fy / d) * 18;
    b.vx = 0; b.vy = 0; b.z = 0; b.vz = 0;
    return;
  }
  b.x += b.vx; b.y += b.vy;
  b.vx *= 0.982; b.vy *= 0.982;
  if (Math.abs(b.vx) < 0.05) b.vx = 0;
  if (Math.abs(b.vy) < 0.05) b.vy = 0;
  if (b.z > 0 || b.vz > 0) { b.z += b.vz; b.vz -= 0.35; if (b.z <= 0) { b.z = 0; b.vz = 0; } }
  const cy = PITCH.y + PITCH.h / 2;
  const inMouth = Math.abs(b.y - cy) < GOAL_W / 2;
  // Side walls (no bounce inside the goal mouths).
  if (b.x - BALL_R < PITCH.x && !inMouth) { b.x = PITCH.x + BALL_R; b.vx = Math.abs(b.vx) * 0.55; sfx.bounce(); }
  if (b.x + BALL_R > PITCH.x + PITCH.w && !inMouth) { b.x = PITCH.x + PITCH.w - BALL_R; b.vx = -Math.abs(b.vx) * 0.55; sfx.bounce(); }
  if (b.y - BALL_R < PITCH.y) { b.y = PITCH.y + BALL_R; b.vy = Math.abs(b.vy) * 0.55; }
  if (b.y + BALL_R > PITCH.y + PITCH.h) { b.y = PITCH.y + PITCH.h - BALL_R; b.vy = -Math.abs(b.vy) * 0.55; }
  // Goalkeeper save: a fast, low ball at the keeper is parried back into play.
  const spd = Math.hypot(b.vx, b.vy);
  if (spd > 6 && b.z < 26) {
    for (const gk of [G.players[0], G.players[5]]) {
      const attacksRight = gk.team === 1; // Tide GK defends the right goal
      const towardGoal = attacksRight ? b.vx > 0 : b.vx < 0;
      if (towardGoal && dist(b.x, b.y, gk.x, gk.y) < 48) {
        b.vx = -b.vx * 0.45 + rand(-1, 1); b.vy = rand(-4, 4); b.vz = 2;
        gk.dive = 24; sfx.bounce(); G.shake = 2;
        break;
      }
    }
  }
  // Goal! (only while play is live — never re-fire during the celebration)
  if (G.phase === 'play' && b.x < PITCH.x - 6 && inMouth) onGoal(1);
  else if (G.phase === 'play' && b.x > PITCH.x + PITCH.w + 6 && inMouth) onGoal(0);
  // Behind the goal line but outside the mouth: keep it in play (bounce off the back net).
  if (b.x < PITCH.x - 2 && !inMouth) { b.x = PITCH.x + BALL_R; b.vx = Math.abs(b.vx) * 0.4; }
  if (b.x > PITCH.x + PITCH.w + 2 && !inMouth) { b.x = PITCH.x + PITCH.w - BALL_R; b.vx = -Math.abs(b.vx) * 0.4; }
}
function onGoal(team) {
  G.score[team]++;
  G.goalScorer = team;
  G.phase = 'goal';
  G.banner = team === 0 ? 'GOAL! EMBER FC' : 'GOAL! TIDE FC';
  G.bannerT = 150;
  G.confetti = Array.from({ length: 90 }, () => ({
    x: rand(0, W), y: rand(-40, 0), vx: rand(-1, 1), vy: rand(2, 5),
    c: ['#ff7a1a', '#1e90ff', '#ffd23f', '#ffffff', '#37d67a'][Math.floor(rand(0, 5))],
    s: rand(4, 9),
  }));
  sfx.goal(); G.shake = 6;
  setStatus('Goal! ' + (team === 0 ? 'Ember FC' : 'Tide FC') + ' score. ' + G.score[0] + ' - ' + G.score[1]);
}
function updatePlayers(dt) {
  for (const p of G.players) {
    p.x = clamp(p.x + p.vx, PITCH.x - 4, PITCH.x + PITCH.w + 4);
    p.y = clamp(p.y + p.vy, PITCH.y - 4, PITCH.y + PITCH.h + 4);
    if (p.x < PITCH.x + 2) p.x = PITCH.x + 2;
    if (p.x > PITCH.x + PITCH.w - 2) p.x = PITCH.x + PITCH.w - 2;
  }
  // Ball pickup / tackle.
  const b = G.ball;
  if (!b.owner && Math.hypot(b.vx, b.vy) < 7.5) {
    let best = null, bd = 1e9;
    for (const p of G.players) {
      if (p.cool > 0) continue;
      const d = dist(p.x, p.y, b.x, b.y);
      if (d < bd) { bd = d; best = p; }
    }
    if (best && bd < PLAYER_R + BALL_R + 3) {
      b.owner = best; best.hasBall = true;
      if (best.team === 0) G.controlled = G.players.indexOf(best);
    }
  }
  // Tackle: a defender close to the dribbler can win the ball.
  if (G.safeT > 0) G.safeT--;
  if (b.owner && G.safeT <= 0) {
    const o = b.owner;
    for (const p of G.players) {
      if (p === o || p.team === o.team || p.cool > 0) continue;
      if (dist(p.x, p.y, b.x, b.y) < PLAYER_R + BALL_R + 2 && Math.random() < 0.06) {
        b.owner = p; p.cool = 10; o.cool = 14;
        if (p.team === 0) G.controlled = G.players.indexOf(p);
        sfx.kick();
        break;
      }
    }
  }
}
function updateHuman(dt) {
  const p = G.players[G.controlled];
  if (!p || G.phase !== 'play') return;
  let mx = (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0);
  let my = (keys['s'] || keys['arrowdown'] ? 1 : 0) - (keys['w'] || keys['arrowup'] ? 1 : 0);
  if (mx || my) {
    const d = Math.hypot(mx, my); mx /= d; my /= d;
    const sp = p.speed * ((keys['shift']) ? 1.45 : 1);
    p.vx = mx * sp; p.vy = my * sp; p.fx = mx; p.fy = my;
  } else { p.vx *= 0.75; p.vy *= 0.75; }
  if (G.charging && G.ball.owner === p) G.charge = Math.min(1, G.charge + 0.02);
  if (keys['x']) { passBall(); keys['x'] = false; }
}

// ---------- rendering ----------
function fmtClock(s) {
  s = Math.max(0, Math.ceil(s));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function drawPitch() {
  const { x, y, w, h } = PITCH;
  ctx.save();
  // Mowed stripes.
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#1e7d3d' : '#27964a';
    ctx.fillRect(x + (w / 8) * i, y, w / 8 + 1, h);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3;
  ctx.strokeRect(x, y, w, h);
  // Halfway line + center circle + spot.
  ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); ctx.stroke();
  ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, 62, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, 4, 0, Math.PI * 2); ctx.fill();
  // Penalty boxes + arcs.
  for (const side of [0, 1]) {
    const bx = side === 0 ? x : x + w - 130;
    ctx.strokeRect(bx, y + h / 2 - 110, 130, 220);
    const sx = side === 0 ? x + 56 : x + w - 56;
    ctx.strokeRect(side === 0 ? x : x + w - 56, y + h / 2 - 62, 56, 124);
    ctx.beginPath(); ctx.arc(sx, y + h / 2, 5, 0, Math.PI * 2); ctx.fill();
  }
  // Corner arcs.
  for (const [cx, cy, a0] of [[x, y, 0], [x + w, y, Math.PI / 2], [x + w, y + h, Math.PI], [x, y + h, -Math.PI / 2]]) {
    ctx.beginPath(); ctx.arc(cx, cy, 14, a0, a0 + Math.PI / 2); ctx.stroke();
  }
  // Goals (drawn as nets beyond the lines).
  const cy = y + h / 2;
  for (const side of [0, 1]) {
    const gx = side === 0 ? x - 22 : x + w;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(gx, cy - GOAL_W / 2, 22, GOAL_W);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.strokeRect(gx, cy - GOAL_W / 2, 22, GOAL_W);
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(gx, cy - GOAL_W / 2 + (GOAL_W / 4) * i); ctx.lineTo(gx + 22, cy - GOAL_W / 2 + (GOAL_W / 4) * i); ctx.stroke();
    }
  }
  ctx.restore();
}
function drawPlayer(p) {
  const team = p.team === 0 ? HOME : AWAY;
  const isControlled = G.players.indexOf(p) === G.controlled && p.team === 0 && (G.phase === 'play' || G.phase === 'pause');
  ctx.save();
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 4, PLAYER_R, PLAYER_R * 0.45, 0, 0, Math.PI * 2); ctx.fill();
  if (isControlled) {
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R + 6, 0, Math.PI * 2); ctx.stroke();
    // Direction tick.
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath(); ctx.arc(p.x, p.y - PLAYER_R - 10, 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = team.kit;
  ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = team.dark; ctx.lineWidth = 2.5; ctx.stroke();
  // Facing tick.
  const d = Math.hypot(p.fx, p.fy) || 1;
  ctx.strokeStyle = team.dark; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(p.x, p.y);
  ctx.lineTo(p.x + (p.fx / d) * (PLAYER_R + 3), p.y + (p.fy / d) * (PLAYER_R + 3)); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(p.num), p.x, p.y + 0.5);
  if (p.role === 'GK') {
    ctx.fillStyle = '#fff'; ctx.font = 'bold 9px sans-serif';
    ctx.fillText('GK', p.x, p.y - PLAYER_R - 9);
  }
  ctx.restore();
}
function drawBall() {
  const b = G.ball;
  const lift = b.z * 1.6;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath(); ctx.ellipse(b.x + 2, b.y + 4, BALL_R + b.z * 0.1, (BALL_R + b.z * 0.1) * 0.45, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(b.x, b.y - lift, BALL_R, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#222'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#222';
  ctx.beginPath(); ctx.arc(b.x - 2, b.y - lift - 1, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(b.x + 3, b.y - lift + 2, 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawScoreboard() {
  ctx.save();
  ctx.fillStyle = '#101828'; ctx.fillRect(0, 0, W, SB_H);
  ctx.fillStyle = '#ff7a1a'; ctx.fillRect(0, SB_H - 3, W, 3);
  ctx.textBaseline = 'middle';
  // Home.
  ctx.fillStyle = HOME.color; ctx.beginPath(); ctx.arc(52, SB_H / 2, 12, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(HOME.name, 72, SB_H / 2 + 1);
  // Score.
  ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(G.score[0] + '  -  ' + G.score[1], W / 2 - 40, SB_H / 2 + 1);
  // Clock.
  ctx.fillStyle = G.golden ? '#ffd23f' : '#fff'; ctx.font = 'bold 20px sans-serif';
  ctx.fillText(G.golden ? 'GG ' + fmtClock(G.clock) : fmtClock(G.clock), W / 2 + 78, SB_H / 2 + 1);
  if (G.golden) { ctx.fillStyle = '#ffd23f'; ctx.font = 'bold 11px sans-serif'; ctx.fillText('GOLDEN GOAL', W / 2 + 78, SB_H - 10); }
  // Away.
  ctx.fillStyle = '#fff'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'right';
  ctx.fillText(AWAY.name, W - 72, SB_H / 2 + 1);
  ctx.fillStyle = AWAY.color; ctx.beginPath(); ctx.arc(W - 52, SB_H / 2, 12, 0, Math.PI * 2); ctx.fill();
  // Mute hint.
  ctx.fillStyle = '#8a94a6'; ctx.font = '11px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(muted ? 'M: sound off' : 'M: mute', 12, 11);
  ctx.textAlign = 'right';
  ctx.fillText('P: pause   R: restart', W - 12, 11);
  ctx.restore();
}
function drawBanner() {
  if (!G.banner || G.bannerT <= 0) return;
  const a = clamp(G.bannerT / 40, 0, 1);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(10,14,24,0.82)';
  const bw = ctx.measureText(G.banner).width + 90;
  ctx.font = 'bold 44px sans-serif';
  const w2 = ctx.measureText(G.banner).width + 90;
  ctx.fillRect((W - w2) / 2, H / 2 - 52, w2, 84);
  ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 3; ctx.strokeRect((W - w2) / 2, H / 2 - 52, w2, 84);
  ctx.fillStyle = '#ffd23f'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(G.banner, W / 2, H / 2 - 8);
  ctx.restore();
}
function drawConfetti() {
  for (const c of G.confetti) {
    ctx.fillStyle = c.c;
    ctx.fillRect(c.x, c.y, c.s, c.s * 0.6);
  }
}
function drawCharge() {
  if (!G.charging || G.charge <= 0) return;
  const p = G.players[G.controlled];
  if (!p) return;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(p.x - 26, p.y - 34, 52, 8);
  ctx.fillStyle = G.charge > 0.75 ? '#ff4757' : '#ffd23f';
  ctx.fillRect(p.x - 25, p.y - 33, 50 * G.charge, 6);
  ctx.restore();
}
function overlay(title, lines, foot) {
  ctx.save();
  ctx.fillStyle = 'rgba(8,12,24,0.72)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd23f'; ctx.font = 'bold 54px sans-serif';
  ctx.fillText(title, W / 2, H / 2 - 130);
  ctx.fillStyle = '#fff'; ctx.font = '20px sans-serif';
  lines.forEach((ln, i) => ctx.fillText(ln, W / 2, H / 2 - 62 + i * 32));
  if (foot) {
    ctx.fillStyle = '#ffd23f'; ctx.font = 'bold 22px sans-serif';
    ctx.fillText(foot, W / 2, H / 2 + 110);
  }
  ctx.restore();
}
function render() {
  ctx.save();
  if (G.shake > 0) { ctx.translate(rand(-G.shake, G.shake), rand(-G.shake, G.shake)); G.shake *= 0.85; if (G.shake < 0.3) G.shake = 0; }
  drawScoreboard();
  drawPitch();
  // Players sorted so the ball carrier draws on top.
  const order = [...G.players].sort((a, b) => (a === G.ball.owner ? 1 : 0) - (b === G.ball.owner ? 1 : 0));
  for (const p of order) drawPlayer(p);
  drawBall();
  drawCharge();
  drawConfetti();
  drawBanner();
  ctx.restore();
  if (G.phase === 'title') {
    overlay('SUNSET STRIKERS', [
      '5-a-side soccer under the evening lights.',
      'You are Ember FC (orange) — attack the goal on the right.',
      'Move: WASD / arrows    Shoot: hold SPACE (release to strike)',
      'Pass: X or click    Sprint: SHIFT    Pause: P    Restart: R',
      '2-minute match. Draw at full time? Golden goal decides it.',
    ], 'Press ENTER or click to kick off');
  } else if (G.phase === 'pause') {
    overlay('PAUSED', ['Take a breath. The crowd waits.'], 'Press P to resume');
  } else if (G.phase === 'end') {
    const [h, a] = G.score;
    overlay('FULL TIME', [
      'Ember FC  ' + h + '  -  ' + a + '  Tide FC',
      G.msg,
      G.golden ? 'Decided by golden goal.' : 'Played over 2 minutes.',
    ], 'Press ENTER or R to play again');
  }
}

// ---------- main loop ----------
let last = performance.now(), acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dtMs = Math.min(50, now - last); last = now;
  G.t += 1;
  if (G.shotFreeze) { render(); return; }
  if (G.bannerT > 0) G.bannerT--;
  for (const c of G.confetti) { c.x += c.vx; c.y += c.vy; c.vy += 0.05; }
  G.confetti = G.confetti.filter(c => c.y < H + 10);
  if (G.phase === 'play') {
    acc += dtMs;
    while (acc >= 1000 / 60) {
      acc -= 1000 / 60;
      G.clock -= 1 / 60;
      updateHuman(1); updateAI(1); updatePlayers(1); updateBall(1);
      if (G.clock <= 0) {
        if (G.score[0] === G.score[1] && !G.golden) {
          G.golden = true; G.clock = 30;
          G.banner = 'GOLDEN GOAL'; G.bannerT = 120; sfx.whistle(1);
          setStatus('Golden goal: next goal wins.');
        } else { G.clock = 0; fullTime(); }
      }
    }
  } else if (G.phase === 'goal') {
    // Celebration pause, then kickoff to the team that conceded —
    // unless it was a golden goal, which ends the match.
    if (G.bannerT <= 0) {
      if (G.golden) { fullTime(); return; }
      G.kickoffTeam = G.goalScorer === 0 ? 1 : 0;
      resetPositions(G.kickoffTeam);
      G.phase = 'play'; G.banner = 'KICK OFF'; G.bannerT = 60;
      sfx.whistle(1);
    }
  }
  render();
}

// ---------- deterministic screenshot scenes ----------
function applyShot() {
  const q = new URLSearchParams(location.search).get('shot');
  if (!q) return;
  G.shot = q; G.shotFreeze = true;
  if (q === 'start') {
    G.phase = 'title'; G.score = [0, 0]; G.clock = MATCH_LEN;
    resetPositions(0);
  } else if (q === 'play') {
    startMatch(); G.clock = 67; G.score = [1, 0]; G.banner = ''; G.bannerT = 0;
    // Fixed mid-attack: home forward dribbling into the box, keeper set, defender closing.
    const fw = G.players[3], df = G.players[6], gk = G.players[5];
    fw.x = 760; fw.y = 330; fw.fx = 1; fw.fy = 0.2;
    G.ball.owner = fw; G.ball.x = 778; G.ball.y = 334;
    df.x = 742; df.y = 368; gk.x = 900; gk.y = 320;
    G.players[4].x = 700; G.players[4].y = 250;
    G.players[7].x = 660; G.players[7].y = 420;
    G.controlled = 3;
  } else if (q === 'goal') {
    startMatch(); G.score = [1, 0];
    G.phase = 'goal'; G.banner = 'GOAL! EMBER FC'; G.bannerT = 99999; G.goalScorer = 0;
    G.confetti = Array.from({ length: 90 }, (_, i) => ({
      x: (i * 97) % W, y: (i * 53) % 320, vx: 0, vy: 0,
      c: ['#ff7a1a', '#1e90ff', '#ffd23f', '#ffffff', '#37d67a'][i % 5], s: 5 + (i % 5),
    }));
    const fw = G.players[3];
    fw.x = 830; fw.y = 330; G.ball.x = 905; G.ball.y = 330; G.ball.owner = null;
    G.players[5].x = 905; G.players[5].y = 380; // beaten keeper
    G.controlled = 3;
  } else if (q === 'end') {
    startMatch(); G.score = [2, 1]; G.clock = 0;
    G.phase = 'end'; G.msg = 'EMBER FC WIN!'; G.golden = false;
    const fw = G.players[3]; fw.x = 700; fw.y = 300;
    G.ball.x = 480; G.ball.y = 330; G.ball.owner = null;
    setStatus('Full time. EMBER FC WIN! 2 - 1');
  }
}

// ---------- boot ----------
resetPositions(0);
applyShot();
if (!G.shot) G.phase = 'title';
setStatus('Sunset Strikers loaded. Press Enter to kick off.');
requestAnimationFrame(frame);
