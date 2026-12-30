/* ============================================================================
 * sdk-wrapper.js — ONE store ONEplay adapter (window.CG) for Glass Jelly Drop
 * ----------------------------------------------------------------------------
 *  Same window.CG surface the game already talks to (see game.js), but the
 *  backend is the official ONE store H5 Game SDK wrapped by onestore-bridge.js
 *  (window.OST):
 *
 *    init / lifecycle   OST.init() → loading progress → OST.startGame()
 *    pause / resume     OST.on('pause' | 'resume')  → hostPaused + mute
 *    exit               OST.on('exit')              → synchronous save (localStorage)
 *    rewarded ad        OST.showRewarded()  (revive)  — only when a placement ID is set
 *    interstitial ad    OST.showInterstitial() (Play Again break)
 *    storage            localStorage (same gjd_* keys as before)
 *
 *  Outside the ONE store app (plain browser / review tool) the bridge reports
 *  "standalone": ads are unavailable, storage is localStorage, nothing breaks.
 *  No other portal SDK (CrazyGames etc.) is loaded or referenced.
 * ========================================================================== */
(function (global) {
  'use strict';

  var state = {
    initialized: false,
    mode: 'standalone',      // 'sdk' (inside ONE store app) | 'standalone'
    env: 'standalone',       // 'onestore' | 'standalone'
    locale: '',
    sdkMuted: false,
    adBusy: false,
    muteListeners: [],
    adListeners: [],
    pauseListeners: [],
    resumeListeners: [],
    exitListeners: []
  };
  var CG = {};

  function safe(fn, fallbackValue) { try { return fn(); } catch (e) { return fallbackValue; } }
  function emit(list, arg) {
    for (var i = 0; i < list.length; i++) safe(function () { list[i](arg); });
  }
  function on(list, fn) { if (typeof fn === 'function') list.push(fn); }

  CG.info = function () { return { mode: state.mode, env: state.env, locale: state.locale }; };
  CG.adsSupported = function (type) {
    type = type === 'rewarded' ? 'rewarded' : 'interstitial';
    return global.OST ? global.OST.adsSupported(type) : false;
  };
  CG.onPause = function (fn) { on(state.pauseListeners, fn); };
  CG.onResume = function (fn) { on(state.resumeListeners, fn); };
  CG.onExit = function (fn) { on(state.exitListeners, fn); };

  /* ------------------------------------------------------------------ init */
  CG.init = function init() {
    if (state.initialized) return Promise.resolve(CG.info());
    state.initialized = true;

    var bridge = global.OST;
    if (!bridge) {
      state.locale = safe(function () { return navigator.language || 'en'; }, 'en');
      return Promise.resolve(CG.info());
    }
    return bridge.init().then(function (info) {
      state.env = info.mode === 'onestore' ? 'onestore' : 'standalone';
      state.mode = info.mode === 'onestore' ? 'sdk' : 'standalone';
      state.locale = info.locale || safe(function () { return navigator.language || 'en'; }, 'en');
      state.sdkMuted = !!(bridge.mode && bridge.mode() === 'onestore' && info.raw && info.raw.ringerSilent);

      bridge.on('pause', function () { emit(state.pauseListeners, {}); });
      bridge.on('resume', function (ev) {
        if (ev && typeof ev.ringerSilent === 'boolean') {
          state.sdkMuted = ev.ringerSilent;
          emit(state.muteListeners, state.sdkMuted);
        }
        emit(state.resumeListeners, ev || {});
      });
      bridge.on('exit', function () { emit(state.exitListeners, {}); });

      bridge.setLoadingProgress(10);
      state.initialized = true;
      return CG.info();
    });
  };

  /* ------------------------------------------------------------ settings */
  CG.isMuted = function () { return state.mode === 'sdk' ? !!state.sdkMuted : false; };
  CG.onMuteChange = function (fn) { on(state.muteListeners, fn); };
  CG.onAdEvent = function (fn) { on(state.adListeners, fn); };

  /* --------------------------------------------------------- game events */
  // No direct equivalent in the ONE store SDK — the SDK's own lifecycle
  // (initializeAsync → setLoadingProgress → startGameAsync, pause/resume/exit)
  // already covers what these hooks reported to the old portal SDK.
  CG.gameplayStart = function () {};
  CG.gameplayStop = function () {};
  CG.happytime = function () {};
  CG.reportProgress = function () {};

  CG.loadingStart = function () {
    if (global.OST) global.OST.setLoadingProgress(20);
  };
  CG.loadingStop = function () {
    if (global.OST) {
      global.OST.setLoadingProgress(100);
      global.OST.startGame();
      global.OST.preloadAds();
    }
  };

  /* ------------------------------------------------------------------ ads
   * requestAd('rewarded' | 'midgame') → Promise<{ok:boolean, error?:{code,message}}>
   *   'rewarded'  → ONEstore rewarded ad (revive)
   *   'midgame'   → ONEstore interstitial ad (shown on Play Again after a break)
   * Emits 'start' on onAdEvent listeners right before asking the SDK, and
   * 'end' when the SDK call settles (the SDK itself also sends pause/resume
   * around the ad, which the game handles through onPause/onResume).
   * ------------------------------------------------------------------------ */
  CG.requestAd = function (type) {
    type = type === 'rewarded' ? 'rewarded' : 'midgame';
    var kind = type === 'rewarded' ? 'rewarded' : 'interstitial';
    return new Promise(function (resolve) {
      if (state.adBusy) {
        resolve({ ok: false, error: { code: 'busy', message: 'ad request already in progress' } });
        return;
      }
      if (!CG.adsSupported(kind)) {
        resolve({ ok: false, error: { code: 'unavailable', message: 'no placement / ads not supported' } });
        return;
      }
      state.adBusy = true;
      emit(state.adListeners, 'start');

      function finish(result) {
        state.adBusy = false;
        emit(state.adListeners, 'end');
        resolve(result);
      }

      var p = kind === 'rewarded' ? global.OST.showRewarded() : global.OST.showInterstitial();
      Promise.resolve(p).then(function (result) {
        if (!result) { finish({ ok: false, error: { code: 'other' } }); return; }
        if (kind === 'rewarded') {
          if (result.status === 'rewarded') finish({ ok: true });
          else if (result.status === 'dismissed') finish({ ok: false, error: { code: 'dismissed' } });
          else finish({ ok: false, error: { code: result.reason || 'no_fill' } });
        } else {
          // Interstitial: 'completed' or 'failed' — the game goes on either way.
          if (result.status === 'completed') finish({ ok: true });
          else finish({ ok: false, error: { code: result.reason || 'no_fill' } });
        }
      }, function () {
        finish({ ok: false, error: { code: 'other' } });
      });
    });
  };

  /* -------------------------------------------------------------- storage */
  CG.storage = {
    get: function (key, def) {
      var v = safe(function () { return global.localStorage.getItem(key); }, null);
      return (v === null || v === undefined) ? def : v;
    },
    set: function (key, value) {
      safe(function () { global.localStorage.setItem(key, String(value)); });
    }
  };

  global.CG = CG;
})(window);
