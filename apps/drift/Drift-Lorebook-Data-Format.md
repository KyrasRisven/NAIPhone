# Drift Lorebook Data Format

**Target:** Drift `1.1.0+`. **Known adults (18+) only** — tags and blocks never bypass the 3-check adult gate.

Drift supports inline `## drift:` comment tags on adult contact lorebook entries and an optional disabled `<<<DRIFT_DATA>>>` block for saving and loading profiles across stories. Opt-in toggles in **Drift › Settings** control **Dress Habits** (`dress_habit` / Dressr strip cues + morning rollover) and **Two-Way Reverse Hypnosis** (both OFF by default).

## 1. Inline Tags (`## drift:`)

Place on lines starting with `##` in a character's own lorebook entry (hidden from the story AI).

| Tag | Values | Default | Effect |
| --- | --- | --- | --- |
| `drift:willpower` | `very_weak`, `weak`, `normal`, `strong`, `very_strong`, `iron_will`, `hypnotist` | `normal` | Sets the subject's resistance multiplier in **Game Rolls** mode (`0.5×` to `5.0×`). |
| `drift:consented` | `true`, `false` | `false` | Defaults `consented` ON (halves resistance and prevents failure backlash). |
| `drift:likes` | Comma list (e.g. `trance,triggers,audio`) | none | Informational preference tags. |
| `drift:limits` | Comma list (e.g. `denial,triggers,hypnosis`) | none | Hard limits enforced even in Sandbox mode (unioned with Pulse `profileSummary.limits`). |

### Example

```text
## drift:willpower=weak drift:consented=true drift:likes=trance,audio drift:limits=denial
```

## 2. Data Block (`<<<DRIFT_DATA>>>`)

Create a disabled lorebook entry (`enabled: false`, `keys: []`, `forceActivation: false`) starting with `## APP IGNORE`. Export or import directly inside **Drift › Settings › Lorebook Data**.

```text
## APP IGNORE
<<<DRIFT_DATA>>>
[PROFILE: Mira]
lorebook_id: char_mira
willpower: weak
consented: true
limits: denial
<<<END_DRIFT_DATA>>>
```
