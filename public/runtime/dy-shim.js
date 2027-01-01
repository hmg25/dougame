/**
 * DouGame Browser Runtime Shim for Douyin Xiaozhan (抖音小站) H5 Interactive Games
 * Loaded BEFORE douyin-interact-bridge-sdk.js so the official SDK binds cleanly
 * to window.tt, while also exposing a fallback window.dy for standalone projects.
 */
(function (root) {
  'use strict';
  if (root.__DOUGAME_DY_SHIM__) return;
  root.__DOUGAME_DY_SHIM__ = true;

  var params = new URLSearchParams(root.location ? root.location.search : '');
  var gameId =
    (root.__DOUGAME_CONFIG__ && root.__DOUGAME_CONFIG__.slug) ||
    params.get('game') ||
    (root.location ? root.location.pathname.replace(/[^a-zA-Z0-9_-]/g, '_') : 'dougame_local');

  var currentScene = params.get('scene') === 'detail' ? 'detail' : 'feed';
  var feedReadyReported = false;
  var muted = false;
  var audioElements = new Set();
  var audioContexts = new Set();

  var containerListeners = Object.create(null);
  var safeAreaListeners = new Set();
  var showListeners = new Set();
  var hideListeners = new Set();
  var memoryListeners = new Set();

  function postParent(payload) {
    try {
      if (root.parent && root.parent !== root) {
        root.parent.postMessage(Object.assign({ source: 'dougame-shim', gameId: gameId }, payload), '*');
      }
    } catch (_) {}
  }

  function getViewport() {
    var w = Math.max(1, root.innerWidth || (root.document && root.document.documentElement.clientWidth) || 390);
    var h = Math.max(1, root.innerHeight || (root.document && root.document.documentElement.clientHeight) || 844);
    return { w: w, h: h };
  }

  function buildSystemInfo() {
    var vp = getViewport();
    var rect = { left: 0, top: 0, right: vp.w, bottom: vp.h, width: vp.w, height: vp.h };
    return {
      platform: 'web',
      brand: 'DouGame',
      model: 'WebStage',
      pixelRatio: root.devicePixelRatio || 1,
      screenWidth: vp.w,
      screenHeight: vp.h,
      windowWidth: vp.w,
      windowHeight: vp.h,
      statusBarHeight: 0,
      deviceOrientation: vp.w > vp.h ? 'landscape' : 'portrait',
      safeArea: rect,
      avoidAreas: [],
    };
  }

  function emitSafeArea() {
    var info = buildSystemInfo();
    var payload = { safeArea: info.safeArea, avoidAreas: info.avoidAreas };
    safeAreaListeners.forEach(function (fn) {
      try { fn(payload); } catch (e) { console.error('[DouGame Shim] safeArea error', e); }
    });
  }

  function emitScene(nextScene) {
    if (nextScene !== 'feed' && nextScene !== 'detail') return;
    currentScene = nextScene;
    var list = containerListeners.sceneChange;
    if (list) {
      Array.from(list).forEach(function (fn) {
        try { fn({ scene: currentScene }); } catch (e) { console.error('[DouGame Shim] sceneChange error', e); }
      });
    }
    emitSafeArea();
    postParent({ type: 'dougame:scene', scene: currentScene });
  }

  function emitReady(costTime) {
    if (feedReadyReported) return;
    feedReadyReported = true;
    postParent({ type: 'dougame:ready', costTime: costTime || 0, scene: currentScene });
  }

  function applyMute(flag) {
    muted = !!flag;
    audioElements.forEach(function (el) {
      try { el.muted = muted; } catch (_) {}
    });
    audioContexts.forEach(function (ctx) {
      try {
        if (muted && ctx.state === 'running' && ctx.suspend) ctx.suspend();
        else if (!muted && ctx.state === 'suspended' && ctx.resume) ctx.resume();
      } catch (_) {}
    });
  }

  // Intercept Web Audio Contexts to support PlayStage mute toggle
  var NativeAudioContext = root.AudioContext || root.webkitAudioContext;
  if (NativeAudioContext) {
    var WrappedAudioContext = function () {
      var ctx = new NativeAudioContext();
      audioContexts.add(ctx);
      if (muted && ctx.suspend) {
        try { ctx.suspend(); } catch (_) {}
      }
      return ctx;
    };
    WrappedAudioContext.prototype = NativeAudioContext.prototype;
    try {
      root.AudioContext = WrappedAudioContext;
      if (root.webkitAudioContext) root.webkitAudioContext = WrappedAudioContext;
    } catch (_) {}
  }

  function bindDomEvent(target, addName, removeName, domEvent, mapFn) {
    var map = new Map();
    target[addName] = function (cb) {
      if (typeof cb !== 'function' || map.has(cb)) return;
      var handler = function (ev) {
        try { cb(mapFn ? mapFn(ev) : ev); } catch (e) { console.error('[DouGame Shim]', addName, e); }
      };
      map.set(cb, handler);
      root.addEventListener(domEvent, handler, { passive: true });
    };
    target[removeName] = function (cb) {
      if (!cb) {
        map.forEach(function (h) { root.removeEventListener(domEvent, h); });
        map.clear();
        return;
      }
      var h = map.get(cb);
      if (h) {
        root.removeEventListener(domEvent, h);
        map.delete(cb);
      }
    };
  }

  function touchInfo(t) {
    return {
      identifier: t.identifier,
      screenX: t.clientX,
      screenY: t.clientY,
      clientX: t.clientX,
      clientY: t.clientY,
      pageX: t.pageX,
      pageY: t.pageY,
    };
  }

  function createBrowserAudio() {
    var el = root.document.createElement('audio');
    el.muted = muted;
    audioElements.add(el);
    var listeners = Object.create(null);
    var api = {
      play: function () {
        el.muted = muted;
        var p = el.play();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      },
      pause: function () { el.pause(); },
      stop: function () { el.pause(); el.currentTime = 0; },
      seek: function (s) { el.currentTime = s; },
      destroy: function () {
        audioElements.delete(el);
        el.pause();
        el.removeAttribute('src');
        el.load();
      },
      get buffered() { return el.buffered && el.buffered.length ? el.buffered.end(0) : 0; },
    };
    ['src', 'autoplay', 'volume', 'loop', 'currentTime', 'duration', 'paused'].forEach(function (prop) {
      Object.defineProperty(api, prop, {
        get: function () { return el[prop]; },
        set: function (v) { el[prop] = v; },
      });
    });
    ['Play', 'Pause', 'Ended', 'Canplay', 'Error', 'TimeUpdate', 'Stop', 'Waiting', 'Seeking', 'Seeked'].forEach(function (evName) {
      var dom = evName.toLowerCase();
      listeners[evName] = new Set();
      api['on' + evName] = function (cb) {
        if (typeof cb === 'function') {
          listeners[evName].add(cb);
          el.addEventListener(dom, cb);
        }
      };
      api['off' + evName] = function (cb) {
        if (!cb) {
          listeners[evName].forEach(function (fn) { el.removeEventListener(dom, fn); });
          listeners[evName].clear();
        } else {
          listeners[evName].delete(cb);
          el.removeEventListener(dom, cb);
        }
      };
    });
    return api;
  }

  function createBrowserVideo(onScreen) {
    var el = root.document.createElement('video');
    el.playsInline = true;
    el.muted = muted;
    audioElements.add(el);
    if (onScreen && root.document.body) {
      el.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none';
      root.document.body.appendChild(el);
    }
    el.paintTo = function (canvas, dx, dy, sx, sy, sw, sh) {
      var ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
      if (!ctx || el.readyState < 2 || el.videoWidth <= 0 || el.videoHeight <= 0) return;
      if (!(sw > 0) || !(sh > 0)) return;
      ctx.drawImage(el, sx, sy, sw, sh, dx, dy, sw, sh);
    };
    el.destroy = function () {
      audioElements.delete(el);
      el.pause();
      el.removeAttribute('src');
      el.load();
      el.remove();
    };
    return el;
  }

  // LocalStorage-backed Cloud Archive handler matching Douyin Xiaozhan archive gateway contract
  function handleArchiveRequest(opts) {
    var url = String(opts.url || '');
    var data = opts.data || {};
    var itemId = String(data.item_id || gameId);
    var storageKey = 'dougame:archive:' + itemId;
    var now = Date.now();
    try {
      if (url.indexOf('/archive/save') !== -1) {
        var record = { archive: String(data.archive || ''), update_time: now };
        root.localStorage.setItem(storageKey, JSON.stringify(record));
        if (opts.success) {
          opts.success({
            statusCode: 200,
            header: {},
            data: { BaseResp: { StatusCode: 0, StatusMessage: 'ok' }, update_time: now },
          });
        }
        return true;
      }
      if (url.indexOf('/archive/get') !== -1) {
        var raw = root.localStorage.getItem(storageKey);
        var parsed = raw ? JSON.parse(raw) : null;
        if (opts.success) {
          opts.success({
            statusCode: 200,
            header: {},
            data: {
              BaseResp: { StatusCode: 0, StatusMessage: 'ok' },
              exist: !!parsed,
              archive: parsed ? parsed.archive : null,
              update_time: parsed ? parsed.update_time : null,
            },
          });
        }
        return true;
      }
    } catch (err) {
      if (opts.fail) opts.fail({ errMsg: String(err && err.message || err) });
      return true;
    }
    return false;
  }

  var mainCanvas = null;
  var tt = {
    getSystemInfoSync: buildSystemInfo,
    onSafeAreaChange: function (cb) { if (typeof cb === 'function') safeAreaListeners.add(cb); },
    offSafeAreaChange: function (cb) { if (cb) safeAreaListeners.delete(cb); else safeAreaListeners.clear(); },
    onGameContainerEvent: function (eventName, cb) {
      if (typeof cb !== 'function') return;
      if (!containerListeners[eventName]) containerListeners[eventName] = new Set();
      containerListeners[eventName].add(cb);
      if (eventName === 'sceneChange') {
        try { cb({ scene: currentScene }); } catch (_) {}
      }
    },
    offGameContainerEvent: function (eventName, cb) {
      var list = containerListeners[eventName];
      if (!list) return;
      if (cb) list.delete(cb); else list.clear();
    },
    callGameContainerMethod: function (opts) {
      opts = opts || {};
      var method = opts.method;
      if (method === 'getLongArticleInfo') {
        if (opts.success) opts.success({ data: { aid: gameId } });
        return;
      }
      if (method === 'enterDetail') {
        emitScene('detail');
        if (opts.success) opts.success({ ok: true });
        return;
      }
      if (method === 'setBtnVisibility') {
        var show = !!(opts.params && opts.params.show);
        postParent({ type: 'dougame:btnVisibility', show: show });
        if (opts.success) opts.success({ ok: true });
        return;
      }
      if (opts.success) opts.success({ ok: true });
    },
    reportScene: function (opts) {
      opts = opts || {};
      emitReady(opts.costTime || 0);
      if (opts.success) opts.success({ errMsg: 'reportScene:ok' });
    },
    request: function (opts) {
      opts = opts || {};
      if (handleArchiveRequest(opts)) return;
      if (typeof root.fetch === 'function' && opts.url) {
        root.fetch(opts.url, {
          method: opts.method || 'GET',
          headers: opts.header || {},
          body: opts.method && opts.method !== 'GET' ? (typeof opts.data === 'string' ? opts.data : JSON.stringify(opts.data || {})) : undefined,
        })
          .then(function (res) {
            return res.text().then(function (txt) {
              var body = txt;
              if (opts.dataType !== 'text') {
                try { body = JSON.parse(txt); } catch (_) {}
              }
              if (opts.success) opts.success({ statusCode: res.status, data: body, header: {} });
            });
          })
          .catch(function (err) {
            if (opts.fail) opts.fail({ errMsg: String(err && err.message || 'request:fail') });
          });
      } else if (opts.fail) {
        opts.fail({ errMsg: 'request:fail unavailable' });
      }
    },
    createCanvas: function () {
      if (mainCanvas) return root.document.createElement('canvas');
      mainCanvas = root.document.querySelector('canvas');
      if (!mainCanvas) {
        mainCanvas = root.document.createElement('canvas');
        var vp = getViewport();
        mainCanvas.width = vp.w;
        mainCanvas.height = vp.h;
        if (root.document.body) root.document.body.appendChild(mainCanvas);
      }
      return mainCanvas;
    },
    createImage: function () { return root.document.createElement('img'); },
    createVideo: function () { return createBrowserVideo(true); },
    createOffscreenVideo: function () { return createBrowserVideo(false); },
    createInnerAudioContext: createBrowserAudio,
    getAudioContext: function () {
      var Ctx = root.AudioContext || root.webkitAudioContext;
      if (!Ctx) return null;
      var ctx = new Ctx();
      ctx.createAudio = function () {
        var a = root.document.createElement('audio');
        a.muted = muted;
        audioElements.add(a);
        return a;
      };
      return ctx;
    },
    loadFont: function (src) {
      try {
        var family = 'DouGameFont_' + Math.random().toString(36).slice(2, 8);
        if (root.FontFace && src) {
          var ff = new root.FontFace(family, 'url(' + src + ')');
          ff.load().then(function (loaded) { root.document.fonts.add(loaded); }).catch(function () {});
        }
        return family;
      } catch (_) { return ''; }
    },
    setPreferredFramesPerSecond: function () {},
    onShow: function (cb) { if (typeof cb === 'function') showListeners.add(cb); },
    offShow: function (cb) { if (cb) showListeners.delete(cb); else showListeners.clear(); },
    onHide: function (cb) { if (typeof cb === 'function') hideListeners.add(cb); },
    offHide: function (cb) { if (cb) hideListeners.delete(cb); else hideListeners.clear(); },
    onMemoryWarning: function (cb) { if (typeof cb === 'function') memoryListeners.add(cb); },
    offMemoryWarning: function (cb) { if (cb) memoryListeners.delete(cb); else memoryListeners.clear(); },
    triggerGC: function () {},
    vibrateShort: function (opts) {
      try { if (root.navigator && root.navigator.vibrate) root.navigator.vibrate(15); } catch (_) {}
      if (opts && opts.success) opts.success({ errMsg: 'vibrateShort:ok' });
    },
    vibrateLong: function (opts) {
      try { if (root.navigator && root.navigator.vibrate) root.navigator.vibrate(300); } catch (_) {}
      if (opts && opts.success) opts.success({ errMsg: 'vibrateLong:ok' });
    },
    showToast: function (opts) { if (opts && opts.success) opts.success({}); },
    hideToast: function () {},
    showLoading: function (opts) { if (opts && opts.success) opts.success({}); },
    hideLoading: function () {},
    showModal: function (opts) { if (opts && opts.success) opts.success({ confirm: true, cancel: false }); },
    showActionSheet: function (opts) { if (opts && opts.success) opts.success({ tapIndex: 0 }); },
    createInteractiveButton: function () { return { show: function () {}, hide: function () {}, destroy: function () {}, onTap: function () {}, offTap: function () {} }; },
    onAudioInterruptionBegin: function () {},
    offAudioInterruptionBegin: function () {},
    onAudioInterruptionEnd: function () {},
    offAudioInterruptionEnd: function () {},
  };

  bindDomEvent(tt, 'onWindowResize', 'offWindowResize', 'resize', function () {
    var vp = getViewport();
    return { windowWidth: vp.w, windowHeight: vp.h };
  });
  ['TouchStart', 'TouchMove', 'TouchEnd', 'TouchCancel'].forEach(function (name) {
    bindDomEvent(tt, 'on' + name, 'off' + name, name.toLowerCase(), function (e) {
      return {
        timeStamp: e.timeStamp,
        touches: Array.from(e.touches || [], touchInfo),
        changedTouches: Array.from(e.changedTouches || [], touchInfo),
      };
    });
  });
  ['MouseDown', 'MouseMove', 'MouseUp', 'Wheel'].forEach(function (name) {
    bindDomEvent(tt, 'on' + name, 'off' + name, name.toLowerCase(), function (e) {
      return { clientX: e.clientX, clientY: e.clientY, button: e.button || 0, deltaX: e.deltaX || 0, deltaY: e.deltaY || 0, deltaZ: e.deltaZ || 0 };
    });
  });
  ['KeyDown', 'KeyUp'].forEach(function (name) {
    bindDomEvent(tt, 'on' + name, 'off' + name, name.toLowerCase(), function (e) {
      return { key: e.key, code: e.code, timeStamp: e.timeStamp };
    });
  });

  root.addEventListener('resize', emitSafeArea);
  if (root.document) {
    root.document.addEventListener('visibilitychange', function () {
      if (root.document.hidden) {
        hideListeners.forEach(function (fn) { try { fn(); } catch (_) {} });
      } else {
        showListeners.forEach(function (fn) { try { fn({}); } catch (_) {} });
      }
    });
  }

  root.__dyDeferFeedReady = function () {
    return function () { emitReady(0); };
  };

  // Expose window.tt for douyin-interact-bridge-sdk.js
  if (!root.tt) {
    root.tt = tt;
  }

  // Expose configurable fallback window.dy (will be cleanly replaced by official SDK if loaded)
  if (!root.dy) {
    var lifecycleListeners = new Set();
    tt.onGameContainerEvent('sceneChange', function (p) {
      var st = { type: 'scene', visible: !(root.document && root.document.hidden), scene: p.scene };
      lifecycleListeners.forEach(function (fn) { try { fn(st); } catch (_) {} });
    });
    root.dy = Object.assign({}, tt, {
      deferFeedReady: root.__dyDeferFeedReady,
      getSafeArea: function () {
        var info = buildSystemInfo();
        return { safeArea: info.safeArea, avoidAreas: [], hasAvoidAreas: false };
      },
      refreshSafeArea: function () {
        emitSafeArea();
        return root.dy.getSafeArea();
      },
      watchSafeArea: function (cb) {
        if (typeof cb === 'function') {
          safeAreaListeners.add(cb);
          try { cb(root.dy.getSafeArea()); } catch (_) {}
        }
        return { supportsChanges: true, unsubscribe: function () { safeAreaListeners.delete(cb); } };
      },
      onLifecycleChange: function (cb) {
        if (typeof cb === 'function') {
          lifecycleListeners.add(cb);
          try { cb({ type: 'show', visible: true, scene: currentScene }); } catch (_) {}
        }
      },
      offLifecycleChange: function (cb) {
        if (cb) lifecycleListeners.delete(cb); else lifecycleListeners.clear();
      },
      enterDetail: function () { emitScene('detail'); return Promise.resolve(); },
      setBtnVisibility: function (show) { postParent({ type: 'dougame:btnVisibility', show: !!show }); return Promise.resolve(); },
      getLongArticleInfo: function () { return Promise.resolve({ aid: gameId }); },
      reportFirstSceneReady: function (ms) { emitReady(ms || 0); return Promise.resolve(); },
      loadArchive: function () {
        return new Promise(function (resolve) {
          handleArchiveRequest({
            url: '/open/archive/get',
            data: { item_id: gameId },
            success: function (r) { resolve({ ok: true, code: 0, exist: r.data.exist, archive: r.data.archive, updateTime: r.data.update_time }); },
            fail: function () { resolve({ ok: false, code: -1, message: 'storage error' }); },
          });
        });
      },
      saveArchive: function (text) {
        return new Promise(function (resolve) {
          handleArchiveRequest({
            url: '/open/archive/save',
            data: { item_id: gameId, archive: text },
            success: function (r) { resolve({ ok: true, code: 0, updateTime: r.data.update_time }); },
            fail: function () { resolve({ ok: false, code: -1, message: 'storage error' }); },
          });
        });
      },
    });
  }

  // Listen to commands from parent PlayStage
  root.addEventListener('message', function (ev) {
    var msg = ev && ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'dougame:setScene' && (msg.scene === 'feed' || msg.scene === 'detail')) {
      emitScene(msg.scene);
    } else if (msg.type === 'dougame:setMuted') {
      applyMute(!!msg.muted);
    } else if (msg.type === 'dougame:ping') {
      postParent({
        type: 'dougame:pong',
        scene: currentScene,
        hasDualScene: !!(containerListeners.sceneChange && containerListeners.sceneChange.size > 0),
        ready: feedReadyReported,
      });
    }
  });

  // Notify parent on load
  root.addEventListener('load', function () {
    postParent({
      type: 'dougame:loaded',
      scene: currentScene,
      hasDualScene: !!(containerListeners.sceneChange && containerListeners.sceneChange.size > 0),
    });
  });
})(typeof window !== 'undefined' ? window : globalThis);
