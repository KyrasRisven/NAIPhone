// ── Contacts: colors, fields & adding ───────────────────────────────────────

// Color name → hex for lorebook hair/eye color parsing
const COLOR_MAP: Record<string, string> = {
    RED: "#FF0000", BLUE: "#0000FF", GREEN: "#008000", YELLOW: "#FEFF00",
    ORANGE: "#FFA500", PURPLE: "#80007F", PINK: "#FFC0CA", BROWN: "#A52929",
    GRAY: "#808080", GOLD: "#FFD700", SILVER: "#C0C0C0", BEIGE: "#F5F5DC",
    TURQUOISE: "#40E0D0", VIOLET: "#ED82ED", NAVY: "#000080", MAROON: "#800000",
    CORAL: "#FE7F50", OLIVE: "#7F8000", LAVENDER: "#E6E6FA", MAGENTA: "#FF00FE",
    CYAN: "#00FEFF", INDIGO: "#4A0082", TEAL: "#007F80", GOLDEN: "#FFD700",
    PLATINUM: "#E4E3E2", AMBER: "#FFBF00", AUBURN: "#A52929", CHESTNUT: "#954535",
    BRUNETTE: "#8A6F5B", SANDY: "#F4A460", GINGER: "#B06500", STRAWBERRY: "#FC5A8C",
    TITIAN: "#D33D3D", RAVEN: "#2F2F3F", HAZEL: "#8E7618", BLONDE: "#FAF0BE",
    GREY: "#808080", AZURE: "#6495ED", LAPIS: "#26609C", AQUA: "#00FEFF",
    CRIMSON: "#DC133B", FIRE: "#E15822"
};

