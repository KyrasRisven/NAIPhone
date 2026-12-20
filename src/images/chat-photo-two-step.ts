// ── Images: chat photo in two steps ─────────────────────────────────────────
//
// 9.1.12: with "Texted Photos In Two Steps" on (chat_photo_two_step), the reply
// prompt holds a short note in place of the image rules (about 1,100 tokens less).
// A character who sends a photo ends the reply with "PHOTO: what it shows".
// The reply loop takes that line out (extractPhotoLine) and asks the AI a second
// time for the ⦗⦘⟬⟭ tags (writePhotoTags), with the unchanged image rules. The tags
// then go into the message as if the reply wrote them, so the tag clean-up,
// auto-view, retake and the name fixes work as before.

// A line of its own: "PHOTO: ...", also with brackets or ⟪⟫ around it.
const PHOTO_LINE_RE = /(^|\n)[ \t]*[\u27ea\[(]?[ \t]*(?:\*\*)?PHOTO(?:\*\*)?[ \t]*[:\uff1a](?:\*\*)?[ \t]*([^\n]*?)[ \t]*[\u27eb\])]?[ \t]*(?=\n|$)/i;

function extractPhotoLine(text: string): { text: string; ask: string } {
    const src = String(text || "");
    const m = src.match(PHOTO_LINE_RE);
    if (!m) return { text: src, ask: "" };
    const ask = String(m[2] || "").replace(/^["'\u201c]+|["'\u201d]+$/g, "").trim();
    // Take out the line and one of the line breaks around it.
    const before = src.slice(0, m.index || 0);
    const after = src.slice((m.index || 0) + m[0].length).replace(/^\n/, "");
    return { text: (before + (before && after ? "\n" : "") + after).trim(), ask };
}

// Takes the place of the image rules in the reply prompt.
function photoStepNote(): string {
    return "[ PHOTOS: a character can text a photo when the chat calls for one. To send one, add a line of its own at the end of the reply: PHOTO: what the photo shows (who is in it, what they do and wear, where, and the kind of shot, such as a selfie or a mirror selfie). Use plain words, not image tags. The phone makes the picture from that line. ]";
}

// The second AI call. Returns the ⦗⦘⟬⟭ block, or "" when it fails.
async function writePhotoTags(ask: string, senderId: string, msgText: string, contactId: string, threadId: string, skipMsgId?: string): Promise<string> {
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
        const hay = `${ask}\n${text}`.toLowerCase();
        const people: string[] = [senderId];
        for (const c of st.contacts) {
            if (!c || c.isGroup || !c.lorebookId || people.includes(c.lorebookId)) continue;
            const dn = String(c.displayName || "").trim().toLowerCase();
            if (dn.length > 1 && new RegExp(`\\b${escapeRegExp(dn)}\\b`).test(hay)) people.push(c.lorebookId);
        }
        if (/\b(?:us|we|both|together)\b/i.test(ask) && !people.includes(st.currentPersonaId)) people.push(st.currentPersonaId);
        const lore: string[] = [];
        for (const id of people.slice(0, 3)) {
            const nm = nameOf(id) || await resolveDisplayName(id);
            const lt = stripAppTagLines(String(await loreTextFor(id) || "")).trim();   // no app tag lines, as in the reply prompt
            if (lt) lore.push(`[ ${nm} ]\n${lt.length > 2000 ? lt.slice(0, 2000) + "\u2026" : lt}`);
        }

        // Where the sender is: the location app, else the scene card.
        let place = "";
        try {
            const rl = await resolveEffectiveLocation(senderId, { appId: "messenger", allowLiveQuery: false });
            if (rl.source === "provider") place = formatLocationContextSummary(rl);
        } catch { }
        if (!place) { try { place = String((await getSceneCard(threadId)).place || "").trim(); } catch { } }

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
        const solo = contact && !contact.isGroup && contact.soloPhotos === true && senderId === contactId
            ? `\n- The photo shows only ${sender}: nobody else in the frame.` : "";
        const instruction = [
            rules,
            "",
            "[ PHOTO TASK ]",
            `${sender} texts a photo to ${persona} right now. Write the image prompt for this photo.`,
            `The photo: ${ask}`,
            text ? `What ${sender} wrote with it: ${text}` : "",
            // 9.1.12: the app's place can be out of date, or the chat can move them. The PHOTO line wins.
            place ? `Where ${sender} is, by the phone's records: ${place}. If the photo line or the recent messages name another place, use that place.` : "",
            recent.length ? `Recent messages:\n${recent.join("\n")}` : "",
            lore.length ? `What the lorebook says about the people who can be in it:\n${lore.join("\n\n")}` : "",
            "",
            "Rules:",
            "- Write ONLY the prompt: one \u2997\u2998 block, then one \u27ec\u27ed block for each person in the photo. No message text.",
            "- Write each known name exactly as given here, inside \u27e8\u27e9." + solo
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
        return block && block.full.includes("\u2997") ? block.full.trim() : "";
    } catch (e) {
        api.v1.error("[Photo] the second photo step failed", e);
        return "";
    }
}
