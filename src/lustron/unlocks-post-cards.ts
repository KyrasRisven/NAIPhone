// ── Lustron: unlocks & post cards ───────────────────────────────────────────

// 8.56.0: free access. For a "you" who runs these accounts (a manager, a
// studio): their posts open without paying. All accounts, or one at a time.
async function lustronFreeForAll(): Promise<boolean> {
    return (await getAppCache() as any).lustron_free_all === true;
}

async function lustronHasFreeAccess(creator: LustronCreator | null | undefined): Promise<boolean> {
    if (!creator) return false;
    return creator.freeAccess === true || await lustronFreeForAll();
}

// 9.1.11: reads the saved post first and takes the Credits last. Before, a second
// tap paid again, and a post that was gone cost Credits too.
const _lustronUnlocking = new Set<string>();
async function lustronUnlockPost(creatorId: string, post: LustronPost): Promise<boolean> {
    if (post.unlocked || post.type === "poll") return true;
    if (_lustronUnlocking.has(post.id)) return false;
    _lustronUnlocking.add(post.id);
    try { return await lustronUnlockPostNow(creatorId, post); } finally { _lustronUnlocking.delete(post.id); }
}
async function lustronUnlockPostNow(creatorId: string, post: LustronPost): Promise<boolean> {
    const data = await getLustronData();
    const creator = data.creators[creatorId];
    const stored = (creator?.posts || []).find(p => p.id === post.id);
    if (!creator || !stored) {
        api.v1.ui.toast("This post is gone. Nothing was charged.", { type: "warning" });
        return false;
    }
    if (stored.unlocked) return true;
    if (post.type === "image" && !String(post.content || "").trim()) {
        api.v1.ui.toast("This post has no picture to unlock (the model did not write one). Nothing was charged.", { type: "warning" });
        return false;
    }
    const _free = await lustronHasFreeAccess(creator);
    const clickrData = await getClickrData();
    const price = _free ? 0 : Math.max(0, Math.trunc(post.price || 0));
    if (clickrData.clickrScore < price) {
        api.v1.ui.toast("Not enough Credits.", { type: "warning" });
        return false;
    }
    stored.unlocked = true;
    creator.income = (creator.income || 0) + price;
    await saveLustronData(data);
    clickrData.clickrScore -= price;
    await saveClickrData(clickrData);
    if (stored.type === "image" && stored.content) {
        const chatState = await getChatState();
        const sender = chatState.contacts.find(c => c.lorebookId === creatorId) || null;
        await upsertImgRequest(stored.id, stored.content, lustronAspectToGen(stored.aspect), true, false, sender, {
            sourceApp: "lustron",
            skipLocation: true,
            nameAliases: lustronBuildNameAliasMap(data, chatState)
        });
    }
    return true;
}

