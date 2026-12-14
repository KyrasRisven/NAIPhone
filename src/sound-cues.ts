// ============================================================================
// Sound cues
// ============================================================================
//
// naiscript has no audio API — tts is the only sound it can make, and that is
// speech. So the phone cannot play anything itself.
//
// Instead a screen carries a cue: a hidden text part holding a token like
// "nai-sfx:in:<uuid>". The companion userscript watches for it, and plays a
// sound when the token CHANGES. The uuid is the whole mechanism — without it a
// second message of the same kind would look identical to the first and nothing
// would fire.
//
// OFF BY DEFAULT. A phone that starts making noises in someone's writing
// session is an unwelcome surprise, and this is a public release.
//
// SILENT WITHOUT THE USERSCRIPT. The cue is inert text; if the companion is not
// installed nothing happens and nothing breaks. The setting says so.
//
// Session-only. A cue is something that just happened, not something to store.
type PhoneSfx = "in" | "out" | "notify" | "shutter" | "error";

let _phoneSfx: string = "";

async function phoneSoundOn(): Promise<boolean> {
    return (await getConfigValue("sound_effects")) === true;
}

// Fire-and-forget: callers should not have to await a sound.
function phoneCue(kind: PhoneSfx): void {
    void (async () => {
        try {
            if (!(await phoneSoundOn())) return;
            _phoneSfx = `nai-sfx:${kind}:${api.v1.uuid()}`;
        } catch (e) { /* a sound is never worth an exception */ }
    })();
}

// Appended to whatever is on screen. Zero height, so it costs no layout.
function phoneCuePart(): UIPart[] {
    if (!_phoneSfx) return [];
    const cue = _phoneSfx;
    _phoneSfx = "";   // 8.71.0: one sound, not one per redraw
    return [api.v1.ui.part.text({
        text: cue,
        style: {
            fontSize: "0px", lineHeight: "0", height: "0px", overflow: "hidden",
            color: "transparent", margin: "0", padding: "0", userSelect: "none"
        }
    })];
}

