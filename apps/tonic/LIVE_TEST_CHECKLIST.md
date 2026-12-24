# Tonic Live NovelAI Test Checklist

Run after importing `apps/tonic/NAIPhone-ExtApp-Tonic.naiscript` into a NovelAI story alongside NAIPhone (`v9.1.12+`).

## Core & Free Sandbox (Default)
- [ ] App icon **🧪 Tonic** appears on the phone home screen even when adult content is OFF (`adultOnly: false`).
- [ ] Dashboard pill reads **Free Sandbox** by default; applying items costs 0 Clickr credits.
- [ ] **Drinks** (`Light`, `Std`, `Strong`) respect drinking-age gate (`21+` default; underage or unknown-age contacts refused).
- [ ] **Sleep Depth** buttons (`Drowsy`, `Light`, `Deep`, `Wake`, `Disturb`) update badges and inject cues into replies.
- [ ] Ringing a sleeping contact on a voice call applies a `loud` disturbance check and wakes them with a groggy cue if depth hits `0`.
- [ ] **Clear All / Sober** clears active tonics, intoxication, hangovers, sleep, room auras, and Pulse modifiers immediately.

## Economy & Cross-App Hooks
- [ ] Switching to **Clickr Shop** in Settings charges Clickr credits and blocks purchases when balance is low.
- [ ] With **Adult Content ON** and 18+ persona + contact, the **18+** Cabinet tab appears (`Warming Gel`, `Heat-Inducing Tea`, `Pheromone Mist`, `Empathy Draught`).
- [ ] Turning **Adult Content OFF** immediately hides the **18+** tab, clears `tonic_intimate`, strips adult visual tags, and clears Pulse modifiers/links.
- [ ] Moving a contact into a Mapr `bath`/`shower`/`spa` room washes off active topical oils/gels.
- [ ] During a **ZWRD** time hold, applied substances bank for frozen characters and report a sudden wave on thaw.
- [ ] Switching personas isolates active tonics/intoxication/sleep and clears the previous persona's Pulse modifiers/links.
- [ ] NovelAI Undo rolls back auto-detected passage changes (`tonic_passages_v1`).
