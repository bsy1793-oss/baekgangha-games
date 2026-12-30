/* ============================================================================
 * onestore-bridge.js — ONE store H5 Game SDK v1.2.0 adapter (safe wrapper)
 * ----------------------------------------------------------------------------
 *  Wraps the official ONE store H5 Game SDK ("원스토어 웹게임 Web SDK") so the
 *  games can run both:
 *    • inside the ONE store app on ONEplay (원플레이) WebView — full lifecycle
 *      (initializeAsync → setLoadingProgress → startGameAsync), pause / resume /
 *      exit events, Android back key, rewarded / interstitial ads
 *    • anywhere else (local browser, review tool, no network) — the adapter
 *      silently falls back to "standalone" mode: no ads, localStorage only,
 *      visibilitychange as a pause/resume hint. No error is ever thrown.
 *
 *  Official references (checked 2026-12-31):
 *    - Web SDK guide   https://onestore-dev.gitbook.io/dev/tools/web-sdk
 *    - Lifecycle       https://onestore-dev.gitbook.io/dev/tools/web-sdk/lifecycle
 *    - IAA             https://onestore-dev.gitbook.io/dev/tools/web-sdk/iaa
 *    - Release notes   https://onestore-dev.gitbook.io/dev/tools/web-sdk/releasenote (v1.2.0)
 *    - pre (iframe/CSP, placementId) https://onestore-dev.gitbook.io/dev/tools/web-sdk/pre
 *
 *  Exposed API — window.OST:
 *    OST.init()                 → Promise<{mode:'onestore'|'standalone', locale, raw}>
 *    OST.mode()                 → 'onestore' | 'standalone'
 *    OST.locale()               → BCP-47 string ('ko-KR', …)
 *    OST.on('pause'|'resume'|'exit', fn)
 *    OST.setBackHandler(fn)     → sync fn returning true when the game consumed the back key
 *    OST.setLoadingProgress(n)  → 0..100
 *    OST.startGame()            → Promise (startGameAsync; resolves even in standalone mode)
 *    OST.adsSupported(type)     → 'rewarded' | 'interstitial'
 *    OST.showRewarded()         → Promise<{status:'rewarded'|'dismissed'|'failed', reason?, requestId?}>
 *    OST.showInterstitial()     → Promise<{status:'completed'|'failed', reason?}>
 *    OST.safeArea()             → {top,bottom,left,right} in px (0 in standalone mode)
 *
 *  Placement IDs come from window.ONESTORE_CONFIG (onestore-config.js). While a
 *  placement ID is empty, ads are OFF and every ad call resolves "failed" with
 *  reason "not_configured" — the game keeps working without dead buttons.
 * ========================================================================== */
