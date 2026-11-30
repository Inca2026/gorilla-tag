(function initGorillaCloudStorage() {
  "use strict";

  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const STATE_EVENT_TYPE = "com.gorillaos.playerdata";

  const SYNCED_KEYS = new Set([
    "gtag_bananas",
    "gtag_owned_items",
    "gtag_equipped_cosmetics",
    "gtag_custom_prefix",
    "gtag_playtime_sec",
    "gtag_mod_config",
    "gtag_keybinds",
    "gtag_hud_positions"
  ]);

  let cachedDataRoomId = "";
  let isApplyingRemote = false;
  let pushDebounceTimer = null;

  async function getSession() {
    if (typeof window.loadGorillaTokens === "function") {
      await window.loadGorillaTokens();
    }
    if (typeof window.getGorillaSessionAuth === "function") {
      return window.getGorillaSessionAuth();
    }
    return { server: "https://matrix.org", token: "", userId: "", isGuest: false, displayName: "MONKE" };
  }

  function getPlayerStateKey(auth) {
    if (!auth) return "";
    if (!auth.isGuest && auth.userId) {
      return `vip_${auth.userId.toLowerCase().replace(/[^a-z0-9@._:-]/g, "_")}`;
    }
    const cleanName = (auth.displayName || "monke").toLowerCase().replace(/[^a-z0-9_-]/g, "_");
    return `guest_${cleanName}`;
  }

  async function resolveDataRoomId(auth) {
    if (!auth?.token) return "";
    if (cachedDataRoomId) return cachedDataRoomId;

    const headers = {
      Authorization: `Bearer ${auth.token}`,
      "Content-Type": "application/json"
    };

    try {
      const lookup = await fetch(
        `${auth.server}/_matrix/client/v3/directory/room/${encodeURIComponent(DATA_ROOM_ALIAS)}`,
        { headers: { Authorization: `Bearer ${auth.token}` } }
      );
      if (!lookup.ok) return "";
      const data = await lookup.json();
      const roomId = data.room_id || "";
      if (!roomId) return "";

      await fetch(`${auth.server}/_matrix/client/v3/join/${encodeURIComponent(roomId)}`, {
        method: "POST",
        headers,
        body: "{}"
      }).catch(() => {});

      cachedDataRoomId = roomId;
      return roomId;
    } catch (_) {
      return "";
    }
  }

  function collectLocalSnapshot() {
    const snapshot = {};
    SYNCED_KEYS.forEach((key) => {
      const val = localStorage.getItem(key);
      if (val !== null) snapshot[key] = val;
    });
    return snapshot;
  }

  function applySnapshotToLocal(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return;
    isApplyingRemote = true;
    try {
      SYNCED_KEYS.forEach((key) => {
        if (typeof snapshot[key] === "string") {
          origSetItem.call(localStorage, key, snapshot[key]);
        }
      });
    } finally {
      isApplyingRemote = false;
    }

    // Refresh active UI modules with pulled cloud data
    const bnPill = document.getElementById("ios-status-bananas");
    if (bnPill) bnPill.textContent = `${localStorage.getItem("gtag_bananas") || "0"} BN`;
    window.syncModUI?.();
    window.renderBananaShopApp?.();
  }

  async function pushToCloud() {
    const auth = await getSession();
    if (!auth?.token) return false;

    const roomId = await resolveDataRoomId(auth);
    const stateKey = getPlayerStateKey(auth);
    if (!roomId || !stateKey) return false;

    const payload = {
      updatedAt: Date.now(),
      player: auth.displayName,
      data: collectLocalSnapshot()
    };

    try {
      const res = await fetch(
        `${auth.server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(STATE_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${auth.token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload)
        }
      );
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  async function pullFromCloud() {
    const auth = await getSession();
    if (!auth?.token) return false;

    const roomId = await resolveDataRoomId(auth);
    const stateKey = getPlayerStateKey(auth);
    if (!roomId || !stateKey) return false;

    try {
      const res = await fetch(
        `${auth.server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(STATE_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`,
        {
          headers: { Authorization: `Bearer ${auth.token}` }
        }
      );

      if (res.status === 404) {
        // First time syncing this profile — upload current local save
        return await pushToCloud();
      }
      if (!res.ok) return false;

      const body = await res.json();
      if (body?.data && typeof body.data === "object") {
        applySnapshotToLocal(body.data);
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  function scheduleDebouncedPush(delayMs = 3000) {
    clearTimeout(pushDebounceTimer);
    pushDebounceTimer = setTimeout(() => {
      pushToCloud();
    }, delayMs);
  }

  // Intercept localStorage writes for synced keys
  const origSetItem = Storage.prototype.setItem;
  const origRemoveItem = Storage.prototype.removeItem;

  Storage.prototype.setItem = function (key, value) {
    origSetItem.apply(this, arguments);
    if (this === localStorage && !isApplyingRemote && SYNCED_KEYS.has(key)) {
      // Playtime ticks every 1s; batch those every 20s while syncing purchases/configs in 2.5s
      const delay = key === "gtag_playtime_sec" ? 20000 : 2500;
      scheduleDebouncedPush(delay);
    }
  };

  Storage.prototype.removeItem = function (key) {
    origRemoveItem.apply(this, arguments);
    if (this === localStorage && !isApplyingRemote && SYNCED_KEYS.has(key)) {
      scheduleDebouncedPush(2500);
    }
  };

  window.GorillaStorage = {
    pullFromCloud,
    pushToCloud,
    syncNow: async function () {
      clearTimeout(pushDebounceTimer);
      return await pushToCloud();
    }
  };
})();
