# Recallr Lorebook Data Format

**Target:** Recallr `1.0.0+` (Hook F `memory_provider`).

Recallr stores lasting per-pair (`characterId|personaId`) relationship memories, facts, and bond summaries, and supports exporting/importing a disabled `<<<RECALLR_DATA>>>` block across stories.

## Data Block (`<<<RECALLR_DATA>>>`)

Create a disabled lorebook entry (`enabled: false`, `keys: []`, `forceActivation: false`) starting with `## APP IGNORE`. Export or import it inside **Recallr › Settings › Lorebook Data**.

```text
## APP IGNORE
<<<RECALLR_DATA>>>
[BOND: char_mira|__PROTAGONIST__]
baseType: Friend
stage: close friends, growing closer
summary: Met after the power cut. Shared late-night coffee and swapped stories.

[MOMENT: char_mira|__PROTAGONIST__]
kind: promise
weight: 4
pinned: true
status: active
text: Alex promised to teach Mira to drive before winter.
<<<END_RECALLR_DATA>>>
```

`intimacy` moments are only imported or injected when adult content is enabled and both characters are known adults (18+).
