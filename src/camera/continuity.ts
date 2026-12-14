// ── Camera: continuity ──────────────────────────────────────────────────────

async function getCameraContinuity(): Promise<boolean> {
    return (await getAppCache()).camera_continuity !== false;   // on unless turned off
}

// The ⦗⦘ block of the most recent shot, which is the one whose look we want to
// match. Skips the shot being reshot so a reshoot compares against the shot
// before it rather than against itself.
async function lastShotSceneBlock(excludeId?: string, olderThan?: number): Promise<string> {
    const anchors = (await getCameraAnchors())
        .filter(a => a.id !== excludeId && a.prompt && (olderThan === undefined || a.createdAt < olderThan))
        .sort((x, y) => y.createdAt - x.createdAt);
    for (const a of anchors) {
        const m = a.prompt.match(/\u2997([\s\S]*?)\u2998/);
        if (m && m[1].trim()) return m[1].trim();
    }
    return "";
}


function cameraContinuityInstruction(sceneBlock: string): string {
    if (!sceneBlock) return "";
    return `\n\nCONTINUITY. The previous photograph in this story was taken here:\n"""\n${sceneBlock}\n"""\nKeep the location, time of day, weather and lighting the SAME as that shot unless the story has clearly moved somewhere else or time has clearly passed. If it has moved, describe the new place instead and ignore the above. Do not copy its camera angle, framing, poses or character descriptions \u2014 only the setting and the light.`;
}

