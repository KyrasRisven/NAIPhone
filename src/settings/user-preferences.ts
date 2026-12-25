// ── Settings: user preferences ──────────────────────────────────────────────
// Stored in api.v1.storage("user_preferences"). Editable via the in-app ⚙️ modal.
// Replaces the config entries: protagonist_name, image_style_prompt,
// image_negative_prompt, auto_download_image. enable_cot also moves here so
// the 🤖/🧠 toggle button in the chat header can persist changes without
// requiring a script editor reload.

type ColorTheme = {
    background: string; // CSS gradient or color for chat scroll area
    border:     string; // border color
    textColor:  string; // contrast text color for any overlay text on the bg
};

type UserPrefs = {
    useCustomBackgroundBaseRate?: boolean;
    backgroundBaseRate?:      number;
    useClosedPhoneBaseRate?:  boolean;
    closedPhoneBaseRate?:     number;
    backgroundToastEnabled?:  boolean;
    storyInjectionMode?:      StoryInjectionMode;
    protagonistName:    string; // Display name for player-authored messages
    imageQualityTags:   string; // Default quality tags appended to image generation
    imageQualityPresets?: Record<string, string>; // Saved quality presets by slot id
    imageStyleTags:     string; // Default style tags appended to image generation
    imageNegativeTags:  string; // Default negative prompt tags
    imageProps?: PropRule[];    // 8.62: words in photo prompts swapped for fixed tags
    imageNegativePresets?: Record<string, string>; // Saved negative presets by slot id
    autoDownloadImage:  boolean; // Auto-download after image is viewed
    autoViewImage?:     boolean; // Auto-open image generation/view pipeline
    keepPngImages?:     boolean; // 9.1.6: the bridge keeps photos as PNG instead of JPEG (bridge 8.4.21+)
    fitWindowToKeyboard?: boolean; // 9.1.11: the bridge (8.4.33+) puts the phone window back to its size after the on-screen keyboard closes
    updateRepos?:       string[]; // 9.1.11: primary, secondary, tertiary address for Latest release (settings/updates.ts); missing = defaults
    ttsBrowser?:        boolean; // 9.1.6: voice messages use the browser's voice through the bridge (8.4.22+), not NovelAI's
    ttsBrowserVoice?:   string;  // 9.1.6: part of a browser voice name or a language code ("fr-FR"); empty = browser default
    ttsRate?:           number;  // 9.1.8 (Cable): browser voice speed, 0.5 to 2
    ttsPitch?:          number;  // 9.1.8 (Cable): browser voice pitch, 0.5 to 2
    enableCoT:          boolean; // Reasoning mode toggle for chat generation
    enableEdit:         boolean; // Show edit controls on messages
    enableProfileShortcut: boolean; // Show quick profile-edit shortcuts
    enableGenShortcut?:    boolean; // Show per-character generate button in group chat message headers
    enableChatImages?:     boolean; // Allow contacts to include image prompts in chat replies
    filterSameEmos?:       boolean; // Reduce likelihood of recurring emoticons in chat generation
    groupTwoStepSpeaker?:  boolean; // 9.1.12: optional short AI call to pick the group speaker before generating
    groupMultiReply?:      boolean; // default for group & location chats: allow 1-3 members to reply at once
    colorTheme:         ColorTheme; // Active messenger color theme
    useMultilineInput:  boolean; // Use multiline message composer
    imageStylePresets?: Record<string, string>; // Saved style presets by slot id
    enableSwipe?:       boolean; // Enable alternative generation swipe controls
    showSimButton?:     boolean; // Overlay CPU button on Send to ghost-write as current persona
    compactMode?:       boolean; // Compact messenger layout mode
    uiDensity?:         "compact" | "touch"; // Cross-platform UI density (Compact = desktop, Touch = mobile)
    quickSwitcherBar?:  boolean; // Bottom quick app switcher bar (works in both Desktop and Touch mode)
    touchDockApps?:     string[]; // Up to 4 pinned apps for the Touch Home dock and Quick Switcher Bar
    // Scrollr preferences
    enableScrollrActivity?:   boolean;
    scrollrActivityRate?:     number;
    enableLustronActivity?:   boolean;
    lustronActivityRate?:     number;
    messengerActivity?:       boolean;
    messengerActivityRate?:   number;
    /** External apps: player-directed activity settings (toggle, rate, per-contact overrides). */
    externalPlayerActivity?:  Record<string, ExternalPlayerActivityPref>;
    scrollrEnableInbox:       boolean;
    scrollrUsersActivity:     number;
    scrollrUsersInternational: boolean;
    scrollrFilterAds:         number;
    scrollrFilterSexual:      number;
    scrollrFilterPerverted:   number;
    scrollrFilterToxic:       number;
    scrollrFilterHateful:     number;
    scrollrFilterCreepy:      number;
    scrollrLanguage?:         string;
    bloomrLanguage?:          string;
    lustronLanguage?:         string;
    lustronUsersActivity?: number;
    lustronUsersInternational?: boolean;
    lustronFilterAds?: number;
    lustronFilterExplicit?: number;
    lustronFilterToxic?: number;
    lustronFilterHateful?: number;
    lustronFilterCreepy?: number;
    messengerLanguage?:       string;
    scrollrVisibility?:       boolean;
    contextDisplayTime?:      boolean;
    scrollrVisibilityPref?:   'public' | 'private';
    thoughtWordsLimit?:       number;
    timeIntervals?:          number[]; // Clock advance pool; persisted here instead of separate storage
    customBackground?:       string;  // Custom chat background SVG source (data URI, CSS snippet, or .svg URL)
    customBackgroundVerified?: boolean; // Apply custom chat background only after successful verification
    chatJustifyText?:        boolean; // Justify messenger message text
    chatNewestAtTop?:        boolean; // 9.1.9: Messenger shows the newest message first (Load Older at the bottom)
    scrollrJustifyText?:     boolean; // Justify Scrollr posts/comments text
    uiMessageLimit?:         number;  // Number of messages to show in chat log (12–128)
    chatFontSize?:           number;  // Messenger message font size (8–20)
    modelWarningViewed?:     boolean; // Whether the model warning banner has been dismissed
    autoStoryInjection?:     boolean; // Whether chat context is automatically injected into main story
    storyContextTime?:       boolean; // 9.1.11: add the phone-clock time (and date) to the story context
    modelTemperatureOverride?: boolean; // When true, use modelTemperature instead of story temperature
    modelName?:              string;  // Script model name (e.g. "GLM 4.6"); does not change story model
    modelTemperature?:       number;  // Temperature used when modelTemperatureOverride is true (0.1–2.5)
    modelColors?:            Record<string, string>; // Display-name → accent color (instruction borders, model toggles)
    lastVersion?:            string;  // Last launched script version
    // Date and weather tracking
    enableDate?:             boolean; // Enable date and time tracking
    currentMonth?:           number;  // Current month (1-12)
    currentDay?:             number;  // Current day (1-31)
    enableWeather?:          boolean; // Enable weather app
    enableGlobalContext?:    boolean; // Include weather context in global scope
    globalContext?:          string;  // Global context notes
    strengthenGlobalContext?: boolean; // Place global context at end of message-history section instead of phone environment block
    currentTemperature?:     number;  // Current temperature value
    currentWeather?:         string;  // Current weather type (e.g., "sun", "cloud")
    // Clickr: auto-enable hardcore when activating shop features (default true)
    autoRealismRP?:          boolean; // Random Ping
    autoRealismLM?:          boolean; // Lucky Mistake
    autoRealismHS?:          boolean; // Handpicker Slip
    autoRealismGH?:          boolean; // Give A Hand
    app_order?:              string[]; // Home screen app icon order
    app_columns?:            number;   // Home screen grid columns (3 or 4)
    app_hide?:               string[]; // Hidden home screen apps
    /** 9.1.10: hide adult-only apps (Lustron, add-ons marked adultOnly) while adult content is off. Default on. */
    hideAdultApps?:          boolean;
    /** Per-model LLM instruction overrides (user_preferences.llm_instructions) */
    llm_instructions?:       LlmInstructionsStore;
    /** Active category tag in Instructions Manager (single selection) */
    llm_instructions_filter_category?: string;
    /** Active model codes in Instructions Manager */
    llm_instructions_filter_models?: string[];
    /** Per-app opt-out for Hook A external outfit/clothing providers (appId -> true when disabled) */
    hookADisabledApps?:      Record<string, boolean>;
    /** 9.1.5: read story / phone RP clothing changes into the narrative_sync outfit layer (default on) */
    autoNarrativeOutfitSync?: boolean;
    /** 9.1.5: also read clothing changes from texting-only (roleplay off) chats (default on) */
    narrativeOutfitTexting?: boolean;
    /** 9.1.5: show the 👕 current-outfit button in the phone's top bar (default off) */
    headerOutfitButton?: boolean;
    /** 9.1.5: story/chat outfit changes sit above the wardrobe app (Dressr) instead of below it (default off) */
    narrativeOverridesProvider?: boolean;
    /** Per-app opt-out for Hook D external location providers (appId -> true when disabled) */
    hookDDisabledApps?:      Record<string, boolean>;
    /** 9.1.6: true hides the Location Chat button in Messenger (Settings > Apps > Location providers) */
    hideLocationChat?:       boolean;
};


