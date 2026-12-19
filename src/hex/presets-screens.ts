// ── Hex: presets & screens ──────────────────────────────────────────────────
// {me} becomes the player's name. A preset replaces feelings, changes and rules.
interface HexPreset { name: string; dials: Record<string, number>; facts: string; rules: string; }
const HEX_BUILTIN_PRESETS: HexPreset[] = [
    { name: "Truth Serum", dials: { honesty: 10 }, facts: "", rules: "can't keep anything from {me} for long; secrets come out within a message or two" },
    { name: "Liquid Courage", dials: { confidence: 8, drunk: 4 }, facts: "", rules: "says the thing they would normally only think" },
    { name: "Brat", dials: { confidence: 7, temper: 4, warmth: 3 }, facts: "", rules: "pushes back on anything {me} tells them to do, then does it anyway with an attitude" },
    { name: "Devoted", dials: { warmth: 9, jealousy: 6 }, facts: "", rules: "can't stop thinking about {me}\nwhenever {me} mentions someone else, gets visibly jealous" },
    { name: "Lovesick", dials: { warmth: 8, jealousy: 7, arousal: 4 }, facts: "", rules: "rereads {me}'s messages and overthinks every one" },
    { name: "In Heat", dials: { arousal: 9, confidence: 5 }, facts: "", rules: "everything {me} says sounds like flirting to them" },
    { name: "Pet", dials: { warmth: 7 }, facts: "acts a little like an eager pet: craves praise and attention", rules: "whenever {me} says \"good girl\" or \"good boy\", they melt" },
    { name: "Airhead", dials: { intellect: -7, confidence: 4, warmth: 4 }, facts: "", rules: "" },
    { name: "Mastermind", dials: { intellect: 10, confidence: 8 }, facts: "", rules: "always three steps ahead, and lets {me} know it" },
    { name: "Cold Shoulder", dials: { warmth: -8, temper: 3 }, facts: "", rules: "answers {me} in as few words as possible" }
];

async function getHexUserPresets(): Promise<HexPreset[]> {
    const v = ((await getAppCache()) as any).chat_sim_hex_presets;
    return Array.isArray(v) ? v.filter((x: any) => x && typeof x.name === "string") : [];
}

async function openHexPresetsModal(contactId: string, onDone: () => Promise<void>): Promise<void> {
    const cur = await getHex(contactId);
    const mine = await getHexUserPresets();
    let handle: any = null;
    let nameDraft = "";
    const apply = (p: HexPreset) => async () => {
        const h = await getHex(contactId);
        await setHex(contactId, {
            dials: { ...p.dials }, facts: p.facts, rules: p.rules, wornOff: false,
            left: HEX_DURATIONS[h.durIdx].replies, creepStep: h.creepIdx ? 1 : 0, creepCount: 0,
            pending: null, changed: []   // 9.1.11: else an older gradual change moved the preset back
        });
        try { await handle?.close(); } catch {}
        api.v1.ui.toast(`Hex: ${p.name}`, { type: "info" });
        await onDone();
    };
    const content: any[] = [
        api.v1.ui.part.text({ text: "A preset replaces this hex's feelings, changes and rules. Awareness, timing and creep stay as you set them.", style: { fontSize: "0.74em", opacity: "0.72", margin: "0 0 6px" } })
    ];
    for (const p of HEX_BUILTIN_PRESETS) {
        content.push(api.v1.ui.part.button({ text: p.name, style: { width: "100%", margin: "1px 0" }, callback: apply(p) }));
    }
    content.push(api.v1.ui.part.text({ text: "YOURS", style: { fontSize: "0.7em", fontWeight: "700", opacity: "0.6", margin: "8px 0 2px" } }));
    if (!mine.length) content.push(api.v1.ui.part.text({ text: "None saved yet.", style: { fontSize: "0.76em", opacity: "0.55" } }));
    for (const p of mine) {
        content.push(api.v1.ui.part.row({
            style: { gap: "6px", width: "100%", margin: "1px 0" },
            content: [
                api.v1.ui.part.button({ text: p.name, style: { flex: "1" }, callback: apply(p) }),
                api.v1.ui.part.button({
                    text: "✕", style: { width: "36px", minWidth: "36px", padding: "0" },
                    callback: async () => {
                        const c = await getAppCache();
                        (c as any).chat_sim_hex_presets = (await getHexUserPresets()).filter(x => x.name !== p.name);
                        await saveAppCache(c);
                        try { await handle?.close(); } catch {}
                        await openHexPresetsModal(contactId, onDone);
                    }
                })
            ]
        }));
    }
    if (hexIsActive(cur)) {
        content.push(api.v1.ui.part.textInput({
            initialValue: "", placeholder: "Name this hex to save it",
            style: { width: "100%", margin: "8px 0 2px" },
            onChange: (v: string) => { nameDraft = v; }
        }));
        content.push(api.v1.ui.part.button({
            text: "Save this hex as a preset", style: { width: "100%", margin: "2px 0" },
            callback: async () => {
                const name = nameDraft.trim().slice(0, 40);
                if (!name) { api.v1.ui.toast("Give it a name first.", { type: "info" }); return; }
                const h = await getHex(contactId);
                const c = await getAppCache();
                const list = (await getHexUserPresets()).filter(x => x.name.toLowerCase() !== name.toLowerCase());
                list.push({ name, dials: { ...h.dials }, facts: h.facts, rules: h.rules });
                (c as any).chat_sim_hex_presets = list.slice(-40);
                await saveAppCache(c);
                api.v1.ui.toast(`Saved preset: ${name}`, { type: "info" });
                try { await handle?.close(); } catch {}
                await openHexPresetsModal(contactId, onDone);
            }
        }));
    }
    handle = await navModalOpen({ title: "Hex presets", size: "small", content });
}

