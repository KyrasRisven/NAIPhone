// ── Camera: shutter ─────────────────────────────────────────────────────────

type CameraShotMode = "latest" | "cursor" | "pinned";

// One resolver for all three modes, because "where the photo hangs" and "where
// the context stops" have to agree. They are the same section in every mode;
// only which section that is varies.
type CameraTarget = {
    mode: CameraShotMode;
    sectionId: number;        // where the photo hangs
    offset: number;           // where the context stops inside that section
    passage: string;          // verbatim text to photograph; "" for latest/cursor
    truncated: boolean;
};

async function lastSectionId(): Promise<number | null> {
    try {
        const ids = await api.v1.document.sectionIds();
        return ids.length > 0 ? ids[ids.length - 1] : null;
    } catch (e) { return null; }
}

async function getCameraShotMode(): Promise<CameraShotMode> {
    const m = _cameraShotSettings.mode || (await getAppCache()).camera_mode;
    return (m === "cursor" || m === "pinned") ? m : "latest";
}

// Falls back rather than failing: a mode whose prerequisite has vanished (pin
// cleared, editor never focused) still takes a picture, it just takes the
// obvious one. Silent fallback is safe here only because the screen always
// shows which mode is live.
async function resolveCameraTarget(): Promise<CameraTarget | null> {
    const mode = await getCameraShotMode();

    if (mode === "pinned") {
        const pin = await getCameraPin();
        // pin.to.offset, not 0: offset 0 stops the context at the START of the
        // passage's last paragraph, trimming away the very sentences that set
        // the scene. The end of the selection is where the moment actually is.
        if (pin) return {
            mode: "pinned", sectionId: pin.to.sectionId, offset: pin.to.offset,
            passage: pin.text, truncated: pin.truncated
        };
    }

    if (mode === "cursor" || mode === "pinned") {
        try {
            const sel = await api.v1.editor.selection.get();
            if (sel && sel.from && typeof sel.from.sectionId === "number") {
                return {
                    mode: "cursor", sectionId: sel.from.sectionId,
                    offset: typeof sel.from.offset === "number" ? sel.from.offset : 0,
                    passage: "", truncated: false
                };
            }
        } catch (e) { /* fall through */ }
    }

    const last = await lastSectionId();
    return last === null ? null : { mode: "latest", sectionId: last, offset: 0, passage: "", truncated: false };
}

// Two views of the same people, and the difference matters.
//
// getCameraRoster is what the model is TOLD — one canonical name per contact,
// so the instruction does not read like a list of twice as many characters.
//
// getCameraNameAliases is what the repair MATCHES — every name a contact goes
// by. A contact whose displayName is "Elena" but whose fullName is "Elena
// Marsh" must match BOTH, or the repair closes the chevron after the short
// name and strands the surname as an image tag: ⟬⟨Elena⟩ Marsh, ...⟭.
async function _cameraContacts(): Promise<ChatContact[]> {
    const state = await getChatState();
    const contacts = Array.isArray(state.contacts) ? state.contacts : [];
    return contacts.filter(c => c.lorebookId && c.lorebookId !== SYSTEM_ID && !c.isGroup && !isDeletedContact(state, c.lorebookId));
}

// displayName, NOT fullName.
//
// fullName holds the lorebook ACTIVATION TAGS, which is why the Focus toggle
// sometimes showed a comma-separated tag soup where a character's name should
// be. It is also what the roster line hands the model as "the known
// characters", so the model would copy the tags into ⟨⟩ chevrons and the shot
// carried a tag list where a name belonged.
//
// Safe to switch: getCameraReferencedNames registers BOTH names, the alias list
// used for chevron repair carries both, and the chevron→contact resolver in
// upsertImgRequest matches on displayName as well as fullName, contextName,
// lorebook id and lorebook keys. A real name is also simply a better prompt
// token than a tag list.
async function getCameraRoster(): Promise<string[]> {
    // 9.1.11: each name once. The Focus and Through buttons find their place by name, and with
    // a double name they never got past it.
    const seen = new Set<string>();
    return (await _cameraContacts())
        .map(c => (c.displayName || c.fullName || "").trim())
        .filter(nm => { const k = nm.toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; });
}

