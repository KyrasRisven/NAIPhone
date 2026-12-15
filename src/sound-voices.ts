// ── Voice messages: device voices (by Cable) ────────────────────────────────
//
// Language, speed and pitch for voice messages read with the device's voice,
// globally (Settings › Sound) and per character (character settings, under
// Voice Messages Only). Scripts cannot reach speechSynthesis, so the bridge
// speaks, and sends back the list of voices installed on the device:
//   script → bridge   hidden text part nai-tts-cue:
//                     nai-tts:<uuid>[;r=<rate>][;p=<pitch>]|<voice>|<text>
//   bridge → script   hidden input with placeholder nai-tts-voices, filled with
//                     JSON [{"n":name,"l":lang,"d":1}], kept in storage under
//                     tts_browser_voices.
// A character's ttsVoice is "" (phone default), "@novelai" (always NovelAI's
// voice) or a language code (always the device voice in that language).

const TTS_NOVELAI_VOICE = "@novelai";

const TTS_VOICES_KEY = "tts_browser_voices";

const TTS_VOICES_MARK = "nai-tts-voices";

type TtsVoiceInfo = {
    n: string;
    l: string;
    d?: boolean;
};

let _ttsVoicesCache: TtsVoiceInfo[] | null = null;

function sanitizeTtsVoices(a: any[]): TtsVoiceInfo[] {
    const out: TtsVoiceInfo[] = [];
    const seen = new Set<string>();
    for (const v of a) {
        const n = String(v?.n ?? v?.name ?? "").replace(/[|\n]/g, " ").trim();
        if (!n || seen.has(n))
            continue;
        seen.add(n);
        out.push({ n, l: String(v?.l ?? v?.lang ?? "").replace(/_/g, "-").trim(), d: !!(v?.d ?? v?.default) });
    }
    return out.slice(0, 800);
}

async function getTtsVoiceList(): Promise<TtsVoiceInfo[]> {
    if (_ttsVoicesCache)
        return _ttsVoicesCache;
    try {
        const raw = await guardedStorageGet(TTS_VOICES_KEY);
        if (Array.isArray(raw))
            _ttsVoicesCache = sanitizeTtsVoices(raw);
    }
    catch (e) { }
    return _ttsVoicesCache || [];
}

function ttsVoicesInputPart(onVoices: (list: TtsVoiceInfo[]) => void): UIPart {
    return api.v1.ui.part.textInput({
        id: "nai-tts-voices-in",
        initialValue: "",
        placeholder: TTS_VOICES_MARK,
        style: { display: "none", height: "0px", margin: "0", padding: "0", border: "none", opacity: "0" },
        onChange: (val: string) => {
            const s = String(val || "").trim();
            if (!s.startsWith("["))
                return;
            let list: TtsVoiceInfo[];
            try {
                const a = JSON.parse(s);
                if (!Array.isArray(a))
                    return;
                list = sanitizeTtsVoices(a);
            }
            catch (e) {
                return;
            }
            if (!list.length)
                return;
            const same = JSON.stringify(list) === JSON.stringify(_ttsVoicesCache || []);
            _ttsVoicesCache = list;
            if (same)
                return;
            void guardedStorageSet(TTS_VOICES_KEY, list);
            onVoices(list);
        }
    } as any);
}

function clampTtsNum(n: any): number {
    const x = Number(n);
    if (!Number.isFinite(x))
        return 1;
    return Math.min(2, Math.max(0.5, Math.round(x * 100) / 100));
}

async function sendBrowserTtsCue(voice: string, text: string, rate?: number, pitch?: number): Promise<void> {
    const v = String(voice || "").replace(/[|\n]/g, " ").trim();
    const r = clampTtsNum(rate ?? 1);
    const p = clampTtsNum(pitch ?? 1);
    const tag = `${api.v1.uuid()}${r !== 1 ? `;r=${r}` : ""}${p !== 1 ? `;p=${p}` : ""}`;
    await api.v1.ui.updateParts([{ id: TTS_CUE_PART_ID, text: `nai-tts:${tag}|${v}|${text}` } as any]);
}

const TTS_LANG_NAMES: Record<string, string> = { af: "Afrikaans", am: "Amharic", ar: "Arabic", as: "Assamese", az: "Azerbaijani", be: "Belarusian", bg: "Bulgarian", bn: "Bengali", bs: "Bosnian", ca: "Catalan", cs: "Czech", cy: "Welsh", da: "Danish", de: "German", el: "Greek", en: "English", eo: "Esperanto", es: "Spanish", et: "Estonian", eu: "Basque", fa: "Persian", fi: "Finnish", fil: "Filipino", fr: "French", ga: "Irish", gl: "Galician", gu: "Gujarati", he: "Hebrew", iw: "Hebrew", hi: "Hindi", hr: "Croatian", hu: "Hungarian", hy: "Armenian", id: "Indonesian", in: "Indonesian", is: "Icelandic", it: "Italian", ja: "Japanese", jv: "Javanese", ka: "Georgian", kk: "Kazakh", km: "Khmer", kn: "Kannada", ko: "Korean", ky: "Kyrgyz", la: "Latin", lo: "Lao", lt: "Lithuanian", lv: "Latvian", mk: "Macedonian", ml: "Malayalam", mn: "Mongolian", mr: "Marathi", ms: "Malay", mt: "Maltese", my: "Burmese", nb: "Norwegian", no: "Norwegian", ne: "Nepali", nl: "Dutch", or: "Odia", pa: "Punjabi", pl: "Polish", ps: "Pashto", pt: "Portuguese", ro: "Romanian", ru: "Russian", si: "Sinhala", sk: "Slovak", sl: "Slovenian", sq: "Albanian", sr: "Serbian", su: "Sundanese", sv: "Swedish", sw: "Swahili", ta: "Tamil", te: "Telugu", th: "Thai", tl: "Filipino", tr: "Turkish", uk: "Ukrainian", ur: "Urdu", uz: "Uzbek", vi: "Vietnamese", yue: "Cantonese", zh: "Chinese", zu: "Zulu", cmn: "Mandarin" };