async function openHexModal(contactId: string): Promise<void> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return;
    await ensureAutoSheetForHex(contactId, contact.displayName);
    let h = await getHex(contactId);
    // A new hex is cast by whoever you are playing right now.
    if (!h.casterId) { await setHex(contactId, { casterId: state.currentPersonaId }); h = await getHex(contactId); }
    const _casterName = await resolveDisplayName(h.casterId);
    const _win = { from: h };   // 9.1.11: for applyHexChange, the hex as this window opened
    const _ignored = await hexIgnoredFields(contactId);
    let handle: any = null;
    const reopen = async () => { try { await _saveChain; } catch {} try { await handle?.close(); } catch {} await openHexModal(contactId); };
    const small = (t: string) => api.v1.ui.part.text({ text: t, style: { fontSize: "0.74em", opacity: "0.72", margin: "0 0 6px", lineHeight: "1.35" } });
    const head = (t: string) => api.v1.ui.part.text({ text: t, style: { fontWeight: "700", fontSize: "0.78em", letterSpacing: "0.05em", margin: "10px 0 3px", opacity: "0.85" } });
    const wide = (text: string, cb: () => Promise<void>) => api.v1.ui.part.button({ text, style: { width: "100%", margin: "2px 0" }, callback: cb });
    const restartTimer = (dur: number, active: boolean) => active && HEX_DURATIONS[dur].replies !== null ? HEX_DURATIONS[dur].replies : null;
    // 9.1.11: these fields came back empty without a word when hexLineIsAdultSafe blocked the text.
    const ignoredNote = () => api.v1.ui.part.text({
        text: "The text you typed here is ignored: it names a child, or an age or time under 18 years. A hex can never make anyone younger than an adult.",
        style: { fontSize: "0.74em", color: "#ffb4a8", margin: "0 0 6px" }
    });
    // Everything saves as you type, one write at a time so fast typing in two
    // boxes cannot overwrite itself.
    let _saveChain: Promise<void> = Promise.resolve();
    const saveLater = (mutate: (cur: HexState) => Partial<HexState>) => {
        _saveChain = _saveChain.then(async () => {
            const cur = await getHex(contactId);
            const patch = mutate(cur);
            const next = { ...cur, ...patch };
            // 9.1.10: editing a running hex keeps its timer (hexTimerFor).
            await setHex(contactId, { ...patch, ...hexFreshCreep(cur, next), wornOff: false, left: hexTimerFor(cur, next), aftermath: hexIsActive(next) ? null : cur.aftermath });
        }).catch(() => {});
    };
    const content: any[] = [
        small(`Rewrite ${contact.displayName}. Takes effect from their next message. They stay themselves; only what you change is different.`),
        api.v1.ui.part.button({
            text: `Cast by: ${_casterName}  \u203a`, style: { width: "100%", margin: "2px 0" },
            callback: async () => {
                await _saveChain;
                let pick: any = null;
                const people = state.contacts
                    .filter(c => !c.isGroup && c.inContacts !== false && c.lorebookId !== contactId && c.lorebookId !== SYSTEM_ID)
                    .sort((a, b) => a.displayName.localeCompare(b.displayName));
                pick = await navModalOpen({
                    title: `Who cast the hex on ${contact.displayName}?`, size: "small",
                    content: [
                        api.v1.ui.part.text({ text: "{me} in rules and changes means this person, and their messages set off triggers.", style: { fontSize: "0.74em", opacity: "0.72", margin: "0 0 6px" } }),
                        ...people.map(o => api.v1.ui.part.button({
                            text: (h.casterId === o.lorebookId ? "\u2713 " : "") + o.displayName + (o.lorebookId === state.currentPersonaId ? " (playing now)" : ""),
                            style: { width: "100%", margin: "1px 0" },
                            callback: async () => {
                                await setHex(contactId, { casterId: o.lorebookId });
                                try { await pick?.close(); } catch {}
                                await reopen();
                            }
                        }))
                    ]
                });
            }
        }),
        wide("\ud83d\udcdc Presets \u203a", async () => {
            await _saveChain;
            try { await handle?.close(); } catch {}
            await openHexPresetsModal(contactId, async () => { await openHexModal(contactId); });
        }),
        head("FEELINGS"),
        small("Their usual 1 to 10 comes from their character sheet. Type a new number to change it, or clear the box to put it back. 11 (or 0 at the low end) is beyond reason: a delusion or compulsion that overrides their judgement, and they may break the law over it. Arousal and Drunk go from 0 to 10.")
    ];
    // 8.51.0: show where they start, from their character sheet.
    let _baseSheet: CharacterSheet | null = null;
    try { _baseSheet = await getCharacterSheet(contactId); } catch {}
    for (const d of HEX_DIALS) {
        // 9.1.10: a gradual change shows where it is headed.
        const v = (h.pending && d.id in h.pending.dials ? h.pending.dials[d.id] : h.dials[d.id]) || 0;
        const _b = _baseSheet && typeof (_baseSheet.stats as any)[d.id] === "number" ? (_baseSheet.stats as any)[d.id] as number : null;
        // 9.1.10: the sheet's stats show as 1-10 here too (see hexStatShown).
        const _abs = d.min < 0;
        const range = _abs
            ? `0 \u00b7 1 ${d.lowShort} \u2026 10 ${d.highShort} \u00b7 11  \u00b7  ` + (_b !== null ? `normally ${_b}` : "not on their sheet (counted from 5)")
            : `0 ${d.lowShort} \u2026 10 ${d.highShort}`;
        const _shown = _abs ? ((v || _b !== null) ? String(hexStatShown(_b, v)) : "") : (v ? String(v) : "");
        content.push(api.v1.ui.part.row({
            style: { gap: "8px", width: "100%", margin: "2px 0", alignItems: "center" },
            content: [
                api.v1.ui.part.column({
                    style: { flex: "1", minWidth: "0", gap: "0" },
                    content: [
                        api.v1.ui.part.text({ text: d.label, style: { fontSize: "0.86em", fontWeight: v ? "700" : "400", margin: "0" } }),
                        api.v1.ui.part.text({ text: range, style: { fontSize: "0.68em", opacity: "0.6", margin: "0" } })
                    ]
                }),
                api.v1.ui.part.textInput({
                    initialValue: _shown,
                    placeholder: _abs ? "-" : "0",
                    style: { width: "64px", minWidth: "64px", textAlign: "center" },
                    onChange: (raw: string) => {
                        const t = String(raw || "").trim().replace(/[\u2212\u2013]/g, "-");
                        if (t !== "" && !/^[-+]?\d{1,3}$/.test(t)) return;   // wait for a whole number
                        const n = t === "" ? 0
                            : _abs ? (parseInt(t, 10) < 0 ? NaN : hexOffsetFromShown(_b, Math.min(11, parseInt(t, 10))))
                            : Math.max(d.min, Math.min(10, parseInt(t, 10)));
                        if (Number.isNaN(n)) return;   // 0 to 11 only
                        // 9.1.10: through applyHexChange (timer kept, change noticed, pace).
                        _saveChain = _saveChain.then(() => applyHexChange(contactId, { dials: { [d.id]: n } }, _win)).catch(() => {});
                    }
                })
            ]
        }));
    }
    // 9.1.10: crushes. The usual ones are on their sheet; set a level here to
    // change one, 0 to take it away, or clear the box to put it back.
    content.push(head("CRUSHES"));
    content.push(small("1 is butterflies, 10 is absolute obsession, 0 is no crush. 11 is a deranged obsession: they would break the law over them. Their usual crushes come from their character sheet; clear a box to put it back."));
    {
        const usual = cleanCrushes(_baseSheet?.crushes);
        const ids = Array.from(new Set([...Object.keys(usual), ...Object.keys(h.crushes || {})]))
            .filter(id => state.contacts.some(c => c.lorebookId === id));
        for (const cid of ids) {
            const base = usual[cid] || 0;
            const cur = h.pending && cid in h.pending.crushes ? h.pending.crushes[cid] : cid in (h.crushes || {}) ? h.crushes[cid] : null;
            content.push(api.v1.ui.part.row({
                style: { gap: "8px", width: "100%", margin: "2px 0", alignItems: "center" },
                content: [
                    api.v1.ui.part.column({
                        style: { flex: "1", minWidth: "0", gap: "0" },
                        content: [
                            api.v1.ui.part.text({ text: await resolveDisplayName(cid), style: { fontSize: "0.86em", fontWeight: cur !== null ? "700" : "400", margin: "0" } }),
                            api.v1.ui.part.text({ text: base ? `normally ${base}` : "no crush normally", style: { fontSize: "0.68em", opacity: "0.6", margin: "0" } })
                        ]
                    }),
                    api.v1.ui.part.textInput({
                        initialValue: cur !== null ? String(cur) : base ? String(base) : "",
                        placeholder: "-",
                        style: { width: "64px", minWidth: "64px", textAlign: "center" },
                        onChange: (raw: string) => {
                            const t = String(raw || "").trim();
                            if (t !== "" && !/^\d{1,2}$/.test(t)) return;
                            const n = t === "" ? null : Math.min(11, parseInt(t, 10));
                            _saveChain = _saveChain.then(() => applyHexChange(contactId, { crushes: { [cid]: n } }, _win)).catch(() => {});
                        }
                    })
                ]
            }));
        }
        if (ids.length < CRUSH_MAX) content.push(wide("+ Give them a crush", async () => {
            await _saveChain;
            await openCrushPicker(`Who should ${contact.displayName} have a crush on?`, contactId, ids, async (id) => {
                const cur = await getHex(contactId);
                await applyHexChange(contactId, { crushes: { [id]: 3 } });
                await reopen();
            });
        }));
    }
    // 8.41.0: Vices & quirks. Suggestions come from their character sheet.
    content.push(head("VICES & QUIRKS"));
    content.push(small("Push a habit one way: crave it more, still want it but be unable to, or lose the urge. 1 to 10."));
    {
        const _sh = await getCharacterSheet(contactId);
        const _adult = (await getConfigValue("enable_adult_content")) === true;
        const cands: string[] = [];
        const addC = (x: string) => { const t = x.trim().replace(/\.$/, ""); if (t && t.length <= 80 && !cands.some(c => c.toLowerCase() === t.toLowerCase())) cands.push(t); };
        if (_sh) {
            const fv = (k: string) => String((_sh.fields || {})[k] || "").trim();
            if (fv("smoke") && !/^(no|never|none)\b/i.test(fv("smoke"))) addC("smoking");
            if (fv("drink") && !/^(no|never|none)\b/i.test(fv("drink"))) addC("drinking");
            for (const x of fv("vices").split(/[,;\n]/)) addC(x);
            if (_adult) for (const x of fv("kinks").split(/[,;\n]/)) addC(x);
        }
        if (!_sh) for (const w of await hexViceWordsFromLore(contactId)) addC(w);
        for (const v of h.vices) addC(v.name);
        for (const name of cands) {
            const cur = h.vices.find(v => v.name.toLowerCase() === name.toLowerCase());
            const mIdx = cur ? HEX_VICE_MODES.findIndex(m => m.id === cur.mode) : 0;
            content.push(api.v1.ui.part.row({
                style: { gap: "6px", width: "100%", margin: "2px 0", alignItems: "center" },
                content: [
                    api.v1.ui.part.text({ text: name, style: { flex: "1", minWidth: "0", fontSize: "0.86em", fontWeight: cur ? "700" : "400", margin: "0" } }),
                    api.v1.ui.part.button({
                        text: HEX_VICE_MODES[mIdx].label,
                        style: { fontSize: "0.74em", padding: "3px 8px", margin: "0" },
                        callback: async () => {
                            if (!hexLineIsAdultSafe(name)) { api.v1.ui.toast("Adults only, always.", { type: "error" }); return; }   // 9.1.11: it did nothing, without a word
                            await _saveChain;
                            const now = await getHex(contactId);
                            const ex = now.vices.find(v => v.name.toLowerCase() === name.toLowerCase());
                            const ci = ex ? HEX_VICE_MODES.findIndex(m => m.id === ex.mode) : 0;
                            const next = HEX_VICE_MODES[(ci + 1) % HEX_VICE_MODES.length].id;
                            const rest = now.vices.filter(v => v.name.toLowerCase() !== name.toLowerCase());
                            const vices = next ? [...rest, { name, mode: next as HexViceMode, level: ex ? ex.level : 6 }] : rest;
                            const nextState = { ...now, vices };
                            await setHex(contactId, { vices, ...hexFreshCreep(now, nextState), wornOff: false, left: hexTimerFor(now, nextState) });
                            await reopen();
                        }
                    }),
                    ...(cur ? [api.v1.ui.part.textInput({
                        initialValue: String(cur.level),
                        style: { width: "48px", minWidth: "48px", textAlign: "center" },
                        onChange: (raw: string) => {
                            const t = String(raw || "").trim();
                            if (!/^\d{1,2}$/.test(t)) return;
                            const n = Math.max(1, Math.min(10, parseInt(t, 10)));
                            saveLater(c => ({ vices: c.vices.map(v => v.name.toLowerCase() === name.toLowerCase() ? { ...v, level: n } : v) }));
                        }
                    })] : [])
                ]
            }));
        }
        let _newVice = "";
        content.push(api.v1.ui.part.row({
            style: { gap: "6px", width: "100%", margin: "4px 0 2px", alignItems: "center" },
            content: [
                api.v1.ui.part.textInput({
                    initialValue: "", placeholder: _adult ? "add one: gambling, sugar, a kink…" : "add one: gambling, sugar, nail biting…",
                    onChange: (v: string) => { _newVice = v; },
                    style: { flex: "1", minWidth: "0" }
                }),
                api.v1.ui.part.button({
                    text: "Add", style: { padding: "4px 10px", margin: "0" },
                    callback: async () => {
                        const nm = _newVice.trim().slice(0, 80);
                        if (!nm) return;
                        if (!hexLineIsAdultSafe(nm)) { api.v1.ui.toast("Adults only, always.", { type: "error" }); return; }
                        await _saveChain;
                        const now = await getHex(contactId);
                        if (now.vices.some(v => v.name.toLowerCase() === nm.toLowerCase())) { await reopen(); return; }
                        const vices = [...now.vices, { name: nm, mode: "crave" as HexViceMode, level: 6 }];
                        await setHex(contactId, { vices, ...hexFreshCreep(now, { ...now, vices }), wornOff: false, left: hexTimerFor(now, { ...now, vices }), aftermath: null });
                        await reopen();
                    }
                })
            ]
        }));
        content.push(api.v1.ui.part.button({
            text: _sh ? (_sh.auto ? "\u21BB Re-read their lorebook (stats & vices)" : "\u21BB Fill gaps from their lorebook") : "\u21BB Read their lorebook (stats & vices)",
            style: { width: "100%", margin: "4px 0 0", fontSize: "0.78em", opacity: "0.85" },
            callback: async () => {
                await _saveChain;
                await ensureAutoSheetForHex(contactId, contact.displayName, true);
                await reopen();
            }
        }));
        if (_sh && _sh.auto) content.push(small("Read from their lorebook automatically. Open their Sheet in the contact editor to correct it."));
    }

    content.push(head("LOOKS (PHOTOS TOO)"));
    content.push(small("Image tags for how they look now, separated by commas. Every photo of them uses these, and swaps out the tags they contradict (blue hair replaces red hair)."));
    content.push(api.v1.ui.part.textInput({
        initialValue: h.looks || "",
        placeholder: "blue hair, fox ears, green eyes",
        onChange: (v: string) => { saveLater(() => ({ looks: String(v || "").slice(0, 300) })); },
        style: { width: "100%" }
    }));
    if (_ignored.looks) content.push(ignoredNote());
    content.push(wide(h.looksNoRef ? "Their reference photo: left out while hexed  \u203a" : "Their reference photo: still used  \u203a", async () => {
        await _saveChain;
        await setHex(contactId, { looksNoRef: !h.looksNoRef });
        await reopen();
    }));
    content.push(small("A Precise Reference photo shows their old look and pulls photos back toward it. Leave it out for a change it fights, like hair colour."));
    content.push(head("ANYTHING ELSE"));
    content.push(small("One change per line: their body, form, voice, money, job, whatever. It is simply true from their next message."));
    content.push(api.v1.ui.part.multilineTextInput({
        initialValue: h.facts,
        placeholder: "has fox ears and a tail\nonly speaks French\nhas $3 million in the bank",
        onChange: (v: string) => { saveLater(() => ({ facts: String(v || "").slice(0, HEX_FACTS_MAX) })); },
        style: { width: "100%", minHeight: "80px", resize: "none" }
    }));
    content.push(head("RULES & TRIGGERS"));
    content.push(small("One per line. A rule plays whenever its situation comes up. Put trigger words in double quotes and the rule fires the moment you text them. {me} means you."));
    content.push(api.v1.ui.part.multilineTextInput({
        initialValue: h.rules,
        placeholder: "whenever {me} says \"good girl\", she melts\nevery lie makes her blush and confess\ncan't refuse a dare from {me}",
        onChange: (v: string) => { saveLater(() => ({ rules: String(v || "").slice(0, HEX_FACTS_MAX) })); },
        style: { width: "100%", minHeight: "80px", resize: "none" }
    }));
    content.push(small("Saved as you type."));
    if (hexBlockedCount(h) > 0) {
        content.push(api.v1.ui.part.text({ text: "Some lines are ignored: a hex can never make anyone younger than an adult.", style: { fontSize: "0.74em", color: "#ffb4a8", margin: "0 0 6px" } }));
    }

    content.push(head("HOW IT LANDS"));
    const _creepNow = HEX_CREEP[h.creepIdx].label + (h.creepIdx && hexIsActive(h) ? ` (${Math.round(hexCreepFraction(h) * 100)}% in)` : "");
    content.push(wide(_creepNow, async () => {
        await _saveChain;
        const cur = await getHex(contactId);
        const ni = (cur.creepIdx + 1) % HEX_CREEP.length;
        await setHex(contactId, { creepIdx: ni, creepStep: ni ? 1 : 0, creepCount: 0 });
        await reopen();
    }));
    if (h.creepIdx && h.creepStep > 1) {
        content.push(wide("Start the creep over", async () => {
            await _saveChain;
            await setHex(contactId, { creepStep: 1, creepCount: 0 });
            await reopen();
        }));
    }
    content.push(wide(HEX_AWARENESS_LABEL[h.awareness], async () => {
        await setHex(contactId, { awareness: HEX_AWARENESS_ORDER[(HEX_AWARENESS_ORDER.indexOf(h.awareness) + 1) % HEX_AWARENESS_ORDER.length] });
        await reopen();
    }));
    if (h.awareness === "aware") {
        const _me = _casterName;
        content.push(wide(`They blame: ${await hexCauseName(h.cause, _me)}  \u203a`, async () => {
            await _saveChain;
            let pick: any = null;
            const choose = (cause: string) => async () => {
                await setHex(contactId, { cause });
                try { await pick?.close(); } catch {}
                await reopen();
            };
            const others = state.contacts
                .filter(c => !c.isGroup && c.inContacts !== false && c.lorebookId !== contactId
                    && c.lorebookId !== h.casterId && c.lorebookId !== SYSTEM_ID)
                .sort((a, b) => a.displayName.localeCompare(b.displayName));
            const opt = (label: string, cause: string) => api.v1.ui.part.button({
                text: (h.cause === cause ? "\u2713 " : "") + label, style: { width: "100%", margin: "1px 0" }, callback: choose(cause)
            });
            pick = await navModalOpen({
                title: `Who does ${contact.displayName} blame?`, size: "small",
                content: [
                    opt("Nobody: they don't know", "unexplained"),
                    opt(`${_me} (the caster)`, "me"),
                    opt(`${_me}'s phone`, "phone"),
                    opt("A curse", "curse"),
                    ...(others.length ? [api.v1.ui.part.text({ text: "SOMEONE ELSE", style: { fontSize: "0.7em", fontWeight: "700", opacity: "0.6", margin: "8px 0 2px" } })] : []),
                    ...others.map(o => opt(o.displayName, "c:" + o.lorebookId))
                ]
            });
        }));
    }
    content.push(wide(h.othersNotice ? "Other people notice the change" : "Nobody else notices anything", async () => {
        await setHex(contactId, { othersNotice: !h.othersNotice });
        await reopen();
    }));
    content.push(wide(HEX_DURATIONS[h.durIdx].label + (h.left !== null && hexIsActive(h) ? ` (${h.left} left)` : ""), async () => {
        await _saveChain;
        const cur = await getHex(contactId);
        const nd = (cur.durIdx + 1) % HEX_DURATIONS.length;
        await setHex(contactId, { durIdx: nd, left: restartTimer(nd, hexIsActive(cur)) });
        await reopen();
    }));
    // 9.1.10: more time without starting over.
    if (h.left !== null && hexIsActive(h) && HEX_DURATIONS[h.durIdx].replies) content.push(wide(`Make it last ${HEX_DURATIONS[h.durIdx].replies} more replies`, async () => {
        await _saveChain;
        const cur = await getHex(contactId);
        await setHex(contactId, { left: (cur.left || 0) + (HEX_DURATIONS[cur.durIdx].replies || 0) });
        await reopen();
    }));
    // 9.1.10: how a change to a running hex arrives.
    content.push(wide(HEX_PACE[h.pace].label, async () => {
        await _saveChain;
        const cur = await getHex(contactId);
        await setHex(contactId, { pace: (cur.pace + 1) % HEX_PACE.length });
        await reopen();
    }));
    if (h.pending) content.push(small(`A change is still arriving: ${h.pending.steps} more repl${h.pending.steps === 1 ? "y" : "ies"} to get there.`));
    // 9.1.10: break condition.
    content.push(head("WHAT BREAKS IT"));
    content.push(small("Optional. When this happens in the chat, the hex ends and they have to live with what they did under it."));
    content.push(api.v1.ui.part.textInput({
        initialValue: h.breakWhen,
        placeholder: "e.g. a kiss from {me}, saying sorry, sunrise",
        style: { width: "100%" },
        onChange: (v: string) => { saveLater(() => ({ breakWhen: String(v || "").slice(0, 200) })); }
    }));
    if (_ignored.breakWhen) content.push(ignoredNote());
    content.push(wide(h.breakKnown ? "They know what breaks it" : "They don't know what breaks it", async () => {
        await _saveChain;
        const cur = await getHex(contactId);
        await setHex(contactId, { breakKnown: !cur.breakKnown });
        await reopen();
    }));
    if (!contact.isGroup) {
        content.push(wide("✨ Let it hit them now", async () => {
            if (anyGenerationInProgress()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
            await _saveChain;
            if (!hexIsActive(await getHex(contactId))) { api.v1.ui.toast("Set a number or write a change first.", { type: "info" }); return; }
            try { await handle?.close(); } catch {}
            const how = h.awareness === "aware"
                ? `${contact.displayName} feels the hex take hold right now and knows it is not natural. Their next message reacts to it in character: alarm, delight, suspicion, defiance, or trying to hide it.`
                : h.awareness === "uneasy"
                    ? `${contact.displayName} suddenly, inexplicably feels different right now. Their next message shows it in how they act.`
                    : `${contact.displayName}'s next message simply shows how they are now, unprompted.`;
            if (_currentScreen && _currentScreen.startsWith("ext:")) {
                const _extId = _currentScreen.slice(4);
                const _extManifest = _externalApps.get(_extId);
                if (_extManifest?.supportsHexHitNow) {
                    await sendExternalAppCommand(_extId, "hexHitNow", { contactId, how });
                    return;
                }
            }
            await renderChatWindow(contactId, false);
            await generateChatReply(contactId, null, false, false, undefined, undefined, `[ ${how} ]`);
        }));
    }
    if (hexIsActive(h)) {
        content.push(wide("Lift the hex", async () => {
            await _saveChain;
            await endHex(contactId, "lifted by " + _casterName);   // 9.1.10: leaves an aftermath
            api.v1.ui.toast(`${contact.displayName} is back to normal from their next message`, { type: "info" });
            await reopen();
        }));
    }
    handle = await navModalOpen({ title: `🔮 Hex: ${contact.displayName}`, size: "small", content });
    hexBadgeAfterClose(handle, contactId, hexIsActive(h), async () => _saveChain);
}