async function getCameraNameAliases(): Promise<string[]> {
    const out: string[] = [];
    for (const c of await _cameraContacts()) {
        for (const nm of [c.fullName, c.displayName]) {
            let t = (typeof nm === "string" ? nm : "").trim();
            // 9.1.11: Activation Tags ("1girl, red hair") are no name, or an unnamed "1girl, waitress"
            // gets them. Only a first part that starts like the real name counts ("Elena Marsh, tall").
            if (nm === c.fullName && t.indexOf(",") >= 0) {
                t = t.split(",")[0].trim();
                const _first = String(c.displayName || "").trim().toLowerCase().split(/\s+/)[0];
                if (!_first || t.toLowerCase().split(/\s+/)[0] !== _first) continue;
            }
            if (t && !out.some(x => x.toLowerCase() === t.toLowerCase())) out.push(t);
        }
    }
    return out;
}

// Chevrons are load-bearing: collectPreciseReferenceContactIds, the fullName
// substitution and the per-contact negative tags ALL read the name with
// /⟨([^⟩]*)⟩/ — every one of them needs the CLOSING chevron. An unclosed ⟨ is
// therefore not a cosmetic slip, it silently costs the character their precise
// reference and their negatives, and the prompt still looks fine to read.
//
// repairImagePromptBrackets already handles the mirror case (Case 4: an orphan
// ⟩ with no ⟨) but has nothing for ⟨ that never closes. This fills that gap for
// the camera's own prompts. Three defects, in the order they must be checked:
//
//   ⟬⟨Elena Marsh, tall, ...⟭   unclosed  -> close after the name
//   ⟬Elena Marsh, tall, ...⟭    bare      -> wrap the name
//   ⟬⟨Elena Marsh⟩, tall⟭       correct   -> leave alone
//
// ONLY known names are touched. Closing after "whatever precedes the comma"
// would happily emit ⟨1girl⟩ or ⟨a tall man⟩, which resolves to nothing and
// puts junk in the caption. A roster miss stays untouched, which is the right
// outcome for an unnamed extra.
//
// The roster is matched longest-first so "Elena Marsh" is preferred over
// a bare "Elena" when both would match the same text.
function buildCameraNameLookup(roster: string[]): Map<string, string> {
    const lookup = new Map<string, string>();
    for (const full of roster) {
        const canon = full.trim();
        if (!canon) continue;
        lookup.set(canon.toLowerCase(), canon);
        const first = canon.split(/\s+/)[0];
        // A shared first name must not silently resolve to whichever contact was
        // created first, so only claim it when it is unambiguous.
        if (first && first.toLowerCase() !== canon.toLowerCase()) {
            const k = first.toLowerCase();
            if (lookup.has(k) && lookup.get(k) !== canon) lookup.set(k, "");
            else if (!lookup.has(k)) lookup.set(k, canon);
        }
    }
    return lookup;
}

// Longest roster name that `text` starts with, on a word boundary. Returns the
// canonical spelling and how much of `text` it consumed.
function matchRosterPrefix(
    text: string,
    lookup: Map<string, string>
): { canon: string; consumed: number } | null {
    const keys = Array.from(lookup.keys()).sort((a, b) => b.length - a.length);
    const lower = text.toLowerCase();
    for (const k of keys) {
        const canon = lookup.get(k);
        if (!k || !canon) continue;                       // ambiguous first name
        if (!lower.startsWith(k)) continue;
        const nextCh = text.charAt(k.length);
        if (nextCh && /[a-z0-9]/i.test(nextCh)) continue;  // mid-word, not a name
        return { canon, consumed: k.length };
    }
    return null;
}