// Parse a color name from lorebook text using hair → eyes → clothing → any priority.
// Returns hex string or undefined.
// Supports tinge modifiers that shift the HSL of the base color.
function parseAvatarColor(text: string): string | undefined {
    if (!text) return undefined;

    // SKIP: colors too neutral to use — ignored entirely
    const SKIP = new Set(["WHITE", "BLACK"]);

    // TINGE: shade/tone modifiers — each maps to HSL deltas applied to the found color
    //   hShift: degrees; sMul: saturation multiplier; lShift: lightness delta (percentage points)
    const TINGE: Record<string, [number, number, number]> = {
        //            hShift  sMul   lShift
        DARK:   [   0,  1.00, -14 ],  // deeper, same saturation
        LIGHT:  [   0,  0.80, +14 ],  // lighter tint, slightly desaturated
        PALE:   [   0,  0.45, +16 ],  // washed-out pastel, much lower saturation
        BRIGHT: [   0,  1.35,  +6 ],  // vivid, pushed toward highlight
        DEEP:   [   0,  1.15, -18 ],  // very dark and saturated
        FAIR:   [   0,  0.50, +20 ],  // nearly white tint — very light and muted
        VIVID:  [   0,  1.50,   0 ],  // maximum chroma, no lightness change
        MUTED:  [   0,  0.40,  -5 ],  // grey-ish and slightly darker
        RICH:   [   0,  1.25, -10 ],  // full-bodied, somewhat dark
        DULL:   [   0,  0.35,  -7 ],  // almost grey, dark-ish
        SOFT:   [   0,  0.60, +12 ],  // gentle pastel
        WARM:   [ +14,  1.05,  -2 ],  // nudge hue toward orange/red
        COOL:   [ -14,  1.05,  +2 ],  // nudge hue toward blue/cyan
    };

    // Build an alternation string for regexp use
    const TINGE_KEYS = Object.keys(TINGE);
    const TINGE_ALT  = TINGE_KEYS.join("|");

    function hexToHsl(hex: string): [number, number, number] {
        const rgb = hexToRgb(hex) || { r: 0, g: 0, b: 0 };
        const hsl = rgbToHsl01(rgb.r, rgb.g, rgb.b);
        return [hsl.h, hsl.s * 100, hsl.l * 100];
    }
    function hslToHex(h: number, s: number, l: number): string {
        const rgb = hsl01ToRgb(h, Math.max(0, Math.min(100, s)) / 100, Math.max(4, Math.min(96, l)) / 100);
        return rgbToHex(rgb.r, rgb.g, rgb.b, true);
    }

    function applyTinge(hex: string, tinge: string): string {
        const t = TINGE[tinge.toUpperCase()];
        if (!t) return hex;
        const [h, s, l] = hexToHsl(hex);
        return hslToHex(h + t[0], s * t[1], l + t[2]);
    }

    // ── Extraction helpers ───────────────────────────────────────────────────
    const segments = text.split(/[,.]/).map(s => s.trim()).filter(Boolean);


    // Generic segment scanner: look for "[tinge?] COLOR ... KEYWORD" or "KEYWORD ... [tinge?] COLOR"
    // 9.1.11: the words between do not go past "and" or "with". "Black dress and brown hair"
    // gave black hair. The keyword lists need a group: without one, "outfit" alone matched.
    const _GAP = "(?:\\s+(?!(?:and|with|but)\\b)\\w+){0,3}";
    function scanSegmentForKeyword(seg: string, keyword: string): string | undefined {
        // Forward: "[TINGE] COLOR ... keyword"
        const fwdRe = new RegExp(
            `\\b(?:(${TINGE_ALT})\\s+)?(${Object.keys(COLOR_MAP).join("|")})${_GAP}\\s+(?:${keyword})`,
            "i"
        );
        const fm = seg.match(fwdRe);
        if (fm) {
            const tinge = (fm[1] || "").toUpperCase();
            const color = (fm[2] || "").toUpperCase();
            if (color && !SKIP.has(color) && COLOR_MAP[color]) {
                return tinge && TINGE[tinge] ? applyTinge(COLOR_MAP[color], tinge) : COLOR_MAP[color];
            }
        }
        // Backward: "keyword ... [TINGE] COLOR"
        const bwdRe = new RegExp(
            `\\b(?:${keyword})\\b(?:\\s+(?:of|with|in))?${_GAP}\\s+(?:(${TINGE_ALT})\\s+)?(${Object.keys(COLOR_MAP).join("|")})\\b`,
            "i"
        );
        const bm = seg.match(bwdRe);
        if (bm) {
            const tinge = (bm[1] || "").toUpperCase();
            const color = (bm[2] || "").toUpperCase();
            if (color && !SKIP.has(color) && COLOR_MAP[color]) {
                return tinge && TINGE[tinge] ? applyTinge(COLOR_MAP[color], tinge) : COLOR_MAP[color];
            }
        }
        return undefined;
    }

    // Scan "KEY: [tinge?] color" style headers
    function scanHeader(fullText: string, keywordRe: string): string | undefined {
        const hRe = new RegExp(
            `\\b(?:${keywordRe})\\s*[:\\-–]\\s*(?:(${TINGE_ALT})\\s+)?(${Object.keys(COLOR_MAP).join("|")})`,
            "gi"
        );
        let hm: RegExpExecArray | null;
        while ((hm = hRe.exec(fullText)) !== null) {
            const tinge = (hm[1] || "").toUpperCase();
            const color = (hm[2] || "").toUpperCase();
            if (!color) continue;
            if (SKIP.has(color)) continue;
            if (!COLOR_MAP[color]) continue;
            return tinge && TINGE[tinge] ? applyTinge(COLOR_MAP[color], tinge) : COLOR_MAP[color];
        }
        return undefined;
    }

    // ── Priority 1: Hair ─────────────────────────────────────────────────────
    const h1 = scanHeader(text, "hair");
    if (h1) return h1;
    for (const seg of segments) {
        const c = scanSegmentForKeyword(seg, "hair");
        if (c) return c;
    }

    // ── Priority 2: Eyes ─────────────────────────────────────────────────────
    const h2 = scanHeader(text, "eyes?");
    if (h2) return h2;
    for (const seg of segments) {
        const c = scanSegmentForKeyword(seg, "eyes?");
        if (c) return c;
    }

    // ── Priority 3: Clothing ─────────────────────────────────────────────────
    for (const seg of segments) {
        const c1 = scanSegmentForKeyword(seg, "clothes|outfit|dress|shirt|jacket|coat|uniform|suit|skirt");
        if (c1) return c1;
        const wearRe = new RegExp(
            `\\bwearing\\s+(?:(${TINGE_ALT})\\s+)?(${Object.keys(COLOR_MAP).join("|")})\\b`, "i"
        );
        const wm = seg.match(wearRe);
        if (wm) {
            const tinge = (wm[1] || "").toUpperCase();
            const color = (wm[2] || "").toUpperCase();
            if (color && !SKIP.has(color) && COLOR_MAP[color]) {
                return tinge && TINGE[tinge] ? applyTinge(COLOR_MAP[color], tinge) : COLOR_MAP[color];
            }
        }
    }

    // ── Priority 4: Fallback — first color in text with optional tinge ───────
    const fallbackRe = new RegExp(
        `\\b(?:(${TINGE_ALT})\\s+)?(${Object.keys(COLOR_MAP).join("|")})\\b`, "i"
    );
    const fallm = text.match(fallbackRe);
    if (fallm) {
        const tinge = (fallm[1] || "").toUpperCase();
        const color = (fallm[2] || "").toUpperCase();
        if (color && !SKIP.has(color) && COLOR_MAP[color]) {
            return tinge && TINGE[tinge] ? applyTinge(COLOR_MAP[color], tinge) : COLOR_MAP[color];
        }
    }

    return undefined;
}

