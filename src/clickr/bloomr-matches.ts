// ── Clickr: Bloomr matches ──────────────────────────────────────────────────

function _normalizeBloomrSexCode(raw: any, fallback: number): number {
    const g = parseGenderToken(raw);
    return g === "female" ? 0 : g === "male" ? 1 : fallback;
}

function _bloomrSexCodeToWord(sexCode: number): string {
    return sexCode === 0 ? "female" : sexCode === 2 ? "person" : "male";
}

function _bloomrSexCodeToSymbol(sexCode: number): string {
    return sexCode === 0 ? "♀️" : "♂️";
}

function _normalizeBloomrMatches(raw: any): Array<[string, number | null, number]> {
    if (!Array.isArray(raw)) return [];
    const out: Array<[string, number | null, number]> = [];
    for (const row of raw) {
        if (!Array.isArray(row) || row.length < 3) continue;
        const name = String(row[0] || "").trim();
        if (!name) continue;
        let ageVal: number | null = null;
        if (row[1] !== null && row[1] !== undefined && String(row[1]).trim() !== "") {
            const parsedAge = parseAdultAgeInput(row[1]);
            if (!parsedAge.valid || parsedAge.empty) continue;
            ageVal = parsedAge.age;
        }
        const sex = Number(row[2]) === 0 ? 0 : Number(row[2]) === 2 ? 2 : 1;
        out.push([name, ageVal, sex]);
    }
    return out;
}

// 9.1.6: age is getContactKnownAge, after the caller's isContactKnownAdult check.
function _bloomrProfileToMatchTuple(
    profile: any,
    displayNameFallback: string,
    age: number | null,
    allowNoAge: boolean = false
): [string, number | null, number] | null {
    const name = String(profile?.name || displayNameFallback || "").trim();
    if (!name) return null;
    if (age === null) {
        if (!allowNoAge) return null;
        return [name, null, _normalizeBloomrSexCode(profile?.sex, 2)];
    }
    const parsedAge = parseAdultAgeInput(age);
    if (!parsedAge.valid || parsedAge.empty) {
        if (!allowNoAge) return null;
        return [name, null, _normalizeBloomrSexCode(profile?.sex, 2)];
    }
    return [name, parsedAge.age, _normalizeBloomrSexCode(profile?.sex, 2)];
}

