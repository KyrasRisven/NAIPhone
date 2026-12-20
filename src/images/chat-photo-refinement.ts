// ── Images: chat photo refinement ───────────────────────────────────────────
//
// A photo a character texts you comes from a prompt the chat model wrote inline,
// mid-roleplay, as a side-task. None of the Camera's correction chain ran on it,
// which is why those photos drift from the story while Camera shots do not.
//
// WHAT IS SHARED, AND WHAT IS DELIBERATELY NOT.
//
// Shared — pure correctness, always safe:
//   chevron repair    a bare or unclosed ⟨Name⟩ silently costs that character
//                     their precise reference AND their stored negatives, with
//                     no error anywhere. This is the big one.
//   reference priority  stops invented description fighting the stored photo.
//
// NOT shared:
//   angle / shot / expression — Camera direction. A selfie a character sends
//                     should not inherit "wide shot, from below".
//   location Sets   — a Set is where the SCENE is. Someone texting you may be
//                     somewhere else entirely, and forcing the scene's location
//                     onto their photo would be wrong more often than right.
async function refineImagePrompt(raw: string): Promise<string> {
    if (!raw || !raw.trim()) return raw;
    try {
        let out = normalizeCharNameChevrons(raw, await getCameraNameAliases());
        out = applyCameraRefPriority(out, await getCameraRefPriority(), await getCameraReferencedNames());
        return out;
    } catch (e) {
        // Refinement is an improvement, not a dependency. A failure here must
        // never cost you the photo.
        api.v1.error("[Photo] refine failed, using the raw prompt", e);
        return raw;
    }
}

// Rewrites an inline photo prompt with the story in view. Costs an extra
// generation, so it is off by default and gated on chat_photo_story_pass.
async function rewriteChatPhotoPrompt(raw: string, senderName: string, msgText: string): Promise<string> {
    const instruction = [
        "[ PHOTO REWRITE ]",
        `${senderName} is sending a photo in a text conversation. Below is the draft image prompt, written quickly while they were mid-conversation.`,
        "",
        "Rewrite it so it fits what is actually happening in the story right now — the place they are, the time of day, what they are wearing, what has just happened to them.",
        "",
        "Rules:",
        "- Keep the same SUBJECT. If the draft is a selfie, it stays a selfie; if it is a photo of something, it stays that.",
        "- Keep every ⟨Name⟩ exactly as written, chevrons included.",
        "- Same format: one ⦗⦘ scene block, then one ⟬⟭ block per character visibly present.",
        "- This is a phone photo, not a film still. Do not add cinematic framing the draft did not ask for.",
        "- Output ONLY the prompt.",
        "",
        stripImagePromptsForNoImages(msgText || "").trim() ? `What they said as they sent it: ${stripImagePromptsForNoImages(msgText || "").trim()}` : "",
        "",
        "Draft prompt:",
        raw
    ].filter(Boolean).join("\n");

    try {
        const genP = await getEffectiveGenParams();
        const res = await routedGenerateWithStory(
            [{ role: "user", content: instruction }],
            { ...genP, max_tokens: 400 },
            { suppressScriptHooks: 'self' },
            undefined,
            'background'
        );
        await appendOutputTokenUsage((res?.choices?.[0]?.text || ""), genP.model, "Chat");
        const out = stripReasoningArtifacts((res && res.choices && res.choices[0] && res.choices[0].text) || "");
        const extracted = extractFullPromptBlock(out);
        // A rewrite that lost the format is worse than no rewrite.
        return extracted && extracted.full.includes("\u2997") ? extracted.full : raw;
    } catch (e) {
        api.v1.error("[Photo] story rewrite failed, using the draft", e);
        return raw;
    }
}


// The whole chain for a chat-initiated photo, in one call.
// 9.1.12: fromTwoStep = a second call already wrote the tags with the story in view, so no rewrite.
async function prepareChatPhotoPrompt(raw: string, senderName: string, msgText: string, fromTwoStep: boolean = false): Promise<string> {
    let out = raw;
    if (!fromTwoStep && (await getConfigValue("chat_photo_story_pass")) === true) {
        out = await rewriteChatPhotoPrompt(out, senderName, msgText);
    }
    return await refineImagePrompt(out);
}