(function (global) {
  'use strict';

  var CFG = global.ONESTORE_CONFIG || {};
  var SDK_URL = CFG.sdkUrl || ('https://h5sdk.onestore.net/lib/' + (CFG.sdkVersion || 'v1.2.0') + '/onestore-h5-sdk.min.js');

  var state = {
    sdk: null,
    mode: 'standalone',        // 'onestore' | 'standalone'
    locale: '',
    info: null,
    ringerSilent: false,
    safeArea: { top: 0, bottom: 0, left: 0, right: 0 },
    pauseListeners: [],
    resumeListeners: [],
    exitListeners: [],
    backHandler: null,
    loading: 0,
    started: false
  };

  var OST = {};

  function safe(fn, dflt) { try { return fn(); } catch (e) { return dflt; } }
  function emit(list, arg) {
    for (var i = 0; i < list.length; i++) safe(function () { list[i](arg); });
  }
  function addUnique(list, fn) { if (typeof fn === 'function' && list.indexOf(fn) < 0) list.push(fn); }

  /* ------------------------------------------------------------- getters */
  OST.mode = function () { return state.mode; };
  OST.locale = function () { return state.locale; };
  OST.safeArea = function () { return state.safeArea; };
  OST.sdkVersion = function () { return (CFG.sdkVersion || 'v1.2.0'); };

  /* ------------------------------------------------------------- events */
  OST.on = function (evt, fn) {
    if (evt === 'pause') addUnique(state.pauseListeners, fn);
    else if (evt === 'resume') addUnique(state.resumeListeners, fn);
    else if (evt === 'exit') addUnique(state.exitListeners, fn);
  };
  OST.setBackHandler = function (fn) { state.backHandler = (typeof fn === 'function') ? fn : null; };

  /* ------------------------------------------------------------- loading */
  OST.setLoadingProgress = function (pct) {
    pct = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    state.loading = pct;
    if (state.mode === 'onestore' && state.sdk) {
      safe(function () { state.sdk.setLoadingProgress(pct); });
    }
  };

  OST.startGame = function () {
    if (state.started) return Promise.resolve(true);
    state.started = true;
    if (state.mode === 'onestore' && state.sdk) {
      return Promise.resolve(safe(function () { return state.sdk.startGameAsync(); }, null))
        .then(function () { return true; }, function () { return false; });
    }
    return Promise.resolve(true);
  };

  /* ------------------------------------------------------------- ads */
  function placementFor(type) {
    var key = type === 'rewarded' ? 'rewardedPlacementId' : 'interstitialPlacementId';
    return String(CFG[key] || '').trim();
  }

  OST.adsSupported = function (type) {
    if (state.mode !== 'onestore' || !state.sdk || !state.sdk.ads) return false;
    if (!placementFor(type)) return false;
    return !!safe(function () { return state.sdk.ads.isSupported(type); }, false);
  };

  OST.preloadAds = function () {
    if (OST.adsSupported('rewarded')) safe(function () { state.sdk.ads.loadRewarded({ placementId: placementFor('rewarded') }); });
    if (OST.adsSupported('interstitial')) safe(function () { state.sdk.ads.loadInterstitial({ placementId: placementFor('interstitial') }); });
  };

  function newRequestId() {
    return 'ost-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  // No game server → confirm the reward receipt through the ad server
  // (getRewardStatusAsync, guide 04): poll every 2 s, up to 30 s.
  function confirmReward(requestId) {
    return new Promise(function (resolve) {
      var supported = safe(function () { return state.sdk.ads.isSupported('getRewardStatus'); }, false);
      if (!supported) { resolve(true); return; } // app version without the query: trust the "rewarded" signal
      var deadline = Date.now() + 30000;
      (function poll() {
        Promise.resolve(safe(function () { return state.sdk.ads.getRewardStatusAsync(requestId); }, null))
          .then(function (r) {
            if (r && r.status === 'received') { resolve(true); return; }
            if (r && r.status === 'failed') { resolve(false); return; }
            if (Date.now() >= deadline) { resolve(false); return; }
            setTimeout(poll, 2000);
          }, function () { resolve(false); });
      })();
    });
  }

  OST.showRewarded = function () {
    if (!OST.adsSupported('rewarded')) return Promise.resolve({ status: 'failed', reason: 'not_configured' });
    var requestId = newRequestId();
    return Promise.resolve(safe(function () {
      return state.sdk.ads.showRewardedAsync({ placementId: placementFor('rewarded'), requestId: requestId });
    }, null)).then(function (res) {
      if (!res) return { status: 'failed', reason: 'no_result', requestId: requestId };
      if (res.status !== 'rewarded') {
        return { status: res.status || 'failed', reason: res.reason, requestId: res.requestId || requestId };
      }
      return confirmReward(requestId).then(function (ok) {
        if (ok) return { status: 'rewarded', requestId: requestId };
        return { status: 'failed', reason: 'reward_not_confirmed', requestId: requestId };
      });
    }, function (e) {
      return { status: 'failed', reason: (e && e.reason) || 'error', requestId: requestId };
    });
  };

  OST.showInterstitial = function () {
    if (!OST.adsSupported('interstitial')) return Promise.resolve({ status: 'failed', reason: 'not_configured' });
    return Promise.resolve(safe(function () {
      return state.sdk.ads.showInterstitialAsync({ placementId: placementFor('interstitial') });
    }, null)).then(function (res) {
      return res || { status: 'failed', reason: 'no_result' };
    }, function (e) {
      return { status: 'failed', reason: (e && e.reason) || 'error' };
    });
  };

  /* ------------------------------------------------------------- safe area */
  function applySafeArea(sa) {
    var a = sa || {};
    state.safeArea = {
      top: Math.max(0, Number(a.top) || 0),
      bottom: Math.max(0, Number(a.bottom) || 0),
      left: Math.max(0, Number(a.left) || 0),
      right: Math.max(0, Number(a.right) || 0)
    };
    var root = global.document && global.document.documentElement;
    if (!root) return;
    root.style.setProperty('--ost-sa-top', state.safeArea.top + 'px');
    root.style.setProperty('--ost-sa-bottom', state.safeArea.bottom + 'px');
    root.style.setProperty('--ost-sa-left', state.safeArea.left + 'px');
    root.style.setProperty('--ost-sa-right', state.safeArea.right + 'px');
  }

  /* ------------------------------------------------------------- standalone lifecycle */
  function wireStandaloneLifecycle() {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') emit(state.pauseListeners, { reason: 'background' });
      else emit(state.resumeListeners, {});
    });
    global.addEventListener('pagehide', function () { emit(state.exitListeners, {}); });
  }

  /* ------------------------------------------------------------- init */
  OST.init = function () {
    if (OST._promise) return OST._promise;
    OST._promise = new Promise(function (resolve) {
      var navLocale = safe(function () { return navigator.language || (navigator.languages && navigator.languages[0]); }, '') || 'ko-KR';
      state.locale = String(navLocale);

      function finishStandalone(withDom) {
        state.mode = 'standalone';
        state.sdk = null;
        if (withDom) wireStandaloneLifecycle();
        resolve({ mode: 'standalone', locale: state.locale, raw: null });
      }

      // 1) Load the official SDK module (ESM) from the ONE store CDN.
      var importPromise;
      try {
        importPromise = import(SDK_URL);
      } catch (e) {
        finishStandalone(true);
        return;
      }

      Promise.resolve(importPromise).then(function (mod) {
        var createSDK = mod && mod.createSDK;
        var sdk = null;
        if (typeof createSDK === 'function') sdk = safe(function () { return createSDK(); }, null);
        if (!sdk) { finishStandalone(true); return; }

        // 2) Register listeners BEFORE initializeAsync (guide 03).
        safe(function () {
          sdk.on('pause', function (ev) { emit(state.pauseListeners, ev || {}); });
          sdk.on('resume', function (ev) {
            if (ev && typeof ev.ringerSilent === 'boolean') state.ringerSilent = ev.ringerSilent;
            emit(state.resumeListeners, ev || {});
          });
          sdk.on('exit', function () { emit(state.exitListeners, {}); });
          sdk.onBackPressed(function () {
            if (!state.backHandler) return false;
            var consumed = safe(function () { return state.backHandler(); }, false);
            return consumed === true;
          });
        });

        // 3) Handshake with the ONE store host page.
        Promise.resolve(safe(function () { return sdk.initializeAsync(); }, null))
          .then(function (info) {
            if (!info || info.err) {
              // Opened in a normal browser: the SDK keeps its own browser
              // visibility listeners on this instance (pause/resume/exit still fire).
              state.mode = 'standalone';
              state.sdk = null;
              resolve({ mode: 'standalone', locale: state.locale, raw: info || null });
              return;
            }
            state.sdk = sdk;
            state.mode = 'onestore';
            state.info = info;
            // UI language: userLanguage first, then locale (guide 03).
            var l = info.userLanguage || info.locale || navLocale;
            state.locale = String(l);
            state.ringerSilent = !!info.ringerSilent;
            applySafeArea(info.safeArea);
            resolve({ mode: 'onestore', locale: state.locale, raw: info });
          }, function () {
            state.mode = 'standalone';
            state.sdk = null;
            resolve({ mode: 'standalone', locale: state.locale, raw: null });
          });
      }, function () {
        // CDN unreachable (offline / blocked): pure standalone mode.
        finishStandalone(true);
      });
    });
    return OST._promise;
  };

  global.OST = OST;
})(window);
