// ── Tokens: output allowance ────────────────────────────────────────────────
//
// NovelAI gives a script a limited allowance of output tokens that drains as
// it generates and refills over time. Asking for more than is left fails
// outright ("Insufficient output token budget ... Requested: N, Available: M").
// A multi-part epilogue can need more than the whole allowance, so it must
// (a) shrink a request to what is available, and (b) stop cleanly and let the
// player continue later instead of losing what was written.
function parseAvailableOutputBudget(err: any): number | null {
    const m = String((err && (err.message || err)) || "").match(/Available:\s*(\d+)/i);
    return m ? Number(m[1]) : null;
}

// Asks NovelAI how much is left, if this build of the script API offers that.
// Guarded three ways (missing, throwing, never answering) because the call is
// not one this script has relied on before.
async function queryOutputBudget(): Promise<number | null> {
    try {
        const scriptApi = (api.v1 as any).script;
        if (!scriptApi || typeof scriptApi.getAllowedOutput !== "function") return null;
        const asked = Promise.resolve(scriptApi.getAllowedOutput()).then((v: any) => (typeof v === "number" && isFinite(v) ? v : null), () => null);
        const gaveUp = new Promise<null>(r => { api.v1.timers.setTimeout(() => r(null), 1500); });
        return await Promise.race([asked, gaveUp]);
    } catch (e) { return null; }
}

function _outputRemainingColor(remainingMs: number): string {
    if (remainingMs > 3 * 60 * 1000) return "#ef4444";  // > 3m red
    if (remainingMs > 2 * 60 * 1000) return "#f97316";  // > 2m orange
    if (remainingMs > 1 * 60 * 1000) return "#facc15";  // > 1m yellow
    return "#22c55e";  // otherwise green
}

async function openOutputTokenInfoModal(): Promise<void> {
    const snapshot = await getOutputTokenBudgetSnapshot();
    const nowMs = Date.now();
    const rows: UIPart[] = [];

    // Calculate countdown for each entry (4 minutes = 240 seconds)
    const MAX_AGE_MS = 240 * 1000;  // 4 minutes
    const countdownRows = snapshot.output.map(e => ({
        entry: e,
        ageMs: nowMs - e.createdAt,
        remainingMs: Math.max(0, MAX_AGE_MS - (nowMs - e.createdAt))
    }));

    // Sort by age ascending (oldest first) and take only 10 oldest
    countdownRows.sort((a, b) => a.ageMs - b.ageMs);
    const oldestTen = countdownRows.slice(0, 10);

    for (const item of oldestTen) {
        const remainingSec = Math.max(0, Math.floor(item.remainingMs / 1000));
        const m = Math.floor(remainingSec / 60);
        const s = remainingSec % 60;
        const countdownStr = `${m}m ${String(s).padStart(2, '0')}s`;
        
        rows.push(api.v1.ui.part.row({
            style: { justifyContent: "space-between", alignItems: "center", gap: "8px", margin: "0", padding: "0" },
            content: [
                api.v1.ui.part.text({ text: String(item.entry.tokens), style: { fontWeight: "bold", margin: "0", width: "64px", minWidth: "64px" } }),
                api.v1.ui.part.text({ text: item.entry.source || "Other", style: { color: "rgba(160,160,160,0.8)", fontWeight: "normal", margin: "0", fontSize: "0.85em", width: "64px", minWidth: "64px" } }),
                api.v1.ui.part.text({ text: countdownStr, style: { color: _outputRemainingColor(item.remainingMs), margin: "0" } })
            ]
        }));
    }

    rows.push(api.v1.ui.part.row({
        style: { justifyContent: "space-between", alignItems: "center", gap: "8px", marginTop: "6px", borderTop: "1px solid rgba(255,255,255,0.12)", paddingTop: "6px" },
        content: [
            api.v1.ui.part.text({ text: String(snapshot.used), style: { fontWeight: "bold", color: "#60a5fa", margin: "0", width: "64px", minWidth: "64px" } }),
            api.v1.ui.part.text({ text: "", style: { margin: "0", width: "64px", minWidth: "64px" } }),
            api.v1.ui.part.text({ text: "Total", style: { margin: "0", opacity: "0.85" } })
        ]
    }));

    const docsUrl = "https://docs.novelai.net/en/scripting/generation-api#output-token-limits";

    let outputTokenModalHandle: any = null;
    const helperStatusParts = await buildPhoneHelperStatusParts();
    void pingPhoneHelpers();
    outputTokenModalHandle = await navModalOpen({
        title: "Output Token Limit",
        size: "small",
        content: [
            api.v1.ui.part.text({
                text: "Scripts are only about to generate a certain number of output tokens over a period of time. The current limit is 2048 output tokens every 4 minutes. Exceeding the limit will result in an error. Here is the list of your expiring requests (oldest 10):",
                style: { whiteSpace: "pre-wrap", lineHeight: "1.4", marginBottom: "8px" }
            }),
            api.v1.ui.part.row({
                style: { gap: "8px", marginBottom: "8px", alignItems: "center", justifyContent: "space-between" },
                content: [
                    api.v1.ui.part.column({ style: { gap: "4px", width: "240px" }, content: rows }),
                    api.v1.ui.part.button({
                        iconId: "refresh-cw",
                        text: "",
                        style: { width: "48px", height: "48px", minWidth: "48px", minHeight: "48px", padding: "0", border: "1px solid rgba(255,255,255,0.2)", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "50%", cursor: "pointer", fontSize: "28px" },
                        callback: async () => {
                            if (outputTokenModalHandle) outputTokenModalHandle.close();
                            await openOutputTokenInfoModal();
                        }
                    })
                ]
            }),
            ...helperStatusParts,
            api.v1.ui.part.button({
                text: docsUrl,
                style: { border: "none", background: "transparent", padding: "0", margin: "0", textDecoration: "underline", color: "#60a5fa", justifyContent: "flex-start", fontSize: "0.675rem" },
                callback: async () => {
                    try {
                        await api.v1.clipboard.writeText(docsUrl);
                        api.v1.ui.toast("Link copied.", { type: "success" });
                    } catch {
                        api.v1.ui.toast(docsUrl, { type: "info" });
                    }
                }
            })
        ]
    });
}

