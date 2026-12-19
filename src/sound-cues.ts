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


// ── Voice messages ──
// 9.1.6: voice messages can use the browser's own voice instead of NovelAI's.
// Like the sound cues, the script cannot speak in the browser itself: it writes
// "nai-tts:<uuid>|<voice>|<text>" into the hidden part below, and the bridge
// (8.4.22+) speaks the text when the uuid changes. The part always starts empty,
// so a redraw never speaks the last message again.
const TTS_CUE_PART_ID = "nai-tts-cue";

function ttsCuePart(): UIPart {
    return api.v1.ui.part.text({
        id: TTS_CUE_PART_ID,
        text: "nai-tts:",
        style: { fontSize: "0px", lineHeight: "0", height: "0px", overflow: "hidden", color: "transparent", margin: "0", padding: "0", userSelect: "none" }
    });
}

// 9.1.6: removes what a voice should not read. The old filter kept only Latin and
// Cyrillic letters, so it dropped Greek, Chinese and other alphabets, and turned
// a curly apostrophe into a space ("don t"). No "u" flag: the surrogate ranges
// remove emoji one half at a time.
function prepareTtsText(raw: string): string {
    return String(raw || "")
        .replace(/\*[^*]*\*/g, " ")
        .replace(/(?<![0-9])[:;=]-?[)(\]\[3DPpOo](?![A-Za-z0-9])/g, " ")
        .replace(/[☀-➿⬀-⯿‍️\uD800-\uDFFF]/g, " ")
        .replace(/[*_~#`<>\[\]{}|\\^]/g, " ")
        .replace(/ +([.,!?;:])/g, "$1")
        .replace(/\s{2,}/g, " ")
        .trim();
}

async function speakVoiceText(raw: string, speaker?: {
    ttsVoice?: string;
    ttsRate?: number;
    ttsPitch?: number;
} | null): Promise<void> {
    const text = prepareTtsText(raw);
    if (!text) { api.v1.ui.toast("Nothing to speak.", { type: "warning" }); return; }
    const own = String(speaker?.ttsVoice || "").trim();
    if (own === TTS_NOVELAI_VOICE) {
        await (api.v1 as any).tts.speak(text);
        return;
    }
    const prefs: any = await getPrefs();
    const rate = speaker?.ttsRate ?? prefs.ttsRate ?? 1;
    const pitch = speaker?.ttsPitch ?? prefs.ttsPitch ?? 1;
    if (own) {
        await sendBrowserTtsCue(own, text, rate, pitch);
        return;
    }
    if (prefs.ttsBrowser === true) {
        await sendBrowserTtsCue(String(prefs.ttsBrowserVoice || ""), text, rate, pitch);
        return;
    }
    await (api.v1 as any).tts.speak(text);
}
