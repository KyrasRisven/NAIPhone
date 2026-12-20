// ── Images: chat photo in two steps ─────────────────────────────────────────
//
// 9.1.12: with "Texted Photos In Two Steps" on (chat_photo_two_step), the reply
// prompt holds a short note in place of the image rules (about 1,100 tokens less).
// A character who sends a photo ends the reply with "PHOTO: what it shows".
// The reply loop takes that line out (extractPhotoLine) and asks the AI a second
// time for the ⦗⦘⟬⟭ tags (writePhotoTags), with the unchanged image rules. The tags
// then go into the message as if the reply wrote them, so the tag clean-up,
// auto-view, retake and the name fixes work as before.
//
// A PHOTO is live: taken now, so the photo builder adds today's place, clothes,
// conditions and hex look, and the "just them" rule applies. An OLD PHOTO comes from
// their camera roll: it can show other people, and it gets none of the "now" state.

// A line of its own: "PHOTO: ...", "OLD PHOTO: ..." or "PHOTO (old): ...", also with brackets or ⟪⟫ around it.
const PHOTO_LINE_RE = /(^|\n)[ \t]*[\u27ea\[(]?[ \t]*(?:\*\*)?(OLD[ \t]+)?PHOTO(?:[ \t]*\((old|older|past|earlier|now|live|new)\))?(?:\*\*)?[ \t]*[:\uff1a](?:\*\*)?[ \t]*([^\n]*?)[ \t]*[\u27eb\])]?[ \t]*(?=\n|$)/i;

