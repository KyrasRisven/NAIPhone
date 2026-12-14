// ============================================================================
// UI: design tokens
// ============================================================================
//
// One place for the look, so surfaces cannot drift apart the way ad-hoc inline
// styles always do. Modelled on current iOS: near-black grounds, hairline
// separators rather than boxes, large continuous corner radii, one accent
// colour, and type that carries hierarchy through weight and size instead of
// through borders.
//
// ADDITIVE BY DESIGN. Nothing here changes an existing screen until that screen
// opts in by using it. Restyling 29,000 lines of layout in one pass is how you
// break things you cannot see.
const UI = {
    // Grounds. Dark, slightly blue rather than pure grey, like iOS dark mode.
    bg:          "#0B0B0F",
    bgElevated:  "rgba(255,255,255,0.055)",
    bgElevated2: "rgba(255,255,255,0.085)",
    bgSunken:    "rgba(0,0,0,0.22)",

    // Separators are hairlines, never full borders.
    hairline:    "rgba(255,255,255,0.10)",
    hairlineSoft:"rgba(255,255,255,0.06)",

    // Text. iOS leans on three levels of white rather than three greys.
    text:        "rgba(255,255,255,0.96)",
    textDim:     "rgba(255,255,255,0.62)",
    textFaint:   "rgba(255,255,255,0.38)",

    // System accents (iOS dark-mode values).
    accent:      "#0A84FF",
    accentSoft:  "rgba(10,132,255,0.16)",
    green:       "#30D158",
    red:         "#FF453A",
    orange:      "#FF9F0A",

    // Continuous-ish corners: large, and larger on bigger surfaces.
    rSm: "8px", rMd: "12px", rLg: "16px", rXl: "22px", rPill: "999px",

    // One font stack, matching the platform the design references.
    font: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, sans-serif",
    mono: "ui-monospace, SFMono-Regular, Menlo, monospace",

    shadowCard: "0 1px 2px rgba(0,0,0,0.30)",
    shadowLift: "0 8px 24px rgba(0,0,0,0.45)"
};

// A grouped-inset card, the iOS Settings idiom: content floats on a rounded
// fill with a hairline edge, no heavy border.
function uiCard(content: UIPart[], extra: Record<string, string> = {}): UIPart {
    return api.v1.ui.part.column({
        style: {
            width: "100%", padding: "10px 12px", margin: "0 0 8px",
            background: UI.bgElevated, borderRadius: UI.rLg,
            border: `1px solid ${UI.hairlineSoft}`, ...extra
        },
        content
    });
}

// Small-caps section header. Sits above a group, not inside it.
function uiSectionHeader(text: string, extra: Record<string, string> = {}): UIPart {
    return api.v1.ui.part.text({
        text,
        style: {
            color: UI.textFaint, fontFamily: UI.font, fontSize: "0.64em",
            fontWeight: "bold", letterSpacing: "0.09em",
            margin: "16px 0 7px", paddingLeft: "3px", ...extra
        }
    });
}

function uiHint(text: string, extra: Record<string, string> = {}): UIPart {
    return api.v1.ui.part.text({
        text,
        style: {
            color: UI.textFaint, fontFamily: UI.font, fontSize: "0.68em",
            lineHeight: "1.42", margin: "-2px 0 9px", paddingLeft: "3px", ...extra
        }
    });
}

// A settings row: icon, label, current value. One tap cycles it.
function uiRow(icon: string, label: string, value: string, cb: () => void,
               extra: Record<string, string> = {}): UIPart {
    return api.v1.ui.part.button({
        text: `${icon}   ${label}   ·   ${value}`,
        style: {
            width: "100%", margin: "0 0 6px", padding: "10px 12px",
            fontFamily: UI.font, fontSize: "0.83em", fontWeight: "500",
            textAlign: "left", color: UI.text,
            background: UI.bgElevated, borderRadius: UI.rMd,
            border: `1px solid ${UI.hairlineSoft}`, ...extra
        },
        callback: cb
    });
}

// The one loud control on a screen. Accent-filled, pill-ended.
function uiPrimaryButton(text: string, cb: () => void,
                         extra: Record<string, string> = {}): UIPart {
    return api.v1.ui.part.button({
        text,
        style: {
            width: "100%", padding: "14px", margin: "0 0 6px",
            fontFamily: UI.font, fontSize: "1em", fontWeight: "600",
            color: "white", background: UI.accent,
            border: "none", borderRadius: UI.rLg,
            boxShadow: "0 6px 18px rgba(10,132,255,0.32)", ...extra
        },
        callback: cb
    });
}

function uiQuietButton(text: string, cb: () => void,
                       extra: Record<string, string> = {}): UIPart {
    return api.v1.ui.part.button({
        text,
        style: {
            width: "100%", padding: "9px", margin: "0",
            fontFamily: UI.font, fontSize: "0.78em", fontWeight: "500",
            color: UI.textDim, background: "transparent",
            border: `1px solid ${UI.hairline}`, borderRadius: UI.rMd, ...extra
        },
        callback: cb
    });
}