const LOREBOOK_MALE_PRONOUNS = ["he", "him", "his", "himself", "boy", "man", "male", "fella"];
const LOREBOOK_FEMALE_PRONOUNS = ["she", "her", "hers", "herself", "girl", "woman", "female", "gal"];
const PREF_LANG_INPUT_STYLE = { flexGrow: "1", margin: "0", marginTop: "0", marginBottom: "0", padding: "4px 24px 4px 8px" };
const CONTACT_FIELD_LABEL_STYLE = { fontSize: "0.85em", color: "#ffffff", flexShrink: 0, whiteSpace: "nowrap", minWidth: "84px", maxWidth: "84px", margin: "0" };
const CONTACT_NAME_INPUT_STYLE = { marginTop: "0", marginBottom: "0", flexGrow: 1, height: "30px", minHeight: "30px", maxHeight: "30px", padding: "0 8px" };
const IMAGE_GEN_INPUT_STYLE = { flexGrow: "1", marginTop: "0", marginBottom: "0", height: "30px", minHeight: "30px", maxHeight: "30px", padding: "6px 24px 6px 8px", boxSizing: "border-box" as const };
const IMAGE_GEN_FIELD_ROW_STYLE = { alignItems: "center", gap: "0", marginBottom: "0", height: "34px", minHeight: "34px", maxHeight: "34px" };

function countLorebookGenderWords(text: string, words: string[]): number {
    const lower = String(text || "").toLowerCase();
    let total = 0;
    for (const w of words) {
        const re = new RegExp(`\\b${escapeRegExp(w)}\\b`, "gi");
        const m = lower.match(re);
        if (m) total += m.length;
    }
    return total;
}

function inferGenderFromLorebookText(text: string): "male" | "female" | "" {
    const male = countLorebookGenderWords(text, LOREBOOK_MALE_PRONOUNS);
    const female = countLorebookGenderWords(text, LOREBOOK_FEMALE_PRONOUNS);
    if (male === 0 && female === 0) return "";
    if (male === 0) return "female";
    if (female === 0) return "male";
    if (male - female >= 2) return "male";
    if (female - male >= 2) return "female";
    return "";
}

function normalizeContactGender(raw: unknown): "male" | "female" | "" {
    return parseGenderToken(raw);
}

async function getContactNormalizedGender(contactId: string): Promise<"male" | "female" | ""> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    return normalizeContactGender(contact?.gender);
}

const bloomrSexToGender = normalizeContactGender;


function buildNewContactFromLorebookEntry(entry: { id: string; displayName?: string; text?: string }): ChatContact {
    const dName = entry.displayName || "Unknown";
    const gender = inferGenderFromLorebookText(entry.text || "");
    return {
        lorebookId: entry.id,
        displayName: dName,
        charId: cleanNameForContext(dName),
        isGroup: false,
        inContacts: true,
        emojiType: undefined,
        emojiFrequency: -1,
        replyVerbosity: 32,
        avatarColor: parseAvatarColor(entry.text || ""),
        banWords: "",
        banTags: "",
        forceTags: "",
        ...(gender ? { gender } : {})
    };
}