type LlmInstructionEntry = {
    description: string;
    filter: string[];
    user: string;
    default: string;
    /** Optional [before, after] padding applied after trim when this part is assembled into a parent instruction. */
    partFraming?: [string, string];
};

type LlmInstructionsStore = Record<string, Record<string, LlmInstructionEntry>>;

type LlmInstructionKey = string;

const INSTRUCTION_CATEGORY_FILTERS = [
    { id: "global", emoji: "⚙️" },
    { id: "messenger", emoji: "💬" },
    { id: "scrollr", emoji: "🌐" },
    { id: "bloomr", emoji: "💞" },
    { id: "lustron", emoji: "🍓" },
    { id: "clickr", emoji: "🛎️" },
    { id: "group", emoji: "👥" },
    { id: "image", emoji: "🖼️" }
] as const;

const INSTRUCTION_MODEL_CODES = ["glm-4-6", "xialong-v1"] as const;

const DEFAULT_MODEL_COLORS: Record<string, string> = {
    "GLM 4.6": "#3b82f6",
    "Xialong": "#7ab84a"
};

function normalizeModelColors(colors: Record<string, string> | undefined): Record<string, string> {
    return { ...DEFAULT_MODEL_COLORS, ...(colors || {}) };
}

function getModelColor(prefs: UserPrefs, modelNameOrCode: string): string {
    const colors = normalizeModelColors(prefs.modelColors);
    const raw = (modelNameOrCode || "").trim();
    if (colors[raw]) return colors[raw];
    const asDisplay = mapModelCodeToDisplayName(raw);
    if (colors[asDisplay]) return colors[asDisplay];
    const asCode = mapModelDisplayNameToCode(raw);
    const fromCode = mapModelCodeToDisplayName(asCode);
    return colors[fromCode] || DEFAULT_MODEL_COLORS["GLM 4.6"];
}

