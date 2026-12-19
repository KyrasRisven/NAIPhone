// ── Clickr: main screen ─────────────────────────────────────────────────────
async function renderPhoneClickr(): Promise<void> {
    const clickrData = await getClickrData();
    const adultContentEnabled = (await getConfigValue("enable_adult_content")) === true;
    
    const clickrBgGradient = "linear-gradient(45deg, #9a9a9a 0%, #d6d6d6 18%, #8f8f8f 38%, #cfcfcf 58%, #7f7f7f 78%, #bdbdbd 100%)";
    const _clickrLastChatBtn = await buildLastConversationShortcutButton();

    const [statusStrip] = await buildPhoneStatusBar({
        showClock: true,
        showHome: true,
        extraRight: _clickrLastChatBtn ? [_clickrLastChatBtn] : [],
        onRefresh: () => renderPhoneClickr()
    });

    const state = await getChatState();
    const _generationBusy = anyGenerationInProgress();

    const statsContent: UIPart[] = [
        api.v1.ui.part.text({
            text: "Tired of clicking? Go back to chatting!\nYou gain points passively for any action",
            style: {
                display: "flex",
                fontSize: "0.8em",
                color: "#555555",
                margin: "0 36px",
                lineHeight: "1",
                position: "absolute",
                top: "24px",
                textAlign: "center"
            }
        }),
        
        // Total points label
        api.v1.ui.part.text({
            text: String("Total: " + clickrData.clickrScoreTotal),
            style: { fontSize: "18px", color: "#f0f0f0", fontWeight: "500", margin: "0", lineHeight: "1" }
        }),
        
        // Current points label
        api.v1.ui.part.text({
            id: "clickr-score-label",
            text: String(clickrData.clickrScore),
            style: { fontSize: "3em", color: "#FFD700", fontWeight: "700", margin: "0", lineHeight: "1.05", textShadow: "0 0 10px rgba(0,0,0,0.35)" }
        }),
        // Bridge reads per-click payout (not score delta) for heart popups
        api.v1.ui.part.text({
            id: "clickr-last-gain",
            text: String(clickrData.clickrLastGain ?? 0),
            style: {
                position: "absolute", width: "0", height: "0", overflow: "hidden",
                opacity: "0", pointerEvents: "none", fontSize: "1px", margin: "0", padding: "0", border: "none"
            }
        }),
        api.v1.ui.part.text({
            id: "clickr-last-gain-seq",
            text: String(clickrData.clickrClickSeq ?? 0),
            style: {
                position: "absolute", width: "0", height: "0", overflow: "hidden",
                opacity: "0", pointerEvents: "none", fontSize: "1px", margin: "0", padding: "0", border: "none"
            }
        }),
        api.v1.ui.part.text({
            id: "clickr-last-heart-tier",
            text: String(clickrData.clickrLastHeartTier || "yellow"),
            style: {
                position: "absolute", width: "0", height: "0", overflow: "hidden",
                opacity: "0", pointerEvents: "none", fontSize: "1px", margin: "0", padding: "0", border: "none"
            }
        }),
        api.v1.ui.part.text({
            id: "clickr-jackpot-seq",
            text: String(clickrData.clickrJackpotSeq ?? 0),
            style: {
                position: "absolute", width: "0", height: "0", overflow: "hidden",
                opacity: "0", pointerEvents: "none", fontSize: "1px", margin: "0", padding: "0", border: "none"
            }
        }),
        api.v1.ui.part.text({
            id: "clickr-jackpot-gain",
            text: String(clickrData.clickrJackpotGain ?? 0),
            style: {
                position: "absolute", width: "0", height: "0", overflow: "hidden",
                opacity: "0", pointerEvents: "none", fontSize: "1px", margin: "0", padding: "0", border: "none"
            }
        }),
        api.v1.ui.part.text({
            id: "clickr-x2-active",
            text: _generationBusy ? "1" : "0",
            style: {
                position: "absolute", width: "0", height: "0", overflow: "hidden",
                opacity: "0", pointerEvents: "none", fontSize: "1px", margin: "0", padding: "0", border: "none"
            }
        }),

        // Bell + upgrade columns
        api.v1.ui.part.row({
            id: "clickr-bell-row",
            style: {
                alignItems: "center", justifyContent: "center", gap: "24px",
                margin: "0 0 20px 0", padding: "0", width: "100%", flexShrink: "0"
            },
            content: [
                api.v1.ui.part.column({
                    id: "clickr-upgrades-left",
                    style: { alignItems: "center", gap: "8px", margin: "0", padding: "0", flexShrink: "0" },
                    content: [
                        buildClickrUpgradeSlot(
                            "clickr-upgrade-power",
                            "👆",
                            "clicking_power_level",
                            CLICKR_POWER_LABELS,
                            clickrData.clickrScore,
                            clickrData.clicking_power_level || 0
                        ),
                        buildClickrUpgradeSlot(
                            "clickr-upgrade-passive",
                            "⏳",
                            "passive_income_level",
                            CLICKR_PASSIVE_LABELS,
                            clickrData.clickrScore,
                            clickrData.passive_income_level || 0
                        )
                    ]
                }),
                api.v1.ui.part.box({
                    id: "clickr-bell-wrap",
                    style: {
                        position: "relative",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: "160px",
                        height: "160px",
                        margin: "0",
                        flexShrink: "0",
                        border: "none",
                        padding: "0",
                        background: "transparent"
                    },
                    content: [
                        api.v1.ui.part.button({
                            text: "🛎️",
                            id: "clickr-main-bell-btn",
                            style: {
                                fontSize: "9em", width: "160px", height: "160px",
                                background: "transparent", border: "none",
                                padding: "0", margin: "0",
                                display: "flex", justifyContent: "center", alignItems: "center",
                                cursor: "pointer", transition: "transform 80ms ease-out"
                            },
                            callback: async () => {
                                const data = await getClickrData();
                                const { gain, tier } = rollClickrBellClick(data);
                                let jackpotAward = 0;
                                const recent = ((data.clickrRecentHearts || "") + clickrTierToChar(tier)).slice(-3);
                                data.clickrRecentHearts = recent;
                                const jackpotBase = getClickrJackpotAmount(data.jackpot_amount_level || 0);
                                if (recent === "ooo") {
                                    jackpotAward = jackpotBase;
                                    data.clickrJackpotSeq = (data.clickrJackpotSeq || 0) + 1;
                                    data.clickrJackpotGain = jackpotAward;
                                    data.clickrRecentHearts = "";
                                } else if (recent === "rrr") {
                                    jackpotAward = jackpotBase * 3;
                                    data.clickrJackpotSeq = (data.clickrJackpotSeq || 0) + 1;
                                    data.clickrJackpotGain = jackpotAward;
                                    data.clickrRecentHearts = "";
                                } else {
                                    data.clickrJackpotGain = 0;
                                }
                                data.clickrLastGain = gain;
                                data.clickrLastHeartTier = tier;
                                data.clickrClickSeq = (data.clickrClickSeq || 0) + 1;
                                const totalGain = gain + jackpotAward;
                                data.clickrScore = (data.clickrScore || 0) + totalGain;
                                data.clickrScoreTotal = (data.clickrScoreTotal || 0) + totalGain;
                                await saveClickrData(data);
                                await renderPhoneClickr();
                            }
                        }),
                        ...(_generationBusy ? [api.v1.ui.part.text({
                            id: "clickr-bell-x2-label",
                            text: "×2",
                            style: {
                                position: "absolute",
                                top: "0",
                                left: "0",
                                right: "0",
                                bottom: "0",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                pointerEvents: "none",
                                color: "#dc2626",
                                fontSize: "3.6em",
                                fontWeight: "900",
                                lineHeight: "1",
                                margin: "0",
                                padding: "0",
                                textShadow: "0 2px 10px rgba(0,0,0,0.5)",
                                zIndex: "2",
                                background: "transparent",
                                border: "none"
                            }
                        })] : [])
                    ]
                }),
                api.v1.ui.part.column({
                    id: "clickr-upgrades-right",
                    style: { alignItems: "center", gap: "8px", margin: "0", padding: "0", flexShrink: "0" },
                    content: [
                        buildClickrUpgradeSlot(
                            "clickr-upgrade-crit",
                            "💖",
                            "critical_chance_level",
                            clickrCritEffectLabel,
                            clickrData.clickrScore,
                            clickrData.critical_chance_level || 0
                        ),
                        buildClickrUpgradeSlot(
                            "clickr-upgrade-jackpot",
                            "🎰",
                            "jackpot_amount_level",
                            clickrJackpotEffectLabel,
                            clickrData.clickrScore,
                            clickrData.jackpot_amount_level || 0
                        )
                    ]
                })
            ]
        })
    ];

    // Build shop buttons
    const hardcoreGemPrice = getHardcoreGemPrice(clickrData);
    const canBuyGem = clickrData.clickrScore >= hardcoreGemPrice && !_generationBusy;
    
    // Check if there are characters with 0 messages
    const hasCharactersWithoutMessages = state.contacts.some(c => 
        !c.isGroup && c.inContacts !== false && c.lorebookId !== state.currentPersonaId && c.lorebookId !== PROTAGONIST_ID &&
        (() => {
            const threadId = getThreadId(state.currentPersonaId, c.lorebookId, false);
            const messages = state.threads[threadId] || [];
            return messages.length === 0;
        })()
    );
    const partyStarterEligibleCount = getPartyStarterEligibleContacts(state).length;
    const hasAnyPersonalPingTargets = state.contacts.some(c =>
        !c.isGroup && c.inContacts !== false && c.lorebookId !== state.currentPersonaId && c.lorebookId !== PROTAGONIST_ID
    );
    const canBuyRandomPing = clickrData.clickrScore >= RANDOM_PING_COST && hasAnyPersonalPingTargets && !_generationBusy;
    const canBuyGiveAHand = adultContentEnabled && clickrData.clickrScore >= GIVE_A_HAND_COST && hasCharactersWithoutMessages && !_generationBusy;
    const canBuyPartyStarter = clickrData.clickrScore >= PARTY_STARTER_COST && partyStarterEligibleCount >= PARTY_STARTER_MIN_CONTACTS && !_generationBusy;
    const canBuyOopsie = adultContentEnabled && clickrData.clickrScore >= 300 && !_generationBusy;
    const canBuyOopsieChoice = adultContentEnabled && clickrData.clickrScore >= GET_THE_OOPSIE_COST && !_generationBusy;
    const bloomrDataForPeek = await getBloomrData();
    const peekEligibleCount = Object.keys(bloomrDataForPeek).filter(id => {
        if (!id) return false;
        if (id === state.currentPersonaId || id === PROTAGONIST_ID) return false;
        const p = bloomrDataForPeek[id];
        if (!p || typeof p !== "object") return false;
        return _normalizeBloomrMatches((p as any).matches).length === 0;
    }).length;
    const canBuyPeekAMatch = clickrData.clickrScore >= PEEK_A_MATCH_COST && peekEligibleCount > 0 && !_generationBusy;
    const bloomrProfileCount = Object.keys(bloomrDataForPeek).filter(id => {
        if (!id) return false;
        if (id === state.currentPersonaId || id === PROTAGONIST_ID) return false;
        const p = bloomrDataForPeek[id];
        return p && typeof p === "object";
    }).length;
    const canBuyMatchMaker = clickrData.clickrScore >= MATCH_MAKER_COST && bloomrProfileCount >= 2 && !_generationBusy;

    const meetsPartyStarterReq = partyStarterEligibleCount >= PARTY_STARTER_MIN_CONTACTS;
    const meetsPeekAMatchReq = Object.keys(bloomrDataForPeek).length >= 1;
    const meetsMatchMakerReq = bloomrProfileCount >= 2;

    statsContent.push(
        // Shop container
        api.v1.ui.part.column({
            style: {
                background: "transparent",
                border: "none",
                borderRadius: "0",
                padding: "0",
                gap: "8px",
                minHeight: "160px",
                maxHeight: "175px",
                overflowY: "auto",
                width: "100%",
                alignItems: "stretch"
            },
            content: [
                buildClickrShopRow(
                    api.v1.ui.part.button({
                        iconId: "shopping-cart",
                        text: `${hardcoreGemPrice} ⇔ Hardcore Gem`,
                        id: "clickr-shop-gem-btn",
                        style: clickrShopButtonStyle(canBuyGem),
                        callback: async () => {
                            if (!canBuyGem || _isClickrShopBusy) return;
                            _isClickrShopBusy = true;
                            try {
                                const data = await getClickrData();
                                if (data.clickrScore < hardcoreGemPrice) return;
                                data.clickrScore -= hardcoreGemPrice;
                                await saveClickrData(data);
                                data.hardcoreGems = (data.hardcoreGems || 0) + 1;
                                await saveClickrData(data);
                            } finally {
                                _isClickrShopBusy = false;
                                await renderPhoneClickr();
                            }
                        }
                    }),
                    "An extra reroll that you can use in any hardcore conversation when you run out of retries.",
                    null
                ),
                buildClickrShopRow(
                    api.v1.ui.part.button({
                        iconId: "shopping-cart",
                        text: `${RANDOM_PING_COST} ⇔ Random Ping`,
                        id: "clickr-shop-random-ping-btn",
                        style: clickrShopButtonStyle(canBuyRandomPing),
                        callback: async () => {
                            if (!canBuyRandomPing || _isClickrShopBusy) return;
                            let pointsSpent = false;
                            _isClickrShopBusy = true;
                            await renderPhoneClickr();
                            try {
                                const data = await getClickrData();
                                if (data.clickrScore < RANDOM_PING_COST) return;
                                data.clickrScore -= RANDOM_PING_COST;
                                await saveClickrData(data);
                                pointsSpent = true;
                                if (_currentScreen === "clickr") await renderPhoneClickr();
                                const s = await getChatState();
                                const allPersonal = s.contacts.filter(c =>
                                    !c.isGroup && c.inContacts !== false && c.lorebookId !== s.currentPersonaId && c.lorebookId !== PROTAGONIST_ID
                                );
                                const emptyThreadChars = allPersonal.filter(c => {
                                    const threadId = getThreadId(s.currentPersonaId, c.lorebookId, false);
                                    return (s.threads[threadId] || []).length === 0;
                                });
                                const pickPool = emptyThreadChars.length > 0 ? emptyThreadChars : allPersonal;
                                if (pickPool.length === 0) throw new Error("No contacts."); // 9.1.11: gives the Credits back
                                const selectedChar = pickPool[api.v1.random.int(0, pickPool.length - 1)];
                                const threadId = getThreadId(s.currentPersonaId, selectedChar.lorebookId, false);
                                s.threads[threadId] = s.threads[threadId] || [];
                                const _rpPrefs = await getPrefs();
                                applyClickrAutoRealismForThread(s, threadId, "rp", _rpPrefs);
                                await saveChatState(s);
                                const sent = await generateChatReply(
                                    selectedChar.lorebookId,
                                    null,
                                    false,
                                    false,
                                    undefined,
                                    async (cid) => { await setNewMessageNotice(cid); }
                                );
                                // 9.1.11: the reply shows its own error and does not throw.
                                if (!sent) throw new Error("No message came. You got your Credits back.");
                            } catch (e) {
                                if (pointsSpent) {
                                    const refundData = await getClickrData();
                                    refundData.clickrScore = (refundData.clickrScore || 0) + RANDOM_PING_COST;
                                    await saveClickrData(refundData);
                                    if (_currentScreen === "clickr") await renderPhoneClickr();
                                }
                                api.v1.ui.toast(`Random Ping failed: ${String(e).slice(0, 140)}`, { type: "error" });
                            } finally {
                                _isClickrShopBusy = false;
                                if (_currentScreen === "clickr") await renderPhoneClickr();
                            }
                        }
                    }),
                    "A random character will initiate a conversation with you.",
                    null
                ),
                buildClickrShopRow(
                    api.v1.ui.part.button({
                        iconId: "shopping-cart",
                        text: `${PARTY_STARTER_COST} ⇔ Party Starter`,
                        id: "clickr-shop-party-starter-btn",
                        style: clickrShopButtonStyle(canBuyPartyStarter),
                        callback: async () => {
                            if (!canBuyPartyStarter || _isClickrShopBusy) return;
                            await runPartyStarterPurchase();
                        }
                    }),
                    "Something interesting is happening right now, but don't worry, you will be invited.",
                    { met: meetsPartyStarterReq, requirementLabel: `Requires at least ${PARTY_STARTER_MIN_CONTACTS} contacts.` }
                ),
                buildClickrShopRow(
                    api.v1.ui.part.button({
                        iconId: "shopping-cart",
                        text: adultContentEnabled ? "300 ⇔ Lucky Mistake" : "🔞 Sensitive Content",
                        id: "clickr-shop-oopsie-btn",
                        style: clickrShopButtonStyle(canBuyOopsie),
                        callback: async () => {
                            if (!canBuyOopsie || _isClickrShopBusy) return;
                            const startedOnClickr = _currentScreen === "clickr";
                            _isClickrShopBusy = true;
                            await renderPhoneClickr();
                            try {
                                const data = await getClickrData();
                                if (data.clickrScore < 300) return;
                                data.clickrScore -= 300;
                                await saveClickrData(data);
                                await renderPhoneClickr();
                                await runOopsie(undefined, 300);
                            } catch (e) {
                                const refundData = await getClickrData();
                                refundData.clickrScore = (refundData.clickrScore || 0) + 300;
                                await saveClickrData(refundData);
                                if (_currentScreen === "clickr") await renderPhoneClickr();
                                api.v1.ui.toast(`Oopsie failed: ${String(e).slice(0, 140)}`, { type: "error" });
                            } finally {
                                _isClickrShopBusy = false;
                                if (_currentScreen === "clickr" && startedOnClickr) {
                                    await renderPhoneClickr();
                                }
                            }
                        }
                    }),
                    "You will be messaged a picture you were not supposed to see by a random contact in a private or a shared group chat.",
                    null
                ),
                buildClickrShopRow(
                    api.v1.ui.part.button({
                        iconId: "shopping-cart",
                        text: adultContentEnabled ? `${GET_THE_OOPSIE_COST} ⇔ Handpicked Slip` : "🔞 Sensitive Content",
                        id: "clickr-shop-oopsie-choice-btn",
                        style: clickrShopButtonStyle(canBuyOopsieChoice),
                        callback: async () => {
                            if (!canBuyOopsieChoice) return;
                            try {
                                await openOopsieTargetSelection(_currentScreen === "clickr");
                            } catch (e) {
                                api.v1.ui.toast("Error: " + String(e).slice(0, 60), { type: "error" });
                            }
                        }
                    }),
                    "You will be messaged a picture you were not supposed to see but you pick a contact or a group chat (random member).",
                    null
                ),
                buildClickrShopRow(
                    api.v1.ui.part.button({
                        iconId: "shopping-cart",
                        text: `${PEEK_A_MATCH_COST} ⇔ Peek A Match`,
                        id: "clickr-shop-peek-match-btn",
                        style: clickrShopButtonStyle(canBuyPeekAMatch),
                        callback: async () => {
                            if (!canBuyPeekAMatch || _isClickrShopBusy) return;
                            await openPeekAMatchTargetSelection(_currentScreen === "clickr");
                        }
                    }),
                    "Reveals character's activity on Bloomr.",
                    { met: meetsPeekAMatchReq, requirementLabel: "Requires at least one Bloomr profile." }
                ),
                buildClickrShopRow(
                    api.v1.ui.part.button({
                        iconId: "shopping-cart",
                        text: `${MATCH_MAKER_COST} ⇔ Match Maker`,
                        id: "clickr-shop-match-maker-btn",
                        style: clickrShopButtonStyle(canBuyMatchMaker),
                        callback: async () => {
                            if (!canBuyMatchMaker || _isClickrShopBusy) return;
                            await openMatchMakerTargetSelection(_currentScreen === "clickr");
                        }
                    }),
                    "Creates a Scrollr date post for a matched pair of Bloomr profiles.",
                    { met: meetsMatchMakerReq, requirementLabel: "Requires at least two Bloomr profiles." }
                ),
                buildClickrShopRow(
                    api.v1.ui.part.button({
                        iconId: "shopping-cart",
                        text: adultContentEnabled ? `${GIVE_A_HAND_COST} ⇔ Give A Hand` : "🔞 Sensitive Content",
                        id: "clickr-shop-give-hand-btn",
                        style: clickrShopButtonStyle(canBuyGiveAHand),
                        callback: async () => {
                            if (!canBuyGiveAHand || _isClickrShopBusy) return;
                            await runGiveAHandPurchase();
                        }
                    }),
                    "A character is in dire need for your assistance and that is not what you expect.",
                    null
                ),
            ]
        })
    );

    _currentScreen = "clickr";
    await openMainPhoneWindow({
        id: "chat-sim-main-window",
        title: "📱 Clickr",
        defaultWidth: 380, defaultHeight: 600, resizable: true,
        content: [
            api.v1.ui.part.column({
                style: { height: "100%", display: "flex", flexDirection: "column", position: "relative", overflow: "hidden" },
                content: [
                    api.v1.ui.part.column({ style: { flexShrink: "0" }, content: [statusStrip] }),
                    api.v1.ui.part.column({
                        style: {
                            flexGrow: "1", minHeight: "0", overflow: "auto",
                            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-evenly",
                            paddingTop: "10px", paddingBottom: "10px",
                            background: clickrBgGradient
                        },
                        content: [
                            api.v1.ui.part.column({
                                style: { alignItems: "center", justifyContent: "space-evenly", width: "100%" },
                                content: statsContent
                            })
                        ]
                    })
                ]
            })
        ]
    });
    currentWindowId = "chat-sim-main-window";
}