function extractPhotoLine(text: string): { text: string; ask: string; old: boolean } {
    const src = String(text || "");
    const m = src.match(PHOTO_LINE_RE);
    if (!m) return { text: src, ask: "", old: false };
    const ask = String(m[4] || "").replace(/^["'\u201c]+|["'\u201d]+$/g, "").trim();
    const old = !!m[2] || /^(?:old|older|past|earlier)$/i.test(String(m[3] || ""));
    // Take out the line and one of the line breaks around it.
    const before = src.slice(0, m.index || 0);
    const after = src.slice((m.index || 0) + m[0].length).replace(/^\n/, "");
    return { text: (before + (before && after ? "\n" : "") + after).trim(), ask, old };
}

// "photo:old" in the ⦗⦘ block marks an old photo. It stays in the message, so every path that
// builds the photo again (View, Retake, Adjust Photo, a swipe) knows it. upsertImgRequest takes it out.
const OLD_PHOTO_TAG_RE = /(?:^|[\u2997,])[ \t]*photo:old[ \t]*(?=,|\u2998|\n|$)/i;
function hasOldPhotoTag(prompt: string): boolean { return OLD_PHOTO_TAG_RE.test(String(prompt || "")); }
function stripOldPhotoTag(prompt: string): string {
    return String(prompt || "")
        .replace(/([\u2997,])[ \t]*photo:old[ \t]*(?=,|\u2998|\n|$)/gi, "$1")
        .replace(/\u2997[ \t]*,[ \t]*/g, "\u2997")
        .replace(/,[ \t]*,/g, ",")
        .replace(/,[ \t]*\u2998/g, "\u2998");
}

// Takes the place of the image rules in the reply prompt.
function photoStepNote(): string {
    return "[ PHOTOS: a character can text a photo when the chat calls for one. To send one, add a line of its own at the end of the reply: PHOTO: what the photo shows (who is in it, what they do and wear, where, and the kind of shot, such as a selfie or a mirror selfie). A PHOTO is taken now. For an older photo from their phone, such as a past trip or a party, write OLD PHOTO: what it shows, and when it was taken. An old photo can show other people. Use plain words, not image tags. The phone makes the picture from that line. ]";
}

// The second AI call. Returns the ⦗⦘⟬⟭ block, or "" when it fails.
async function writePhotoTags(ask: string, senderId: string, msgText: string, contactId: string, threadId: string, skipMsgId?: string, old: boolean = false): Promise<string> {
    try {
        const st = await getChatState();
        const nameOf = (id: string): string => {
            const c = st.contacts.find(x => x.lorebookId === id);
            return String(c?.displayName || "").trim();
        };
        const sender = nameOf(senderId) || await resolveDisplayName(senderId);
        const persona = nameOf(st.currentPersonaId) || await resolveDisplayName(st.currentPersonaId);
        const contact = st.contacts.find(x => x.lorebookId === contactId);
        const text = stripImagePromptsForNoImages(msgText || "").trim();

        // The people who can be in the photo: the sender, then anyone the PHOTO line names.
        // 9.1.12: a first name counts too ("Priya" for Priya Nair), only with a capital letter,
        // so a name that is also a common word ("Will") does not count.
        const hay = `${ask}\n${text}`;
        const people: string[] = [senderId];
        for (const c of st.contacts) {
            if (!c || c.isGroup || !c.lorebookId || people.includes(c.lorebookId)) continue;
            const dn = String(c.displayName || "").trim();
            const first = dn.split(/\s+/)[0] || "";
            const named = (dn.length > 1 && new RegExp(`\\b${escapeRegExp(dn)}\\b`, "i").test(hay))
                || (first.length > 2 && first !== dn && /^[A-Z]/.test(first) && new RegExp(`\\b${escapeRegExp(first)}\\b`).test(hay));
            if (named) people.push(c.lorebookId);
        }
        if (/\b(?:us|we|both|together)\b/i.test(ask) && !people.includes(st.currentPersonaId)) people.push(st.currentPersonaId);
        const lore: string[] = [];
        for (const id of people.slice(0, old ? 4 : 3)) {
            const nm = nameOf(id) || await resolveDisplayName(id);
            const lt = stripAppTagLines(String(await loreTextFor(id) || "")).trim();   // no app tag lines, as in the reply prompt
            if (lt) lore.push(`[ ${nm} ]\n${lt.length > 2000 ? lt.slice(0, 2000) + "\u2026" : lt}`);
        }

        // Where the sender is: the location app, else the scene card. An old photo was taken elsewhere.
        let place = "";
        if (!old) {
            try {
                const rl = await resolveEffectiveLocation(senderId, { appId: "messenger", allowLiveQuery: false });
                if (rl.source === "provider") place = formatLocationContextSummary(rl);
            } catch { }
            if (!place) { try { place = String((await getSceneCard(threadId)).place || "").trim(); } catch { } }
        }

        // The last few messages, so the photo fits the moment.
        const thread = (st.threads[threadId] || []).filter(m => m && m.id !== skipMsgId && m.senderId !== SYSTEM_ID).slice(-6);
        const recent: string[] = [];
        for (const m of thread) {
            const t = stripImagePromptsForNoImages(String(m.text || "")).replace(/\s+/g, " ").trim();
            if (!t) continue;
            const who = m.blurb ? "Narration" : (nameOf(m.senderId) || await resolveDisplayName(m.senderId));
            recent.push(`${who}: ${t.length > 300 ? t.slice(0, 300) + "\u2026" : t}`);
        }

        const rules = String(await getLlmInstructionText("image_gen_prompt") || "").replace(/\n{3,}/g, "\n\n").trim();
        // 9.1.12: "just them" is for photos taken now. An old photo can show other people.
        const solo = !old && contact && !contact.isGroup && contact.soloPhotos === true && senderId === contactId
            ? `\n- The photo shows only ${sender}: nobody else in the frame.` : "";
        const instruction = [
            rules,
            "",
            "[ PHOTO TASK ]",
            old
                ? `${sender} texts ${persona} an older photo from their phone. It was not taken now. Write the image prompt for this photo.`
                : `${sender} texts a photo to ${persona} right now. Write the image prompt for this photo.`,
            `The photo: ${ask}`,
            text ? `What ${sender} wrote with it: ${text}` : "",
            // 9.1.12: the app's place can be out of date, or the chat can move them. The PHOTO line wins.
            place ? `Where ${sender} is, by the phone's records: ${place}. If the photo line or the recent messages name another place, use that place.` : "",
            recent.length ? `Recent messages:\n${recent.join("\n")}` : "",
            lore.length ? `What the lorebook says about the people who can be in it:\n${lore.join("\n\n")}` : "",
            "",
            "Rules:",
            "- Write ONLY the prompt: one \u2997\u2998 block, then one \u27ec\u27ed block for each person in the photo. No message text.",
            "- Write each known name exactly as given here, inside \u27e8\u27e9." + solo,
            old ? "- Take the time, the place, the clothes and the people from the photo line. Do not use where they are, what they wear or how they look right now. A real-time selfie tag does not fit an old photo unless the line says selfie." : ""
        ].filter(s => s !== "").join("\n");

        const res = await routedGenerateWithStory(
            [{ role: "user", content: instruction }],
            { model: "glm-4-6", max_tokens: 400, temperature: 0.8 },
            { suppressScriptHooks: 'self' },
            undefined,
            'background'
        );
        const raw = String(res?.choices?.[0]?.text || "");
        try { await appendOutputTokenUsage(raw, "glm-4-6", "Chat"); } catch { }
        const block = extractFullPromptBlock(stripReasoningArtifacts(raw));
        if (!block || !block.full.includes("\u2997")) return "";
        const full = stripOldPhotoTag(block.full.trim());
        // The marker goes at the end of the ⦗⦘ block, so the rating tag stays first.
        return old ? full.replace(/[ \t,]*\u2998/, ", photo:old\u2998") : full;
    } catch (e) {
        api.v1.error("[Photo] the second photo step failed", e);
        return "";
    }
}