async function _listClickrBloomrProfileTargets(): Promise<Array<{ lorebookId: string; displayName: string }>> {
    const state = await getChatState();
    const bloomrData = await getBloomrData();
    const contactsById = new Map<string, ChatContact>();
    for (const c of (state.contacts || [])) contactsById.set(c.lorebookId, c);
    const allEntries = await getLorebookEntriesBrief();
    const entryNameById = new Map<string, string>();
    for (const e of allEntries) entryNameById.set(e.id, String(e.displayName || e.id || "").trim());
    const adultSources: AdultCheckSources = { sheets: (await getCharacterSheets()) || {}, entries: allEntries || [] };
    const adultIds = new Set<string>();
    for (const id of Object.keys(bloomrData)) if (await isContactKnownAdult(id, adultSources)) adultIds.add(id);
    return Object.keys(bloomrData)
        .filter(id => {
            if (!id) return false;
            if (id === state.currentPersonaId || id === PROTAGONIST_ID) return false;
            if (!adultIds.has(id)) return false;
            const profile = bloomrData[id];
            return profile && typeof profile === "object";
        })
        .map(id => {
            const fromContact = contactsById.get(id);
            const displayName = String(fromContact?.displayName || entryNameById.get(id) || id).trim() || id;
            return { lorebookId: id, displayName };
        })
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

function parseBloomrMatchesList(raw: string, defaultSexCode: number): Array<[string, number, number]> {
    const lines = stripReasoningArtifacts(String(raw || ""))
        .split(/\r?\n/)
        .map(s => s.trim().replace(/^[-*•\d.)\s]+/, ""))
        .filter(Boolean);

    const out: Array<[string, number, number]> = [];
    const seen = new Set<string>();
    for (const line of lines) {
        // 8.71.0: tolerate **bold** and trailing punctuation.
        const m = line.replace(/\*\*/g, "").replace(/[\s.\-\u2013\u2014]+$/, "").match(/^(.+?),\s*(\d+)\s*\(([^)]+)\)/i);
        if (!m) continue;
        const name = m[1].trim().replace(/^"|"$/g, "");
        const _parsedMatchAge = parseAdultAgeInput(m[2]);
        if (!name || !_parsedMatchAge.valid || _parsedMatchAge.empty) continue;
        const age = _parsedMatchAge.age;
        const sexCode = _normalizeBloomrSexCode(m[3], defaultSexCode);
        const key = `${name.toLowerCase()}|${age}|${sexCode}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push([name, age, sexCode]);
        if (out.length >= 7) break;
    }
    return out;
}

async function generateBloomrMatchesForProfile(lorebookId: string): Promise<number> {
    const bloomrData = await getBloomrData();
    const profile = bloomrData[lorebookId];
    if (!profile || typeof profile !== "object") {
        throw new Error("Bloomr profile not found.");
    }

    const allEntries = await loreEntriesForContext();
    const entry = allEntries.find(e => e.id === lorebookId);
    if (!entry) throw new Error("Lorebook entry not found.");

    const ownerName = entry.displayName || profile.name || lorebookId;
    const ownerSex = String(profile.sex || "").trim().toLowerCase();
    const defaultSexCode = ownerSex === "male" ? 0 : ownerSex === "female" ? 1 : api.v1.random.int(0, 1);

    const profileBlock = JSON.stringify({
        name: profile.name || ownerName,
        age: await getContactKnownAge(lorebookId),
        sex: profile.sex,
        location: profile.location,
        interests: profile.interests,
        bio: profile.bio,
        popularity: profile.popularity,
        spiciness: profile.spiciness
    }, null, 2);

    const sys = [
        `--- Character: ${ownerName} ---\n${entry.text || ""}`,
        `[ Bloomr Profile ]\n${profileBlock}`
    ].join("\n\n");
    const user = await getLlmInstructionText("clickr_bloomr_matches");

    const genParams = await getEffectiveGenParams();
    const response = await routedGenerate([{ role: "system", content: sys }, { role: "user", content: user }], { ...genParams, max_tokens: 420 });
    const rawText = String(response?.choices?.[0]?.text || "").trim();
    await appendOutputTokenUsage(rawText, genParams.model, "Clickr");

    const matches = parseBloomrMatchesList(rawText, defaultSexCode);
    if (matches.length === 0) {
        throw new Error("No valid matches parsed.");
    }

    bloomrData[lorebookId] = { ...(profile as any), matches };
    await saveBloomrData(bloomrData);
    return matches.length;
}

async function generateScrollrDatePostFromBloomrMatch(
    lorebookId: string,
    match: [string, number | null, number],
    partnerLorebookId?: string
): Promise<boolean> {
    if (_isGeneratingScrollr) {
        api.v1.ui.toast("Wait until current generation is finished.", { type: "info" });
        return false;
    }
    if (!canActInTimeHold(lorebookId) || (partnerLorebookId && !canActInTimeHold(partnerLorebookId))) {
        api.v1.ui.toast("Time is stopped. Cannot generate a date post right now.", { type: "info" });
        return false;
    }

    _isGeneratingScrollr = true;
    _isGeneratingScrollrPost = true;
    if (_currentScreen === "scrollr") await renderScrollrWindow();
    try {
        const bloomrData = await getBloomrData();
        const profile = bloomrData[lorebookId];
        if (!profile || typeof profile !== "object") {
            api.v1.ui.toast("Bloomr profile not found.", { type: "warning" });
            return false;
        }

        const allEntries = await getLorebookEntriesBrief();
        const entry = allEntries.find(e => e.id === lorebookId);
        if (!entry) {
            api.v1.ui.toast("Lorebook entry not found.", { type: "warning" });
            return false;
        }

        const authorName = entry.displayName || profile.name || lorebookId;
        const partnerAgePart = typeof match[1] === "number" && Number.isFinite(match[1]) && match[1] > 0 ? `, ${match[1]}` : "";
        const partnerData = `${match[0]}${partnerAgePart} (${_bloomrSexCodeToWord(match[2])})`;
        const spicy = Math.max(1, Math.min(5, Math.trunc(Number((profile as any).spiciness) || 1)));
        const spicyChance = Math.max(0, Math.min(100, Math.round(Math.pow(spicy + 5, 2) - 20)));
        const spicyEnable = (await getConfigValue("enable_adult_content")) === true && api.v1.random.int(1, 100) <= spicyChance;

        const imageGenInstr = (await getLlmInstructionText("image_gen_prompt")) || "";
        const bloomrProfileBlock = await buildBloomrProfileContextBlock({
            lorebookId,
            displayName: authorName,
            inContacts: true
        } as ChatContact);

        const partnerContextBlocks: string[] = [];
        const partnerId = String(partnerLorebookId || "").trim();
        if (partnerId && partnerId !== lorebookId) {
            const partnerEntry = allEntries.find(e => e.id === partnerId);
            const partnerProfile = bloomrData[partnerId];
            const partnerName = String(partnerEntry?.displayName || partnerProfile?.name || match[0] || partnerId).trim();
            if (partnerEntry?.text) {
                partnerContextBlocks.push(`--- Character: ${partnerName} ---\n${partnerEntry.text}`);
            }
            const partnerBloomrBlock = await buildBloomrProfileContextBlock({
                lorebookId: partnerId,
                displayName: partnerName,
                inContacts: true,
                isGroup: false
            } as ChatContact);
            if (partnerBloomrBlock) partnerContextBlocks.push(partnerBloomrBlock);
        }

        let relationshipBlock = "";
        if (partnerId && partnerId !== lorebookId) {
            const allRelationships = await getRelationships();
            const relationshipLines = await buildRelationshipContextLines([lorebookId, partnerId], allRelationships);
            if (relationshipLines.length > 0) relationshipBlock = relationshipLines.join("\n");
        }

        const instruction = await getLlmInstructionText("clickr_scrollr_date_post", undefined, {
            CONTACT_NAME: authorName,
            PARTNER_INFO: partnerData,
            NSFW_FETISH_NOTE: spicyEnable && api.v1.random.int(0, 1) ? "Consider character's fetishes. " : "",
            NSFW_LABEL: spicyEnable ? " NSFW." : "",
            DRAMA_NOTE: api.v1.random.int(0, 3) ? "" : " Add some drama.",
            NSFW_IMAGE_NOTE: spicyEnable ? "It shall be sexual: either shameless and inappropriate or obscene and explicit. " : ""
        });

        const systemPrompt = [
            `--- Character: ${authorName} ---\n${entry.text || ""}`,
            imageGenInstr,
            bloomrProfileBlock,
            ...partnerContextBlocks,
            relationshipBlock
        ].filter(Boolean).join("\n\n");
        const userPrompt = `${instruction}\n\nPost:`;

        const prompt = [
            "════════════════════════════════════════════════════════════",
            "[1] role: system",
            "────────────────────────────────────────────────────────────",
            systemPrompt,
            "",
            "════════════════════════════════════════════════════════════",
            "[2] role: user",
            "────────────────────────────────────────────────────────────",
            userPrompt
        ].join("\n");


        const genParams = await getEffectiveGenParams();
        let replyText = "";
        for (let attempt = 1; attempt <= 2; attempt++) {
            const response = await routedGenerate([
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt }
            ], { ...genParams, max_tokens: 520 });
            replyText = cleanScrollrText(String(response?.choices?.[0]?.text || ""), genParams.model);
            await appendOutputTokenUsage(replyText, genParams.model, "Scrollr");
            const hasPrompt = /[\u2997\u27ec]/.test(replyText);
            if (replyText && hasPrompt) {
                replyText = reassembleScrollrPostWithPrompt(replyText);
                break;
            }
            replyText = "";
        }

        if (!replyText) {
            api.v1.ui.toast("Failed to generate a valid date post with image.", { type: "warning" });
            return false;
        }

        const aiState = await getChatState();
        const aiTime = aiState.virtualClock.enabled ? formatClockTime(aiState.virtualClock) : undefined;
        const sState = await getScrollrState();
        const newPost: ScrollrPost = {
            id: api.v1.uuid(),
            authorId: lorebookId,
            text: replyText,
            timestamp: Date.now(),
            displayTime: aiTime,
            comments: [],
            visibility: "public"
        };
        sState.posts.push(newPost);
        await saveScrollrState(sState);

        const promptBlock = extractFullPromptBlock(replyText)?.full || "";
        if (promptBlock) {
            const senderForImg = aiState.contacts.find(c => c.lorebookId === lorebookId) || null;
            await upsertImgRequest(newPost.id, promptBlock, 'H', true, false, senderForImg, { sourceApp: "scrollr" });
        }

        api.v1.ui.toast("Scrollr date post generated.", { type: "success" });
        return true;
    } catch (err) {
        api.v1.error("generateScrollrDatePostFromBloomrMatch error:", err);
        api.v1.ui.toast("Failed to generate Scrollr date post.", { type: "error" });
        return false;
    } finally {
        _isGeneratingScrollr = false;
        _isGeneratingScrollrPost = false;
        if (_currentScreen === "scrollr") await renderScrollrWindow();
    }
}


