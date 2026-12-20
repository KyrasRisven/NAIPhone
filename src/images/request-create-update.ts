// ── Images: request create & update ─────────────────────────────────────────
// 9.1.11: photos whose prompt is in the story pass now, with the start time. The time is a
// limit, so a reply that fails there does not hold its photo for always.
const _photoPromptsInWork = new Map<string, number>();
function photoPromptIsInWork(imageId: string): boolean {
    const since = _photoPromptsInWork.get(imageId);
    return since !== undefined && Date.now() - since < 120000;
}

async function upsertImgRequest(
    msgId: string,
    rawPrompt: string,     // raw text from the message (new or legacy format)
    aspect: 'V'|'S'|'H',
    forceNewSeed: boolean,
    updateAspectOnly: boolean = false,
    senderContact?: ChatContact | null,  // full sender contact record (for fullName, appendLoreTraits, imageNegativeTags)
    options?: {
        cfgRescale?: number;
        // Where the request is stored and counted. Not the app id for Hook A/D (see hookAppId).
        sourceApp?: ImageRequestCategory;
        fallbackCharName?: string;
        preciseReferenceContactIds?: string[];
        skipLocation?: boolean;
        skipLiveVisualTags?: boolean;
        // 9.1.6: the real app id for Hook A/D checks. An external app's photos are stored under
        // "various", and that id turned off each app's own Hook A/D switch.
        hookAppId?: string;
        // 9.1.6: the Messenger chat the photo is for, so its own place (local context, a scene
        // card set by hand) is kept.
        chatContactId?: string;
        // 9.1.6: a place the caller already looked up (Camera, snapshots). null means none.
        resolvedLocation?: ResolvedEffectiveLocation | null;
        // 9.1.11: the prompt before the player's Adjust Photo tags (see chatPhotoBasePrompt).
        sourcePrompt?: string;
        // 9.1.12: optional alias -> lorebookId map (e.g. Lustron creator pseudonyms).
        nameAliases?: Record<string, string>;
    }
): Promise<Record<string, any>> {
    const prefs = await getPrefs();
    const asText = (v: any): string => typeof v === "string" ? v : "";
    const globalNegative = asText(prefs.imageNegativeTags);
    const qualityPfx     = asText(prefs.imageQualityTags).trim();
    // A contact's own style supersedes the global one entirely, rather than
    // being appended to it — two style prompts fight, they do not blend.
    const _ctcStyle      = asText(senderContact?.styleOverride).trim();
    // Resolved after the prompt is parsed — see _stylePfx below, which is what
    // the generation actually uses.
    const stylePfx       = _ctcStyle || asText(prefs.imageStyleTags).trim();
    const dims           = aspectToDimensions(aspect);
    const requests       = await getImageRequests() || {};
    const existing       = requests[msgId] || {};
    const reqCategory    = options?.sourceApp || _imageRequestCategoryIndex[msgId] || "messenger";
    const effectiveAppId = msgId.startsWith("cam_") ? "camera" : (options?.hookAppId || existing.hookAppId || reqCategory);
    // 9.1.6: a retry or a new aspect for the same photo keeps the choices made the first time.
    const chatContactId: string = options?.chatContactId || (typeof existing.chatContactId === "string" ? existing.chatContactId : "");
    const _skipLocationKept = options?.skipLocation !== undefined ? options.skipLocation === true : existing.noLocation === true;
    const _skipLiveTagsKept = options?.skipLiveVisualTags !== undefined ? options.skipLiveVisualTags === true : existing.noLiveVisualTags === true;
    // 9.1.12: "photo:old" = an older photo from a character's camera roll (chat-photo-two-step.ts). It gets
    // none of the "now" state: place, outfit, conditions, live app tags, hex look, or the "just them" rule.
    // Only the prompt carries it, so the saved request keeps the flags above without it.
    const _oldPhoto = !msgId.startsWith("cam_") && hasOldPhotoTag(rawPrompt);
    if (_oldPhoto) rawPrompt = stripOldPhotoTag(rawPrompt);
    const skipLocation = _skipLocationKept || _oldPhoto;
    const skipLiveVisualTags = _skipLiveTagsKept || _oldPhoto;

    if (reqCategory === "messenger") {
        lastUsedAspect = aspect;
    }

    if (updateAspectOnly) {
        const nextReq = {
            ...existing,
            width: dims.width,
            height: dims.height,
            // Keep currently visible thumbnail size stable after aspect-toggle click.
            // New size should apply only when user starts generation/retry.
            previewAspectLocked: existing.previewAspectLocked,
            // 9.1.11: the player's shape wins over the "aspect:" line of the message.
            aspectChosen: true
        };
        delete nextReq.aspect;
        requests[msgId] = nextReq;
        _imageRequestCategoryIndex[msgId] = options?.sourceApp || _imageRequestCategoryIndex[msgId] || "messenger";
        _imageRequestCategoryIndexReady = true;
        await saveImageRequests( requests);
        return requests[msgId];
    }

    const _importMetaStrip = extractAndStripImportMetaLines(rawPrompt);
    // Precedence, narrowest first: a style declared in THIS prompt, then the
    // contact's own override, then the global setting. A declared style is a
    // per-generation instruction and outranks both.
    const _declaredStyle   = asText(_importMetaStrip.importStyle).trim();
    const _declaredQuality = asText(_importMetaStrip.importQuality).trim();
    const _declaredNeg     = asText(_importMetaStrip.importNegative).trim();
    const _stylePfx        = _declaredStyle   || stylePfx;
    const _qualityPfx      = _declaredQuality || qualityPfx;
    let _globalNegative  = _declaredNeg     || globalNegative;
    const rawPromptBody = _importMetaStrip.text || rawPrompt;
    const inlineImportSeed = _importMetaStrip.seed;
    // 9.1.11: kept only when flexyPrompt is not enough to make the prompt again.
    const _sourcePrompt = options?.sourcePrompt || (rawPromptBody !== rawPrompt ? rawPrompt : "");

    const senderFullName = asText(senderContact?.fullName).trim();
    const appendTraits   = senderContact ? senderContact.appendLoreTraits !== false : true;
    const senderNegative = asText(senderContact?.imageNegativeTags).trim();

    // Load all contacts once for per-character fullName/negative lookup
    const _allContactsRaw = (await getChatState()).contacts;
    const _allContacts = Array.isArray(_allContactsRaw) ? _allContactsRaw : [];
    const _loreEntriesRaw = await getLorebookEntriesBrief();
    const _loreEntries = Array.isArray(_loreEntriesRaw) ? _loreEntriesRaw : [];
    const _loreKeysById = buildLoreKeysByIdFromEntries(_loreEntries);

    // ── Parse new format ⦗⦘ / ⟬⟭ ────────────────────────────────────────────
    // ⦗ = U+2997  ⦘ = U+2998  ⟬ = U+27EC  ⟭ = U+27ED  ⟨ = U+27E8  ⟩ = U+27E9  ⦇ = U+2987  ⦈ = U+2988
    const isNewFormat = rawPromptBody.includes('\u2997');
    let promptForParse = isNewFormat
        ? normalizeRawImagePrompt(rawPromptBody, options?.fallbackCharName, {
            contacts: _allContacts,
            loreEntries: _loreEntries
        })
        : rawPromptBody.trim();
    // 8.51.0: the Camera Cast in every photo (the Camera already applied it).
    let _castAll: Record<string, CameraCastEntry> = {};
    try { if (isNewFormat && (msgId.startsWith("cam_") || await getCastEverywhere())) _castAll = await getCameraCast(); } catch {}
    if (Object.keys(_castAll).length) promptForParse = applyCameraCast(promptForParse, _castAll);   // applying twice changes nothing
    // 8.54.0: a character set to "just them" only ever sends photos of themselves.
    if (isNewFormat && senderContact && senderContact.soloPhotos === true && !msgId.startsWith("cam_") && !_oldPhoto
        && (!options?.sourceApp || options.sourceApp === "messenger")) {
        const _soloSt = await getChatState();
        const _soloAvoid = _soloSt.contacts.filter(c => !c.isGroup && c.lorebookId !== senderContact.lorebookId && !isDeletedContact(_soloSt, c.lorebookId)).map(c => c.displayName).filter(Boolean);
        promptForParse = soloImagePrompt(promptForParse, senderContact, _soloAvoid);
        _globalNegative = [_globalNegative, SOLO_NEGATIVE].filter(x => String(x || "").trim()).join(", ");
    }

    const _refStore = await getImageReferencesStore();
    const _refContactIds = collectPreciseReferenceContactIds(
        promptForParse, _allContacts, _loreKeysById, senderContact || null, options?.nameAliases
    );
    if (Array.isArray(options?.preciseReferenceContactIds)) {
        for (const _prId of options!.preciseReferenceContactIds!) {
            const _tid = typeof _prId === "string" ? _prId.trim() : "";
            if (_tid && _tid !== PROTAGONIST_ID && _tid !== SYSTEM_ID && !_refContactIds.includes(_tid)) {
                _refContactIds.push(_tid);
            }
        }
    }
    // 8.51.0: a hexed look. Their reference photo can be left out while hexed.
    const _hexLookCache = new Map<string, string[]>();
    const _hexLookFor = async (id: string | undefined): Promise<string[]> => {
        if (!id) return [];
        if (_hexLookCache.has(id)) return _hexLookCache.get(id) as string[];
        let t: string[] = [];
        try { t = hexLookTags(await getHex(id)); } catch {}
        _hexLookCache.set(id, t);
        return t;
    };
    for (let _ri = _refContactIds.length - 1; _ri >= 0; _ri--) {
        try {
            const _hh = await getHex(_refContactIds[_ri]);
            if (_hh.looksNoRef && hexLookTags(_hh).length) _refContactIds.splice(_ri, 1);
        } catch {}
    }
    const omitGlobalStyle = promptOmitsGlobalStyleTags(_refContactIds, _refStore);
    const prefix = [_qualityPfx, omitGlobalStyle ? "" : _stylePfx].filter(Boolean).join(", ");

    let baseCaption   = "";
    // 9.1.6: the caption in two pieces, so the location step edits only the scene tags.
    let _capPfx = "";
    let _capBody = "";
    let charCaptions: { charPrompt: string; charNegative: string }[] = [];
    // 8.64.0: per character, their name and an optional action sentence
    // (written \u2e28like this\u2e29 inside their part of the prompt). The sentence
    // is held back from everything that edits tags and added at the very end.
    const _ccNames: string[] = [];
    const _ccSentences: string[] = [];
    const _ccIds: string[] = [];

    if (isNewFormat) {
        const sceneMatch = promptForParse.match(/\u2997([\s\S]*?)\u2998/);
        const sceneRaw   = sceneMatch ? sceneMatch[1].trim() : "";
        // Extract NSFW tag first so it appears at the very start of the final prompt,
        // before quality and style tags. e.g. "NSFW, masterpiece, best quality, ..."
        const sceneResolved = resolveRatingTags(sceneRaw);
        
        // Replace ⟨Name⟩ inside base prompt by finding the contact and using its fullName
        let sceneWithNameReplaced = sceneResolved;
        // 9.1.11: each name by its own contact, and by a function ("$" has a meaning in a replacement text).
        sceneWithNameReplaced = sceneResolved.replace(/\u27e8([^\u27e9]*)\u27e9\s*/g, (_m: string, n: string) => {
            const _nm = n.trim();
            const _c = _nm ? bestContactForImageName(_nm, _allContacts, _loreKeysById, options?.nameAliases) : (senderContact || null);
            const _t = asText(_c?.fullName).trim() || _nm;
            return _t ? _t + ", " : "";
        });

        const _nsfwMatch    = sceneWithNameReplaced.match(/^((?:NSFW|[\d.]+::NSFW::),\s*)/);
        const _nsfwPrefix   = _nsfwMatch ? _nsfwMatch[1] : "";
        let _sceneBody      = _nsfwPrefix ? sceneWithNameReplaced.slice(_nsfwPrefix.length) : sceneWithNameReplaced;
        // 9.1.12: hoist V5 dataset routing tags ahead of quality/style prefixes so they stay at the start.
        const _datasetParts: string[] = [];
        _sceneBody = _sceneBody.split(",").filter((seg: string) => {
            const t = seg.trim().toLowerCase();
            if (t === "background dataset" || t === "fur dataset") {
                if (!_datasetParts.includes(t)) _datasetParts.push(t);
                return false;
            }
            return true;
        }).join(",");
        const _datasetPrefix = _datasetParts.length ? _datasetParts.join(", ") + ", " : "";
        const sceneFixed    = fixUtf8Mojibake(trimPromptTagCommas(_sceneBody));
        _capPfx = _datasetPrefix + _nsfwPrefix + (prefix ? prefix + ", " : "");
        _capBody = sceneFixed;
        baseCaption = fixUtf8Mojibake(trimPromptTagCommas(_capPfx + _capBody));

        const rawCharBlocks: string[] = [];
        const charRegex = /\u27ec([\s\S]*?)\u27ed/g;
        let cm: RegExpExecArray | null;
        while ((cm = charRegex.exec(promptForParse)) !== null) {
            rawCharBlocks.push(cm[1]);
        }
        // 9.1.12: Lustron image posts without any ⟬⟭ block (and not scenery-only) synthesize the creator block.
        if (rawCharBlocks.length === 0 && reqCategory === "lustron" && senderContact && !/\b(?:no humans|background dataset)\b/i.test(sceneRaw)) {
            const _synthName = asText(senderContact.displayName || senderContact.fullName).trim();
            rawCharBlocks.push(_synthName ? `\u27e8${_synthName}\u27e9` : "");
        }
        const _isUnnamedCharBlock = (rawBlock: string): boolean => {
            const cleaned = rawBlock.replace(/,?\s*\u2e28[\s\S]*?\u2e29/g, "").trim();
            if (!cleaned || cleaned.startsWith("\u2987") || cleaned.startsWith("\u27e8")) return false;
            const firstSeg = (cleaned.split(",")[0] || "").trim();
            if (!firstSeg) return false;
            return /^(?:unnamed\b|anonymous\b|faceless\b|stranger\b|random\b|viewer\b|pov\b|(?:young|old|tall|short|muscular|handsome|pretty|attractive|blonde|brunette|dark-haired|redhead)?\s*(?:man|woman|boy|girl|male|female|guy|lady|person|partner)\b)/i.test(firstSeg);
        };
        const _anyBlockNamedSender = !!senderContact && rawCharBlocks.some(rawBlock => {
            const nm = rawBlock.match(/\u27e8([^\u27e9]*)\u27e9/);
            if (!nm) return false;
            const np = nm[1].trim();
            if (!np) return false;
            const c = bestContactForImageName(np, _allContacts, _loreKeysById, options?.nameAliases);
            return !!c && c.lorebookId === senderContact.lorebookId;
        });
        for (let bi = 0; bi < rawCharBlocks.length; bi++) {
            const _sentM = rawCharBlocks[bi].match(/\u2e28([\s\S]*?)\u2e29/);
            const block = rawCharBlocks[bi].replace(/,?\s*\u2e28[\s\S]*?\u2e29/g, "");

            // Read ⟨Name⟩ to find contact for negative tags
            const _nameMatch = block.match(/\u27e8([^\u27e9]*)\u27e9/);
            const _namePart  = _nameMatch ? _nameMatch[1].trim() : "";
            const _charContact = (() => {
                if (_namePart) {
                    const hit = bestContactForImageName(_namePart, _allContacts, _loreKeysById, options?.nameAliases);
                    if (!hit && reqCategory === "lustron" && rawCharBlocks.length === 1 && senderContact && /^(?:name|sender|creator|author|character|self)$/i.test(_namePart)) {
                        return senderContact;
                    }
                    return hit;
                }
                if (senderContact && (
                    (rawCharBlocks.length === 1 && (reqCategory === "lustron" || !_isUnnamedCharBlock(block))) ||
                    (!_anyBlockNamedSender && bi === 0 && !_isUnnamedCharBlock(block))
                )) {
                    return senderContact;
                }
                return null;
            })();
            // 9.1.12: ensure a fallback-resolved contact also gets its precise reference (unless hex looksNoRef).
            if (_charContact?.lorebookId && !_refContactIds.includes(_charContact.lorebookId)) {
                try {
                    const _hh = await getHex(_charContact.lorebookId);
                    if (!(_hh.looksNoRef && hexLookTags(_hh).length)) _refContactIds.push(_charContact.lorebookId);
                } catch {
                    _refContactIds.push(_charContact.lorebookId);
                }
            }
            // 9.1.11: the sender's negative tags are only for the sender (or a part with no name).
            const _isSenderPart = !!_charContact && _charContact.lorebookId === senderContact?.lorebookId;
            const charNegative  = asText(_charContact?.imageNegativeTags).trim() || (_isSenderPart ? senderNegative : "");
            const charFullName  = asText(_charContact?.fullName).trim();

            // Build char prompt: replace ⟨Name⟩ with fullName (if set) or strip brackets keeping name
            let charPromptRaw = block;
            if (charFullName) {
                if (_nameMatch) {
                    // Replace entire ⟨Name⟩ block with fullName
                    charPromptRaw = charPromptRaw.replace(/\u27e8[^\u27e9]*\u27e9\s*/g, () => charFullName + ', ');
                } else if (charPromptRaw.toLowerCase().indexOf(charFullName.toLowerCase()) === -1) {
                    // 9.1.12: block omitted ⟨Name⟩ entirely — prepend fullName so the character tag is never dropped.
                    charPromptRaw = charFullName + (charPromptRaw.trim() ? ', ' + charPromptRaw : '');
                }
            } else if (_nameMatch) {
                // Strip brackets, keep name as plain text with trailing comma
                charPromptRaw = charPromptRaw.replace(/\u27e8([^\u27e9]*)\u27e9\s*/g,
                    (_, n) => n.trim() ? n.trim() + ', ' : '');
            }
            // ⦇⦈ handling depends on appendLoreTraits:
            //   true  → strip brackets, keep content (traits included in prompt)
            //   false → remove entire block including content (traits excluded)
            // 8.71.0: each person in the photo by their own setting, not the sender's.
            const _charAppendTraits = _charContact ? _charContact.appendLoreTraits !== false : appendTraits;
            if (_charAppendTraits) {
                charPromptRaw = charPromptRaw.replace(/\u2987([^\u2988]*)\u2988/g, '$1');
            } else {
                charPromptRaw = charPromptRaw.replace(/\u2987[^\u2988]*\u2988,?\s*/g, '');
            }
            // Clean
            charPromptRaw = charPromptRaw
                .replace(/ +,/g, ',')
                .replace(/,{2,}/g, ',')
                .replace(/ {2,}/g, ' ')
                .replace(/^[\s,]+|[\s,]+$/g, '')
                .trim();

            let charPromptFinal = fixUtf8Mojibake(
                resolveRatingTags(charPromptRaw)
            );
            let _charNeg = charNegative;
            // 8.51.0: Cast outfit, external outfit providers, and Never tags.
            const _castE = _castAll[_namePart.toLowerCase()] || (_charContact ? _castAll[String(_charContact.displayName || "").toLowerCase()] : undefined);
            if (!_oldPhoto) {
                const _charIdForOutfit = _charContact ? _charContact.lorebookId : undefined;
                const _charLabelForOutfit = _charContact ? String(_charContact.displayName || _namePart) : _namePart;
                const _allowIntimateOutfit = reqCategory === "lustron" || reqCategory === "messenger";
                const _outfitAppId = effectiveAppId;
                const _manualCastOutfit = (_castE && (_castE.outfit || "").trim()) || "";
                const _resolvedOutfit = _charIdForOutfit && !_manualCastOutfit
                    ? await resolveEffectiveOutfit(_charIdForOutfit, {
                        appId: _outfitAppId,
                        allowIntimate: _allowIntimateOutfit,
                        allowLiveQuery: false
                    })
                    : null;
                if (_manualCastOutfit) {
                    // 9.1.11: manual Camera Cast outfit always takes priority over provider/narrative outfits.
                    const _o = applyCastOutfit(charPromptFinal, _charNeg || "", _manualCastOutfit);
                    charPromptFinal = _o.prompt;
                    _charNeg = _o.negative;
                } else if (_resolvedOutfit && _resolvedOutfit.source === "provider" && _resolvedOutfit.v5Tags) {
                    if (_resolvedOutfit.mode === "override") {
                        const _o = applyCastOutfit(charPromptFinal, _charNeg || "", _resolvedOutfit.v5Tags, true);
                        charPromptFinal = _o.prompt;
                        _charNeg = _o.negative;
                    } else if (_resolvedOutfit.mode === "patch") {
                        // 9.1.11: preserve dailyOutfit under patch layers, then merge slot-aware onto the caption.
                        const _dailyBase = _charIdForOutfit
                            ? await dailyOutfitWithout(_charIdForOutfit, _charLabelForOutfit, _resolvedOutfit.suppressTags || "")
                            : "";
                        const _patchTags = _dailyBase
                            ? mergeOutfitTagsBySlot(_tagList(_dailyBase), _tagList(_resolvedOutfit.v5Tags)).merged.join(", ")
                            : _resolvedOutfit.v5Tags;
                        const _o = applyCastOutfit(charPromptFinal, _charNeg || "", _patchTags, false);
                        charPromptFinal = _o.prompt;
                        _charNeg = _o.negative;
                    }
                } else {
                    const _wear = await outfitFor(_charIdForOutfit, _charLabelForOutfit, _castE, _outfitAppId);
                    if (_wear) {
                        const _o = applyCastOutfit(charPromptFinal, _charNeg || "", _wear);
                        charPromptFinal = _o.prompt; _charNeg = _o.negative;
                    }
                }
                // 9.1.5: suppressTags apply even when the top layer only took pieces
                // off and carries no v5Tags (e.g. a narrative "not wearing jacket" patch).
                if (!_manualCastOutfit && _resolvedOutfit && _resolvedOutfit.source === "provider" && _resolvedOutfit.suppressTags) {
                    const _supParts = _resolvedOutfit.suppressTags.split(",").map(t => t.trim()).filter(Boolean);
                    const _bareSupTerms = _supParts.map(t => t.replace(/^[+-]?\d+(?:\.\d+)?::|::$/g, "").trim()).filter(Boolean);
                    if (_bareSupTerms.length) {
                        // 9.1.11: strip suppressed garments from the positive prompt as well as adding negatives.
                        const _posTokens = charPromptFinal.split(",").map(t => t.trim()).filter(Boolean);
                        charPromptFinal = _posTokens.filter((tok, idx) => {
                            if (idx === 0) return true;
                            const tokLc = tok.toLowerCase();
                            return !_bareSupTerms.some(sup => tokLc === sup.toLowerCase() || garmentTagMatchesPiece(tok, sup));
                        }).join(", ");
                    }
                    const _negCur = (_charNeg || "").split(",").map(x => x.trim()).filter(Boolean);
                    const _posSup: string[] = [];
                    for (const _st of _supParts) {
                        if (/^-\d+(?:\.\d+)?::/.test(_st)) {
                            if (charPromptFinal.toLowerCase().indexOf(_st.toLowerCase()) === -1) _posSup.push(_st);
                        } else if (_negCur.indexOf(_st) === -1) {
                            _negCur.push(_st);
                        }
                    }
                    if (_posSup.length) {
                        charPromptFinal = `${charPromptFinal.replace(/[\s,]+$/, "")}, ${_posSup.join(", ")}`;
                    }
                    _charNeg = _negCur.join(", ");
                }
            }
            if (_castE) {
                const _nv = splitCastTags(_castE.never);
                if (_nv.length) {
                    const _cur = (_charNeg || "").split(",").map(x => x.trim()).filter(Boolean);
                    for (const t of _nv) if (_cur.indexOf(t) === -1) _cur.push(t);
                    _charNeg = _cur.join(", ");
                }
            }
            const _hexTags = _oldPhoto ? [] : await _hexLookFor(_charContact?.lorebookId);
            if (_hexTags.length) {
                const _hx = applyHexLookToCaption(charPromptFinal, _charNeg || "", _hexTags);
                charPromptFinal = _hx.prompt;
                _charNeg = _hx.negative;
            }
            charCaptions.push({ charPrompt: charPromptFinal, charNegative: _charNeg });
            _ccNames.push(_namePart || asText(_charContact?.displayName));
            _ccIds.push(asText(_charContact?.lorebookId));
            _ccSentences.push(_sentM ? _sentM[1].replace(/\s+/g, " ").trim().slice(0, 240) : "");
        }
    } else {
        // Legacy format: strip old \uFEFF marker and resolve {CHAR}
        const stripped = rawPromptBody.replace(/^\uFEFF/, '').replace(/^\[|\]$/g, '').trim();
        const resolved = senderFullName
            ? stripped.replace(/\{CHAR\}/g, senderFullName)
            : stripped.replace(/\{CHAR\},?\s*/g, '');
        const ratingResolved = resolveRatingTags(resolved);
        const fixedPrompt    = ratingResolved;
        // Extract NSFW prefix so it appears BEFORE quality/style tags (mirrors new-format logic)
        const _nsfwMatchLeg  = fixedPrompt.match(/^((?:NSFW|[\d.]+::NSFW::),\s*)/);
        const _nsfwPfxLeg    = _nsfwMatchLeg ? _nsfwMatchLeg[1] : "";
        const _bodyLeg       = _nsfwPfxLeg ? fixedPrompt.slice(_nsfwPfxLeg.length) : fixedPrompt;
        _capPfx = _nsfwPfxLeg + (prefix ? prefix + ", " : "");
        _capBody = _bodyLeg;
        baseCaption = _capPfx + _capBody;

        // A legacy-format prompt (no ⟬⟭ blocks) used to clear charCaptions
        // outright, so the generation went out with NO character block at all —
        // the character's own prompt and their stored negatives were silently
        // dropped, and V4.5 had nothing to bind the reference photo to.
        //
        // The sender is known here even when the model did not mark them up, so
        // build their caption from what we have instead of discarding it.
        charCaptions = [];
        if (senderFullName || senderContact) {
            const _legacyName = senderFullName || asText(senderContact?.fullName).trim();
            if (_legacyName) {
                charCaptions.push({
                    charPrompt: fixUtf8Mojibake(resolveRatingTags(_legacyName)),
                    charNegative: senderNegative
                });
            }
        }
    }

    const pendingMeta = _pendingImportMeta[msgId];
    // A declared seed used to live in a one-shot stash that was deleted after
    // the first generation, and the "seed:" line was stripped out of the message
    // text — so the first render honoured it and every 🗘 afterwards produced a
    // random seed. Persisting it on the request is what makes a declared seed
    // survive a reroll, which is the whole point of writing one down.
    const mergedImportMeta: PendingImportMeta = {
        ...(existing.declaredSeed !== undefined ? { seed: existing.declaredSeed } : {}),
        ...(existing.declaredWidth && existing.declaredHeight ? { width: existing.declaredWidth, height: existing.declaredHeight }
            : (existing.declaredAspect ? { aspect: existing.declaredAspect } : {})),
        ...(pendingMeta || {}),
        ...(inlineImportSeed !== null ? { seed: inlineImportSeed } : {}),
        ...(_importMetaStrip.importWidth && _importMetaStrip.importHeight
            ? { width: _importMetaStrip.importWidth, height: _importMetaStrip.importHeight }
            : (_importMetaStrip.importAspect ? { aspect: _importMetaStrip.importAspect } : {}))
    };
    // 9.1.11: the newest declared shape is a word, so an older size does not count.
    const _newShape = _importMetaStrip.importWidth && _importMetaStrip.importHeight ? "size" : _importMetaStrip.importAspect ? "word"
        : pendingMeta?.width && pendingMeta?.height ? "size" : pendingMeta?.aspect ? "word" : "";
    if (_newShape === "word") { delete mergedImportMeta.width; delete mergedImportMeta.height; }
    const _shapeNow = mergedImportMeta.width && mergedImportMeta.height ? `${mergedImportMeta.width}x${mergedImportMeta.height}` : (mergedImportMeta.aspect || "");
    // 9.1.11: after a tap on the shape button, the same declared shape has no effect. A different one has.
    const _aspectChosen = existing.aspectChosen === true && (existing.declaredShape === undefined || existing.declaredShape === _shapeNow);
    const genDims = resolveGenerationDimensions(aspect, _aspectChosen ? { seed: mergedImportMeta.seed } : mergedImportMeta);
    if (pendingMeta) delete _pendingImportMeta[msgId];

    const _randomSeed = () => Math.floor(Math.random() * 4294967296);
    const _seedFromImportValue = (v: number) => v === -1 ? _randomSeed() : (v >>> 0);

    let seed: number;
    const pendingSeed = mergedImportMeta.seed;
    // -1 means "random every time" and is a deliberate declaration, so it is
    // remembered as such rather than being frozen into one rolled value.
    const _declaredSeed = pendingSeed !== undefined ? pendingSeed
        : (inlineImportSeed !== null ? inlineImportSeed : existing.declaredSeed);
    const _declaredAspect = mergedImportMeta.aspect;
    if (forceNewSeed) {
        if (pendingSeed !== undefined) {
            seed = _seedFromImportValue(pendingSeed);
        } else if (inlineImportSeed !== null) {
            seed = _seedFromImportValue(inlineImportSeed);
        } else {
            seed = _randomSeed();
        }
    } else if (!existing.seed) {
        if (pendingSeed !== undefined) {
            seed = _seedFromImportValue(pendingSeed);
        } else if (inlineImportSeed !== null) {
            seed = _seedFromImportValue(inlineImportSeed);
        } else {
            seed = _randomSeed();
        }
    } else {
        seed = existing.seed;
    }

    // Charge the V5 budget once per NEW generation, here, because this is the
    // single point every app funnels a generation request through — the meta
    // render paths run on every redraw and cannot be trusted to count.
    //
    // Camera shots are excluded: they resolve and charge their own per-shot
    // model at the shutter, and charging again here would double-count them.
    // 9.1.11: by the id. The photos of external apps are "various" too, and did not count.
    let _imageModel: string | undefined = existing.imageModel;
    if (!msgId.startsWith("cam_") && (!existing.seed || forceNewSeed)) {
        try { _imageModel = (await resolveImageModel(null, undefined, true)).model; }
        catch (e) { /* budget accounting must never block a generation */ }
    }

    // Hook D: External location provider override/patch for base scene caption.
    // Respects active CameraSet (which outranks providers) and leaves baseCaption
    // completely untouched when no location provider snapshot is active.
    try {
        const _skipProviderLocForCamSet = msgId.startsWith("cam_") && !!(await getActiveCameraSet());
        // 9.1.6: an external app can ask for no location, such as Streamr's VTuber avatars.
        let _skipLoc = _skipProviderLocForCamSet || skipLocation;
        // 9.1.6: a chat with its own place (local context, a scene card set by hand) keeps it.
        if (!_skipLoc && chatContactId && await chatOverridesProviderLocation(chatContactId)) _skipLoc = true;
        if (!_skipLoc) {
            let _resolvedLoc: ResolvedEffectiveLocation | null = null;
            if (options?.resolvedLocation !== undefined) {
                // 9.1.6: Camera and snapshots looked up the place for the prompt already. A second
                // lookup here could pick another person and replace the place the prompt used.
                _resolvedLoc = options.resolvedLocation;
            } else {
                // 9.1.6: whose place the photo shows. People in the picture that the phone does not
                // know get no place: the old "*" fallback gave them the player's room. A picture with
                // nobody in it (scenery) takes the sender's place, else "*" (which only a provider
                // that sends one place for everyone fills).
                let _locCharId = "";
                if (!isNewFormat) _locCharId = senderContact?.lorebookId || "";
                else if (charCaptions.length > 0) _locCharId = _ccIds.find(Boolean) || "";
                else _locCharId = senderContact?.lorebookId || "*";
                if (_locCharId) {
                    _resolvedLoc = await resolveEffectiveLocation(_locCharId, {
                        appId: effectiveAppId,
                        allowLiveQuery: false
                    });
                }
            }
            if (_resolvedLoc && _resolvedLoc.source === "provider") {
                const _locApplied = applyLocationToBaseCaption(_capBody, _globalNegative, _resolvedLoc);
                baseCaption = fixUtf8Mojibake(trimPromptTagCommas(_capPfx + _locApplied.prompt));
                _globalNegative = _locApplied.negative;
            }
        }
    } catch {}

    // 8.62: props — fixed tags for objects the model draws inconsistently.
    const _props = Array.isArray(prefs.imageProps) ? prefs.imageProps : [];
    const _nameOf = (i: number) => _ccNames.length === charCaptions.length ? (_ccNames[i] || "") : "";
    if (_props.length) try {
        // A prop named only in the action sentence still gets its tags.
        charCaptions.forEach((c, i) => {
            const _sent = _ccSentences.length === charCaptions.length ? (_ccSentences[i] || "") : "";
            if (!_sent) return;
            for (const r of _props) {
                if (!String(r.tags || "").trim() || !propWordList(r).length) continue;
                if (propRegex(r).test(_sent) && !propRegex(r).test(c.charPrompt)) c.charPrompt = c.charPrompt.replace(/[\s,]+$/, "") + ", " + propWordList(r).slice(-1)[0];
            }
        });
        const _fired: PropRule[] = [];
        const _senderWho = [asText(senderContact?.displayName), asText(senderContact?.fullName), options?.fallbackCharName || ""].join(" ");
        if (charCaptions.length) {
            const _mv = movePropsToCharacters(baseCaption, _props, charCaptions.map(c => c.charPrompt), charCaptions.map((_c, i) => _nameOf(i)));
            baseCaption = _mv.base;
            charCaptions.forEach((c, i) => { c.charPrompt = _mv.chars[i]; });
            if (_mv.skipped.length) api.v1.log(`[Props] ${_mv.skipped.join(", ")} left out: their hands are busy in this shot`);
        } else if (/\bno humans\b/i.test(baseCaption)) {
            // A scenery shot: only props nobody holds and that belong to nobody.
            baseCaption = applyPropsToCaption(baseCaption, _props.filter(r => !String(r.who || "").trim() && !/^hold/i.test(String(r.tags || "").trim())), baseCaption, _fired);
        } else {
            baseCaption = applyPropsToCaption(baseCaption, _props, _senderWho + " " + baseCaption, _fired);
        }
        charCaptions.forEach((_cc, i) => { _cc.charPrompt = applyPropsToCaption(_cc.charPrompt, _props, _nameOf(i) + " , " + _cc.charPrompt, _fired); });
        if (_fired.length) {
            _globalNegative = addPropNegatives(_globalNegative, _fired);
            api.v1.log(`[Props] ${_fired.map(r => propWordList(r)[0] + (r.who ? " (" + r.who + ")" : "")).join(", ")} \u2192 fixed tags`);
        }
    } catch (e) {
        // A prop must never stop a photo: skip props and carry on.
        api.v1.log("[Props] skipped (" + String((e as any)?.message || e) + ")");
    }
    // 8.67.0: how their current conditions look (wet hair, blush).
    // API 1.13: external app live-scene visual tags apply only to live-scene surfaces.
    const _extVisAdultOn = await readAdultContentEnabled();
    const _isLiveSceneSurface = !skipLiveVisualTags && !msgId.startsWith("pin-") && (effectiveAppId === "messenger" || effectiveAppId === "camera" || effectiveAppId === "streamr");
    let _extVisAdultSources: AdultCheckSources | undefined;
    let _extVisSceneAdultOk = false;
    if (_isLiveSceneSurface && _externalVisualTags.size > 0 && _extVisAdultOn) {
        try {
            _extVisAdultSources = await loadAdultCheckSources();
            const _extPersonaId = (await getChatState()).currentPersonaId;
            _extVisSceneAdultOk = isContactKnownAdultSync(_extPersonaId, _extVisAdultSources!)
                && !_ccIds.some(id => !!id && !isContactKnownAdultSync(id, _extVisAdultSources!));
        } catch {
            _extVisSceneAdultOk = false;
        }
    }
    if (_ccIds.length === charCaptions.length) {
        for (let i = 0; i < charCaptions.length; i++) {
            if (!_ccIds[i]) continue;
            if (!_oldPhoto) try {
                const _ct = (await getConditions(_ccIds[i])).map(c => c.tags.trim()).filter(Boolean).join(", ");
                if (_ct) charCaptions[i].charPrompt = charCaptions[i].charPrompt.replace(/[\s,]+$/, "") + ", " + _ct;
            } catch {}
            if (_isLiveSceneSurface && _externalVisualTags.size > 0) {
                try {
                    const _vt = await getExternalCharacterVisualTags(_ccIds[i], _extVisSceneAdultOk, _extVisAdultSources);
                    if (_vt) charCaptions[i].charPrompt = charCaptions[i].charPrompt.replace(/[\s,]+$/, "") + ", " + _vt;
                } catch {}
            }
        }
    }
    // 8.64.0: the action sentence goes on last, after everything that edits tags.
    if (_ccSentences.length === charCaptions.length) charCaptions.forEach((c, i) => {
        let _sent = _ccSentences[i];
        if (!_sent) return;
        // 8.71.0: a prop named in the sentence is called by its plainest word, so
        // "vape pen" is not asked for here while its Never tags forbid it.
        for (const r of _props) {
            const _plain = propWordList(r).slice(-1)[0];
            if (_plain && propWordList(r).length > 1) _sent = _sent.replace(propRegex(r), (_m: string, pre: string) => pre + _plain);
        }
        c.charPrompt = c.charPrompt.replace(/[\s,]+$/, "") + ". " + _sent;
    });

    // 9.1.11: Adjust Photo of a chat photo: its negatives and its reference strength. The
    // Camera puts its own in at the bridge (buildCameraBridgeParts).
    const _photoAdjust = msgId.startsWith("cam_") ? undefined : await getPhotoAdjust(msgId);
    requests[msgId] = {
        declaredSeed:   _declaredSeed,
        declaredAspect: _declaredAspect,
        ...(mergedImportMeta.width && mergedImportMeta.height ? { declaredWidth: mergedImportMeta.width, declaredHeight: mergedImportMeta.height } : {}),
        ...(_shapeNow ? { declaredShape: _shapeNow } : {}),
        ...(_aspectChosen ? { aspectChosen: true } : {}),
        ...(_imageModel ? { imageModel: _imageModel } : {}),
        prompt:       baseCaption,   // base scene prompt (TM sends as base_caption)
        charCaptions,                // array of {charPrompt, charNegative} for v4 char_captions
        negative:     [_globalNegative, ...(_photoAdjust?.negTags || [])].map(x => String(x || "").trim()).filter(Boolean).join(", "),
        seed,
        width:        genDims.width,
        height:       genDims.height,
        // Lock card size to the aspect used for this concrete generation/retry output.
        previewAspectLocked: genDims.previewAspectLocked,
        flexyQuality: _qualityPfx,
        flexyStyle:   _stylePfx,
        flexyNegative: _globalNegative,
        flexyPrompt:  fixUtf8Mojibake(isNewFormat ? promptForParse : rawPromptBody.trim()),
        status: "pending",
        ...(_sourcePrompt ? { sourcePrompt: _sourcePrompt } : {}),
        ...(_skipLocationKept ? { noLocation: true } : {}),
        ...(_skipLiveTagsKept ? { noLiveVisualTags: true } : {}),
        ...(chatContactId ? { chatContactId } : {}),
        ...(options?.hookAppId ? { hookAppId: options.hookAppId } : (existing.hookAppId ? { hookAppId: existing.hookAppId } : {}))
    };
    // Placeholder size behavior:
    // - Aspect toggle alone must NOT resize immediately.
    // - Regenerate (new seed) must update placeholder size to selected aspect.
    if (forceNewSeed || typeof existing.thumbSize !== "number") {
        requests[msgId].thumbSize = 200;
    } else {
        requests[msgId].thumbSize = existing.thumbSize;
    }
    if (typeof options?.cfgRescale === "number") {
        requests[msgId].cfgRescale = options.cfgRescale;
    } else if (typeof existing.cfgRescale === "number") {
        requests[msgId].cfgRescale = existing.cfgRescale;
    }

    const _preciseReference = buildPreciseReferencePayload(_refContactIds, _refStore);
    if (_preciseReference) {
        requests[msgId].preciseReference = sanitizePreciseReferenceForPersistence(applyCameraRefStrength(_preciseReference, _photoAdjust?.refStrength));
    } else {
        delete requests[msgId].preciseReference;
    }

    _imageRequestCategoryIndex[msgId] = options?.sourceApp || _imageRequestCategoryIndex[msgId] || "messenger";
    _imageRequestCategoryIndexReady = true;
    await saveImageRequests( requests);
    return requests[msgId];
}