function lustronBackgroundSvg(): string {
    const w = 400;
    const h = 800;
    const red = "#efb4b4";
    const paleRed = "#fde8e8";
    const epicenters = [
        { cx: 28, cy: 96 },
        { cx: 372, cy: 420 },
        { cx: 44, cy: 712 }
    ];
    const ringCount = 13;
    const radii: number[] = [];
    let radius = 38 * 0.5;
    for (let i = 0; i < ringCount; i++) {
        radii.push(radius);
        radius *= 1.28;
    }
    let rings = "";
    const innerOpacity = 0.58;
    const opacityFalloff = 0.92;
    for (const ep of epicenters) {
        for (let i = ringCount - 1; i >= 0; i--) {
            const r = radii[i];
            const color = (ringCount - 1 - i) % 2 === 0 ? red : paleRed;
            const opacity = innerOpacity * Math.pow(opacityFalloff, i);
            rings += `<circle cx="${ep.cx}" cy="${ep.cy}" r="${r.toFixed(1)}" fill="${color}" fill-opacity="${opacity.toFixed(3)}"/>`;
        }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice">
<rect width="${w}" height="${h}" fill="#faf2f2"/>
${rings}
</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function lustronStoryFadeSvg(): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none">
<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1">
<stop offset="0%" stop-color="white" stop-opacity="0"/>
<stop offset="15%" stop-color="white" stop-opacity="0"/>
<stop offset="40%" stop-color="white" stop-opacity="1"/>
<stop offset="100%" stop-color="white" stop-opacity="1"/>
</linearGradient></defs>
<rect width="100" height="100" fill="url(#f)"/>
</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function buildLustronLockedImagePlaceholder(postId: string, spiciness: number, price: number, aspect: LustronAspect | string | undefined, onUnlock: () => void | Promise<void>): UIPart {
    return api.v1.ui.part.box({
        id: `lustron-post-image-lock-${postId}`,
        style: {
            ...lustronPlaceholderBoxStyle(aspect),
            background: lustronImagePlaceholderGradient(postId)
        },
        content: [
            api.v1.ui.part.column({
                style: { position: "absolute", top: "0", left: "0", right: "0", bottom: "0", alignItems: "center", justifyContent: "center", gap: "4px" },
                content: [
                    api.v1.ui.part.text({
                        text: lustronTierLabel(lustronSpicinessTier(spiciness)),
                        style: { margin: "0", color: "#111", fontSize: "0.85em", fontWeight: "bold" }
                    }),
                    api.v1.ui.part.button({ id: `lustron-post-unlock-icon-${postId}`, iconId: "lock", text: "", style: { border: "none", background: "transparent", color: "#111", fontSize: "28px", margin: "0", padding: "0" }, callback: async () => { await onUnlock(); } }),
                    api.v1.ui.part.text({
                        text: lustronUnlockPriceLabel(price),
                        style: { margin: "0", color: "#111", fontSize: "1.8em", fontWeight: "bold", lineHeight: "1" }
                    }),
                    api.v1.ui.part.button({ id: `lustron-post-unlock-btn-${postId}`, text: "", style: { position: "absolute", top: "0", left: "0", right: "0", bottom: "0", border: "none", background: "transparent", margin: "0", padding: "0" }, callback: async () => { await onUnlock(); } })
                ]
            })
        ]
    });
}

async function buildLustronUnlockedImageCard(post: LustronPost, creatorId: string): Promise<UIPart> {
    const imgReqs = await getImageRequests() as Record<string, any> || {};
    let req = imgReqs[post.id] || {};
    const fullPrompt = typeof post.content === "string" ? post.content : "";
    const innerBlock = extractFullPromptBlock(fullPrompt);
    const innerPrompt = innerBlock?.inner || fullPrompt;
    const prefs = await getPrefs();
    const genAspect = lustronAspectToGen(post.aspect);
    const chatState = await getChatState();
    const sender = chatState.contacts.find(c => c.lorebookId === creatorId) || null;

    // 8.71.0: only with "show images automatically" on. Otherwise drawing a long
    // feed requested (and paid for) every photo on it; the card's button does it.
    if (!req.seed && fullPrompt && prefs.autoViewImage === true) {
        const lustronData = await getLustronData();
        req = await upsertImgRequest(post.id, fullPrompt, genAspect, false, false, sender, {
            sourceApp: "lustron",
            skipLocation: true,
            nameAliases: lustronBuildNameAliasMap(lustronData, chatState)
        });
    }

    const dimInfo = getImageRequestDimensions(req, genAspect);
    const currentAspect: "V" | "S" | "H" = dimInfo.aspect;
    const lockedAspect: "V" | "S" | "H" = (req.previewAspectLocked === "V" || req.previewAspectLocked === "S" || req.previewAspectLocked === "H")
        ? req.previewAspectLocked
        : currentAspect;
    const displayDims = aspectToDimensions(lockedAspect);
    const cardBoxStyle = lustronImageCardBoxStyle(lockedAspect, !req.base64, post.id, displayDims);
    const aspectLabel = currentAspect === "V" ? "▯" : currentAspect === "H" ? "▭" : "◻";
    const dropShadow = "drop-shadow(0 0 2px rgba(0,0,0,1))";
    const ovBase: Record<string, string> = {
        border: "none", background: "transparent", padding: "0", margin: "0", position: "absolute",
        display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "0",
        color: "white", filter: dropShadow
    };

    const genCallback = async () => {
        const reqs = await getImageRequests() as Record<string, any> || {};
        const curReq = reqs[post.id] || {};
        const curAspect = getImageRequestDimensions(curReq, genAspect).aspect;
        const lustronData = await getLustronData();
        await upsertImgRequest(post.id, fullPrompt, curAspect, true, false, sender, {
            sourceApp: "lustron",
            skipLocation: true,
            nameAliases: lustronBuildNameAliasMap(lustronData, chatState)
        });
        if (_currentScreen === "lustron") await renderLustronWindow();
    };

    const aspectCycleCallback = async () => {
        const reqs = await getImageRequests() as Record<string, any> || {};
        const curReq = reqs[post.id] || {};
        const curAspect = getImageRequestDimensions(curReq, genAspect).aspect;
        const lastRect = (curReq.lastRectAspect === "V" || curReq.lastRectAspect === "H")
            ? curReq.lastRectAspect as "V" | "H"
            : undefined;
        const cycled = cycleAspectWithSquare(curAspect, lastRect);
        curReq.lastRectAspect = cycled.nextRect;
        reqs[post.id] = curReq;
        _imageRequestCategoryIndex[post.id] = "lustron";
        await saveImageRequests(reqs);
        const lustronData = await getLustronData();
        await upsertImgRequest(post.id, fullPrompt, cycled.next, false, true, sender, {
            sourceApp: "lustron",
            skipLocation: true,
            nameAliases: lustronBuildNameAliasMap(lustronData, chatState)
        });
        if (_currentScreen === "lustron") await renderLustronWindow();
    };

    // 8.36.0: Lustron never said which model, so the bridge always used 4.5.
    const _lustronExtras = await imageRequestMetaExtras(req);
    const metaJson = JSON.stringify({
        ..._lustronExtras,
        msgId: post.id,
        prompt: req.prompt || (prefs.imageQualityTags ? prefs.imageQualityTags + ", " + innerPrompt : innerPrompt),
        charCaptions: req.charCaptions || [],
        negative: req.negative || prefs.imageNegativeTags || "",
        seed: req.seed || null,
        aspect: currentAspect,
        width: dimInfo.width,
        height: dimInfo.height,
        displayWidth: displayDims.width,
        displayHeight: displayDims.height,
        status: req.status || "idle",
    });

    const downloadFlag = prefs.autoDownloadImage === false ? "false" : "true";
    const autoViewFlag = (prefs as any).autoViewImage === true ? "true" : "false";
    const configParts: UIPart[] = [
        api.v1.ui.part.box({
            id: `nai-dl-cfg-${post.id}`,
            style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", lineHeight: "0", border: "none" },
            content: [api.v1.ui.part.text({ text: `nai-dl-cfg:${downloadFlag}`, style: { fontSize: "0px" } })]
        }),
        api.v1.ui.part.box({
            id: `nai-auto-view-cfg-${post.id}`,
            style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", lineHeight: "0", border: "none" },
            content: [api.v1.ui.part.text({ text: `nai-auto-view:${autoViewFlag}`, style: { fontSize: "0px" } })]
        }),
        buildFlexyMetaHiddenPart(post.id, req)
    ];

    const cornerParts = (): UIPart[] => [
        api.v1.ui.part.button({
            id: `nai-btn-aspect-${post.id}`, text: aspectLabel,
            style: { ...ovBase, top: "0", left: "0", right: "0", width: "28px", height: "28px", alignItems: "flex-start", fontSize: "16px", display: "none" },
            callback: aspectCycleCallback
        }),
        api.v1.ui.part.button({
            id: `nai-meta-${post.id}`, iconId: "image", text: metaJson,
            style: { ...ovBase, top: "4px", right: "4px", width: "16px", height: "16px", fontSize: "0px", gap: "0px", display: "none" },
            callback: async () => { if (_currentScreen === "lustron") await renderLustronWindow(); }
        }),
        api.v1.ui.part.button({
            id: `nai-btn-gen-${post.id}`, iconId: "refresh", text: "",
            style: { ...ovBase, display: "none", bottom: "4px", left: "4px", width: "20px", height: "20px" },
            callback: genCallback
        }),
        api.v1.ui.part.button({
            id: `nai-btn-dl-${post.id}`, iconId: "download", text: "",
            style: { ...ovBase, display: "none", bottom: "4px", right: "4px", width: "20px", height: "20px" },
            callback: async () => {}
        }),
        api.v1.ui.part.text({
            id: `nai-label-${post.id}`, text: "",
            style: { position: "absolute", bottom: "8px", left: "0", right: "0", textAlign: "center", fontSize: "0.75em", color: "white", opacity: "0.7", pointerEvents: "none", display: "none" }
        })
    ];

    if (req.base64) {
        return api.v1.ui.part.box({
            id: `nai-card-${post.id}`,
            style: cardBoxStyle,
            content: [
                ...configParts,
                api.v1.ui.part.image({
                    src: `data:image/jpeg;base64,${req.base64}`,
                    style: { width: "100%", height: "100%", objectFit: "cover", display: "block", pointerEvents: "none", borderRadius: "0" }
                }),
                ...cornerParts()
            ]
        });
    }

    return api.v1.ui.part.box({
        id: `nai-card-${post.id}`,
        style: cardBoxStyle,
        content: [
            ...configParts,
            api.v1.ui.part.button({
                id: `nai-btn-view-${post.id}`, text: "",
                style: { ...ovBase, top: "0", left: "0", right: "0", bottom: "0", width: "100%", height: "100%" },
                callback: genCallback
            }),
            api.v1.ui.part.column({
                id: `nai-phase1-overlay-${post.id}`,
                style: { position: "absolute", top: "0", left: "0", right: "0", bottom: "0", alignItems: "center", justifyContent: "center", pointerEvents: "none", gap: "0px" },
                content: [
                    api.v1.ui.part.button({
                        iconId: "eye", text: "",
                        style: { border: "none", background: "transparent", padding: "0", margin: "0", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "24px", opacity: "0.9", pointerEvents: "none", width: "28px", height: "28px", color: "white", filter: dropShadow },
                        callback: async () => {}
                    }),
                    api.v1.ui.part.text({ text: "View Image", style: { marginTop: "8px", fontSize: "12px", color: "white", opacity: "0.85", textAlign: "center" } })
                ]
            }),
            ...cornerParts()
        ]
    });
}


function buildLustronStoryLockedOverlay(postId: string, spiciness: number, price: number, onUnlock: () => void | Promise<void>): UIPart {
    return api.v1.ui.part.box({
        id: `lustron-story-lock-${postId}`,
        style: {
            position: "absolute", top: "0", left: "0", right: "0", bottom: "0",
            margin: "0", padding: "0", border: "none", borderRadius: "0",
            background: "transparent", overflow: "hidden", boxSizing: "border-box" as const
        },
        content: [
            api.v1.ui.part.image({
                src: lustronStoryFadeSvg(),
                style: {
                    position: "absolute", top: "0", left: "0", width: "100%", height: "100%",
                    display: "block", pointerEvents: "none", margin: "0", padding: "0", border: "none", borderRadius: "0"
                }
            }),
            api.v1.ui.part.column({
                style: {
                    position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)",
                    alignItems: "center", gap: "2px", margin: "0", padding: "0", zIndex: "1"
                },
                content: [
                    api.v1.ui.part.text({
                        text: lustronTierLabel(lustronSpicinessTier(spiciness)),
                        style: { margin: "0", color: "#111", fontSize: "0.8em", fontWeight: "bold" }
                    }),
                    api.v1.ui.part.button({ id: `lustron-story-unlock-icon-${postId}`, iconId: "lock", text: "", style: { border: "none", background: "transparent", color: "#111", fontSize: "22px", margin: "0", padding: "0", pointerEvents: "none" }, callback: async () => {} }),
                    api.v1.ui.part.text({
                        text: lustronUnlockPriceLabel(price),
                        style: { margin: "0", color: "#111", fontSize: "1.8em", fontWeight: "bold", lineHeight: "1" }
                    })
                ]
            }),
            api.v1.ui.part.button({
                id: `lustron-story-unlock-${postId}`,
                text: "",
                style: {
                    position: "absolute", top: "0", left: "0", right: "0", bottom: "0",
                    border: "none", background: "transparent", margin: "0", padding: "0", zIndex: "2"
                },
                callback: async () => { await onUnlock(); }
            })
        ]
    });
}

function lustronPollOptionDisplayLabel(label: string): string {
    return lustronExtractBracketName(label).labelWithoutBrackets;
}

function buildLustronPollSection(post: LustronPost, creatorId: string): UIPart {
    const keys = Object.keys(post.content).filter(k => k !== "type" && /^\d+$/.test(k)).sort((a, b) => Number(a) - Number(b));
    const isOpen = lustronPollIsOpen(post);
    const pollParts: UIPart[] = [];

    if (isOpen) {
        for (const k of keys) {
            const entry = post.content[k];
            const label = Array.isArray(entry) ? entry[0] : String(entry);
            const displayLabel = lustronPollOptionDisplayLabel(label);
            pollParts.push(api.v1.ui.part.box({
                id: `lustron-poll-opt-${post.id}-${k}`,
                style: {
                    width: "100%", margin: "0 0 4px", padding: "0",
                    border: "1px solid rgba(180,80,90,0.45)", borderRadius: "6px",
                    overflow: "hidden", boxSizing: "border-box" as const
                },
                content: [
                    api.v1.ui.part.button({
                        id: `lustron-poll-opt-btn-${post.id}-${k}`,
                        text: displayLabel,
                        style: {
                            width: "100%", margin: "0", padding: "2px 8px", textAlign: "left",
                            border: "none", borderRadius: "0",
                            background: "#ffffff", color: "rgb(160 60 60)", fontSize: "0.85em",
                            display: "flex", alignItems: "center", minHeight: "26px"
                        },
                        callback: async () => {
                            await lustronCastPollVote(creatorId, post.id, k);
                            if (_currentScreen === "lustron") await renderLustronWindow();
                        }
                    })
                ]
            }));
        }
    } else {
        const voteValues = keys.map(k => {
            const entry = post.content[k];
            return Array.isArray(entry) ? Number(entry[1] || 0) : 0;
        });
        const maxVote = voteValues.length ? Math.max(...voteValues) : 0;
        for (const k of keys) {
            const entry = post.content[k];
            const label = Array.isArray(entry) ? entry[0] : String(entry);
            const displayLabel = lustronPollOptionDisplayLabel(label);
            const votes = Array.isArray(entry) ? Number(entry[1] || 0) : 0;
            const pct = Math.max(0, Math.min(100, Math.round(votes)));
            const isWinner = maxVote > 0 && votes === maxVote;
            pollParts.push(api.v1.ui.part.box({
                id: `lustron-poll-result-${post.id}-${k}`,
                style: {
                    position: "relative", width: "100%", margin: "0 0 4px", padding: "0",
                    minHeight: "26px",
                    border: isWinner ? "2px solid rgb(160, 45, 45)" : "1px solid rgba(180,80,90,0.45)",
                    borderRadius: "6px",
                    background: "transparent", overflow: "hidden", boxSizing: "border-box" as const
                },
                content: [
                    api.v1.ui.part.box({
                        style: {
                            position: "absolute", top: "0", left: "0", bottom: "0",
                            width: `${pct}%`, margin: "0",
                            background: "rgba(220,80,100,0.18)", pointerEvents: "none",
                            border: "none", borderRadius: "0"
                        },
                        content: []
                    }),
                    api.v1.ui.part.row({
                        style: {
                            position: "relative", width: "100%", alignItems: "center", justifyContent: "space-between",
                            padding: "2px 8px", margin: "0", boxSizing: "border-box" as const, gap: "8px", minHeight: "26px"
                        },
                        content: [
                            api.v1.ui.part.text({
                                text: displayLabel,
                                style: {
                                    margin: "0", color: "#333", fontSize: "0.85em", flexGrow: "1", minWidth: "0",
                                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                                    display: "flex", alignItems: "center", lineHeight: "1.2"
                                }
                            }),
                            api.v1.ui.part.text({
                                text: `${pct}%`,
                                style: {
                                    margin: "0", color: "#666", fontSize: "0.8em", flexShrink: "0",
                                    display: "flex", alignItems: "center", lineHeight: "1.2"
                                }
                            })
                        ]
                    })
                ]
            }));
        }
    }

    return api.v1.ui.part.column({
        id: `lustron-poll-${post.id}`,
        style: { margin: "0", padding: "4px 10px 8px 10px", gap: "2px", width: "100%", boxSizing: "border-box" as const },
        content: pollParts
    });
}