const TTS_REGION_NAMES: Record<string, string> = { AE: "UAE", AR: "Argentina", AT: "Austria", AU: "Australia", BD: "Bangladesh", BE: "Belgium", BG: "Bulgaria", BO: "Bolivia", BR: "Brazil", CA: "Canada", CH: "Switzerland", CL: "Chile", CN: "China", CO: "Colombia", CR: "Costa Rica", CZ: "Czechia", DE: "Germany", DK: "Denmark", DO: "Dominican Rep.", DZ: "Algeria", EC: "Ecuador", EG: "Egypt", ES: "Spain", FI: "Finland", FR: "France", GB: "UK", GR: "Greece", GT: "Guatemala", HK: "Hong Kong", HN: "Honduras", HR: "Croatia", HU: "Hungary", ID: "Indonesia", IE: "Ireland", IL: "Israel", IN: "India", IQ: "Iraq", IT: "Italy", JO: "Jordan", JP: "Japan", KE: "Kenya", KR: "South Korea", KW: "Kuwait", LB: "Lebanon", LK: "Sri Lanka", MA: "Morocco", MX: "Mexico", MY: "Malaysia", NG: "Nigeria", NI: "Nicaragua", NL: "Netherlands", NO: "Norway", NP: "Nepal", NZ: "New Zealand", PA: "Panama", PE: "Peru", PH: "Philippines", PK: "Pakistan", PL: "Poland", PR: "Puerto Rico", PT: "Portugal", PY: "Paraguay", QA: "Qatar", RO: "Romania", RS: "Serbia", RU: "Russia", SA: "Saudi Arabia", SE: "Sweden", SG: "Singapore", SK: "Slovakia", SV: "El Salvador", TH: "Thailand", TN: "Tunisia", TR: "Turkey", TW: "Taiwan", TZ: "Tanzania", UA: "Ukraine", US: "US", UY: "Uruguay", VE: "Venezuela", VN: "Vietnam", ZA: "South Africa" };

const TTS_FALLBACK_LANGS = ["ar-SA", "zh-CN", "zh-TW", "nl-NL", "en-AU", "en-GB", "en-IN", "en-US", "fr-CA", "fr-FR", "de-DE", "el-GR", "he-IL", "hi-IN", "id-ID", "it-IT", "ja-JP", "ko-KR", "pl-PL", "pt-BR", "pt-PT", "ru-RU", "es-ES", "es-MX", "sv-SE", "th-TH", "tr-TR", "uk-UA", "vi-VN"];

function ttsLangName(code: string): string {
    const c = String(code || "").replace(/_/g, "-").trim();
    if (!c)
        return "";
    const [l, ...rest] = c.split("-");
    const lang = TTS_LANG_NAMES[l.toLowerCase()];
    if (!lang)
        return c;
    const reg = rest.find(x => /^[A-Za-z]{2}$|^\d{3}$/.test(x));
    const regName = reg ? (TTS_REGION_NAMES[reg.toUpperCase()] || reg.toUpperCase()) : "";
    return regName ? `${lang} (${regName})` : lang;
}

function ttsVoiceLabel(v: string | undefined, forCharacter: boolean): string {
    const s = String(v || "").trim();
    if (s === TTS_NOVELAI_VOICE)
        return "NovelAI voice";
    if (!s)
        return forCharacter ? "Phone default" : "Device default";
    return /^[a-z]{2,3}([-_][A-Za-z0-9]{2,8})*$/.test(s) ? ttsLangName(s) : s;
}

function ttsLanguagesFrom(voices: TtsVoiceInfo[]): string[] {
    const set = new Set<string>();
    for (const v of voices) {
        if (v.l)
            set.add(v.l);
    }
    const list = set.size ? [...set] : [...TTS_FALLBACK_LANGS];
    return list.sort((a, b) => ttsLangName(a).localeCompare(ttsLangName(b)));
}