function isInstructionModelCode(id: string): boolean {
    return (INSTRUCTION_MODEL_CODES as readonly string[]).includes(id);
}

function isInstructionCategoryFilter(id: string): boolean {
    return getAllInstructionCategoryFilters().some(f => f.id === id);
}

// Selected themes ordered for the Settings palette
const THEMES: ColorTheme[] = [
    { background: "linear-gradient(160deg, #1a1a2e 0%, #2d1b47 100%)", border: "rgba(100,100,255,0.35)",  textColor: "#e0d4ff" }, //  1 default purple
    { background: "linear-gradient(160deg, #0d1f0d 0%, #0a3a1a 100%)", border: "rgba(60,180,80,0.4)",    textColor: "#b8f0c8" }, //  2 deep forest
    { background: "linear-gradient(160deg, #1a0d0d 0%, #3a1010 100%)", border: "rgba(200,60,60,0.4)",    textColor: "#ffc8c8" }, //  3 dark crimson
    { background: "linear-gradient(160deg, #0d1a2e 0%, #0a2a4a 100%)", border: "rgba(40,140,220,0.45)",  textColor: "#c0e4ff" }, //  4 deep ocean
    { background: "linear-gradient(160deg, #1f1a0d 0%, #3a2d0a 100%)", border: "rgba(200,160,40,0.45)",  textColor: "#fff0b0" }, //  5 amber dusk
    { background: "linear-gradient(160deg, #1a0d1f 0%, #350a3a 100%)", border: "rgba(180,60,200,0.4)",   textColor: "#f0c8ff" }, //  6 deep violet
    { background: "linear-gradient(160deg, #0d1f1f 0%, #0a3535 100%)", border: "rgba(40,180,180,0.45)",  textColor: "#b0f0f0" }, //  7 teal abyss
    { background: "linear-gradient(160deg, #1a1a1a 0%, #2e2e2e 100%)", border: "rgba(160,160,160,0.3)",  textColor: "#e0e0e0" }, //  8 monochrome dark
    { background: "linear-gradient(160deg, #1a100d 0%, #3a200a 100%)", border: "rgba(220,100,40,0.45)",  textColor: "#ffd4b0" }, //  9 burnt copper
    { background: "linear-gradient(160deg, #0d150d 0%, #1a2e1a 100%)", border: "rgba(100,180,80,0.35)",  textColor: "#d4f0c0" }, // 10 moss dusk
    { background: "linear-gradient(160deg, #1c180e 0%, #2e2510 100%)", border: "rgba(180,140,60,0.35)",  textColor: "#f0e4b8" }, // 11 subtle bronze
    { background: "linear-gradient(160deg, #1e1a0a 0%, #2c2608 100%)", border: "rgba(210,170,40,0.35)",  textColor: "#fff4c0" }, // 12 subtle gold
    { background: "linear-gradient(160deg, #252525 0%, #323232 100%)", border: "rgba(130,130,130,0.25)", textColor: "#cccccc" }, // 13 dark slate
    { background: "linear-gradient(160deg, #d8d8e8 0%, #c4c8d8 100%)", border: "rgba(80,80,160,0.35)",   textColor: "#1a1a3a" }, // 14 light lavender
    { background: "linear-gradient(160deg, #e8e4d8 0%, #d8d0bc 100%)", border: "rgba(140,110,60,0.4)",   textColor: "#2a200a" }, // 15 light parchment
    { background: "linear-gradient(160deg, #0e1020 0%, #1a0e28 100%)", border: "rgba(60,180,255,0.4)",   textColor: "#b0e8ff" }, // 16 midnight neon blue
    { background: "linear-gradient(160deg, #1a1206 0%, #0e1810 100%)", border: "rgba(120,200,80,0.35)",  textColor: "#d4f0a0" }, // 17 dark wilderness
    { background: "linear-gradient(160deg, #120818 0%, #1e0a28 100%)", border: "rgba(240,100,160,0.4)",  textColor: "#ffc0d8" }, // 18 deep rose
];

