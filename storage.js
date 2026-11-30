(function initGorillaStorage() {
  "use strict";

  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const DEFAULT_SERVER = "https://matrix.org";
  const RELAY_BOT_USER = "meebo";
  const RELAY_BOT_PASS = "ColdLeg6932";
  const USER_EVENT_TYPE = "com.gorillaos.user";
  const BLOG_EVENT_TYPE = "com.gorillaos.blog";
  const VIP_ACCOUNT_DATA_TYPE = "com.gorillaos.profile";
  const DEV_CODE_B64 = "ZWxzZDY5MzI=";

  const DEFAULT_PROFILE = () => ({
    version: 2,
    username: "",
    accountType: "guest", // "normal" | "vip" | "guest"
    passwordHash: "",
    recoveryHash: "",
    bananas: 0,
    playtime: 0,
    unlocked: {},
    customPrefixText: "",
    osTitle: "",
    theme: "default",
    vipExp: 0,
    shopMods: {},
    portfolio: {},
    isDeveloper: false,
    activePrefix: "", // Capped at 1 active prefix
    friends: [],
    friendRequestsIn: [],
    friendRequestsOut: [],
    updatedAt: 0
  });

  async function sha256Hex(text) {
    const data = new TextEncoder().encode(String(text));
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map(b => b.toString(16).padStart(2, "0"))
      .join("");
  }

  function normalizeUsername(raw) {
    return (raw || "")
      .trim()
      .replace(/^@/, "")
      .split(":")[0]
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 16);
  }

  function stateKeyFor(username) {
    return normalizeUsername(username).toLowerCase();
  }

  function generateRecoveryCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const chars = Array.from(bytes, b => alphabet[b % alphabet.length]);
    return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
  }

  // IndexedDB store for binary mod .zip packages (Monke Injector ready)
  const ModArchiveDB = {
    DB_NAME: "GorillaOS_ModsDB",
    STORE_NAME: "mod_zips",
    open() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(this.DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(this.STORE_NAME)) {
            db.createObjectStore(this.STORE_NAME, { keyPath: "id" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    },
    async saveMod(modRecord) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.STORE_NAME, "readwrite");
        tx.objectStore(this.STORE_NAME).put({
          id: modRecord.id || `mod_${Date.now()}`,
          name: modRecord.name || "Untitled Mod",
          enabled: Boolean(modRecord.enabled),
          mode: modRecord.mode || "overlay", // "overlay" | "window"
          zipBlob: modRecord.zipBlob,
          updatedAt: Date.now()
        });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    },
    async getAllMods() {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.STORE_NAME, "readonly");
        const req = tx.objectStore(this.STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    },
    async deleteMod(id) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.STORE_NAME, "readwrite");
        tx.objectStore(this.STORE_NAME).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    }
  };

  const GorillaStorage = {
    dataRoomId: localStorage.getItem("gtag_data_room_id") || "",
    sharedBotToken: sessionStorage.getItem("gtag_guest_token") || "",
    profile: DEFAULT_PROFILE(),
    dirty: false,
    syncTimer: null,
    lastSyncTs: 0,
    directoryCache: new Map(), // username.toLowerCase() -> public profile summary

    getAuthContext() {
      const mxToken = localStorage.getItem("gtag_mx_token") || "";
      const mxServer = localStorage.getItem("gtag_mx_server") || DEFAULT_SERVER;
      if (mxToken) {
        return { token: mxToken, server: mxServer, isVipAccount: true };
      }
      return { token: this.sharedBotToken, server: DEFAULT_SERVER, isVipAccount: false };
    },

    isAuthenticated() {
      return Boolean(
        localStorage.getItem("gtag_mx_token") ||
        sessionStorage.getItem("gtag_normal_active") === "1" ||
        sessionStorage.getItem("gtag_guest_active") === "1"
      );
    },

    async ensureSharedBotToken() {
      if (this.sharedBotToken) return this.sharedBotToken;
      const res = await fetch(`${DEFAULT_SERVER}/_matrix/client/v3/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "m.login.password",
          identifier: { type: "m.id.user", user: RELAY_BOT_USER },
          password: RELAY_BOT_PASS
        })
      });
      const data = await res.json();
      if (!res.ok || !data.access_token) {
        throw new Error(data.error || "Could not connect to Stump Data Relay");
      }
      this.sharedBotToken = data.access_token;
      sessionStorage.setItem("gtag_guest_token", data.access_token);
      if (data.user_id) sessionStorage.setItem("gtag_guest_bot_id", data.user_id);
      return this.sharedBotToken;
    },

    async ensureDataRoom() {
      const auth = this.getAuthContext();
      if (!auth.token) await this.ensureSharedBotToken();
      const { token, server } = this.getAuthContext();

      if (!this.dataRoomId) {
        const lookup = await fetch(
          `${server}/_matrix/client/v3/directory/room/${encodeURIComponent(DATA_ROOM_ALIAS)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (lookup.ok) {
          const info = await lookup.json();
          this.dataRoomId = info.room_id;
        } else if (lookup.status === 404) {
          // Self-heal: create #stump-network-data if missing
          const createRes = await fetch(`${server}/_matrix/client/v3/createRoom`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              room_alias_name: "stump-network-data",
              name: "Stump Network Data",
              preset: "public_chat"
            })
          });
          const created = await createRes.json();
          if (!createRes.ok || !created.room_id) {
            throw new Error(created.error || "Failed to initialize #stump-network-data");
          }
          this.dataRoomId = created.room_id;
        } else {
          throw new Error(`Data room lookup failed (${lookup.status})`);
        }
        localStorage.setItem("gtag_data_room_id", this.dataRoomId);
      }

      await fetch(`${server}/_matrix/client/v3/join/${encodeURIComponent(this.dataRoomId)}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: "{}"
      }).catch(() => {});

      return this.dataRoomId;
    },

    async readUserState(username) {
      const roomId = await this.ensureDataRoom();
      const { token, server } = this.getAuthContext();
      const key = stateKeyFor(username);
      if (!key) return null;

      const res = await fetch(
        `${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${USER_EVENT_TYPE}/${encodeURIComponent(key)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`State read error (${res.status})`);
      const data = await res.json();
      if (data && data.username) this.directoryCache.set(key, data);
      return data;
    },

    async writeUserState(profileObj, useKeepalive = false) {
      const key = stateKeyFor(profileObj.username);
      if (!key || profileObj.accountType === "guest") return false;

      const roomId = await this.ensureDataRoom();
      const { token, server, isVipAccount } = this.getAuthContext();
      if (!token) return false;

      const payload = {
        ...DEFAULT_PROFILE(),
        ...profileObj,
        version: 2,
        updatedAt: Date.now()
      };

      // Cache locally for instant offline hydration
      localStorage.setItem(`gtag_os2_profile_${key}`, JSON.stringify(payload));
      this.directoryCache.set(key, payload);

      // For Element VIP accounts, also mirror full profile to private account_data
      if (isVipAccount) {
        const mxUser = localStorage.getItem("gtag_mx_user") || "";
        if (mxUser) {
          fetch(
            `${server}/_matrix/client/v3/user/${encodeURIComponent(mxUser)}/account_data/${VIP_ACCOUNT_DATA_TYPE}`,
            {
              method: "PUT",
              keepalive: useKeepalive,
              headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
              body: JSON.stringify(payload)
            }
          ).catch(() => {});
        }
      }

      // Public/shared profile state in #stump-network-data (omit hashes for VIP accounts)
      const roomPayload = isVipAccount
        ? { ...payload, passwordHash: "", recoveryHash: "" }
        : payload;

      const res = await fetch(
        `${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${USER_EVENT_TYPE}/${encodeURIComponent(key)}`,
        {
          method: "PUT",
          keepalive: useKeepalive,
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(roomPayload)
        }
      );

      if (res.ok) {
        this.dirty = false;
        this.lastSyncTs = Date.now();
        this.updateSettingsSyncUI();
      }
      return res.ok;
    },

    scheduleSync(immediate = false) {
      if (this.profile.accountType === "guest" || !this.profile.username) return;
      this.dirty = true;
      clearTimeout(this.syncTimer);
      if (immediate) {
        this.writeUserState(this.profile).catch(() => {});
        return;
      }
      this.syncTimer = setTimeout(() => {
        if (this.dirty) this.writeUserState(this.profile).catch(() => {});
      }, 2500);
    },

    // Register a new Normal Account with SHA-256 password & one-time recovery code
    async registerNormalAccount(rawUsername, password) {
      const username = normalizeUsername(rawUsername);
      if (username.length < 3) throw new Error("USERNAME MUST BE AT LEAST 3 CHARS.");
      if (username.toLowerCase() === RELAY_BOT_USER) throw new Error("USERNAME RESERVED.");
      if (!password || password.length < 4) throw new Error("PASSWORD MUST BE AT LEAST 4 CHARS.");

      await this.ensureSharedBotToken();
      const existing = await this.readUserState(username);
      if (existing && existing.passwordHash) {
        throw new Error("USERNAME ALREADY TAKEN.");
      }

      const recoveryCode = generateRecoveryCode();
      const [passwordHash, recoveryHash] = await Promise.all([
        sha256Hex(password),
        sha256Hex(recoveryCode.toUpperCase())
      ]);

      const newProfile = {
        ...DEFAULT_PROFILE(),
        username,
        accountType: "normal",
        passwordHash,
        recoveryHash,
        bananas: parseInt(localStorage.getItem("gtag_bananas") || "0", 10),
        playtime: parseInt(localStorage.getItem("gtag_total_playtime") || "0", 10),
        updatedAt: Date.now()
      };

      const saved = await this.writeUserState(newProfile);
      if (!saved) throw new Error("FAILED TO SAVE ACCOUNT TO #DATA.");

      this.activateLocalSession(newProfile);
      return { profile: newProfile, recoveryCode };
    },

    // Log into an existing Normal Account
    async loginNormalAccount(rawUsername, password) {
      const username = normalizeUsername(rawUsername);
      if (!username || !password) throw new Error("ENTER USERNAME AND PASSWORD.");

      await this.ensureSharedBotToken();
      const remote = await this.readUserState(username);
      if (!remote || !remote.passwordHash) {
        throw new Error("ACCOUNT NOT FOUND.");
      }

      const inputHash = await sha256Hex(password);
      if (inputHash !== remote.passwordHash) {
        throw new Error("INCORRECT PASSWORD.");
      }

      const merged = { ...DEFAULT_PROFILE(), ...remote, username: remote.username || username, accountType: "normal" };
      this.activateLocalSession(merged);
      return merged;
    },

    // Reset password using SHA-256 verified recovery code & issue a fresh recovery code
    async resetPasswordWithRecovery(rawUsername, recoveryCodeInput, newPassword) {
      const username = normalizeUsername(rawUsername);
      if (!username || !recoveryCodeInput || !newPassword || newPassword.length < 4) {
        throw new Error("FILL ALL FIELDS (NEW PASS MIN 4 CHARS).");
      }

      await this.ensureSharedBotToken();
      const remote = await this.readUserState(username);
      if (!remote || !remote.recoveryHash) throw new Error("ACCOUNT NOT FOUND.");

      const providedRecHash = await sha256Hex(recoveryCodeInput.trim().toUpperCase());
      if (providedRecHash !== remote.recoveryHash) {
        throw new Error("INVALID RECOVERY CODE.");
      }

      const nextRecoveryCode = generateRecoveryCode();
      const [newPassHash, newRecHash] = await Promise.all([
        sha256Hex(newPassword),
        sha256Hex(nextRecoveryCode)
      ]);

      const updated = {
        ...DEFAULT_PROFILE(),
        ...remote,
        username: remote.username || username,
        accountType: "normal",
        passwordHash: newPassHash,
        recoveryHash: newRecHash,
        updatedAt: Date.now()
      };

      await this.writeUserState(updated);
      this.activateLocalSession(updated);
      return { profile: updated, recoveryCode: nextRecoveryCode };
    },

    // Hydrate or initialize an Element VIP account from private account_data + #data
    async hydrateVipAccount(mxUserId) {
      const username = normalizeUsername(mxUserId);
      const { token, server } = this.getAuthContext();
      let remoteProfile = null;

      if (token && mxUserId) {
        try {
          const adRes = await fetch(
            `${server}/_matrix/client/v3/user/${encodeURIComponent(mxUserId)}/account_data/${VIP_ACCOUNT_DATA_TYPE}`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (adRes.ok) remoteProfile = await adRes.json();
        } catch (_) {}
      }

      if (!remoteProfile) {
        try {
          remoteProfile = await this.readUserState(username);
        } catch (_) {}
      }

      const cached = this.loadLocalCachedProfile(username);
      const base = (remoteProfile && (!cached || (remoteProfile.updatedAt || 0) >= (cached.updatedAt || 0)))
        ? remoteProfile
        : (cached || {});

      const merged = {
        ...DEFAULT_PROFILE(),
        ...base,
        username,
        accountType: "vip"
      };

      if (!merged.activePrefix) merged.activePrefix = "VIP";
      this.activateLocalSession(merged);
      await this.writeUserState(merged);
      return merged;
    },

    loadLocalCachedProfile(username) {
      try {
        const raw = localStorage.getItem(`gtag_os2_profile_${stateKeyFor(username)}`);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    },

    activateLocalSession(profileObj) {
      this.profile = { ...DEFAULT_PROFILE(), ...profileObj };
      if (this.profile.accountType === "normal") {
        sessionStorage.setItem("gtag_normal_active", "1");
        sessionStorage.setItem("gtag_normal_user", this.profile.username);
        sessionStorage.setItem("gtag_guest_nick", this.profile.username);
        localStorage.setItem("gtag_saved_guest_nick", this.profile.username);
      }

      // Sync developer unlock state with Hack terminal
      if (this.profile.isDeveloper) {
        sessionStorage.setItem("gtag_hack_unlocked", "1");
      }

      // Push cloud values into banana-shop & playtime storage
      localStorage.setItem("gtag_bananas", String(this.profile.bananas || 0));
      localStorage.setItem("gtag_total_playtime", String(this.profile.playtime || 0));
      localStorage.setItem("gtag_banana_unlocks", JSON.stringify(this.profile.unlocked || {}));
      localStorage.setItem("gtag_banana_prefix", this.profile.customPrefixText || "");
      localStorage.setItem("gtag_banana_os_title", this.profile.osTitle || "");
      localStorage.setItem("gtag_banana_theme", this.profile.theme || "default");
      localStorage.setItem("gtag_banana_vip_exp", String(this.profile.vipExp || 0));
      localStorage.setItem("gtag_banana_mods", JSON.stringify(this.profile.shopMods || {}));
      localStorage.setItem("gtag_banana_stocks", JSON.stringify(this.profile.portfolio || {}));

      window.applyCloudProfileToShop?.(this.profile);
      window.syncModUI?.();
      this.updateSettingsSyncUI();
    },

    clearSession() {
      clearTimeout(this.syncTimer);
      this.profile = DEFAULT_PROFILE();
      this.dirty = false;
      sessionStorage.removeItem("gtag_normal_active");
      sessionStorage.removeItem("gtag_normal_user");
      this.updateSettingsSyncUI();
    },

    // Sync updates coming from banana-shop.js
    syncFromShopStore(shopState) {
      if (!this.profile.username || this.profile.accountType === "guest") return;
      this.profile.bananas = shopState.bananas;
      this.profile.unlocked = { ...shopState.unlocked };
      this.profile.customPrefixText = shopState.prefix || "";
      this.profile.osTitle = shopState.osTitle || "";
      this.profile.theme = shopState.theme || "default";
      this.profile.vipExp = shopState.vipExp || 0;
      this.profile.shopMods = { ...shopState.mods };
      this.profile.portfolio = { ...shopState.portfolio };
      this.profile.playtime = parseInt(localStorage.getItem("gtag_total_playtime") || String(this.profile.playtime), 10);

      // Keep activePrefix valid if a prefix was just bought or expired
      const valid = this.getAvailablePrefixes().map(p => p.id);
      if (this.profile.activePrefix && !valid.includes(this.profile.activePrefix)) {
        this.profile.activePrefix = valid[0] || "";
      }
      this.scheduleSync(false);
    },

    // Single Active Prefix Cap (Max 1 equipped badge)
    getAvailablePrefixes() {
      const p = this.profile;
      const list = [];
      if (p.isDeveloper) list.push({ id: "DEV", label: "[DEV]" });
      if (p.accountType === "vip" || Date.now() < (p.vipExp || 0)) {
        list.push({ id: "VIP", label: "[VIP]" });
      }
      if (p.unlocked?.goldenName) list.push({ id: "GOLD", label: "[GOLD]" });
      if (p.unlocked?.prefix && p.customPrefixText?.trim()) {
        const tag = p.customPrefixText.trim().toUpperCase();
        list.push({ id: `CUSTOM:${tag}`, label: `[${tag}]` });
      }
      return list;
    },

    setActivePrefix(prefixId) {
      const valid = this.getAvailablePrefixes();
      if (!prefixId) {
        this.profile.activePrefix = "";
      } else if (valid.some(v => v.id === prefixId)) {
        this.profile.activePrefix = prefixId;
      }
      this.scheduleSync(true);
      window.applyCloudProfileToShop?.(this.profile);
      this.updateSettingsSyncUI();
    },

    getEffectivePrefixBadge() {
      const valid = this.getAvailablePrefixes();
      if (!valid.length) return "";
      const chosen = valid.find(v => v.id === this.profile.activePrefix);
      return chosen ? chosen.label : "";
    },

    // Shared Developer Verification (Settings & Hack Terminal)
    async verifyDevCode(rawCode) {
      const [inputHash, expectedHash] = await Promise.all([
        sha256Hex((rawCode || "").trim()),
        sha256Hex(atob(DEV_CODE_B64))
      ]);
      return inputHash === expectedHash;
    },

    async registerDeveloper(rawCode) {
      const ok = await this.verifyDevCode(rawCode);
      if (!ok) return false;
      this.profile.isDeveloper = true;
      if (!this.profile.activePrefix) this.profile.activePrefix = "DEV";
      sessionStorage.setItem("gtag_hack_unlocked", "1");
      this.scheduleSync(true);
      this.updateSettingsSyncUI();
      return true;
    },

    // Fetch all #stump-network-data state events in one request (Blog + User Directory)
    async fetchAllDataRoomState() {
      const roomId = await this.ensureDataRoom();
      const { token, server } = this.getAuthContext();
      const res = await fetch(
        `${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) throw new Error(`State sync failed (${res.status})`);
      const events = await res.json();
      const posts = [];

      for (const ev of events) {
        if (ev.type === USER_EVENT_TYPE && ev.content?.username) {
          this.directoryCache.set(stateKeyFor(ev.content.username), ev.content);
        } else if (ev.type === BLOG_EVENT_TYPE && ev.content && !ev.content.deleted) {
          posts.push({ id: ev.state_key, ...ev.content });
        }
      }

      // Pin developer posts at top, then sort newest-first
      posts.sort((a, b) => {
        if (Boolean(a.isDev) !== Boolean(b.isDev)) return a.isDev ? -1 : 1;
        return (b.timestamp || 0) - (a.timestamp || 0);
      });

      return { posts, users: Array.from(this.directoryCache.values()) };
    },

    async createBlogPost(title, body) {
      if (!this.profile.username || this.profile.accountType === "guest") {
        throw new Error("SIGN IN WITH A NORMAL OR VIP ACCOUNT TO POST.");
      }
      const cleanTitle = (title || "").trim().slice(0, 60);
      const cleanBody = (body || "").trim().slice(0, this.profile.isDeveloper ? 1200 : 400);
      if (!cleanTitle || !cleanBody) throw new Error("TITLE AND MESSAGE REQUIRED.");

      const roomId = await this.ensureDataRoom();
      const { token, server } = this.getAuthContext();
      const postId = `${Date.now()}_${stateKeyFor(this.profile.username)}`;
      const payload = {
        title: cleanTitle,
        body: cleanBody,
        author: this.profile.username,
        isDev: Boolean(this.profile.isDeveloper),
        activePrefix: this.getEffectivePrefixBadge(),
        timestamp: Date.now(),
        deleted: false
      };

      const res = await fetch(
        `${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${BLOG_EVENT_TYPE}/${encodeURIComponent(postId)}`,
        {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        }
      );
      if (!res.ok) throw new Error(`Post failed (${res.status})`);
      return { id: postId, ...payload };
    },

    async deleteBlogPost(postId, authorName) {
      const isOwner = stateKeyFor(authorName) === stateKeyFor(this.profile.username);
      if (!isOwner && !this.profile.isDeveloper) {
        throw new Error("ONLY THE AUTHOR OR A [DEV] CAN DELETE THIS POST.");
      }
      const roomId = await this.ensureDataRoom();
      const { token, server } = this.getAuthContext();
      const res = await fetch(
        `${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${BLOG_EVENT_TYPE}/${encodeURIComponent(postId)}`,
        {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ deleted: true, deletedBy: this.profile.username, deletedAt: Date.now() })
        }
      );
      return res.ok;
    },

    // Friends / Social persistence
    async sendFriendRequest(targetUsername) {
      const target = normalizeUsername(targetUsername);
      if (!target || stateKeyFor(target) === stateKeyFor(this.profile.username)) {
        throw new Error("INVALID TARGET USERNAME.");
      }
      const targetProfile = await this.readUserState(target);
      if (!targetProfile) throw new Error("PLAYER ACCOUNT NOT FOUND IN #DATA.");

      if (!this.profile.friends.includes(target) && !this.profile.friendRequestsOut.includes(target)) {
        this.profile.friendRequestsOut.push(target);
        this.scheduleSync(true);
      }
      return targetProfile;
    },

    acceptFriend(peerUsername) {
      const peer = normalizeUsername(peerUsername);
      this.profile.friendRequestsIn = this.profile.friendRequestsIn.filter(u => stateKeyFor(u) !== stateKeyFor(peer));
      this.profile.friendRequestsOut = this.profile.friendRequestsOut.filter(u => stateKeyFor(u) !== stateKeyFor(peer));
      if (!this.profile.friends.some(u => stateKeyFor(u) === stateKeyFor(peer))) {
        this.profile.friends.push(peer);
      }
      this.scheduleSync(true);
    },

    removeFriend(peerUsername) {
      const key = stateKeyFor(peerUsername);
      this.profile.friends = this.profile.friends.filter(u => stateKeyFor(u) !== key);
      this.profile.friendRequestsIn = this.profile.friendRequestsIn.filter(u => stateKeyFor(u) !== key);
      this.profile.friendRequestsOut = this.profile.friendRequestsOut.filter(u => stateKeyFor(u) !== key);
      this.scheduleSync(true);
    },

    // Injects Active Prefix Selector, Developer Registration & Cloud Sync controls into #tab-settings
    injectSettingsControls() {
      const settingsTab = document.getElementById("tab-settings");
      if (!settingsTab || document.getElementById("os2-account-settings-box")) return;

      const box = document.createElement("div");
      box.id = "os2-account-settings-box";
      box.className = "gtag-panel-box";
      box.style.marginTop = "10px";
      box.innerHTML = `
        <div style="font-size:8px; color:#ffaa00; margin-bottom:8px;">ACCOUNT, PREFIX (MAX 1) &amp; DEVELOPER STATUS</div>
        <div class="gtag-setting-row">
          <span>ACTIVE PREFIX (MAX 1)</span>
          <select id="os2-prefix-select" class="gtag-btn" style="font-size:7px;"></select>
        </div>
        <div class="gtag-setting-row">
          <span>DEVELOPER STATUS</span>
          <div id="os2-dev-controls" style="display:flex; gap:6px; align-items:center;">
            <input id="os2-dev-code-input" type="password" placeholder="DEV CODE..." style="width:125px; background:#0a0f0a; border:1px solid #33ff33; color:#33ff33; font-family:'Press Start 2P',monospace; font-size:7px; padding:5px;" />
            <button id="os2-dev-register-btn" type="button" class="gtag-btn" style="font-size:7px;">REGISTER</button>
          </div>
        </div>
        <div class="gtag-setting-row">
          <span id="os2-sync-status-lbl">CLOUD SYNC: LOCAL</span>
          <button id="os2-force-sync-btn" type="button" class="gtag-btn" style="font-size:7px;">SYNC NOW</button>
        </div>
      `;
      settingsTab.appendChild(box);

      const devInput = document.getElementById("os2-dev-code-input");
      ["keydown", "keyup", "keypress"].forEach(ev =>
        devInput?.addEventListener(ev, e => e.stopPropagation())
      );

      document.getElementById("os2-prefix-select")?.addEventListener("change", e => {
        this.setActivePrefix(e.target.value);
        window.triggerModToast?.("PREFIX UPDATED", this.getEffectivePrefixBadge() || "NONE");
      });

      document.getElementById("os2-dev-register-btn")?.addEventListener("click", async () => {
        const code = devInput?.value || "";
        const ok = await this.registerDeveloper(code);
        if (ok) {
          if (devInput) devInput.value = "";
          window.playTerminalSfx?.("vip");
          window.triggerModToast?.("DEVELOPER REGISTERED", "[DEV] PREFIX & RED NAME UNLOCKED!");
        } else {
          window.playTerminalSfx?.("error");
          window.triggerModToast?.("INVALID CODE", "DEVELOPER CODE REJECTED.");
        }
      });

      document.getElementById("os2-force-sync-btn")?.addEventListener("click", async () => {
        if (this.profile.accountType === "guest" || !this.profile.username) {
          return window.triggerModToast?.("GUEST MODE", "SIGN IN TO SYNC TO #DATA.");
        }
        const ok = await this.writeUserState(this.profile);
        window.triggerModToast?.(ok ? "SYNC COMPLETE" : "SYNC FAILED", ok ? "SAVED TO #STUMP-NETWORK-DATA" : "CHECK CONNECTION");
      });

      this.updateSettingsSyncUI();
    },

    updateSettingsSyncUI() {
      const sel = document.getElementById("os2-prefix-select");
      if (sel) {
        const opts = [{ id: "", label: "NONE" }, ...this.getAvailablePrefixes()];
        sel.innerHTML = opts
          .map(o => `<option value="${o.id}" ${this.profile.activePrefix === o.id ? "selected" : ""}>${o.label}</option>`)
          .join("");
      }

      const devWrap = document.getElementById("os2-dev-controls");
      if (devWrap && this.profile.isDeveloper) {
        devWrap.innerHTML = `<span style="color:#ff3b3b; font-size:8px;">REGISTERED [DEV]</span>`;
      }

      const syncLbl = document.getElementById("os2-sync-status-lbl");
      if (syncLbl) {
        if (this.profile.accountType === "guest" || !this.profile.username) {
          syncLbl.textContent = "CLOUD SYNC: GUEST (LOCAL ONLY)";
        } else {
          const ts = this.lastSyncTs ? new Date(this.lastSyncTs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "READY";
          syncLbl.textContent = `CLOUD (#DATA): ${this.dirty ? "PENDING..." : ts}`;
        }
      }
    }
  };

  window.GorillaStorage = GorillaStorage;
  window.GorillaModsDB = ModArchiveDB;

  window.addEventListener("pagehide", () => {
    if (GorillaStorage.dirty && GorillaStorage.profile.username) {
      GorillaStorage.writeUserState(GorillaStorage.profile, true).catch(() => {});
    }
  });

  document.addEventListener("DOMContentLoaded", () => {
    GorillaStorage.injectSettingsControls();
    // Restore active Normal Account across page reloads if present
    const savedNormalUser = sessionStorage.getItem("gtag_normal_user");
    if (sessionStorage.getItem("gtag_normal_active") === "1" && savedNormalUser) {
      const cached = GorillaStorage.loadLocalCachedProfile(savedNormalUser);
      if (cached) GorillaStorage.activateLocalSession(cached);
    }
  });
})();