// Swallows a name fragment the roster entry did not cover.
//
// If the roster only knows "Elena" and the model wrote "Elena Marsh",
// closing the chevron after the match strands "Marsh" as a descriptor tag —
// it would be fed to the image model as if it described her appearance.
//
// Only capitalised words before the first comma are absorbed, because that is
// what a surname looks like and what a descriptor does not: "tall", "freckled"
// and "long dark hair" are all lowercase and survive untouched.
function absorbNameRemainder(rest: string): string {
    const comma = rest.indexOf(",");
    const head = (comma === -1 ? rest : rest.slice(0, comma)).trim();
    if (!head) return rest;
    if (!/^[A-Z][^\s,]*(\s+[A-Z][^\s,]*)*$/.test(head)) return rest;   // a descriptor — leave it
    return comma === -1 ? "" : rest.slice(comma);
}

function normalizeCharNameChevrons(prompt: string, roster: string[]): string {
    if (!prompt || roster.length === 0) return prompt;
    const lookup = buildCameraNameLookup(roster);

    return prompt.replace(/\u27ec([\s\S]*?)\u27ed/g, (whole, block) => {
        const openIdx = block.indexOf("\u27e8");

        // Case A: already well formed.
        if (openIdx !== -1 && block.indexOf("\u27e9", openIdx) !== -1) return whole;

        // Case B: ⟨ opened and never closed — the reported bug.
        if (openIdx !== -1) {
            const after = block.slice(openIdx + 1);
            const hit = matchRosterPrefix(after.replace(/^\s+/, ""), lookup);
            if (!hit) return whole;
            const lead = after.length - after.replace(/^\s+/, "").length;
            const head = after.slice(0, lead + hit.consumed);
            const rest = absorbNameRemainder(after.slice(lead + hit.consumed));
            return "\u27ec" + block.slice(0, openIdx) + "\u27e8" + head.trim() + "\u27e9" + rest + "\u27ed";
        }

        // Case C: no chevrons at all — wrap a leading known name.
        const hit = matchRosterPrefix(block.replace(/^\s+/, ""), lookup);
        if (!hit) return whole;
        const lead = block.length - block.replace(/^\s+/, "").length;
        const rest = absorbNameRemainder(block.slice(lead + hit.consumed));
        return "\u27ec\u27e8" + hit.canon + "\u27e9" + rest + "\u27ed";
    });
}

async function persistCameraNote(v: string): Promise<void> {
    const c = await getAppCache();
    c.camera_note = v;
    await saveAppCache(c);
}

