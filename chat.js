(function initGorillaChatAndModFeatures() {
  "use strict";

  const DEFAULT_SERVER = "https://matrix.org";
  const GENERAL_ROOM_ALIAS = "#stump-network-general:matrix.org";
  const RELAY_ROOM_ALIAS = "#stump-network-random:matrix.org";

  let tokenConfig = {
    guestRelayUser: "@meebo:matrix.org",
    guestRelayToken: "",
    modAccessCode: ""
  };

  let activeServer = DEFAULT_SERVER;
  let activeToken = "";
  let activeUserId = "";
  let isGuestMode = false;
  let guestDisplayNick = "";

  let generalRoomId = "";
  let relayRoomId = "";
  let currentRoomId = "";
  let joinedRooms = []; // { id, name }
  let syncSinceToken = "";
  let syncAbortCtrl = null;
  let isSyncRunning = false;

  let heartbeatTimer = null;
  let inactivityTimer = null;
  let tempBanInterval = null;
  let modFeaturesUnlocked = false;
  let selectedModTarget = "ALL";

  // Map<lowercaseName, { name, isVip, lastSeen }>
  const onlinePlayers = new Map();
  const seenEventIds = new Set();

  window.isMatrixConnected = false;

  window.loadGorillaTokens = async function (forceReload = false) {
    if (!forceReload && window.GorillaTokens?.guestRelayToken) {
      tokenConfig = { ...tokenConfig, ...window.GorillaTokens };
      return tokenConfig;
    }

    try {
      const res = await fetch(`./tokens.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        tokenConfig = {
          guestRelayUser: (data.guestRelayUser || "@meebo:matrix.org").trim(),
          guestRelayToken: (data.guestRelayToken || "").trim(),
          modAccessCode: (data.modAccessCode || "").trim()
        };
        window.GorillaTokens = tokenConfig;
      }
    } catch (err) {
      console.warn("Could not load tokens.json:", err);
    }

    return tokenConfig;
  };

  window.getGorillaSessionAuth = function () {
    return {
      server: activeServer,
      token: activeToken,
      userId: activeUserId,
      isGuest: isGuestMode,
      displayName: window.getMyGorillaName()
    };
  };

  window.getMyGorillaName = function () {
    if (isGuestMode && guestDisplayNick) return guestDisplayNick;
    if (activeUserId) return activeUserId.replace(/^@/, "").split(":")[0];
    return localStorage.getItem("gtag_saved_guest_nick") || "MONKE";
  };

  function getAuthHeaders(json = true) {
    const headers = { Authorization: `Bearer ${activeToken}` };
    if (json) headers["Content-Type"] = "application/json";
    return headers;
  }

  function resetInactivityTimer() {
    clearTimeout(inactivityTimer);
    if (!activeToken) return;
    inactivityTimer = setTimeout(() => {
      window.logoutMatrixSession("DISCONNECTED AFTER 10 MIN INACTIVITY.");
    }, 10 * 60 * 1000);
  }

  ["pointerdown", "keydown", "mousemove"].forEach((evt) => {
    window.addEventListener(evt, resetInactivityTimer, { passive: true });
  });

  function setLoginError(msg) {
    const el = document.getElementById("matrix-login-error");
    if (el) {
      el.textContent = msg || "";
      el.style.color = msg ? "#ff4444" : "#33ff33";
    }
  }

  function updateAccountStatusUI() {
    const vipLocked = document.getElementById("vip-locked-view");
    const vipUnlocked = document.getElementById("vip-unlocked-view");
    const aboutStatus = document.getElementById("about-account-status");
    const settingsUser = document.getElementById("settings-account-label");
    const isVip = Boolean(activeToken && !isGuestMode);

    vipLocked?.classList.toggle("gtag-hidden", isVip);
    vipUnlocked?.classList.toggle("gtag-hidden", !isVip);

    let statusText = "SIGNED OUT";
    if (activeToken && isGuestMode) statusText = `GUEST (${guestDisplayNick})`;
    else if (activeToken) statusText = `[★ VIP] ${activeUserId}`;

    if (aboutStatus) aboutStatus.textContent = statusText;
    if (settingsUser) settingsUser.textContent = statusText;
  }

  async function resolveAndJoinRoom(aliasOrId) {
    if (!activeToken || !aliasOrId) return "";
    let roomId = aliasOrId;

    if (aliasOrId.startsWith("#")) {
      const lookup = await fetch(
        `${activeServer}/_matrix/client/v3/directory/room/${encodeURIComponent(aliasOrId)}`,
        { headers: getAuthHeaders(false) }
      );
      if (!lookup.ok) return "";
      const data = await lookup.json();
      roomId = data.room_id || "";
    }

    if (!roomId) return "";
    await fetch(`${activeServer}/_matrix/client/v3/join/${encodeURIComponent(roomId)}`, {
      method: "POST",
      headers: getAuthHeaders(true),
      body: "{}"
    }).catch(() => {});

    return roomId;
  }

  async function sendRoomText(roomId, body) {
    if (!activeToken || !roomId || !body) return false;
    const txnId = `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const res = await fetch(
      `${activeServer}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${txnId}`,
      {
        method: "PUT",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ msgtype: "m.text", body })
      }
    );
    return res.ok;
  }

  function renderRoomSidebar() {
    const list = document.getElementById("room-sidebar-list");
    const label = document.getElementById("matrix-room-label");
    if (!list) return;
    list.innerHTML = "";

    joinedRooms.forEach((room) => {
      const btn = document.createElement("button");
      btn.className = `gtag-room-item ${room.id === currentRoomId ? "active" : ""}`;
      btn.textContent = room.name;
      btn.onclick = () => {
        currentRoomId = room.id;
        if (label) label.textContent = `STUMP // ${room.name}`;
        const chatBox = document.getElementById("chat-messages");
        if (chatBox) chatBox.innerHTML = "";
        renderRoomSidebar();
      };
      list.appendChild(btn);
    });
  }

  function appendChatLine(sender, text, isVip = false) {
    const box = document.getElementById("chat-messages");
    if (!box) return;

    const line = document.createElement("div");
    line.className = "chat-line";

    const userSpan = document.createElement("span");
    userSpan.className = "chat-user";
    userSpan.textContent = isVip ? `[★] ${sender}: ` : `${sender}: `;

    const msgSpan = document.createElement("span");
    msgSpan.textContent = text;

    line.appendChild(userSpan);
    line.appendChild(msgSpan);
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;

    if (window.gtagMods?.chatnotify && typeof playTerminalSfx === "function") {
      playTerminalSfx("click");
    }
  }

  function refreshLeaderboardAndTargets() {
    const now = Date.now();
    const me = window.getMyGorillaName();
    onlinePlayers.set(me.toLowerCase(), {
      name: me,
      isVip: Boolean(activeToken && !isGuestMode),
      lastSeen: now
    });

    for (const [key, info] of onlinePlayers.entries()) {
      if (now - info.lastSeen > 65000 && key !== me.toLowerCase()) {
        onlinePlayers.delete(key);
      }
    }

    const lbList = document.getElementById("lb-list");
    const lbCount = document.getElementById("lb-count");
    if (lbCount) lbCount.textContent = `${onlinePlayers.size} ONLINE`;

    if (lbList) {
      lbList.innerHTML = "";
      onlinePlayers.forEach((info) => {
        const row = document.createElement("div");
        const isSelf = info.name.toLowerCase() === me.toLowerCase();
        row.className = `lb-row ${isSelf ? "self-entry" : ""}`;
        const nameSpan = document.createElement("span");
        nameSpan.textContent = info.isVip ? `[★] ${info.name}` : info.name;
        const tagSpan = document.createElement("span");
        tagSpan.textContent = isSelf ? "YOU" : "ONLINE";
        row.appendChild(nameSpan);
        row.appendChild(tagSpan);
        lbList.appendChild(row);
      });
    }

    window.renderModFeaturesTargetList?.();
  }

  function sendPresenceHeartbeat() {
    if (!activeToken || !relayRoomId) return;
    const me = window.getMyGorillaName();
    const vipFlag = !isGuestMode ? "1" : "0";
    sendRoomText(relayRoomId, `[PRESENCE|${me}|${vipFlag}]`).catch(() => {});
    refreshLeaderboardAndTargets();
  }

  // === TEMP BAN ENFORCEMENT ===
  function applyTempBanState() {
    const screen = document.getElementById("gtag-tempban-screen");
    const timerText = document.getElementById("tempban-timer-text");
    const reasonText = document.getElementById("tempban-reason-text");
    const banUntil = parseInt(localStorage.getItem("gtag_tempban_until") || "0", 10);
    const bannedBy = localStorage.getItem("gtag_tempban_by") || "MODERATOR";

    if (!banUntil || Date.now() >= banUntil) {
      localStorage.removeItem("gtag_tempban_until");
      localStorage.removeItem("gtag_tempban_by");
      screen?.classList.add("gtag-hidden");
      if (tempBanInterval) {
        clearInterval(tempBanInterval);
        tempBanInterval = null;
      }
      return;
    }

    if (document.pointerLockElement) document.exitPointerLock();
    screen?.classList.remove("gtag-hidden");
    if (reasonText) {
      reasonText.textContent = `TEMPORARILY BANNED BY ${bannedBy.toUpperCase()}.`;
    }

    const remSec = Math.max(0, Math.ceil((banUntil - Date.now()) / 1000));
    const mins = String(Math.floor(remSec / 60)).padStart(2, "0");
    const secs = String(remSec % 60).padStart(2, "0");
    if (timerText) timerText.textContent = `TIME REMAINING: ${mins}:${secs}`;
  }

  function startTempBanWatchdog() {
    applyTempBanState();
    if (!tempBanInterval) {
      tempBanInterval = setInterval(applyTempBanState, 1000);
    }
  }

  function handleRelayPacket(senderUserId, body) {
    const me = window.getMyGorillaName().toLowerCase();

    if (body.startsWith("[PRESENCE|") && body.endsWith("]")) {
      const [name, vipFlag] = body.slice(10, -1).split("|");
      if (name) {
        onlinePlayers.set(name.toLowerCase(), {
          name,
          isVip: vipFlag === "1",
          lastSeen: Date.now()
        });
        refreshLeaderboardAndTargets();
      }
      return;
    }

    if (body.startsWith("[SFX|") && body.endsWith("]")) {
      const soundName = body.slice(5, -1).trim();
      if (soundName && typeof playMonkeSound === "function") {
        playMonkeSound(soundName, true);
      }
      return;
    }

    if (body.startsWith("[VIP_FLARE|") && body.endsWith("]")) {
      const [senderName, flareMsg] = body.slice(11, -1).split("|");
      const banner = document.getElementById("gtag-vip-flare-banner");
      const senderEl = document.getElementById("vip-flare-sender");
      const msgEl = document.getElementById("vip-flare-msg");
      if (banner && senderEl && msgEl && flareMsg) {
        senderEl.textContent = `[★] VIP BROADCAST // ${senderName || senderUserId}`;
        msgEl.textContent = flareMsg;
        banner.classList.remove("gtag-hidden");
        setTimeout(() => banner.classList.add("gtag-hidden"), 6500);
      }
      return;
    }

    if (body.startsWith("[TEMPBAN|") && body.endsWith("]")) {
      const [target, rawMins, modName] = body.slice(9, -1).split("|");
      const mins = Math.max(1, parseInt(rawMins, 10) || 5);
      const isTargeted =
        target && (target.toLowerCase() === me || (target === "ALL" && (modName || "").toLowerCase() !== me));
      if (isTargeted) {
        localStorage.setItem("gtag_tempban_until", String(Date.now() + mins * 60 * 1000));
        localStorage.setItem("gtag_tempban_by", modName || "MODERATOR");
        startTempBanWatchdog();
      }
      return;
    }

    if (body.startsWith("[TEMPUNBAN|") && body.endsWith("]")) {
      const target = body.slice(11, -1).trim();
      if (target && (target === "ALL" || target.toLowerCase() === me)) {
        localStorage.removeItem("gtag_tempban_until");
        localStorage.removeItem("gtag_tempban_by");
        applyTempBanState();
        window.triggerModToast?.("TEMP BAN LIFTED", "YOUR ACCESS HAS BEEN RESTORED.");
      }
      return;
    }

    if (body.startsWith("[BANANA_SET|")) {
      window.handleBananaRelayPacket?.(body);
    }
  }

  function processTimelineEvent(roomId, ev) {
    if (!ev || ev.type !== "m.room.message" || !ev.content?.body) return;
    if (ev.event_id && seenEventIds.has(ev.event_id)) return;
    if (ev.event_id) seenEventIds.add(ev.event_id);

    const rawBody = String(ev.content.body);
    const senderId = ev.sender || "";

    if (roomId === relayRoomId) {
      handleRelayPacket(senderId, rawBody);
      return;
    }

    if (roomId !== currentRoomId) return;

    let displaySender = senderId.replace(/^@/, "").split(":")[0];
    let displayText = rawBody;
    let isVip = senderId !== tokenConfig.guestRelayUser;

    const guestMatch = rawBody.match(/^\[GUEST\|([^\]]+)\]\s*(.*)$/);
    if (guestMatch) {
      displaySender = guestMatch[1];
      displayText = guestMatch[2];
      isVip = false;
    }

    onlinePlayers.set(displaySender.toLowerCase(), {
      name: displaySender,
      isVip,
      lastSeen: Date.now()
    });
    refreshLeaderboardAndTargets();
    appendChatLine(displaySender, displayText, isVip);
  }

  async function startMatrixSyncLoop() {
    if (isSyncRunning || !activeToken) return;
    isSyncRunning = true;

    while (isSyncRunning && activeToken) {
      try {
        syncAbortCtrl = new AbortController();
        const url = syncSinceToken
          ? `${activeServer}/_matrix/client/v3/sync?since=${encodeURIComponent(syncSinceToken)}&timeout=25000`
          : `${activeServer}/_matrix/client/v3/sync?timeout=0`;

        const res = await fetch(url, {
          headers: getAuthHeaders(false),
          signal: syncAbortCtrl.signal
        });

        if (!res.ok) {
          if (res.status === 401) {
            window.logoutMatrixSession("SESSION EXPIRED — PLEASE SIGN IN AGAIN.");
            break;
          }
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }

        const data = await res.json();
        syncSinceToken = data.next_batch || syncSinceToken;

        const rooms = data.rooms?.join || {};
        Object.entries(rooms).forEach(([rId, rData]) => {
          const events = rData.timeline?.events || [];
          events.forEach((ev) => processTimelineEvent(rId, ev));
        });
      } catch (err) {
        if (err?.name === "AbortError") break;
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
    isSyncRunning = false;
  }

  async function enterConnectedSession() {
    window.isMatrixConnected = true;
    document.getElementById("matrix-login-box")?.classList.add("gtag-hidden");
    document.getElementById("matrix-chat-box")?.classList.remove("gtag-hidden");
    updateAccountStatusUI();
    resetInactivityTimer();

    generalRoomId = await resolveAndJoinRoom(GENERAL_ROOM_ALIAS);
    relayRoomId = await resolveAndJoinRoom(RELAY_ROOM_ALIAS);

    joinedRooms = [];
    if (generalRoomId) joinedRooms.push({ id: generalRoomId, name: "#GENERAL" });
    currentRoomId = generalRoomId;
    renderRoomSidebar();

    sendPresenceHeartbeat();
    clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(sendPresenceHeartbeat, 25000);
    startMatrixSyncLoop();

    await window.GorillaStorage?.pullFromCloud?.();
  }

  window.loginElementAccount = async function () {
    const userInput = (document.getElementById("matrix-user-input")?.value || "").trim();
    const passInput = document.getElementById("matrix-pass-input")?.value || "";
    if (!userInput || !passInput) {
      setLoginError("ENTER YOUR ELEMENT USERNAME AND PASSWORD.");
      return;
    }

    setLoginError("CONNECTING TO MATRIX...");
    const cleanUser = userInput.startsWith("@") ? userInput : `@${userInput}:matrix.org`;
    const domain = cleanUser.split(":")[1] || "matrix.org";
    const serverUrl = domain === "matrix.org" ? DEFAULT_SERVER : `https://${domain}`;

    try {
      const res = await fetch(`${serverUrl}/_matrix/client/v3/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "m.login.password",
          identifier: { type: "m.id.user", user: cleanUser },
          password: passInput,
          initial_device_display_name: "Gorilla OS Web"
        })
      });

      const data = await res.json();
      if (!res.ok || !data.access_token) {
        setLoginError(data.error || "INVALID ELEMENT CREDENTIALS.");
        return;
      }

      activeServer = serverUrl;
      activeToken = data.access_token;
      activeUserId = data.user_id || cleanUser;
      isGuestMode = false;

      localStorage.setItem("gtag_mx_token", activeToken);
      localStorage.setItem("gtag_mx_user", activeUserId);
      localStorage.setItem("gtag_mx_server", activeServer);
      sessionStorage.removeItem("gtag_guest_active");

      setLoginError("");
      await enterConnectedSession();
    } catch (err) {
      setLoginError("NETWORK ERROR CONNECTING TO MATRIX.");
    }
  };

  window.loginAsGuest = async function () {
    await window.loadGorillaTokens();
    const relayToken = tokenConfig.guestRelayToken;
    const relayUser = tokenConfig.guestRelayUser || "@meebo:matrix.org";

    if (!relayToken || relayToken === "PASTE_MEEBO_ACCESS_TOKEN_HERE") {
      setLoginError("SET guestRelayToken IN tokens.json FIRST.");
      return;
    }

    const inputEl = document.getElementById("guest-nick-input");
    let nick = (inputEl?.value || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 14);
    if (!nick) {
      nick = localStorage.getItem("gtag_saved_guest_nick") || `MONKE_${Math.floor(1000 + Math.random() * 9000)}`;
    }

    localStorage.setItem("gtag_saved_guest_nick", nick);
    sessionStorage.setItem("gtag_guest_active", "1");
    sessionStorage.setItem("gtag_guest_nick", nick);

    activeServer = DEFAULT_SERVER;
    activeToken = relayToken;
    activeUserId = relayUser;
    isGuestMode = true;
    guestDisplayNick = nick;

    setLoginError("");
    await enterConnectedSession();
  };

  window.logoutMatrixSession = function (reason = "") {
    isSyncRunning = false;
    syncAbortCtrl?.abort();
    clearInterval(heartbeatTimer);
    clearTimeout(inactivityTimer);

    activeToken = "";
    activeUserId = "";
    isGuestMode = false;
    guestDisplayNick = "";
    syncSinceToken = "";
    window.isMatrixConnected = false;

    localStorage.removeItem("gtag_mx_token");
    localStorage.removeItem("gtag_mx_user");
    sessionStorage.removeItem("gtag_guest_active");
    sessionStorage.removeItem("gtag_guest_nick");

    const chatBox = document.getElementById("chat-messages");
    if (chatBox) chatBox.innerHTML = "";

    document.getElementById("matrix-chat-box")?.classList.add("gtag-hidden");
    document.getElementById("matrix-login-box")?.classList.remove("gtag-hidden");
    updateAccountStatusUI();
    window.playTerminalSfx?.("close");

    if (reason) setLoginError(reason);
    window.toggleOverlay?.(true, "chat");
    window.triggerModToast?.("SIGNED OUT", reason || "YOU HAVE BEEN SIGNED OUT OF GORILLA OS.");
  };

  window.sendStumpChatInput = async function () {
    const input = document.getElementById("chat-input");
    const raw = (input?.value || "").trim();
    if (!raw || !currentRoomId || !activeToken) return;
    input.value = "";

    const prefixTag = window.getBananaChatTags?.() || "";
    const formattedMsg = prefixTag ? `${prefixTag} ${raw}` : raw;
    const outbound = isGuestMode ? `[GUEST|${guestDisplayNick}] ${formattedMsg}` : formattedMsg;
    await sendRoomText(currentRoomId, outbound);
  };

  window.sendVipBroadcastFlare = async function () {
    if (isGuestMode || !activeToken || !relayRoomId) return;
    const input = document.getElementById("vip-flare-input");
    const msg = (input?.value || "").trim();
    if (!msg) return;
    input.value = "";
    await sendRoomText(relayRoomId, `[VIP_FLARE|${window.getMyGorillaName()}|${msg}]`);
  };

  window.broadcastGlobalMonkeSfx = async function (soundName) {
    if (isGuestMode || !activeToken || !relayRoomId || !soundName) return;
    await sendRoomText(relayRoomId, `[SFX|${soundName}]`);
  };

  // === MOD FEATURES (TEMP BAN & SET BANANA COUNT) ===
  window.unlockModFeatures = async function () {
    await window.loadGorillaTokens();
    const input = document.getElementById("modfeatures-code-input");
    const errEl = document.getElementById("modfeatures-code-error");
    const entered = (input?.value || "").trim();
    const expectedCode = tokenConfig.modAccessCode;

    if (!expectedCode || expectedCode === "PASTE_MOD_CODE_HERE") {
      if (errEl) errEl.textContent = "SET modAccessCode IN tokens.json FIRST.";
      return;
    }
    if (entered !== expectedCode) {
      if (errEl) errEl.textContent = "INVALID MODERATOR CODE.";
      window.playTerminalSfx?.("error");
      return;
    }

    modFeaturesUnlocked = true;
    if (errEl) errEl.textContent = "";
    if (input) input.value = "";
    document.getElementById("modfeatures-locked-view")?.classList.add("gtag-hidden");
    document.getElementById("modfeatures-unlocked-view")?.classList.remove("gtag-hidden");
    window.renderModFeaturesTargetList();
    window.playTerminalSfx?.("open");
  };

  window.renderModFeaturesTargetList = function () {
    const list = document.getElementById("modfeatures-target-list");
    const label = document.getElementById("modfeatures-selected-label");
    if (!list) return;

    list.innerHTML = "";
    const targets = ["ALL", ...Array.from(onlinePlayers.values()).map((p) => p.name)];
    targets.forEach((targetName) => {
      const btn = document.createElement("button");
      btn.className = `gtag-room-item ${selectedModTarget === targetName ? "active" : ""}`;
      btn.textContent = targetName;
      btn.onclick = () => {
        selectedModTarget = targetName;
        if (label) label.textContent = `TARGET: ${selectedModTarget.toUpperCase()}`;
        window.renderModFeaturesTargetList();
      };
      list.appendChild(btn);
    });
  };

  window.triggerTempBan = async function (minutes) {
    if (!modFeaturesUnlocked || !relayRoomId) return;
    const mins = Math.max(1, parseInt(minutes, 10) || 5);
    const modName = window.getMyGorillaName();
    await sendRoomText(relayRoomId, `[TEMPBAN|${selectedModTarget}|${mins}|${modName}]`);
    window.triggerModToast?.("TEMP BAN SENT", `BANNED ${selectedModTarget.toUpperCase()} FOR ${mins} MIN.`);
  };

  window.triggerTempUnban = async function () {
    if (!modFeaturesUnlocked || !relayRoomId) return;
    await sendRoomText(relayRoomId, `[TEMPUNBAN|${selectedModTarget}]`);
    window.triggerModToast?.("UNBAN SENT", `LIFTED TEMP BAN FOR ${selectedModTarget.toUpperCase()}.`);
  };

  window.setMyBananaCount = function () {
    if (!modFeaturesUnlocked) return;
    const amt = Math.max(0, parseInt(document.getElementById("mod-bn-amt")?.value || "0", 10) || 0);
    const me = window.getMyGorillaName();
    localStorage.setItem("gtag_bananas", String(amt));
    window.handleBananaRelayPacket?.(`[BANANA_SET|${me}|${amt}]`);
  };

  window.setTargetBananaCount = async function () {
    if (!modFeaturesUnlocked || !relayRoomId) return;
    const amt = Math.max(0, parseInt(document.getElementById("mod-bn-amt")?.value || "0", 10) || 0);
    await sendRoomText(relayRoomId, `[BANANA_SET|${selectedModTarget}|${amt}]`);
    window.triggerModToast?.("BANANAS UPDATED", `SET ${selectedModTarget.toUpperCase()} TO ${amt} BN.`);
  };

  document.addEventListener("DOMContentLoaded", async () => {
    startTempBanWatchdog();
    await window.loadGorillaTokens();

    const savedGuest = localStorage.getItem("gtag_saved_guest_nick");
    const guestInput = document.getElementById("guest-nick-input");
    if (savedGuest && guestInput) guestInput.value = savedGuest;

    document.getElementById("matrix-login-btn")?.addEventListener("click", window.loginElementAccount);
    document.getElementById("matrix-guest-btn")?.addEventListener("click", window.loginAsGuest);
    document.getElementById("matrix-logout-btn")?.addEventListener("click", () => window.logoutMatrixSession());
    document.getElementById("chat-send-btn")?.addEventListener("click", window.sendStumpChatInput);
    document.getElementById("btn-add-room")?.addEventListener("click", async () => {
      const alias = prompt("ENTER MATRIX ROOM ALIAS (#room:matrix.org):");
      if (!alias) return;
      const roomId = await resolveAndJoinRoom(alias.trim());
      if (roomId && !joinedRooms.some((r) => r.id === roomId)) {
        joinedRooms.push({ id: roomId, name: alias.trim().toUpperCase() });
        currentRoomId = roomId;
        renderRoomSidebar();
      }
    });

    // Auto-resume existing Element VIP session if stored
    const savedToken = localStorage.getItem("gtag_mx_token");
    const savedUser = localStorage.getItem("gtag_mx_user");
    const savedServer = localStorage.getItem("gtag_mx_server") || DEFAULT_SERVER;
    if (savedToken && savedUser) {
      activeToken = savedToken;
      activeUserId = savedUser;
      activeServer = savedServer;
      isGuestMode = false;
      await enterConnectedSession();
    } else {
      updateAccountStatusUI();
      window.toggleOverlay?.(true, "chat");
    }
  });
})();
