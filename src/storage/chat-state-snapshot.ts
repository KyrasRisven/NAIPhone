// ── Storage: chat state snapshot ────────────────────────────────────────────
//
// Loading chat state is expensive: two full storage reads (every contact, every
// avatar, every message), two parses, migrations over all of it, and a full
// "last good" copy written to temp storage. One screen redraw asks for it many
// times. A burst of loads now shares one read: the loaded state is kept for a
// moment and each caller gets its own copy of it, so callers can still change
// what they get without affecting anyone else.
//
// Any write clears it. The epoch stops a load that was already in flight when
// a write happened from re-installing the older data.
var _chatStateSnap: { at: number; state: ChatStorage; base: ChatStorage } | null = null;
var _chatStateLoadInFlight: { epoch: number; promise: Promise<{ state: ChatStorage; base: ChatStorage }> } | null = null;
var _lastGoodReadWriteAt = 0;
var _chatStateSnapEpoch = 0;
// 9.1.11: safe to keep longer because writes, migrations, heals and story undo/redo all call invalidateChatStateSnap().
const CHAT_STATE_SNAP_TTL_MS = 15000;

function invalidateChatStateSnap(): void {
    _chatStateSnap = null;
    _chatStateLoadInFlight = null;
    _chatStateSnapEpoch++;
}

// Structure is copied; strings (avatars, message text) are shared, not copied,
// which is why this is far cheaper than re-reading or JSON round-tripping.
function cloneChatStateTree<T>(v: T): T {
    // Iterative on purpose: the script engine has a small call stack, and this
    // runs on every state read.
    if (v === null || typeof v !== "object") return v;
    const root: any = Array.isArray(v) ? new Array((v as any).length) : {};
    const work: [any, any][] = [[v, root]];
    while (work.length) {
        const pair = work.pop() as [any, any];
        const src = pair[0], dst = pair[1];
        if (Array.isArray(src)) {
            for (let i = 0; i < src.length; i++) {
                const x = src[i];
                if (x !== null && typeof x === "object") {
                    const c: any = Array.isArray(x) ? new Array(x.length) : {};
                    dst[i] = c;
                    work.push([x, c]);
                } else dst[i] = x;
            }
        } else {
            for (const k in src) {
                if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
                const x = src[k];
                if (x !== null && typeof x === "object") {
                    const c: any = Array.isArray(x) ? new Array(x.length) : {};
                    dst[k] = c;
                    work.push([x, c]);
                } else dst[k] = x;
            }
        }
    }
    return root;
}

