// ── Lustron: content settings & polls ───────────────────────────────────────
async function openLustronContentModal(): Promise<void> {
    let handle: any = null;
    const open = async (): Promise<void> => {
        const mix = await getLustronMix();
        let direction = await getLustronDirection();
        const cid = _lustronActiveCreatorId;
        const data = await getLustronData();
        const creator = cid ? data.creators[cid] : null;
        let creatorDir = creator ? String((creator as any).direction || "") : "";
        const editOn = await getSocialEditMode();
        let cName = creator ? String(creator.name || "") : "";
        let cDesc = creator ? String(creator.description || "") : "";
        // 8.51.0: the profile's generated tags, editable in Edit mode.
        let cFetishes = creator ? (creator.fetishes || []).join(", ") : "";
        let cTiers = creator ? (creator.tiers || []).join(", ") : "";
        let cSpice = creator ? String(creator.spiciness ?? 3) : "3";
        // 8.90.0: one save, used by Save, by Write a post (which used to throw
        // away what you had typed) and when the last kind of post is unticked.
        const _saveContentDrafts = async () => {
                const c = await getAppCache();
                (c as any).lustron_direction = direction.trim().slice(0, 600);
                await saveAppCache(c);
                if (cid) {
                    const fresh = await getLustronData();
                    const fc: any = fresh.creators[cid];
                    if (fc) {
                        fc.direction = creatorDir.trim().slice(0, 600);
                        if (editOn) {
                            if (cName.trim()) fc.name = cName.trim();
                            fc.description = cDesc.trim();
                            const _list = (t: string) => t.split(",").map(x => x.trim()).filter(Boolean).slice(0, 30);
                            fc.fetishes = _list(cFetishes);
                            fc.tiers = _list(cTiers);
                            const _sp = parseInt(cSpice, 10);
                            if (isFinite(_sp)) fc.spiciness = lustronClampSpiciness(_sp);
                        }
                        await saveLustronData(fresh);
                    }
                }
        };
        const setMix = async (k: keyof LustronMix, v: boolean) => {
            const c = await getAppCache();
            const cur = await getLustronMix();
            cur[k] = v;
            if (!cur.image && !cur.story && !cur.poll) {
                api.v1.ui.toast("Keep at least one kind of post.", { type: "warning" });
                // Redraw so the box you unticked shows ticked again.
                await _saveContentDrafts();
                try { await handle?.close(); } catch {}
                await open();
                return;
            }
            (c as any).lustron_mix = cur;
            await saveAppCache(c);
        };
        const content: UIPart[] = [
            api.v1.ui.part.text({ text: "Kinds of post (all accounts)", style: { fontSize: "0.8em", fontWeight: "bold", margin: "0 0 4px" } }),
            api.v1.ui.part.checkboxInput({ label: "Photos", initialValue: mix.image, onChange: (v: boolean) => { void setMix("image", v); } }),
            api.v1.ui.part.checkboxInput({ label: "Stories", initialValue: mix.story, onChange: (v: boolean) => { void setMix("story", v); } }),
            api.v1.ui.part.checkboxInput({ label: "Polls", initialValue: mix.poll, onChange: (v: boolean) => { void setMix("poll", v); } }),
            api.v1.ui.part.text({ text: "What everyone posts about", style: { fontSize: "0.8em", fontWeight: "bold", margin: "10px 0 2px" } }),
            api.v1.ui.part.multilineTextInput({
                initialValue: direction, placeholder: "e.g. cosplay, gym selfies, behind the scenes, more teasing than explicit",
                onChange: (v: string) => { direction = v; },
                style: { width: "100%", minHeight: "70px", resize: "none", margin: "0" }
            })
        ];
        // 8.56.0: free access.
        const _freeAll = await lustronFreeForAll();
        content.push(api.v1.ui.part.text({ text: "Free access", style: { fontSize: "0.8em", fontWeight: "bold", margin: "10px 0 2px" } }));
        content.push(api.v1.ui.part.checkboxInput({ label: "I see every account's posts for free (I run them)", initialValue: _freeAll, onChange: (v: boolean) => {
            void (async () => { const c = await getAppCache(); (c as any).lustron_free_all = v; await saveAppCache(c); })();
        } }));
        if (creator) content.push(api.v1.ui.part.checkboxInput({ label: `Free for ${creator.name || "this account"} only`, initialValue: creator.freeAccess === true, onChange: (v: boolean) => {
            void (async () => { const f = await getLustronData(); const fc = f.creators[cid as string]; if (fc) { fc.freeAccess = v; await saveLustronData(f); } })();
        } }));
        content.push(api.v1.ui.part.text({ text: "Stories open by themselves; photos open with one free tap.", style: { fontSize: "0.72em", opacity: "0.6", margin: "0 0 2px" } }));
        if (creator) {
            content.push(api.v1.ui.part.text({ text: `Just for ${creator.name || "this account"}`, style: { fontSize: "0.8em", fontWeight: "bold", margin: "10px 0 2px" } }));
            content.push(api.v1.ui.part.multilineTextInput({
                initialValue: creatorDir, placeholder: "e.g. only outdoor shoots; always with her dog",
                onChange: (v: string) => { creatorDir = v; },
                style: { width: "100%", minHeight: "60px", resize: "none", margin: "0" }
            }));
            if (editOn) {
                content.push(api.v1.ui.part.text({ text: "Account name", style: { fontSize: "0.75em", opacity: "0.7", margin: "8px 0 2px" } }));
                content.push(api.v1.ui.part.textInput({ initialValue: cName, onChange: (v: string) => { cName = v; }, style: { width: "100%", margin: "0", padding: "6px 8px" } }));
                content.push(api.v1.ui.part.text({ text: "Account description", style: { fontSize: "0.75em", opacity: "0.7", margin: "8px 0 2px" } }));
                content.push(api.v1.ui.part.multilineTextInput({ initialValue: cDesc, onChange: (v: string) => { cDesc = v; }, style: { width: "100%", minHeight: "70px", resize: "none", margin: "0" } }));
                content.push(api.v1.ui.part.text({ text: "Content tags (comma separated): what their posts can show", style: { fontSize: "0.75em", opacity: "0.7", margin: "8px 0 2px" } }));
                content.push(api.v1.ui.part.multilineTextInput({ initialValue: cFetishes, onChange: (v: string) => { cFetishes = v; }, style: { width: "100%", minHeight: "50px", resize: "none", margin: "0" } }));
                content.push(api.v1.ui.part.text({ text: "Subscription tiers (comma separated)", style: { fontSize: "0.75em", opacity: "0.7", margin: "8px 0 2px" } }));
                content.push(api.v1.ui.part.textInput({ initialValue: cTiers, onChange: (v: string) => { cTiers = v; }, style: { width: "100%", margin: "0", padding: "6px 8px" } }));
                content.push(api.v1.ui.part.text({ text: "Openness, 1 (tame) to 10 (explicit): where their posts start", style: { fontSize: "0.75em", opacity: "0.7", margin: "8px 0 2px" } }));
                content.push(api.v1.ui.part.textInput({ initialValue: cSpice, onChange: (v: string) => { cSpice = v; }, style: { width: "80px", margin: "0", padding: "6px 8px", textAlign: "center" } }));
                content.push(api.v1.ui.part.button({ text: "\u270e Write a post on this account", style: { width: "100%", margin: "10px 0 0" }, callback: async () => {
                    await _saveContentDrafts();
                    try { await handle?.close(); } catch {}
                    await openLustronWritePostModal(cid as string);
                } }));
            }
        }
        content.push(api.v1.ui.part.button({
            text: "Save", style: { width: "100%", padding: "8px", margin: "12px 0 0", fontWeight: "bold" },
            callback: async () => {
                await _saveContentDrafts();
                handle?.close();
                if (_currentScreen === "lustron") await renderLustronWindow();
            }
        }));
        handle = await navModalOpen({ title: "Lustron content", size: "small", content });
    };
    await open();
}