const DEFAULT_THEME = THEMES[0];

const STORAGE_KEY_PREFS = "user_preferences";
const STORAGE_KEY_PREFS_BACKUP = "user_preferences_backup";

const HOME_APP_NAMES = ["Messenger", "Scrollr", "Gallery", "Camera", "Tempest", "Bloomr", "Clickr", "Lustron", "Hex", "Plix", "AppStore"] as const;
type HomeAppName = typeof HOME_APP_NAMES[number];
const DEFAULT_HOME_APP_ORDER: HomeAppName[] = [...HOME_APP_NAMES];

// 9.1.0 (Kyras): external apps ("ext:<id>") keep their place on the home screen.
function normalizeHomeAppPrefs(prefs: UserPrefs): UserPrefs {
    const known = new Set<string>(HOME_APP_NAMES);
    const migrateLegacyExt = (n: unknown): unknown => n === "Discard" ? "ext:discard" : n;
    const keep = (n: unknown): n is string => typeof n === "string" && (known.has(n) || isValidExtHomeAppKey(n));
    const rawOrder = Array.isArray(prefs.app_order) ? prefs.app_order.map(migrateLegacyExt).filter(keep) : [...DEFAULT_HOME_APP_ORDER];
    const seenOrder = new Set<string>();
    const order: string[] = [];
    for (const n of rawOrder) {
        if (!seenOrder.has(n)) {
            seenOrder.add(n);
            order.push(n);
        }
    }
    for (const name of HOME_APP_NAMES) {
        if (!seenOrder.has(name)) {
            seenOrder.add(name);
            order.push(name);
        }
    }
    for (const extKey of getRegisteredExtHomeKeys()) {
        if (!seenOrder.has(extKey)) {
            seenOrder.add(extKey);
            order.push(extKey);
        }
    }
    const rawHide = Array.isArray(prefs.app_hide) ? prefs.app_hide.map(migrateLegacyExt).filter(n => keep(n) && n !== "Messenger") : [];
    const hide = (Array.from(new Set(rawHide)) as string[]).filter(n => n !== "Messenger");
    const columns = prefs.app_columns === 4 ? 4 : 3;
    return { ...prefs, app_order: order, app_hide: hide, app_columns: columns };
}