function ttsRatePitchParts(o: {
    rate: number;
    pitch: number;
    onRate: (v: number) => Promise<void> | void;
    onPitch: (v: number) => Promise<void> | void;
}): UIPart[] {
    return [
        api.v1.ui.part.sliderInput({
            label: "Speed",
            initialValue: clampTtsNum(o.rate),
            min: 0.5, max: 2, step: 0.05,
            style: { margin: "6px 0 0" },
            onChange: async (v: number) => { await o.onRate(clampTtsNum(v)); }
        } as any),
        api.v1.ui.part.sliderInput({
            label: "Pitch",
            initialValue: clampTtsNum(o.pitch),
            min: 0.5, max: 2, step: 0.05,
            style: { margin: "2px 0 0" },
            onChange: async (v: number) => { await o.onPitch(clampTtsNum(v)); }
        } as any)
    ];
}

let _ttsTestPhrase = "Hello! This is how my voice messages will sound.";

function ttsTestRow(idBase: string, onTest: (phrase: string) => Promise<void>): UIPart {
    return api.v1.ui.part.row({
        id: `${idBase}-test`,
        style: { alignItems: "center", gap: "6px", margin: "6px 0 0", width: "100%" },
        content: [
            api.v1.ui.part.textInput({
                initialValue: _ttsTestPhrase,
                placeholder: "Type a test phrase...",
                style: { flexGrow: "1", margin: "0" },
                onChange: (v: string) => { _ttsTestPhrase = v; }
            }),
            api.v1.ui.part.button({
                iconId: "play",
                text: "Test",
                style: { flexShrink: "0", margin: "0", whiteSpace: "nowrap" },
                callback: async () => {
                    const phrase = _ttsTestPhrase.trim() || "Hello! This is how my voice messages will sound.";
                    try {
                        await onTest(phrase);
                    }
                    catch (e) {
                        api.v1.ui.toast("TTS unavailable.", { type: "warning" });
                    }
                }
            })
        ]
    });
}

async function ttsLanguageDropdown(opts: {
    idBase: string;
    label: string;
    current: string;
    forCharacter: boolean;
    onPick: (v: string) => Promise<void> | void;
}): Promise<UIPart> {
    const btnId = `${opts.idBase}-btn`;
    const listId = `${opts.idBase}-list`;
    let current = String(opts.current || "").trim();
    let open = false;
    const btnText = () => `${ttsVoiceLabel(current, opts.forCharacter)}  ${open ? "▴" : "▾"}`;
    const listStyle = (show: boolean) => ({ display: show ? "flex" : "none", flexDirection: "column", gap: "2px", maxHeight: "240px", overflowY: "auto", margin: "4px 0 0", padding: "4px", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "6px" });
    const itemsFor = (voices: TtsVoiceInfo[]): UIPart[] => {
        const items: {
            label: string;
            value: string;
        }[] = [];
        if (opts.forCharacter) {
            items.push({ label: "Phone default", value: "" });
            items.push({ label: "NovelAI voice", value: TTS_NOVELAI_VOICE });
        }
        else
            items.push({ label: "Device default", value: "" });
        for (const code of ttsLanguagesFrom(voices))
            items.push({ label: ttsLangName(code), value: code });
        if (current && !items.some(i => i.value === current))
            items.push({ label: ttsVoiceLabel(current, opts.forCharacter), value: current });
        const out: UIPart[] = items.map(it => api.v1.ui.part.button({
            text: (it.value === current ? "✓ " : "") + it.label,
            style: { width: "100%", textAlign: "left", justifyContent: "flex-start", margin: "0", ...(it.value === current ? { background: "#1a3d1a", borderColor: "#2d7a2d" } : {}) },
            callback: async () => {
                current = it.value;
                open = false;
                try {
                    await opts.onPick(it.value);
                }
                catch (e) { }
                await api.v1.ui.updateParts([
                    { id: btnId, text: btnText() },
                    { id: listId, style: listStyle(false), content: itemsFor(_ttsVoicesCache || voices) }
                ] as any).catch(() => { });
            }
        }));
        if (!voices.length)
            out.push(api.v1.ui.part.text({ text: "Common languages shown. Update the bridge to the TTS version to list only the ones on this device.", style: { fontSize: "0.7em", opacity: "0.55", margin: "4px 2px 0", lineHeight: "1.35" } }));
        return out;
    };
    const voices = await getTtsVoiceList();
    return api.v1.ui.part.column({
        style: { gap: "0", margin: "2px 0 0", width: "100%" },
        content: [
            ttsVoicesInputPart(list => { void api.v1.ui.updateParts([{ id: listId, content: itemsFor(list) }] as any).catch(() => { }); }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "6px" },
                content: [
                    api.v1.ui.part.text({ text: opts.label, style: { whiteSpace: "nowrap", fontSize: "0.9em" } }),
                    api.v1.ui.part.button({
                        id: btnId,
                        text: btnText(),
                        style: { flexGrow: "1", margin: "0", textAlign: "left", justifyContent: "space-between", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
                        callback: async () => {
                            open = !open;
                            await api.v1.ui.updateParts([{ id: btnId, text: btnText() }, { id: listId, style: listStyle(open) }] as any).catch(() => { });
                        }
                    })
                ]
            }),
            api.v1.ui.part.column({ id: listId, style: listStyle(false), content: itemsFor(voices) })
        ]
    });
}
