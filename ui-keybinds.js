(function initGorillaKeybindsAndHudStudio() {
  "use strict";

  const DEFAULT_KEYBINDS = { toggle: "Tab", chat: "t", sounds: "b" };
  let keybinds = { ...DEFAULT_KEYBINDS };
  let listeningForBind = null;
  let isEditingHud = false;

  try {
    const savedBinds = localStorage.getItem("gtag_keybinds");
    if (savedBinds) keybinds = { ...DEFAULT_KEYBINDS, ...JSON.parse(savedBinds) };
  } catch (_) {}

  window.getGtagKeybinds = () => keybinds;

  function isUserSignedIn() {
    return Boolean(
      window.isMatrixConnected ||
      localStorage.getItem("gtag_mx_token") ||
      (localStorage.getItem("gtag_normal_user") && localStorage.getItem("gtag_normal_hash"))
    );
  }

  // === HUD STUDIO STATE & PRESETS ===
  const DEFAULT_HUD_STUDIO = {
    opacity: 90,
    scale: 100,
    radius: 10,
    accent: "#33ff33",
    showStats: true,
    showLeaderboard: true,
    showKeystrokes: false,
    showHint: true
  };

  const HUD_PRESETS = {
    default: {
      opacity: 90,
      scale: 100,
      radius: 10,
      accent: "#33ff33",
      showStats: true,
      showLeaderboard: true,
      showKeystrokes: false,
      showHint: true
    },
    streamer: {
      opacity: 85,
      scale: 105,
      radius: 14,
      accent: "#ffaa00",
      showStats: true,
      showLeaderboard: true,
      showKeystrokes: true,
      showHint: false
    },
    minimal: {
      opacity: 65,
      scale: 90,
      radius: 6,
      accent: "#9cff9c",
      showStats: true,
      showLeaderboard: false,
      showKeystrokes: false,
      showHint: false
    },
    neon: {
      opacity: 95,
      scale: 100,
      radius: 16,
      accent: "#00e5ff",
      showStats: true,
      showLeaderboard: true,
      showKeystrokes: true,
      showHint: true
    }
  };

  function getHudStudioState() {
    try {
      const saved = JSON.parse(localStorage.getItem("gtag_hud_studio") || "null");
      if (saved && typeof saved === "object") {
        return { ...DEFAULT_HUD_STUDIO, ...saved };
      }
    } catch (_) {}
    return { ...DEFAULT_HUD_STUDIO };
  }

  function saveHudStudioState(state) {
    localStorage.setItem("gtag_hud_studio", JSON.stringify(state));
  }

  function hexToRgba(hex, alpha) {
    const clean = (hex || "#33ff33").replace("#", "");
    if (clean.length !== 6) return `rgba(13, 18, 13, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${Math.round(r * 0.12)}, ${Math.round(g * 0.14)}, ${Math.round(b * 0.12)}, ${alpha})`;
  }

  window.applyHudStudioSettings = function () {
    const s = getHudStudioState();
    const alpha = Math.max(0.25, Math.min(1, Number(s.opacity) / 100));
    const scaleFactor = Math.max(0.75, Math.min(1.3, Number(s.scale) / 100));
    const radiusPx = `${Math.max(0, Number(s.radius) || 0)}px`;
    const accent = /^#[0-9a-fA-F]{6}$/.test(s.accent) ? s.accent : "#33ff33";
    const bgTint = hexToRgba(accent, alpha);

    const moduleMap = [
      { id: "gtag-stats-hud", visible: s.showStats, origin: "top left" },
      { id: "gtag-leaderboard", visible: s.showLeaderboard, origin: "top right" },
      { id: "gtag-keystrokes", visible: s.showKeystrokes, origin: "bottom left" },
      { id: "gtag-hud-hint", visible: s.showHint, origin: "bottom left" }
    ];

    moduleMap.forEach(({ id, visible, origin }) => {
      const el = document.getElementById(id);
      if (!el) return;

      if (!isEditingHud) {
        el.classList.toggle("gtag-hidden", !visible);
      }

      if (id === "gtag-keystrokes") {
        el.style.transformOrigin = origin;
        el.style.transform = `scale(${scaleFactor})`;
        el.querySelectorAll(".gtag-key-cap").forEach((cap) => {
          cap.style.borderColor = accent;
          cap.style.borderRadius = radiusPx;
          cap.style.backgroundColor = bgTint;
        });
      } else {
        el.style.borderColor = accent;
        el.style.borderRadius = radiusPx;
        el.style.backgroundColor = bgTint;
        el.style.transformOrigin = origin;
        el.style.transform = `scale(${scaleFactor})`;
      }
    });
  };

  window.syncHudStudioUI = function () {
    const s = getHudStudioState();

    const opacitySlider = document.getElementById("slider-hud-opacity");
    const opacityVal = document.getElementById("val-hud-opacity");
    if (opacitySlider) opacitySlider.value = s.opacity;
    if (opacityVal) opacityVal.textContent = `${s.opacity}%`;

    const scaleSlider = document.getElementById("slider-hud-scale");
    const scaleVal = document.getElementById("val-hud-scale");
    if (scaleSlider) scaleSlider.value = s.scale;
    if (scaleVal) scaleVal.textContent = `${s.scale}%`;

    const radiusSlider = document.getElementById("slider-hud-radius");
    const radiusVal = document.getElementById("val-hud-radius");
    if (radiusSlider) radiusSlider.value = s.radius;
    if (radiusVal) radiusVal.textContent = `${s.radius}px`;

    const accentPicker = document.getElementById("picker-hud-accent");
    const accentVal = document.getElementById("val-hud-accent");
    if (accentPicker) accentPicker.value = s.accent;
    if (accentVal) accentVal.textContent = String(s.accent).toUpperCase();

    const toggleButtons = [
      ["hud-toggle-stats", "MONKE STATS HUD", s.showStats],
      ["hud-toggle-lb", "ONLINE LIST HUD", s.showLeaderboard],
      ["hud-toggle-keys", "WASD KEYS HUD", s.showKeystrokes],
      ["hud-toggle-hint", "SHORTCUT BAR", s.showHint]
    ];

    toggleButtons.forEach(([btnId, label, isOn]) => {
      const btn = document.getElementById(btnId);
      if (btn) {
        btn.textContent = `${label}: ${isOn ? "ON" : "OFF"}`;
        btn.classList.toggle("active", Boolean(isOn));
      }
    });
  };

  window.updateHudStudioSetting = function (key, value) {
    const s = getHudStudioState();
    s[key] = key === "accent" ? String(value) : Number(value);
    saveHudStudioState(s);
    window.applyHudStudioSettings();
    window.syncHudStudioUI();
  };

  window.toggleHudModuleVisibility = function (moduleKey) {
    const s = getHudStudioState();
    const map = {
      stats: "showStats",
      leaderboard: "showLeaderboard",
      keystrokes: "showKeystrokes",
      hint: "showHint"
    };
    const prop = map[moduleKey];
    if (!prop) return;

    s[prop] = !s[prop];
    saveHudStudioState(s);

    // Keep standard mod toggles aligned if present
    if (window.gtagMods) {
      if (moduleKey === "leaderboard") window.gtagMods.leaderboard = s[prop];
      if (moduleKey === "keystrokes") window.gtagMods.keystrokes = s[prop];
    }

    window.playTerminalSfx?.("click");
    window.applyHudStudioSettings();
    window.syncHudStudioUI();
  };

  window.applyHudStudioPreset = function (presetName) {
    const preset = HUD_PRESETS[presetName];
    if (!preset) return;
    saveHudStudioState({ ...preset });
    if (window.gtagMods) {
      window.gtagMods.leaderboard = preset.showLeaderboard;
      window.gtagMods.keystrokes = preset.showKeystrokes;
    }
    window.playTerminalSfx?.("open");
    window.applyHudStudioSettings();
    window.syncHudStudioUI();
    window.triggerModToast?.("HUD PRESET APPLIED", `LOADED ${presetName.toUpperCase()} LAYOUT.`);
  };

  window.resetHudStudio = function () {
    localStorage.removeItem("gtag_hud_studio");
    localStorage.removeItem("gtag_hud_positions");
    DRAGGABLE_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.style.left = "";
        el.style.top = "";
        el.style.right = "";
        el.style.bottom = "";
      }
    });
    window.applyHudStudioSettings();
    window.syncHudStudioUI();
    window.playTerminalSfx?.("close");
    window.triggerModToast?.("HUD STUDIO RESET", "RESTORED DEFAULT HUD STYLE & POSITIONS.");
  };

  // === KEYBINDS & REBINDING ===
  function updateKeybindUI() {
    ["toggle", "chat", "sounds"].forEach((action) => {
      const btn = document.getElementById(`bind-btn-${action}`);
      if (btn) {
        btn.textContent = listeningForBind === action ? "PRESS ANY KEY..." : `[${keybinds[action].toUpperCase()}]`;
        btn.classList.toggle("active", listeningForBind === action);
      }
    });

    const hintEl = document.getElementById("gtag-hud-hint");
    if (hintEl) {
      hintEl.textContent = `[${keybinds.toggle.toUpperCase()}] HOME | [${keybinds.chat.toUpperCase()}] CHAT | [${keybinds.sounds.toUpperCase()}] SFX`;
    }

    if (typeof syncModUI === "function") syncModUI();
  }

  window.startRebind = function (action) {
    listeningForBind = action;
    if (typeof playTerminalSfx === "function") playTerminalSfx("click");
    updateKeybindUI();
  };

  window.resetKeybinds = function () {
    keybinds = { ...DEFAULT_KEYBINDS };
    listeningForBind = null;
    localStorage.removeItem("gtag_keybinds");
    updateKeybindUI();
    if (typeof triggerModToast === "function") {
      triggerModToast("KEYBINDS RESET", "RESTORED [TAB], [T], AND [B].");
    }
  };

  // === DRAGGABLE HUD MODULES ===
  const DRAGGABLE_IDS = ["gtag-keystrokes", "gtag-leaderboard", "gtag-hud-hint", "gtag-stats-hud"];

  function loadSavedHudPositions() {
    try {
      const saved = JSON.parse(localStorage.getItem("gtag_hud_positions") || "{}");
      DRAGGABLE_IDS.forEach((id) => {
        const el = document.getElementById(id);
        if (el && saved[id]) {
          el.style.left = saved[id].left;
          el.style.top = saved[id].top;
          el.style.right = "auto";
          el.style.bottom = "auto";
        }
      });
    } catch (_) {}
  }

  function initDraggableModules() {
    loadSavedHudPositions();
    DRAGGABLE_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      let dragging = false, startX = 0, startY = 0, origLeft = 0, origTop = 0;

      el.addEventListener("mousedown", (e) => {
        if (!isEditingHud) return;
        dragging = true;
        const rect = el.getBoundingClientRect();
        startX = e.clientX;
        startY = e.clientY;
        origLeft = rect.left;
        origTop = rect.top;
        el.style.right = "auto";
        el.style.bottom = "auto";
        e.preventDefault();
      });

      window.addEventListener("mousemove", (e) => {
        if (!dragging) return;
        el.style.left = `${Math.max(0, Math.min(window.innerWidth - 60, origLeft + (e.clientX - startX)))}px`;
        el.style.top = `${Math.max(0, Math.min(window.innerHeight - 30, origTop + (e.clientY - startY)))}px`;
      });

      window.addEventListener("mouseup", () => {
        if (!dragging) return;
        dragging = false;
        const saved = JSON.parse(localStorage.getItem("gtag_hud_positions") || "{}");
        saved[id] = { left: el.style.left, top: el.style.top };
        localStorage.setItem("gtag_hud_positions", JSON.stringify(saved));
      });
    });
  }

  window.toggleHudEditMode = function (forceState = null) {
    const overlay = document.getElementById("gtag-overlay");
    isEditingHud = forceState !== null ? forceState : !isEditingHud;
    const editBanner = document.getElementById("gtag-hud-edit-banner");
    const toggleBtn = document.getElementById("btn-edit-hud");

    if (isEditingHud) {
      overlay?.classList.add("gtag-hidden");
      editBanner?.classList.remove("gtag-hidden");
      if (document.pointerLockElement) document.exitPointerLock();
      DRAGGABLE_IDS.forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.dataset.wasHidden = el.classList.contains("gtag-hidden") ? "1" : "0";
          el.classList.remove("gtag-hidden");
          el.classList.add("hud-draggable-active");
        }
      });
    } else {
      editBanner?.classList.add("gtag-hidden");
      DRAGGABLE_IDS.forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.classList.remove("hud-draggable-active");
          if (el.dataset.wasHidden === "1") el.classList.add("gtag-hidden");
        }
      });
      window.applyHudStudioSettings();
      overlay?.classList.remove("gtag-hidden");
    }
    if (toggleBtn) toggleBtn.textContent = isEditingHud ? "DONE MOVING HUD" : "MOVE HUD MODULES";
  };

  window.resetHudPositions = function () {
    localStorage.removeItem("gtag_hud_positions");
    DRAGGABLE_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.style.left = "";
        el.style.top = "";
        el.style.right = "";
        el.style.bottom = "";
      }
    });
    window.applyHudStudioSettings();
    if (typeof triggerModToast === "function") {
      triggerModToast("HUD RESET", "ALL HUD MODULES RETURNED TO DEFAULT CORNERS.");
    }
  };

  function isTerminalOpen() {
    const overlay = document.getElementById("gtag-overlay");
    return Boolean(overlay && !overlay.classList.contains("gtag-hidden"));
  }

  window.switchTab = function (tabName) {
    updateKeybindUI();
    if (typeof window.openGorillaApp === "function") {
      window.openGorillaApp(tabName || "home");
    }
  };

  window.toggleOverlay = function (forceOpen = null, tab = null) {
    const overlay = document.getElementById("gtag-overlay");
    const unityCanvas = document.getElementById("unity-canvas");
    if (!overlay) return;
    if (isEditingHud) window.toggleHudEditMode(false);

    const shouldOpen = forceOpen !== null ? forceOpen : !isTerminalOpen();

    if (shouldOpen) {
      overlay.classList.remove("gtag-hidden");
      updateKeybindUI();
      if (typeof playTerminalSfx === "function") playTerminalSfx("open");
      if (document.pointerLockElement) document.exitPointerLock();

      if (!isUserSignedIn()) {
        window.openGorillaApp?.("chat");
      } else if (tab) {
        window.openGorillaApp?.(tab);
      } else {
        window.openGorillaApp?.("home");
      }
    } else {
      if (!isUserSignedIn()) {
        if (typeof triggerModToast === "function") {
          triggerModToast("SIGN IN REQUIRED", "SIGN IN OR REGISTER A STUMP ACCOUNT TO PLAY!");
        }
        return;
      }

      listeningForBind = null;
      overlay.classList.add("gtag-hidden");
      if (typeof playTerminalSfx === "function") playTerminalSfx("close");
      document.activeElement?.blur();
      unityCanvas?.focus();
      if (unityCanvas?.requestPointerLock) unityCanvas.requestPointerLock();
    }
  };

  window.addEventListener("keydown", (e) => {
    if (listeningForBind) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key !== "Escape") {
        keybinds[listeningForBind] = e.key;
        localStorage.setItem("gtag_keybinds", JSON.stringify(keybinds));
      }
      listeningForBind = null;
      updateKeybindUI();
      return;
    }

    if (!e.key) return;
    if (e.key.toLowerCase() === keybinds.toggle.toLowerCase()) {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.toggleOverlay();
      return;
    }

    if (isTerminalOpen()) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        const homeHidden = document.getElementById("tab-home")?.classList.contains("gtag-hidden");
        if (homeHidden && isUserSignedIn()) {
          window.openGorillaApp?.("home");
        } else {
          window.toggleOverlay(false);
        }
        return;
      }

      if (e.key === "Enter" || e.code === "Enter" || e.code === "NumpadEnter") {
        const activeId = document.activeElement?.id;
        if (activeId === "chat-input") {
          e.preventDefault();
          e.stopImmediatePropagation();
          window.sendStumpChatInput?.();
          return;
        }
        if (activeId === "vip-flare-input") {
          e.preventDefault();
          e.stopImmediatePropagation();
          window.sendVipBroadcastFlare?.();
          return;
        }
        if (activeId === "modfeatures-code-input") {
          e.preventDefault();
          e.stopImmediatePropagation();
          window.unlockModFeatures?.();
          return;
        }
        if (activeId === "matrix-pass-input" || activeId === "matrix-user-input") {
          e.preventDefault();
          e.stopImmediatePropagation();
          window.loginElementAccount?.();
          return;
        }
        if (activeId === "normal-user-input" || activeId === "normal-pass-input") {
          e.preventDefault();
          e.stopImmediatePropagation();
          window.loginNormalAccount?.();
          return;
        }
        if (
          activeId === "normal-reg-user" ||
          activeId === "normal-reg-pass" ||
          activeId === "normal-reg-confirm"
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          window.registerNormalAccount?.();
          return;
        }
      }

      e.stopImmediatePropagation();
      if (!document.getElementById("tab-sounds")?.classList.contains("gtag-hidden")) {
        const soundMap = {
          "1": "tag",
          "2": "roundstart",
          "3": "monke",
          "4": "lava",
          "5": "computer",
          "6": "win",
          "7": "banshee",
          "8": "airhorn",
          "9": "shinyrock"
        };
        if (soundMap[e.key] && typeof playMonkeSound === "function") {
          e.preventDefault();
          playMonkeSound(soundMap[e.key]);
        }
      }
    } else if (!isEditingHud) {
      if (e.key.toLowerCase() === keybinds.chat.toLowerCase()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        window.toggleOverlay(true, "chat");
      } else if (e.key.toLowerCase() === keybinds.sounds.toLowerCase()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        window.toggleOverlay(true, "sounds");
      }
    }
  }, true);

  ["keyup", "keypress"].forEach((evtName) => {
    window.addEventListener(evtName, (e) => {
      if (isTerminalOpen()) e.stopImmediatePropagation();
    }, true);
  });

  document.addEventListener("DOMContentLoaded", () => {
    initDraggableModules();
    updateKeybindUI();
    window.applyHudStudioSettings();
    window.syncHudStudioUI();
  });
})();