// 9.1.10: adult-only apps are Lustron and any add-on that registers with adultOnly.
function isAdultOnlyHomeApp(name: string): boolean {
    if (name === "Lustron") return true;
    if (name.startsWith("ext:")) return _externalApps.get(name.slice(4))?.adultOnly === true;
    return false;
}

// While adult content is off, adult-only apps are hidden unless the player
// turned "Hide adult-only apps" off (then they show greyed out with 🔞).
// NAIPhone Lite leaves these apps out. Their place in a saved home layout is
// kept, so they come back where they were with the full script.
const LITE_MISSING_HOME_APPS = ["Scrollr", "Clickr", "Bloomr", "Lustron"];
function isLiteMissingHomeApp(name: string): boolean {
    return NAIPHONE_LITE && LITE_MISSING_HOME_APPS.includes(name);
}

function shouldHideAdultApps(prefs: UserPrefs, adultContentEnabled: boolean): boolean {
    return !adultContentEnabled && prefs.hideAdultApps !== false;
}

function moveHomeAppInOrder(order: string[], name: string, direction: "up" | "down"): string[] {
    const idx = order.indexOf(name);
    if (idx < 0) return order;
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= order.length) return order;
    const next = [...order];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    return next;
}

const DEFAULT_PREFS: UserPrefs = {
    protagonistName:   "Player",
    imageQualityTags:  "masterpiece, very aesthetic, best quality, detailed",
    imageQualityPresets: { "1": "masterpiece, very aesthetic, best quality, detailed" },
    imageStyleTags:    "",
    imageNegativeTags: "lowres, low quality, worst quality, jpeg artifacts, bad anatomy, bad hands, missing fingers, blurry, extra digit, fewer digits, error, cropped, ugly, signature, watermark, username, artist name, censored, censor bars, mosaic, black bars, asian, sketch, blush lines, impossible clothes, panels",
    imageNegativePresets: { "1": "lowres, low quality, worst quality, jpeg artifacts, bad anatomy, bad hands, missing fingers, blurry, extra digit, fewer digits, error, cropped, ugly, signature, watermark, username, artist name, censored, censor bars, mosaic, black bars, asian, sketch, blush lines, impossible clothes, panels" },
    autoDownloadImage: false,
    enableCoT:         false,
    enableEdit:        false,
    enableProfileShortcut: true,
    enableGenShortcut:     false,
    enableChatImages:      true,
    filterSameEmos:        true,
    groupTwoStepSpeaker:   false,
    groupMultiReply:       false,
    colorTheme:        DEFAULT_THEME,
    useMultilineInput: false,
    compactMode:       false,
    uiDensity:         "compact",
    quickSwitcherBar:  false,
    touchDockApps:     ["Messenger", "ext:mapr", "ext:dressr", "ext:streamr"],
    showSimButton:     false,
    enableScrollrActivity:    true,
    scrollrActivityRate:      100,
    enableLustronActivity:    true,
    lustronActivityRate:      100,
    messengerActivity:        true,
    messengerActivityRate:    100,
    externalPlayerActivity:   {},
    scrollrEnableInbox:        true,
    scrollrUsersActivity:      70,
    scrollrUsersInternational: true,
    scrollrFilterAds:          10,
    scrollrFilterSexual:       2,
    scrollrFilterPerverted:    0,
    scrollrFilterToxic:        5,
    scrollrFilterHateful:      0,
    scrollrFilterCreepy:       2,
    scrollrLanguage:           "",
    bloomrLanguage:            "",
    lustronLanguage:           "",
    lustronUsersActivity:      70,
    lustronUsersInternational: true,
    lustronFilterAds:          2,
    lustronFilterExplicit:     5,
    lustronFilterToxic:        2,
    lustronFilterHateful:      0,
    lustronFilterCreepy:       2,
    messengerLanguage:         "",
    scrollrVisibility:         false,
    contextDisplayTime:        false,
    thoughtWordsLimit:         32,
    timeIntervals:             [0, 0, 0, 1, 1, 1, 2, 3],
    customBackgroundVerified:  false,
    chatJustifyText:           false,
    chatNewestAtTop:           false,
    scrollrJustifyText:        true,
    uiMessageLimit:            24,
    chatFontSize:              14,
    modelWarningViewed:        false,
    autoStoryInjection:        true,
    storyContextTime:          false,
    modelTemperatureOverride:  true,
    modelName:                 "GLM 4.6",
    modelTemperature:          1.0,
    modelColors:               { ...DEFAULT_MODEL_COLORS },
    lastVersion:               "",
    enableDate:                false,
    currentMonth:              5,
    currentDay:                9,
    enableWeather:             false,
    enableGlobalContext:       false,
    globalContext:             "",
    strengthenGlobalContext:   false,
    currentTemperature:        24,
    currentWeather:            "sun",
    autoRealismRP:             true,
    autoRealismLM:             true,
    autoRealismHS:             true,
    autoRealismGH:             true,
    app_order:                 [...DEFAULT_HOME_APP_ORDER],
    app_columns:               3,
    app_hide:                  [],
    llm_instructions_filter_category: "global",
    llm_instructions_filter_models:      ["glm-4-6"],
    hookADisabledApps:                   {},
    autoNarrativeOutfitSync:             true,
    narrativeOutfitTexting:              true,
    headerOutfitButton:                  false,
    narrativeOverridesProvider:          false,
    hookDDisabledApps:                   {},
    hideLocationChat:                    false,
};


