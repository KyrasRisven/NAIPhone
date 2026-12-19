// ── Contacts: Edit Contact screen ───────────────────────────────────────────

// Persist "Other" relationship selection and draft text across modal reopen cycles
// 9.1.11: the key holds the persona too, because the text is about the two of them.
let _relOtherKey: string | null = null;

let _relOtherFromDraft = "";

let _relOtherToDraft = "";

async function editContact(contact: ChatContact) {
    // 9.0 draft (8.68.0): opened from the character page, this screen shows only
    // the one section that was picked, and Save / Cancel go back to the page.
    const _cpView = (_charPageCtx && _charPageCtx.id === contact.lorebookId) ? _charPageCtx : null;
    const _cpShow = (k: CharPageSection): boolean => !_cpView || _cpView.section === k;
    let newName = contact.displayName;
    let newFullName = contact.fullName || "";
    let newNegativeTags: string = contact.imageNegativeTags || "";
    let newStyleOverride: string = contact.styleOverride || "";
    let newCharId: string = contact.charId || cleanNameForContext(contact.displayName) || contact.displayName;
    const _emojiTypeRaw = (typeof contact.emojiType === "string") ? contact.emojiType.trim().toLowerCase() : contact.emojiType;
    const _emojiTypeValid = _emojiTypeRaw === "western" || _emojiTypeRaw === "eastern" || _emojiTypeRaw === "unicode" || _emojiTypeRaw === "simple";
    let newEmojiType: null | 'western' | 'eastern' | 'unicode' | 'simple' = _emojiTypeValid ? _emojiTypeRaw as any : null;
    const _emojiFreqRaw = Number(contact.emojiFrequency);
    let newEmojiFreq: number = Number.isFinite(_emojiFreqRaw) && _emojiFreqRaw >= -1 && _emojiFreqRaw <= 4
        ? Math.trunc(_emojiFreqRaw)
        : -1;
    // 8.71.0: on unless switched off, as everywhere else reads it. "=== true"
    // showed it off, and saving any other change then really switched it off.
    let newAppendLore: boolean = contact.appendLoreTraits !== false;
    let newVerbosity: number | undefined = contact.replyVerbosity;
    let newAllowRoleplay: boolean = roleplayOn(contact);
    let newEnableVoice: boolean = contact.enableVoice === true;
    let newTtsVoice: string = String(contact.ttsVoice || "");
    let newTtsRate: number | undefined = contact.ttsRate;
    let newTtsPitch: number | undefined = contact.ttsPitch;
    let newReplyLanguage: string = contact.replyLanguage || "";
    let newGender: "" | "male" | "female" = normalizeContactGender(contact.gender);
    let newAvatarColor: string | undefined = await resolveAvatarColor(contact);
    let modalHandle: any = null;
    const _chatStateAtOpen = await getChatState();
    const _isUserSettings = contact.lorebookId === _chatStateAtOpen.currentPersonaId;
    let tempAvatarDecryption = contact.avatarDecryption || "";

    // Build ready-to-send SD prompt in NAI where we have access to lorebook, prefs, and fullName
    const prefs = await getPrefs();
    const _lbEntries = await getLorebookEntriesBrief();
    const _lbNameMap: Record<string, string> = {};
    for (const _e of _lbEntries) { if (_e.id) _lbNameMap[_e.id] = _e.displayName || _e.id; }
    const _effectiveLbId = (contact.lorebookId === PROTAGONIST_ID ? "" : contact.lorebookId);
    const _effectiveLbMissing = !!_effectiveLbId && !_lbNameMap[_effectiveLbId];
    const _effectiveLbLabel = _effectiveLbId
        ? (_effectiveLbMissing ? "LOREBOOK MISSING" : (_lbNameMap[_effectiveLbId] || _effectiveLbId))
        : "- nothing -";
    const _hasExplicitProtagonistRecord = (_chatStateAtOpen.contacts || []).some(c => c.lorebookId === PROTAGONIST_ID);
    const _canUnlinkToProtagonist = _isUserSettings && !_hasExplicitProtagonistRecord && contact.lorebookId !== PROTAGONIST_ID;
    const _avatarSdLive = buildAvatarSdStrings(newFullName, newNegativeTags, prefs, contact.gender);
    const sdPrompt = _avatarSdLive.prompt;
    const sdNegative = _avatarSdLive.negative;
    const sdCharPrompt = _avatarSdLive.charPrompt;
    const sdCharNegative = _avatarSdLive.charNegative;
    const _touchLiveAvatarSd = () => { void setLiveAvatarSdDraft(contact.lorebookId, newFullName, newNegativeTags, prefs); };
    void _touchLiveAvatarSd();

    const _refreshEditContactOrigin = async () => {
        if (_activeChatContactId && _currentScreen === _activeChatContactId) {
            await renderChatWindow(_activeChatContactId, false);
            return;
        }
        await renderChatWindow(null, false);
    };

    // 9.1.11: saves a typed custom relationship. Save Changes runs it.
    let _saveOtherRelationship: (() => Promise<void>) | null = null;

    const _draftContact = (base: ChatContact = contact): ChatContact => {
        const d: ChatContact = {
            ...base,
            displayName: newName.trim() || contact.displayName,
            charId: newCharId.trim() || contact.charId,
            fullName: newFullName.trim(),
            // 8.65.0: typed but unsaved tags survive every button that redraws this screen.
            imageNegativeTags: newNegativeTags,
            styleOverride: newStyleOverride,
            avatarColor: newAvatarColor,
            replyVerbosity: newVerbosity,
            emojiType: newEmojiType === null ? undefined : newEmojiType,
            emojiFrequency: newEmojiFreq,
            appendLoreTraits: newAppendLore,
            allowRoleplay: newAllowRoleplay,
            enableVoice: newEnableVoice,
            // 8.74.0: these two were lost when another button redrew the screen.
            replyLanguage: newReplyLanguage.trim() || undefined,
            ttsVoice: newTtsVoice || undefined,
            ttsRate: newTtsRate,
            ttsPitch: newTtsPitch,
            avatarDecryption: tempAvatarDecryption.trim() || undefined
        };
        if (newGender) d.gender = newGender;
        else delete d.gender;
        return d;
    };

    // Build Relationships section before modal.open() to avoid Promise<> in content array
    const _relationshipsSection: UIPart | null = await (async (): Promise<UIPart | null> => {
        const chatState = await getChatState();
        const _currentPersonaId = chatState.currentPersonaId;
        if (contact.lorebookId === _currentPersonaId || contact.isGroup) {
            return null;  // Don't show relationships section for current persona or groups
        }
        let _currentRelationships: Relationship[] = [];
        let _draftFromText = "";
        let _draftToText = "";
        let _selectedButton = "AUTO";
        const _relKey = `${_currentPersonaId}|${contact.lorebookId}`;
        let _hadOther = false;
        const _keepOtherDraft = () => { _relOtherKey = _relKey; _relOtherFromDraft = _draftFromText; _relOtherToDraft = _draftToText; };
        
        const _relationshipButtons: { label: string; color?: string; textColor?: string }[] = [
            { label: "AUTO" },
            { label: "Foe", color: "rgba(255, 107, 107, 0.3)" },
            { label: "Rival", color: "rgba(250, 204, 21, 0.34)" },
            { label: "Stranger", color: "rgba(128, 128, 128, 0.3)" },
            { label: "Acquainted", color: "rgba(100, 200, 255, 0.3)" },
            { label: "Friend", color: "rgba(100, 255, 100, 0.3)" },
            { label: "Fiance", color: "rgba(255, 158, 82, 0.36)" },
            { label: "Lover", color: "rgba(255, 122, 186, 0.42)" },
            { label: "Spouse", color: "rgba(65, 105, 225, 0.3)" },
            { label: "Sibling", color: "rgba(208, 255, 0, 0.3)" },
            { label: "Associate", color: "rgba(168, 172, 180, 0.38)" },
            { label: "Peer", color: "rgba(72, 220, 190, 0.34)" },
            { label: "Other", color: "rgba(147, 112, 219, 0.3)" }
        ];
        const _currentPersonaName = await resolveDisplayName(_currentPersonaId);
        const _contactName = await resolveDisplayName(contact.lorebookId);
        
        const _presetOf = (v: string) => _relationshipButtons.find(b => b.label !== "Other" && b.label !== "AUTO" && b.label.toLowerCase() === v.trim().toLowerCase())?.label || "";
        const _loadRelationships = async () => {
            _currentRelationships = await getRelationships();
            // Restore "Other" selection + draft text if the user clicked Other in this session
            if (_relOtherKey === _relKey) {
                _selectedButton = "Other";
                _draftFromText = _relOtherFromDraft;
                _draftToText = _relOtherToDraft;
                return;
            }
            // 9.1.11: two directions that are not the same always show in the two fields.
            const _fromV = (findRelationship(_currentPersonaId, contact.lorebookId, _currentRelationships)?.value || "").trim();
            const _toV = (findRelationship(contact.lorebookId, _currentPersonaId, _currentRelationships)?.value || "").trim();
            const _a = _fromV || _toV, _b = _toV || _fromV;
            if (!_a) {
                _selectedButton = "AUTO";
            } else if (_a.toLowerCase() === _b.toLowerCase() && _presetOf(_a)) {
                _selectedButton = _presetOf(_a);
            } else {
                _selectedButton = "Other";
                _draftFromText = _presetOf(_fromV) || _fromV;
                _draftToText = _presetOf(_toV) || _toV;
            }
            _hadOther = _selectedButton === "Other";
        };
        
        await _loadRelationships();
        
        const _updateSelection = async (buttonLabel: string) => {
            _selectedButton = buttonLabel;
            if (buttonLabel === "AUTO") {
                _relOtherKey = null; _relOtherFromDraft = ""; _relOtherToDraft = "";
                await updateRelationship(_currentPersonaId, contact.lorebookId, null);
                await updateRelationship(contact.lorebookId, _currentPersonaId, null);
            } else if (buttonLabel === "Other") {
                _keepOtherDraft();
                // Don't save to storage yet — wait for user to fill in the text fields
            } else {
                _relOtherKey = null; _relOtherFromDraft = ""; _relOtherToDraft = "";
                await updateRelationship(_currentPersonaId, contact.lorebookId, buttonLabel.toLowerCase());
                await updateRelationship(contact.lorebookId, _currentPersonaId, buttonLabel.toLowerCase());
            }
        };
        
        const _storeOther = async () => {
            if (_draftFromText || _draftToText) {
                // 9.1.11: your own words keep their capitals (names). A preset is stored in small letters.
                const _keep = (v: string) => _presetOf(v) ? v.trim().toLowerCase() : v.trim();
                const fromValue = _keep(_draftFromText || _draftToText);
                const toValue = _keep(_draftToText || _draftFromText);
                await updateRelationship(_currentPersonaId, contact.lorebookId, fromValue);
                await updateRelationship(contact.lorebookId, _currentPersonaId, toValue);
            } else {
                await updateRelationship(_currentPersonaId, contact.lorebookId, null);
                await updateRelationship(contact.lorebookId, _currentPersonaId, null);
            }
            _relOtherKey = null; _relOtherFromDraft = ""; _relOtherToDraft = "";
        };
        const _updateOther = async () => {
            await _storeOther();
            if (modalHandle) modalHandle.close();
            await editContact(_draftContact());
        };
        _saveOtherRelationship = async () => {
            if (_selectedButton === "Other" && (_draftFromText || _draftToText || _hadOther)) await _storeOther();
        };
        
        return api.v1.ui.part.collapsibleSection({
            id: `edit-contact-relationship-section-${contact.lorebookId}`,
            title: "Relationships",
            initialCollapsed: false,
            style: { padding: "0" },
            content: [
                api.v1.ui.part.row({
                    style: { gap: "4px", flexWrap: "wrap", margin: "0", alignItems: "center", justifyContent: "flex-start" },
                    content: _relationshipButtons.filter(btn => btn.label !== "Other").map(btn =>
                        api.v1.ui.part.button({
                            text: btn.label,
                            style: {
                                margin: "0", padding: "0 7px", height: "24px", borderRadius: "4px", flexGrow: 0, flexBasis: "auto",
                                border: _selectedButton === btn.label ? "2px solid rgba(255, 215, 0, 0.8)" : "1px solid rgba(100,100,100,0.3)",
                                background: btn.color || "rgba(100,100,100,0.1)",
                                fontSize: "0.825em",
                                fontWeight: _selectedButton === btn.label ? "bold" : "normal"
                            },
                            callback: async () => {
                                await _updateSelection(btn.label);
                                if (_currentScreen === "contacts") {
                                    renderChatWindow(null, false).catch(() => {});
                                }
                                if (modalHandle) modalHandle.close();
                                await editContact(_draftContact());
                            }
                        })
                    )
                }),
                api.v1.ui.part.row({
                    style: { gap: "4px", margin: "0", marginTop: "4px", alignItems: "center" },
                    content: [
                        ...(_relationshipButtons.filter(btn => btn.label === "Other").map(btn =>
                            api.v1.ui.part.button({
                                text: btn.label,
                                style: {
                                    margin: "0", padding: "0 7px", height: "24px", borderRadius: "4px", flexGrow: 0, flexBasis: "auto",
                                    border: _selectedButton === btn.label ? "2px solid rgba(255, 215, 0, 0.8)" : "1px solid rgba(100,100,100,0.3)",
                                    background: btn.color || "rgba(100,100,100,0.1)",
                                    fontSize: "0.825em",
                                    fontWeight: _selectedButton === btn.label ? "bold" : "normal"
                                },
                                callback: async () => {
                                    await _updateSelection(btn.label);
                                    if (_currentScreen === "contacts") {
                                        renderChatWindow(null, false).catch(() => {});
                                    }
                                    if (modalHandle) modalHandle.close();
                                    await editContact(_draftContact());
                                }
                            })
                        )),
                        api.v1.ui.part.textInput({
                            placeholder: `${_currentPersonaName} to ${_contactName}`,
                            initialValue: _draftFromText,
                            onChange: (val) => { _draftFromText = val; _keepOtherDraft(); },
                            onSubmit: _updateOther,
                            style: { margin: "0", height: "24px", flexGrow: 1, minWidth: "80px", ...(_selectedButton !== "Other" ? { opacity: "0.35", pointerEvents: "none" } : {}) }
                        }),
                        api.v1.ui.part.textInput({
                            placeholder: `${_contactName} to ${_currentPersonaName}`,
                            initialValue: _draftToText,
                            onChange: (val) => { _draftToText = val; _keepOtherDraft(); },
                            onSubmit: _updateOther,
                            style: { margin: "0", height: "24px", flexGrow: 1, minWidth: "80px", ...(_selectedButton !== "Other" ? { opacity: "0.35", pointerEvents: "none" } : {}) }
                        })
                    ]
                })
            ]
        });
    })();

    const _reopenEditContactModal = async () => {
        if (modalHandle) modalHandle.close();
        const s = await getChatState();
        const fresh = s.contacts.find(c => c.lorebookId === contact.lorebookId);
        if (fresh) await editContact(_draftContact(fresh));
    };
    const _avatarPreciseRef = buildPreciseReferencePayload(
        [contact.lorebookId],
        await getImageReferencesStore()
    );
    const _appendLorePreciseRow = await buildAppendLorePreciseReferenceRow(
        contact.lorebookId,
        newAppendLore,
        async (val) => {
            newAppendLore = val;
            _touchLiveAvatarSd();   // 8.71.0: the picture generator sees the change at once
            const s = await getChatState();
            const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
            if (c) { c.appendLoreTraits = val; await saveChatState(s); }
        },
        _reopenEditContactModal
    );


    modalHandle = await navModalOpen({
        title: _cpView ? `${contact.displayName} \u00b7 ${CHAR_PAGE_LABELS[_cpView.section]}` : _isUserSettings ? "User Settings" : "Edit Contact",
        size: "small",
        content: [
            // ── Display Name + Contact ID (left) + Color Picker (right, full height) ──
            ...(_cpShow("identity") ? [
            api.v1.ui.part.box({
                style: { padding: "4px 6px 4px 6px", margin: "4px 0 2px" },
                content: [
                    api.v1.ui.part.row({
                        style: { alignItems: "stretch", gap: "6px" },
                        content: [
                            // Left column: Display Name then Contact ID stacked
                            api.v1.ui.part.column({
                                style: { gap: "4px", flexGrow: 1, flexShrink: 1, minWidth: "0" },
                                content: [
                                    api.v1.ui.part.row({
                                        style: { alignItems: "center", gap: "6px" },
                                        content: [
                                            api.v1.ui.part.text({ text: "Display Name", style: CONTACT_FIELD_LABEL_STYLE }),
                                            api.v1.ui.part.textInput({
                                                initialValue: newName,
                                                onChange: (val) => newName = val,
                                                style: CONTACT_NAME_INPUT_STYLE
                                            }),
                                        ]
                                    }),
                                    api.v1.ui.part.row({
                                        style: { alignItems: "center", gap: "6px" },
                                        content: [
                                            api.v1.ui.part.text({ text: "Contact ID", style: CONTACT_FIELD_LABEL_STYLE }),
                                            api.v1.ui.part.textInput({
                                                initialValue: newCharId,
                                                placeholder: "First Name",
                                                onChange: (val) => { newCharId = val.trim() || cleanNameForContext(newName) || newName; },
                                                style: CONTACT_NAME_INPUT_STYLE
                                            }),
                                        ]
                                    }),
                                    buildContactGenderToggleRow(newGender, async (g) => {
                                        newGender = g;
                                        if (modalHandle) modalHandle.close();
                                        await editContact(_draftContact());
                                    }),
                                ]
                            }),
                            buildContactColorPickerGrid(newAvatarColor, async (clr) => {
                                newAvatarColor = clr;
                                if (modalHandle) modalHandle.close();
                                await editContact(_draftContact());
                            })
                        ]
                    }),
                    api.v1.ui.part.row({
                        style: { alignItems: "center", gap: "0", margin: "6px 0 2px" },
                        content: [
                            api.v1.ui.part.button({
                                iconId: "book", text: "Link Lorebook",
                                style: { height: "28px", margin: "0", padding: "0 8px", flexShrink: 0, gap: "4px" },
                                callback: async () => {
                                    if (modalHandle) modalHandle.close();
                                    // 9.1.11: the link gives the contact a new id. Before, the window did not
                                    // find the contact again, and the typed text was lost.
                                    await openLinkLorebookModal(contact, async (newId) => {
                                        const _s = await getChatState();
                                        const _upd = _s.contacts.find(x => x.lorebookId === newId);
                                        if (_charPageCtx && _charPageCtx.id === contact.lorebookId) _charPageCtx.id = newId;
                                        if (_upd) await editContact(_draftContact(_upd));
                                    });
                                }
                            }),
                            api.v1.ui.part.text({
                                text: _effectiveLbLabel,
                                style: { flexGrow: 1, fontSize: "0.85em", opacity: _effectiveLbId ? 1 : 0.55, lineHeight: "28px", textAlign: "center", margin: "0", background: "#00000033", borderRadius: "4px" }
                            }),
                            ...(_isUserSettings && _canUnlinkToProtagonist ? [
                                api.v1.ui.part.button({
                                    iconId: "x", text: "Unlink",
                                    style: { height: "28px", margin: "0", padding: "0 8px", flexShrink: 0, gap: "4px" },
                                    callback: async () => {
                                        const _oldId = contact.lorebookId;
                                        const _s = await getChatState();
                                        const _existingProtag = (_s.contacts || []).some(c => c.lorebookId === PROTAGONIST_ID && c.lorebookId !== _oldId);
                                        if (_existingProtag) return;
                                        const _c = _s.contacts.find(x => x.lorebookId === contact.lorebookId);
                                        if (!_c) return;
                                        _c.lorebookId = PROTAGONIST_ID;
                                        if (_s.currentPersonaId === _oldId) _s.currentPersonaId = PROTAGONIST_ID;
                                        await saveChatState(_s);
                                        await migrateLorebookId(_oldId, PROTAGONIST_ID);
                                        if (modalHandle) modalHandle.close();
                                        const _updState = await getChatState();
                                        const _upd = _updState.contacts.find(x => x.lorebookId === PROTAGONIST_ID);
                                        if (_upd) await editContact(_upd);
                                    }
                                })
                            ] : [])
                        ]
                    })
                ]
            }),
            ] : []),
            // ── Relationships ─────────────────────────────────────────────────
            ...(_relationshipsSection && _cpShow("know") ? [_relationshipsSection] : []),
            ...(_cpView && _cpView.section === "know" ? [
                ...(_relationshipsSection ? [] : [api.v1.ui.part.text({ text: "No other contacts to relate to yet.", style: { fontSize: "0.74em", opacity: "0.6", margin: "6px 4px" } })]),
                api.v1.ui.part.text({ text: "Also known to them", style: { fontSize: "0.82em", fontWeight: "bold", margin: "10px 0 4px" } }),
                api.v1.ui.part.row({ style: { gap: "6px" }, content: [
                    api.v1.ui.part.button({ iconId: "book", text: `Lorebook entries (${normalizeAwarenessIds(contact.lorebookAwareness).length})`, style: { flex: "1", fontSize: "0.82em" },
                        callback: async () => { if (modalHandle) modalHandle.close(); await openKnowledgePicker(contact.lorebookId, "lore"); } }),
                    api.v1.ui.part.button({ iconId: "smartphone", text: `Other chats (${normalizeAwarenessIds(contact.chatsAwareness).length})`, style: { flex: "1", fontSize: "0.82em" },
                        callback: async () => { if (modalHandle) modalHandle.close(); await openKnowledgePicker(contact.lorebookId, "chats"); } }),
                ] }),
                api.v1.ui.part.text({ text: "Lorebook entries they can read about, and other chats they have seen, even ones they were not in.", style: { fontSize: "0.72em", opacity: "0.6", margin: "4px 2px", lineHeight: "1.4" } }),
            ] : []),
            // ── Image Generation ──────────────────────────────────────────────
            ...(_cpShow("looks") ? [
            api.v1.ui.part.collapsibleSection({
                id: `edit-contact-image-generation-section-${contact.lorebookId}`,
                title: "Image Generation",
                initialCollapsed: false,
                style: { padding: "0" },
                content: [
                    // Activation Tags with inline X clear button
                    api.v1.ui.part.text({ text: "Activation Tags (i.e. name, title, visual traits for OC). \u26a1 writes them from their lorebook", style: { fontSize: "0.8em", opacity: 0.7, margin: "0", lineHeight: "1.2" } }),
                    api.v1.ui.part.row({
                        style: IMAGE_GEN_FIELD_ROW_STYLE,
                        content: [
                            api.v1.ui.part.textInput({
                                initialValue: newFullName,
                                placeholder: (["Souryuu Asuka Langley, neon genesis evangelion", "Lucoa (maidragon), kobayashi-san chi no naidragon", "Rainbow Dash, equestria girls, -1::blue skin::"])[Math.floor(Math.random() * 3)],
                                onChange: (val) => { newFullName = val; _touchLiveAvatarSd(); },
                                style: IMAGE_GEN_INPUT_STYLE
                            }),
                            api.v1.ui.part.button({
                                iconId: "x", text: "",
                                style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "24px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                                callback: async () => {
                                    newFullName = "";
                                    if (modalHandle) modalHandle.close();
                                    await editContact({ ..._draftContact(), fullName: "" });
                                }
                            }),
                            ...(contact.lorebookId !== PROTAGONIST_ID ? [api.v1.ui.part.button({
                                iconId: "zap", text: "",
                                style: { border: "none", background: "transparent", opacity: 0.7, marginLeft: "4px", width: "24px", minWidth: "24px", height: "24px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: "0" },
                                callback: async () => {
                                    const t = await tagsFromLorebook(contact.lorebookId, newName.trim() || contact.displayName, newFullName);
                                    if (!t) return;
                                    newFullName = t;
                                    const s2 = await getChatState();
                                    const c2 = s2.contacts.find(x => x.lorebookId === contact.lorebookId);
                                    if (c2) { c2.fullName = t; await saveChatState(s2); }
                                    if (modalHandle) modalHandle.close();
                                    await editContact({ ..._draftContact(), fullName: t });
                                }
                            })] : [])
                        ]
                    }),
                    // Negative Prompt with inline X clear button
                    api.v1.ui.part.text({ text: "Negative Prompt", style: { fontSize: "0.8em", opacity: 0.7, margin: "4px 0 0", lineHeight: "1.2" } }),
                    api.v1.ui.part.row({
                        style: IMAGE_GEN_FIELD_ROW_STYLE,
                        content: [
                            api.v1.ui.part.textInput({
                                initialValue: newNegativeTags,
                                placeholder: "",
                                onChange: (val) => { newNegativeTags = val; _touchLiveAvatarSd(); },
                                style: IMAGE_GEN_INPUT_STYLE
                            }),
                            api.v1.ui.part.button({
                                iconId: "x", text: "",
                                style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "24px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                                callback: async () => {
                                    newNegativeTags = "";
                                    if (modalHandle) modalHandle.close();
                                    await editContact({ ..._draftContact(), imageNegativeTags: "" });
                                }
                            })
                        ]
                    }),
                    // Style Override, below Negative Prompt as requested.
                    api.v1.ui.part.text({ text: "Style Override", style: { fontSize: "0.8em", opacity: 0.7, margin: "6px 0 2px" } }),
                    api.v1.ui.part.row({
                        style: IMAGE_GEN_FIELD_ROW_STYLE,
                        content: [
                            api.v1.ui.part.textInput({
                                initialValue: newStyleOverride,
                                placeholder: "Supersedes global Style Prompt if not empty",
                                onChange: (val) => { newStyleOverride = val; _touchLiveAvatarSd(); },
                                style: IMAGE_GEN_INPUT_STYLE
                            }),
                            api.v1.ui.part.button({
                                iconId: "x", text: "",
                                style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", padding: "0" },
                                callback: async () => {
                                    newStyleOverride = "";
                                    if (modalHandle) modalHandle.close();
                                    await editContact({ ..._draftContact(), styleOverride: "" });
                                }
                            })
                        ]
                    }),
                    _appendLorePreciseRow,
                ]
            }),
            ] : []),
            ...(_cpShow("identity") ? [
            api.v1.ui.part.collapsibleSection({
                id: `edit-contact-profile-picture-section-${contact.lorebookId}`,
                title: "Profile Picture",
                initialCollapsed: false,
                style: { padding: "0" },
                content: [
                    api.v1.ui.part.row({
                        style: { gap: "4px", alignItems: "center" },
                        content: [
                            api.v1.ui.part.image({
                                src: contact.avatar || makeAvatarSvg(getFirstLetter(newName.trim() || contact.displayName || "?"), 36, newAvatarColor),
                                style: { width: "36px", height: "36px", margin: "0", borderRadius: "50%", objectFit: "cover", flexShrink: "0" }
                            }),
                            api.v1.ui.part.button({
                                text: "📤 Upload",
                                style: { flexGrow: 1, margin: "0", padding: "8px", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => {
                                    await uploadAvatar(contact.lorebookId);
                                    if (modalHandle) modalHandle.close();
                                }
                            }),
                            // Hidden nodes — TM reads SD prompt/negative from these before modal closes
                            api.v1.ui.part.box({
                                id: `nai-avatar-sd-prompt-${contact.lorebookId}`,
                                style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "-2px", padding: "0", lineHeight: "0", border: "none" },
                                content: [api.v1.ui.part.text({ id: `nai-avatar-sd-prompt-text-${contact.lorebookId}`, text: sdPrompt, style: { fontSize: "0px" } })]
                            }),
                            api.v1.ui.part.box({
                                id: `nai-avatar-sd-charprompt-${contact.lorebookId}`,
                                style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "-2px", padding: "0", lineHeight: "0", border: "none" },
                                content: [api.v1.ui.part.text({ id: `nai-avatar-sd-charprompt-text-${contact.lorebookId}`, text: sdCharPrompt, style: { fontSize: "0px" } })]
                            }),
                            api.v1.ui.part.button({
                                id: `nai-avatar-gen-btn-${contact.lorebookId}`,
                                text: "🎨 Generate",
                                disabled: true,
                                style: { flexGrow: 1, margin: "0", padding: "8px", opacity: 0.4, textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => {
                                    if (!newFullName.trim()) {
                                        api.v1.ui.toast("Please fill in Activation Tags before generating avatar.", { type: "warning" });
                                        return;
                                    }
                                    await setLiveAvatarSdDraft(contact.lorebookId, newFullName, newNegativeTags, prefs);
                                    api.v1.ui.toast("Generated profile picture will be saved to download folder. Please assign it manually.", { type: "info" });
                                }
                            }),
                            api.v1.ui.part.box({
                                id: `nai-avatar-sd-negative-${contact.lorebookId}`,
                                style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "-2px", padding: "0", lineHeight: "0", border: "none" },
                                content: [api.v1.ui.part.text({ id: `nai-avatar-sd-negative-text-${contact.lorebookId}`, text: sdNegative, style: { fontSize: "0px" } })]
                            }),
                            api.v1.ui.part.box({
                                id: `nai-avatar-sd-charnegative-${contact.lorebookId}`,
                                style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "-2px", padding: "0", lineHeight: "0", border: "none" },
                                content: [api.v1.ui.part.text({ id: `nai-avatar-sd-charnegative-text-${contact.lorebookId}`, text: sdCharNegative, style: { fontSize: "0px" } })]
                            }),
                            api.v1.ui.part.box({
                                id: `nai-avatar-precise-ref-${contact.lorebookId}`,
                                style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "-2px", padding: "0", lineHeight: "0", border: "none" },
                                content: [api.v1.ui.part.text({
                                    text: _avatarPreciseRef ? JSON.stringify(_avatarPreciseRef) : "",
                                    style: { fontSize: "0px" }
                                })]
                            }),
                            api.v1.ui.part.button({
                                text: "♻️ Reset",
                                style: { flexGrow: 1, margin: "0", padding: "8px", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => {
                                    const s = await getChatState();
                                    const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                                    if (c) { c.avatar = undefined; await saveChatState(s); }
                                    if (modalHandle) modalHandle.close();
                                    await editContact({ ..._draftContact(), avatar: undefined });
                                }
                            })
                        ]
                    }),
                    // api.v1.ui.part.text({
                    //     text: "Uploaded image must be 300KB or less",
                    //     style: { fontSize: "0.78em", opacity: 0.5, marginTop: "-4px", marginBottom: "0", marginLeft: "0", marginRight: "0" }
                    // })
                    ...(_isUserSettings ? [
                        api.v1.ui.part.text({ text: "Describe what other characters will see on your profile picture", style: { fontSize: "0.8em", opacity: 0.7, margin: "2px 0 0" } }),
                        api.v1.ui.part.textInput({ initialValue: tempAvatarDecryption, placeholder: "Describe your profile picture", onChange: (v) => { tempAvatarDecryption = v; }, style: { marginTop: "0", marginBottom: "0", padding: "6px 24px 6px 8px" } })
                    ] : [])
                ]
            }),
            ] : []),
            // ── Texting Habits ────────────────────────────────────────────────
            ...((_cpShow("texting") || _cpShow("roleplay")) ? [
            api.v1.ui.part.collapsibleSection({
                id: `edit-contact-texting-habits-section-${contact.lorebookId}`,
                title: _cpView ? CHAR_PAGE_LABELS[_cpView.section] : "Texting Habits",
                initialCollapsed: _cpView ? false : _isUserSettings,
                style: { padding: "0" },
                content: [
                    // reply verbosity: Reserved | Laconic | Casual | Chatty | Verbose
                    ...(_cpShow("texting") ? [
                    api.v1.ui.part.row({
                        style: { gap: "4px" },
                        content: (["Reserved", "Laconic", "Casual", "Chatty", "Verbose"] as string[]).map((label, i) => {
                            const vals = [...REPLY_VERBOSITY_PRESETS];
                            const val = vals[i];
                            const isActive = newVerbosity === val;
                            return api.v1.ui.part.button({
                                text: label,
                                style: {
                                    flexGrow: 1, flexBasis: "0", padding: "0", height: "24px", fontSize: "0.72em",
                                    textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center",
                                    margin: "0 0 4px",
                                    backgroundColor: isActive ? "var(--loader-color, #6366f1)" : "",
                                    color: isActive ? "var(--background-color, #111)" : "",
                                    borderColor: isActive ? "var(--loader-color, #6366f1)" : ""
                                },
                                callback: async () => {
                                    newVerbosity = val;
                                    const s = await getChatState();
                                    const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                                    if (c) { c.replyVerbosity = newVerbosity; await saveChatState(s); }
                                    if (modalHandle) modalHandle.close();
                                    await editContact(_draftContact());
                                }
                            });
                        })
                    }),
                    // emoji type: AUTO | Nails )) | Antique :Ь | Weeb (^ω^) | Emoji 😅
                    api.v1.ui.part.row({
                        style: { gap: "4px", marginBottom: "0" },
                        content: (["AUTO", "Nails ))", "Antique :Ь", "Weeb (^ω^)", "Emoji 😅"] as string[]).map((label, i) => {
                            const val: null | 'simple' | 'western' | 'eastern' | 'unicode' = [null, 'simple', 'western', 'eastern', 'unicode'][i] as any;
                            const isActive = newEmojiType === val;
                            return api.v1.ui.part.button({
                                text: label,
                                style: {
                                    flexGrow: 1, flexBasis: "0", padding: "0", height: "24px", fontSize: "0.72em",
                                    textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center",
                                    margin: "0 0 4px",
                                    backgroundColor: isActive ? "var(--loader-color, #6366f1)" : "",
                                    color: isActive ? "var(--background-color, #111)" : "",
                                    borderColor: isActive ? "var(--loader-color, #6366f1)" : ""
                                },
                                callback: async () => {
                                    newEmojiType = val;
                                    const s = await getChatState();
                                    const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                                    if (c) { c.emojiType = val === null ? undefined : val; await saveChatState(s); }
                                    if (modalHandle) modalHandle.close();
                                    await editContact(_draftContact());
                                }
                            });
                        })
                    }),
                    // emoji frequency — 5 text-label toggle buttons
                    api.v1.ui.part.row({
                        style: { gap: "4px", marginTop: "0" },
                        content: (["AUTO", "Never", "Rare", "Normal", "Often"] as string[]).map((label, i) => {
                            const fval = i - 1;
                            const isActive = newEmojiFreq === fval;
                            return api.v1.ui.part.button({
                                text: label,
                                style: {
                                    flexGrow: 1, flexBasis: "0", padding: "0", height: "24px", fontSize: "0.72em",
                                    textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center",
                                    margin: "0 0 4px",
                                    backgroundColor: isActive ? "var(--loader-color, #6366f1)" : "",
                                    color: isActive ? "var(--background-color, #111)" : "",
                                    borderColor: isActive ? "var(--loader-color, #6366f1)" : ""
                                },
                                callback: async () => {
                                    newEmojiFreq = fval;
                                    const s = await getChatState();
                                    const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                                    if (c) { c.emojiFrequency = fval; await saveChatState(s); }
                                    if (modalHandle) modalHandle.close();
                                    await editContact(_draftContact());
                                }
                            });
                        })
                    }),
                    ] : []),
                    ...(_cpShow("roleplay") ? [
                    api.v1.ui.part.checkboxInput({
                        label: "Allow Roleplay (e.g. *sighs*, *wiggles tail*)",
                        initialValue: newAllowRoleplay,
                        style: { background: "transparent", border: "none" },
                        onChange: async (val) => {
                            newAllowRoleplay = val;
                            const s = await getChatState();
                            const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                            if (c) { c.allowRoleplay = val; await saveChatState(s); }
                            // 8.57.0: show or hide "Actions as blurbs", which needs roleplay on.
                            if (contact.lorebookId !== PROTAGONIST_ID && !contact.isGroup) {
                                if (modalHandle) modalHandle.close();
                                await editContact(_draftContact());
                            }
                        }
                    }),
                    // 8.56.0
                    ...(contact.isGroup || contact.lorebookId === PROTAGONIST_ID || !newAllowRoleplay ? [] : [await (async () => {
                        // 8.60.0: snapshot POV lives with the other roleplay settings.
                        const _pov = await getSnapshotPov(contact.lorebookId);
                        const _st = await getChatState();
                        const _meName = _st.contacts.find(x => x.lorebookId === _st.currentPersonaId)?.displayName || await resolveDisplayName(_st.currentPersonaId);
                        const _them = newName.trim() || contact.displayName;
                        return api.v1.ui.part.button({
                            text: _pov === "me" ? `\u21b3 Snapshot POV: through ${_meName}'s eyes (shows ${_them})  \u203a` : `\u21b3 Snapshot POV: through ${_them}'s eyes (shows ${_meName})  \u203a`,
                            style: { width: "100%", margin: "2px 0", fontSize: "0.8em", textAlign: "left" },
                            callback: async () => {
                                await setSnapshotPov(contact.lorebookId, _pov === "me" ? "them" : "me");
                                if (modalHandle) modalHandle.close();
                                await editContact(_draftContact());
                            }
                        });
                    })()]),
                    // 9.0: the switches for every chat (Move button, Do mode, snapshot
                    // sentence) moved to Settings \u203a Chats.
                    ...(contact.isGroup || contact.lorebookId === PROTAGONIST_ID || !newAllowRoleplay ? [] : [api.v1.ui.part.button({
                        text: "\u21b3 Move button, Do mode and snapshot sentences (all chats): Settings \u203a Chats  \u203a",
                        style: { width: "100%", margin: "2px 0", fontSize: "0.8em", textAlign: "left" },
                        callback: async () => { if (modalHandle) modalHandle.close(); await openSettingsSection("chats", () => {}); }
                    })]),
                    ...(contact.isGroup || contact.lorebookId === PROTAGONIST_ID || !newAllowRoleplay ? [] : [api.v1.ui.part.checkboxInput({
                        label: "\u21b3 Actions as blurbs (in-person moments become grey story cards instead of *roleplay*)",
                        initialValue: contact.narrateActions === true,
                        style: { background: "transparent", border: "none" },
                        onChange: async (val) => {
                            const s = await getChatState();
                            const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                            if (c) { c.narrateActions = val; await saveChatState(s); }
                        }
                    })]),
                    ] : []),
                    // Voice Messages Only + Preferable Language and manner of speech moved here from Persistent Context modal
                    ...(_cpShow("texting") ? [
                    api.v1.ui.part.checkboxInput({
                        label: "Voice Messages Only",
                        initialValue: newEnableVoice,
                        style: { background: "transparent", border: "none" },
                        onChange: async (val) => {
                            newEnableVoice = val;
                            const s = await getChatState();
                            const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                            if (c) { c.enableVoice = val; await saveChatState(s); }
                        }
                    }),
                            await ttsLanguageDropdown({
                                idBase: "nai-tts-char-lang",
                                label: "Voice language",
                                current: newTtsVoice,
                                forCharacter: true,
                                onPick: async (v) => {
                                    newTtsVoice = v;
                                    const s = await getChatState();
                                    const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                                    if (c) {
                                        c.ttsVoice = v || undefined;
                                        await saveChatState(s);
                                    }
                                }
                            }),
                            ...ttsRatePitchParts({
                                rate: newTtsRate ?? prefs.ttsRate ?? 1,
                                pitch: newTtsPitch ?? prefs.ttsPitch ?? 1,
                                onRate: async (v) => {
                                    newTtsRate = v;
                                    const s = await getChatState();
                                    const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                                    if (c) {
                                        c.ttsRate = v;
                                        await saveChatState(s);
                                    }
                                },
                                onPitch: async (v) => {
                                    newTtsPitch = v;
                                    const s = await getChatState();
                                    const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                                    if (c) {
                                        c.ttsPitch = v;
                                        await saveChatState(s);
                                    }
                                }
                            }),
                            ttsTestRow("nai-tts-char", async (phrase) => {
                                await speakVoiceText(phrase, { ttsVoice: newTtsVoice, ttsRate: newTtsRate, ttsPitch: newTtsPitch });
                            }),
                            api.v1.ui.part.text({ text: "Preferable Language and manner of speech", style: { fontSize: "0.8em", opacity: 0.7, margin: "4px 0px 0px" } }),
                    api.v1.ui.part.row({
                        style: { alignItems: "center", gap: "0", height: "32px", margin: "0", paddingRight: "4px" },
                        content: [
                            api.v1.ui.part.textInput({
                                initialValue: contact.replyLanguage || "",
                                placeholder: "e.g. Russian pre-revolutionary",
                                onChange: (val) => {
                                    newReplyLanguage = val;
                                    const s2 = getChatState().then(s => {
                                        const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                                        if (c) { c.replyLanguage = val.trim() || undefined; saveChatState(s); }
                                    });
                                },
                                style: PREF_LANG_INPUT_STYLE
                            }),
                            api.v1.ui.part.button({
                                iconId: "x", text: "",
                                style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "28px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                                callback: async () => {
                                    newReplyLanguage = "";
                                    const s = await getChatState();
                                    const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                                    if (c) { c.replyLanguage = undefined; await saveChatState(s); }
                                    if (modalHandle) modalHandle.close();
                                    await editContact({ ..._draftContact(), replyLanguage: undefined });
                                }
                            })
                        ]
                    })
                    ] : []),
                ]
            }),
            ] : []),
            // ── Save / Cancel ─────────────────────────────────────────────────
            api.v1.ui.part.row({
                style: { marginTop: "8px", marginBottom: "4px", justifyContent: "flex-end", gap: "8px" },
                content: [
                    api.v1.ui.part.button({
                        text: "❌ Cancel",
                        callback: async () => {
                            _relOtherKey = null; _relOtherFromDraft = ""; _relOtherToDraft = "";
                            if (modalHandle) modalHandle.close();
                            if (_cpView) await openCharacterPage(contact.lorebookId);
                        }
                    }),
                    api.v1.ui.part.button({
                        text: "✔️ Save Changes",
                        style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                        callback: async () => {
                            if (!newName.trim()) { api.v1.ui.toast("The name cannot be empty.", { type: "warning" }); return; }
                            const state = await getChatState();
                            const c = state.contacts.find(x => x.lorebookId === contact.lorebookId);
                            if (c) {
                                c.displayName = newName.trim();
                                c.charId = newCharId.trim() || cleanNameForContext(newName.trim()) || newName.trim();
                                c.fullName = newFullName.trim();
                                c.emojiType = newEmojiType === null ? undefined : newEmojiType;
                                c.emojiFrequency = newEmojiFreq;
                                c.appendLoreTraits = newAppendLore;
                                c.replyVerbosity = newVerbosity;
                                // 9.1.6: write it only when the player changed it, so an unset value keeps the default.
                                if (newAllowRoleplay !== roleplayOn(contact)) c.allowRoleplay = newAllowRoleplay;
                                c.enableVoice = newEnableVoice;
                                c.ttsVoice = newTtsVoice || undefined;
                                c.ttsRate = newTtsRate;
                                c.ttsPitch = newTtsPitch;
                                c.avatarColor = newAvatarColor;
                                c.imageNegativeTags = newNegativeTags.trim() || undefined;
                                c.styleOverride = newStyleOverride.trim() || undefined;
                                if (newGender) c.gender = newGender;
                                else delete c.gender;
                                if (_isUserSettings || c.lorebookId === PROTAGONIST_ID) {
                                    c.avatarDecryption = tempAvatarDecryption.trim() || undefined;
                                    // 8.71.0: only your own profile renames you; playing as a
                                    // character and saving them no longer overwrote your name.
                                    if (c.lorebookId === PROTAGONIST_ID) await savePrefs({ ...await getPrefs(), protagonistName: newName.trim() || "Player" });
                                }
                                await saveChatState(state);
                                void broadcastNaiphoneHostReady(undefined, true);   // 9.1.11: the apps read the new name
                                if (_saveOtherRelationship) await _saveOtherRelationship();
                                await _refreshEditContactOrigin();
                                if (modalHandle) { if (_cpView) modalHandle.close(); else modalHandle.finish(); }
                                if (_cpView) await openCharacterPage(contact.lorebookId);
                            }
                        }
                    })
                ]
            })
        ]
    });
}