// Reasoning models wrap their scratchpad in <think>. Same order cleanScrollrText
// uses: cut past the LAST </think> first (DeepSeek emits an unopened one), then
// sweep any remaining well-formed or truncated blocks.
function stripCameraThinkBlocks(text: string): string {
    const raw = (text || "").trim();
    let out = raw;
    const endIdx = out.lastIndexOf("</think>");
    if (endIdx !== -1) out = out.substring(endIdx + 8).trim();
    else out = out.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').trim();
    out = out.replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/i, '').trim();
    // An unclosed <think> used to swallow everything to the end, prompt
    // included. If the sweep left no prompt but the raw text had one, take the
    // last prompt from the raw text instead of returning nothing.
    if (!/[\u2997\u27ec]/.test(out)) {
        const i = raw.lastIndexOf("\u2997");
        if (i !== -1) out = raw.slice(i).replace(/<\/?think>/gi, "").replace(/```\s*$/i, "").trim();
    }
    // A prompt cut off by the token limit loses its closers, and an unclosed
    // block is not recognised as a character. Close what was left open.
    if (out.lastIndexOf("\u2997") > out.lastIndexOf("\u2998")) {
        const ci = out.indexOf("\u27ec", out.lastIndexOf("\u2997"));
        out = ci === -1 ? out.replace(/[\s,]+$/, "") + "\u2998" : out.slice(0, ci).replace(/[\s,]+$/, "") + "\u2998\n" + out.slice(ci);
    }
    if (out.lastIndexOf("\u27e8") > out.lastIndexOf("\u27e9")) out = out.replace(/\u27e8[^\u27e9]*$/, "").trimEnd();
    if (out.lastIndexOf("\u27ec") > out.lastIndexOf("\u27ed")) out = out.replace(/[\s,]+$/, "") + "\u27ed";
    return out;
}

// Builds the ⦗⦘/⟬⟭ prompt from STORY context. generateWithStory is the whole
// point of this function: it prepends the real built context — memory, lorebook,
// the recent narrative — so framing comes from what is actually happening in the
// prose, not from whatever chat thread happened to be open.
//
// The roster is injected by name so the model emits names that upsertImgRequest
// can match back to contacts and their precise references. A ⟬NAME⟭ the roster
// never mentioned resolves to nothing and the character arrives generic.
// 9.1.4: reshootOf = the shot being reshot; its own conditions are used, not the newest photo's.
// 9.1.6: out.loc gets the location-app place the prompt was built for (null for none), so
// upsertImgRequest uses the same place and does not look it up again for someone else.
async function buildCameraPrompt(target: CameraTarget, userNote: string, reshootOf?: CameraAnchor, out?: { loc?: ResolvedEffectiveLocation | null }): Promise<string> {
    const sectionId = target.sectionId;
    const roster = await getCameraRoster();

    const instruction = (await getConfigValue("camera_prompt_v1")) || CAMERA_PROMPT_FALLBACK;
    const rosterLine = roster.length
        ? `\n\nKnown characters. When one of these is visibly in the shot, write their name EXACTLY as spelled here and inside chevrons, e.g. \u27ec\u27e8${roster[0]}\u27e9, ...\u27ed:\n- ${roster.join("\n- ")}`
        : "";
    const noteLine = userNote.trim()
        ? `\n\nThe photographer wants this in frame: ${userNote.trim()}`
        : "";

    // The quoted passage is the whole point of pinned mode. `position` already
    // stops the context here, but stopping is not the same as pointing \u2014
    // without the quote the model still writes whatever the last paragraphs suggest.
    const passageLine = target.passage.trim()
        ? `\n\nPHOTOGRAPH THIS EXACT MOMENT:\n"""\n${target.passage.trim()}\n"""\nThis passage decides WHICH moment to shoot. It is a few lines lifted out of a longer story, and it is NOT the whole picture. Everything it leaves unsaid comes from the story before it, never from guesswork:\n- who "he", "she" and "they" are: name them\n- who else is present in the scene, even if these lines do not mention them\n- what each person is wearing at this point, what they are holding, the state of their hair, body and surroundings\n- anything established earlier that is still true now\nRead back as far as you need. Where the story settles a detail, use it; do not replace it with what would be typical. Do not shoot an earlier or later moment.\n\nThe passage also does NOT decide WHERE. Take the location, time of day, weather and lighting from the surrounding story \u2014 a passage can describe an action without restating where the scene is set, and the setting is usually established elsewhere. If the passage implies a typical setting for that kind of action but the story has placed the scene somewhere else, the STORY wins. Say the real location in the \u2997\u2998 block explicitly.`
        : "";

    const _priority = await getCameraRefPriority();
    const _refNames = await getCameraReferencedNames();
    const _withRefs = roster.filter(nm => _refNames.has(nm.toLowerCase()));
    const _refsWillBeSent = await cameraReferencesWillBeSent();
    const _refLine = _refsWillBeSent ? cameraRefPriorityInstruction(_priority, _withRefs) : "";
    // A set is an explicit instruction; continuity is a hint. Sending both would
    // ask the model to reconcile two descriptions of where it is, so the set
    // wins outright and continuity only speaks when there is no set.
    const _set = await getActiveCameraSet();
    let _providerCamLoc: ResolvedEffectiveLocation | null = null;
    // 9.1.6: the location app knows only where people are now. A pinned or cursor shot is an
    // earlier moment, so its setting comes from the story text, not from the current place.
    if (!_set && target.mode === "latest") {
        try {
            const _camState = await getChatState();
            // Whose place: the focal character, then people named in the note, then the player.
            const _focusId = await resolveCameraFocusLorebookId(await getCameraFocus());
            const _haystack = `${userNote || ""}`.toLowerCase();
            const _mentionedIds: string[] = [];
            for (const _c of (_camState.contacts || [])) {
                if (!_c || _c.isGroup || !_c.lorebookId) continue;
                const _dn = String(_c.displayName || "").trim().toLowerCase();
                if (_dn && _haystack.includes(_dn)) _mentionedIds.push(_c.lorebookId);
            }
            const _camCandidates = Array.from(new Set([
                _focusId || "",
                ..._mentionedIds,
                _camState.currentPersonaId,
                "*"
            ].filter(Boolean)));
            for (const _cid of _camCandidates) {
                const _rlCam = await resolveEffectiveLocation(_cid, { appId: "camera", allowLiveQuery: false });
                if (_rlCam.source === "provider" && (formatLocationContextSummary(_rlCam) || buildLocationV5TagList(_rlCam).length > 0)) {
                    _providerCamLoc = _rlCam;
                    break;
                }
            }
        } catch {}
    }
    if (out) out.loc = _providerCamLoc;
    const _sceneLine = _set
        ? cameraSetInstruction(_set)
        : (_providerCamLoc
            ? cameraProviderLocationInstruction(_providerCamLoc)
            : (await getCameraContinuity() ? cameraContinuityInstruction(reshootOf
                ? await lastShotSceneBlock(reshootOf.id, reshootOf.createdAt)
                : await lastShotSceneBlock()) : ""));

    const _camFocus = await getCameraFocus();
    const _camEyes = await getCameraEyes();
    const _focusMatchesEyes = _camFocus && _camEyes && _camFocus.trim().toLowerCase() === _camEyes.trim().toLowerCase();
    const _dirLine = await cameraDirectionInstruction();
    const _baseInstruction = _dirLine && /\bportrait\b/i.test(_dirLine)
        ? instruction.replace(/Never use the word ["']portrait["'] as a framing tag\.?/i, "")
        : instruction;
    const _multiLine = (_focusMatchesEyes ? "" : cameraFocusInstruction(_camFocus, _withRefs))
        + _dirLine
        + cameraEyesInstruction(_camEyes)
        + cameraNoReferenceInstruction(_refsWillBeSent, _withRefs)
        + _sceneLine;

    // "Latest" means the end of the story, so it passes NO position and lets
    // context build normally. Pinning position to {lastSection, offset 0} was
    // quietly cutting the final paragraph out of its own shot.
    const _ctxOpts: any = { suppressScriptHooks: 'self' };
    if (target.mode !== "latest") _ctxOpts.position = { sectionId, offset: target.offset };

    const res = await routedGenerateWithStory(
        [{ role: "user", content: `${_baseInstruction}${rosterLine}${_refLine}${_multiLine}${passageLine}${noteLine}` }],
        { model: "glm-4-6", max_tokens: CAMERA_PROMPT_MAX_TOKENS, temperature: await getCameraPromptTemp() },
        _ctxOpts,
        undefined,
        'background'
    );
    try { await appendOutputTokenUsage(String(res?.choices?.[0]?.text || ""), "glm-4-6", "Camera"); } catch {}   // 8.71.0

    const text = (res && res.choices && res.choices[0] && res.choices[0].text) || "";
    return await finishCameraPrompt(text, cameraMomentAllowsSelfie(target.passage, userNote));
}


// The ONE post-processing pipeline. Shoot and Revise used to carry their own
// copies, which drifted apart. Order matters: framing and expression are
// enforced before style/eyes, and reference priority runs last.