function buildContactGenderToggleRow(
    current: "" | "male" | "female",
    onPick: (g: "male" | "female" | "") => void | Promise<void>
): UIPart {
    const btn = (label: string, value: "" | "male" | "female", activeColor: string): UIPart => {
        const selected = current === value;
        return api.v1.ui.part.button({
            text: label,
            style: {
                height: "20px", minHeight: "20px", maxHeight: "20px",
                flex: "1 1 0", padding: "0 4px", margin: "0", fontSize: "0.68em",
                borderRadius: "4px",
                border: selected ? `1px solid ${activeColor}` : "1px solid rgba(255,255,255,0.18)",
                background: selected ? activeColor : "transparent",
                color: "#fff",
                display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center"
            },
            callback: () => { void onPick(value); }
        });
    };
    return api.v1.ui.part.row({
        style: { alignItems: "center", gap: "4px", width: "100%", margin: "0", padding: "0" },
        content: [
            api.v1.ui.part.text({ text: "Gender", style: CONTACT_FIELD_LABEL_STYLE }),
            btn("♂️ Male", "male", "rgba(59, 130, 246, 0.55)"),
            btn("♀️ Female", "female", "rgba(236, 72, 153, 0.55)"),
            btn("❔ n/a", "", "rgba(180, 180, 180, 0.45)")
        ]
    });
}

function buildContactColorPickerGrid(
    currentColor: string | undefined,
    onPick: (clr: string) => Promise<void>
): UIPart {
    const HUES = 18, BTN_W = "6px", BTN_H = "4px", PREVIEW_W = "12px";
    const cols: Array<[number, number]> = [[30, 84], [62, 72], [88, 60], [100, 48], [96, 36], [80, 26], [55, 18], [28, 12]];
    const hueSteps = Array.from({ length: HUES }, (_, r) => r * 20);
    const swatchBtn = (clr: string, h: string): UIPart => api.v1.ui.part.button({
        text: "",
        style: { width: BTN_W, minWidth: BTN_W, height: h, padding: "0", margin: "0", border: "none", borderRadius: "0", background: clr, flexShrink: 0, display: "block" },
        callback: async () => { await onPick(clr); }
    });
    const shadeCols: UIPart[] = cols.map(([s, l]) => api.v1.ui.part.column({
        style: { gap: "1px", margin: "0", padding: "0", flexShrink: 0, border: "none", background: "rgba(0,0,0,0.25)" },
        content: hueSteps.map(hue => swatchBtn(`hsl(${hue},${s}%,${l}%)`, BTN_H))
    }));
    const greyCol = api.v1.ui.part.column({
        style: { gap: "1px", margin: "0", padding: "0", flexShrink: 0, background: "rgba(0,0,0,0.25)" },
        content: [80, 68, 56, 44, 32, 20].map(l => swatchBtn(`hsl(0,0%,${l}%)`, `${parseInt(BTN_H) * 3 + 2}px`))
    });
    const previewStrip = api.v1.ui.part.button({
        text: "",
        style: { width: PREVIEW_W, minWidth: PREVIEW_W, alignSelf: "stretch", padding: "0", margin: "0", border: "none", borderRadius: "0", background: currentColor, flexShrink: 0, cursor: "default", pointerEvents: "none" },
        callback: async () => {}
    });
    return api.v1.ui.part.row({
        style: { gap: "1px", margin: "0", padding: "0", alignItems: "stretch", flexShrink: 0, background: "rgba(0,0,0,0.25)" },
        content: [previewStrip, greyCol, ...shadeCols]
    });
}

async function redefineAllContactGenders(): Promise<string[]> {
    const state = await getChatState();
    const bloomr = await getBloomrData();
    let entries: { id: string; text?: string; displayName?: string }[] = [];
    try { entries = await api.v1.lorebook.entries(); } catch {}
    const failed: string[] = [];
    for (const c of state.contacts) {
        if (c.isGroup || c.lorebookId === PROTAGONIST_ID) continue;
        const fromBloomr = bloomrSexToGender(bloomr[c.lorebookId]?.sex);
        if (fromBloomr) {
            c.gender = fromBloomr;
            continue;
        }
        const entry = entries.find(e => e.id === c.lorebookId);
        const inferred = entry?.text ? inferGenderFromLorebookText(entry.text) : "";
        if (inferred) {
            c.gender = inferred;
        } else {
            // 9.1.11: a gender that was set by hand stays.
            failed.push(await resolveDisplayName(c.lorebookId));
        }
    }
    await saveChatState(state);
    return failed;
}