// Saves an image request for the first time (new seed) and re-renders so TM can pick it up.
// "No images" mode (header camera button, or Settings > allow image prompts off).
// Story-wide hard block: no image instruction, force ignored, any prompt the
// model writes anyway is stripped before it is saved, image-only events refuse.
async function chatImagesBlocked(): Promise<boolean> {
    return (await getPrefs()).enableChatImages === false;
}

function stripImagePromptsForNoImages(text: string): string {
    const src = String(text || "");
    if (!/[\u2997\u27ec]|\uFEFF\[|\[\s*rating\s*:/i.test(src)) return src;
    let t = src
        .replace(/\[\s*\u2997[\s\S]*?(?:\u2998|\u27ed)(?:\s*\u27ec[\s\S]*?\u27ed)*\s*\]/g, "")
        .replace(/\u2997[\s\S]*?\u2998/g, "")
        .replace(/\u27ec[\s\S]*?\u27ed/g, "")
        .replace(/\uFEFF\[[^\]]*\]?/g, "")
        .replace(/^\s*\[\s*rating\s*:[^\n]*$/gim, "")
        .replace(/^\s*(?:style|seed|aspect|quality|negative)\s*:.*$/gim, "");
    // A truncated prompt leaves an opener with no closer: drop it to the end.
    t = t.replace(/[\u2997\u27ec][\s\S]*$/, "");
    return t.replace(/\n{2,}/g, "\n").trim();
}

async function requestImageGeneration(msgId: string, prompt: string, aspect: 'V'|'S'|'H', contactId: string, senderContact?: ChatContact | null) {
    await upsertImgRequest(msgId, prompt, aspect, false, false, senderContact, { chatContactId: contactId });
    await renderChatWindow(contactId, false);
}

// Re-generates with a forced new seed (used by the 🔄 button after first generation).
async function retryImageGeneration(msgId: string, prompt: string, aspect: 'V'|'S'|'H', contactId: string, senderContact?: ChatContact | null) {
    await upsertImgRequest(msgId, prompt, aspect, true, false, senderContact, { chatContactId: contactId });
    await renderChatWindow(contactId, false);
}

// Changes only the aspect ratio of an existing image request without touching prompt or seed.
async function changeAspect(msgId: string, prompt: string, aspect: 'V'|'S'|'H', contactId: string) {
    await upsertImgRequest(msgId, prompt, aspect, false, true);
    await renderChatWindow(contactId, false);
}

// 8.59.2: names are matched word by word ("Erin" matches "Erin-Lindzy"), a
// block written without ⟨⟩ is read by its first tag, and when no block can be
// matched, the best other one is kept and renamed instead of being replaced by
// a bare name (that lost the whole description: photos came out as nothing
// but the reference).
function soloImagePrompt(prompt: string, sender: ChatContact, avoidNames: string[] = []): string {
    if (!prompt || !/\u2997|\u27ec/.test(prompt)) return prompt;
    const words = (x: string) => String(x || "").toLowerCase().split(/[^a-z0-9\u00c0-\uffff]+/).filter(w => w.length >= 2);
    // 8.71.0: a one-letter or one-character name ("V", "\u7f8e") still counts as a name.
    const nameWords = (x: string) => { const w = words(x); return w.length ? w : String(x || "").toLowerCase().split(/[^a-z0-9\u00c0-\uffff]+/).filter(Boolean); };
    const senderWords = new Set<string>();
    [sender.displayName, String(sender.fullName || "").split(",")[0], sender.charId].forEach(n => nameWords(String(n || "")).forEach(w => senderWords.add(w)));
    const avoidWords = new Set<string>();
    avoidNames.forEach(n => words(n).forEach(w => { if (!senderWords.has(w)) avoidWords.add(w); }));
    const blockName = (b: string) => { const m = b.match(/\u27e8([^\u27e9]+)\u27e9/); return m ? m[1] : b.replace(/^\u27ec/, "").split(",")[0]; };
    const isSender = (nm: string) => nameWords(nm).some(w => senderWords.has(w));
    const isAvoid = (nm: string) => words(nm).some(w => avoidWords.has(w)) && !isSender(nm);
    const blocks = prompt.match(/\u27ec[\s\S]*?\u27ed/g) || [];
    const rename = (b: string) => /\u27e8[^\u27e9]*\u27e9/.test(b) ? b.replace(/\u27e8[^\u27e9]*\u27e9/, `\u27e8${sender.displayName}\u27e9`) : b.replace(/^\u27ec/, `\u27ec\u27e8${sender.displayName}\u27e9, `);
    let keep = blocks.find(b => isSender(blockName(b)));
    if (keep && !/\u27e8/.test(keep)) keep = rename(keep);   // give it ⟨Name⟩ so their reference is found
    if (!keep) {
        // 8.71.0: someone else we know is never renamed into the sender; their
        // description would become the sender's. Then the sender gets a fresh block.
        const other = blocks.find(b => !isAvoid(blockName(b)));
        keep = other ? rename(other) : `\u27ec\u27e8${sender.displayName}\u27e9\u27ed`;
    }
    let out = prompt.replace(/\u27ec[\s\S]*?\u27ed/g, "\u0000").replace(/\u0000/, keep).replace(/\u0000/g, "").replace(/\n{2,}/g, "\n").trim();
    if (!blocks.length) out = out + "\n" + keep;
    const g = sender.gender === "male" ? "1boy" : sender.gender === "female" ? "1girl" : "";
    out = out.replace(/\u2997([\s\S]*?)\u2998/, (_m: string, inner: string) => {
        const tags = inner.split(",").map(t => t.trim()).filter(Boolean)
            .filter(t => !SOLO_COUNT_TAG_RE.test(t.replace(/^-?[\d.]+::|::$/g, "").trim()))
            .filter(t => !(g && /^1(girl|boy)$/i.test(t)));
        const lead = ["solo", ...(g ? [g] : [])];
        return "\u2997" + [...lead, ...tags.filter(t => lead.indexOf(t.toLowerCase()) === -1)].join(", ") + "\u2998";
    });
    return out;
}

