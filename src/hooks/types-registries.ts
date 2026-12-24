// ── Hooks: types & registries ───────────────────────────────────────────────
// External Hook API (v1): Effective Outfit Providers, Clock Ticks, Gallery Bus, Location Providers
// Strictly additive; existing apps continue working unmodified with no providers.

type ExtOutfitMode = "default" | "override" | "patch";
type ExtOutfitTier = "everyday" | "dressy" | "cosplay" | "intimate";

type ExtOutfitProviderRecord = {
    scriptId: string;
    providerId: string;
    capability: string;
    priority: number;
    apiVersion: string;
    registeredAt: number;
    // 9.1.5: true when the provider handles removeItem/addItem/discardItem (a closet app).
    // Untargeted item commands go only to these, so a uniform layer (Mapr) can't take them.
    handlesItems?: boolean;
};

type OutfitSlotKind = "top" | "bottom" | "full_body" | "footwear" | "accessory" | "other";

type OutfitSlotCoverageResult = {
    valid: boolean;
    hasTop: boolean;
    hasBottom: boolean;
    hasFullBody: boolean;
    isUndressed: boolean;
    missingSlots: ("top" | "bottom")[];
    matchedTop: string[];
    matchedBottom: string[];
    matchedFullBody: string[];
};

type EnsureOutfitCoverageOptions = {
    characterId?: string;
    characterName?: string;
    loreText?: string;
    sheetFields?: Record<string, string>;
    styleHint?: string;
    allowUndressed?: boolean;
    maxTags?: number;
    logSource?: string;
};

type EnsureOutfitCoverageResult = {
    tags: string;
    coverage: OutfitSlotCoverageResult;
    filled: boolean;
    addedTags: string[];
};

type ExtOutfitSlotDetail = {
    label: string;
    text: string;
    intimate?: boolean;
};

type ExtOutfitSnapshot = {
    providerId: string;
    characterId: string;
    mode: ExtOutfitMode;
    v5Tags: string;
    suppressTags: string;
    proseSummary: string;
    tier: ExtOutfitTier;
    activeItemIds: string[];
    stickyAcrossApps: boolean;
    updatedAt: number;
    priority?: number;
    reason?: string;
    slotCoverage?: OutfitSlotCoverageResult;
    slotDetails?: ExtOutfitSlotDetail[];
    /** 9.1.5: narrative_sync layers from texting chats only hold for this phoneDayKey() (rolls over at 4 am) */
    dayKey?: string;
    /** 9.1.11: narrative_sync layers with a dayKey only: the story's layer, which is in effect again after that day */
    under?: ExtOutfitSnapshot;
    /** 9.1.5: narrative_sync only: what NAIPhone saw that made this change, for the outfit pop-up */
    note?: string;
};

type ResolveEffectiveOutfitOptions = {
    appId?: string;
    allowIntimate?: boolean;
    localOverride?: string | null;
    ignoreProviders?: boolean;
    allowLiveQuery?: boolean;
    baseSheetOutfit?: string;
    ensureFullCoverage?: boolean;
};

type ResolvedEffectiveOutfit = {
    source: "base" | "provider" | "local";
    providerId?: string;
    appliedProviders?: string[];
    mode: ExtOutfitMode;
    v5Tags: string;
    suppressTags: string;
    proseSummary: string;
    tier: ExtOutfitTier;
    activeItemIds: string[];
    updatedAt: number;
    slotCoverage?: OutfitSlotCoverageResult;
    slotDetails?: ExtOutfitSlotDetail[];
};

type LayeredCharacterTagsInput = {
    baseIdentityTags?: string;
    baseOutfitTags?: string;
    hexModifierTags?: string;
    resolvedOutfit?: ResolvedEffectiveOutfit | null;
    localOutfitTags?: string;
};

type ExternalGalleryEntry = {
    galleryEntryId: string;
    imageId: string;
    characterId: string;
    sourceApp: string;
    createdAt: number;
    category: string;
    caption: string;
    promptMeta?: Record<string, any> | null;
    linkedEntityId?: string;
    visibility: "gallery" | "hidden_thumbnail";
};

