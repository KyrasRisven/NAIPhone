// ============================================================================
// Generation: context budgets
// ============================================================================

const BASE_CONTEXT_BUDGET = 8192;
const OPUS_CONTEXT_BUDGET = 28672;
const CONTEXT_OVERHEAD_RESERVE = 2048;

type ContextMode = 'dm' | 'group' | 'scrollr';

type BudgetCaps = {
    story: number;
    currentChat: number;
    relatedChats: number;
    scrollr: number;
};

type BudgetUsage = {
    story: number;
    currentChat: number;
    relatedChats: number;
    scrollr: number;
};

type TokenBudgetPlan = {
    totalBudget: number;
    reservedOverhead: number;
    loreTokens: number;
    availableBudget: number;
    caps: BudgetCaps;
    usage: BudgetUsage;
};

function getBudgetCaps(mode: ContextMode): BudgetCaps {
    if (mode === 'group') {
        return { story: 0.25, currentChat: 0.30, relatedChats: 0.35, scrollr: 0.15 };
    }
    if (mode === 'scrollr') {
        return { story: 0.35, currentChat: 0.00, relatedChats: 0.40, scrollr: 0.15 };
    }
    return { story: 0.35, currentChat: 0.30, relatedChats: 0.25, scrollr: 0.15 };
}

// 8.39.0: Edit mode for Bloomr, Scrollr and Lustron. With it on, any post,
// comment or profile can be edited from whichever account you are using.
async function getSocialEditMode(): Promise<boolean> {
    return (await getPrefs() as any).socialEditMode === true;
}

// 8.38.0: Context size in Messenger Preferences. Auto follows the Opus
// setting in the script config (28k on, 8k off); 16k is a middle ground for
// people who turned Opus off to avoid running out of output allowance.
const CONTEXT_SIZE_CHOICES: { label: string; tokens: number }[] = [
    { label: "Auto (Opus setting)", tokens: 0 },
    { label: "8k", tokens: 8192 },
    { label: "16k", tokens: 16384 },
    { label: "28k (Opus)", tokens: 28672 }
];
// How the context is split between lorebook text and everything else.
const MEMORY_BALANCE_CHOICES: { label: string; loreShare: number; hint: string }[] = [
    { label: "Balanced", loreShare: 0.65, hint: "Lorebook gets up to about two thirds; the chat and story get the rest." },
    { label: "Lore-heavy", loreShare: 0.8, hint: "Characters keep more of their lorebook; less chat history fits." },
    { label: "Chat-heavy", loreShare: 0.4, hint: "More of the conversation fits; long lorebooks are trimmed sooner." }
];
async function getLoreBudgetShare(): Promise<number> {
    const p = await getPrefs() as any;
    const i = typeof p.memoryBalance === "number" ? p.memoryBalance : 0;
    return (MEMORY_BALANCE_CHOICES[i] || MEMORY_BALANCE_CHOICES[0]).loreShare;
}

async function resolveContextTokenBudget(forceBase?: boolean): Promise<number> {
    if (forceBase) return BASE_CONTEXT_BUDGET;
    const _cs = (await getPrefs() as any).contextSize;
    if (typeof _cs === "number" && _cs >= 4096) return _cs;
    const opusAvailable = (await getConfigValue("opus_available")) !== false;
    return opusAvailable ? OPUS_CONTEXT_BUDGET : BASE_CONTEXT_BUDGET;
}

function allocateTokenUsage(
    availableBudget: number,
    caps: BudgetCaps,
    sourceTokens: BudgetUsage
): BudgetUsage {
    const capTokens: BudgetUsage = {
        story: Math.max(0, Math.floor(availableBudget * caps.story)),
        currentChat: Math.max(0, Math.floor(availableBudget * caps.currentChat)),
        relatedChats: Math.max(0, Math.floor(availableBudget * caps.relatedChats)),
        scrollr: Math.max(0, Math.floor(availableBudget * caps.scrollr))
    };

    const usage: BudgetUsage = {
        story: Math.min(sourceTokens.story, capTokens.story),
        currentChat: Math.min(sourceTokens.currentChat, capTokens.currentChat),
        relatedChats: Math.min(sourceTokens.relatedChats, capTokens.relatedChats),
        scrollr: Math.min(sourceTokens.scrollr, capTokens.scrollr)
    };

    let free = Math.max(0, availableBudget - (usage.story + usage.currentChat + usage.relatedChats + usage.scrollr));
    // 8.38.0: unused room goes to the conversation first. Story and Scrollr always
    // ask for the whole budget, so an even split gave them two thirds of whatever
    // was spare and the chat history, which is what characters remember, the least.
    {
        const need = Math.max(0, sourceTokens.currentChat - usage.currentChat);
        const add = Math.min(need, free);
        usage.currentChat += add;
        free -= add;
    }
    const keys: (keyof BudgetUsage)[] = ['story', 'currentChat', 'relatedChats', 'scrollr'];

    while (free > 0) {
        const capped = keys.filter(k => sourceTokens[k] > usage[k]);
        if (capped.length === 0) break;
        const share = Math.max(1, Math.floor(free / capped.length));
        let consumed = 0;
        for (const key of capped) {
            const remainingNeed = sourceTokens[key] - usage[key];
            const add = Math.min(share, remainingNeed, free - consumed);
            if (add <= 0) continue;
            usage[key] += add;
            consumed += add;
            if (consumed >= free) break;
        }
        if (consumed <= 0) break;
        free -= consumed;
    }

    return usage;
}


function formatContextTimeSuffix(showTime: boolean, msg: ChatMessage): string {
    return (showTime && msg.displayTime) ? ` (${msg.displayTime})` : "";
}

async function shouldDisplayTimeInContext(): Promise<boolean> {
    const prefs = await getPrefs();
    return prefs.contextDisplayTime === true;
}

