/* ============================================================================
 * Glass Jelly Drop — game.js
 * A cozy, stress-free "meld & drop" physics game.
 *
 *  - Custom 2D circle physics: gravity, elastic collisions, friction, spin,
 *    jelly squash & stretch springs. Fixed 120 Hz sub-steps → identical
 *    behaviour on 60 / 120 / 144 / 165 Hz displays.
 *  - 8 tiers of glass jelly orbs: Dewdrop → Blueberry → Strawberry → Tangerine
 *    → Peach → Melon → Watermelon → Star (two Stars = SUPERNOVA!).
 *  - 100% synthesized Web Audio sounds (no audio files): water-drop plops,
 *    glassy taps, marimba/bell merge notes that climb a pentatonic scale with
 *    every combo, supernova arpeggio.
 *  - Canvas 2D rendering with pre-rendered orb sprites, blinking faces,
 *    particles, rings, flashes, glow, night-terrarium backdrop.
 *  - CrazyGames SDK v3 integration only through sdk-wrapper.js (window.CG):
 *    gameplayStart/Stop, loadingStart/Stop, happytime, reportGameCompletedPercentage,
 *    rewards via ad.requestAd('rewarded' | 'midgame'), settings.muteAudio,
 *    Data module storage. Graceful fallback everywhere else.
 *  - Monetization structure (compliant with CrazyGames ad requirements):
 *      • Rewarded ad → 1 revive after a game over (max once per run, offered at
 *        most every 2 minutes, with an equal-size ✦ Stardust alternative).
 *      • Midgame ad → on "Play Again" after a run where no revive was offered.
 *      • No ad buttons during active gameplay; no chained ads.
 * ========================================================================== */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // 1. Helpers
  // ---------------------------------------------------------------------------
  var TAU = Math.PI * 2;
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
  function easeOutBack(t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
  function fmtNum(n) { return Math.round(n).toLocaleString('en-US'); }
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' + r : r);
  }
  function rgbStr(arr, a) {
    if (a === undefined) return 'rgb(' + arr[0] + ',' + arr[1] + ',' + arr[2] + ')';
    return 'rgba(' + arr[0] + ',' + arr[1] + ',' + arr[2] + ',' + a + ')';
  }

  // ---------------------------------------------------------------------------
  // 2. Constants
  // ---------------------------------------------------------------------------
  var W = 400;                 // jar interior width (world units)
  var H = 560;                 // jar interior height (world units)
  var DANGER_Y = 92;           // overflow line (orb top above this & resting → danger)
  var VIEW = { x: -26, y: -88, w: 452, h: 678 };   // world rect that is fitted to the stage

  var GRAV = 2300;
  var SUB_DT = 1 / 120;        // fixed physics step (refresh-rate independent)
  var MAX_STEPS = 8;
  var SOLVER_ITERS = 5;
  var WALL_E = 0.24, FLOOR_E = 0.20, PAIR_E = 0.14, FRICTION = 0.22;
  var DROP_COOLDOWN = 0.42;
  var COMBO_WINDOW = 1.7;
  var COMBO_MAX = 9;
  var DANGER_TIME = 1.9;       // seconds an orb may rest above the line before game over
  var REVIVE_COST = 100;       // ✦ Stardust alternative to the rewarded ad
  var OFFER_COOLDOWN_MS = 120000; // don't offer the revive rewarded ad more often than this

  var TIER_STYLE = [
    { name: 'Dewdrop',    r: 15, light: [240, 253, 255], main: [168, 231, 255], dark: [86, 182, 230], accent: '#ffffff' },
    { name: 'Blueberry',  r: 20, light: [207, 217, 255], main: [111, 134, 247], dark: [58, 72, 189],  accent: '#e9eeff' },
    { name: 'Strawberry', r: 26, light: [255, 190, 210], main: [255, 111, 149], dark: [210, 60, 104], accent: '#fff0f4' },
    { name: 'Tangerine',  r: 33, light: [255, 221, 164], main: [255, 165, 61],  dark: [224, 122, 23], accent: '#fff3dc' },
    { name: 'Peach',      r: 41, light: [255, 228, 216], main: [255, 176, 168], dark: [242, 126, 134], accent: '#fff5ef' },
    { name: 'Melon',      r: 50, light: [214, 247, 208], main: [149, 224, 166], dark: [79, 174, 124], accent: '#f2fff0' },
    { name: 'Watermelon', r: 61, light: [184, 240, 194], main: [85, 201, 138],  dark: [31, 141, 103], accent: '#ff9db0' },
    { name: 'Star',       r: 74, light: [255, 246, 201], main: [255, 210, 87],  dark: [242, 154, 46], accent: '#ffffff' }
  ];
  var TIER_COUNT = TIER_STYLE.length;
  var MERGE_SCORE = [12, 28, 60, 120, 230, 430, 800, 2000];  // merging two orbs of tier i (i=7 → supernova)
  var MERGE_DUST  = [1, 2, 3, 5, 8, 12, 18, 40];
  var SPAWN_TABLE = [{ tier: 0, w: 0.42 }, { tier: 1, w: 0.34 }, { tier: 2, w: 0.24 }];

  // ---------------------------------------------------------------------------
  // 3. i18n (English default; Korean when the locale is Korean)
  // ---------------------------------------------------------------------------
  var I18N = {
    en: {
      score: 'SCORE', best: 'BEST', next: 'NEXT', stardust: 'STARDUST',
      hint: 'Move to aim · Tap to drop', hintTouch: 'Drag to aim · Release to drop',
      overflowTitle: 'Jar Overflowed!', newBest: '★ NEW BEST ★',
      reviveCaption: 'Keep this run going!',
      reviveAd: 'Watch Ad · Revive', reviveDust: 'Revive',
      reviveUsed: 'Revive already used in this run',
      reviveCooldown: 'Revive available in {t}',
      reviveAdFail: 'No ad available right now — please try again later.',
      reviveAdBlocked: 'Ads are blocked or unavailable right now. You can still revive with ✦ Stardust.',
      needMoreDust: 'Need {n} more ✦ Stardust to revive',
      dustAltHint: 'No ad needed — the ✦ option spends {n} Stardust',
      playAgain: 'Play Again', adLoading: 'Loading ad…', adPlaying: 'Ad is playing…',
      adPlaceholder: 'Ad placeholder (local test)', reviveSuccess: 'Back in the game!',
      soundOn: 'Sound on', soundOff: 'Sound off',
      combo: 'COMBO ×{n}', supernova: 'SUPERNOVA!', notEnoughDust: 'Not enough Stardust'
    },
    ko: {
      score: '점수', best: '최고', next: '다음', stardust: '별가루',
      hint: '좌우로 움직이고 · 탭해서 떨어뜨리기', hintTouch: '드래그로 조준 · 손을 떼면 떨어져요',
      overflowTitle: '병이 가득 찼어요!', newBest: '★ 신기록 ★',
      reviveCaption: '이번 판을 계속 이어가요!',
      reviveAd: '광고 보고 부활', reviveDust: '부활',
      reviveUsed: '이번 판엔 이미 부활했어요',
      reviveCooldown: '{t} 후에 부활할 수 있어요',
      reviveAdFail: '지금은 볼 수 있는 광고가 없어요 — 잠시 후 다시 시도해 주세요.',
      reviveAdBlocked: '광고를 볼 수 없어요. ✦ 별가루로도 부활할 수 있어요.',
      needMoreDust: '부활하려면 ✦ 별가루가 {n}개 더 필요해요',
      dustAltHint: '광고 없이도 ✦ 별가루 {n}개로 부활할 수 있어요',
      playAgain: '다시 하기', adLoading: '광고 불러오는 중…', adPlaying: '광고가 재생 중이에요…',
      adPlaceholder: '광고 자리 표시(로컬 테스트)', reviveSuccess: '다시 시작!',
      soundOn: '소리 켜짐', soundOff: '소리 꺼짐',
      combo: '콤보 ×{n}', supernova: '슈퍼노바!', notEnoughDust: '별가루가 부족해요'
    }
  };
  var LANG = 'en';
  function t(key, vars) {
    var s = (I18N[LANG] && I18N[LANG][key]) || I18N.en[key] || key;
    if (vars) { for (var k in vars) { s = s.replace('{' + k + '}', vars[k]); } }
    return s;
  }

  // ---------------------------------------------------------------------------
  // 4. Sound engine — 100% synthesized with the Web Audio API
  // ---------------------------------------------------------------------------
  function SoundEngine() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.userMuted = false;   // the player's own speaker toggle
    this.sdkMuted = false;    // CrazyGames settings.muteAudio (takes priority)
    this.adMuted = false;     // muted while a video ad is on screen
    this.lastTapAt = 0;
  }
  SoundEngine.prototype.muted = function () { return this.userMuted || this.sdkMuted || this.adMuted; };

  SoundEngine.prototype.unlock = function () {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.85;
        var comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -16; comp.knee.value = 22; comp.ratio.value = 5;
        comp.attack.value = 0.004; comp.release.value = 0.22;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);
        var len = Math.floor(this.ctx.sampleRate * 0.5);
        var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        var d = buf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
      } catch (e) { this.ctx = null; return null; }
    }
    if (this.ctx.state === 'suspended') { try { this.ctx.resume().catch(function () {}); } catch (e) {} }
    return this.ctx;
  };
  SoundEngine.prototype.ready = function () {
    return !!(this.ctx && this.ctx.state === 'running' && !this.muted());
  };

  SoundEngine.prototype.tone = function (o) {
    if (!this.ready()) return;
    var c = this.ctx, t0 = c.currentTime + (o.delay || 0);
    var osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.freq, t0);
    if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t0 + (o.slide || o.dur));
    var peak = Math.max(0.0002, o.gain || 0.1);
    var atk = o.attack != null ? o.attack : 0.004;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + o.dur + 0.04);
  };
  SoundEngine.prototype.noise = function (o) {
    if (!this.ready() || !this.noiseBuf) return;
    var c = this.ctx, t0 = c.currentTime + (o.delay || 0);
    var src = c.createBufferSource(); src.buffer = this.noiseBuf;
    var f = c.createBiquadFilter(); f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(o.freq || 2000, t0);
    f.Q.value = o.q || 1.2;
    if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(40, o.freqEnd), t0 + o.dur);
    var g = c.createGain();
    var peak = Math.max(0.0002, o.gain || 0.04);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + (o.attack != null ? o.attack : 0.003));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0, Math.random() * 0.2); src.stop(t0 + o.dur + 0.04);
  };

  SoundEngine.prototype.drop = function () {
    this.unlock();
    this.tone({ freq: 880, freqEnd: 290, slide: 0.085, dur: 0.14, gain: 0.26, type: 'sine' });
    this.tone({ freq: 1760, freqEnd: 660, slide: 0.06, dur: 0.07, gain: 0.05, type: 'triangle' });
    this.noise({ freq: 2600, freqEnd: 900, dur: 0.045, gain: 0.03, q: 0.8 });
  };
  SoundEngine.prototype.tap = function (tier, velocity) {
    if (!this.ready()) return;
    var now = this.ctx.currentTime;
    if (now - this.lastTapAt < 0.028) return;
    this.lastTapAt = now;
    var bases = [2350, 2100, 1840, 1600, 1380, 1180, 990, 820];
    var base = bases[tier] || 1500;
    var v = clamp(velocity / 700, 0.06, 1);
    var g = 0.016 + 0.10 * v * v * (1 - tier * 0.06);
    this.tone({ freq: base, dur: 0.07 + 0.04 * (1 - tier / 8), gain: g, type: 'triangle' });
    this.tone({ freq: base * 2.01, dur: 0.035, gain: g * 0.35, type: 'sine' });
    this.noise({ freq: base * 1.3, dur: 0.028, gain: g * 0.5, q: 2.5 });
  };
  SoundEngine.prototype.merge = function (newTier, combo) {
    this.unlock();
    if (!this.ready()) return;
    // C major pentatonic: merging higher tiers climbs the scale, combos climb further.
    var scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093, 2349.32];
    var idx = clamp((newTier - 1) + Math.min(combo - 1, 5), 0, scale.length - 1);
    var f = scale[idx];
    var dur = Math.max(0.32, 0.75 - idx * 0.035);
    this.tone({ freq: f * 0.5, freqEnd: f * 0.75, slide: 0.05, dur: 0.07, gain: 0.07, type: 'sine' });
    this.tone({ freq: f, dur: dur, gain: 0.24, type: 'sine', attack: 0.004 });
    this.tone({ freq: f * 2, dur: dur * 0.55, gain: 0.06, type: 'sine' });
    this.tone({ freq: f * 4, dur: 0.09, gain: 0.035, type: 'sine' });
    this.tone({ freq: f * 2.76, dur: 0.12, gain: 0.02, type: 'triangle' });
    this.noise({ freq: f * 4, freqEnd: f * 2, dur: 0.07, gain: 0.02, filter: 'highpass' });
    if (combo >= 2) {
      this.tone({ freq: f * 1.5, dur: dur * 0.8, gain: 0.08, type: 'sine', delay: 0.03 });
      this.noise({ freq: 6000, dur: 0.18, gain: 0.015, filter: 'highpass' });
    }
  };
  SoundEngine.prototype.supernova = function () {
    this.unlock();
    if (!this.ready()) return;
    var notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093];
    for (var i = 0; i < notes.length; i++) {
      this.tone({ freq: notes[i], dur: 0.9 - i * 0.06, gain: 0.2, type: 'sine', delay: i * 0.065 });
      this.tone({ freq: notes[i] * 2, dur: 0.3, gain: 0.05, type: 'sine', delay: i * 0.065 });
    }
    this.tone({ freq: 130.81, dur: 0.9, gain: 0.16, type: 'sine' });
    this.noise({ freq: 5200, dur: 1.1, gain: 0.06, filter: 'highpass' });
    this.noise({ freq: 700, freqEnd: 2400, dur: 0.5, gain: 0.05 });
  };
  SoundEngine.prototype.gameOver = function () {
    this.unlock();
    if (!this.ready()) return;
    var notes = [659.25, 523.25, 440, 349.23];
    for (var i = 0; i < notes.length; i++) {
      this.tone({ freq: notes[i], dur: 0.5, gain: 0.14, type: 'sine', delay: i * 0.14 });
      this.tone({ freq: notes[i] * 2, dur: 0.22, gain: 0.03, type: 'sine', delay: i * 0.14 });
    }
    this.tone({ freq: 110, dur: 0.35, gain: 0.1, type: 'sine' });
  };
  SoundEngine.prototype.revive = function () {
    this.unlock();
    if (!this.ready()) return;
    var notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    for (var i = 0; i < notes.length; i++) {
      this.tone({ freq: notes[i], dur: 0.45, gain: 0.16, type: 'sine', delay: i * 0.055 });
    }
    this.noise({ freq: 5000, dur: 0.5, gain: 0.04, filter: 'highpass' });
  };
  SoundEngine.prototype.ui = function () {
    this.unlock();
    if (!this.ready()) return;
    this.tone({ freq: 990, dur: 0.05, gain: 0.07, type: 'sine' });
  };
  SoundEngine.prototype.danger = function () {
    if (!this.ready()) return;
    this.tone({ freq: 196, dur: 0.12, gain: 0.06, type: 'sine' });
    this.tone({ freq: 293.66, dur: 0.09, gain: 0.03, type: 'sine' });
  };
  var sfx = new SoundEngine();

  // ---------------------------------------------------------------------------
  // 5. DOM references
  // ---------------------------------------------------------------------------
  var els = {};
  var canvas = null, ctx = null;
  function cacheEls() {
    var ids = ['score', 'best', 'dust', 'nextOrb', 'stage', 'game', 'hint', 'hintText', 'muteBtn',
      'gameover', 'goScore', 'goBest', 'newBestBadge', 'reviveOffer', 'reviveAdBtn', 'reviveDustBtn',
      'reviveCost', 'reviveHint', 'reviveNote', 'playAgainBtn', 'blocker', 'blockerText', 'toast'];
    for (var i = 0; i < ids.length; i++) els[ids[i]] = document.getElementById(ids[i]);
    canvas = els.game;
    ctx = canvas.getContext('2d', { alpha: false });
  }

  // ---------------------------------------------------------------------------
  // 6. Game state
  // ---------------------------------------------------------------------------
  var phase = 'playing';            // 'playing' | 'gameover'
  var score = 0, best = 0, dust = 0, storedProgress = 0;
  var reviveUsedThisRun = false;
  var pendingMidgame = false;       // request a midgame ad on "Play Again"
  var lastOfferAt = 0;              // ms timestamp of the last revive offer shown

  var orbs = [];
  var orbSeq = 0;
  var particles = [], rings = [], flashes = [], floaters = [];
  var sfxEvents = [];

  var comboTimer = 0, combo = 0, comboPop = 0;
  var dangerTimer = 0, graceTimer = 0, dangerTickAt = 0;
  var shake = 0;
  var starAchieved = false;

  var held = { tier: 0, x: W / 2, renderX: W / 2, dropCooldown: 0, appearT: 1 };
  var nextTier = 0;
  var dropCount = 0;
  var hintShown = true;

  var adBusy = false, uiBusy = false, adPaused = false;
  var hostPaused = false;          // ONE store pause event (app background / ad / payment)
  var debugFreeze = false;

  // canvas transform
  var cssW = 1, cssH = 1, dpr = 1, scale = 1, ox = 0, oy = 0;
  var tx = 0, ty = 0;       // world origin → screen translation: screen = tx + wx * scale
  var worldL = -30, worldR = 430, worldT = -100, worldB = 620;

  // ---------------------------------------------------------------------------
  // 7. Storage helpers
  // ---------------------------------------------------------------------------
  function loadInt(key, def) {
    var v = parseInt(CG.storage.get(key, ''), 10);
    return isFinite(v) ? v : def;
  }
  function saveBest() { CG.storage.set('gjd_best', String(best)); }
  function saveDust() { CG.storage.set('gjd_dust', String(dust)); }
  function reportProgress(pct) {
    if (pct <= storedProgress) return;
    storedProgress = pct;
    CG.storage.set('gjd_progress', String(pct));
    CG.reportProgress(pct);
  }

  // ---------------------------------------------------------------------------
  // 8. Orb sprites (pre-rendered once per tier)
  // ---------------------------------------------------------------------------
  var SPR = 3;   // sprite pixels per world unit
  var SPRITES = [];

  function starPath(g, cx, cy, spikes, outer, inner, rot) {
    g.beginPath();
    for (var i = 0; i < spikes * 2; i++) {
      var r = (i % 2 === 0) ? outer : inner;
      var a = rot + (i * Math.PI) / spikes;
      var x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
  }
  function drawStar4(g, cx, cy, r, color) {
    g.save();
    g.translate(cx, cy);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, -r);
    g.quadraticCurveTo(r * 0.16, -r * 0.16, r, 0);
    g.quadraticCurveTo(r * 0.16, r * 0.16, 0, r);
    g.quadraticCurveTo(-r * 0.16, r * 0.16, -r, 0);
    g.quadraticCurveTo(-r * 0.16, -r * 0.16, 0, -r);
    g.fill();
    g.restore();
  }

  function paintPattern(g, tier, R) {
    var st = TIER_STYLE[tier];
    var C = rgbStr;

    if (tier === 0) { // Dewdrop — pure glass sparkle
      g.strokeStyle = 'rgba(255,255,255,0.30)';
      g.lineWidth = R * 0.06;
      g.beginPath(); g.arc(0, 0, R * 0.55, 0, TAU); g.stroke();
      drawStar4(g, -R * 0.05, R * 0.1, R * 0.28, 'rgba(255,255,255,0.85)');
      return;
    }
    if (tier === 1) { // Blueberry — dusty bloom + crown
      var b = g.createRadialGradient(-R * 0.1, -R * 0.15, R * 0.1, 0, 0, R * 0.95);
      b.addColorStop(0, 'rgba(255,255,255,0.22)');
      b.addColorStop(0.7, 'rgba(255,255,255,0)');
      g.fillStyle = b; g.fillRect(-R, -R, R * 2, R * 2);
      g.save();
      g.translate(0, -R * 0.64);
      g.fillStyle = C(st.dark, 0.92);
      starPath(g, 0, 0, 5, R * 0.27, R * 0.10, -Math.PI / 2); g.fill();
      g.fillStyle = C(st.light, 0.78);
      starPath(g, 0, -R * 0.01, 5, R * 0.15, R * 0.06, -Math.PI / 2); g.fill();
      g.restore();
      return;
    }
    if (tier === 2) { // Strawberry — seeds + leafy cap
      var seeds = [[-0.45, -0.2], [0.0, -0.26], [0.42, -0.12], [-0.28, 0.2], [0.18, 0.24],
        [-0.6, 0.2], [0.56, 0.25], [-0.1, 0.6], [0.32, 0.55], [-0.38, 0.5], [0.02, 0.1]];
      g.fillStyle = 'rgba(255,235,150,0.92)';
      for (var i = 0; i < seeds.length; i++) {
        var sx = seeds[i][0], sy = seeds[i][1];
        g.save();
        g.translate(sx * R, sy * R);
        g.rotate(sx * 0.6);
        g.beginPath(); g.ellipse(0, 0, R * 0.042, R * 0.075, 0, 0, TAU); g.fill();
        g.restore();
      }
      g.save();
      g.translate(0, -R * 0.60);
      for (var k = -2; k <= 2; k++) {
        g.save();
        g.rotate(k * 0.58);
        g.fillStyle = k % 2 === 0 ? '#3fb36b' : '#4bc47a';
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(R * 0.15, -R * 0.16, 0, -R * 0.40);
        g.quadraticCurveTo(-R * 0.15, -R * 0.16, 0, 0);
        g.fill();
        g.restore();
      }
      g.fillStyle = '#2f9b5c';
      g.beginPath(); g.ellipse(0, -R * 0.02, R * 0.10, R * 0.08, 0, 0, TAU); g.fill();
      g.restore();
      return;
    }
    if (tier === 3) { // Tangerine — segments + leaf
      g.save();
      g.translate(0, R * 0.05);
      g.strokeStyle = 'rgba(255,240,210,0.40)';
      g.lineWidth = R * 0.045;
      g.lineCap = 'round';
      for (var s = 0; s < 6; s++) {
        var a = (s / 6) * TAU + 0.3;
        g.beginPath();
        g.moveTo(Math.cos(a) * R * 0.16, Math.sin(a) * R * 0.16);
        g.lineTo(Math.cos(a) * R * 0.86, Math.sin(a) * R * 0.86);
        g.stroke();
      }
      g.fillStyle = 'rgba(255,245,220,0.55)';
      g.beginPath(); g.arc(0, 0, R * 0.09, 0, TAU); g.fill();
      g.restore();
      g.save();
      g.translate(R * 0.08, -R * 0.68);
      g.rotate(0.45);
      g.fillStyle = '#54b96f';
      g.beginPath(); g.ellipse(R * 0.17, 0, R * 0.23, R * 0.095, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.3)';
      g.beginPath(); g.ellipse(R * 0.17, -R * 0.025, R * 0.14, R * 0.035, 0, 0, TAU); g.fill();
      g.restore();
      g.fillStyle = '#7a5a3a';
      g.beginPath(); g.arc(R * 0.05, -R * 0.68, R * 0.05, 0, TAU); g.fill();
      return;
    }
    if (tier === 4) { // Peach — blush + crease + twin leaves
      var pg = g.createRadialGradient(R * 0.35, R * 0.05, R * 0.1, R * 0.2, 0, R * 0.95);
      pg.addColorStop(0, 'rgba(255,120,140,0.38)');
      pg.addColorStop(0.6, 'rgba(255,150,150,0.10)');
      pg.addColorStop(1, 'rgba(255,150,150,0)');
      g.fillStyle = pg; g.fillRect(-R, -R, R * 2, R * 2);
      g.strokeStyle = 'rgba(200,90,110,0.30)';
      g.lineWidth = R * 0.045;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(R * 0.03, -R * 0.92);
      g.quadraticCurveTo(R * 0.40, 0, R * 0.03, R * 0.92);
      g.stroke();
      g.save();
      g.translate(-R * 0.03, -R * 0.66);
      g.fillStyle = '#5fc483';
      g.save();
      g.rotate(-0.6);
      g.beginPath(); g.ellipse(-R * 0.17, -R * 0.05, R * 0.23, R * 0.09, 0.28, 0, TAU); g.fill();
      g.restore();
      g.save();
      g.rotate(0.6);
      g.beginPath(); g.ellipse(R * 0.17, -R * 0.05, R * 0.23, R * 0.09, -0.28, 0, TAU); g.fill();
      g.restore();
      g.restore();
      return;
    }
    if (tier === 5) { // Melon — net pattern + T stem
      g.strokeStyle = 'rgba(245,255,240,0.55)';
      g.lineWidth = R * 0.035;
      g.lineCap = 'round';
      var offs = [-0.42, 0.0, 0.42];
      for (var n = 0; n < offs.length; n++) {
        var of = offs[n];
        g.beginPath();
        g.moveTo(of * R * 0.45, -R * 0.98);
        g.quadraticCurveTo(of * R * 1.55, 0, of * R * 0.45, R * 0.98);
        g.stroke();
        g.beginPath();
        g.moveTo(-R * 0.98, of * R * 0.45);
        g.quadraticCurveTo(0, of * R * 1.55, R * 0.98, of * R * 0.45);
        g.stroke();
      }
      g.strokeStyle = '#6b4f34';
      g.lineWidth = R * 0.10;
      g.beginPath(); g.moveTo(0, -R * 0.64); g.lineTo(0, -R * 0.95); g.stroke();
      g.beginPath(); g.moveTo(0, -R * 0.82); g.lineTo(R * 0.20, -R * 0.93); g.stroke();
      return;
    }
    if (tier === 6) { // Watermelon — dark stripes + curly stem
      g.strokeStyle = 'rgba(14,96,66,0.88)';
      g.lineWidth = R * 0.15;
      g.lineCap = 'round';
      var so = [-0.62, -0.24, 0.24, 0.62];
      for (var w = 0; w < so.length; w++) {
        var o2 = so[w];
        g.beginPath();
        g.moveTo(o2 * R * 0.75, -R * 1.0);
        g.quadraticCurveTo(o2 * R * 1.9, 0, o2 * R * 0.75, R * 1.0);
        g.stroke();
      }
      g.strokeStyle = 'rgba(230,255,235,0.16)';
      g.lineWidth = R * 0.04;
      var lo = [-0.43, 0.0, 0.43];
      for (var q = 0; q < lo.length; q++) {
        var o3 = lo[q];
        g.beginPath();
        g.moveTo(o3 * R * 0.85, -R);
        g.quadraticCurveTo(o3 * R * 2.0, 0, o3 * R * 0.85, R);
        g.stroke();
      }
      g.strokeStyle = '#3f7d4c';
      g.lineWidth = R * 0.075;
      g.beginPath();
      g.moveTo(0, -R * 0.80);
      g.quadraticCurveTo(-R * 0.10, -R * 1.0, R * 0.10, -R * 0.95);
      g.stroke();
      return;
    }
    // tier 7 — Star: inner golden star + sparkles
    var sg = g.createRadialGradient(0, -R * 0.1, R * 0.1, 0, 0, R * 0.95);
    sg.addColorStop(0, '#ffffff');
    sg.addColorStop(0.35, '#fff3b8');
    sg.addColorStop(1, '#ffbe3d');
    starPath(g, 0, 0, 5, R * 0.86, R * 0.42, -Math.PI / 2);
    g.fillStyle = sg; g.fill();
    g.lineWidth = R * 0.04;
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.stroke();
    drawStar4(g, -R * 0.42, -R * 0.36, R * 0.20, 'rgba(255,255,255,0.95)');
    drawStar4(g, R * 0.46, R * 0.30, R * 0.14, 'rgba(255,255,255,0.9)');
    drawStar4(g, R * 0.30, -R * 0.52, R * 0.10, 'rgba(255,255,255,0.9)');
  }

  function paintOrbBody(g, tier) {
    var st = TIER_STYLE[tier], R = st.r;
    var L = st.light, M = st.main, D = st.dark;
    var C = rgbStr;

    if (tier === TIER_COUNT - 1) { // Star aura
      var og = g.createRadialGradient(0, 0, R * 0.5, 0, 0, R * 1.28);
      og.addColorStop(0, 'rgba(255,225,120,0.55)');
      og.addColorStop(0.5, 'rgba(255,200,90,0.22)');
      og.addColorStop(1, 'rgba(255,200,90,0)');
      g.fillStyle = og;
      g.beginPath(); g.arc(0, 0, R * 1.28, 0, TAU); g.fill();
    }

    // glass sphere body
    var bg = g.createRadialGradient(-R * 0.34, -R * 0.42, R * 0.06, 0, 0, R * 1.02);
    bg.addColorStop(0, C(L, 0.98));
    bg.addColorStop(0.42, C(M, 0.96));
    bg.addColorStop(1, C(D, 0.98));
    g.fillStyle = bg;
    g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();

    // clipped inner decoration
    g.save();
    g.beginPath(); g.arc(0, 0, R, 0, TAU); g.clip();
    paintPattern(g, tier, R);
    // inner bottom caustic light
    var cgm = g.createRadialGradient(R * 0.12, R * 0.52, R * 0.04, R * 0.1, R * 0.48, R * 0.78);
    cgm.addColorStop(0, C(L, 0.5));
    cgm.addColorStop(0.55, C(L, 0.12));
    cgm.addColorStop(1, C(L, 0));
    g.fillStyle = cgm; g.fillRect(-R, -R, R * 2, R * 2);
    // glass thickness vignette
    var vg = g.createRadialGradient(0, 0, R * 0.58, 0, 0, R);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, C(D, 0.42));
    g.fillStyle = vg; g.fillRect(-R, -R, R * 2, R * 2);
    g.restore();

    // glass rim light
    g.lineWidth = R * 0.06;
    g.strokeStyle = 'rgba(255,255,255,0.62)';
    g.beginPath(); g.arc(0, 0, R - R * 0.032, 0, TAU); g.stroke();
    // inner refraction arc (bottom)
    g.lineWidth = R * 0.045;
    g.strokeStyle = C(L, 0.55);
    g.lineCap = 'round';
    g.beginPath(); g.arc(0, -R * 0.02, R * 0.84, Math.PI * 0.2, Math.PI * 0.8); g.stroke();
    // subtle dark edge for separation
    g.lineWidth = R * 0.035;
    g.strokeStyle = C(D, 0.55);
    g.beginPath(); g.arc(0, 0, R, 0, TAU); g.stroke();
  }

  function paintGloss(g, tier) {
    var R = TIER_STYLE[tier].r;
    g.save();
    g.fillStyle = 'rgba(255,255,255,0.66)';
    g.beginPath(); g.ellipse(-R * 0.37, -R * 0.47, R * 0.25, R * 0.13, -0.62, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath(); g.arc(-R * 0.10, -R * 0.66, R * 0.065, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.30)';
    g.lineWidth = R * 0.055;
    g.lineCap = 'round';
    g.beginPath(); g.arc(0, 0, R * 0.84, 0.28, 0.92); g.stroke();
    g.restore();
  }

  function paintFace(g, tier, blink) {
    var R = TIER_STYLE[tier].r;
    var eyeX = R * 0.29, eyeY = 0, eyeR = Math.max(1.25, R * 0.115);
    var ink = 'rgba(36,28,66,0.83)';
    g.save();
    if (blink) {
      g.strokeStyle = ink;
      g.lineWidth = Math.max(1, R * 0.055);
      g.lineCap = 'round';
      g.beginPath(); g.arc(-eyeX, eyeY, eyeR * 0.9, 0.12 * Math.PI, 0.88 * Math.PI); g.stroke();
      g.beginPath(); g.arc(eyeX, eyeY, eyeR * 0.9, 0.12 * Math.PI, 0.88 * Math.PI); g.stroke();
    } else {
      g.fillStyle = ink;
      g.beginPath(); g.ellipse(-eyeX, eyeY, eyeR * 0.82, eyeR * 1.12, 0, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(eyeX, eyeY, eyeR * 0.82, eyeR * 1.12, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.92)';
      g.beginPath(); g.arc(-eyeX - eyeR * 0.22, eyeY - eyeR * 0.38, eyeR * 0.34, 0, TAU); g.fill();
      g.beginPath(); g.arc(eyeX - eyeR * 0.22, eyeY - eyeR * 0.38, eyeR * 0.34, 0, TAU); g.fill();
    }
    // blush
    g.fillStyle = 'rgba(255,105,140,0.30)';
    g.beginPath(); g.ellipse(-eyeX * 1.6, eyeY + R * 0.21, R * 0.13, R * 0.075, 0, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(eyeX * 1.6, eyeY + R * 0.21, R * 0.13, R * 0.075, 0, 0, TAU); g.fill();
    // tiny "ω" mouth
    g.strokeStyle = 'rgba(36,28,66,0.72)';
    g.lineWidth = Math.max(1, R * 0.05);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(-R * 0.14, eyeY + R * 0.20);
    g.quadraticCurveTo(-R * 0.07, eyeY + R * 0.31, 0, eyeY + R * 0.20);
    g.quadraticCurveTo(R * 0.07, eyeY + R * 0.31, R * 0.14, eyeY + R * 0.20);
    g.stroke();
    g.restore();
  }

  function buildSprites() {
    SPRITES = [];
    for (var tier = 0; tier < TIER_COUNT; tier++) {
      var R = TIER_STYLE[tier].r;
      var pad = 6;
      var half = R + pad;
      var size = Math.ceil(half * 2 * SPR);
      var cv = document.createElement('canvas');
      cv.width = size; cv.height = size;
      var g = cv.getContext('2d');
      g.translate(size / 2, size / 2);
      g.scale(SPR, SPR);
      paintOrbBody(g, tier);
      SPRITES.push({ canvas: cv, half: half, size: half * 2 });
    }
  }

  // ---------------------------------------------------------------------------
  // 9. Background decor (stars, bokeh fireflies)
  // ---------------------------------------------------------------------------
  var STARS = [];
  var BOKEH = [];
  (function initDecor() {
    for (var i = 0; i < 92; i++) {
      STARS.push({
        x: Math.random(), y: Math.random() * 0.7, r: rand(0.5, 1.7), a: rand(0.25, 0.9),
        sp: rand(0.4, 1.8), ph: rand(0, TAU), big: Math.random() < 0.13,
        c: Math.random() < 0.2 ? '#ffe9b8' : (Math.random() < 0.5 ? '#d7e6ff' : '#ffffff')
      });
    }
    var cols = ['255,205,140', '255,170,200', '160,220,255', '190,255,210'];
    for (var j = 0; j < 14; j++) {
      BOKEH.push({
        x: Math.random(), y: rand(0.16, 0.92), r: rand(0.035, 0.1), p: rand(0.5, 1.4), ph: rand(0, TAU),
        c: pick(cols), sx: rand(0.3, 0.8), sy: rand(0.3, 0.8)
      });
    }
  })();

  // ---------------------------------------------------------------------------
  // 10. Physics
  // ---------------------------------------------------------------------------
  function spawnOrb(tier, x, y, vx, vy, opts) {
    opts = opts || {};
    var st = TIER_STYLE[tier];
    var o = {
      id: ++orbSeq, tier: tier, r: st.r, mass: st.r * st.r,
      x: x, y: y, vx: vx || 0, vy: vy || 0,
      angle: rand(-0.25, 0.25), angVel: rand(-1.6, 1.6),
      deform: 0, deformV: 0, deformAxis: Math.PI / 2,
      scale: 1, scaleV: 0,
      age: 0, dead: false,
      blinkAt: rand(1.4, 6.5), blinkT: 0
    };
    if (opts.merged) {
      o.scale = 0.45; o.scaleV = 5.5;
      o.deform = 0.28;
      o.angle = rand(-0.4, 0.4);
    }
    return o;
  }

  function physicsStep(dt) {
    var i, j, o;
    // --- integrate ---
    for (i = 0; i < orbs.length; i++) {
      o = orbs[i];
      if (o.dead) continue;
      o.vy += GRAV * dt;
      o.vx *= 1 - 0.12 * dt;
      o.vy *= 1 - 0.04 * dt;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.angle += o.angVel * dt;
      o.angVel *= 1 - 0.9 * dt;
      o.age += dt;
    }

    // --- iterative contact solver (position correction + impulses) ---
    var it;
    for (it = 0; it < SOLVER_ITERS; it++) {
      // walls / floor
      for (i = 0; i < orbs.length; i++) {
        o = orbs[i];
        if (o.dead) continue;
        if (o.x - o.r < 0) {
          o.x = o.r;
          if (o.vx < 0) {
            if (it === 0 && -o.vx > 150) { o.deform = Math.max(o.deform, Math.min(0.2, -o.vx * 0.0003)); o.deformAxis = 0; o.deformV = 0; }
            if (it === 0) sfxEvents.push({ tier: o.tier, speed: -o.vx });
            o.vx = -o.vx * WALL_E;
            o.angVel += o.vy * 0.0006;
          }
        } else if (o.x + o.r > W) {
          o.x = W - o.r;
          if (o.vx > 0) {
            if (it === 0 && o.vx > 150) { o.deform = Math.max(o.deform, Math.min(0.2, o.vx * 0.0003)); o.deformAxis = 0; o.deformV = 0; }
            if (it === 0) sfxEvents.push({ tier: o.tier, speed: o.vx });
            o.vx = -o.vx * WALL_E;
            o.angVel -= o.vy * 0.0006;
          }
        }
        if (o.y + o.r > H) {
          o.y = H - o.r;
          if (o.vy > 0) {
            if (it === 0 && o.vy > 150) { o.deform = Math.max(o.deform, Math.min(0.22, o.vy * 0.0003)); o.deformAxis = Math.PI / 2; o.deformV = 0; }
            if (it === 0) sfxEvents.push({ tier: o.tier, speed: o.vy });
            o.vy = -o.vy * FLOOR_E;
            o.vx *= 0.985;
            o.angVel += o.vx * 0.0006;
          }
        }
        // safety: never let anything escape above the view
        if (o.y - o.r < -140) { o.y = -140 + o.r; if (o.vy < 0) o.vy = 0; }
      }

      // orb-orb collisions
      for (i = 0; i < orbs.length; i++) {
        var a = orbs[i];
        if (a.dead) continue;
        for (j = i + 1; j < orbs.length; j++) {
          var b = orbs[j];
          if (b.dead) continue;
          var dx = b.x - a.x, dy = b.y - a.y;
          var minD = a.r + b.r;
          var d2 = dx * dx + dy * dy;
          if (d2 >= minD * minD) continue;
          var d = Math.sqrt(d2);
          var nx, ny;
          if (d < 0.0001) { nx = 0; ny = 1; d = 0.0001; } else { nx = dx / d; ny = dy / d; }
          var overlap = minD - d;
          var invA = 1 / a.mass, invB = 1 / b.mass, invSum = invA + invB;

          // positional correction (split by inverse mass)
          var corr = (overlap * 0.8) / invSum;
          a.x -= nx * corr * invA; a.y -= ny * corr * invA;
          b.x += nx * corr * invB; b.y += ny * corr * invB;

          // impulse
          var rvx = b.vx - a.vx, rvy = b.vy - a.vy;
          var vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            var e = (vn > -45) ? 0 : PAIR_E;
            var jimp = -(1 + e) * vn / invSum;
            a.vx -= nx * jimp * invA; a.vy -= ny * jimp * invA;
            b.vx += nx * jimp * invB; b.vy += ny * jimp * invB;

            // tangential friction
            var tx = -ny, ty = nx;
            var vt = rvx * tx + rvy * ty;
            var jt = -vt / invSum * FRICTION;
            var jtMax = 0.32 * jimp;
            jt = clamp(jt, -jtMax, jtMax);
            a.vx -= tx * jt * invA; a.vy -= ty * jt * invA;
            b.vx += tx * jt * invB; b.vy += ty * jt * invB;

            // spin from tangential slip
            a.angVel += (vt / a.r) * 0.10;
            b.angVel -= (vt / b.r) * 0.10;

            if (it === 0 && vn < -150) {
              var speed = -vn;
              var amp = Math.min(0.24, speed * 0.00028);
              var axis = Math.atan2(ny, nx);
              if (amp > a.deform) { a.deform = amp; a.deformAxis = axis; a.deformV = 0; }
              if (amp > b.deform) { b.deform = amp; b.deformAxis = axis; b.deformV = 0; }
              if (speed > 240) sfxEvents.push({ tier: a.tier, speed: speed });
            }
          }
        }
      }
    }

    // --- merges ---
    resolveMerges();

    // compact dead orbs
    var anyDead = false;
    for (i = 0; i < orbs.length; i++) if (orbs[i].dead) { anyDead = true; break; }
    if (anyDead) {
      var alive = [];
      for (i = 0; i < orbs.length; i++) if (!orbs[i].dead) alive.push(orbs[i]);
      orbs = alive;
    }
  }

  function resolveMerges() {
    var guard = 0;
    var merged = true;
    while (merged && guard++ < 14) {
      merged = false;
      for (var i = 0; i < orbs.length && !merged; i++) {
        var a = orbs[i];
        if (a.dead) continue;
        for (var j = i + 1; j < orbs.length; j++) {
          var b = orbs[j];
          if (b.dead || b.tier !== a.tier) continue;
          var dx = b.x - a.x, dy = b.y - a.y;
          var rr = a.r + b.r + 0.8;
          if (dx * dx + dy * dy <= rr * rr) {
            mergeOrbs(a, b);
            merged = true;
            break;
          }
        }
      }
    }
  }

  function mergeOrbs(a, b) {
    a.dead = true;
    b.dead = true;
    var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    var vx = (a.vx + b.vx) * 0.5, vy = (a.vy + b.vy) * 0.5;
    onMerge(a.tier, mx, my, vx, vy);
  }

  function onMerge(tier, mx, my, vx, vy) {
    var isSuper = tier === TIER_COUNT - 1;
    var newTier = Math.min(tier + 1, TIER_COUNT - 1);

    // combo
    if (comboTimer > 0) combo = Math.min(combo + 1, COMBO_MAX); else combo = 1;
    comboTimer = COMBO_WINDOW;
    comboPop = 1;

    var gained = MERGE_SCORE[tier] * Math.max(1, combo);
    score += gained;
    dust += MERGE_DUST[tier];

    var fy = my - 4;
    // nudge new floaters upward if a recent one sits nearby, so chain scores stay readable
    for (var fi = 0; fi < floaters.length; fi++) {
      var f0 = floaters[fi];
      if (f0.life > 0.45 && Math.abs(f0.x - mx) < 55 && Math.abs(f0.y - fy) < 30) fy = f0.y - 28;
    }
    floaters.push({
      x: mx, y: fy, text: '+' + fmtNum(gained), combo: combo,
      life: 1.05, max: 1.05, size: 19 + Math.min(10, tier * 1.6) + (combo > 1 ? 4 : 0)
    });

    spawnMergeFX(tier, mx, my, isSuper);

    if (isSuper) {
      sfx.supernova();
      shake = Math.max(shake, 15);
      floaters.push({ x: W / 2, y: H * 0.38, text: t('supernova'), combo: 0, life: 1.5, max: 1.5, size: 34, big: true });
      CG.happytime();
      spawnStarBurst(mx, my, 46);
    } else {
      sfx.merge(newTier, combo);
      shake = Math.max(shake, 1.6 + tier * 1.1 + (combo > 1 ? combo * 0.8 : 0));
      if (newTier === TIER_COUNT - 1) {
        spawnStarBurst(mx, my, 26);
        if (!starAchieved) { starAchieved = true; CG.happytime(); }
      }
      var no = spawnOrb(newTier, mx, my, vx * 0.45, Math.min(vy * 0.3, 0) - 70, { merged: true });
      no.scale = 0.45; no.scaleV = 5.5; no.deform = 0.28;
      orbs.push(no);
    }

    // progression milestones for CrazyGames (endless game: defined milestones)
    if (newTier >= 7) reportProgress(100);
    else if (newTier >= 6) reportProgress(60);
    else if (newTier >= 5) reportProgress(25);

    saveDust();
    updateHUD(score > best, true);
  }

  function spawnMergeFX(tier, x, y, isSuper) {
    var st = TIER_STYLE[Math.min(tier + 1, TIER_COUNT - 1)];
    var n = 12 + tier * 5 + (isSuper ? 26 : 0);
    for (var i = 0; i < n; i++) {
      var a = rand(0, TAU);
      var sp = rand(40, 150 + tier * 42);
      var life = rand(0.45, 0.95);
      particles.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        life: life, max: life,
        r: rand(1.6, 3.5 + tier * 0.55),
        color: i % 3 === 0 ? st.accent : (i % 3 === 1 ? rgbStr(st.light) : rgbStr(st.main)),
        shape: i % 4 === 0 ? 'spark' : 'dot',
        rot: rand(0, TAU), vr: rand(-6, 6), grav: 320
      });
    }
    if (particles.length > 520) particles.splice(0, particles.length - 520);
    rings.push({ x: x, y: y, r0: 8, r1: 44 + tier * 16, life: 0.42, max: 0.42, line: 3 + tier * 0.5, color: rgbStr(st.light, 0.85) });
    flashes.push({ x: x, y: y, r: 34 + tier * 15, life: 0.26, max: 0.26, color: st.light });
    if (rings.length > 24) rings.shift();
    if (flashes.length > 24) flashes.shift();
  }

  function spawnStarBurst(x, y, n) {
    for (var i = 0; i < n; i++) {
      var a = rand(0, TAU), sp = rand(90, 420);
      var life = rand(0.5, 1.2);
      particles.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
        life: life, max: life, r: rand(2, 5),
        color: i % 2 ? '#fff6c9' : '#ffd257', shape: 'spark',
        rot: rand(0, TAU), vr: rand(-8, 8), grav: 180
      });
    }
    rings.push({ x: x, y: y, r0: 10, r1: 190, life: 0.6, max: 0.6, line: 5, color: 'rgba(255,240,190,0.9)' });
  }

  function spawnPoofFX(x, y, tier) {
    var st = TIER_STYLE[tier];
    for (var i = 0; i < 14; i++) {
      var a = rand(0, TAU), sp = rand(30, 190);
      var life = rand(0.35, 0.8);
      particles.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 50,
        life: life, max: life, r: rand(1.4, 3.4 + tier * 0.4),
        color: i % 2 ? rgbStr(st.light) : rgbStr(st.main),
        shape: i % 3 === 0 ? 'spark' : 'dot', rot: rand(0, TAU), vr: rand(-5, 5), grav: 200
      });
    }
    rings.push({ x: x, y: y, r0: 6, r1: 36 + tier * 8, life: 0.34, max: 0.34, line: 2.5, color: rgbStr(st.light, 0.8) });
  }

  // ---------------------------------------------------------------------------
  // 11. Game flow
  // ---------------------------------------------------------------------------
  function pickSpawnTier() {
    var r = Math.random(), acc = 0;
    for (var i = 0; i < SPAWN_TABLE.length; i++) {
      acc += SPAWN_TABLE[i].w;
      if (r < acc) return SPAWN_TABLE[i].tier;
    }
    return 0;
  }

  function startRun() {
    orbs = [];
    particles.length = 0; rings.length = 0; flashes.length = 0; floaters.length = 0; sfxEvents.length = 0;
    score = 0; combo = 0; comboTimer = 0; comboPop = 0;
    dangerTimer = 0; graceTimer = 0.8; dangerTickAt = 0; shake = 0;
    reviveUsedThisRun = false;
    pendingMidgame = false;
    dropCount = 0;
    phase = 'playing';
    held.tier = nextTier;
    nextTier = pickSpawnTier();
    held.x = W / 2; held.renderX = W / 2;
    held.dropCooldown = 0; held.appearT = 1;
    acc = 0;
    hideGameOverUI();
    updateHUD(true);
    drawNextPreview();
    if (hintShown) els.hint.classList.remove('hidden');
    CG.gameplayStart();
  }

  function triggerGameOver() {
    if (phase !== 'playing') return;
    phase = 'gameover';
    sfx.gameOver();
    CG.gameplayStop();
    var isNewBest = score > best;
    if (isNewBest) { best = score; saveBest(); }
    saveDust();
    updateHUD();
    showGameOverUI(isNewBest);
  }

  function showGameOverUI(isNewBest) {
    els.goScore.textContent = fmtNum(score);
    els.goBest.textContent = fmtNum(best);
    els.newBestBadge.classList.toggle('hidden', !isNewBest);
    els.reviveNote.classList.add('hidden');
    els.reviveNote.textContent = '';

    var nowMs = Date.now();
    var canOffer = !reviveUsedThisRun && (nowMs - lastOfferAt >= OFFER_COOLDOWN_MS);

    if (canOffer) {
      lastOfferAt = nowMs;
      CG.storage.set('gjd_offer_at', String(lastOfferAt));
      pendingMidgame = false;
      els.reviveOffer.classList.remove('hidden');
      var adOk = CG.adsSupported('rewarded');
      els.reviveAdBtn.disabled = !adOk;
      els.reviveAdBtn.classList.toggle('hidden', !adOk);
      els.reviveAdBtn.style.display = adOk ? '' : 'none';   // 광고 지면 미설정/미지원 시 버튼 숨김
      var canDust = dust >= REVIVE_COST;
      els.reviveDustBtn.disabled = !canDust;
      els.reviveCost.textContent = String(REVIVE_COST);
      els.reviveHint.textContent = canDust
        ? t('dustAltHint', { n: REVIVE_COST })
        : t('needMoreDust', { n: Math.max(0, REVIVE_COST - dust) });
    } else {
      pendingMidgame = true;
      els.reviveOffer.classList.add('hidden');
      if (reviveUsedThisRun) els.reviveNote.textContent = t('reviveUsed');
      else els.reviveNote.textContent = t('reviveCooldown', { t: fmtTime(OFFER_COOLDOWN_MS - (nowMs - lastOfferAt)) });
      els.reviveNote.classList.remove('hidden');
    }

    els.gameover.classList.remove('hidden');
    setTimeout(function () {
      try {
        var panel = els.gameover.querySelector('.modal-panel');
        if (panel) panel.focus({ preventScroll: true });
      } catch (e) {}
    }, 50);
  }

  function hideGameOverUI() {
    els.gameover.classList.add('hidden');
  }

  function onPlayAgain() {
    if (uiBusy) return;
    sfx.ui();
    hideGameOverUI();
    if (pendingMidgame && CG.adsSupported('interstitial')) {
      pendingMidgame = false;
      runAdFlow('midgame').then(function () { startRun(); });
    } else {
      pendingMidgame = false;
      startRun();
    }
  }

  function onReviveAd() {
    if (uiBusy || phase !== 'gameover') return;
    sfx.ui();
    runAdFlow('rewarded').then(function (result) {
      if (result && result.ok) {
        doRevive(false);
      } else {
        var code = result && result.error && result.error.code;
        els.reviveDustBtn.disabled = dust < REVIVE_COST;
        els.reviveHint.textContent = t(code === 'adblock' ? 'reviveAdBlocked' : 'reviveAdFail');
        els.reviveHint.classList.add('revive-hint');
      }
    });
  }

  function onReviveDust() {
    if (uiBusy || phase !== 'gameover') return;
    if (dust < REVIVE_COST) {
      els.reviveHint.textContent = t('needMoreDust', { n: REVIVE_COST - dust });
      return;
    }
    dust -= REVIVE_COST;
    saveDust();
    updateHUD(false, true);
    sfx.ui();
    doRevive(true);
  }

  function doRevive(byDust) {
    if (phase !== 'gameover') return;
    // clear the orbs that overflowed (danger zone) with a soft poof
    var kept = [];
    for (var i = 0; i < orbs.length; i++) {
      var o = orbs[i];
      if (o.dead) continue;
      if (o.y - o.r < DANGER_Y + 30) {
        spawnPoofFX(o.x, o.y, o.tier);
      } else {
        kept.push(o);
      }
    }
    orbs = kept;
    dangerTimer = 0; graceTimer = 1.5; dangerTickAt = 0;
    reviveUsedThisRun = true;
    pendingMidgame = false;
    phase = 'playing';
    held.dropCooldown = 0.25; held.appearT = 0;
    hideGameOverUI();
    sfx.revive();
    toast(t('reviveSuccess'));
    updateHUD();
    CG.gameplayStart();
  }

  // ---------------------------------------------------------------------------
  // 12. Ad flow (rewarded / midgame) via wrapper
  // ---------------------------------------------------------------------------
  function onAdLifecycle(evt) {
    if (evt === 'start') {
      adPaused = true;
      sfx.adMuted = true;
      showBlocker(CG.info().mode === 'fallback' ? t('adPlaceholder') : t('adPlaying'));
    } else if (evt === 'end') {
      adPaused = false;
      sfx.adMuted = false;
    }
  }

  function runAdFlow(type) {
    return new Promise(function (resolve) {
      if (adBusy) { resolve({ ok: false, error: { code: 'busy' } }); return; }
      adBusy = true; uiBusy = true;
      showBlocker(t('adLoading'));
      function settle(result) {
        adBusy = false; uiBusy = false; adPaused = false; sfx.adMuted = false;
        hideBlocker();
        resolve(result || { ok: false, error: { code: 'other', message: 'no result' } });
      }
      try {
        CG.requestAd(type).then(settle, function () { settle({ ok: false, error: { code: 'other' } }); });
      } catch (e) {
        settle({ ok: false, error: { code: 'other' } });
      }
    });
  }

  function showBlocker(text) {
    els.blockerText.textContent = text;
    els.blocker.classList.remove('hidden');
  }
  function hideBlocker() {
    els.blocker.classList.add('hidden');
  }

  var toastTimer = 0;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    // force reflow so the transition plays again
    void els.toast.offsetWidth;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toast.classList.remove('show');
      setTimeout(function () { els.toast.classList.add('hidden'); }, 260);
    }, 1600);
  }

  // ---------------------------------------------------------------------------
  // 13. HUD helpers
  // ---------------------------------------------------------------------------
  function bump(el) {
    if (!el) return;
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }
  function updateHUD(bumpScore, bumpDust) {
    els.score.textContent = fmtNum(score);
    els.best.textContent = fmtNum(Math.max(best, score));
    els.dust.textContent = fmtNum(dust);
    if (bumpScore) bump(els.score);
    if (bumpDust) bump(els.dust);
  }
  function updateMuteUI() {
    var m = sfx.muted();
    els.muteBtn.classList.toggle('muted', m);
    els.muteBtn.setAttribute('aria-pressed', String(m));
    var label = t(m ? 'soundOff' : 'soundOn');
    els.muteBtn.setAttribute('aria-label', label);
    els.muteBtn.title = label;
  }
  function applyLanguage(loc) {
    var l = String(loc || '').toLowerCase();
    LANG = l.indexOf('ko') === 0 ? 'ko' : 'en';
    document.documentElement.lang = LANG;
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
    }
    var coarse = false;
    try { coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches; } catch (e) {}
    if (els.hintText) els.hintText.textContent = t(coarse ? 'hintTouch' : 'hint');
    updateMuteUI();
  }
  function hideHint() {
    if (!hintShown) return;
    hintShown = false;
    els.hint.classList.add('hidden');
  }

  // ---------------------------------------------------------------------------
  // 14. Input
  // ---------------------------------------------------------------------------
  function clientToWorldX(clientX) {
    var rect = canvas.getBoundingClientRect();
    return ((clientX - rect.left) - tx) / scale;
  }
  function setAim(clientX) {
    var wx = clientToWorldX(clientX);
    var r = TIER_STYLE[held.tier].r;
    held.x = clamp(wx, r + 6, W - r - 6);
  }
  function tryDrop() {
    if (phase !== 'playing' || held.dropCooldown > 0) return;
    var tier = held.tier;
    var r = TIER_STYLE[tier].r;
    var x = clamp(held.x, r + 2, W - r - 2);
    var y = -(r + 20);
    orbs.push(spawnOrb(tier, x, y, 0, 190));
    sfx.drop();
    dropCount++;
    if (dropCount >= 2) hideHint();
    held.dropCooldown = DROP_COOLDOWN;
    held.appearT = 0;
    held.tier = nextTier;
    nextTier = pickSpawnTier();
    var nr = TIER_STYLE[held.tier].r;
    held.x = clamp(held.x, nr + 6, W - nr - 6);
    drawNextPreview();
  }

  function bindInput() {
    canvas.addEventListener('pointerdown', function (e) {
      sfx.unlock();
      if (phase !== 'playing') return;
      try { e.preventDefault(); } catch (err) {}
      setAim(e.clientX);
      if (e.pointerType === 'touch') {
        try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      } else {
        tryDrop();
      }
    }, { passive: false });

    canvas.addEventListener('pointermove', function (e) {
      if (phase !== 'playing') return;
      setAim(e.clientX);
    }, { passive: true });

    canvas.addEventListener('pointerup', function (e) {
      if (e.pointerType === 'touch' && phase === 'playing') {
        setAim(e.clientX);
        tryDrop();
      }
    }, { passive: true });

    canvas.addEventListener('pointercancel', function () {}, { passive: true });

    // keyboard: ←/→ or A/D to slide, Space/Enter/↓ to drop
    window.addEventListener('keydown', function (e) {
      if (phase !== 'playing') return;
      var r = TIER_STYLE[held.tier].r;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        held.x = clamp(held.x - 28, r + 6, W - r - 6);
        e.preventDefault();
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        held.x = clamp(held.x + 28, r + 6, W - r - 6);
        e.preventDefault();
      } else if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 'Enter') {
        e.preventDefault();
        sfx.unlock();
        tryDrop();
      }
    });

    // iOS: revive a suspended AudioContext inside a user gesture
    document.addEventListener('touchend', function () {
      if (sfx.ctx && sfx.ctx.state === 'suspended') {
        try { sfx.ctx.resume().catch(function () {}); } catch (e) {}
      }
    }, { passive: true });

    els.muteBtn.addEventListener('click', function () {
      sfx.unlock();
      sfx.userMuted = !sfx.userMuted;
      CG.storage.set('gjd_muted', sfx.userMuted ? '1' : '0');
      if (!sfx.userMuted) sfx.ui();
      updateMuteUI();
    });

    els.playAgainBtn.addEventListener('click', onPlayAgain);
    els.reviveAdBtn.addEventListener('click', onReviveAd);
    els.reviveDustBtn.addEventListener('click', onReviveDust);

    // block clicks falling through the modal backdrop
    els.gameover.addEventListener('pointerdown', function (e) {
      if (e.target === els.gameover) e.stopPropagation();
    });
  }

  // ---------------------------------------------------------------------------
  // 15. Resize / transform
  // ---------------------------------------------------------------------------
  function resize() {
    if (!els.stage) return;
    var rect = els.stage.getBoundingClientRect();
    cssW = Math.max(1, Math.round(rect.width));
    cssH = Math.max(1, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    scale = Math.min(cssW / VIEW.w, cssH / VIEW.h);
    ox = (cssW - VIEW.w * scale) / 2;
    oy = (cssH - VIEW.h * scale) / 2;
    tx = ox - VIEW.x * scale;
    ty = oy - VIEW.y * scale;
    worldL = (-tx) / scale;
    worldR = (cssW - tx) / scale;
    worldT = (-ty) / scale;
    worldB = (cssH - ty) / scale;
    var r = TIER_STYLE[held.tier].r;
    held.x = clamp(held.x, r + 6, W - r - 6);
  }

  // ---------------------------------------------------------------------------
  // 16. Rendering
  // ---------------------------------------------------------------------------
  function rrPath(c, x, y, w, h, r) {
    var tl, tr, br, bl;
    if (typeof r === 'number') { tl = tr = br = bl = r; }
    else { tl = r[0]; tr = r[1]; br = r[2]; bl = r[3]; }
    var m = Math.min(w, h) / 2;
    tl = Math.min(tl, m); tr = Math.min(tr, m); br = Math.min(br, m); bl = Math.min(bl, m);
    c.beginPath();
    c.moveTo(x + tl, y);
    c.lineTo(x + w - tr, y); c.arcTo(x + w, y, x + w, y + tr, tr);
    c.lineTo(x + w, y + h - br); c.arcTo(x + w, y + h, x + w - br, y + h, br);
    c.lineTo(x + bl, y + h); c.arcTo(x, y + h, x, y + h - bl, bl);
    c.lineTo(x, y + tl); c.arcTo(x, y, x + tl, y, tl);
    c.closePath();
  }
  function jarInteriorPath(c) { rrPath(c, 0, 0, W, H, [4, 4, 44, 44]); }

  function wallPath(c, off, topY) {
    var l = -off, r = W + off, b = H + off, rad = 44 - off;
    c.beginPath();
    c.moveTo(l, topY);
    c.lineTo(l, b - rad);
    c.arcTo(l, b, l + rad, b, rad);
    c.lineTo(r - rad, b);
    c.arcTo(r, b, r, b - rad, rad);
    c.lineTo(r, topY);
  }

  function drawBackground(c, t) {
    var w = cssW, h = cssH;
    var g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#11122c');
    g.addColorStop(0.45, '#1f2354');
    g.addColorStop(0.78, '#3a3268');
    g.addColorStop(1, '#231a34');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);

    // moon
    var mx = w * 0.83, my = h * 0.135, mr = Math.max(14, Math.min(w, h) * 0.058);
    var hg = c.createRadialGradient(mx, my, mr * 0.3, mx, my, mr * 7);
    hg.addColorStop(0, 'rgba(255,240,195,0.34)');
    hg.addColorStop(0.3, 'rgba(255,225,175,0.11)');
    hg.addColorStop(1, 'rgba(255,220,170,0)');
    c.fillStyle = hg;
    c.beginPath(); c.arc(mx, my, mr * 7, 0, TAU); c.fill();
    var mg = c.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, mr * 0.1, mx, my, mr);
    mg.addColorStop(0, '#fffdf0');
    mg.addColorStop(0.65, '#fff1c4');
    mg.addColorStop(1, '#f4d993');
    c.fillStyle = mg;
    c.beginPath(); c.arc(mx, my, mr, 0, TAU); c.fill();
    c.save();
    c.beginPath(); c.arc(mx, my, mr, 0, TAU); c.clip();
    var shg = c.createRadialGradient(mx + mr * 0.55, my - mr * 0.35, mr * 0.2, mx + mr * 0.55, my - mr * 0.35, mr * 1.15);
    shg.addColorStop(0, 'rgba(206,166,98,0.42)');
    shg.addColorStop(0.6, 'rgba(206,166,98,0.12)');
    shg.addColorStop(1, 'rgba(206,166,98,0)');
    c.fillStyle = shg;
    c.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    c.fillStyle = 'rgba(214,180,120,0.30)';
    c.beginPath(); c.arc(mx - mr * 0.35, my + mr * 0.28, mr * 0.22, 0, TAU); c.fill();
    c.beginPath(); c.arc(mx + mr * 0.18, my + mr * 0.42, mr * 0.13, 0, TAU); c.fill();
    c.beginPath(); c.arc(mx - mr * 0.05, my - mr * 0.32, mr * 0.10, 0, TAU); c.fill();
    c.restore();

    // stars
    for (var i = 0; i < STARS.length; i++) {
      var s = STARS[i];
      var tw = 0.55 + 0.45 * Math.sin(t * s.sp + s.ph);
      c.globalAlpha = s.a * tw;
      c.fillStyle = s.c;
      var sx = s.x * w, sy = s.y * h;
      c.beginPath(); c.arc(sx, sy, s.r, 0, TAU); c.fill();
      if (s.big) {
        c.globalAlpha = s.a * tw * 0.7;
        c.fillRect(sx - s.r * 4, sy - 0.5, s.r * 8, 1);
        c.fillRect(sx - 0.5, sy - s.r * 4, 1, s.r * 8);
      }
    }
    c.globalAlpha = 1;

    // drifting bokeh fireflies
    for (var j = 0; j < BOKEH.length; j++) {
      var b = BOKEH[j];
      var bx = (((b.x + Math.sin(t * b.sx + b.ph) * 0.03) % 1) + 1) % 1 * w;
      var by = (((b.y + Math.cos(t * b.sy + b.ph * 1.7) * 0.025) % 1) + 1) % 1 * h;
      var pulse = 0.55 + 0.45 * Math.sin(t * b.p + b.ph * 2.1);
      var R = b.r * Math.min(w, h) * 1.6;
      var bg = c.createRadialGradient(bx, by, 0, bx, by, R);
      bg.addColorStop(0, 'rgba(' + b.c + ',' + (0.30 * pulse) + ')');
      bg.addColorStop(0.4, 'rgba(' + b.c + ',' + (0.10 * pulse) + ')');
      bg.addColorStop(1, 'rgba(' + b.c + ',0)');
      c.fillStyle = bg;
      c.beginPath(); c.arc(bx, by, R, 0, TAU); c.fill();
    }
  }

  function drawShelf(c) {
    var x0 = worldL - 30, x1 = worldR + 30;
    var topY = H + 16;
    var g = c.createLinearGradient(0, topY, 0, topY + 36);
    g.addColorStop(0, '#5c4358');
    g.addColorStop(1, '#33243c');
    c.fillStyle = g;
    c.fillRect(x0, topY, x1 - x0, 36);
    c.fillStyle = 'rgba(255,225,190,0.28)';
    c.fillRect(x0, topY, x1 - x0, 2.5);
    c.strokeStyle = 'rgba(255,220,200,0.07)';
    c.lineWidth = 1.2;
    for (var i = 0; i < 7; i++) {
      var yy = topY + 7 + i * 4.2;
      c.beginPath();
      c.moveTo(x0, yy);
      c.bezierCurveTo(lerp(x0, x1, 0.3), yy + 2, lerp(x0, x1, 0.7), yy - 2, x1, yy);
      c.stroke();
    }
    var fg = c.createLinearGradient(0, topY + 36, 0, worldB + 60);
    fg.addColorStop(0, '#241a2e');
    fg.addColorStop(1, '#120c1a');
    c.fillStyle = fg;
    c.fillRect(x0, topY + 36, x1 - x0, Math.max(10, worldB - topY + 80));

    // jar shadow on the shelf
    c.save();
    c.translate(W / 2, topY + 3);
    c.scale(1, 0.17);
    var sg = c.createRadialGradient(0, 0, 10, 0, 0, W * 0.66);
    sg.addColorStop(0, 'rgba(4,2,12,0.66)');
    sg.addColorStop(0.65, 'rgba(4,2,12,0.3)');
    sg.addColorStop(1, 'rgba(4,2,12,0)');
    c.fillStyle = sg;
    c.beginPath(); c.arc(0, 0, W * 0.66, 0, TAU); c.fill();
    c.restore();
  }

  function drawJarBack(c) {
    c.save();
    jarInteriorPath(c);
    c.clip();
    var g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(170,205,255,0.11)');
    g.addColorStop(0.5, 'rgba(150,190,255,0.055)');
    g.addColorStop(0.85, 'rgba(255,225,180,0.075)');
    g.addColorStop(1, 'rgba(255,235,200,0.13)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);

    var cg = c.createRadialGradient(W / 2, H * 0.95, 10, W / 2, H * 0.95, W * 0.72);
    cg.addColorStop(0, 'rgba(255,214,150,0.22)');
    cg.addColorStop(0.6, 'rgba(255,180,140,0.07)');
    cg.addColorStop(1, 'rgba(255,180,140,0)');
    c.fillStyle = cg;
    c.fillRect(0, 0, W, H);

    var tg = c.createLinearGradient(0, 0, 0, 120);
    tg.addColorStop(0, 'rgba(255,255,255,0.10)');
    tg.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = tg;
    c.fillRect(0, 0, W, 120);

    // inner thickness shadow
    c.strokeStyle = 'rgba(10,10,30,0.30)';
    c.lineWidth = 10;
    jarInteriorPath(c);
    c.stroke();
    c.restore();
  }

  function drawDangerLine(c, t, gameover) {
    var level = clamp(dangerTimer / DANGER_TIME, 0, 1);
    var pulse = 0.5 + 0.5 * Math.sin(t * (3 + level * 7));
    c.save();
    c.setLineDash([7, 9]);
    c.lineDashOffset = -t * 14;
    c.lineWidth = 2 + level * 1.6;
    c.strokeStyle = level > 0.02
      ? 'rgba(255,120,140,' + (0.25 + level * 0.5 + pulse * 0.2) + ')'
      : 'rgba(210,225,255,0.24)';
    c.beginPath();
    c.moveTo(8, DANGER_Y);
    c.lineTo(W - 8, DANGER_Y);
    c.stroke();
    c.setLineDash([]);
    if (level > 0.02 || gameover) {
      var a = gameover ? 0.12 : (0.14 + 0.12 * pulse) * (0.5 + level * 0.5);
      var g = c.createLinearGradient(0, DANGER_Y - 48, 0, DANGER_Y);
      g.addColorStop(0, 'rgba(255,90,120,0)');
      g.addColorStop(1, 'rgba(255,90,120,' + a + ')');
      c.fillStyle = g;
      c.fillRect(0, DANGER_Y - 48, W, 48);
    }
    c.restore();
  }

  function drawGuides(c, t) {
    drawDangerLine(c, t, false);
    if (held.dropCooldown <= 0) {
      var g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(200,235,255,0.17)');
      g.addColorStop(0.6, 'rgba(200,235,255,0.05)');
      g.addColorStop(1, 'rgba(200,235,255,0)');
      c.fillStyle = g;
      c.fillRect(held.x - 1.5, 2, 3, H - 2);
    }
  }

  function drawJarFront(c, t) {
    var T = 16;
    c.save();

    // glass wall band (left, bottom, right)
    var wg = c.createLinearGradient(-T, 0, W + T, 0);
    wg.addColorStop(0, 'rgba(255,255,255,0.42)');
    wg.addColorStop(0.1, 'rgba(196,228,255,0.22)');
    wg.addColorStop(0.5, 'rgba(200,230,255,0.10)');
    wg.addColorStop(0.9, 'rgba(196,228,255,0.22)');
    wg.addColorStop(1, 'rgba(255,255,255,0.40)');
    wallPath(c, T / 2, -4);
    c.strokeStyle = wg;
    c.lineWidth = T;
    c.lineJoin = 'round';
    c.stroke();

    // outer / inner edge lines
    wallPath(c, T - 0.8, -4);
    c.strokeStyle = 'rgba(255,255,255,0.36)';
    c.lineWidth = 1.6;
    c.stroke();
    wallPath(c, 0.8, -4);
    c.strokeStyle = 'rgba(255,255,255,0.48)';
    c.lineWidth = 1.6;
    c.stroke();

    // rim lip
    rrPath(c, -24, -17, W + 48, 20, 10);
    var rg = c.createLinearGradient(0, -17, 0, 3);
    rg.addColorStop(0, 'rgba(255,255,255,0.46)');
    rg.addColorStop(0.55, 'rgba(190,225,255,0.16)');
    rg.addColorStop(1, 'rgba(255,255,255,0.34)');
    c.fillStyle = rg;
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.55)';
    c.lineWidth = 1.6;
    c.stroke();
    rrPath(c, -15, -12.5, W + 30, 8, 4);
    c.strokeStyle = 'rgba(255,255,255,0.22)';
    c.lineWidth = 1.1;
    c.stroke();

    // vertical shine streaks inside the glass
    var sg = c.createLinearGradient(0, 24, 0, H - 50);
    sg.addColorStop(0, 'rgba(255,255,255,0)');
    sg.addColorStop(0.12, 'rgba(255,255,255,0.30)');
    sg.addColorStop(0.7, 'rgba(255,255,255,0.10)');
    sg.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = sg;
    rrPath(c, 8, 24, 9, H - 84, 4.5);
    c.fill();

    var sg2 = c.createLinearGradient(0, 70, 0, H - 110);
    sg2.addColorStop(0, 'rgba(255,255,255,0)');
    sg2.addColorStop(0.2, 'rgba(255,255,255,0.20)');
    sg2.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = sg2;
    rrPath(c, W - 15, 70, 6, H - 190, 3);
    c.fill();

    // rim sparkles
    var tw = 0.6 + 0.4 * Math.sin(t * 2.1);
    drawStar4(c, 14, -12, 6 * tw, 'rgba(255,255,255,0.85)');
    drawStar4(c, W - 12, -13, 4.4 * tw, 'rgba(255,255,255,0.7)');
    drawStar4(c, 12, 44, 3.2 * (1.2 - tw), 'rgba(255,255,255,0.55)');

    c.restore();
  }

  function drawOrb(c, o, t) {
    var sp = SPRITES[o.tier];
    var R = TIER_STYLE[o.tier].r;
    var sc = o.scale;
    if (o.tier === TIER_COUNT - 1) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      var gl = c.createRadialGradient(o.x, o.y, R * 0.4, o.x, o.y, R * 1.6);
      gl.addColorStop(0, 'rgba(255,220,120,0.26)');
      gl.addColorStop(1, 'rgba(255,220,120,0)');
      c.fillStyle = gl;
      c.beginPath(); c.arc(o.x, o.y, R * 1.6, 0, TAU); c.fill();
      c.restore();
    }
    var bodyAngle = o.angle * 0.5;
    c.save();
    c.translate(o.x, o.y);
    c.scale(sc, sc);
    c.rotate(bodyAngle);
    var d = o.deform;
    if (Math.abs(d) > 0.001) {
      var rel = o.deformAxis - bodyAngle;
      c.rotate(rel);
      c.scale(1 - d, 1 + d);
      c.rotate(-rel);
    }
    c.drawImage(sp.canvas, -sp.half, -sp.half, sp.size, sp.size);
    paintGloss(c, o.tier);
    c.restore();

    // upright face
    c.save();
    c.translate(o.x, o.y);
    c.scale(sc, sc);
    paintFace(c, o.tier, o.blinkT > 0);
    c.restore();
  }

  function drawHeldOrb(c, t) {
    var r = TIER_STYLE[held.tier].r;
    var bob = Math.sin(t * 2.4) * 2.2;
    var x = held.renderX;
    var y = -(r + 20) + bob;
    var appear = clamp(held.appearT, 0, 1);
    var sc = appear <= 0 ? 0.001 : Math.max(0.001, easeOutBack(appear));
    var o = { tier: held.tier, x: x, y: y, scale: sc, deform: 0, deformAxis: 0, angle: 0, blinkT: 0 };
    // soft glow
    c.save();
    var g = c.createRadialGradient(x, y, r * 0.4, x, y, r * 1.7);
    g.addColorStop(0, rgbStr(TIER_STYLE[held.tier].light, 0.22));
    g.addColorStop(1, rgbStr(TIER_STYLE[held.tier].light, 0));
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, r * 1.7, 0, TAU); c.fill();
    c.restore();
    drawOrb(c, o, t);
    // blink for held orb (simple timer)
    var blink = (Math.sin(t * 0.9 + 1.3) > 0.995);
    if (blink) {
      c.save();
      c.translate(x, y);
      c.scale(sc, sc);
      paintFace(c, held.tier, true);
      c.restore();
    }
  }

  function drawEffects(c) {
    var i;
    // rings
    for (i = 0; i < rings.length; i++) {
      var r = rings[i];
      var p = 1 - r.life / r.max;
      var rad = lerp(r.r0, r.r1, 1 - Math.pow(1 - p, 2));
      c.globalAlpha = Math.pow(1 - p, 1.4);
      c.strokeStyle = r.color;
      c.lineWidth = r.line * (1 - p) + 0.6;
      c.beginPath(); c.arc(r.x, r.y, rad, 0, TAU); c.stroke();
    }
    c.globalAlpha = 1;

    // flashes (additive)
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (i = 0; i < flashes.length; i++) {
      var f = flashes[i];
      var a = clamp(f.life / f.max, 0, 1);
      var fr = f.r * (1.12 - a * 0.34);
      var fg = c.createRadialGradient(f.x, f.y, 0, f.x, f.y, fr);
      fg.addColorStop(0, rgbStr(f.color, 0.55 * a));
      fg.addColorStop(1, rgbStr(f.color, 0));
      c.fillStyle = fg;
      c.beginPath(); c.arc(f.x, f.y, fr, 0, TAU); c.fill();
    }
    c.restore();

    // particles
    for (i = 0; i < particles.length; i++) {
      var p2 = particles[i];
      var la = clamp(p2.life / p2.max, 0, 1);
      c.globalAlpha = Math.min(1, la * 1.4);
      if (p2.shape === 'spark') {
        c.save();
        c.translate(p2.x, p2.y);
        c.rotate(p2.rot);
        drawStar4(c, 0, 0, p2.r * 2.1, p2.color);
        c.restore();
      } else {
        c.fillStyle = p2.color;
        c.beginPath(); c.arc(p2.x, p2.y, p2.r * (0.5 + 0.5 * la), 0, TAU); c.fill();
      }
    }
    c.globalAlpha = 1;

    // floating score texts
    for (i = 0; i < floaters.length; i++) {
      var fl = floaters[i];
      var fa = clamp(fl.life / fl.max, 0, 1);
      c.save();
      c.globalAlpha = Math.min(1, fa * 1.7);
      c.translate(fl.x, fl.y);
      var fs = 1 + 0.2 * Math.max(0, 1 - (1 - fa) * 4);
      c.scale(fs, fs);
      c.font = '900 ' + fl.size + 'px ' + FONT_STACK;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      c.lineWidth = fl.big ? 8 : 5;
      c.strokeStyle = fl.big ? 'rgba(70,30,10,0.8)' : 'rgba(30,18,60,0.75)';
      c.strokeText(fl.text, 0, 0);
      c.fillStyle = fl.big ? '#ffe680' : '#ffffff';
      c.fillText(fl.text, 0, 0);
      c.restore();
    }
  }

  var FONT_STACK = '"Segoe UI", Roboto, "Liberation Sans", "Helvetica Neue", Arial, "Noto Sans", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';

  function drawCombo(c, time) {
    if (comboTimer <= 0 || combo < 2) return;
    var fadeIn = clamp((COMBO_WINDOW - comboTimer) / 0.1, 0, 1);   // quick pop-in right on the merge
    var fadeOut = clamp(comboTimer / 0.35, 0, 1);
    var a = Math.min(fadeIn, fadeOut);
    if (a <= 0.01) return;
    var pop = 1 + 0.45 * Math.pow(clamp(comboPop, 0, 1), 2);
    var size = 34 + Math.min(combo, 6) * 3.5;
    c.save();
    c.translate(W / 2, DANGER_Y + 34);
    c.scale(pop, pop);
    c.globalAlpha = a;
    c.font = '900 ' + size + 'px ' + FONT_STACK;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = 8;
    c.strokeStyle = 'rgba(40,20,72,0.78)';
    var g = c.createLinearGradient(0, -size * 0.6, 0, size * 0.6);
    g.addColorStop(0, '#fffbe6');
    g.addColorStop(0.5, '#ffe27a');
    g.addColorStop(1, '#ff9f6e');
    var txt = t('combo', { n: combo });
    c.strokeText(txt, 0, 0);
    c.fillStyle = g;
    c.fillText(txt, 0, 0);
    c.restore();
  }

  function drawVignette(c) {
    var g = c.createRadialGradient(cssW / 2, cssH * 0.45, Math.min(cssW, cssH) * 0.35, cssW / 2, cssH * 0.5, Math.max(cssW, cssH) * 0.75);
    g.addColorStop(0, 'rgba(6,6,20,0)');
    g.addColorStop(1, 'rgba(6,6,20,0.45)');
    c.fillStyle = g;
    c.fillRect(0, 0, cssW, cssH);
  }

  function render(tSec) {
    var c = ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    // background in CSS pixels
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBackground(c, tSec);

    // world space (with screen shake)
    var shx = 0, shy = 0;
    if (shake > 0.05) { shx = rand(-1, 1) * shake; shy = rand(-1, 1) * shake; }
    c.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (tx + shx), dpr * (ty + shy));

    drawShelf(c);
    drawJarBack(c);
    if (phase === 'playing') drawGuides(c, tSec);
    else drawDangerLine(c, tSec, true);

    var i;
    for (i = 0; i < orbs.length; i++) {
      if (!orbs[i].dead) drawOrb(c, orbs[i], tSec);
    }
    if (phase === 'playing' && held.dropCooldown <= 0) drawHeldOrb(c, tSec);

    drawJarFront(c, tSec);
    drawEffects(c);
    drawCombo(c, tSec);

    // vignette
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawVignette(c);
  }

  function drawNextPreview() {
    if (!els.nextOrb) return;
    var cv = els.nextOrb;
    var c = cv.getContext('2d');
    var S = cv.width;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, S, S);
    var tier = nextTier;
    var st = TIER_STYLE[tier];
    var sp = SPRITES[tier];
    if (!sp) return;
    var g = c.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S * 0.5);
    g.addColorStop(0, rgbStr(st.light, 0.32));
    g.addColorStop(1, rgbStr(st.light, 0));
    c.fillStyle = g;
    c.beginPath(); c.arc(S / 2, S / 2, S * 0.5, 0, TAU); c.fill();
    var targetR = S * 0.335;
    var sc = targetR / st.r;
    c.save();
    c.translate(S / 2, S / 2);
    c.scale(sc, sc);
    c.drawImage(sp.canvas, -sp.half, -sp.half, sp.size, sp.size);
    paintGloss(c, tier);
    paintFace(c, tier, false);
    c.restore();
  }

  // ---------------------------------------------------------------------------
  // 17. Frame loop
  // ---------------------------------------------------------------------------
  var lastFrameT = 0, acc = 0;

  function drainSfxEvents() {
    if (!sfxEvents.length) return;
    var budget = 3;
    for (var i = 0; i < sfxEvents.length && budget > 0; i++) {
      var ev = sfxEvents[i];
      if (ev.speed > 200 || i === 0) { sfx.tap(ev.tier, ev.speed); budget--; }
    }
    sfxEvents.length = 0;
  }

  function updatePlayTimers(dt) {
    if (held.dropCooldown > 0) {
      held.dropCooldown = Math.max(0, held.dropCooldown - dt);
      if (held.dropCooldown === 0) held.appearT = 0;
    }
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) { comboTimer = 0; combo = 0; }
    }
    if (graceTimer > 0) graceTimer = Math.max(0, graceTimer - dt);

    // danger / overflow detection
    var over = false;
    for (var i = 0; i < orbs.length; i++) {
      var o = orbs[i];
      if (o.dead || o.age < 0.8) continue;
      if (o.y - o.r < DANGER_Y && Math.hypot(o.vx, o.vy) < 150) { over = true; break; }
    }
    if (over && graceTimer <= 0) {
      dangerTimer += dt;
      if (dangerTimer > 1.0 && timeSec > dangerTickAt) {
        dangerTickAt = timeSec + 0.42;
        sfx.danger();
      }
      if (dangerTimer > DANGER_TIME) triggerGameOver();
    } else {
      dangerTimer = Math.max(0, dangerTimer - dt * 1.6);
    }
  }

  var timeSec = 0;

  function updateAnimations(dt) {
    var i;
    // held orb smoothing
    held.renderX = lerp(held.renderX, held.x, 1 - Math.exp(-dt * 26));
    if (Math.abs(held.renderX - held.x) < 0.05) held.renderX = held.x;
    if (held.dropCooldown <= 0) held.appearT = Math.min(1, held.appearT + dt / 0.2);
    if (comboPop > 0) comboPop = Math.max(0, comboPop - dt * 4.5);
    if (shake > 0) shake = Math.max(0, shake - dt * 26);

    // orb springs & blinking
    for (i = 0; i < orbs.length; i++) {
      var o = orbs[i];
      // scale spring (pop-in)
      o.scaleV += (1 - o.scale) * 260 * dt - o.scaleV * 13 * dt;
      o.scale += o.scaleV * dt;
      if (Math.abs(o.scale - 1) < 0.0005 && Math.abs(o.scaleV) < 0.01) { o.scale = 1; o.scaleV = 0; }
      // jelly squash spring
      o.deformV += (-o.deform * 300 - o.deformV * 11) * dt;
      o.deform += o.deformV * dt;
      o.deform = clamp(o.deform, -0.3, 0.34);
      // blink
      if (o.blinkT > 0) o.blinkT -= dt;
      else {
        o.blinkAt -= dt;
        if (o.blinkAt <= 0) { o.blinkT = 0.13; o.blinkAt = rand(2.2, 6.5); }
      }
    }

    // particles
    for (i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.vx *= 1 - 1.2 * dt;
      p.vy *= 1 - 0.6 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    // rings
    for (i = rings.length - 1; i >= 0; i--) {
      rings[i].life -= dt;
      if (rings[i].life <= 0) rings.splice(i, 1);
    }
    // flashes
    for (i = flashes.length - 1; i >= 0; i--) {
      flashes[i].life -= dt;
      if (flashes[i].life <= 0) flashes.splice(i, 1);
    }
    // floaters
    for (i = floaters.length - 1; i >= 0; i--) {
      var f = floaters[i];
      f.life -= dt;
      if (f.life <= 0) { floaters.splice(i, 1); continue; }
      f.y -= (f.big ? 18 : 42) * dt * (0.35 + f.life / f.max);
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!lastFrameT) lastFrameT = now;
    var dt = (now - lastFrameT) / 1000;
    lastFrameT = now;
    if (!(dt > 0)) dt = 1 / 60;
    if (dt > 0.1) dt = 0.1;           // tab-switch / long stall protection
    if (debugFreeze || hostPaused) dt = 0;   // screenshot helper / host pause
    timeSec += dt;

    if (phase === 'playing' && !adPaused && dt > 0) {
      acc += dt;
      var steps = 0;
      while (acc >= SUB_DT && steps < MAX_STEPS) {
        physicsStep(SUB_DT);
        acc -= SUB_DT;
        steps++;
      }
      if (steps >= MAX_STEPS) acc = 0;
      drainSfxEvents();
      updatePlayTimers(dt);
    } else {
      acc = 0;
      sfxEvents.length = 0;
    }

    if (dt > 0) updateAnimations(dt);
    render(timeSec);
  }

  // ---------------------------------------------------------------------------
  // 18. Boot
  // ---------------------------------------------------------------------------
  function applyLocaleFromInfo(info) {
    var loc = navigator.language || 'en';
    if (info && info.mode === 'sdk' && info.locale) loc = info.locale;
    applyLanguage(loc);
  }

  function boot() {
    cacheEls();
    buildSprites();
    applyLanguage(navigator.language || 'en');
    resize();

    CG.init().then(function (info) {
      CG.loadingStart();
      applyLocaleFromInfo(info);

      best = Math.max(0, loadInt('gjd_best', 0));
      dust = Math.max(0, loadInt('gjd_dust', 0));
      lastOfferAt = Math.max(0, loadInt('gjd_offer_at', 0));
      storedProgress = clamp(loadInt('gjd_progress', 0), 0, 100);
      if (storedProgress > 0) CG.reportProgress(storedProgress);

      sfx.userMuted = CG.storage.get('gjd_muted', '0') === '1';
      sfx.sdkMuted = CG.isMuted();
      CG.onMuteChange(function (m) { sfx.sdkMuted = m; updateMuteUI(); });
      CG.onAdEvent(onAdLifecycle);
      CG.onPause(function () { hostPaused = true; sfx.adMuted = true; });
      CG.onResume(function () { hostPaused = false; sfx.adMuted = false; });
      CG.onExit(function () {
        // exit 이벤트: 0.5초 안에 동기 저장만 마칩니다 (SDK가 자동 종료 처리).
        try { saveBest(); saveDust(); CG.storage.set('gjd_offer_at', String(lastOfferAt)); } catch (e) {}
      });

      updateMuteUI();
      updateHUD();

      nextTier = pickSpawnTier();
      held.tier = pickSpawnTier();
      held.x = W / 2; held.renderX = W / 2;
      held.dropCooldown = 0; held.appearT = 1;
      drawNextPreview();

      bindInput();
      window.addEventListener('resize', resize);
      if (window.ResizeObserver) {
        try { new ResizeObserver(resize).observe(els.stage); } catch (e) {}
      }
      window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });

      CG.loadingStop();
      startRun();
      if (hintShown) setTimeout(hideHint, 8000);

      requestAnimationFrame(frame);
    });
  }

  // ---------------------------------------------------------------------------
  // 19. Small debug hooks (harmless; used by automated QA / screenshots)
  // ---------------------------------------------------------------------------
  window.__GJD = {
    get phase() { return phase; },
    get score() { return score; },
    get best() { return best; },
    get dust() { return dust; },
    get orbCount() { return orbs.length; },
    get combo() { return combo; },
    get comboTimer() { return comboTimer; },
    get danger() { return dangerTimer; },
    get heldTier() { return held.tier; },
    get nextTier() { return nextTier; },
    get drops() { return dropCount; },
    get maxSpeed() {
      var m = 0;
      for (var i = 0; i < orbs.length; i++) { var s = Math.hypot(orbs[i].vx, orbs[i].vy); if (s > m) m = s; }
      return m;
    },
    get stackTop() {
      var m = 9999;
      for (var i = 0; i < orbs.length; i++) { var t2 = orbs[i].y - orbs[i].r; if (t2 < m) m = t2; }
      return m;
    },
    get boundsOk() {
      for (var i = 0; i < orbs.length; i++) {
        var o = orbs[i];
        if (o.x < o.r - 1 || o.x > W - o.r + 1 || o.y + o.r > H + 1) return false;
      }
      return true;
    },
    get info() { return CG.info(); },
    get modalOpen() { return !els.gameover.classList.contains('hidden'); },
    get busy() { return uiBusy || adBusy; },
    setTier: function (tier) {
      held.tier = clamp(tier | 0, 0, TIER_COUNT - 1);
      var r = TIER_STYLE[held.tier].r;
      held.x = clamp(held.x, r + 6, W - r - 6);
      drawNextPreview();
    },
    setNextTier: function (tier) { nextTier = clamp(tier | 0, 0, TIER_COUNT - 1); drawNextPreview(); },
    dropAt: function (worldX, tier) {
      if (phase !== 'playing') return false;
      var tr = tier == null ? held.tier : clamp(tier | 0, 0, TIER_COUNT - 1);
      var r = TIER_STYLE[tr].r;
      var x = clamp(worldX, r + 1, W - r - 1);
      orbs.push(spawnOrb(tr, x, -(r + 20), 0, 190));
      sfx.drop();
      return true;
    },
    forceGameOver: function () { if (phase === 'playing') triggerGameOver(); },
    forceOverflow: function () {
      if (phase !== 'playing') return;
      // fill the jar with 3 staggered columns (alt tiers 6 / 4 so nothing merges);
      // the top orbs rest in the danger zone so the real overflow timer can run.
      var cols = [70, 200, 330];
      for (var c = 0; c < cols.length; c++) {
        var tier = 6, guard = 0;
        var y = H - TIER_STYLE[tier].r - 1;
        while (y - TIER_STYLE[tier].r > -10 && guard++ < 14) {
          orbs.push(spawnOrb(tier, cols[c], y, 0, 0));
          var nt = (tier === 6) ? 4 : 6;
          y -= (TIER_STYLE[tier].r + TIER_STYLE[nt].r + 0.5);
          tier = nt;
        }
      }
      graceTimer = 0;
    },
    setFreeze: function (v) { debugFreeze = !!v; },
    worldToScreen: function (wx, wy) {
      var rect = canvas.getBoundingClientRect();
      return { x: rect.left + tx + wx * scale, y: rect.top + ty + wy * scale };
    },
    get layout() { return { cssW: cssW, cssH: cssH, dpr: dpr, scale: scale, tx: tx, ty: ty, ox: ox, oy: oy }; },
    resetSave: function () {
      best = 0; dust = 0; storedProgress = 0; lastOfferAt = 0;
      CG.storage.set('gjd_best', '0'); CG.storage.set('gjd_dust', '0');
      CG.storage.set('gjd_progress', '0'); CG.storage.set('gjd_offer_at', '0');
      updateHUD(true, true);
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
