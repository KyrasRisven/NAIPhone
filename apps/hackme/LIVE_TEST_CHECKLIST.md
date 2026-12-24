# HackMe Live NovelAI Test Checklist

Run after importing `apps/hackme/NAIPhone-ExtApp-HackMe.naiscript` into a NovelAI story alongside NAIPhone (`v9.1.12+`) and the Tampermonkey bridge.

## Core & Sandbox (Default)
- [ ] App icon **🔓 HackMe** appears on the phone home screen.
- [ ] Default mode pill reads **Mode: Sandbox**; tapping any contact opens all 5 tabs (`Notes`, `Drafts`, `Search`, `Trail`, `Vault`) immediately without a PIN prompt.
- [ ] Tapping **↻ Sync Today** runs one `budgetGenerate` call and populates Notes, Drafts, Search, and (if enabled) a Hidden Vault photo card.
- [ ] **Simulate Caught (Memory Block)** injects a strong `[ Memory — <Name> caught <Persona> snooping ]` block into the character's replies; **Forgive / Clear Memory** clears it.

## Hidden Vault Photos & Bridge
- [ ] Inside **Vault**, tapping **+ New Vault Photo** creates a card with `nai-meta-...` bridge markup.
- [ ] Tapping the card renders the photo through the Tampermonkey bridge while keeping it **hidden** from the main Gallery (`visibility: "hidden_thumbnail"`).
- [ ] Tapping **Save Copy to Gallery** surfaces the image in NAIPhone's main Gallery app.
- [ ] Deleting the Vault entry removes the image from the bridge and Gallery index.
- [ ] Turning **Enable Adult Content** off (or using an underage/unknown-age contact or persona) immediately hides `18+` Vault items and clears `hackme_private`.

## Game Mode (Opt-In)
- [ ] Switching to **Game Mode** locks devices (`🔒 Locked`).
- [ ] Physical **Sneak Peek** evaluates Mapr co-location / home room (and reports **Zero Risk** during a ZWRD time hold).
- [ ] Wrong PIN guesses return Mastermind `✓ exact` / `↔ misplaced` feedback and raise suspicion (`+20`); 5 wrong guesses lock out the device for 60 phone minutes.
- [ ] Reaching `100%` suspicion triggers **Caught Snooping**: locks device, rotates PIN, raises security tier for 7 days, injects persistent memory context, and emits `naiphone:memory:add`.

## Cross-App & Safety
- [ ] Mentioning an unread/read `🤫` secret keyword in Messenger triggers the one-turn `"Wait — how did you know that?"` slip-up alert.
- [ ] Moving a contact in Mapr appends entries to the **Trail** tab (without logging the initial startup baseline).
- [ ] Switching personas isolates device state, entries, and caught memories.
- [ ] NovelAI Undo rolls back non-pinned entries and caught memories created on the undone branch.
