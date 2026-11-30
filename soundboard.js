(function initGorillaSoundboardModsAndInjector() {
  "use strict";

  const DEFAULT_MODS = {
    fov: 1.0,
    contrast: 100,
    sat: 100,
    bright: 100,
    gameVol: 100,
    menuVol: 100,
    leaderboard: true,
    termsfx: true,
    nightvision: false,
    lavavision: false,
    blueprint: false,
    crt: false,
    crosshair: false,
    fps: false,
    sessionclock: false,
    keystrokes: false,
    speedlines: false,
    rainbow: false,
    deepfried: false,
    invert: false,
    retro: false,
    vignette: false,
    cinematic: false,
    mirrorview: false,
    rgbcrosshair: false,
    goldenui: false,
    chatnotify: false,
    vhsglitch: false,
    ultrafov: false,
    stumpbeacon: false,
    rgbhud: false,
    vipreticle: false,
    autohop: false,
    matrixrain: false
  };

  const MOD_LABELS = {
    leaderboard: "LEADERBOARD",
    termsfx: "TERMINAL SFX",
    nightvision: "NIGHT VISION",
    lavavision: "LAVA VISION",
    blueprint: "BLUEPRINT WIRE",
    crt: "CRT SCANLINES",
    crosshair: "CROSSHAIR",
    fps: "FPS COUNTER",
    sessionclock: "SESSION CLOCK",
    keystrokes: "KEYSTROKE HUD",
    speedlines: "SPEED LINES",
    rainbow: "RGB MONKE",
    deepfried: "DEEP FRIED",
    invert: "X-RAY INVERT",
    retro: "GAMEBOY MODE",
    vignette: "TUNNEL VISION",
    cinematic: "CINEMATIC BARS",
    mirrorview: "MIRROR WORLD",
    rgbcrosshair: "RGB RETICLE",
    goldenui: "GOLD TERMINAL",
    chatnotify: "CHAT PING SFX",
    vhsglitch: "VHS TRACKING",
    ultrafov: "QUAKE PRO FOV",
    stumpbeacon: "ONLINE RADAR PING",
    rgbhud: "RAINBOW HUD BORDERS",
    vipreticle: "DIAMOND RETICLE",
    autohop: "SPACEBAR AUTO-HOP",
    matrixrain: "MATRIX TINT OVERLAY"
  };

  const INJECTOR_MODULES = {
    wireframe: "WIREFRAME ESP TINT",
    longarms: "WIDE-ARM FOV BOOST",
    lowgrav: "MOON-JUMP TRAIL FX",
    autohop: "BUNNY-HOP PULSE",
    chromeshader: "CHROME PHOSPHOR LUT",
    radar: "STUMP SONAR PING"
  };

  const VIP_SOUNDS = new Set(["banshee", "airhorn", "shinyrock"]);

  window.gtagMods = { ...DEFAULT_MODS };
  try {
    const saved = JSON.parse(localStorage.getItem("gtag_mod_config") || "null");
    if (saved && typeof saved === "object") {
      window.gtagMods = { ...DEFAULT_MODS, ...saved };
    }
  } catch (_) {}

  // === MONKE INJECTOR STATE ===
  let injectorState = {
    selected: {
      wireframe: false,
      longarms: false,
      lowgrav: false,
      autohop: false,
      chromeshader: false,
      radar: false
    },
    injected: {
      wireframe: false,
      longarms: false,
      lowgrav: false,
      autohop: false,
      chromeshader: false,
      radar: false
    }
  };

  function loadInjectorState() {
    try {
      const saved = JSON.parse(localStorage.getItem("gtag_injector_mods") || "null");
      if (saved && typeof saved === "object") {
        injectorState.selected = { ...injectorState.selected, ...(saved.selected || {}) };
        injectorState.injected = { ...injectorState.injected, ...(saved.injected || {}) };
      }
    } catch (_) {}
  }

  function saveInjectorState() {
    localStorage.setItem("gtag_injector_mods", JSON.stringify(injectorState));
  }

  loadInjectorState();

  function appendInjectorLog(msg) {
    const logEl = document.getElementById("injector-console-log");
    if (!logEl) return;
    const line = document.createElement("div");
    const stamp = new Date().toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
    line.textContent = `[${stamp}] > ${msg}`;
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
  }

  window.syncInjectorUI = function () {
    loadInjectorState();
    let activeCount = 0;

    Object.keys(INJECTOR_MODULES).forEach((key) => {
      const btn = document.getElementById(`inj-mod-${key}`);
      const isInjected = Boolean(injectorState.injected[key]);
      const isSelected = Boolean(injectorState.selected[key]);
      if (isInjected) activeCount += 1;

      if (btn) {
        const prefix = isInjected ? "[ON]" : isSelected ? "[✓]" : "[ ]";
        btn.textContent = `${prefix} ${INJECTOR_MODULES[key]}`;
        btn.classList.toggle("active", isInjected || isSelected);
      }
    });

    const pill = document.getElementById("injector-status-pill");
    if (pill) {
      pill.textContent = activeCount > 0 ? `INJECTED (${activeCount})` : "READY";
      pill.style.color = activeCount > 0 ? "#00ff88" : "#9cff9c";
    }
  };

  window.toggleInjectorModule = function (key) {
    if (!(key in INJECTOR_MODULES)) return;
    injectorState.selected[key] = !injectorState.selected[key];
    saveInjectorState();
    window.playTerminalSfx?.("click");
    window.syncInjectorUI();
    appendInjectorLog(
      `${injectorState.selected[key] ? "QUEUED" : "UNQUEUED"} MODULE: ${INJECTOR_MODULES[key]}`
    );
  };

  window.injectSelectedMonkeModules = function () {
    const keys = Object.keys(INJECTOR_MODULES);
    const chosen = keys.filter((k) => injectorState.selected[k]);

    if (chosen.length === 0) {
      window.playTerminalSfx?.("error");
      appendInjectorLog("NO MODULES SELECTED — CLICK MODULES ABOVE TO QUEUE.");
      window.triggerModToast?.("MONKE INJECTOR", "SELECT AT LEAST ONE MODULE FIRST.");
      return;
    }

    keys.forEach((k) => {
      injectorState.injected[k] = Boolean(injectorState.selected[k]);
    });
    saveInjectorState();

    window.playTerminalSfx?.("open");
    window.syncInjectorUI();
    window.syncModUI();

    chosen.forEach((k) => {
      appendInjectorLog(`INJECTED ${INJECTOR_MODULES[k]} [OK]`);
    });
    window.triggerModToast?.("INJECTION COMPLETE", `ACTIVATED ${chosen.length} CLIENT MODULE(S).`);
  };

  window.purgeInjectedMonkeModules = function () {
    Object.keys(INJECTOR_MODULES).forEach((k) => {
      injectorState.selected[k] = false;
      injectorState.injected[k] = false;
    });
    saveInjectorState();

    window.playTerminalSfx?.("close");
    window.syncInjectorUI();
    window.syncModUI();
    appendInjectorLog("EJECTED ALL CLIENT MODULES — CLEAN STATE RESTORED.");
    window.triggerModToast?.("MODULES EJECTED", "ALL INJECTED MODULES REMOVED.");
  };

  // === SINGLETON WEB AUDIO ENGINE ===
  let sharedAudioCtx = null;

  function getAudioContext() {
    if (!sharedAudioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx && sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  }

  function getMenuGain() {
    const vol = Number(window.gtagMods?.menuVol ?? 100);
    return Math.max(0, Math.min(1, vol / 100));
  }

  function playTone(ctx, { type = "sine", freq = 440, endFreq = null, start = 0, duration = 0.12, gain = 0.25 }) {
    const masterGain = getMenuGain();
    if (!ctx || masterGain <= 0) return;

    const now = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    const peak = Math.max(0.0001, gain * masterGain);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(peak, now + Math.min(0.015, duration * 0.2));
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  window.playTerminalSfx = function (type = "click") {
    if (!window.gtagMods?.termsfx) return;
    const ctx = getAudioContext();
    if (!ctx) return;

    if (type === "open") {
      playTone(ctx, { type: "square", freq: 360, endFreq: 720, duration: 0.09, gain: 0.14 });
    } else if (type === "close") {
      playTone(ctx, { type: "square", freq: 620, endFreq: 280, duration: 0.09, gain: 0.14 });
    } else if (type === "tab") {
      playTone(ctx, { type: "triangle", freq: 520, endFreq: 660, duration: 0.06, gain: 0.12 });
    } else if (type === "error") {
      playTone(ctx, { type: "sawtooth", freq: 190, endFreq: 110, duration: 0.18, gain: 0.18 });
    } else {
      playTone(ctx, { type: "square", freq: 480, duration: 0.045, gain: 0.1 });
    }
  };

  window.playMonkeSound = function (soundName, isRemote = false) {
    const ctx = getAudioContext();
    if (!ctx) return;

    switch (soundName) {
      case "tag":
        playTone(ctx, { type: "triangle", freq: 240, endFreq: 55, duration: 0.11, gain: 0.42 });
        playTone(ctx, { type: "square", freq: 920, endFreq: 210, duration: 0.06, gain: 0.24 });
        break;
      case "roundstart":
        playTone(ctx, { type: "square", freq: 440, start: 0.0, duration: 0.12, gain: 0.22 });
        playTone(ctx, { type: "square", freq: 554, start: 0.13, duration: 0.12, gain: 0.22 });
        playTone(ctx, { type: "square", freq: 659, start: 0.26, duration: 0.24, gain: 0.26 });
        break;
      case "monke":
        playTone(ctx, { type: "triangle", freq: 310, endFreq: 540, start: 0.0, duration: 0.13, gain: 0.28 });
        playTone(ctx, { type: "triangle", freq: 320, endFreq: 560, start: 0.16, duration: 0.13, gain: 0.28 });
        playTone(ctx, { type: "sawtooth", freq: 640, endFreq: 260, start: 0.32, duration: 0.22, gain: 0.25 });
        break;
      case "lava":
        playTone(ctx, { type: "sawtooth", freq: 680, endFreq: 340, start: 0.0, duration: 0.22, gain: 0.26 });
        playTone(ctx, { type: "sawtooth", freq: 680, endFreq: 340, start: 0.25, duration: 0.22, gain: 0.26 });
        break;
      case "computer":
        playTone(ctx, { type: "square", freq: 1046, start: 0.0, duration: 0.06, gain: 0.18 });
        playTone(ctx, { type: "square", freq: 1318, start: 0.07, duration: 0.08, gain: 0.18 });
        break;
      case "win":
        [523, 659, 784, 1046].forEach((note, idx) => {
          playTone(ctx, { type: "triangle", freq: note, start: idx * 0.1, duration: 0.18, gain: 0.24 });
        });
        break;
      case "banshee":
        playTone(ctx, { type: "sawtooth", freq: 980, endFreq: 1480, start: 0.0, duration: 0.22, gain: 0.3 });
        playTone(ctx, { type: "sawtooth", freq: 1480, endFreq: 420, start: 0.22, duration: 0.42, gain: 0.28 });
        break;
      case "airhorn":
        [370, 466, 554].forEach((chord) => {
          playTone(ctx, { type: "sawtooth", freq: chord, start: 0.0, duration: 0.12, gain: 0.18 });
          playTone(ctx, { type: "sawtooth", freq: chord, start: 0.15, duration: 0.38, gain: 0.2 });
        });
        break;
      case "shinyrock":
        [1174, 1567, 2093, 2637].forEach((chime, idx) => {
          playTone(ctx, { type: "sine", freq: chime, start: idx * 0.07, duration: 0.3, gain: 0.2 });
        });
        break;
      default:
        playTone(ctx, { type: "sine", freq: 520, duration: 0.1, gain: 0.18 });
        break;
    }

    if (!isRemote && VIP_SOUNDS.has(soundName)) {
      const isVip = Boolean(window.isMatrixConnected && localStorage.getItem("gtag_mx_token"));
      if (isVip) {
        window.broadcastGlobalMonkeSfx?.(soundName);
      } else {
        window.triggerModToast?.("LOCAL PREVIEW", "SIGN IN WITH ELEMENT TO PLAY VIP SOUNDS GLOBALLY.");
      }
    }
  };

  // === TOAST NOTIFICATIONS ===
  let toastTimeout = null;
  window.triggerModToast = function (title, body) {
    const toast = document.getElementById("gtag-toast");
    const titleEl = document.getElementById("gtag-toast-title");
    const bodyEl = document.getElementById("gtag-toast-body");
    if (!toast || !titleEl || !bodyEl) return;

    titleEl.textContent = title || "GORILLA OS";
    bodyEl.textContent = body || "";
    toast.classList.remove("gtag-hidden");

    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toast.classList.add("gtag-hidden");
    }, 3500);
  };

  // === PERFORMANCE & SESSION CLOCK HUD ===
  const sessionStartMs = Date.now();
  let fpsFrameCount = 0;
  let fpsLastSample = performance.now();
  let currentFps = 60;

  function ensurePerfHud() {
    let el = document.getElementById("gtag-perf-hud");
    if (!el) {
      el = document.createElement("div");
      el.id = "gtag-perf-hud";
      el.style.cssText = [
        "position:fixed",
        "top:14px",
        "left:50%",
        "transform:translateX(-50%)",
        "background:rgba(13,18,13,0.9)",
        "border:2px solid #33ff33",
        "border-radius:8px",
        "padding:6px 10px",
        "font-size:8px",
        "color:#33ff33",
        "z-index:9500",
        "display:flex",
        "gap:12px",
        "pointer-events:none"
      ].join(";");
      document.body.appendChild(el);
    }
    return el;
  }

  function applyGameVolume() {
    const volRatio = Math.max(0, Math.min(1, Number(window.gtagMods.gameVol ?? 100) / 100));
    document.querySelectorAll("audio, video").forEach((media) => {
      media.volume = volRatio;
    });
  }

  // === VISUAL & HUD SYNC ===
  let rgbHue = 0;

  window.syncModUI = function () {
    const m = window.gtagMods;
    const inj = injectorState.injected;

    Object.keys(MOD_LABELS).forEach((key) => {
      const btn = document.getElementById(`mod-${key}`);
      if (btn) {
        const isOn = Boolean(m[key]);
        btn.textContent = `${MOD_LABELS[key]}: ${isOn ? "ON" : "OFF"}`;
        btn.classList.toggle("active", isOn);
      }
    });

    const sliderMap = [
      ["fov", "slider-fov", "val-fov", (v) => `${Number(v).toFixed(2)}x`],
      ["contrast", "slider-contrast", "val-contrast", (v) => `${v}%`],
      ["sat", "slider-sat", "val-sat", (v) => `${v}%`],
      ["bright", "slider-bright", "val-bright", (v) => `${v}%`],
      ["gameVol", "slider-gamevol", "val-gamevol", (v) => `${v}%`],
      ["menuVol", "slider-menuvol", "val-menuvol", (v) => `${v}%`]
    ];

    sliderMap.forEach(([key, sliderId, valId, fmt]) => {
      const slider = document.getElementById(sliderId);
      const label = document.getElementById(valId);
      if (slider) slider.value = m[key];
      if (label) label.textContent = fmt(m[key]);
    });

    document.getElementById("gtag-leaderboard")?.classList.toggle("gtag-hidden", !m.leaderboard);
    document.getElementById("crt-overlay")?.classList.toggle("gtag-hidden", !m.crt);
    document.getElementById("gtag-vignette")?.classList.toggle("gtag-hidden", !m.vignette);
    document.getElementById("gtag-speedlines")?.classList.toggle("gtag-hidden", !(m.speedlines || inj.lowgrav));
    document.getElementById("gtag-cinematic")?.classList.toggle("gtag-hidden", !m.cinematic);
    document.getElementById("gtag-keystrokes")?.classList.toggle("gtag-hidden", !m.keystrokes);

    const crosshair = document.getElementById("gtag-crosshair");
    if (crosshair) {
      const showCrosshair = Boolean(m.crosshair || m.rgbcrosshair || m.vipreticle || inj.radar);
      crosshair.classList.toggle("gtag-hidden", !showCrosshair);
      crosshair.textContent = m.vipreticle ? "◆" : inj.radar ? "◎" : "+";
    }

    const terminal = document.querySelector(".gtag-terminal");
    if (terminal) {
      terminal.classList.toggle("golden-theme", Boolean(m.goldenui));
    }

    const perfHud = ensurePerfHud();
    perfHud.classList.toggle("gtag-hidden", !(m.fps || m.sessionclock));

    const canvas = document.getElementById("unity-canvas");
    if (canvas) {
      const filters = [
        `contrast(${m.contrast}%)`,
        `saturate(${m.sat}%)`,
        `brightness(${m.bright}%)`
      ];

      if (m.nightvision) {
        filters.push("brightness(155%)", "contrast(135%)", "sepia(100%)", "hue-rotate(70deg)", "saturate(260%)");
      }
      if (m.lavavision) {
        filters.push("sepia(100%)", "hue-rotate(-35deg)", "saturate(340%)", "contrast(130%)");
      }
      if (m.blueprint || inj.wireframe) {
        filters.push("invert(92%)", "sepia(100%)", "hue-rotate(175deg)", "saturate(320%)");
      }
      if (inj.chromeshader) {
        filters.push("grayscale(85%)", "contrast(165%)", "brightness(115%)");
      }
      if (m.matrixrain) {
        filters.push("sepia(90%)", "hue-rotate(85deg)", "saturate(280%)", "contrast(125%)");
      }
      if (m.deepfried) {
        filters.push("contrast(230%)", "saturate(380%)", "brightness(115%)");
      }
      if (m.invert) {
        filters.push("invert(100%)");
      }
      if (m.retro) {
        filters.push("grayscale(100%)", "sepia(100%)", "hue-rotate(48deg)", "contrast(155%)");
      }
      if (m.rainbow) {
        filters.push(`hue-rotate(${rgbHue}deg)`);
      }

      canvas.style.filter = filters.join(" ");

      let baseScale = Number(m.fov);
      if (m.ultrafov) baseScale = Math.max(1.3, baseScale);
      if (inj.longarms) baseScale = Math.max(1.22, baseScale);

      const scaleX = m.mirrorview ? -baseScale : baseScale;
      const jitterX = m.vhsglitch ? (Math.random() - 0.5) * 4 : 0;
      canvas.style.transform = `translateX(${jitterX}px) scale(${scaleX}, ${baseScale})`;
    }

    applyGameVolume();
    window.syncInjectorUI();
  };

  window.updateSliderMod = function (key, value) {
    window.gtagMods[key] = Number(value);
    window.syncModUI();
  };

  window.toggleMod = function (key) {
    if (!(key in window.gtagMods)) return;
    window.gtagMods[key] = !window.gtagMods[key];
    window.playTerminalSfx("click");
    window.syncModUI();

    if (key === "stumpbeacon" && window.gtagMods.stumpbeacon) {
      const ctx = getAudioContext();
      if (ctx) playTone(ctx, { type: "sine", freq: 880, endFreq: 1320, duration: 0.18, gain: 0.16 });
    }
  };

  window.saveModConfig = function () {
    localStorage.setItem("gtag_mod_config", JSON.stringify(window.gtagMods));
    window.playTerminalSfx("open");
    window.triggerModToast("CONFIG SAVED", "VISUAL & AUDIO MOD SETTINGS SAVED.");
  };

  window.resetAllMods = function () {
    window.gtagMods = { ...DEFAULT_MODS };
    localStorage.removeItem("gtag_mod_config");
    window.playTerminalSfx("close");
    window.syncModUI();
    window.triggerModToast("MODS RESET", "RESTORED DEFAULT VISUAL & AUDIO SETTINGS.");
  };

  window.clearUnityCosmetics = function () {
    window.playTerminalSfx("click");
    const canvas = document.getElementById("unity-canvas");
    if (canvas) {
      canvas.style.transform = `scale(${window.gtagMods.fov || 1})`;
    }
    window.triggerModToast("COSMETIC RESET", "CLEARED LOCAL HAT / VIEW TRANSFORM OVERLAY.");
  };

  // === KEYSTROKE HUD, SPACEBAR AUTO-HOP & SONAR PULSE ===
  let spaceHeld = false;

  window.addEventListener("keydown", (e) => {
    const k = (e.key || "").toUpperCase();
    if (["W", "A", "S", "D"].includes(k)) {
      document.querySelector(`.gtag-key-cap[data-key="${k}"]`)?.classList.add("pressed");
    }
    if (e.code === "Space" && e.isTrusted) {
      spaceHeld = true;
    }
  }, true);

  window.addEventListener("keyup", (e) => {
    const k = (e.key || "").toUpperCase();
    if (["W", "A", "S", "D"].includes(k)) {
      document.querySelector(`.gtag-key-cap[data-key="${k}"]`)?.classList.remove("pressed");
    }
    if (e.code === "Space" && e.isTrusted) {
      spaceHeld = false;
    }
  }, true);

  setInterval(() => {
    const autoHopEnabled = Boolean(window.gtagMods?.autohop || injectorState.injected?.autohop);
    if (!autoHopEnabled || !spaceHeld) return;
    const overlay = document.getElementById("gtag-overlay");
    if (overlay && !overlay.classList.contains("gtag-hidden")) return;

    const target = document.getElementById("unity-canvas") || document;
    target.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", keyCode: 32, bubbles: true }));
    setTimeout(() => {
      target.dispatchEvent(new KeyboardEvent("keyup", { key: " ", code: "Space", keyCode: 32, bubbles: true }));
    }, 35);
  }, 95);

  setInterval(() => {
    if (!injectorState.injected?.radar) return;
    const overlay = document.getElementById("gtag-overlay");
    if (overlay && !overlay.classList.contains("gtag-hidden")) return;
    const ctx = getAudioContext();
    if (ctx) {
      playTone(ctx, { type: "sine", freq: 1040, endFreq: 1420, duration: 0.14, gain: 0.08 });
    }
  }, 4500);

  // === REAL-TIME ANIMATION LOOP (FPS, SESSION CLOCK, RGB EFFECTS) ===
  function animationTick(now) {
    fpsFrameCount += 1;
    if (now - fpsLastSample >= 500) {
      currentFps = Math.round((fpsFrameCount * 1000) / (now - fpsLastSample));
      fpsFrameCount = 0;
      fpsLastSample = now;

      const m = window.gtagMods;
      if (m.fps || m.sessionclock) {
        const perfHud = ensurePerfHud();
        const parts = [];
        if (m.fps) parts.push(`FPS: ${currentFps}`);
        if (m.sessionclock) {
          const sec = Math.floor((Date.now() - sessionStartMs) / 1000);
          const mm = String(Math.floor(sec / 60)).padStart(2, "0");
          const ss = String(sec % 60).padStart(2, "0");
          parts.push(`TIME: ${mm}:${ss}`);
        }
        perfHud.textContent = parts.join("  |  ");
      }
    }

    const m = window.gtagMods;
    if (m.rainbow || m.rgbcrosshair || m.rgbhud || m.vhsglitch) {
      rgbHue = (rgbHue + 3) % 360;
      const rgbColor = `hsl(${rgbHue}, 100%, 55%)`;

      if (m.rgbcrosshair) {
        const ch = document.getElementById("gtag-crosshair");
        if (ch) {
          ch.style.color = rgbColor;
          ch.style.textShadow = `0 0 8px ${rgbColor}`;
        }
      }

      if (m.rgbhud) {
        ["gtag-leaderboard", "gtag-hud-hint", "gtag-stats-hud", "gtag-perf-hud"].forEach((id) => {
          const el = document.getElementById(id);
          if (el) el.style.borderColor = rgbColor;
        });
      }

      if (m.rainbow || m.vhsglitch) {
        window.syncModUI();
      }
    }

    requestAnimationFrame(animationTick);
  }

  document.addEventListener("DOMContentLoaded", () => {
    window.syncInjectorUI();
    window.syncModUI();
    requestAnimationFrame(animationTick);
  });
})();