type ContactManageFieldMode = "localContext" | "replyLanguage";

const CONTACT_FIELD_MANAGE_META: Record<ContactManageFieldMode, { title: string; emptyText: string }> = {
    localContext: {
        title: "Contacts Local Context",
        emptyText: "No contacts with local context."
    },
    replyLanguage: {
        title: "Contacts Language Preferences",
        emptyText: "No contacts with language preferences."
    }
};

function getManagedContactFieldValue(contact: ChatContact, mode: ContactManageFieldMode): string {
    if (mode === "replyLanguage") return (contact.replyLanguage || "").trim();
    return getContactLocalContext(contact);
}

function truncateManageContactLabel(name: string, maxLen = 20): string {
    const trimmed = (name || "").trim();
    if (trimmed.length <= maxLen) return trimmed;
    return `${trimmed.slice(0, Math.max(1, maxLen - 1))}…`;
}

async function openManageContactFieldsModal(mode: ContactManageFieldMode, refreshCallback: () => void): Promise<void> {
    const meta = CONTACT_FIELD_MANAGE_META[mode];
    let modalHandle: { update: (opts: { content: UIPart[] }) => void; close: () => void } | null = null;
    const clearBtnStyle = {
        backgroundColor: "#7f1d1d",
        borderColor: "#991b1b",
        color: "#ffffff",
        minWidth: "0",
        width: "auto",
        padding: "0 4px",
        height: "24px",
        margin: "0",
        flexShrink: "0",
        display: "flex",
        alignItems: "center",
        justifyContent: "center"
    };
    const nameTextBtnStyle = {
        flex: "1 1 0",
        minWidth: "0",
        maxWidth: "100%",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        margin: "0",
        fontSize: "0.85em",
        height: "24px",
        padding: "0 4px",
        textAlign: "left",
        justifyContent: "flex-start",
        display: "flex",
        alignItems: "center"
    };
    const renderContent = async (): Promise<UIPart[]> => {
        const state = await getChatState();
        const entries = state.contacts.filter(c => !!getManagedContactFieldValue(c, mode));
        if (!entries.length) {
            return [api.v1.ui.part.text({
                text: meta.emptyText,
                style: { margin: "0", fontSize: "0.9em", color: "#ffffff" }
            })];
        }
        const buildCcAvatarImg = (src: string, last: boolean): UIPart =>
            api.v1.ui.part.image({ src, style: {
                width: "24px", height: "24px", borderRadius: "50%", objectFit: "cover",
                flexShrink: "0", marginRight: last ? "0" : "-12px", position: "relative"
            }});
        const rows = await Promise.all(entries.map(async (contact) => {
            const name = contact.displayName || await resolveDisplayName(contact.lorebookId);
            const fieldValue = getManagedContactFieldValue(contact, mode);
            const fieldForced = mode === "localContext" && getContactStrengthenLocalContext(contact);
            const openContextMenu = async () => {
                const targetId = contact.lorebookId;
                if (modalHandle) modalHandle.close();
                await openThisChat(targetId, null);
            };
            let avatarPart: UIPart;
            if (contact.isGroup && contact.memberIds && contact.memberIds.length > 0) {
                const shownIds = contact.memberIds.filter(id => id !== state.currentPersonaId);
                const avatarImgs = await Promise.all(shownIds.map(async (memberId, i) => {
                    const member = state.contacts.find(c => c.lorebookId === memberId);
                    const color = member ? await resolveAvatarColor(member) : undefined;
                    const letter = getFirstLetter(member?.displayName || "?");
                    const src = member?.avatar || makeAvatarSvg(letter, 24, color);
                    return buildCcAvatarImg(src, i === shownIds.length - 1);
                }));
                avatarPart = api.v1.ui.part.row({ style: { alignItems: "center", flexShrink: "0", border: "none", margin: "0" }, content: avatarImgs });
            } else {
                const color = await resolveAvatarColor(contact);
                const letter = getFirstLetter(contact.displayName || "?");
                const src = contact.avatar || makeAvatarSvg(letter, 24, color);
                avatarPart = buildCcAvatarImg(src, true);
            }
            return api.v1.ui.part.row({
                style: { alignItems: "stretch", gap: "6px", width: "100%", margin: "0 0 8px" },
                content: [
                    api.v1.ui.part.row({
                        style: { flex: "1 1 0", minWidth: "0", alignItems: "center", gap: "2px", overflow: "hidden" },
                        content: [
                            avatarPart,
                            api.v1.ui.part.button({
                                text: truncateManageContactLabel(name),
                                style: nameTextBtnStyle,
                                callback: openContextMenu
                            })
                        ]
                    }),
                    api.v1.ui.part.box({
                        style: {
                            width: "220px", minWidth: "220px", maxWidth: "220px",
                            flexShrink: "0", minHeight: "24px", padding: "2px 4px",
                            borderRadius: "4px",
                            border: fieldForced ? "1px solid rgba(255,255,255,0.85)" : "1px solid rgba(255,255,255,0.14)",
                            background: "rgba(255,255,255,0.04)", margin: "0", overflow: "hidden"
                        },
                        content: [api.v1.ui.part.text({
                            text: fieldValue,
                            style: { margin: "0", whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: "0.75em", color: "#e8e8e8", lineHeight: "1.1" }
                        })]
                    }),
                    api.v1.ui.part.button({
                        iconId: "wind",
                        text: "",
                        style: clearBtnStyle,
                        callback: async () => {
                            const fresh = await getChatState();
                            const target = fresh.contacts.find(c => c.lorebookId === contact.lorebookId);
                            if (target) {
                                if (mode === "replyLanguage") {
                                    target.replyLanguage = undefined;
                                } else {
                                    target.localContext = undefined;
                                    delete (target as any).persistentContext;
                                }
                                await saveChatState(fresh);
                            }
                            refreshCallback();
                            if (modalHandle) modalHandle.update({ content: await renderContent() });
                        }
                    })
                ]
            });
        }));
        return [api.v1.ui.part.column({
            style: { maxHeight: "320px", overflowY: "auto", width: "100%", gap: "0", padding: "2px 0" },
            content: rows
        })];
    };
    modalHandle = await navModalOpen({
        title: meta.title,
        size: "small",
        content: await renderContent()
    });
}


