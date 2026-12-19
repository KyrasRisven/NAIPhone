// ── Story: epilogue writing & preview ───────────────────────────────────────
const EPILOGUE_MIN_PART_TOKENS = 280;
var _epiPlan: { total: number; done: number } = { total: 1, done: 0 };
var _epiBudgetLeft: number | null = null;   // set when a part was refused for lack of allowance

async function generateEpilogue(continueFrom: string = ""): Promise<string> {
    const st = await epilogueSettings();
    const len = EPILOGUE_LENGTHS[st.length % EPILOGUE_LENGTHS.length];
    _epiBudgetLeft = null;
    let prose = continueFrom.trim() ? continueFrom : "";
    if (!prose) _epiPlan = { total: Math.max(1, len.parts || 1), done: 0 };
    // Continuing: finish the planned parts if any remain, otherwise add one
    // open-ended part ("+ More").
    const planned = _epiPlan.done < _epiPlan.total;
    const target = planned ? _epiPlan.total : _epiPlan.done + 1;
    const startedWith = prose;
    while (_epiPlan.done < target) {
        const part = _epiPlan.done;
        if (target > 1) api.v1.ui.toast(planned ? `Writing part ${part + 1} of ${_epiPlan.total}\u2026` : "Writing one more part\u2026", { type: "info" });
        let piece = "";
        try {
            piece = await generateEpiloguePart(prose, part, _epiPlan.total, !planned);
        } catch (e) {
            const left = parseAvailableOutputBudget(e);
            if (left === null) { if (!prose) throw e; break; }   // other failure: keep any parts already written
            _epiBudgetLeft = left;           // out of allowance: keep what we have
            break;
        }
        if (!piece) break;
        prose = prose ? prose.trimEnd() + "\n\n" + piece : piece;
        _epiPlan.done++;
        if (!planned) break;
    }
    return prose === startedWith && continueFrom.trim() ? "" : prose;
}

