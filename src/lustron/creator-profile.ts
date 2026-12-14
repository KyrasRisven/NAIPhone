// ── Lustron: creator profile ────────────────────────────────────────────────
// Shown only while the "Lustron Debug Panel" option is on. Edits are written
// read-modify-write against fresh storage, like comment edits.
// Everyone can read the public side of a profile. The internal side (real name,
// who they know, base spiciness, income, the conditions queued for their next
// post) and editing are behind the same "Lustron Debug Panel" option as post editing.

function lustronSplitList(raw: string, pattern: RegExp): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const piece of String(raw || "").split(pattern)) {
        const t = piece.trim();
        if (!t || seen.has(t.toLowerCase())) continue;
        seen.add(t.toLowerCase());
        out.push(t);
    }
    return out;
}

async function openLustronCreatorProfileModal(creatorId: string): Promise<void> {
    const data = await getLustronData();
    const creator = data.creators[creatorId];
    if (!creator) {
        api.v1.ui.toast("Creator not found.", { type: "error" });
        return;
    }
    const debugOn = (await getConfigValue("lustron_debug")) === true || (await getSocialEditMode());
    const chatState = await getChatState();
    const contact = chatState.contacts.find(c => c.lorebookId === creatorId);
    const displayName = creator.name || contact?.displayName || creatorId;
    const avColor = contact ? await resolveAvatarColor(contact) : undefined;
    const avSrc = contact?.avatar || makeAvatarSvg(getFirstLetter(displayName), 64, avColor);
    const subscribed = lustronCreatorIsActive(creator);
    const postCount = (creator.posts || []).length;
    const totalViews = (creator.posts || []).reduce((n, p) => n + (p.views || 0), 0);

    let handle: any = null;
    const label = (text: string) => api.v1.ui.part.text({ text, style: { fontSize: "0.72em", letterSpacing: "0.06em", textTransform: "uppercase", opacity: 0.55, margin: "10px 0 2px 0" } });
    const body = (text: string) => api.v1.ui.part.text({ text, style: { fontSize: "0.9em", margin: "0", lineHeight: "1.45", whiteSpace: "pre-wrap", wordBreak: "break-word" } });
    const none = "—";

    const content: UIPart[] = [
        api.v1.ui.part.row({
            style: { alignItems: "center", gap: "12px", margin: "0 0 4px 0" },
            content: [
                api.v1.ui.part.image({ src: avSrc, style: { width: "64px", height: "64px", borderRadius: "32px", flexShrink: "0" } }),
                api.v1.ui.part.column({
                    style: { margin: "0", gap: "2px", minWidth: "0", flexGrow: "1" },
                    content: [
                        api.v1.ui.part.text({ text: displayName, style: { fontWeight: "bold", fontSize: "1.1em", margin: "0", wordBreak: "break-word" } }),
                        api.v1.ui.part.text({ text: `@${lustronHandleFromName(displayName)}`, style: { opacity: 0.6, fontSize: "0.85em", margin: "0" } }),
                        api.v1.ui.part.text({ text: subscribed ? "Subscribed" : "Not subscribed", style: { fontSize: "0.75em", margin: "0", color: subscribed ? "#3b5bdb" : "#888" } })
                    ]
                })
            ]
        }),
        label("About"),
        body(creator.description || none),
        label("Content"),
        body((creator.fetishes || []).length ? creator.fetishes.join(", ") : none),
        label("Subscription tiers"),
        body((creator.tiers || []).length ? creator.tiers.join("\n") : none),
        label("Activity"),
        body(`${postCount} post${postCount === 1 ? "" : "s"} · ${totalViews} total views`)
    ];

    if (debugOn) {
        const realName = (contact?.displayName || "").trim();
        const peers = lustronPeerCharIdDisplayNames(creator.peers || [], chatState);
        const collabNames = (creator.collab || []).map(id => {
            const c = chatState.contacts.find(x => x.lorebookId === id);
            return (c?.displayName || "").trim() || id;
        });
        content.push(
            api.v1.ui.part.text({ text: "DEBUG · NOT SHOWN WITHOUT THE DEBUG OPTION", style: { fontSize: "0.68em", letterSpacing: "0.08em", color: "#c0392b", margin: "14px 0 2px 0" } }),
            label("Real name"),
            body(realName || none),
            label("Acquaintances (peers)"),
            body(peers.length ? peers.join(", ") : none),
            label("Base spiciness · income"),
            body(`${creator.spiciness}/10 · ${lustronClickrPointsToDollarLabel(creator.income || 0)}`),
            label("Queued for the next post"),
            body([
                `Fetish focus: ${(creator.fetish || []).length ? creator.fetish.join("; ") : none}`,
                `Condition: ${(creator.trivia || []).length ? creator.trivia.join("; ") : none}`,
                `Collab with: ${collabNames.length ? collabNames.join(", ") : none}`
            ].join("\n"))
        );
    }

    content.push(api.v1.ui.part.row({
        style: { justifyContent: "flex-end", gap: "8px", marginTop: "14px" },
        content: [
            ...(debugOn ? [api.v1.ui.part.button({
                id: "lustron-profile-edit",
                text: "✎ Edit profile",
                callback: async () => {
                    if (handle) handle.close();
                    await openLustronEditCreatorModal(creatorId);
                }
            })] : []),
            api.v1.ui.part.button({ text: "Close", callback: () => { if (handle) handle.close(); } })
        ]
    }));

    handle = await api.v1.ui.modal.open({ title: "Creator Profile", size: "small", content });
}

