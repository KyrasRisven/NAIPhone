// ── Scrollr: comment source picker ──────────────────────────────────────────
// Opened by the refresh button under a Scrollr or Lustron post. Lets the player decide
// who writes the next AI comment instead of always leaving it to chance:
//   • follow the Users Activity setting (the old behaviour of the button),
//   • an anonymous random commenter, or
//   • one specific contact (the post's author/creator is listed first).
// onPick receives null for "follow settings", COMMENT_FORCE_RANDOM for a random commenter,
// or a contact's lorebookId.
const COMMENT_FORCE_RANDOM = "__random_fan__";

type CommentSourcePickerOptions = {
    authorId: string;                 // post author / creator, listed first and tagged
    authorTag: string;                // "Author" | "Creator"
    allowRandom: boolean;             // false where anonymous users can't comment (private Scrollr posts)
    usersActivity: number;            // current Users Activity %, shown on the "follow settings" button
    adultsOnly?: boolean;             // 9.1.11: Lustron lists only contacts with a known age of 18+
    onPick: (forcedAuthorId: string | null) => Promise<void>;
};

// 9.1.4: refresh on Scrollr/Lustron comments asks who writes the next one: follow settings, a random commenter, or a chosen contact.
async function openCommentSourcePicker(opts: CommentSourcePickerOptions): Promise<void> {
    if (anyGenerationInProgress()) {
        api.v1.ui.toast("Another generation is in progress.", { type: "warning" });
        return;
    }
    const chatState = await getChatState();
    const adultSources = opts.adultsOnly ? await loadAdultCheckSources() : null;
    const contacts = chatState.contacts.filter(c =>
        !c.isGroup && c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== chatState.currentPersonaId && c.inContacts !== false &&
        (!adultSources || isContactKnownAdultSync(c.lorebookId, adultSources))
    );
    const named = await Promise.all(contacts.map(async c => ({ c, name: await resolveDisplayName(c.lorebookId) })));
    named.sort((a, b) => {
        if (a.c.lorebookId === opts.authorId) return -1;
        if (b.c.lorebookId === opts.authorId) return 1;
        return a.name.localeCompare(b.name);
    });

    let handle: any = null;
    const choose = (forced: string | null) => async () => {
        if (handle) await handle.close();
        await opts.onPick(forced);
    };
    const wideBtn = (id: string, text: string, forced: string | null): UIPart => api.v1.ui.part.button({
        id, text,
        style: { width: "100%", margin: "0 0 6px", padding: "8px 10px", textAlign: "left", justifyContent: "flex-start", boxSizing: "border-box" as const },
        callback: choose(forced)
    });

    const rows: UIPart[] = [];
    for (const { c, name } of named) {
        const color = await resolveAvatarColor(c);
        const avatar = c.avatar || makeAvatarSvg(getFirstLetter(name), 28, color);
        const tag = c.lorebookId === opts.authorId ? opts.authorTag : "";
        rows.push(api.v1.ui.part.box({
            id: `comment-source-${c.lorebookId}`,
            style: { position: "relative", margin: "0 0 4px", padding: "4px 8px", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "8px", boxSizing: "border-box" as const },
            content: [
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "8px", margin: "0", padding: "0" },
                    content: [
                        api.v1.ui.part.image({ src: avatar, style: { width: "28px", height: "28px", minWidth: "28px", borderRadius: "14px 0px", objectFit: "cover" } }),
                        api.v1.ui.part.text({ text: name, style: { margin: "0", flexGrow: "1", fontSize: "0.9em" } }),
                        ...(tag ? [api.v1.ui.part.text({ text: tag, style: { margin: "0", fontSize: "0.7em", opacity: "0.6" } })] : [])
                    ]
                }),
                api.v1.ui.part.button({
                    text: "",
                    style: { position: "absolute", top: "0", left: "0", width: "100%", height: "100%", padding: "0", margin: "0", border: "none", background: "transparent" },
                    callback: choose(c.lorebookId)
                })
            ]
        }));
    }

    const content: UIPart[] = [
        wideBtn("comment-source-auto", `🎲 Follow settings (Users Activity: ${opts.usersActivity}%)`, null)
    ];
    if (opts.allowRandom) content.push(wideBtn("comment-source-random", "👥 Random commenter", COMMENT_FORCE_RANDOM));
    content.push(api.v1.ui.part.text({
        text: rows.length ? "Or pick a specific contact:" : "No contacts available to pick from.",
        style: { fontSize: "0.8em", opacity: "0.7", margin: "6px 0 4px" }
    }));
    if (rows.length) {
        content.push(api.v1.ui.part.column({
            style: { maxHeight: "260px", overflowY: "auto", margin: "0", padding: "0", gap: "0" },
            content: rows
        }));
    }

    handle = await api.v1.ui.modal.open({ title: "Generate Comment", size: "small", content });
}