type BridgePurgeQueuePayload = {
    gen: number;
    ids: string[];
    includeSources?: string[];
    excludeSources?: string[];
};

type ExtLocationMode = "default" | "override" | "patch";
type ExtLocationIndoorOutdoor = "indoors" | "outdoors" | "";

type ExtLocationProviderRecord = {
    scriptId: string;
    providerId: string;
    capability: string;
    priority: number;
    apiVersion: string;
    registeredAt: number;
    // 9.1.6: the provider sends places for single characters, so its "*" is the player's place.
    perCharacter?: boolean;
};

type ExtLocationSnapshot = {
    providerId: string;
    characterId: string;
    mode: ExtLocationMode;
    locationId: string;
    locationName: string;
    areaName: string;
    // 9.1.12: the room and the district, apart. areaName holds the room, or the district when there
    // is no room, so two areaNames can differ in one place. roomName "" means that the provider
    // knows of no room. Left out by a provider that does not send them.
    roomName?: string;
    districtName?: string;
    v5Tags: string;
    suppressTags: string;
    proseSummary: string;
    lightingTags: string;
    indoorOutdoor: ExtLocationIndoorOutdoor;
    suggestedOutfitCategory?: string;
    isHome?: boolean;
    // 9.1.7: the provider's kind of place (Mapr: "home", "dining", "outdoors", "nightlife", "private", ...),
    // and whether strangers can be there (false for a home, a private place or a private room).
    // Left out when the provider does not know.
    placeCategory?: string;
    isPublic?: boolean;
    stickyAcrossApps: boolean;
    updatedAt: number;
};

type ResolveEffectiveLocationOptions = {
    appId?: string;
    localOverride?: string | null;
    ignoreProviders?: boolean;
    allowLiveQuery?: boolean;
    baseLocation?: string;
    // 9.1.6: a "*" lookup returns the "*" place of a provider that also pushes single
    // characters (Mapr, where "*" is the player's place) only when this is true.
    allowPerCharWildcard?: boolean;
};

type ResolvedEffectiveLocation = {
    source: "base" | "provider" | "local";
    mode: ExtLocationMode;
    locationId: string;
    locationName: string;
    areaName: string;
    // 9.1.12: the room and the district, apart. areaName holds the room, or the district when there
    // is no room, so two areaNames can differ in one place. roomName "" means that the provider
    // knows of no room. Left out by a provider that does not send them.
    roomName?: string;
    districtName?: string;
    v5Tags: string;
    suppressTags: string;
    proseSummary: string;
    lightingTags: string;
    indoorOutdoor: ExtLocationIndoorOutdoor;
    suggestedOutfitCategory?: string;
    isHome?: boolean;
    // 9.1.7: the provider's kind of place (Mapr: "home", "dining", "outdoors", "nightlife", "private", ...),
    // and whether strangers can be there (false for a home, a private place or a private room).
    // Left out when the provider does not know.
    placeCategory?: string;
    isPublic?: boolean;
    updatedAt: number;
};

const outfitProviders = new Map<string, ExtOutfitProviderRecord>();
const pendingOutfitQueries = new Map<string, { resolve: (snap: ExtOutfitSnapshot | null) => void; timerId: any }>();
const _outfitSnapshotCache = new Map<string, Map<string, ExtOutfitSnapshot>>();
let _outfitSnapshotCacheHydrated = false;
const locationProviders = new Map<string, ExtLocationProviderRecord>();
// 9.1.6: while a location app (Mapr) runs, roleplay is the default chat type, so the
// scene card can switch between in person and texting from where the two are.
// A contact that the player switched off (allowRoleplay false) stays off.
function hasLocationProvider(): boolean {
    for (const p of locationProviders.values()) if (p.capability === "location_provider" && p.scriptId) return true;
    return false;
}
const pendingLocationQueries = new Map<string, { resolve: (snap: ExtLocationSnapshot | null) => void; timerId: any; characterId?: string }>();
const _locationSnapshotCache = new Map<string, ExtLocationSnapshot>();
let _locationSnapshotCacheHydrated = false;

