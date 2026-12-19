// ============================================================================
// Clickr: shop & upgrades
// ============================================================================

const RANDOM_PING_COST = 128;
const PARTY_STARTER_COST = 360;
const GET_THE_OOPSIE_COST = 500;
const GIVE_A_HAND_COST = 777;
const PEEK_A_MATCH_COST = 609;
const MATCH_MAKER_COST = 768;

type ClickrShopCondition = { met: boolean; requirementLabel: string };

async function openClickrRequirementModal(requirementLabel: string): Promise<void> {
    await navModalOpen({
        title: "Requirement",
        size: "small",
        content: [
            api.v1.ui.part.text({
                text: requirementLabel,
                style: { margin: "0", whiteSpace: "pre-wrap", lineHeight: "1.45" }
            })
        ]
    });
}

function buildClickrShopConditionButton(condition: ClickrShopCondition | null): UIPart {
    const baseStyle: Record<string, string> = {
        background: "transparent", border: "none", opacity: "0.3",
        margin: "0 4px 0 12px", width: "16px", minWidth: "16px", padding: "0",
        flexShrink: "0"
    };
    if (!condition) {
        return api.v1.ui.part.button({
            text: "",
            style: { ...baseStyle, pointerEvents: "none" },
            callback: async () => {}
        });
    }
    const isMet = condition.met;
    return api.v1.ui.part.button({
        iconId: isMet ? "check" : "x",
        text: "",
        style: {
            ...baseStyle,
            color: isMet ? "#16a34a" : "#dc2626",
            pointerEvents: isMet ? "none" : "auto",
            cursor: isMet ? "default" : "pointer"
        },
        callback: async () => {
            if (isMet) return;
            await openClickrRequirementModal(condition.requirementLabel);
        }
    });
}

function clickrShopButtonStyle(canPurchase: boolean): Record<string, string> {
    return {
        width: "200px",
        background: "rgba(255,215,0,0.22)",
        color: "#ffd700",
        opacity: canPurchase ? "1" : "0.45",
        borderRadius: "8px",
        padding: "0 0 0 4px",
        margin: "0",
        border: "1px solid #ffd700",
        fontSize: "0.95em",
        fontWeight: "700",
        textAlign: "left",
        justifyContent: "flex-start",
        cursor: canPurchase ? "pointer" : "default",
        pointerEvents: canPurchase ? "auto" : "none"
    };
}

function buildClickrShopHelpButton(spoilerText: string): UIPart {
    return api.v1.ui.part.button({
        iconId: "help-circle",
        text: "",
        style: {
            background: "transparent", border: "none", opacity: "0.3",
            margin: "0 0 0 4px", width: "16px", padding: "0", minWidth: "16px"
        },
        callback: async () => {
            await navModalOpen({
                title: "Description",
                size: "small",
                content: [
                    api.v1.ui.part.collapsibleSection({
                        title: "SPOILER",
                        initialCollapsed: true,
                        content: [api.v1.ui.part.text({ text: spoilerText })]
                    })
                ]
            });
        }
    });
}

function buildClickrShopRow(
    shopButton: UIPart,
    spoilerText: string,
    condition?: ClickrShopCondition | null
): UIPart {
    return api.v1.ui.part.row({
        style: { alignItems: "center", gap: "0", margin: "0", width: "100%", justifyContent: "center" },
        content: [
            buildClickrShopConditionButton(condition ?? null),
            shopButton,
            buildClickrShopHelpButton(spoilerText)
        ]
    });
}

const CLICKR_UPGRADE_COSTS = [0x1F4, 0x3E8, 0x7D0, 0xFA0, 0x1F40];
const CLICKR_POWER_LABELS = ["1💛2🧡5❤️", "1💛3🧡5❤️", "1💛4🧡6❤️", "2💛4🧡6❤️", "2💛5🧡7❤️", "3💛5🧡7❤️"];
const CLICKR_PASSIVE_LABELS = ["Passive ×1.0", "Passive ×1.5", "Passive ×3.0", "Passive ×5.0", "Passive ×7.0", "Passive ×10.0"];
const CLICKR_JACKPOT_ORANGE = [50, 100, 250, 500, 777, 999];

function clickrJackpotEffectLabel(level: number): string {
    const l = Math.min(5, Math.max(0, level));
    const o = CLICKR_JACKPOT_ORANGE[l] || 50;
    return `🧡🧡🧡=${o}`;
}

function getClickrJackpotAmount(jackpotLevel: number): number {
    const l = Math.min(5, Math.max(0, jackpotLevel));
    return CLICKR_JACKPOT_ORANGE[l] || 50;
}

function clickrCritEffectLabel(level: number): string {
    const l = Math.min(5, Math.max(0, level));
    return `${11 + l * 2}%🧡${2 + l}%❤️`;
}

function getClickrTotalUpgradeLevels(data: ClickrData): number {
    return (data.clicking_power_level || 0) +
        (data.passive_income_level || 0) +
        (data.critical_chance_level || 0) +
        (data.jackpot_amount_level || 0);
}

