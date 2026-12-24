# Drift Live NovelAI Test Checklist

Run after importing `apps/drift/NAIPhone-ExtApp-Drift.naiscript` into a NovelAI story alongside NAIPhone (`v9.1.12+`).

## Core & Safety (3-Check Adult Gate)
- [ ] App icon **🌀 Drift** hides when Adult Content is OFF and shows when ON.
- [ ] Lock screen appears if the active persona is underage or has unknown age.
- [ ] Underage and unknown-age contacts never appear in the Subjects list.
- [ ] Default mode pill reads **Mode: Sandbox** (commands succeed immediately without eyewitness blocking).
- [ ] **Wake / Clear All** wakes every subject, clears commands/audio loops, removes `drift_live`/`drift_hit`, clears visual tags, and sends Pulse `clearModifier`.
- [ ] Hard limits (from Drift `## drift:limits=` and Pulse `profileSummary.limits`) block `Hypno Denial` even in Sandbox mode.

## Game Rolls (Opt-In)
- [ ] Switching to **Game Rolls** enables opposed willpower rolls, `Lv X` XP progression, Mapr eyewitness blocking, ZWRD time-stop blocking, and Tonic sleep/intoxication modifiers.
- [ ] Checking **Consented** halves subject roll resistance and prevents failure backlash.

## Triggers, Audio Loops & Cross-App Hooks
- [ ] Planting up to 6 triggers syncs `triggerWordsAdd` into Pulse (and adds `voice_trigger` when `conditioning >= 40`).
- [ ] Mentioning a planted trigger phrase in chat fires the single-turn `drift_hit` cue (with public coiled-spring tension when Mapr `isPublic` is true).
- [ ] **Fire + Vibes** triggers `naiphone:vibes:command` (`set`) for paired pattern anchors.
- [ ] Sending an Audio Loop posts the `.mp3` line to Messenger and deepens trance across Hook B clock ticks.
- [ ] Turning Adult Content OFF immediately wakes all subjects and clears Pulse modifiers and visual tags.
- [ ] Switching personas isolates trance depth, conditioning, triggers, and audio loops.