// Opens a checkbox list of all lorebook entries not yet in contacts (or soft-deleted).
// Supports batch add and re-adds soft-deleted contacts.
async function openAddContactsModal() {
    const entries = await api.v1.lorebook.entries();
    const state = await getChatState();

    // Only show entries not already active; soft-deleted (inContacts===false) are shown with ↩️
    const candidates = entries.filter(e => {
        if (e.id === PROTAGONIST_ID) return false;
        const ex = state.contacts.find(c => c.lorebookId === e.id);
        return !ex || ex.inContacts === false;
    });

    let selectedIds: string[] = [];
    let searchText = "";
    let modalHandle: any = null;
    let debounceTimer: any = null;

    const renderContent = () => {
        const query = searchText.trim().toLowerCase();
        const visibleCandidates = query
            ? candidates.filter(e => {
                const dName = (e.displayName || "").toLowerCase();
                const eId = (e.id || "").toLowerCase();
                const keys = Array.isArray(e.keys) ? e.keys : [];
                const keyHit = keys.some(k => (k || "").toLowerCase().includes(query));
                return dName.includes(query) || eId.includes(query) || keyHit;
            })
            : candidates;

        const checkboxes = visibleCandidates.map(e => {
            const existing = state.contacts.find(c => c.lorebookId === e.id);
            const isRestored = existing && existing.inContacts === false;
            const label = isRestored ? `↩️ ${e.displayName || "Unknown"}` : (e.displayName || "Unknown");
            return api.v1.ui.part.box({
                style: { background: "transparent", margin: "0", border: "none" },
                content: [
                    api.v1.ui.part.checkboxInput({
                        label,
                        initialValue: selectedIds.includes(e.id),
                        style: { margin: "0", border: "none", background: "transparent" },
                        onChange: (checked) => {
                            if (checked) { if (!selectedIds.includes(e.id)) selectedIds.push(e.id); }
                            else selectedIds = selectedIds.filter(id => id !== e.id);
                        }
                    })
                ]
            });
        });

        return [
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "0", marginBottom: "8px", paddingRight: "4px" },
                content: [
                    api.v1.ui.part.button({
                        iconId: "search",
                        text: "",
                        style: {
                            width: "28px",
                            minWidth: "28px",
                            height: "28px",
                            padding: "0",
                            border: "none",
                            background: "transparent",
                            opacity: 0.55,
                            cursor: "default",
                            pointerEvents: "none",
                            marginRight: "2px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center"
                        },
                        callback: async () => {}
                    }),
                    api.v1.ui.part.textInput({
                        initialValue: searchText,
                        placeholder: "Filter lorebook...",
                        onChange: async (val) => {
                            searchText = val;
                            if (debounceTimer) {
                                api.v1.timers.clearTimeout(debounceTimer);
                            }
                            debounceTimer = api.v1.timers.setTimeout(async () => {
                                if (modalHandle) modalHandle.close();
                                modalHandle = await navModalOpen({ title: "Find By Name", size: "small", content: renderContent() });
                            }, 300);
                        },
                        style: { flexGrow: "1", marginTop: "0", marginBottom: "0", paddingRight: "24px" }
                    }),
                    api.v1.ui.part.button({
                        iconId: "x", text: "",
                        style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "28px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                        callback: async () => {
                            if (!searchText) return;
                            searchText = "";
                            if (modalHandle) modalHandle.close();
                            modalHandle = await navModalOpen({ title: "Find By Name", size: "small", content: renderContent() });
                        }
                    })
                ]
            }),
            api.v1.ui.part.column({
                style: { maxHeight: "240px", overflowY: "auto", border: "1px solid var(--color-border)", padding: "4px", gap: "2px" },
                content: checkboxes.length > 0 ? checkboxes : [api.v1.ui.part.text({ text: "No lorebook entries found." })]
            }),
            api.v1.ui.part.row({
                style: { gap: "6px", marginTop: "6px" },
                content: [
                    api.v1.ui.part.button({
                        text: "Select ALL",
                        style: { height: "24px", fontSize: "0.78em", flexGrow: 1, padding: "0", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                        callback: async () => {
                            selectedIds = visibleCandidates.map(e => e.id);
                            if (modalHandle) modalHandle.close();
                            modalHandle = await navModalOpen({ title: "Find By Name", size: "small", content: renderContent() });
                        }
                    }),
                    api.v1.ui.part.button({
                        text: "Reset Selection",
                        style: { height: "24px", fontSize: "0.78em", flexGrow: 1, padding: "0", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                        callback: async () => {
                            selectedIds = [];
                            if (modalHandle) modalHandle.close();
                            modalHandle = await navModalOpen({ title: "Find By Name", size: "small", content: renderContent() });
                        }
                    }),
                ]
            }),
            api.v1.ui.part.button({
                text: "📲 Add To Contacts List",
                style: { margin: "0", height: "32px", width: "100%", display: "flex", alignItems: "center", justifyContent: "center" },
                callback: async () => {
                    if (selectedIds.length === 0) {
                        api.v1.ui.toast("Select at least one entry.", { type: "warning" });
                        return;
                    }
                    const freshState = await getChatState();
                    let added = 0, restored = 0;
                    for (const eid of selectedIds) {
                        const entry = candidates.find(e => e.id === eid);
                        if (!entry) continue;
                        const existing = freshState.contacts.find(c => c.lorebookId === eid);
                        if (existing) {
                            if (existing.inContacts === false) {
                                existing.inContacts = true;
                                restored++;
                            }
                            // already active — skip
                        } else {
                            freshState.contacts.push(buildNewContactFromLorebookEntry(entry));
                            added++;
                        }
                    }
                    await saveChatState(freshState);
                    void broadcastNaiphoneHostReady(undefined, true);
                    await renderChatWindow(null, false);
                    api.v1.ui.toast(`Added: ${added}, restored: ${restored}.`, { type: "success" });
                    if (modalHandle) modalHandle.close();
                }
            })
        ];
    };

    modalHandle = await navModalOpen({ title: "Find By Name", size: "small", content: renderContent() });
}

