// ── Lustron: background activity & window ───────────────────────────────────

function lustronCreatorEligibleForBackground(creatorId: string, creator: LustronCreator, _personaId: string): boolean {
    if (creatorId === _personaId) return false;   // 8.71.0: whoever you are playing does not post on their own
    if (!lustronCreatorIsActive(creator)) return false;
    const posts = creator.posts || [];
    if (posts.length) {
        const last = posts[posts.length - 1];
        if (last.type === "poll" && lustronPollIsOpen(last)) return false;
    }
    if (lustronCountUnviewedPosts(creator) > 2) return false;
    return true;
}

async function triggerBackgroundLustronActivity(probabilityFactor: number): Promise<boolean> {
    const adultContentEnabled = (await getConfigValue("enable_adult_content")) === true;
    if (!adultContentEnabled) return false;
    const prefs = await getPrefs();
    if ((prefs as any).enableLustronActivity === false) return false;
    if (anyGenerationInProgress()) return false;
    const lustronRate = normalizeActivityRate((prefs as any).lustronActivityRate);
    const adjustedFactor = probabilityFactor * (lustronRate / 100);
    const roll = api.v1.random.int(1, 100);
    if (roll > Math.min(100, 3 * adjustedFactor)) return false;

    const data = await getLustronData();
    const creatorIds = Object.keys(data.creators || {});
    if (!creatorIds.length) return false;
    const chatState = await getChatState();
    const adultSources = await loadAdultCheckSources();
    const personaId = chatState.currentPersonaId;
    const eligible = creatorIds.filter(id => {
        const c = chatState.contacts.find(ct => ct.lorebookId === id);
        const creator = data.creators[id];
        if (!c || !creator || !isLustronBackgroundActivityEligible(c)) return false;
        // 9.1.11: re-check adult status on existing creators.
        if (!isContactKnownAdultSync(id, adultSources)) return false;
        return lustronCreatorEligibleForBackground(id, creator, personaId);
    });
    // Recent posts that still have room for comments, from creators open to background activity.
    const commentTargets: Array<{ creatorId: string; postId: string }> = [];
    for (const id of creatorIds) {
        const cc = chatState.contacts.find(ct => ct.lorebookId === id);
        const creatorRec = data.creators[id];
        if (id === personaId || !cc || !creatorRec || !isLustronBackgroundActivityEligible(cc) || !lustronCreatorIsActive(creatorRec) || !isContactKnownAdultSync(id, adultSources)) continue;
        for (const p of (creatorRec.posts || []).slice(-6)) {
            if ((p.comments || []).length < LUSTRON_BG_COMMENT_MAX) commentTargets.push({ creatorId: id, postId: p.id });
        }
    }
    if (commentTargets.length > 0 && (eligible.length === 0 || api.v1.random.int(1, 100) <= LUSTRON_BG_COMMENT_CHANCE)) {
        const target = commentTargets[api.v1.random.int(0, commentTargets.length - 1)];
        _isLustronBusy = true;
        try {
            const added = await generateLustronComment(target.creatorId, target.postId);
            if (added) await lustronRerender(); return added;
        } catch {
            return false;
        } finally {
            _isLustronBusy = false;
        }
    }
    if (!eligible.length) return false;
    const pick = eligible[api.v1.random.int(0, eligible.length - 1)];
    _isLustronBusy = true;
    try {
        await lustronGeneratePost(pick, true);
        if (_currentScreen === "lustron") await renderLustronWindow();
        return true;
    } catch {
        return false;
    } finally {
        _isLustronBusy = false;
    }
}