function lustronSelectPostType(posts: LustronPost[]): LustronPostType {
    const last = posts.length > 0 ? posts[posts.length - 1] : null;
    if (last?.type === "poll") return "image";
    const sincePoll = lustronCountPostsSinceLastPoll(posts);
    const pollChance = Math.min(100, sincePoll * 20);
    if (api.v1.random.int(1, 100) <= pollChance) return "poll";
    if (last && last.type !== "story" && api.v1.random.int(1, 100) <= 30) return "story";
    return "image";
}

function lustronCountLowSpicinessStreak(posts: LustronPost[], threshold: number): number {
    let n = 0;
    for (let i = posts.length - 1; i >= 0; i--) {
        const p = posts[i];
        if (p.type === "poll") continue;
        if (lustronEffectivePostSpiciness(p) < threshold) n++;
        else break;
    }
    return n;
}

function lustronCalcNextSpiciness(creator: LustronCreator, posts: LustronPost[], postType: LustronPostType): number {
    const postSpiciness = (p: LustronPost | undefined): number =>
        p ? lustronEffectivePostSpiciness(p) : lustronClampSpiciness(creator.spiciness ?? 3);
    if (postType === "poll") {
        const last = posts[posts.length - 1];
        return last ? postSpiciness(last) : lustronClampSpiciness(creator.spiciness ?? 3);
    }
    // 8.71.0: the last post is pulled halfway toward the account's Openness,
    // so editing Openness still matters after the first post.
    const _open = lustronClampSpiciness(creator.spiciness ?? 3);
    const base = posts.length === 0
        ? _open
        : lustronClampSpiciness(Math.round((postSpiciness(posts[posts.length - 1]) + _open) / 2));
    const income = Math.max(0, Math.trunc(creator.income || 0));
    let maxRoll = 6 + Math.floor(income / 1000);
    let minRoll = 1;
    const below7 = lustronCountLowSpicinessStreak(posts, 7);
    const below9 = lustronCountLowSpicinessStreak(posts, 9);
    if (below7 > 3) minRoll += below7 - 3;
    if (below9 > 5) minRoll += below9 - 5;
    maxRoll = Math.max(minRoll, maxRoll);
    const roll = api.v1.random.int(minRoll, maxRoll);
    // 8.71.0: a low streak always breaks upward (it could roll downward to 1).
    const dir = (below7 > 3 || below9 > 5) ? 1 : (api.v1.random.int(0, 1) === 0 ? -1 : 1);
    return lustronClampSpiciness(base + dir * roll);
}