function getHardcoreGemPrice(data: ClickrData, gemsOwned?: number): number {
    const gems = Math.max(0, Math.trunc(gemsOwned ?? data.hardcoreGems ?? 0));
    const base = 100 + getClickrTotalUpgradeLevels(data) * 5;
    return base * Math.pow(2, gems);
}

function clickrUpgradeCost(currentLevel: number): number | null {
    if (currentLevel >= 5) return null;
    return CLICKR_UPGRADE_COSTS[currentLevel] ?? null;
}

function clickrUpgradeButtonStyle(canPurchase: boolean): Record<string, string> {
    return {
        width: "36px", minWidth: "36px", height: "36px", maxWidth: "36px",
        borderRadius: "18px", padding: "0", margin: "0",
        background: "rgba(255,215,0,0.22)",
        color: "#ffd700",
        opacity: canPurchase ? "1" : "0.45",
        border: "1px solid #ffd700",
        fontSize: "1.15em",
        fontWeight: "700",
        display: "flex", alignItems: "center", justifyContent: "center",
        cursor: canPurchase ? "pointer" : "default",
        pointerEvents: canPurchase ? "auto" : "none",
        flexShrink: "0"
    };
}

function getClickrPayouts(powerLevel: number): { yellow: number; orange: number; red: number } {
    const table = [
        { yellow: 1, orange: 2, red: 5 },
        { yellow: 1, orange: 3, red: 5 },
        { yellow: 1, orange: 4, red: 6 },
        { yellow: 2, orange: 4, red: 6 },
        { yellow: 2, orange: 5, red: 7 },
        { yellow: 3, orange: 5, red: 7 }
    ];
    return table[Math.min(5, Math.max(0, powerLevel))];
}

function getClickrHeartChances(critLevel: number): { yellow: number; orange: number; red: number } {
    const l = Math.min(5, Math.max(0, critLevel));
    const red = 2 + l;
    const orange = 11 + l * 2;
    const yellow = Math.max(0, 100 - red - orange);
    return { yellow, orange, red };
}

type ClickrUpgradeKey = "clicking_power_level" | "passive_income_level" | "critical_chance_level" | "jackpot_amount_level";

function clickrTierToChar(tier: "yellow" | "orange" | "red"): string {
    if (tier === "orange") return "o";
    if (tier === "red") return "r";
    return "y";
}

function rollClickrBellClick(data: ClickrData): { gain: number; tier: "yellow" | "orange" | "red" } {
    const payouts = getClickrPayouts(data.clicking_power_level || 0);
    const chances = getClickrHeartChances(data.critical_chance_level || 0);
    const rand = api.v1.random.int(0, 99);
    let tier: "yellow" | "orange" | "red" = "yellow";
    if (rand < chances.red) tier = "red";
    else if (rand < chances.red + chances.orange) tier = "orange";
    const baseGain = tier === "red" ? payouts.red : tier === "orange" ? payouts.orange : payouts.yellow;
    const gain = applyClickrBellScoreMultiplier(baseGain);
    return { gain, tier };
}

function buildClickrUpgradeSlot(
    id: string,
    emoji: string,
    levelKey: ClickrUpgradeKey,
    effectLabels: string[] | ((level: number) => string),
    clickrScore: number,
    currentLevel: number
): UIPart {
    const level = Math.min(5, Math.max(0, currentLevel));
    const cost = clickrUpgradeCost(level);
    const canBuy = cost !== null && clickrScore >= cost;
    const effectLabel = typeof effectLabels === "function" ? effectLabels(level) : (effectLabels[level] || effectLabels[0]);
    return api.v1.ui.part.column({
        id,
        style: { alignItems: "center", gap: "2px", margin: "0", padding: "0", width: "52px", flexShrink: "0" },
        content: [
            api.v1.ui.part.text({
                text: cost !== null ? String(cost) : "MAX",
                style: {
                    margin: "0", fontSize: "0.72em", fontWeight: "bold", color: "#ffd700",
                    lineHeight: "1", textAlign: "center", minHeight: "12px"
                }
            }),
            api.v1.ui.part.button({
                id: `${id}-btn`,
                text: emoji,
                style: clickrUpgradeButtonStyle(canBuy),
                callback: async () => {
                    if (!canBuy) return;
                    const data = await getClickrData();
                    const cur = Math.min(5, Math.max(0, (data as any)[levelKey] || 0));
                    const price = clickrUpgradeCost(cur);
                    if (price === null || (data.clickrScore || 0) < price) return;
                    data.clickrScore -= price;
                    (data as any)[levelKey] = cur + 1;
                    await saveClickrData(data, true);
                    await renderPhoneClickr();
                }
            }),
            api.v1.ui.part.text({
                text: effectLabel,
                style: {
                    margin: "0", fontSize: "0.62em", color: "#ffffff", lineHeight: "1.15",
                    textAlign: "center", whiteSpace: "nowrap"
                }
            })
        ]
    });
}

/** @deprecated use rollClickrBellClick */

function applyClickrBellScoreMultiplier(scoreGain: number): number {
    return anyGenerationInProgress() ? scoreGain * 2 : scoreGain;
}

