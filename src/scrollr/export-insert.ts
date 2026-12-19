// ── Scrollr: export & insert ────────────────────────────────────────────────

// Appends a post and its comments to the main story document (same as v4.4.1
// insertScrollrPost, adapted for v5 permissions API).
// Marks the post as archived after a successful insert.
async function insertScrollrPost(postId: string): Promise<void> {
    const sState = await getScrollrState();
    const post   = sState.posts.find(p => p.id === postId);
    if (!post) { api.v1.ui.toast("Post not found.", { type: "error" }); return; }

    const postAuthorName = await resolveDisplayName(post.authorId);
    const timeInfo       = post.displayTime ? ` (${post.displayTime})` : "";
    const visIcon        = post.visibility === 'private' ? "🔒 " : "";

    // When promptHidden is set, strip image prompt brackets from the exported text
    let exportText = post.text;
    if (post.promptHidden) {
        exportText = exportText.replace(/\u2997[\s\S]*?\u2998/g, '').replace(/\u27ec[\s\S]*?\u27ed/g, '').trim();
    }

    let out = `\n[ Social Media Post ]\n${visIcon}${postAuthorName}${timeInfo}:\n"${exportText}"\n`;
    if (post.comments.length > 0) {
        out += `[ Comments ]\n`;
        for (const c of post.comments) {
            const cName = c.authorId.startsWith("public_user_") ? (c.authorName || "Public User") : await resolveDisplayName(c.authorId);
            const cTime = c.displayTime ? ` (${c.displayTime})` : "";
            out += `${cName}${cTime}: "${c.text}"\n`;
        }
    }
    out += `[ End Post ]\n`;

    try {
        const hasPerms = await api.v1.permissions.request("documentEdit", "Required to insert post into the story.");
        if (!hasPerms) { api.v1.ui.toast("Permission denied.", { type: "error" }); return; }
        await api.v1.document.append(out);
        // 9.1.11: read again. A comment can arrive while the permission window is open.
        const fresh = await getScrollrState();
        const freshPost = fresh.posts.find(p => p.id === postId);
        if (freshPost) { freshPost.isArchived = true; await saveScrollrState(fresh); }
        api.v1.ui.toast("Post inserted into story!", { type: "success" });
    } catch (err) {
        api.v1.error("Scrollr insertScrollrPost error:", err);
        api.v1.ui.toast("Failed to insert post.", { type: "error" });
    }
}