function lustronPollIsOpen(post: LustronPost): boolean {
    if (post.type !== "poll" || !post.content || typeof post.content !== "object") return false;
    const keys = Object.keys(post.content).filter(k => k !== "type" && /^\d+$/.test(k));
    if (!keys.length) return false;
    return keys.some(k => {
        const entry = post.content[k];
        if (!Array.isArray(entry) || entry.length < 2) return true;
        const votes = Number(entry[1]);
        return !Number.isFinite(votes) || votes <= 0;
    });
}


function lustronDistributePollVotes(optionCount: number, playerIdx: number): number[] {
    const votes = new Array(optionCount).fill(1);
    let pool = 100 - optionCount;
    const otherIdx: number[] = [];
    for (let i = 0; i < optionCount; i++) if (i !== playerIdx) otherIdx.push(i);
    while (pool > 0) {
        const pickFrom = [playerIdx, ...otherIdx];
        const pick = pickFrom[api.v1.random.int(0, pickFrom.length - 1)];
        votes[pick]++;
        pool--;
    }
    let maxOther = otherIdx.length ? Math.max(...otherIdx.map(i => votes[i])) : 0;
    while (votes[playerIdx] <= maxOther) {
        const donor = otherIdx.filter(i => votes[i] > 1).sort((a, b) => votes[b] - votes[a])[0];   // 8.71.0: the leading rival gives first
        if (donor === undefined) break;
        votes[donor]--;
        votes[playerIdx]++;
        maxOther = Math.max(...otherIdx.map(i => votes[i]));
    }
    if (votes[playerIdx] - maxOther < 1 && otherIdx.length) {
        const donor = otherIdx.filter(i => votes[i] > 1).sort((a, b) => votes[b] - votes[a])[0];   // 8.71.0: the leading rival gives first
        if (donor !== undefined) {
            votes[donor]--;
            votes[playerIdx]++;
        }
    }
    return votes;
}