// Loads user preferences from api.v1.storage, merging with DEFAULT_PREFS for any missing keys.
// 8.36.0: steps, prompt guidance and guidance rescale, per image model. They
// were fixed in the bridge (guidance 5 everywhere), which is one reason V5
// results differed from NovelAI's own page. Rides along with every image's
// hidden flexy part, so every app sends it without each one being wired.
type GenModelSettings = { steps: number; scale: number; rescale: number };
const GEN_SETTINGS_DEFAULT: { v5: GenModelSettings; v45: GenModelSettings } = {
    v5:  { steps: 23, scale: 5, rescale: 0 },
    v45: { steps: 28, scale: 5, rescale: 0 }
};
var _genSettingsCache: { v5: GenModelSettings; v45: GenModelSettings } | null = null;
function normalizeGenSettings(raw: any): { v5: GenModelSettings; v45: GenModelSettings } {
    const one = (r: any, d: GenModelSettings): GenModelSettings => {
        const num = (x: any, def: number, lo: number, hi: number, dp: number) => {
            const n = typeof x === "number" && isFinite(x) ? x : def;
            const f = Math.pow(10, dp);
            return Math.round(Math.max(lo, Math.min(hi, n)) * f) / f;
        };
        return {
            steps:   num(r && r.steps, d.steps, 1, 50, 0),
            scale:   num(r && r.scale, d.scale, 0, 10, 1),
            rescale: num(r && r.rescale, d.rescale, 0, 1, 2)
        };
    };
    const r = raw && typeof raw === "object" ? raw : {};
    return { v5: one(r.v5, GEN_SETTINGS_DEFAULT.v5), v45: one(r.v45, GEN_SETTINGS_DEFAULT.v45) };
}

type ExternalPlayerActivityPref = {
    enabled?: boolean;
    rate?: number;
    /** Per-contact overrides relative to the app's defaultCharactersIncluded (true = included, false = excluded). */
    contactFilter?: Record<string, boolean>;
};

type StoryInjectionMode = 'manual' | 'narrative' | 'omniscient';

