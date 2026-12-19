// ── Story: hand-off ─────────────────────────────────────────────────────────
//
// The third way out of a conversation, and the one that fills the gap between
// the other two:
//
//   STAMP    narrates what already happened. Past tense, closed.
//   EPILOGUE jumps forward and reports how it landed. Later, settled.
//   HAND-OFF picks the story up at this exact moment and keeps going.
//
// So the instruction's whole job is to stop it summarising. Left alone a model
// hands you a recap of the texts, because that is what "write about this
// conversation" usually means. It has to be told the conversation is BEHIND the
// character now and the next thing is a scene.
async function generateHandoffProse(scope: StampScope): Promise<string> {
    const st = await stampSettings();
    const tone = EPILOGUE_TONES[st.tone % EPILOGUE_TONES.length];
    const len = STAMP_LENGTHS[st.length % STAMP_LENGTHS.length];
    return _runStoryPassageGeneration([
        "[ HAND-OFF ]",
        `${scope.protagName} has just been texting ${scope.otherName}. The exchange is below.`,
        "",
        "Carry the STORY on from this exact moment, in prose.",
        "",
        "Rules:",
        "- Start where the conversation leaves off. The phone has just been put down, or is still in their hand.",
        "- Do NOT summarise or retell the messages. The reader has just read them. Refer back to them only as a person would \u2014 a thought, a reaction, a decision.",
        "- Present the scene, do not report it. What they do next, where they are, what is around them.",
        "- Do not skip forward in time. This is the next minute, not the next day.",
        "- Do not resolve anything the conversation left open. Leave it exactly as unfinished as it is.",
        "- Match the story's existing voice, tense and point of view exactly.",
        tone === "as the story has been" ? "" : `- The mood is ${tone}. Commit to it.`,
        `- ${len.rule}`,
        "- No heading, no preamble, no reasoning, no <think>. Output only the prose.",
        "",
        `Narrate only ${scope.protagName}, and only what follows from this conversation with ${scope.otherName}. Ignore any other conversation in the context.`,
        "",
        "The exchange they have just finished:",
        scope.transcript
    ], len.tokens);
}

async function openHandoffPreview(contactId: string, scope: StampScope, prose: string): Promise<void> {
    await openStoryPassagePreviewModal({
        title: "Hand-off \u2014 preview",
        contactId, scope, prose,
        permReason: "Required to write the hand-off into the story.",
        sysMsg: "[ \u21aa Handed off to the story ]",
        doneToast: "The story picks up from here.",
        regenerate: generateHandoffProse
    });
}

async function handoffToStory(contactId: string): Promise<void> {
    await openStoryPassageConfigModal({
        contactId,
        title: "Hand off to the story",
        subtitle: (scope) => `The story picks up the moment this conversation with ${scope.otherName} leaves off. Nothing is summarised and nothing jumps ahead.`,
        showRange: false,
        fallbackTake: 24,
        submitLabel: "Hand off",
        workingToast: "Picking the story up\u2026",
        errLogTag: "[Hand-off] generation failed",
        errToast: "Could not write it.",
        generate: generateHandoffProse,
        openPreview: openHandoffPreview,
        reopenSelf: handoffToStory
    });
}

