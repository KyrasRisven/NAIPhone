// ── Lustron: edit & write posts ─────────────────────────────────────────────
async function openLustronEditPostModal(creatorId: string, postId: string): Promise<void> {
    const data = await getLustronData();
    const post = (data.creators[creatorId]?.posts || []).find(p => p.id === postId);
    if (!post) { api.v1.ui.toast("Post not found.", { type: "error" }); return; }
    let draft = String(post.text || "");
    let handle: any = null;
    // 8.51.0: the image prompt of a photo post, and the options of a poll.
    const isImg = post.type === "image" && typeof post.content === "string";
    let promptDraft = isImg ? String(post.content) : "";
    const pollKeys = post.type === "poll" && post.content && typeof post.content === "object"
        ? Object.keys(post.content).filter(k => k !== "type" && /^\d+$/.test(k)).sort((a, b) => Number(a) - Number(b)) : [];
    const pollLabel = (e: any) => Array.isArray(e) ? String(e[0] ?? "") : String(e ?? "");
    const pollDraft: Record<string, string> = {};
    for (const k of pollKeys) pollDraft[k] = pollLabel(post.content[k]);
    const extra: UIPart[] = [];
    if (isImg) {
        extra.push(api.v1.ui.part.text({ text: "Image prompt (the photo updates when you retake it)", style: { fontSize: "0.75em", opacity: "0.7", margin: "10px 0 2px" } }));
        extra.push(api.v1.ui.part.multilineTextInput({ initialValue: promptDraft, onChange: (v: string) => { promptDraft = v; }, style: { width: "100%", minHeight: "110px", resize: "none", margin: "0", fontFamily: "monospace", fontSize: "0.85em" } }));
    }
    if (pollKeys.length) {
        extra.push(api.v1.ui.part.text({ text: "Poll options", style: { fontSize: "0.75em", opacity: "0.7", margin: "10px 0 2px" } }));
        for (const k of pollKeys) {
            extra.push(api.v1.ui.part.textInput({ initialValue: pollDraft[k], onChange: (v: string) => { pollDraft[k] = v; }, style: { width: "100%", margin: "2px 0", padding: "6px 8px" } }));
        }
    }
    handle = await navModalOpen({
        title: "Edit post", size: "small",
        content: [
            api.v1.ui.part.multilineTextInput({ initialValue: draft, onChange: (v: string) => { draft = v; }, style: { width: "100%", minHeight: "150px", resize: "none", margin: "0" } }),
            ...extra,
            api.v1.ui.part.row({
                style: { gap: "8px", margin: "10px 0 0" },
                content: [
                    api.v1.ui.part.button({ text: "Cancel", style: { flex: "1", padding: "8px" }, callback: async () => { handle?.close(); } }),
                    api.v1.ui.part.button({
                        text: "Save", style: { flex: "2", padding: "8px", fontWeight: "bold" },
                        callback: async () => {
                            const fresh = await getLustronData();
                            const fp = (fresh.creators[creatorId]?.posts || []).find(p => p.id === postId);
                            if (fp) {
                                fp.text = draft.trim();
                                if (isImg && promptDraft.trim() && promptDraft !== String(fp.content || "")) {
                                    fp.content = promptDraft.trim();
                                    try {
                                        const _st = await getChatState();
                                        const _snd = _st.contacts.find(c => c.lorebookId === creatorId) || null;
                                        // 8.65.0: keep the shape the photo has now, not the one the post was born with.
                                        const _curReq = ((await getImageRequests() as Record<string, any>) || {})[fp.id] || {};
                                        const _curAspect = getImageRequestDimensions(_curReq, lustronAspectToGen(fp.aspect)).aspect;
                                        // 8.71.0: a new prompt gets a new seed, so the old cached photo is replaced.
                                        await upsertImgRequest(fp.id, fp.content, _curAspect, true, false, _snd, {
                                            sourceApp: "lustron",
                                            skipLocation: true,
                                            nameAliases: lustronBuildNameAliasMap(fresh, _st)
                                        });
                                    } catch (e) { api.v1.error("[Lustron] could not update the photo prompt", e); }
                                }
                                if (pollKeys.length && fp.content && typeof fp.content === "object") {
                                    for (const k of pollKeys) {
                                        const nv = (pollDraft[k] || "").trim();
                                        if (!nv) continue;
                                        const e = fp.content[k];
                                        fp.content[k] = Array.isArray(e) ? [nv, ...e.slice(1)] : nv;
                                    }
                                }
                                await saveLustronData(fresh);
                            }
                            handle?.close();
                            if (_currentScreen === "lustron") await renderLustronWindow();
                        }
                    })
                ]
            })
        ]
    });
}

