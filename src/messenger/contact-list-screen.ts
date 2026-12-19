// ── Messenger: contact list screen ──────────────────────────────────────────

// Builds the contact list screen: persona header, add/group/import buttons, and per-contact rows
// with avatar thumbnails, message/image counts, online status, and navigation controls.
var _contactListShown = 40;

const CONTACT_LIST_PAGE = 40;

// 8.71.0: one rule for which contacts the list shows (the arrows used another).
function isContactShownInList(c: ChatContact, personaId: string): boolean {
    if (c.lorebookId === personaId) return false;
    if (c.lorebookId === LOCATION_CHAT_ID) return false;  // 9.1.6: reached through its own button

    if (c.inContacts === false) return false;  // soft-deleted personal chat
    if (isEavesdropThread(c)) return true;     // listen-in threads: the player is not a member, still listed
    if (c.isGroup) {
        const mids = Array.isArray(c.memberIds) ? c.memberIds : [];
        if (mids.length === 0) return true;
        return mids.includes(personaId);
    }
    if (c.contactVisible === false) return false;  // hidden by visibility filter
    return true;
}

async function getContactListView(): Promise<UIPart[]> {
    const state = await getChatState();
    const currentPersonaName = await resolveDisplayName(state.currentPersonaId);
    
    // Protagonist avatar for header
    const _protoContactHdr = state.contacts.find(c => c.lorebookId === state.currentPersonaId);
    const _protoColorHdr   = _protoContactHdr ? await resolveAvatarColor(_protoContactHdr) : undefined;
    const _protoLetterHdr  = getFirstLetter(currentPersonaName);
    const _protoAvatarSrc  = _protoContactHdr?.avatar || makeAvatarSvg(_protoLetterHdr, 32, _protoColorHdr);

    const iconBtnStyle = { width: "40px", height: "40px", borderRadius: "50%", padding: "0", display: "flex", justifyContent: "center", alignItems: "center", flexShrink: 0 };
    // ── Contact list top strip — now delegated to buildPhoneStatusBar ──────────
    // showHome: true renders the Home icon leftmost in the right icon group.
    // Clock opens the clock modal and refreshes the contact list on close.
    // buildPhoneStatusBar now returns a single-element array (separator removed).
    const _contactsWeatherIconId = await getTempestShortcutIconId();
    const _contactsLastChatBtn = await buildLastConversationShortcutButton();
    const [contactListTopStrip] = await buildPhoneStatusBar({
        showClock: true,
        showHome:  true,
        extraLeft: [
            ...(_contactsLastChatBtn ? [_contactsLastChatBtn] : []),
            api.v1.ui.part.button({
                iconId: _contactsWeatherIconId,
                text: "",
                style: { width: "16px", minWidth: "16px", height: "16px", padding: "0", margin: "0", border: "none", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center" },
                callback: async () => { await renderPhoneWeather(); }
            })
        ],
        clockCallback: () => openClockModal(() => renderChatWindow(null, false)),
        onRefresh: () => renderChatWindow(null, false)
    });
    const headerRow = api.v1.ui.part.row({
        id: "chat-sim-contacts-pov-block",
        style: { alignItems: "center", margin: "0", padding: "0", justifyContent: "space-between", gap: "6px", border: "none" },
        content: [
                        api.v1.ui.part.image({ src: _protoAvatarSrc, style: { width: "32px", height: "32px", borderRadius: "50%", objectFit: "cover", flexShrink: "0", border: "none", boxShadow: "0 2px 8px rgba(0,0,0,0.35)", margin: "0" } }),
            api.v1.ui.part.button({
                text: currentPersonaName,
                style: { padding: "6px 10px", margin: "0", background: "rgba(0,100,200,0.2)", border: "none", flexGrow: 1, textAlign: "left", fontWeight: "bold", opacity: 0.5, pointerEvents: "none" },
                callback: async () => {}
            }),
            api.v1.ui.part.button({
                iconId: "logout", text: "Logout",
                style: { width: "72px", minWidth: "72px", height: "32px", borderRadius: "4px", padding: "0", margin: "0", display: "flex", justifyContent: "center", alignItems: "center", flexShrink: 0, gap: "4px", border: "none" },
                callback: () => switchPersonaModal()
            }),
            api.v1.ui.part.button({
                iconId: "help-circle", text: "Help",
                style: { width: "72px", minWidth: "72px", height: "32px", borderRadius: "4px", padding: "0", margin: "0", display: "flex", justifyContent: "center", alignItems: "center", flexShrink: 0, gap: "4px", border: "none" },
                callback: async () => { await openHelpModal(); }
            }),
            api.v1.ui.part.button({
                iconId: "menu", text: "",
                style: { width: "32px", height: "32px", borderRadius: "4px", padding: "0", margin: "0", display: "flex", justifyContent: "center", alignItems: "center", flexShrink: 0, border: "none" },
                callback: async () => {
                    if (state.currentPersonaId !== PROTAGONIST_ID) {
                        const povContact = state.contacts.find(c => c.lorebookId === state.currentPersonaId);
                        if (povContact) { await openCharacterPage(povContact.lorebookId); return; }
                    }
                    await openPlayerPage();
                }
            })
        ]
    });

    const allContactsNotCurrentPersona = state.contacts.filter(c => c.lorebookId !== state.currentPersonaId && c.lorebookId !== LOCATION_CHAT_ID);

    const visibleContacts = state.contacts.filter(c => isContactShownInList(c, state.currentPersonaId));

    const _contactsCtrlBtn = {
        margin: "0",
        gap: "4px",
        borderRadius: "16px",
        fontSize: "0.85em",
        height: "28px",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        border: "none"
    } as const;
    const contactsControlRow = api.v1.ui.part.row({
        id: "chat-sim-contacts-control-block",
        style: { margin: "0", padding: "0", gap: "4px", border: "none" },
        content: [
            api.v1.ui.part.button({
                iconId: "user", text: "Add Contact",
                style: { ..._contactsCtrlBtn, flexGrow: 1, padding: "0 8px" },
                callback: () => openAddContactsModal()
            }),
            api.v1.ui.part.button({
                iconId: "users", text: "New Group",
                style: { ..._contactsCtrlBtn, flexGrow: 1, padding: "0 8px" },
                callback: () => createGroupModal()
            }),
            api.v1.ui.part.button({
                iconId: "folder", text: "Load",
                style: { ..._contactsCtrlBtn, width: "72px", minWidth: "72px", padding: "0", flexShrink: 0 },
                callback: () => importChat()
            }),
            api.v1.ui.part.button({
                iconId: "filter", text: `${visibleContacts.length}/${allContactsNotCurrentPersona.length}`,
                style: { ..._contactsCtrlBtn, width: "auto", minWidth: "32px", padding: "0 6px", flexShrink: 0 },
                callback: async () => {
                    await openVisibilityModal();
                }
            })
        ]
    });

    // 9.1.6: the location chat button, only while a location app (Mapr) runs. The button is
    // the chat's only way in (the group is hidden from the list), so it shows the place and who is there.
    let _locBtnText = "\u{1F4CD} Location Chat";
    let _locCtxVisible = true;
    let _locUnread = 0;   // 9.1.11: the number on the Messenger icon counts this chat too
    const _locShown = (await locationChatAvailable()) && (await getPrefs()).hideLocationChat !== true;
    if (_locShown) {
        await syncLocationChat();
        const _ls = await getChatState();
        const _lg = _ls.contacts.find(c => c.lorebookId === LOCATION_CHAT_ID);
        if (_lg) {
            const _who = (_lg.memberIds || []).filter(id => id !== _ls.currentPersonaId && id !== PROTAGONIST_ID)
                .map(id => _ls.contacts.find(c => c.lorebookId === id)?.displayName || "").filter(Boolean);
            _locBtnText = `${_lg.displayName || _locBtnText} \u00b7 ${_who.length ? _who.join(", ") : "nobody here"}`;
            _locCtxVisible = _lg.contextVisible !== false;
            try {
                const _locTid = getThreadId(_ls.currentPersonaId, LOCATION_CHAT_ID, true);
                const _locSeen = await getUnreadSeen();
                _locUnread = countUnreadInThread(_ls.threads[_locTid], _locSeen.threads[_locTid], _ls.currentPersonaId, _locSeen.at[_locTid]);
            } catch { }
        }
    }
    const locationChatRow: UIPart | null = _locShown ? api.v1.ui.part.row({
        // 9.1.12: 8px, the same as the rows around it (the bridge removes the window's own border).
        style: { margin: "0", padding: "0 8px", gap: "4px", border: "none" },
        content: [
            api.v1.ui.part.button({
                text: _locBtnText,
                style: { ..._contactsCtrlBtn, flexGrow: 1, padding: "0 8px" },
                callback: () => openLocationChat()
            }),
            ...(_locUnread > 0 ? [api.v1.ui.part.text({ text: unreadBadgeText(_locUnread), style: { fontSize: "0.65em", fontWeight: "bold", lineHeight: "14px", minWidth: "14px", height: "14px", padding: "0 4px", borderRadius: "7px", background: "#ef4444", color: "#ffffff", textAlign: "center", alignSelf: "center", flexShrink: 0, margin: "0" } })] : []),
            // The same buttons as a contact row: context, scene, save, and hide in place of delete
            // (the chat is permanent).
            api.v1.ui.part.button({
                iconId: _locCtxVisible ? "eye" : "eye-off", text: "",
                style: { width: "24px", minWidth: "24px", height: "28px", padding: "0", flexShrink: 0, margin: "0", border: "none" },
                callback: async () => {
                    const s = await getChatState();
                    const c = s.contacts.find(x => x.lorebookId === LOCATION_CHAT_ID);
                    if (c) { c.contextVisible = !_locCtxVisible; await saveChatState(s); await renderChatWindow(null, false); }
                }
            }),
            api.v1.ui.part.button({
                iconId: "external-link", text: "",
                style: { width: "24px", minWidth: "24px", height: "28px", padding: "0", flexShrink: 0, margin: "0", border: "none" },
                callback: async () => {
                    const c = (await getChatState()).contacts.find(x => x.lorebookId === LOCATION_CHAT_ID);
                    if (c) await openStoryHubModal(c);
                }
            }),
            api.v1.ui.part.column({
                style: { gap: "2px", flexShrink: 0, alignSelf: "center", alignItems: "center" },
                content: [
                    api.v1.ui.part.button({
                        iconId: "save", text: "",
                        style: { width: "12px", minWidth: "12px", height: "12px", padding: "1px", fontSize: "0.5em", display: "flex", alignItems: "center", justifyContent: "center", margin: "0" },
                        callback: () => exportChat(LOCATION_CHAT_ID)
                    }),
                    api.v1.ui.part.button({
                        iconId: "delete", text: "",
                        style: { width: "12px", minWidth: "12px", height: "12px", padding: "1px", fontSize: "0.5em", display: "flex", alignItems: "center", justifyContent: "center", margin: "0" },
                        callback: () => confirmHideLocationChat()
                    })
                ]
            })
        ]
    }) : null;

    // Build avatar thumbnails per contact — uses module-level makeAvatarSvg
    const _allImgRequests: Record<string, any> = (await getImageRequestsByCategory()).messenger || {};
    const _relationships = await getRelationships();
    const _otherRelationshipColor = "rgba(147, 112, 219, 0.6)";
    const _relationshipColorByLabel: Record<string, string> = {
        FOE: "rgba(255, 107, 107, 0.6)",
        RIVAL: "rgba(250, 204, 21, 0.6)",
        STRANGER: "rgba(128, 128, 128, 0.6)",
        ACQUAINTED: "rgba(100, 200, 255, 0.6)",
        FRIEND: "rgba(100, 255, 100, 0.6)",
        FIANCE: "rgba(255, 158, 82, 0.6)",
        LOVER: "rgba(255, 122, 186, 0.6)",
        SPOUSE: "rgba(65, 105, 225, 0.6)",
        SIBLING: "rgba(208, 255, 0, 0.6)",
        ASSOCIATE: "rgba(168, 172, 180, 0.6)",
        PEER: "rgba(72, 220, 190, 0.6)",
    };
    const _getRelationshipBorderColor = (targetLorebookId: string): string | undefined => {
        const rel = findRelationship(state.currentPersonaId, targetLorebookId, _relationships)
            || findRelationship(targetLorebookId, state.currentPersonaId, _relationships);
        if (!rel || !rel.value) return undefined;
        const key = rel.value.trim().toUpperCase();
        return _relationshipColorByLabel[key] || _otherRelationshipColor;
    };

    const contactParts: UIPart[] = [];
    // Paged. Every row carries an avatar image and a dozen parts, and all of it
    // is rebuilt and sent to the page on each redraw. With a long contact list
    // that was most of the wait. The header count still shows the full total.
    // 9.1.1: unread counts.
    let _unreadSeen: UnreadSeen = { init: true, threads: {}, scrollrAt: 0, at: {} };
    let _unreadOk = false;
    try {
        _unreadSeen = await getUnreadSeen();
        _unreadOk = true;
        if (baselineUnreadSeen(_unreadSeen, state)) await saveUnreadSeen(_unreadSeen);
    } catch { }
    const _pagedContacts = visibleContacts.slice(0, _contactListShown);
    for (const contact of _pagedContacts) {
        const threadId = getThreadId(state.currentPersonaId, contact.lorebookId, !!contact.isGroup);
        const threadMsgs = state.threads[threadId] || [];
        const msgCount = threadMsgs.length;
        // Count messages that have an image request entry
        const imgCount = threadMsgs.filter(m => !!_allImgRequests[m.id]).length;
        const _msgBadgeColor = getMessageCountBadgeColor(msgCount);
        const _unread = !_unreadOk ? 0 : countUnreadInThread(threadMsgs, _unreadSeen.threads[threadId], state.currentPersonaId, _unreadSeen.at[threadId]);

        // buildAvatarImg: original v5.3.32 approach — api.v1.ui.part.image with SVG src.
        const buildAvatarImg = (src: string, last: boolean, borderColor?: string): UIPart =>
            api.v1.ui.part.image({ src, style: {
                width: "32px", height: "32px", borderRadius: "50%", objectFit: "cover",
                flexShrink: "0", outline: borderColor ? `2px solid ${borderColor}` : "none",
                boxShadow: "rgba(0, 0, 0, 1) 0px 2px 4px",
                marginRight: last ? "0" : "-18px", position: "relative"
            }});

        let avatarImgs: UIPart[];
        let avatarControl: UIPart;
        if (contact.isGroup && contact.memberIds && contact.memberIds.length > 0) {
            const shownIds = contact.memberIds.filter(id => id !== state.currentPersonaId && !isDeletedContact(state, id));
            avatarImgs = await Promise.all(shownIds.map(async (memberId, i) => {
                const member = state.contacts.find(c => c.lorebookId === memberId);
                const color = member ? await resolveAvatarColor(member) : undefined;
                const _mLetter = getFirstLetter(member?.displayName || "?");
                const src = member?.avatar || makeAvatarSvg(_mLetter, 32, color);
                return buildAvatarImg(src, i === shownIds.length - 1, _getRelationshipBorderColor(memberId));
            }));
            avatarControl = api.v1.ui.part.row({ style: { alignItems: "center", flexShrink: 0, border: "none" }, content: avatarImgs });
        } else {
            const color = await resolveAvatarColor(contact);
            const _cLetter = getFirstLetter(contact.displayName || "?");
            const src = contact.avatar || makeAvatarSvg(_cLetter, 32, color);
            const _relationshipBorderColor = _getRelationshipBorderColor(contact.lorebookId);
            avatarImgs = [buildAvatarImg(src, true, _relationshipBorderColor)];
            avatarControl = api.v1.ui.part.box({
                style: {
                    position: "relative",
                    width: "32px",
                    minWidth: "32px",
                    height: "32px",
                    margin: "0",
                    padding: "0",
                    flexShrink: 0,
                    border: "none"
                },
                content: [
                    api.v1.ui.part.image({ src, style: {
                        width: "32px",
                        height: "32px",
                        borderRadius: "50%",
                        objectFit: "cover",
                        outline: _relationshipBorderColor ? `2px solid ${_relationshipBorderColor}` : "none",
                        boxShadow: "rgba(0, 0, 0, 1) 0px 2px 4px",
                        margin: "0",
                        padding: "0"
                    }}),
                    api.v1.ui.part.button({
                        text: "",
                        style: {
                            position: "absolute",
                            top: "0",
                            left: "0",
                            width: "32px",
                            minWidth: "32px",
                            height: "32px",
                            padding: "0",
                            margin: "0",
                            border: "none",
                            borderRadius: "50%",
                            background: "transparent",
                            opacity: "0",
                            outline: "none",
                            boxShadow: "none"
                        },
                        callback: async () => {
                            const freshState = await getChatState();
                            const freshContact = freshState.contacts.find(c => c.lorebookId === contact.lorebookId);
                            if (freshContact) await editContactFull(freshContact);
                        }
                    })
                ]
            });
        }

        const idx = visibleContacts.indexOf(contact);
        const isFirst = idx === 0;
        const isLast  = idx === visibleContacts.length - 1;
        const ctxVisible = contact.contextVisible !== false; // default true

        const miniBtn = (iconId: IconId, disabled: boolean, cb: () => void): UIPart =>
            api.v1.ui.part.button({
                text: "",
                iconId,
                style: { width: "16px", minWidth: "16px", height: "32px", padding: "0", fontSize: "0.7em",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    opacity: disabled ? "0.3" : "1", margin: "0", border: "none" },
                callback: disabled ? () => {} : cb
            });

        contactParts.push(api.v1.ui.part.row({
            style: { margin: "0", padding: "0", alignItems: "center", gap: "4px" },
            content: [
                avatarControl,
                api.v1.ui.part.button({
                    text: contact.displayName,
                    callback: async () => {
                        const _c = await getAppCache();
                        if (!_c.chat_sim_force_scroll_bottom) _c.chat_sim_force_scroll_bottom = {};
                        _c.chat_sim_force_scroll_bottom[contact.lorebookId] = true;
                        await saveAppCache(_c);
                        await renderChatWindow(contact.lorebookId, false);
                    },
                    style: { flexGrow: 1, textAlign: "left", height: "32px", margin: "0", padding: "8px 36px 8px 12px", border: "none", color: isThreadRealismEnabled(state, threadId) ? "#f59e0b" : undefined }
                }),
                // Vertical badge column: ✉️ count on top, 🖼️ count below
                api.v1.ui.part.column({
                    style: { alignItems: "flex-end", justifyContent: "center", gap: "4px", margin: "0", padding: "0", marginLeft: "-44px", marginRight: "4px", pointerEvents: "none", flexShrink: 0, width: "36px", minWidth: "36px" },
                    content: [
                        api.v1.ui.part.row({
                            style: { alignItems: "center", gap: "6px", justifyContent: "flex-end", pointerEvents: "none", marginTop: "0", marginBottom: "0" },
                            content: [
                                // 9.1.1: unread messages show as a red count in place of the total.
                                _unread > 0
                                    ? api.v1.ui.part.text({ text: unreadBadgeText(_unread), style: { fontSize: "0.65em", fontWeight: "bold", lineHeight: "14px", minWidth: "14px", height: "14px", padding: "0 4px", borderRadius: "7px", background: "#ef4444", color: "#ffffff", textAlign: "center", pointerEvents: "none", margin: "0" } })
                                    : api.v1.ui.part.text({ text: msgCount > 0 ? `${msgCount}` : "", style: { fontSize: "0.6em", opacity: msgCount > 0 ? "0.75" : "0", lineHeight: "1", color: _msgBadgeColor || "inherit", pointerEvents: "none", margin: "0" } }),
                                api.v1.ui.part.button({ iconId: "mail", text: "", style: { width: "10px", minWidth: "10px", height: "10px", padding: "0", margin: "0", background: "transparent", border: "none", opacity: msgCount > 0 ? "0.6" : "0", pointerEvents: "none", fontSize: "0.5em" }, callback: async () => {} })
                            ]
                        }),
                        api.v1.ui.part.row({
                            style: { alignItems: "center", gap: "6px", justifyContent: "flex-end", pointerEvents: "none", marginTop: "0", marginBottom: "0" },
                            content: [
                                api.v1.ui.part.text({ text: imgCount > 0 ? `${imgCount}` : "", style: { fontSize: "0.6em", opacity: imgCount > 0 ? "0.75" : "0", lineHeight: "1", pointerEvents: "none", margin: "0" } }),
                                api.v1.ui.part.button({ iconId: "image", text: "", style: { width: "10px", minWidth: "10px", height: "10px", padding: "0", margin: "0", background: "transparent", border: "none", opacity: imgCount > 0 ? "0.6" : "0", pointerEvents: "none", fontSize: "0.5em" }, callback: async () => {} })
                            ]
                        })
                    ]
                }),
                api.v1.ui.part.button({
                    iconId: ctxVisible ? "eye" : "eye-off", text: "",
                    style: { width: "24px", minWidth: "24px", height: "32px", padding: "0", flexShrink: 0,
                        display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1em", margin: "0", border: "none" },
                    callback: async () => {
                        const s = await getChatState();
                        const c = s.contacts.find(x => x.lorebookId === contact.lorebookId);
                        if (c) { c.contextVisible = !ctxVisible; await saveChatState(s); await renderChatWindow(null, false); }
                    }
                }),
                api.v1.ui.part.button({
                    iconId: "external-link", text: "",
                    style: { width: "24px", minWidth: "24px", height: "32px", padding: "0", flexShrink: 0,
                        display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1em", margin: "0", border: "none" },
                    callback: async () => { await openStoryHubModal(contact); }
                
                }),
                miniBtn("arrow-up", isFirst, async () => {
                    const s = await getChatState();
                    // 8.71.0: the same list as on screen, and the position looked up now.
                    const allVisible = s.contacts.filter(c => isContactShownInList(c, s.currentPersonaId));
                    const _curIdx = allVisible.findIndex(c => c.lorebookId === contact.lorebookId);
                    const ri = s.contacts.indexOf(s.contacts.find(c => c.lorebookId === contact.lorebookId)!);
                    const prevVisible = _curIdx > 0 ? allVisible[_curIdx - 1] : null;
                    if (!prevVisible) return;
                    const rp = s.contacts.indexOf(s.contacts.find(c => c.lorebookId === prevVisible.lorebookId)!);
                    if (ri >= 0 && rp >= 0) { [s.contacts[ri], s.contacts[rp]] = [s.contacts[rp], s.contacts[ri]]; }
                    await saveChatState(s); await renderChatWindow(null, false);
                }),
                miniBtn("arrow-down", isLast, async () => {
                    const s = await getChatState();
                    // 8.71.0: the same list as on screen, and the position looked up now.
                    const allVisible = s.contacts.filter(c => isContactShownInList(c, s.currentPersonaId));
                    const _curIdx = allVisible.findIndex(c => c.lorebookId === contact.lorebookId);
                    const ri = s.contacts.indexOf(s.contacts.find(c => c.lorebookId === contact.lorebookId)!);
                    const nextVisible = _curIdx >= 0 ? allVisible[_curIdx + 1] : null;
                    if (!nextVisible) return;
                    const rn = s.contacts.indexOf(s.contacts.find(c => c.lorebookId === nextVisible.lorebookId)!);
                    if (ri >= 0 && rn >= 0) { [s.contacts[ri], s.contacts[rn]] = [s.contacts[rn], s.contacts[ri]]; }
                    await saveChatState(s); await renderChatWindow(null, false);
                }),
                // 💾 / 🗑️ stacked action buttons, centred in the row
                api.v1.ui.part.column({
                    style: { gap: "4px", flexShrink: 0, alignSelf: "center", alignItems: "center" },
                    content: [
                        api.v1.ui.part.button({
                            iconId: "save", text: "",
                            style: { width: "12px", minWidth: "12px", height: "14px", padding: "1px",
                                fontSize: "0.5em", display: "flex", alignItems: "center", justifyContent: "center", margin: "0" },
                            callback: () => exportChat(contact.lorebookId)
                        }),
                        api.v1.ui.part.button({
                            iconId: "delete", text: "",
                            style: { width: "12px", minWidth: "12px", height: "14px", padding: "1px",
                                fontSize: "0.5em", display: "flex", alignItems: "center", justifyContent: "center", margin: "0" },
                            callback: () => confirmDeleteContact(contact.lorebookId)
                        })
                    ]
                })
            ]
        }));
    }

    const contactsListBox = api.v1.ui.part.box({
        id: "chat-sim-contacts-list",
        style: {
            display: "flex",
            flexDirection: "column",
            flexGrow: 1,
            minHeight: 0,
            overflowY: "auto",
            margin: "-2px 0 0 0",
            padding: "2px 8px 8px 8px",
            gap: "4px",
            border: "none"
        },
        content: visibleContacts.length > _pagedContacts.length ? [
            ...contactParts,
            api.v1.ui.part.button({
                text: `Show ${Math.min(CONTACT_LIST_PAGE, visibleContacts.length - _pagedContacts.length)} more (${visibleContacts.length - _pagedContacts.length} hidden)`,
                style: { width: "100%", margin: "6px 0 2px" },
                callback: async () => { _contactListShown += CONTACT_LIST_PAGE; await renderChatWindow(null, false); }
            }),
            api.v1.ui.part.button({
                text: "Show all",
                style: { width: "100%", margin: "0 0 6px", opacity: "0.8" },
                callback: async () => { _contactListShown = 100000; await renderChatWindow(null, false); }
            })
        ] : contactParts
    });

    return [
        api.v1.ui.part.box({
            style: {
                display: "flex",
                flexDirection: "column",
                height: "100%",
                minHeight: 0,
                overflow: "hidden",
                margin: "0",
                padding: "0",
                gap: "8px",
                border: "none",
                borderRadius: "0"
            },
            content: [
                contactListTopStrip,
                headerRow,
                contactsControlRow,
                ...(locationChatRow ? [locationChatRow] : []),
                contactsListBox
            ]
        })
    ];
}