// 9.1.4: Edit mode (or the Lustron Debug Panel option) edits creator profiles.
async function openLustronEditCreatorModal(creatorId: string): Promise<void> {
    if (!((await getConfigValue("lustron_debug")) === true || (await getSocialEditMode()))) {
        api.v1.ui.toast("Turn on Edit mode (Messenger Preferences) or the Lustron Debug Panel option to edit profiles.", { type: "warning" });
        return;
    }
    const startData = await getLustronData();
    const start = startData.creators[creatorId];
    if (!start) {
        api.v1.ui.toast("Creator not found.", { type: "error" });
        return;
    }
    const chatState = await getChatState();
    const authorContact = chatState.contacts.find(c => c.lorebookId === creatorId) || null;

    const initialPeersText = lustronPeerCharIdDisplayNames(start.peers || [], chatState).join(", ");
    let name        = start.name || "";
    let description = start.description || "";
    let fetishes    = (start.fetishes || []).join(", ");
    let tiers       = (start.tiers || []).join(", ");
    let peersText   = initialPeersText;
    let spiciness   = lustronClampSpiciness(start.spiciness ?? 3);
    let incomeText  = String(Math.max(0, Math.trunc(start.income || 0)));
    let active      = lustronCreatorIsActive(start);
    let fetishPool  = (start.fetish || []).join("\n");
    let triviaPool  = (start.trivia || []).join("\n");
    // Collab partners are stored as creator ids (or the literal "unnamed male" / "unnamed female").
    // They are shown and edited as names; a stored entry keeps its id as long as its name stays in the text.
    const collabLabelOf = (id: string): string => (chatState.contacts.find(c => c.lorebookId === id)?.displayName || "").trim() || id;
    const collabIdByLabel = new Map<string, string>();
    for (const id of (start.collab || [])) collabIdByLabel.set(collabLabelOf(id).toLowerCase(), id);
    const initialCollabText = (start.collab || []).map(collabLabelOf).join(", ");
    let collabText  = initialCollabText;

    let handle: any = null;
    const label = (text: string) => api.v1.ui.part.text({ text, style: { fontSize: "0.8em", opacity: 0.8, margin: "8px 0 2px 0" } });
    const fieldStyle = { width: "100%", margin: "0", resize: "none", wordBreak: "break-word", whiteSpace: "pre-wrap", overflowWrap: "break-word" } as Record<string, string>;

    const reopen = async () => {
        const content: UIPart[] = [
            label("Name (pseudonym shown on Lustron)"),
            api.v1.ui.part.textInput({ initialValue: name, onChange: (v) => { name = v; }, style: { width: "100%", margin: "0" } }),
            label("Bio"),
            api.v1.ui.part.multilineTextInput({ initialValue: description, onChange: (v) => { description = v; }, style: { ...fieldStyle, minHeight: "70px" } }),
            label("Content (comma separated)"),
            api.v1.ui.part.textInput({ initialValue: fetishes, onChange: (v) => { fetishes = v; }, style: { width: "100%", margin: "0" } }),
            label("Subscription tiers (comma separated)"),
            api.v1.ui.part.textInput({ initialValue: tiers, onChange: (v) => { tiers = v; }, style: { width: "100%", margin: "0" } }),
            label("Acquaintances — contact names (comma separated)"),
            api.v1.ui.part.textInput({ initialValue: peersText, onChange: (v) => { peersText = v; }, style: { width: "100%", margin: "0" } }),
            label("Base spiciness"),
            api.v1.ui.part.row({
                style: { gap: "3px", margin: "0 0 4px 0" },
                content: Array.from({ length: 10 }, (_, i) => i + 1).map(n => api.v1.ui.part.button({
                    text: String(n),
                    style: {
                        flexGrow: 1, minWidth: 0, height: "24px", padding: "0", margin: "0", fontSize: "0.75em",
                        textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center",
                        ...(spiciness === n ? { backgroundColor: "var(--loader-color, #6366f1)", color: "var(--background-color, #111)", borderColor: "var(--loader-color, #6366f1)" } : {})
                    },
                    callback: async () => { spiciness = n; if (handle) handle.close(); await reopen(); }
                }))
            }),
            label("Income in cents (every 1000 raises the spiciness ceiling by 1)"),
            api.v1.ui.part.textInput({ initialValue: incomeText, onChange: (v) => { incomeText = v; }, style: { width: "100%", margin: "0" } }),
            api.v1.ui.part.checkboxInput({ label: "Subscribed (appears in the feed rotation)", initialValue: active, onChange: (v) => { active = v; }, style: { margin: "6px 0 0 0" } }),
            label("Next post must focus on these fetishes (one per line)"),
            api.v1.ui.part.multilineTextInput({ initialValue: fetishPool, onChange: (v) => { fetishPool = v; }, style: { ...fieldStyle, minHeight: "48px" } }),
            label("Next post must meet these conditions (one per line)"),
            api.v1.ui.part.multilineTextInput({ initialValue: triviaPool, onChange: (v) => { triviaPool = v; }, style: { ...fieldStyle, minHeight: "48px" } }),
            label("Next post collab partners \u2014 Lustron creators by name (comma separated; \"unnamed male\" / \"unnamed female\" also work)"),
            api.v1.ui.part.textInput({ initialValue: collabText, onChange: (v) => { collabText = v; }, style: { width: "100%", margin: "0" } }),
            api.v1.ui.part.row({
                style: { justifyContent: "flex-end", gap: "8px", marginTop: "12px" },
                content: [
                    api.v1.ui.part.button({ text: "❌ Cancel", callback: () => { if (handle) handle.close(); } }),
                    api.v1.ui.part.button({
                        text: "✔️ Apply",
                        style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                        callback: async () => {
                            const nextName = name.trim();
                            if (!nextName) {
                                api.v1.ui.toast("A creator needs a name.", { type: "warning" });
                                return;
                            }
                            const fresh = await getLustronData();
                            const c = fresh.creators[creatorId];
                            if (!c) {
                                api.v1.ui.toast("Creator not found.", { type: "error" });
                                if (handle) handle.close();
                                return;
                            }
                            c.name = nextName;
                            c.description = description.trim();
                            c.fetishes = lustronSplitList(fetishes, /[,;]/);
                            c.tiers = lustronSplitList(tiers, /[,;]/);
                            // Peers are stored as character ids. Only re-resolve when the text was
                            // actually changed, so an untouched field can never lose a peer whose
                            // name no longer matches a contact.
                            if (peersText.trim() !== initialPeersText.trim()) {
                                const wanted = lustronSplitList(peersText, /[,;]/);
                                c.peers = await lustronResolvePeerCharIds(wanted, authorContact, chatState);
                                if (c.peers.length < wanted.length) {
                                    api.v1.ui.toast(`${wanted.length - c.peers.length} acquaintance name(s) did not match a contact and were skipped.`, { type: "warning" });
                                }
                            }
                            c.spiciness = lustronClampSpiciness(spiciness);
                            c.income = Math.max(0, Math.trunc(Number(incomeText) || 0));
                            c.active = active;
                            c.fetish = lustronSplitList(fetishPool, /\r?\n/);
                            c.trivia = lustronSplitList(triviaPool, /\r?\n/);
                            // Same rule as peers: only re-resolve when the text was changed. Names resolve
                            // exactly like a collab poll winner does, so only Lustron creators match.
                            if (collabText.trim() !== initialCollabText.trim()) {
                                const wantedCollab = lustronSplitList(collabText, /[,;]/);
                                const loreKeysById = buildLoreKeysByIdFromEntries(await api.v1.lorebook.entries());
                                const resolved: string[] = [];
                                let skipped = 0;
                                for (const w of wantedCollab) {
                                    const key = w.toLowerCase();
                                    const id = collabIdByLabel.get(key)
                                        || ((key === "unnamed male" || key === "unnamed female") ? key : lustronResolveCollabPeerId(w, fresh, chatState, loreKeysById));
                                    if (!id || id === creatorId) { skipped++; continue; }
                                    if (!resolved.includes(id)) resolved.push(id);
                                }
                                c.collab = resolved;
                                if (skipped) api.v1.ui.toast(`${skipped} collab name(s) did not match another Lustron creator and were skipped.`, { type: "warning" });
                            }
                            await saveLustronData(fresh);
                            if (handle) handle.close();
                            await lustronRerender();
                        }
                    })
                ]
            })
        ];
        handle = await api.v1.ui.modal.open({ title: "Edit Creator Profile", size: "small", content });
    };
    await reopen();
}