// 8.51.0: write a post yourself, on any account (Edit mode).
async function openLustronWritePostModal(creatorId: string): Promise<void> {
    const st = await getChatState();
    const realName = (st.contacts.find(c => c.lorebookId === creatorId)?.displayName || "").trim() || await resolveDisplayName(creatorId);
    let text = "", tags = "", kind: "image" | "story" = "image", spice = "3";
    let handle: any = null;
    const open = async () => {
        handle = await navModalOpen({
            title: `Write a post as ${realName}`, size: "small",
            content: [
                api.v1.ui.part.row({ style: { gap: "6px", margin: "0 0 6px" }, content: [
                    api.v1.ui.part.button({ text: (kind === "image" ? "\u2713 " : "") + "Photo", style: { flex: "1" }, callback: async () => { kind = "image"; try { await handle?.close(); } catch {} await open(); } }),
                    api.v1.ui.part.button({ text: (kind === "story" ? "\u2713 " : "") + "Story", style: { flex: "1" }, callback: async () => { kind = "story"; try { await handle?.close(); } catch {} await open(); } })
                ] }),
                api.v1.ui.part.text({ text: kind === "image" ? "Caption" : "Story text", style: { fontSize: "0.75em", opacity: "0.7", margin: "4px 0 2px" } }),
                api.v1.ui.part.multilineTextInput({ initialValue: text, onChange: (v: string) => { text = v; }, style: { width: "100%", minHeight: kind === "image" ? "70px" : "160px", resize: "none", margin: "0" } }),
                ...(kind === "image" ? [
                    api.v1.ui.part.text({ text: `What the photo shows, as image tags (${realName} is added automatically)`, style: { fontSize: "0.75em", opacity: "0.7", margin: "8px 0 2px" } }),
                    api.v1.ui.part.multilineTextInput({ initialValue: tags, placeholder: "bedroom, mirror selfie, oversized hoodie, smile", onChange: (v: string) => { tags = v; }, style: { width: "100%", minHeight: "60px", resize: "none", margin: "0" } })
                ] : []),
                api.v1.ui.part.text({ text: "Openness 1 to 10 (sets its price)", style: { fontSize: "0.75em", opacity: "0.7", margin: "8px 0 2px" } }),
                api.v1.ui.part.textInput({ initialValue: spice, onChange: (v: string) => { spice = v; }, style: { width: "80px", margin: "0", padding: "6px 8px", textAlign: "center" } }),
                api.v1.ui.part.button({ text: "Post", style: { width: "100%", padding: "8px", margin: "12px 0 0", fontWeight: "bold" }, callback: noDoubleTap(async () => {
                    if (!text.trim() && !(kind === "image" && tags.trim())) { api.v1.ui.toast("Write something first.", { type: "warning" }); return; }
                    const sp = lustronClampSpiciness(parseInt(spice, 10) || 3);
                    const fresh = await getLustronData();
                    const fc = fresh.creators[creatorId];
                    if (!fc) { handle?.close(); return; }
                    const post: LustronPost = {
                        id: lustronNewPostId(), type: kind, text: text.trim(),
                        // 8.90.0: tags already written in brackets are used as they are, not wrapped twice.
                        content: kind === "image" ? (/[\u2997\u27ec]/.test(tags) ? tags.trim() : `\u2997${tags.trim() || "selfie"}\u2998\n\u27ec\u27e8${realName}\u27e9\u27ed`) : text.trim(),
                        aspect: kind === "image" ? "v" : undefined, spiciness: sp, views: api.v1.random.int(1, 30), viewed: false,
                        price: lustronPostPrice(kind, sp), unlocked: true, timestamp: lustronNowTimestamp()
                    };
                    fc.posts = fc.posts || [];
                    fc.posts.push(post);
                    fc.lastUpdated = Date.now();
                    await saveLustronData(fresh);
                    handle?.close();
                    if (_currentScreen === "lustron") await renderLustronWindow();
                }) })
            ]
        });
    };
    await open();
}

async function lustronDeletePost(creatorId: string, postId: string): Promise<void> {
    const data = await getLustronData();
    const creator = data.creators[creatorId];
    if (!creator) return;
    creator.posts = (creator.posts || []).filter(p => p.id !== postId);
    await saveLustronData(data);
    const storage = await getImageRequestsByCategory();
    let dirty = false;
    if (storage.lustron?.[postId]) {
        delete storage.lustron[postId];
        dirty = true;
    }
    if (_imageRequestCategoryIndex[postId] === "lustron") delete _imageRequestCategoryIndex[postId];
    if (dirty) await saveImageRequestsByCategory(storage);
}

