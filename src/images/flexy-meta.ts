// ── Images: flexy meta ──────────────────────────────────────────────────────

// The receiving end of the bridge's "use as my settings" button.
//
// The script cannot read DOM attributes, and the bridge must not own the
// settings — so the exchange runs through a hidden TEXT INPUT the script owns.
// The bridge types a JSON payload into it exactly the way it fills the prompt
// box, onChange fires here, and the script decides what to do with it. That is
// the only data path between the two that already exists.
function buildFlexyAdoptDoor(): UIPart {
    return api.v1.ui.part.textInput({
        id: "nai-flexy-adopt",
        initialValue: "",
        placeholder: "",
        style: { width: "0", height: "0", padding: "0", margin: "0", border: "none",
                 background: "transparent", fontSize: "0px", opacity: "0",
                 position: "absolute", pointerEvents: "none", overflow: "hidden" },
        onChange: (val: string) => {
            void (async () => {
                const raw = (val || "").trim();
                if (!raw) return;
                try {
                    const d = JSON.parse(raw);
                    const p = await getPrefs();
                    const next = { ...p };
                    if (typeof d.style === "string")    next.imageStyleTags    = d.style;
                    if (typeof d.quality === "string")  next.imageQualityTags  = d.quality;
                    if (typeof d.negative === "string") next.imageNegativeTags = d.negative;
                    await savePrefs(next);
                    api.v1.ui.toast("Image settings adopted.", { type: "success" });
                } catch (e) {
                    api.v1.error("[Flexy] adopt failed", e);
                }
            })();
        }
    });
}

function buildFlexyMetaHiddenPart(msgId: string, req: Record<string, any> | null | undefined): UIPart {
    return api.v1.ui.part.box({
        id: `nai-flexy-${msgId}`,
        style: { fontSize: "0", lineHeight: "0", height: "0", overflow: "hidden", margin: "0", padding: "0", border: "none" },
        content: [api.v1.ui.part.text({ text: JSON.stringify(metaFlexyFromReq(req)), style: { fontSize: "0" } })]
    });
}

function metaFlexyFromReq(req: Record<string, any> | null | undefined): Record<string, string> {
    const r = req || {};
    return {
        flexyPrompt: typeof r.flexyPrompt === "string" ? r.flexyPrompt : "",
        flexyStyle: typeof r.flexyStyle === "string" ? r.flexyStyle : "",
        flexyQuality: typeof r.flexyQuality === "string" ? r.flexyQuality : "",
        flexyNegative: typeof r.flexyNegative === "string" ? r.flexyNegative : "",
        genSettings: _genSettingsCache ? JSON.stringify(_genSettingsCache) : "",
    };
}

