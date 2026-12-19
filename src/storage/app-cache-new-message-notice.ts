// ── Storage: app cache & new-message notice ─────────────────────────────────
var _appCacheSnap: { at: number; data: AppCache } | null = null;
var _appCacheSnapEpoch = 0;
var _appCacheLoadInFlight: { epoch: number; promise: Promise<AppCache> } | null = null;
const APP_CACHE_SNAP_TTL_MS = 3000;
function invalidateAppCacheSnap(): void {
    _appCacheSnap = null;
    _appCacheLoadInFlight = null;
    _appCacheSnapEpoch++;
}

// Loads transient UI state (draft text, typing indicator) from api.v1.storage with safe defaults.
async function getAppCache(): Promise<AppCache> {
    if (_appCacheSnap && Date.now() - _appCacheSnap.at < APP_CACHE_SNAP_TTL_MS) {
        return cloneChatStateTree(_appCacheSnap.data);
    }
    const _epoch = _appCacheSnapEpoch;
    if (_appCacheLoadInFlight && _appCacheLoadInFlight.epoch === _epoch) {
        return cloneChatStateTree(await _appCacheLoadInFlight.promise);
    }
    const _p = (async (): Promise<AppCache> => {
        // 9.1.11 (B35): pass a fresh default clone so DEFAULT_CACHE is never mutated.
        const stored = await guardedStorageGetOrDefault(STORAGE_KEY_CACHE, { ...DEFAULT_CACHE, chat_sim_draft_msg: {} }) as AppCache;
        let _cacheDirty = false;
        if (!stored.chat_sim_draft_msg)         stored.chat_sim_draft_msg = {};
        if (!Array.isArray(stored.recentChats)) stored.recentChats = [];
        if (!stored.chat_sim_attachment_media_body) stored.chat_sim_attachment_media_body = {};
        if (!stored.chat_sim_typing_for)        stored.chat_sim_typing_for = "";
        if (!stored.chat_sim_add_contact_input) stored.chat_sim_add_contact_input = "";
        if (typeof stored.lastConversation !== "string") {
            stored.lastConversation = "";
            _cacheDirty = true;
        }
        if (!stored.chat_sim_force_scroll_bottom) stored.chat_sim_force_scroll_bottom = {};
        if (!stored.chat_sim_thought_frozen) stored.chat_sim_thought_frozen = {};
        if (typeof stored.scrollr_current_page !== "number" || !isFinite(stored.scrollr_current_page) || stored.scrollr_current_page < 1) {
            stored.scrollr_current_page = 1;
            _cacheDirty = true;
        }
        const _in = Array.isArray(stored.tokensInputUsage)
            ? stored.tokensInputUsage.map(_sanitizeTokenCounterEntry).filter(Boolean) as TokenCounterEntry[]
            : [];
        const _out = Array.isArray(stored.tokensOutputUsage)
            ? stored.tokensOutputUsage.map(_sanitizeTokenCounterEntry).filter(Boolean) as TokenCounterEntry[]
            : [];
        if (!Array.isArray(stored.tokensInputUsage) || _in.length !== stored.tokensInputUsage.length) {
            stored.tokensInputUsage = _in;
            _cacheDirty = true;
        }
        if (!Array.isArray(stored.tokensOutputUsage) || _out.length !== stored.tokensOutputUsage.length) {
            stored.tokensOutputUsage = _out;
            _cacheDirty = true;
        }
        if (_cacheDirty) await guardedStorageSet(STORAGE_KEY_CACHE, stored);
        if (_appCacheSnapEpoch === _epoch) {
            _appCacheSnap = { at: Date.now(), data: cloneChatStateTree(stored) };
        }
        return stored;
    })();
    _appCacheLoadInFlight = { epoch: _epoch, promise: _p };
    try {
        return cloneChatStateTree(await _p);
    } finally {
        if (_appCacheLoadInFlight && _appCacheLoadInFlight.epoch === _epoch) {
            _appCacheLoadInFlight = null;
        }
    }
}

// Persists transient UI state to api.v1.storage.
async function saveAppCache(cache: AppCache): Promise<void> {
    invalidateAppCacheSnap();
    try {
        await guardedStorageSet(STORAGE_KEY_CACHE, cache);
    } finally {
        invalidateAppCacheSnap();
    }
}

async function setNewMessageNotice(contactId: string, label: string = "New Message"): Promise<void> {
    const cache = await getAppCache();
    cache.new_message_notice_contact_id = contactId;
    cache.new_message_notice_label = label;
    cache.new_message_notice_token = Date.now();
    cache.new_message_notice_seen_token = 0;
    await saveAppCache(cache);
}

async function clearNewMessageNotice(): Promise<void> {
    const cache = await getAppCache();
    delete cache.new_message_notice_contact_id;
    delete cache.new_message_notice_label;
    delete cache.new_message_notice_token;
    delete cache.new_message_notice_seen_token;
    await saveAppCache(cache);
}

async function clearNewMessageNoticeIfMatching(contactId: string): Promise<void> {
    const cache = await getAppCache();
    const noticeContactId = String(cache.new_message_notice_contact_id || "").trim();
    if (!noticeContactId || noticeContactId !== contactId) return;
    delete cache.new_message_notice_contact_id;
    delete cache.new_message_notice_label;
    delete cache.new_message_notice_token;
    delete cache.new_message_notice_seen_token;
    await saveAppCache(cache);
}

async function takeNewMessageNoticeForRender(): Promise<{ contactId: string; label: string } | null> {
    const cache = await getAppCache();
    const contactId = String(cache.new_message_notice_contact_id || "").trim();
    const token = Number(cache.new_message_notice_token || 0);
    if (!contactId || !token) {
        if (cache.new_message_notice_contact_id || cache.new_message_notice_label || cache.new_message_notice_token || cache.new_message_notice_seen_token) {
            delete cache.new_message_notice_contact_id;
            delete cache.new_message_notice_label;
            delete cache.new_message_notice_token;
            delete cache.new_message_notice_seen_token;
            await saveAppCache(cache);
        }
        return null;
    }
    return { contactId, label: String(cache.new_message_notice_label || "New Message") };
}

function buildNewMessageNoticeButton(contactId: string, label: string): UIPart {
    return api.v1.ui.part.button({
        iconId: "mail",
        text: label,
        style: {
            fontWeight: "bold",
            fontSize: "14px",
            color: "#ffffff",
            background: "transparent",
            border: "none",
            padding: "0",
            margin: "0px 6px 0px 4px",
            gap: "3px",
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-start",
            flexShrink: "1",
            flexGrow: "0",
            minWidth: "36px",
            maxWidth: "140px",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            textAlign: "left"
        },
        callback: async () => {
            await clearNewMessageNotice();
            const cache = await getAppCache();
            if (!cache.chat_sim_force_scroll_bottom) cache.chat_sim_force_scroll_bottom = {};
            cache.chat_sim_force_scroll_bottom[contactId] = true;
            await saveAppCache(cache);
            await renderChatWindow(contactId, false);
        }
    });
}