// The home-screen app: everyone you can hex, with what is in force on them.
async function openHexAppModal(): Promise<void> {
    const state = await getChatState();
    const people = state.contacts
        .filter(c => !c.isGroup && c.inContacts !== false && c.lorebookId !== state.currentPersonaId
            && c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== SYSTEM_ID)
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    let handle: any = null;
    const content: any[] = [
        api.v1.ui.part.text({ text: "Choose someone to rewrite. A ✨ marks a hex in force.", style: { fontSize: "0.76em", opacity: "0.72", margin: "0 0 6px" } })
    ];
    if (!people.length) content.push(api.v1.ui.part.text({ text: "Add a contact first.", style: { fontSize: "0.8em", opacity: "0.6" } }));
    for (const p of people) {
        const h = await getHex(p.lorebookId);
        content.push(api.v1.ui.part.button({
            text: hexIsActive(h) ? `✨ ${p.displayName}: ${hexReadout(h)}${h.casterId ? " \u00b7 by " + (await resolveDisplayName(h.casterId)) : ""}` : p.displayName,
            style: { width: "100%", margin: "1px 0", textAlign: "left" },
            callback: async () => { try { await handle?.close(); } catch {} await openHexModal(p.lorebookId); }
        }));
    }
    handle = await navModalOpen({ title: "🔮 Hex", size: "small", content });
}