async function lustronApplyPollWinner(
    creator: LustronCreator,
    post: LustronPost,
    winnerLabel: string,
    data: LustronData,
    chatState: ChatStorage,
    authorId: string
): Promise<void> {
    const kind = (post.content?.type || "fetish") as LustronPollKind;
    const label = (winnerLabel || "").trim();
    if (!label) return;
    if (kind === "fetish") {
        creator.fetish = creator.fetish || [];
        if (!creator.fetish.includes(label)) creator.fetish.push(label);
    } else if (kind === "trivia") {
        creator.trivia = creator.trivia || [];
        if (!creator.trivia.includes(label)) creator.trivia.push(label);
    } else if (kind === "collab") {
        creator.collab = creator.collab || [];
        const adultSources = await loadAdultCheckSources();
        const allEntries = await api.v1.lorebook.entries();
        const loreKeysById = buildLoreKeysByIdFromEntries(allEntries);
        let peerId = lustronResolveCollabPeerId(label, data, chatState, loreKeysById);
        if (!peerId) {
            // 8.65.0: a contact who is not on Lustron is still that person. They
            // used to fall through to "unnamed male/female", losing who they were.
            const _cs = chatState.contacts.filter(c => !c.isGroup && c.lorebookId !== authorId && !isDeletedContact(chatState, c.lorebookId));
            const { bracketName, labelWithoutBrackets } = lustronExtractBracketName(label);
            const _plain = labelWithoutBrackets || label;
            const _cands = [bracketName, _plain, _plain.split(/\s+/)[0]].filter(Boolean);
            for (const cand of _cands) {
                const hit = lustronResolveContactByName(cand, _cs, loreKeysById);
                if (hit?.lorebookId) { peerId = hit.lorebookId; break; }
            }
        }
        // 9.1.11: collab partners on Lustron must have a known age of 18+.
        if (peerId && !isContactKnownAdultSync(peerId, adultSources)) {
            peerId = "";
        }
        if (!peerId) {
            const gender = await getContactNormalizedGender(authorId);
            peerId = lustronPickUnnamedCollab(gender);
        }
        if (!creator.collab.includes(peerId)) creator.collab.push(peerId);
    }
}

async function lustronCastPollVote(creatorId: string, postId: string, optionKey: string): Promise<void> {
    const data = await getLustronData();
    const creator = data.creators[creatorId];
    if (!creator) return;
    const post = (creator.posts || []).find(p => p.id === postId);
    if (!post || post.type !== "poll" || !lustronPollIsOpen(post)) return;
    const keys = Object.keys(post.content).filter(k => k !== "type" && /^\d+$/.test(k)).sort((a, b) => Number(a) - Number(b));
    const playerIdx = keys.indexOf(optionKey);
    if (playerIdx < 0) return;
    const voteSplit = lustronDistributePollVotes(keys.length, playerIdx);
    keys.forEach((k, i) => {
        const entry = post.content[k];
        const label = Array.isArray(entry) ? entry[0] : String(entry);
        post.content[k] = [label, voteSplit[i]];
    });
    const winnerEntry = post.content[optionKey];
    const winnerLabel = Array.isArray(winnerEntry) ? winnerEntry[0] : String(winnerEntry);
    const chatState = await getChatState();
    await lustronApplyPollWinner(creator, post, winnerLabel, data, chatState, creatorId);
    await saveLustronData(data);
}