async function renderLustronWindow(): Promise<void> {
    const _suppressViewBump = _lustronSuppressViewBump;
    _lustronSuppressViewBump = false;
    await notifyActiveExternalAppOnLeave("lustron");
    const lustronReentry = _currentScreen !== "lustron";
    if (lustronReentry) _lustronDeleteConfirmPostId = null;   // 8.71.0
    // Myrmex's debug button is kept, not deleted — it is genuinely useful when
    // working on Lustron. It just should not ship switched on.
    const _lustronDebugOn = (await getConfigValue("lustron_debug")) === true;
    const adultContentEnabled = (await getConfigValue("enable_adult_content")) === true;
    if (!adultContentEnabled) {
        api.v1.ui.toast("Adult content is disabled.", { type: "warning" });
        await renderPhoneHome();
        return;
    }

    const chatState = await getChatState();
    let data = await getLustronData();
    const clickrData = await getClickrData();
    const _lustronEdit = await getSocialEditMode();
    const lustronBalanceLabel = lustronClickrPointsToDollarLabel(clickrData.clickrScore || 0);
    const creatorIds = lustronSortCreatorIds(data);
    const personaId = chatState.currentPersonaId;
    const feedCreatorIds = creatorIds.filter(id => id !== personaId);

    if (_lustronOpenCreatorId && data.creators[_lustronOpenCreatorId] && _lustronOpenCreatorId !== personaId) {
        _lustronActiveCreatorId = _lustronOpenCreatorId;
        _lustronFeedCycleIdx = feedCreatorIds.indexOf(_lustronOpenCreatorId);
        _lustronOpenCreatorId = null;
    } else if (lustronReentry) {
        _lustronOpenCreatorId = null;
        const newestId = lustronCreatorIdWithNewestPost(data, [personaId]);
        if (newestId) {
            _lustronActiveCreatorId = newestId;
            _lustronFeedCycleIdx = feedCreatorIds.indexOf(newestId);
        } else if (!_lustronActiveCreatorId && feedCreatorIds.length) {
            _lustronActiveCreatorId = feedCreatorIds[0];
            _lustronFeedCycleIdx = 0;
        }
    }

    if (_lustronActiveCreatorId === personaId) {
        _lustronActiveCreatorId = null;
        _lustronFeedCycleIdx = -1;
    } else if (_lustronActiveCreatorId && !data.creators[_lustronActiveCreatorId]) {
        _lustronActiveCreatorId = null;
        _lustronFeedCycleIdx = -1;
    } else if (_lustronActiveCreatorId) {
        const syncIdx = feedCreatorIds.indexOf(_lustronActiveCreatorId);
        if (syncIdx >= 0) _lustronFeedCycleIdx = syncIdx;
    }

    const _lustronLastChatBtn = await buildLastConversationShortcutButton();
    const lustronStatusBar = await buildPhoneStatusBar({
        showClock: true,
        showHome: true,
        extraRight: _lustronLastChatBtn ? [_lustronLastChatBtn] : [],
        onRefresh: () => renderLustronWindow()
    });

    const avatarStrip: UIPart[] = [];

    for (const cid of creatorIds) {
        if (cid === personaId) continue;
        const cContact = chatState.contacts.find(c => c.lorebookId === cid);
        const cName = data.creators[cid]?.name || await resolveDisplayName(cid);
        const cColor = cContact ? await resolveAvatarColor(cContact) : undefined;
        const cAvatar = cContact?.avatar || makeAvatarSvg(getFirstLetter(cName), 48, cColor);
        const isSelected = cid === _lustronActiveCreatorId;
        const subscribed = lustronCreatorIsActive(data.creators[cid]);
        avatarStrip.push(buildLustronAvatarButton(
            `lustron-avatar-${cid}`,
            cAvatar,
            isSelected ? "2px solid #DC143C" : "2px solid transparent",
            async () => {
                _lustronActiveCreatorId = cid;
                _lustronFeedCycleIdx = feedCreatorIds.indexOf(cid);
                await renderLustronWindow();
            },
            !subscribed
        ));
    }

    if (_lustronPendingCreatorId && !data.creators[_lustronPendingCreatorId]) {
        avatarStrip.push(buildLustronAvatarPendingSlot(_lustronPendingCreatorId));
    }

    avatarStrip.push(api.v1.ui.part.button({
        id: "lustron-search-btn",
        text: "🔎",
        disabled: anyGenerationInProgress() || !!_lustronPendingCreatorId,
        style: {
            width: "48px", minWidth: "48px", maxWidth: "48px", height: "48px", flexShrink: "0",
            borderRadius: "24px", padding: "0", margin: "0",
            background: "#ffffff", color: "#333", fontSize: "1.3em",
            border: "none",
            display: "flex", alignItems: "center", justifyContent: "center",
            opacity: (anyGenerationInProgress() || _lustronPendingCreatorId) ? "0.45" : "1",
            pointerEvents: (anyGenerationInProgress() || _lustronPendingCreatorId) ? "none" : "auto"
        },
        callback: async () => {
            if (anyGenerationInProgress() || _lustronPendingCreatorId) return;
            await openLustronSearchProfileModal();
        }
    }));

    // 8.71.0: views go up when you arrive at an account, not on every redraw.
    if (_lustronActiveCreatorId && data.creators[_lustronActiveCreatorId] && !_suppressViewBump && (lustronReentry || _lustronLastVisitedCreatorId !== _lustronActiveCreatorId)) {
        data = await lustronPersistFeedVisit(_lustronActiveCreatorId);
    }
    _lustronLastVisitedCreatorId = _lustronActiveCreatorId;

    let activeCreator = _lustronActiveCreatorId ? data.creators[_lustronActiveCreatorId] : null;
    // 8.56.0: with free access, stories open by themselves. Photos open with
    // one free tap, so a long feed does not set off a pile of generations.
    const _lustronFree = await lustronHasFreeAccess(activeCreator);
    // 8.71.0: shown open while free access is on, but not saved as bought, so
    // turning free access off locks them again.
    _lustronTierNames = activeCreator && Array.isArray((activeCreator as any).tiers) ? (activeCreator as any).tiers.map(String) : [];
    const posts = activeCreator ? [...(activeCreator.posts || [])].reverse() : [];
    const postParts: UIPart[] = [];

    for (const post of posts) {
        const creatorId = _lustronActiveCreatorId!;
        const cContact = chatState.contacts.find(c => c.lorebookId === creatorId);
        const displayName = activeCreator?.name || await resolveDisplayName(creatorId);
        const handle = lustronHandleFromName(displayName);
        const avColor = cContact ? await resolveAvatarColor(cContact) : undefined;
        const avSrc = cContact?.avatar || makeAvatarSvg(getFirstLetter(displayName), 36, avColor);

        const postSections: UIPart[] = [
            api.v1.ui.part.row({
                id: `lustron-post-header-${post.id}`,
                style: {
                    background: "#ffffff", padding: "4px 8px 4px 6px", alignItems: "center", gap: "8px",
                    margin: "0", width: "100%", boxSizing: "border-box" as const, flexShrink: "0"
                },
                content: [
                    api.v1.ui.part.image({ src: avSrc, style: { width: "36px", height: "36px", borderRadius: "18px", flexShrink: "0", pointerEvents: "none" } }),
                    api.v1.ui.part.column({
                        style: { flexGrow: "1", minWidth: 0, margin: "0", gap: "0", padding: "0", overflow: "hidden" },
                        content: [
                            api.v1.ui.part.text({
                                text: displayName,
                                style: {
                                    margin: "0", fontWeight: "bold", color: "#222", fontSize: "0.9em",
                                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: "0", width: "100%"
                                }
                            }),
                            api.v1.ui.part.text({
                                text: `@${handle}`,
                                style: {
                                    margin: "0", color: "#888", fontSize: "0.75em", lineHeight: "1.2em",
                                    textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: "0", width: "100%"
                                }
                            })
                        ]
                    }),
                    api.v1.ui.part.column({
                        style: { alignItems: "flex-end", flexShrink: "0", margin: "0", padding: "0", gap: "2px" },
                        content: [
                            api.v1.ui.part.text({
                                text: `Views: ${post.views || 0}`,
                                style: { margin: "0", color: "#999", fontSize: "0.72em", flexShrink: "0" }
                            }),
                            api.v1.ui.part.row({
                                style: { alignItems: "center", gap: "4px", margin: "0", padding: "0" },
                                content: [
                                    ...(_lustronDeleteConfirmPostId === post.id ? [api.v1.ui.part.text({
                                        text: "delete?",
                                        style: { margin: "0", color: "#aa4444", fontSize: "0.72em", flexShrink: "0" }
                                    }), api.v1.ui.part.button({
                                        // 8.71.0: a way back out of "delete?"
                                        id: `lustron-post-del-cancel-${post.id}`,
                                        iconId: "x", text: "",
                                        style: { width: "18px", height: "18px", minWidth: "18px", padding: "0", margin: "0", border: "none", background: "transparent", color: "#aa4444" },
                                        callback: async () => { _lustronDeleteConfirmPostId = null; await renderLustronWindow(); }
                                    })] : []),
                                    ...((_lustronDebugOn || _lustronEdit) ? [api.v1.ui.part.button({
                                        id: `lustron-post-edit-${post.id}`,
                                        iconId: "pen-tool",
                                        text: "",
                                        style: {
                                            width: "20px", minWidth: "20px", height: "20px", padding: "0", margin: "0",
                                            border: "none", background: "transparent", color: "#999", fontSize: "0.9em",
                                            display: "flex", alignItems: "center", justifyContent: "center"
                                        },
                                        callback: async () => { await openLustronEditPostModal(creatorId, post.id); }
                                    })] : []),
                                    api.v1.ui.part.button({
                                        id: `lustron-post-delete-${post.id}`,
                                        iconId: "eye-off",
                                        text: "",
                                        style: {
                                            width: "20px", minWidth: "20px", height: "20px", padding: "0", margin: "0",
                                            border: "none", background: "transparent", color: "#999", fontSize: "0.9em",
                                            display: "flex", alignItems: "center", justifyContent: "center"
                                        },
                                        callback: async () => {
                                            if (_lustronDeleteConfirmPostId !== post.id) {
                                                _lustronDeleteConfirmPostId = post.id;
                                                await renderLustronWindow();
                                                return;
                                            }
                                            _lustronDeleteConfirmPostId = null;
                                            await lustronDeletePost(creatorId, post.id);
                                            await renderLustronWindow();
                                        }
                                    })
                                ]
                            })
                        ]
                    })
                ]
            })
        ];

        if (post.type === "story" && !post.unlocked && !_lustronFree && post.text) {
            postSections.push(api.v1.ui.part.box({
                id: `lustron-story-body-${post.id}`,
                style: {
                    position: "relative", width: "100%", margin: "0", padding: "0",
                    border: "none", borderRadius: "0", background: "transparent",
                    overflow: "hidden", boxSizing: "border-box" as const
                },
                content: [
                    api.v1.ui.part.text({
                        id: `lustron-post-text-${post.id}`,
                        text: post.text,
                        style: { margin: "0", padding: "4px 8px", lineHeight: "1.2", whiteSpace: "pre-wrap", color: "rgb(160 60 60)", fontSize: "0.9em" }
                    }),
                    buildLustronStoryLockedOverlay(post.id, post.spiciness, _lustronFree ? 0 : post.price, async () => {
                        if (await lustronUnlockPost(creatorId, post)) await renderLustronWindow();
                    })
                ]
            }));
        } else if (post.text && (post.unlocked || _lustronFree || post.type === "poll" || post.type === "image")) {
            postSections.push(api.v1.ui.part.text({
                id: `lustron-post-text-${post.id}`,
                text: post.text,
                style: { margin: "0", padding: "4px 8px", lineHeight: "1.2", whiteSpace: "pre-wrap", color: "rgb(160 60 60)", fontSize: "0.9em" }
            }));
        }

        if (post.type === "image") {
            const postAspect = post.aspect || "v";
            if (!post.unlocked) {
                postSections.push(buildLustronLockedImagePlaceholder(post.id, post.spiciness, _lustronFree ? 0 : post.price, postAspect, async () => {
                    if (await lustronUnlockPost(creatorId, post)) await renderLustronWindow();
                }));
            } else {
                postSections.push(await buildLustronUnlockedImageCard(post, creatorId));
            }
        }

        if (post.type === "poll" && post.content && typeof post.content === "object") {
            postSections.push(buildLustronPollSection(post, creatorId));
        }
        postSections.push(await buildLustronCommentSection(post, creatorId, chatState));

        postParts.push(api.v1.ui.part.column({
            id: `lustron-post-${post.id}`,
            style: {
                margin: "10px auto", maxWidth: "340px", width: "calc(100% - 32px)",   // 8.71.0: was 260px wide
                background: "rgba(255,255,255,0.55)", backdropFilter: "blur(8px)",
                borderRadius: "10px", overflow: "hidden",
                boxShadow: "0 2px 10px rgba(120, 40, 40, 0.14)",
                boxSizing: "border-box" as const, padding: "0", gap: "0",
                flexShrink: "0", flexGrow: "0", alignSelf: "center", minHeight: "auto"
            },
            content: postSections
        }));
    }

    _currentScreen = "lustron";
    await openMainPhoneWindow({
        id: "chat-sim-main-window",
        title: "🍓 Lustron",
        defaultWidth: 380, defaultHeight: 600, resizable: true,
        content: [
            api.v1.ui.part.column({
                id: "lustron-root",
                style: { height: "100%", display: "flex", flexDirection: "column", position: "relative" },
                content: [
                    api.v1.ui.part.column({ id: "lustron-status-bar", style: { flexShrink: "0" }, content: lustronStatusBar }),
                    api.v1.ui.part.column({
                        id: "lustron-body",
                        style: { flexGrow: "1", overflow: "hidden", position: "relative", display: "flex", flexDirection: "column" },
                        content: [
                            api.v1.ui.part.image({
                                id: "lustron-bg",
                                src: lustronBackgroundSvg(),
                                style: { position: "absolute", top: "0", left: "0", right: "0", bottom: "0", width: "100%", height: "100%", objectFit: "cover", zIndex: "0", pointerEvents: "none" }
                            }),
                            api.v1.ui.part.row({
                                id: "lustron-title-bar",
                                style: {
                                    position: "relative", zIndex: "2", minHeight: "36px", width: "100%",
                                    background: "#ffffff", alignItems: "center", justifyContent: "space-between",
                                    padding: "0 8px 0 12px", margin: "0", flexShrink: "0", gap: "8px"
                                },
                                content: [
                                    api.v1.ui.part.text({
                                        id: "lustron-title-text",
                                        text: "𝕷𝖚𝖘𝖙𝖗𝖔𝖓",
                                        style: { margin: "0", color: "#DC143C", fontWeight: "bold", fontSize: "2em", flexShrink: "0" }
                                    }),
                                    api.v1.ui.part.row({
                                        id: "lustron-title-actions",
                                        style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexShrink: "0" },
                                        content: [
                                            api.v1.ui.part.button({
                                                id: "lustron-gen-btn",
                                                text: "gen",
                                                style: {
                                                    padding: "2px 8px", margin: "0", fontSize: "0.75em",
                                                    border: "1px solid #DC143C", borderRadius: "12px", background: "transparent", color: "#DC143C"
                                                },
                                                callback: async () => {
                                                    if (!_lustronActiveCreatorId) {
                                                        api.v1.ui.toast("No profile selected.", { type: "warning" });
                                                        return;
                                                    }
                                                    if (anyGenerationInProgress()) return;
                                                    if (isDeletedContact(await getChatState(), _lustronActiveCreatorId)) {
                                                        api.v1.ui.toast("They are not in your contacts any more. Add them again first.", { type: "warning" });
                                                        return;
                                                    }
                                                    _isLustronBusy = true;
                                                    try {
                                                        await lustronGeneratePost(_lustronActiveCreatorId, false);
                                                    } catch (e) {
                                                        api.v1.ui.toast(`Generation failed: ${String(e).slice(0, 120)}`, { type: "error" });
                                                    } finally {
                                                        _isLustronBusy = false;
                                                        if (_currentScreen === "lustron") await renderLustronWindow();
                                                    }
                                                }
                                            }),
                                            api.v1.ui.part.button({
                                                id: "lustron-content-btn",
                                                text: "content",
                                                style: {
                                                    padding: "2px 8px", margin: "0", fontSize: "0.75em",
                                                    border: "1px solid #DC143C", borderRadius: "12px", background: "transparent", color: "#DC143C"
                                                },
                                                callback: async () => { await openLustronContentModal(); }
                                            }),
                                            ...(_lustronDebugOn ? [api.v1.ui.part.button({
                                                id: "lustron-debug-btn",
                                                text: "debug",
                                                style: {
                                                    padding: "2px 8px", margin: "0", fontSize: "0.75em",
                                                    border: "1px solid #DC143C", borderRadius: "12px", background: "transparent", color: "#DC143C"
                                                },
                                                callback: async () => { await openLustronDebugModal(); }
                                            })] : []),
                                            api.v1.ui.part.text({
                                                id: "lustron-balance-label",
                                                text: lustronBalanceLabel,
                                                style: {
                                                    margin: "0", padding: "0 2px 0 0", fontSize: "0.85em", fontWeight: "bold",
                                                    color: "#DC143C", flexShrink: "0", lineHeight: "1"
                                                }
                                            }),
                                            api.v1.ui.part.button({
                                                id: "lustron-at-sign-btn",
                                                iconId: "at-sign",
                                                text: "",
                                                style: {
                                                    width: "28px", minWidth: "28px", height: "28px", borderRadius: "14px",
                                                    padding: "0", margin: "0", display: "flex", alignItems: "center", justifyContent: "center",
                                                    border: "1px solid #DC143C", background: "transparent", color: "#DC143C"
                                                },
                                                callback: async () => { await openLustronCreatorsManageModal(); }
                                            })
                                        ]
                                    })
                                ]
                            }),
                            api.v1.ui.part.box({
                                id: "lustron-avatar-strip-outer",
                                style: {
                                    position: "relative", zIndex: "2", height: "64px", width: "100%",
                                    overflowX: "auto", overflowY: "hidden", flexShrink: "0",
                                    margin: "0", padding: "0", border: "none", borderRadius: "0",
                                    background: "rgba(255,255,255,0.5)"
                                },
                                content: [
                                    api.v1.ui.part.row({
                                        id: "lustron-avatar-strip",
                                        style: {
                                            display: "inline-flex", flexDirection: "row", alignItems: "center",
                                            justifyContent: "flex-start", flexWrap: "nowrap", gap: "8px",
                                            height: "64px", width: "max-content", minWidth: "min-content",
                                            padding: "8px 10px", margin: "0", boxSizing: "border-box" as const
                                        },
                                        content: avatarStrip
                                    })
                                ]
                            }),
                            api.v1.ui.part.column({
                                id: "lustron-feed",
                                style: {
                                    position: "relative", zIndex: "1", flexGrow: "1", flexShrink: "1",
                                    minHeight: "0", overflowY: "auto", overflowX: "hidden",
                                    padding: "4px 0 16px 0", display: "flex", flexDirection: "column",
                                    alignItems: "stretch"
                                },
                                content: [
                                    ...(activeCreator && _lustronActiveCreatorId ? [api.v1.ui.part.button({
                                            id: "lustron-profile-link",
                                            text: `\u24d8  View @${lustronHandleFromName(activeCreator.name || "")}'s profile`,
                                            style: {
                                                width: "100%", height: "28px", padding: "0", margin: "0 0 2px 0", flexShrink: "0",
                                                background: "transparent", border: "none", color: "#aa3355",
                                                fontSize: "0.8em", textAlign: "center",
                                                display: "flex", alignItems: "center", justifyContent: "center"
                                            },
                                            callback: async () => { await openLustronCreatorProfileModal(_lustronActiveCreatorId!); }
                                        })] : []),
                                    ...( postParts.length > 0
                                    ? postParts
                                    : [api.v1.ui.part.text({
                                        id: "lustron-empty-feed",
                                        text: creatorIds.length ? "No posts yet." : "Search for a profile to get started.",
                                        style: { textAlign: "center", marginTop: "24px", color: "#aa6666", padding: "0 20px" }
                                    })])
                                ]
                            })
                        ]
                    })
                ]
            })
        ]
    });
    currentWindowId = "chat-sim-main-window";
}



