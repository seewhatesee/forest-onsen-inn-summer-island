/* 《森林温泉旅馆 · 夏日海岛篇》音频模块
   - Web Speech API 英语朗读（优先 en-AU，回退 en-US；默认 rate 0.85 / pitch 1.05）
   - WebAudio 合成柔和音效，音量 <= 0.12，绝无失败音或警报音
   - 语音不可用时仍通过 onend 推进逻辑，不卡死
*/
(function (global) {
  'use strict';

  var FSI = global.FSI = global.FSI || {};

  var muted = false;
  var seq = 0;                 // 每次朗读递增，防止旧 utterance 回调串扰
  var runCounter = 0;          // 序列级令牌，stopSpeech 使其失效
  var activeRun = 0;
  var fallbackTimer = null;
  var audioCtx = null;
  var masterGain = null;

  var MAX_VOLUME = 0.11;       // 柔和上限，严格 <= 0.12

  function speechSupported() {
    try {
      return !!(global.speechSynthesis && typeof global.SpeechSynthesisUtterance === 'function');
    } catch (e) {
      return false;
    }
  }

  function pickVoice() {
    if (!speechSupported()) return null;
    var voices = [];
    try { voices = global.speechSynthesis.getVoices() || []; } catch (e) { voices = []; }
    if (!voices.length) return null;

    var i, v, lang;
    // 1) 优先 en-AU
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      lang = (v.lang || '').toLowerCase();
      if (lang === 'en-au' || lang.indexOf('en-au') === 0) return v;
    }
    // 2) 回退 en-US
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      lang = (v.lang || '').toLowerCase();
      if (lang === 'en-us' || lang.indexOf('en-us') === 0) return v;
    }
    // 3) 其他英语声音
    for (i = 0; i < voices.length; i++) {
      v = voices[i];
      if ((v.lang || '').toLowerCase().indexOf('en') === 0) return v;
    }
    return null;
  }

  function clearFallback() {
    if (fallbackTimer !== null) {
      global.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  }

  function safeCallback(fn) {
    if (typeof fn === 'function') {
      try { fn(); } catch (e) { /* 不让回调异常阻断游戏 */ }
    }
  }

  function ensureAudio() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        try { audioCtx.resume(); } catch (e) { /* ignore */ }
      }
      return audioCtx;
    }
    var Ctx = global.AudioContext || global.webkitAudioContext;
    if (!Ctx) return null;
    try {
      audioCtx = new Ctx();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = MAX_VOLUME;
      masterGain.connect(audioCtx.destination);
      if (audioCtx.state === 'suspended') {
        try { audioCtx.resume(); } catch (e) { /* ignore */ }
      }
      return audioCtx;
    } catch (e) {
      audioCtx = null;
      masterGain = null;
      return null;
    }
  }

  // 单个柔和音符：正弦/三角波 + 轻缓起落包络
  function tone(ctx, freq, startOffset, duration, peak, type, endFreq) {
    var t0 = ctx.currentTime + startOffset;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + duration);
    }
    var amp = Math.min(peak || 0.07, MAX_VOLUME);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(amp, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  var SOUNDS = {
    // 拿取物品：轻巧上行两音
    pick: function (ctx) {
      tone(ctx, 523.25, 0, 0.11, 0.07, 'triangle');
      tone(ctx, 659.25, 0.075, 0.14, 0.065, 'sine');
    },
    // 递送成功：温暖三音琶音
    deliver: function (ctx) {
      tone(ctx, 523.25, 0, 0.16, 0.075, 'sine');
      tone(ctx, 659.25, 0.09, 0.18, 0.075, 'sine');
      tone(ctx, 783.99, 0.18, 0.26, 0.08, 'triangle');
    },
    // 金币收藏：清脆柔和铃音（双泛音）
    coin: function (ctx) {
      tone(ctx, 880, 0, 0.28, 0.06, 'sine');
      tone(ctx, 1318.5, 0.02, 0.24, 0.035, 'sine');
    },
    // 贴纸解锁：轻快五声音阶上行
    sticker: function (ctx) {
      tone(ctx, 659.25, 0, 0.14, 0.06, 'sine');
      tone(ctx, 783.99, 0.08, 0.14, 0.06, 'sine');
      tone(ctx, 987.77, 0.16, 0.16, 0.06, 'sine');
      tone(ctx, 1174.66, 0.25, 0.30, 0.065, 'triangle');
    },
    // 问候：友善的双音起伏
    greeting: function (ctx) {
      tone(ctx, 587.33, 0, 0.14, 0.065, 'triangle');
      tone(ctx, 783.99, 0.11, 0.22, 0.07, 'sine');
    },
    // 海浪：缓慢柔滑的水波滑音
    wave: function (ctx) {
      tone(ctx, 330, 0, 0.45, 0.045, 'sine', 420);
      tone(ctx, 440, 0.12, 0.40, 0.028, 'sine', 370);
    },
    // 提示：温柔上扬
    hint: function (ctx) {
      tone(ctx, 440, 0, 0.14, 0.055, 'sine');
      tone(ctx, 587.33, 0.10, 0.22, 0.06, 'sine');
    },
    // 点击：轻木质感短音
    click: function (ctx) {
      tone(ctx, 440, 0, 0.06, 0.055, 'triangle');
    }
  };

  function sfx(name) {
    if (muted) return;
    var ctx = ensureAudio();
    if (!ctx || !masterGain) return;
    var play = SOUNDS[name] || SOUNDS.click;
    try { play(ctx); } catch (e) { /* 音频失败不影响交互 */ }
  }

  function stopSpeech() {
    seq += 1;
    runCounter += 1;
    activeRun = runCounter;
    clearFallback();
    if (speechSupported()) {
      try { global.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    }
  }

  function speak(text, opts) {
    opts = opts || {};
    var mySeq = ++seq;
    clearFallback();

    if (speechSupported()) {
      try {
        // 若浏览器因自动播放策略挂起，尝试在用户手势上下文中恢复
        if (global.speechSynthesis.paused) global.speechSynthesis.resume();
        global.speechSynthesis.cancel();
      } catch (e) { /* ignore */ }
    }

    var rate = opts.rate === undefined || opts.rate === null ? 0.85 : Number(opts.rate);
    var pitch = opts.pitch === undefined || opts.pitch === null ? 1.05 : Number(opts.pitch);
    if (!isFinite(rate) || rate <= 0) rate = 0.85;
    if (!isFinite(pitch) || pitch <= 0) pitch = 1.05;

    var said = text == null ? '' : String(text);

    function finish() {
      if (mySeq !== seq) return;
      clearFallback();
      safeCallback(opts.onend || opts.onEnd || opts.onDone);
    }

    // 不可用时优雅降级：异步回调推进，不卡死
    if (muted || !said.trim() || !speechSupported()) {
      fallbackTimer = global.setTimeout(finish, 40);
      return;
    }

    try {
      var utter = new global.SpeechSynthesisUtterance(said);
      var voice = pickVoice();
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang || 'en-AU';
      } else {
        utter.lang = 'en-AU';
      }
      utter.rate = rate;
      utter.pitch = pitch;
      utter.volume = 1;

      utter.onend = finish;
      utter.onerror = finish; // cancel / synthesis-unavailable 均正常推进

      global.speechSynthesis.speak(utter);

      // 兜底：部分浏览器不触发 onend，按文本长度估算安全超时
      var estimated = Math.max(1500, said.length * 105 / rate) + 1800;
      fallbackTimer = global.setTimeout(finish, estimated);
    } catch (e) {
      fallbackTimer = global.setTimeout(finish, 40);
    }
  }

  function phraseText(phrase) {
    if (typeof phrase === 'string') return phrase;
    if (phrase && typeof phrase === 'object') {
      return phrase.text || phrase.en || phrase.phrase || '';
    }
    return phrase == null ? '' : String(phrase);
  }

  function speakSequence(phrases, onItem, onDone) {
    stopSpeech();
    var list = Array.isArray(phrases) ? phrases.slice() : [];
    var myRun = activeRun;

    if (!list.length) {
      safeCallback(onDone);
      return;
    }

    function next(i) {
      if (myRun !== activeRun) return;
      if (i >= list.length) {
        safeCallback(onDone);
        return;
      }
      if (typeof onItem === 'function') {
        try { onItem(i, list[i]); } catch (e) { /* ignore */ }
      }
      speak(phraseText(list[i]), {
        onend: function () {
          if (myRun !== activeRun) return;
          next(i + 1);
        }
      });
    }

    next(0);
  }

  function setMuted(m) {
    muted = !!m;
    if (muted) stopSpeech();
  }

  function isMuted() { return muted; }
  function isSpeechAvailable() { return speechSupported(); }

  FSI.Audio = {
    speak: speak,
    speakSequence: speakSequence,
    stopSpeech: stopSpeech,
    sfx: sfx,
    setMuted: setMuted,
    isMuted: isMuted,
    isSpeechAvailable: isSpeechAvailable
  };
})(window);
