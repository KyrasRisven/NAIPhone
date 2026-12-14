// ── Camera: style ───────────────────────────────────────────────────────────
//
// V5 with no style guidance drifts hard toward photorealism, which is rarely
// what a story wants. Mood sets the tone; this sets the MEDIUM — what the
// picture is made of.
//
// Emitted as a "style:" line on the prompt rather than baked into the tags. That
// line is parsed and stripped by extractAndStripImportMetaLines, so it lands in
// exactly the same slot a per-image style declaration would, and inherits the
// precedence already established: declared beats contact override beats global.
// Auto emits nothing at all, so the global Style Prompt keeps working untouched.
// "Anime" alone is far too vague, especially on V5, where the style tag does a
// great deal of the work in deciding how a character is actually built — face
// shape, eye size, line weight, how much the body is stylised. One generic tag
// gives you an average of thirty years of the medium. These are the divisions
// the model actually distinguishes.
type CameraStyle =
    | "auto"
    // drawn, Japanese
    | "anime_modern" | "anime_90s" | "anime_shoujo" | "anime_seinen"
    | "anime_chibi" | "manga" | "manga_color"
    // drawn, western
    | "comic_western" | "comic_indie" | "cartoon"
    // painted
    | "painterly" | "watercolor" | "sketch" | "flat"
    // rendered / photographic
    | "cg" | "realistic" | "cinematic_film" | "retro";

const CAMERA_STYLE_ORDER: CameraStyle[] = [
    "auto",
    "anime_modern", "anime_90s", "anime_shoujo", "anime_seinen", "anime_chibi",
    "manga", "manga_color",
    "comic_western", "comic_indie", "cartoon",
    "painterly", "watercolor", "sketch", "flat",
    "cg", "realistic", "cinematic_film", "retro"
];

const CAMERA_STYLE_LABEL: Record<CameraStyle, string> = {
    auto: "Auto",
    anime_modern: "Anime \u00b7 modern",
    anime_90s:    "Anime \u00b7 90s cel",
    anime_shoujo: "Anime \u00b7 shoujo",
    anime_seinen: "Anime \u00b7 seinen",
    anime_chibi:  "Anime \u00b7 chibi",
    manga:        "Manga \u00b7 mono",
    manga_color:  "Manga \u00b7 colour",
    comic_western: "Comic \u00b7 western",
    comic_indie:   "Comic \u00b7 indie",
    cartoon:       "Cartoon",
    painterly:  "Painterly",
    watercolor: "Watercolour",
    sketch:     "Sketch",
    flat:       "Flat colour",
    cg:         "3D render",
    realistic:  "Photoreal",
    cinematic_film: "Film still",
    retro:      "Retro"
};

const CAMERA_STYLE_TAGS: Record<CameraStyle, string> = {
    auto: "",
    // Modern digital TV anime: clean, bright, thin lines, large clear eyes.
    anime_modern:  "anime screencap, anime coloring, cel shading",
    // Cel-era: heavier line, muted film stock, that specific 90s OVA look.
    anime_90s:     "1990s (style), retro artstyle, anime screencap, cel shading",
    // Shoujo: delicate line, huge eyes, soft palette, decorative.
    anime_shoujo:  "shoujo, sparkle, pastel colors, sparkling eyes",
    // Seinen: realistic proportions, restrained faces, heavier rendering.
    anime_seinen:  "anime coloring, muted color, realistic proportions",
    // Chibi: explicitly deformed, so it never leaks into a serious shot.
    anime_chibi:   "chibi, super deformed, mini, oversized head, simple face",
    manga:         "manga, monochrome, greyscale, screentone, bold lineart, hatching",
    manga_color:   "manga, colored, clean lineart, flat cel shading, halftone accents",
    comic_western: "western comics (style), comic book, heavy inks, halftone dots, bold outlines, dynamic anatomy",
    comic_indie:   "limited palette, sketch, hatching (texture), ink",
    cartoon:       "cartoon, thick outlines, flat color",
    painterly:     "painterly, oil painting (medium), visible brushstrokes, textured canvas",
    watercolor:    "watercolor (medium), soft edges, bleeding colors, paper texture",
    sketch:        "sketch, pencil (medium), rough lines, hatching, unfinished",
    flat:          "flat color, minimalism, no lineart",
    cg:            "3d, cg, digital render, subsurface scattering, ray tracing",
    realistic:     "photorealistic, realistic, photo (medium), detailed skin texture",
    cinematic_film: "film still, 35mm photograph, shallow depth of field, film grain",
    retro:         "retro artstyle, 1980s (style), faded colors, film grain, halation"
};

async function getCameraStyle(): Promise<CameraStyle> {
    const v = (await getAppCache()).camera_style;
    return CAMERA_STYLE_ORDER.indexOf(v as CameraStyle) !== -1 ? (v as CameraStyle) : "auto";
}

// Appended as a parameter line, not merged into the tag blocks — the parser
// lifts it back out before generating, so it never reaches the image as a tag
// in the wrong place.
function applyCameraStyle(prompt: string, st: CameraStyle): string {
    const tags = CAMERA_STYLE_TAGS[st];
    if (!prompt || !tags) return prompt;
    if (/^\s*style:/im.test(prompt)) return prompt;   // an explicit one already wins
    // Weighted for drawn styles only. A photographic style drifting toward
    // realism is not drifting.
    return prompt.trimEnd() + "\nstyle: " + (cameraStyleIsDrawn(st) ? weightStyleTags(tags) : tags);
}