async function generateEpiloguePart(soFar: string, part: number, total: number, openEnded: boolean): Promise<string> {
    const st = await epilogueSettings();
    const when = (st.custom.trim() || st.skip).trim();
    const tone = EPILOGUE_TONES[st.tone % EPILOGUE_TONES.length];
    const len = EPILOGUE_LENGTHS[st.length % EPILOGUE_LENGTHS.length];
    const kind = EPILOGUE_KINDS[st.kind % EPILOGUE_KINDS.length];
    const brief = openEnded
        ? "Continue the epilogue with ONE more part. Stay in the same scene and day, add new concrete detail and at least one more callback to the earlier story, and close on an image or small action."
        : epiloguePartBrief(kind.label, part, total);

    const instruction = [
        "[ EPILOGUE ]",
        `Skip forward: ${when}. Write the epilogue.`,
        "",
        st.direction.trim()
            ? `Where it has ended up: ${st.direction.trim()}`
            : "Where it has ended up is for you to decide, following where the story is already heading.",
        st.threads.trim() ? `\nThings from the story to bring back or account for (work them in naturally, do not list them): ${st.threads.trim()}` : "",
        "",
        "Rules:",
        "- This has ALREADY HAPPENED. Write from the far side of it, as settled fact. Do not narrate the process of getting there, do not build toward it, and do not leave it in doubt.",
        "- Match the story's voice, tense and point of view exactly.",
        tone === "as the story has been"
            ? "- Keep the mood the story already has."
            : `- The mood is ${tone}. Commit to it.`,
        ...(total > 1
            ? kind.rules.filter(r => {
                if (part > 0 && /\bopen at the new moment\b/i.test(r)) return false;
                if (part < total - 1 && /\bend on an image or an action\b/i.test(r)) return false;
                return true;
            })
            : kind.rules),
        `- ${len.rule}`,
        "- Output only the prose.",
        brief ? `\n${brief}` : "",
        soFar.trim()
            ? `\n--- The epilogue so far (continue directly from its last line; do not repeat or rephrase any of it) ---\n${soFar.trim().slice(-6000)}`
            : ""
    ].join("\n").replace(/\n{3,}/g, "\n\n");

    const genP = await getEffectiveGenParams();
    const ask = async (maxTokens: number) => routedGenerateWithStory(
        [{ role: "user", content: instruction }],
        { ...genP, max_tokens: maxTokens, temperature: Math.min(1, (genP.temperature ?? 0.8) + 0.05) },
        { suppressScriptHooks: 'self' },
        undefined,
        'background'
    );
    // Fit the request to the allowance: known in advance if NovelAI will say,
    // otherwise learned from the refusal and retried once.
    let want = len.tokens;
    const known = await queryOutputBudget();
    if (known !== null && known < want) {
        if (known < EPILOGUE_MIN_PART_TOKENS) throw new Error(`Insufficient output token budget. Requested: ${want}, Available: ${known}`);
        want = known - 16;
    }
    let res: any;
    try {
        res = await ask(want);
    } catch (e) {
        const left = parseAvailableOutputBudget(e);
        if (left === null || left < EPILOGUE_MIN_PART_TOKENS) throw e;
        res = await ask(left - 16);
    }
    await appendOutputTokenUsage((res?.choices?.[0]?.text || ""), genP.model, "Chat");
    let prose = stripThinkBlocks((res && res.choices && res.choices[0] && res.choices[0].text) || "");
    if (/<\s*\/?\s*think/i.test(prose)) prose = "";
    prose = prose.trim();
    // A part cut off by its token ceiling ends mid-sentence. Trim back to the
    // last finished sentence so the next part joins cleanly.
    if (prose && !/[.!?\u2026"\u201d'\u2019)\]]\s*$/.test(prose)) {
        const cut = Math.max(prose.lastIndexOf(". "), prose.lastIndexOf(".\n"), prose.lastIndexOf("? "), prose.lastIndexOf("! "), prose.lastIndexOf(".\u201d"), prose.lastIndexOf(".\""));
        if (cut > prose.length * 0.6) prose = prose.slice(0, cut + 1) + (/[\u201d"]/.test(prose.charAt(cut + 1)) ? prose.charAt(cut + 1) : "");
    }
    // A model that restarts from the top repeats the opening; drop a part that
    // begins with the same words the epilogue began with.
    if (prose && soFar.trim() && prose.slice(0, 80) === soFar.trim().slice(0, 80)) prose = "";
    return prose;
}


async function openEpiloguePreview(prose: string, when: string): Promise<void> {
    let handle: any = null;
    const st = await epilogueSettings();

    handle = await navModalOpen({
        title: "Epilogue \u2014 preview",
        size: "small",
        content: [
            api.v1.ui.part.column({
                style: { maxHeight: "52vh", overflowY: "auto", width: "100%", margin: "0 0 10px" },
                content: [
                    ...(st.heading ? [api.v1.ui.part.text({
                        text: `Epilogue: ${when}`,
                        style: { fontWeight: "bold", fontSize: "0.9em", margin: "0 0 8px", opacity: "0.8" }
                    })] : []),
                    api.v1.ui.part.text({
                        text: prose,
                        style: { fontSize: "0.86em", lineHeight: "1.55", whiteSpace: "pre-wrap", margin: "0" }
                    })
                ]
            }),
            ...(_epiPlan.total > 1 || _epiBudgetLeft !== null ? [api.v1.ui.part.text({
                text: (_epiPlan.total > 1 ? `Part ${Math.min(_epiPlan.done, _epiPlan.total)} of ${_epiPlan.total} written. ` : "")
                    + (_epiBudgetLeft !== null
                        ? `NovelAI limits how much a script can write in a row, and that allowance is used up for now (${_epiBudgetLeft} tokens left). It refills over time: wait a minute or two, then tap ${_epiPlan.done < _epiPlan.total ? "Next part" : "More"}.`
                        : (_epiPlan.done < _epiPlan.total ? "Tap Next part to continue." : "")),
                style: { fontSize: "0.74em", opacity: "0.75", margin: "0 0 8px", lineHeight: "1.4" }
            })] : []),
            api.v1.ui.part.row({
                style: { gap: "6px", width: "100%" },
                content: [
                    api.v1.ui.part.button({
                        text: "Discard",
                        style: { flex: "1", padding: "8px", fontSize: "0.82em" },
                        callback: async () => { handle?.close(); }
                    }),
                    api.v1.ui.part.button({
                        text: _epiPlan.done < _epiPlan.total ? "+ Next part" : "+ More",
                        style: { flex: "1", padding: "8px", fontSize: "0.82em" },
                        callback: async () => {
                            handle?.close();
                            api.v1.ui.toast("Continuing the epilogue\u2026", { type: "info" });
                            let longer = "";
                            try { longer = await generateEpilogue(prose); } catch (e) { api.v1.error("[Epilogue] continue failed", e); }
                            if (!longer) {
                                api.v1.ui.toast(_epiBudgetLeft !== null
                                    ? `Not enough allowance yet (${_epiBudgetLeft} tokens left). Wait a minute and tap again. Your epilogue is unchanged.`
                                    : "Could not continue. Your epilogue is unchanged.", { type: "warning" });
                            }
                            await openEpiloguePreview(longer || prose, when);
                        }
                    }),
                    api.v1.ui.part.button({
                        text: "\u21bb Again",
                        style: { flex: "1", padding: "8px", fontSize: "0.82em" },
                        callback: async () => {
                            handle?.close();
                            api.v1.ui.toast("Writing another\u2026", { type: "info" });
                            // 9.1.11: when the new one fails, the old one comes back.
                            const planBefore = { ..._epiPlan };
                            let next = "";
                            try { next = await generateEpilogue(); } catch (e) { api.v1.error("[Epilogue] again failed", e); }
                            if (!next) {
                                _epiPlan = planBefore;
                                api.v1.ui.toast("Nothing usable came back. Your epilogue is unchanged.", { type: "warning" });
                            }
                            await openEpiloguePreview(next || prose, when);
                        }
                    }),
                    api.v1.ui.part.button({
                        text: "Write it in",
                        style: { flex: "1", padding: "8px", fontSize: "0.82em", fontWeight: "bold" },
                        callback: noDoubleTap(async () => {
                            const ok = await api.v1.permissions.request("documentEdit", "Required to write the epilogue into the story.");
                            if (!ok) { api.v1.ui.toast("Permission denied.", { type: "error" }); return; }
                            handle?.close();
                            const head = st.heading ? `Epilogue: ${when}\n\n` : "";
                            await api.v1.document.append("\n\n" + head + prose);
                            api.v1.ui.toast("Written into the story.", { type: "success" });
                            if (st.snapshot) await takeEpilogueSnapshot(st.snapshot, when);
                        })
                    })
                ]
            })
        ]
    });
}

async function openEpilogueModal(): Promise<void> {
    let handle: any = null;

    const open = async (): Promise<void> => {
        const st = await epilogueSettings();
        const when = (st.custom.trim() || st.skip).trim();
        const _epiSnapName = st.snapshot
            ? (((await getChatState()).contacts.find(c => c.lorebookId === st.snapshot) || {} as any).displayName || "Off")
            : "Off";
        const tone = EPILOGUE_TONES[st.tone % EPILOGUE_TONES.length];
        const len = EPILOGUE_LENGTHS[st.length % EPILOGUE_LENGTHS.length];

        const row = (label: string, value: string, cb: () => void, id?: string) => api.v1.ui.part.button({
            ...(id ? { id } : {}),
            text: `${label}  \u00b7  ${value}`,
            style: { width: "100%", padding: "8px 10px", margin: "0 0 5px", textAlign: "left", fontSize: "0.84em" },
            callback: cb
        });

        handle = await navModalOpen({
            title: "Epilogue", size: "small",
            content: [
                api.v1.ui.part.text({
                    text: "Jump forward and see how it landed. Nothing is written until you say so.",
                    style: { fontSize: "0.78em", opacity: "0.7", margin: "0 0 10px", lineHeight: "1.45" }
                }),

                row("\u23ed How far", when, async () => {
                    const i = EPILOGUE_SKIPS.indexOf(st.skip);
                    await saveEpilogueSettings({ epi_skip: EPILOGUE_SKIPS[(i + 1) % EPILOGUE_SKIPS.length], epi_custom: "" });
                    handle?.close(); await open();
                }, "epilogue-how-far-btn"),
                api.v1.ui.part.textInput({
                    initialValue: st.custom,
                    placeholder: "or type your own: after the third winter",
                    style: { width: "100%", padding: "7px 9px", marginTop: "0", marginBottom: "10px" },
                    // 8.90.0: the How far line above shows what you type.
                    onChange: (v: string) => {
                        void saveEpilogueSettings({ epi_custom: v });
                        const _w = (String(v || "").trim() || st.skip).trim();
                        void api.v1.ui.updateParts([
                            { id: "epilogue-how-far-btn", text: `\u23ed How far  \u00b7  ${_w}` } as any,
                            ...(st.heading ? [{ id: "epilogue-heading-btn", text: `\u00b6 Heading  \u00b7  "Epilogue: ${_w}"` } as any] : [])
                        ]);
                    }
                }),

                api.v1.ui.part.text({
                    text: "WHERE IT ENDS UP",
                    style: { fontSize: "0.64em", fontWeight: "bold", letterSpacing: "0.1em", opacity: "0.55", margin: "0 0 5px" }
                }),
                api.v1.ui.part.multilineTextInput({
                    initialValue: st.direction,
                    placeholder: "Vague is fine. \"she loses the argument entirely\", \"they never speak again\", \"it worked\"",
                    style: { width: "100%", minHeight: "72px", resize: "none", marginTop: "0", marginBottom: "4px" },
                    onChange: (v: string) => { void saveEpilogueSettings({ epi_direction: v }); }
                }),
                api.v1.ui.part.text({
                    text: "Written as something that has already happened, not something being decided. Leave empty to let the story choose.",
                    style: { fontSize: "0.7em", opacity: "0.5", margin: "0 0 10px", lineHeight: "1.4" }
                }),

                api.v1.ui.part.text({
                    text: "BRING BACK",
                    style: { fontSize: "0.64em", fontWeight: "bold", letterSpacing: "0.1em", opacity: "0.55", margin: "0 0 5px" }
                }),
                api.v1.ui.part.multilineTextInput({
                    initialValue: st.threads,
                    placeholder: "Optional. Things to come full circle on: \"the broken porch step, her mother's ring, the bet about the car\"",
                    style: { width: "100%", minHeight: "52px", resize: "none", marginTop: "0", marginBottom: "10px" },
                    onChange: (v: string) => { void saveEpilogueSettings({ epi_threads: v }); }
                }),

                row("\ud83d\udcf7 Snapshot", _epiSnapName, async () => {
                    const state = await getChatState();
                    const people = state.contacts
                        .filter(c => !c.isGroup && c.inContacts !== false && c.lorebookId !== SYSTEM_ID)
                        .sort((a, b) => a.displayName.localeCompare(b.displayName));
                    let pick: any = null;
                    const choose = (id: string) => async () => {
                        await saveEpilogueSettings({ epi_snapshot: id });
                        try { await pick?.close(); } catch {}
                        handle?.close(); await open();
                    };
                    pick = await navModalOpen({
                        title: "Epilogue snapshot", size: "small",
                        content: [
                            api.v1.ui.part.text({ text: "When the epilogue is written in, take one Camera photo of this character as they are in it, placed right there in the story.", style: { fontSize: "0.76em", opacity: "0.75", margin: "0 0 6px", lineHeight: "1.4" } }),
                            api.v1.ui.part.button({ text: (st.snapshot ? "" : "\u2713 ") + "Off", style: { width: "100%", margin: "1px 0" }, callback: choose("") }),
                            ...people.map(c => api.v1.ui.part.button({
                                text: (st.snapshot === c.lorebookId ? "\u2713 " : "") + c.displayName,
                                style: { width: "100%", margin: "1px 0" }, callback: choose(c.lorebookId)
                            }))
                        ]
                    });
                }),
                row("\u2726 Kind", EPILOGUE_KINDS[st.kind % EPILOGUE_KINDS.length].label, async () => {
                    await saveEpilogueSettings({ epi_kind: (st.kind + 1) % EPILOGUE_KINDS.length });
                    handle?.close(); await open();
                }),
                row("\u25d1 Mood", tone, async () => {
                    await saveEpilogueSettings({ epi_tone: (st.tone + 1) % EPILOGUE_TONES.length });
                    handle?.close(); await open();
                }),
                row("\u2261 Length", len.label, async () => {
                    await saveEpilogueSettings({ epi_length: (st.length + 1) % EPILOGUE_LENGTHS.length });
                    handle?.close(); await open();
                }),
                row("\u00b6 Heading", st.heading ? `"Epilogue: ${when}"` : "none", async () => {
                    await saveEpilogueSettings({ epi_heading: !st.heading });
                    handle?.close(); await open();
                }, "epilogue-heading-btn"),

                api.v1.ui.part.row({
                    style: { gap: "8px", width: "100%", margin: "10px 0 0" },
                    content: [
                        api.v1.ui.part.button({
                            text: "Cancel",
                            style: { flex: "1", padding: "9px" },
                            callback: async () => { handle?.close(); }
                        }),
                        api.v1.ui.part.button({
                            text: "Write the epilogue",
                            style: { flex: "2", padding: "9px", fontWeight: "bold" },
                            callback: async () => {
                                handle?.close();
                                // 9.1.11: what is typed now, not what was set when the window opened.
                                const _stNow = await epilogueSettings();
                                const whenNow = (_stNow.custom.trim() || _stNow.skip).trim();
                                api.v1.ui.toast("Skipping ahead\u2026", { type: "info" });
                                let prose = "";
                                try {
                                    prose = await generateEpilogue();
                                } catch (e) {
                                    api.v1.error("[Epilogue] failed", e);
                                    api.v1.ui.toast("Could not write it.", { type: "error" });
                                    return;
                                }
                                if (!prose) {
                                    api.v1.ui.toast(_epiBudgetLeft !== null
                                        ? `NovelAI's writing allowance for scripts is used up right now (${_epiBudgetLeft} tokens left). It refills over time: wait a minute or two and try again.`
                                        : "Nothing usable came back. Try again.", { type: _epiBudgetLeft !== null ? "warning" : "error" });
                                    return;
                                }
                                await openEpiloguePreview(prose, whenNow);
                            }
                        })
                    ]
                })
            ]
        });
    };
    await open();
}


