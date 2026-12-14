// ── Images: Precise Reference store ─────────────────────────────────────────
const STORAGE_KEY_IMAGE_REFERENCES = "image_references";

const STYLE_REFERENCE_ID = "__style__";

type ImageReferenceEntry = {
    enabled?: boolean;
    strength?: number;
    /** Strength on Diffusion V5, 0..5. Unset = same as 4.5's strength. */
    strengthV5?: number;
    /** Outfit (costume) reference, V5 only: a second photo of what they wear. */
    outfitImage?: string;
    outfitEnabled?: boolean;
    outfitStrength?: number;
    fidelity?: number;
    styleOverride?: boolean;
    character?: boolean;
    style?: boolean;
    image?: string;
};

type PreciseReferencePayload = {
    descriptions: { caption: { base_caption: string; char_captions: [] }; legacy_uc: boolean }[];
    images: string[];
    extracted: number[];
    secondaryStrength: number[];
    strength: number[];
    /** Per image, the strength to use when the model is V5 (0..5). */
    strengthV5?: number[];
    /** lorebookId per images[] entry — used by Bridge IDB reference cache */
    lorebookIds: string[];
    /** Invalidates Bridge prepared PNG when source image or PR settings change */
    cacheSig: string[];
};

async function getImageReferencesStore(): Promise<Record<string, ImageReferenceEntry>> {
    const raw = await guardedStoryStorageGet(STORAGE_KEY_IMAGE_REFERENCES);
    const parsed = _tryParseObjectLikeStorageValue(raw) as { references?: Record<string, ImageReferenceEntry> } | null;
    const refs = parsed?.references;
    return refs && typeof refs === "object" && !Array.isArray(refs) ? refs : {};
}

async function saveImageReferencesStore(refs: Record<string, ImageReferenceEntry>): Promise<void> {
    await guardedStoryStorageSet(STORAGE_KEY_IMAGE_REFERENCES, { references: refs });
}

function buildImageReferencesBridgeHiddenPart(refs?: Record<string, ImageReferenceEntry>): UIPart {
    const slim: Record<string, { image: string }> = {};
    const src = refs || {};
    for (const [id, entry] of Object.entries(src)) {
        if (entry?.image && String(entry.image).trim()) {
            slim[id] = { image: String(entry.image) };
        }
    }
    return api.v1.ui.part.box({
        id: "nai-image-references-store",
        // display:none, not zero-size: these carry every reference photo as text
        // (megabytes), and a zero-size box is still laid out on every reflow.
        // The bridge reads textContent, which works either way.
        style: { display: "none" },
        content: [
            api.v1.ui.part.text({
                text: JSON.stringify({ references: slim }),
                style: { fontSize: "0" }
            })
        ]
    });
}

