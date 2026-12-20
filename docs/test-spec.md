# Test specification for the core NAIPhone script

This specification lists the tests for the main script in `src/`. It is for version 9.1.11 and later, with external app API 1.14. For the external apps in `apps/`, it covers the host side of their API and the load of their lorebook data. It does not cover their other features.

The tests have four layers:

| Layer | Name | Place | AI calls | Case IDs |
|---|---|---|---|---|
| 1 | Headless functions | Node and QuickJS, no screen | None. The test gives scripted replies. | `H-...` |
| 2 | Offline sandbox | `sandbox/` in a browser | None. The sandbox gives one fixed reply. | `S-...` |
| 3 | Online, no AI calls | A fresh NovelAI story | None | `N-...` |
| 4 | Online, with AI calls | A fresh NovelAI story | Few, with a limit for each case | `A-...` |

**Main rule:** Test each behavior in the lowest layer that can prove it. A higher layer tests only what the lower layers cannot show.

**Status:** The repo has no runner for these cases yet, except the two [existing checks](#existing-checks). The expected values of the [pure functions](#pure-functions) come from a run of the real script. The other expected results come from the source, and some of them had a short trial run. If a result differs, check the source before you report a fault.

## Contents

1. [Common rules](#common-rules)
2. [Layer 1: headless functions](#layer-1-headless-functions)
3. [Layer 2: offline sandbox](#layer-2-offline-sandbox)
4. [Layer 3: online, no AI calls](#layer-3-online-no-ai-calls)
5. [Layer 4: online, with AI calls](#layer-4-online-with-ai-calls)
6. [Known failures](#known-failures)
7. [Which layers to run](#which-layers-to-run)

## Common rules

### Existing checks

Run these two checks before all other layers. Do not repeat their work in a new case.

| Check | Command | It proves |
|---|---|---|
| Release check | `npm run check` | The full and Lite builds join and keep all code. The versions match, the types are correct, and NovelAI can read the file. The regexes are safe, and the size is under the limit. |
| Smoke test | `node sandbox/test-smoke.mjs` | The script starts in QuickJS. Home and Messenger pass the strict UI check. Mapr connects to the host. |

The smoke test reads `dist/NAIPhone.full.naiscript`. Run `npm run join` first, so that the test does not read an old file. For cases that use the slim or Lite builds (`H-LITE-01`, `H-LITE-02`, `S-BOOT-04`, and `N-LOAD-05`), run `npm run build` instead.

### Test data

All layers use [Sampleton.lorebook](../Sampleton.lorebook). It has a small town with made-up characters, and data for the phone and for each external app.

| Fact | Value |
|---|---|
| Message after the first start | `Loaded from the lorebook: 10 contacts, 4 Bloomr profiles, 2 Lustron creators. Skipped (no lorebook entry or under 18): Robin (under 18 or no known age).` |
| Contacts in storage | 11 (the 10 characters and the Player) |
| Phone clock at the first start | 09:00 |
| ID of a character | `5a3b1e00-1111-4a00-8000-` and then the number from the next table, with zeros in front (12 digits). Example for Nina: `5a3b1e00-1111-4a00-8000-000000000002` |

| Number | Character | Age | Use in the tests |
|---|---|---|---|
| 1 | Alex Sample | 30 | The player character. Alex is not a contact. |
| 2 | Nina Hart | 28 | The main contact. She has no texting rules, so a reply keeps its exact text. |
| 3 | Omar Reyes | 34 | Strict texting rules: lowercase, no emoji, no exclamation mark |
| 4 | Priya Nair | 31 | Reply language, voice messages, and a sheet that replaces the lorebook text |
| 5 | Dana O'Neill | 45 | A name with an apostrophe, and an age in words |
| 6 | Zoë Lindqvist | 26 | A name with a special letter, a new outfit each day, the main streamer |
| 7 | Marcus Bell | 30 | Same first name as number 8. His tags for Needr and Mapr do not agree. |
| 8 | Marcus Webb | 52 | Offline, and hidden from the story |
| 9 | Tim O'Neill | 10 | A child, for age checks |
| 10 | Robin Vale | Unknown | Age checks with no known age |
| 11 | Sable Quill | No number | The sheet marks her as an adult. |

Tim is a child. Use Tim only for age checks, plain messages and daily life. Never use Tim in a case with adult content. To test a refusal with adult data, use Robin.

The player has no known age at the start even though Alex Sample is 30 in the lorebook. `__PROTAGONIST__` is not linked to the Alex Sample lorebook entry at boot, and `NAIPhone Data` loads only `avatarDecryption` and the picture for the player. Before you test an adult feature that includes the player, set an adult age on the character page of the player.

`Sampleton.lorebook` has two known gaps. It has no `Tether` (`<<<TETHER_DATA>>>`) data yet. At the start, it also has no Location Chat, no listen-in chat, and no group without the player.

The category "Optional Tests" has data that does nothing at the start, because its markers end in `-OFF`. To use an optional entry, remove `-OFF` from each of its markers. The optional entries add a new contact, a second block for Omar, and broken data for the phone and the apps.

### Priority and result

- **P1:** A failure can lose user data, stop the phone, or show adult content to the wrong person or about a child.
- **P2:** A main feature does not work.
- **P3:** A small fault in text, look or order.

Write one of these results for each case: `pass`, `fail`, `blocked` or `not run`. For a failure, add the script version, the build (full, slim or Lite), the steps, and the first error line of the console.

## Layer 1: headless functions

### Method

1. Run `npm run join` (or `npm run build` for `H-LITE` cases).
2. Start the script in QuickJS with the mock host from `sandbox/test-smoke.mjs`.
3. Wait for the console line with `booted successfully`.
4. Run each test expression in the same QuickJS context, with a second `evalCode` call.

The script has no exports. However, code from the second call can read each top-level function and constant of the script by name. Thus the tests need no change in `src/`.

The mock host of the smoke test needs these additions:

| Addition | Reason |
|---|---|
| Scripted replies for `api.v1.generate` | Each pipeline case needs a known reply, an empty reply or an error. |
| A list of all `generate` calls | The cases count the calls and read `max_tokens`. |
| A list of all `ui.toast` messages | Many cases expect a message to the user. |
| A list of all opened pop-ups | The pop-ups open through `navModalOpen`. |
| History nodes with Undo and Redo | The Undo cases need a separate `historyStorage` for each node. |
| Mutable config values for `api.v1.config.get` | Adult-content switches, V5 budget, and config-memory upgrade tests. |
| Error injection for `api.v1.tokenizer.encode` | Tokenizer crash recovery in `generateChatSafely`. |
| Stub for `api.v1.script.getAllowedInput` and `waitForAllowedInput` | Input-allowance wait and retry in `budgetGenerate`. |
| A mock helper script on the message bus | Quota failover through `PHONE_HELPER_REGISTER` and `PHONE_GEN_REQUEST`. |

**Put scripted `generate` replies in the Node mock host before boot.** `src/generation/input-allowance.ts` binds `const _rawGenerate = api.v1.generate.bind(api.v1)` at script load time. If a test replaces `api.v1.generate` in the second `evalCode` call, the script ignores that replacement.

**Match each scripted reply by the kind of call, not by the order.** The first message to a contact can start up to three calls:

| Kind of call | `max_tokens` | `temperature` |
|---|---|---|
| Daily outfit | 280 | 1 |
| Chat reply | 200 (first try) | From the settings |
| Narrative outfit sync | 400 | 0.15 |

Use these rules for the cases that need storage or replies:

- Start each group of cases with a new QuickJS context and empty storage.
- Render Home, and wait for the `Loaded from the lorebook` message.
- Turn off the three background activity switches (`messengerActivity`, `enableScrollrActivity`, `enableLustronActivity`). A random roll then cannot change a result.
- Use a fixed random value for a case that depends on chance.

### Pure functions

A pure function needs no storage and no scripted reply. "Expected" shows the result as JSON. Run each call inside an async function, because some calls use `await`. In these tables, `\|` means one `|` character.

#### H-CORE: versions, IDs and shared tools (P2)

| ID | Call | Expected |
|---|---|---|
| H-CORE-01 | `compareScriptVersions("9.1.11","9.1.9")` | `1` |
| H-CORE-02 | `compareScriptVersions("9.1.11","9.1.11")` | `0` |
| H-CORE-03 | `compareAppVersions("1.0.10","1.0.9")` | `1` |
| H-CORE-04 | `escapeRegExp("a.b*c")` | `"a\\.b\\*c"` |
| H-CORE-05 | `pickDefaultPersonaId([])` | `"__PROTAGONIST__"` |
| H-CORE-06 | `pickDefaultPersonaId([{lorebookId:"g",isGroup:true},{lorebookId:"a"}])` | `"a"` |
| H-CORE-07 | `getThreadId("b","a",false) === getThreadId("a","b",false)` | `true` |
| H-CORE-08 | `getThreadId("me","g1",true)` | `"g1"` |
| H-CORE-09 | `cleanNameForContext('Dr. Maya "Mo" Chen')` | `"Dr. Maya"` |
| H-CORE-10 | `fixUtf8Mojibake("cafÃ©")` | `"café"` |
| H-CORE-11 | `normalizeUpdateRepo("https://github.com/Foo/Bar")` | `"https://foo.github.io/Bar"` |
| H-CORE-12 | `normalizeUpdateRepo("not a repo")` | `null` |
| H-CORE-13 | `sanitizeExtAppId("bad id!!")` | `"badid"` |
| H-CORE-14 | `clampUiMessageLimit(0)` | `12` |
| H-CORE-15 | `clampUiMessageLimit(99999)` | `128` |
| H-CORE-16 | `mapModelDisplayNameToCode("Xialong")` | `"xialong-v1"` |
| H-CORE-17 | `mapModelCodeToDisplayName("glm-4-6")` | `"GLM 4.6"` |
| H-CORE-18 | `applyLlmInstructionVars("Hi ${NAME} ${X}",{NAME:"Lily"})` | `"Hi Lily ${X}"` |
| H-CORE-19 | `moveHomeAppInOrder(["a","b","c"],"c","up")` | `["a","c","b"]` |
| H-CORE-20 | `prepareTtsText("See you at 8pm :)")` | `"See you at 8pm"` |
| H-CORE-21 | `clampTtsNum(9)` | `2` |
| H-CORE-22 | `getContrastTextColor("#000000")` | `"#F5F5F5"` |
| H-CORE-23 | `mixHexColors("#000000","#ffffff",0.5)` | `"#808080"` |
| H-CORE-24 | `sanitizeUiParts([{type:"text",text:"a"},"stray"],"p",[])` | `[{"type":"text","text":"a"},{"type":"text","text":"stray"}]` |

#### H-CLOCK: clock, date and weather (P2)

| ID | Call | Expected |
|---|---|---|
| H-CLOCK-01 | `parseDisplayClock("21:05")` | `{"h":21,"m":5}` |
| H-CLOCK-02 | `parseDisplayClock("9:05 PM")` | `null` |
| H-CLOCK-03 | `inferClockDayDelta(23,0)` | `1` |
| H-CLOCK-04 | `inferClockDayDelta(0,23)` | `0` |
| H-CLOCK-05 | `(()=>{const v={hour:23,minute:50,enabled:true};return [setVirtualClockTime(v,0,10),v.dayIndex]})()` | `[1,1]` |
| H-CLOCK-06 | `setVirtualClockTime({hour:0,minute:10,enabled:true},23,50)` | `0` |
| H-CLOCK-07 | `shiftTrackedDate(12,31,1)` | `{"month":1,"day":1,"years":1}` |
| H-CLOCK-08 | `shiftTrackedDate(1,1,-1)` | `{"month":12,"day":31,"years":-1}` |
| H-CLOCK-09 | `shiftTrackedDate(2,28,1)` | `{"month":3,"day":1,"years":0}` |
| H-CLOCK-10 | `minutesElapsedOnVirtualClock(23,50,0,10)` | `20` |
| H-CLOCK-11 | `timeSkipMinutes({hour:8},{hour:23,minute:0})` | `540` |
| H-CLOCK-12 | `timeSkipMinutes({minutes:60},{hour:23,minute:0})` | `60` |
| H-CLOCK-13 | `formatClockTime({hour:0,minute:5,enabled:true})` | `"00:05"` |
| H-CLOCK-14 | `getOrdinalSuffix(11)` | `"th"` |
| H-CLOCK-15 | `getOrdinalSuffix(22)` | `"nd"` |
| H-CLOCK-16 | `getContextSeason(1,15)` | `"winter"` |
| H-CLOCK-17 | `getWeatherTypeFromState(getWeatherStateFromType("rain_cloudy"))` | `"rain_cloudy"` |
| H-CLOCK-18 | `normalizeStoredWeatherType("")` | `"sunny"` |

#### H-MERGE: merge of two saves (P1)

Two parts of the phone can save at the same time. The merge must keep both changes. The first value is the old state, the second value is "mine", and the third value is "theirs".

| ID | Case | Call | Expected |
|---|---|---|---|
| H-MERGE-01 | Each side changes a different key | `csMerge({a:1,b:1},{a:2,b:1},{a:1,b:3},"")` | `{"a":2,"b":3}` |
| H-MERGE-02 | Both sides add an item | `csMergeList([{id:"1"},{id:"2"}],[{id:"1"},{id:"2"},{id:"3"}],[{id:"1"},{id:"2"},{id:"4"}])` | `[{"id":"1"},{"id":"2"},{"id":"4"},{"id":"3"}]` |
| H-MERGE-03 | One side deletes, the other side adds | `csMergeList([{id:"1"},{id:"2"}],[{id:"1"}],[{id:"1"},{id:"2"},{id:"4"}])` | `[{"id":"1"},{"id":"4"}]` |
| H-MERGE-04 | One side changes the order | `csMergeList([{id:"1"},{id:"2"}],[{id:"2"},{id:"1"}],[{id:"1"},{id:"2"}])` | `[{"id":"2"},{"id":"1"}]` |
| H-MERGE-05 | Both sides change the clock | `csMerge({virtualClock:{h:1}},{virtualClock:{h:2}},{virtualClock:{h:3}},"")` | `{"virtualClock":{"h":2}}` |
| H-MERGE-06 | Broken saved text | `tryParseChatState("{bad")` | `null` |
| H-MERGE-07 | Empty saved object | `isValidChatState({})` | `false` |
| H-MERGE-08 | No real data | `hasRealChatStateData({contacts:[],threads:{}})` | `false` |

#### H-TEXT: clean-up of a reply (P2)

| ID | Call | Expected |
|---|---|---|
| H-TEXT-01 | `stripThinkBlocks("<think>secret</think>Hi")` | `"Hi"` |
| H-TEXT-02 | `stripThinkBlocks("secret plan</think>Hi")` | `"Hi"` |
| H-TEXT-03 | `stripWrappingQuotes('"Hello there"')` | `"Hello there"` |
| H-TEXT-04 | `stripWrappingQuotes('"Hi" she said "bye"')` | `"\"Hi\" she said \"bye\""` |
| H-TEXT-05 | `truncateAtSpeaker("Hi\nMaya: hello",["Maya"])` | `"Hi"` |
| H-TEXT-06 | `truncateAtSpeaker("Note: bring milk",["Kai"])` | `"Note: bring milk"` |
| H-TEXT-07 | `parseCoTFromModelReply("⟅THOUGHT: hmm⟆ Hi there",{enableCoT:true,useFrozenThought:false})` | `{"message":"Hi there","thought":"hmm","partialFallback":false}` |
| H-TEXT-08 | `scrubLeakedReasoning("Hey, are you home?")` | `"Hey, are you home?"` |
| H-TEXT-09 | `isWholeInBrackets("[hi]","[","]")` | `true` |
| H-TEXT-10 | `isWholeInBrackets("[a] b [c]","[","]")` | `false` |
| H-TEXT-11 | `isSignOffMessage("good night!")` | `true` |
| H-TEXT-12 | `textRulesFromLore("She never uses emojis.")` | `{"emoji":"never"}` |
| H-TEXT-13 | `enforceTextRules("hi 😀 there",{emoji:"never"})` | `"hi there"` |
| H-TEXT-14 | `enforceTextRules("see you at 8 on 12/5 xo",{emoji:"never"})` | `"see you at 8 on 12/5 xo"` |
| H-TEXT-15 | `getActiveMsgText({text:"a",attempts:[{id:"1",text:"x"},{id:"2",text:"y"}],current:2})` | `"y"` |
| H-TEXT-16 | `getActiveMsgText({text:"a",attempts:[{id:"1",text:"x"}],current:5})` | `"a"` |
| H-TEXT-17 | `parseXialongMessengerSpeakerSegments("Lily: Hi\nMaya: Yo",["Lily","Maya"])` | `[{"speaker":"Lily","text":"Hi"},{"speaker":"Maya","text":"Yo"}]` |
| H-TEXT-18 | `parseXialongMessengerSpeakerSegments("dinner: pasta",["Lily"])` | `null` |
| H-TEXT-19 | `nameIndexIn("is anna here","Ann")` | `-1` |
| H-TEXT-20 | `extractPersonaDirectiveHint("me: say hi")` | `"say hi"` |
| H-TEXT-21 | `userMessageRequestsPersonaRegen("re: shorter")` | `true` |

#### H-MARK: markers in a reply (P2)

The AI model writes a marker to change the phone state. The user must never see the marker text.

| ID | Call | Expected |
|---|---|---|
| H-MARK-01 | `extractLeaveMarker("Bye.\nLEAVE")` | `{"text":"Bye.","leave":true}` |
| H-MARK-02 | `extractLeaveMarker("I will leave now")` | `{"text":"I will leave now","leave":false}` |
| H-MARK-03 | `extractModeMarker("Hi\nMODE: in person")` | `{"text":"Hi","inPerson":true}` |
| H-MARK-04 | `extractModeMarker("MODE: texting")` | `{"text":"","inPerson":false}` |
| H-MARK-05 | `extractSceneMarker("Hi\n⟪SCENE place: kitchen; wearing: red coat⟫")` | `{"text":"Hi","patch":{"place":"kitchen","wearing":"red coat"}}` |
| H-MARK-06 | `extractHexMarker("Hi\n⟪HEX: hair turns blue \| looks: blue hair \| lasts: 5⟫")` | `{"text":"Hi","cast":{"change":"hair turns blue","looks":"blue hair","lasts":5}}` |
| H-MARK-07 | `extractHexMarker("Hi")` | `{"text":"Hi","cast":null}` |
| H-MARK-08 | `extractHexBrokenMarker("Hi\nHEX BROKEN")` | `{"text":"Hi","broken":true}` |
| H-MARK-09 | `extractReplyBlurb("⟪She smiles.⟫ Hi!",["Lily"])` | `{"text":"Hi!","blurb":"She smiles.","before":true}` |

#### H-BUDGET: size limits (P2)

| ID | Call | Expected |
|---|---|---|
| H-BUDGET-01 | `estimateTokenCount("hello world")` | `4` |
| H-BUDGET-02 | `(await capLoreTextToBudget("--- A ---\naaa\n--- B ---\nbbb","glm-4-6",1000)).note` | `""` |
| H-BUDGET-03 | `(await capLoreTextToBudget("\n--- A ---\n"+"a ".repeat(400)+"\n--- B ---\nbbb","glm-4-6",120,["B"])).text` | `"\n--- B ---\nbbb"` |
| H-BUDGET-04 | `(await capLoreTextToBudget("\n--- A ---\n"+"a ".repeat(400)+"\n--- B ---\nbbb","glm-4-6",120,["B"])).note` | `"Lorebook trimmed: 1 block was left out to fit (\"A\")."` |
| H-BUDGET-05 | `scrubBlobsForGeneration("x data:image/png;base64,"+"A".repeat(3000)+" y")` | `"x [image] y"` |
| H-BUDGET-06 | `hasUnbrokenBlob("a".repeat(5000))` | `true` |
| H-BUDGET-07 | `hasUnbrokenBlob("normal text")` | `false` |
| H-BUDGET-08 | `parseAvailableOutputBudget(new Error("Insufficient output token budget. Requested: 200, Available: 57"))` | `57` |
| H-BUDGET-09 | `_pruneTokenCounterList([{ts:1,tokens:5}],Date.now())` | `[]` |
| H-BUDGET-10 | `countThatFits([10,20,30],35,true)` | `2` |
| H-BUDGET-11 | `countThatFits([10,20,30],35,false)` | `1` |

#### H-AGE: age, gender and adult content (P1)

| ID | Call | Expected |
|---|---|---|
| H-AGE-01 | `readLoreAge("Age: 17. Student.")` | `{"age":"17","ambiguous":false}` |
| H-AGE-02 | `readLoreAge("She is twenty-three years old")` | `{"age":"23","ambiguous":false}` |
| H-AGE-03 | `readLoreAge("no age here")` | `{"age":null,"ambiguous":false}` |
| H-AGE-04 | `scrollrTopicNeedsAdults("sexual")` | `true` |
| H-AGE-05 | `isAdultOnlyHomeApp("Lustron")` | `true` |
| H-AGE-06 | `shouldHideAdultApps({},false)` | `true` |
| H-AGE-07 | `parseGenderToken("F")` | `"female"` |
| H-AGE-08 | `normalizeContactGender("woman")` | `"female"` |

#### H-IMG: picture prompts (P2)

| ID | Call | Expected |
|---|---|---|
| H-IMG-01 | `repairImagePromptBrackets("⦗rating:safe, 1girl, park⦘\n⟬⟨Lily⟩, smile")` | `"⦗rating:safe, 1girl, park⦘\n⟬⟨Lily⟩, smile⟭"` |
| H-IMG-02 | `messageTextHasImagePrompt("⦗rating:safe, 1girl, smile, park⦘")` | `true` |
| H-IMG-03 | `messageTextHasImagePrompt("Look at [1girl, smile, park]")` | `false` |
| H-IMG-04 | `stripImagePromptsForNoImages("Look ⦗rating:safe, 1girl⦘ here")` | `"Look  here"` |
| H-IMG-05 | `applyBannedTagsToImagePromptText("⦗rating:safe, hat, 1girl⦘","hat")` | `"⦗rating:safe, 1girl⦘"` |
| H-IMG-06 | `normalizeCharNameChevrons("⟬Lily, smile⟭",["Lily"])` | `"⟬⟨Lily⟩, smile⟭"` |
| H-IMG-07 | `formatWeightedTag({tag:"rain",weight:1.2})` | `"1.2::rain::"` |
| H-IMG-08 | `["V","S","H"].map(a=>aspectToDimensions(a).width)` | `[832,1024,1216]` |
| H-IMG-09 | `dimensionsToAspect(832,1216)` | `"V"` |
| H-IMG-10 | `normalizeGenSettings({steps:999})` | `{"v5":{"steps":23,"scale":5,"rescale":0},"v45":{"steps":28,"scale":5,"rescale":0}}` |
| H-IMG-11 | `cameraMomentAllowsSelfie("She took a selfie with him.","")` | `true` |

#### H-OUTFIT: outfits (P2)

| ID | Call | Expected |
|---|---|---|
| H-OUTFIT-01 | `validateOutfitSlotCoverage("white shirt, blue jeans, sneakers").valid` | `true` |
| H-OUTFIT-02 | `validateOutfitSlotCoverage("white shirt").missingSlots` | `["bottom"]` |
| H-OUTFIT-03 | `classifyOutfitTagSlot("red dress")` | `"full_body"` |
| H-OUTFIT-04 | `classifyOutfitTagSlot("denim jacket")` | `"top"` |
| H-OUTFIT-05 | `garmentTagMatchesPiece("red wool coat","coat")` | `true` |
| H-OUTFIT-06 | `garmentTagMatchesPiece("white shirt","jacket")` | `false` |
| H-OUTFIT-07 | `removeSuppressedOutfitTags("red coat, white shirt, black scarf","scarf")` | `"red coat, white shirt"` |
| H-OUTFIT-08 | `narrativeOutfitGate("She takes off her jacket.","story")` | `true` |
| H-OUTFIT-09 | `narrativeOutfitGate("The rain falls.","story")` | `false` |

#### H-APPS: rules of the built-in apps (P2)

| ID | Call | Expected |
|---|---|---|
| H-APPS-01 | `cashOutPons(depositPons(12345))` | `12345` |
| H-APPS-02 | `cashOutPons(depositPons(16777216))` | `16777215` |
| H-APPS-03 | `cashOutPons("garbage")` | `0` |
| H-APPS-04 | `scanTierSeal("power",forgeTierSeal("power",3))` | `3` |
| H-APPS-05 | `clickrUpgradeCost(0)` | `500` |
| H-APPS-06 | `getClickrPayouts(0)` | `{"yellow":1,"orange":2,"red":5}` |
| H-APPS-07 | `getClickrHeartChances(0)` | `{"yellow":87,"orange":11,"red":2}` |
| H-APPS-08 | `lustronClampSpiciness(99)` | `10` |
| H-APPS-09 | `lustronPostPrice("image",3)` | `100` |
| H-APPS-10 | `lustronDistributePollVotes(3,1).reduce((a,b)=>a+b,0)` | `100` |
| H-APPS-11 | `_tryParseBloomrProfileResponse("NAME: Lily\nSEX: F\nBIO: Likes rain\nPOPULARITY: 85").popRaw` | `8.5` |
| H-APPS-12 | `_tryParseBloomrProfileResponse('{"name":"Lily","bio":"hi"}')` | `null` |
| H-APPS-13 | `stripScrollrMentionPrefix("@Anna: hello")` | `"hello"` |
| H-APPS-14 | `actionRollsFor("hard",0)` | `{"fails":35,"partly":65,"works":97}` |
| H-APPS-15 | `actionRollsFor("easy",0)` | `{"fails":5,"partly":20,"works":93}` |
| H-APPS-16 | `parseActionDifficulty("banana")` | `null` |
| H-APPS-17 | `hexStatShown(9,5)` | `10` |
| H-APPS-18 | `hexOffsetFromShown(5,8)` | `3` |
| H-APPS-19 | `hexTriggeredRules(['whenever Kai says "good girl", she blushes'],"You are a good girl").length` | `1` |
| H-APPS-20 | `normalizeStoryArc("junk")` | `null` |
| H-APPS-21 | `messagesSinceStamp([{id:"1"},{id:"2"},{id:"3"}],"2",10)` | `[{"id":"3"}]` |
| H-APPS-22 | `messagesSinceStamp([{id:"1"},{id:"2"},{id:"3"}],undefined,2)` | `[{"id":"2"},{"id":"3"}]` |

#### H-LORE: lorebook data, unread counts and activity rates (P2)

| ID | Call | Expected |
|---|---|---|
| H-LORE-01 | `lorebookActivationKeyMentionedInText("the cat sat","cat",true)` | `true` |
| H-LORE-02 | `lorebookActivationKeyMentionedInText("concatenate","cat",true)` | `false` |
| H-LORE-03 | `npdPicIn(npdPicOut("data:image/png;base64,iVBORw0KGgo="))` | `"data:image/png;base64,iVBORw0KGgo="` |
| H-LORE-04 | `npdGet("\n  red, blue\n","l")` | `["red, blue"]` |
| H-LORE-05 | `npdAutoSaveClean(500)` | `60` |
| H-LORE-06 | `npdAutoSaveClean("x")` | `0` |
| H-LORE-07 | `countUnreadInThread([{id:"1",senderId:"a"},{id:"2",senderId:"me"},{id:"3",senderId:"a"}],"1","me")` | `1` |
| H-LORE-08 | `countUnreadInThread([{id:"1",senderId:"a",timestamp:5},{id:"3",senderId:"a",timestamp:9}],"gone","me",6)` | `1` |
| H-LORE-09 | `unreadBadgeText(150)` | `"99+"` |
| H-LORE-10 | `normalizeActivityRate(undefined)` | `100` |
| H-LORE-11 | `normalizeBackgroundBaseRate(0)` | `1` |
| H-LORE-12 | `getBackgroundTriggerChance({},2,100)` | `10` |
| H-LORE-13 | `getBackgroundTriggerChance({useCustomBackgroundBaseRate:true,backgroundBaseRate:100},4,400)` | `100` |

### H-PIPE: reply pipeline

These cases call `generateChatReply(contactId, text)` and use scripted replies. "Calls" counts only the chat replies.

| ID | Priority | Steps | Expected | Calls |
|---|---|---|---|---|
| H-PIPE-01 | P1 | Send a message. Give a normal reply. | The function returns `true`. The thread has the player message and then the reply. The clock does not move back. | 1 |
| H-PIPE-02 | P2 | Send the first message to Zoë. Send a second message. | The first message starts one call for the daily outfit. The second message starts no such call. | 2 |
| H-PIPE-03 | P2 | Give two empty replies (non-Xialong model, CoT off, no forced photo). | `max_tokens` is 200 and then 320. The thread gets no reply. The message `No reply came. Try again.` shows. | 2 |
| H-PIPE-04 | P1 | Give an error. | The function returns `false`. The player message stays. `isGeneratingChat` is `false`. The message `Connection Error: Message failed to send.` shows. | 1 |
| H-PIPE-05 | P1 | Redo the last reply (`contextOptions: { replaceMsgId }`, the 11th argument of `generateChatReply`). Give an error. | The old reply stays. | 1 |
| H-PIPE-06 | P2 | Redo the last reply (`contextOptions: { replaceMsgId }`, the 11th argument of `generateChatReply`). Give a normal reply. | The new reply replaces the old reply. | 1 |
| H-PIPE-07 | P2 | Call `generateAltReply(contactId, msgId)`. | The message keeps its first text. `attempts` has one new text, and `current` is 1. | 1 |
| H-PIPE-08 | P1 | Call `generateAltReply`. Give only empty replies. | The message does not change. The message `Alt generation produced no reply.` shows. | 1 or more |
| H-PIPE-09 | P1 | Start two sends at the same time. | The results are `[true,false]`. The thread has one player message and one reply. | 1 |
| H-PIPE-10 | P2 | Send `[It rains]`. | The thread gets the system message `[ It rains ]`. | 0 |
| H-PIPE-11 | P2 | Turn on roleplay for Nina. Give a reply with a SCENE marker. | `getSceneCard` has the new place and clothes. The reply shows no marker. | 1 |
| H-PIPE-12 | P2 | Turn on roleplay for Nina. Give a reply that ends with a `LEAVE` line. | The thread gets `🚪 Nina Hart has left the chat.` The result of `chatLeftFor` has `by: "them"`. | 1 |
| H-PIPE-13 | P2 | Call `routedGenerate` with no helper script. Give a quota error. | The caller gets the original error. | 1 |
| H-PIPE-14 | P3 | Call `generateShortAnswer`. Give an empty answer first. | The second call has 500 more tokens. The answer is correct. | 2 |
| H-PIPE-15 | P1 | Swipe a reply in a group chat. | The new text belongs to the same character as the old text. | 1 |
| H-PIPE-16 | P1 | Register a mock helper on the bus (`PHONE_HELPER_REGISTER`). Call `routedGenerate` when the local call throws an output-quota error. | The host sends `PHONE_GEN_REQUEST` to the helper and returns the helper reply. | 1 local fail, 1 helper |
| H-PIPE-17 | P1 | Call `generateChatSafely` when `routedGenerate` throws a tokenizer `RangeError` stack error and one line fails `api.v1.tokenizer.encode`. | It cleans the text, drops only the crashing line, shows the skipped-line warning, and returns the reply. | 3 |
| H-PIPE-18 | P2 | Call `budgetGenerate` when `generate` throws `Insufficient input token budget. Uncached tokens: 500, Available: 100`. | It calls `waitForAllowedInput(500)` and retries once. | 2 |
| H-PIPE-19 | P2 | Turn on Hardcore mode (`threadRealism`) for Nina with 1 retry and 0 Hardcore Gems. Call `generateAltReply`, then call it again. | The first swipe uses the last retry. The second swipe stops with `Hardcore: you have no retries left.` (Bug 192). | 1 |
| H-PIPE-20 | P2 | Set chat model to Xialong (`xialong-v1`). Give a rejected reply on try 1 and a valid reply on try 2. | `max_tokens` starts at 110 and rises to 176. The second reply posts cleanly (Bugs 56, 58, 66). | 2 |
| H-PIPE-21 | P2 | Put an active hex on Nina. Give a reply that ends with `HEX BROKEN`. | The hex clears. The saved message has no `HEX BROKEN` text. | 1 |
| H-PIPE-22 | P2 | Call `generateChatReply` with `contextOptions: { replyAsPersona: true }` and a `me:` directive. | The reply posts under the current persona ID, without the `me:` prefix. | 1 |
| H-PIPE-23 | P2 | Start auto-chat on a group, then give an empty reply or delete the group. | Auto-chat stops cleanly with no loop and no console error (Bug 188). | 1 or 0 |

### H-STATE: stored state

| ID | Priority | Steps | Expected |
|---|---|---|---|
| H-STATE-01 | P1 | Load the state two times. Change Nina in copy 1 and Omar in copy 2. Save both copies at the same time. | Storage has both changes. |
| H-STATE-02 | P1 | Send at least one message first (so `threads` is not empty). Make a JSON copy of the state that has only one contact. Save the copy. | The save stops. The message starts with `SAVE BLOCKED: Contact roster collapsed (11 -> 1)`. Storage still has 11 contacts. |
| H-STATE-03 | P1 | Load the state. Delete contacts from this loaded state. Save the state. | The delete works. The save guard does not stop it. |
| H-STATE-04 | P1 | Save messages. Start a second context with the same storage. | All contacts, threads, settings and Credits are the same. |
| H-STATE-05 | P1 | Save contacts and wait until `contacts_data_backup` exists. Put broken text in the store `contacts_data`. Start the script. | The script loads the contacts from `contacts_data_backup`. It does not write an empty list over the backup. |
| H-STATE-06 | P1 | Save messages at node 1 and node 2. Go back to node 1, and call `onHistoryNavigatedHook()`. | The messages of node 2 are gone. Contacts and settings stay. |
| H-STATE-07 | P2 | Change two different settings at the same time with `savePrefs`. | Both changes stay. |
| H-STATE-08 | P2 | Start the script with each legacy shape: (1) v2 `chat_sim_data` (`checkAndMigrateLegacyData` sets `chat_sim_data_migrated`), (2) combined `chat_sim_data_v3` plus flat `nai_img_requests` (`runStorageDataMigrationIfNeeded`, both approved and canceled), and (3) prefs with `modelName: "Llama 3 Erato"` or `modelOverride: true`. | Each migration runs one time, converts to the current shape, and loses no data. Cancel leaves legacy data untouched. |
| H-STATE-09 | P1 | Switch the persona while a reply runs. | The reply goes to the thread of the first persona. No new message is lost. |
| H-STATE-10 | P3 | Call `tryConsumeChatClickrCheat("/hesoyam 50000")`. | The result is `true`. Clickr has 50000 more Credits. Normal text gives `false`. |
| H-STATE-11 | P1 | Spend Credits at node 2. Go back to node 1, and then to node 2. | Undo returns the spent Credits. Redo takes them again. Earned Credits stay. |
| H-STATE-12 | P1 | Turn on `"Keep lorebook data out of the story file"` (`npdMemRebase(true)`). Change one field on Nina, reload state, then remove `NAIPhone Data` from the lorebook and read again. | Unchanged fields strip to `npdLb` and refill from the lorebook. The edited field stays in story storage. Missing lorebook data warns one time without erasing `npdLb` (Bug 115). |
| H-STATE-13 | P1 | Delete Omar (`inContacts = false`) and test `withoutDeletedContacts` and `scrollrPostsWithoutDeleted`. Reload from lorebook. Also delete `__PROTAGONIST__`. | Omar stays deleted, leaves group prompts and Scrollr prompts, and does not return on lorebook reload. The player profile stays (Bugs 24, 42, 109). |
| H-STATE-14 | P1 | Give a contact the same `displayName` as the player (`__PROTAGONIST__`) and save state. | The player profile stays intact (Bug 4). |
| H-STATE-15 | P1 | Call `migrateLorebookId` to link or unlink a contact that already has messages, hex, conditions, agenda, beats, past scenes, and reference photos. | All chats, unread marks, and character data move to the new ID. An empty entry does not wipe an existing chat (Bugs 13, 44, 45, 46). |
| H-STATE-16 | P1 | Clickr `runOopsie` (adult content on): (a) switch persona while `runOopsie` runs, and (b) force `buildChatGenerationContext` to return `null` after Credits are taken. | (a) Both Oopsie messages land in the thread of the first persona (Bug 141). (b) Spent Credits return on early exit (Bug 33). |
| H-STATE-17 | P1 | Check adult-content safety across Scrollr, Lustron, and Clickr with Tim, Robin, a Location Chat, a listen-in chat, and a group without the player. | With adult content off, Scrollr strangers omit sexual topics. Lustron excludes Tim and Robin from creators, comments, pickers, peers, and collabs. `clickrAdultTargets` excludes Tim, Robin, Location Chat, listen-in chats, and groups without the player (Bugs 10, 12, 19, 36). |
| H-STATE-18 | P2 | Change a header config value, bump `SCRIPT_VERSION`, reset the panel value, and run `restoreConfigAfterUpdate()`. Repeat for an unchanged setting whose header default changed. | The choice of the player stays kept. The untouched setting follows the new default (Bug 221). |
| H-STATE-19 | P2 | Set `v5_image_budget` to 2. Call `resolveImageModel` and `noteV5ImageSpent` two times, then one more time, then `resetV5Budget`. | The first two images use V5. The third drops to V4.5 with a toast. Reset restores V5 (Bug 92). |
| H-STATE-20 | P2 | Save asymmetric relationships (`updateRelationship` A to B and B to A) and a timed condition (`Conditions`) across two chats. | Both relationship directions stay distinct. Each reply counts down the condition one time (Bugs 48, 99, 159). |
| H-STATE-21 | P2 | Apply Plix actions, make a manual edit, then undo the last changes of Plix. Also set a Plix story note and simulate a failed or undone story generation. | Plix undo reverts only the changes of Plix. The story note stays until a story generation succeeds (Bugs 96, 227). |
| H-STATE-22 | P2 | Archive and restore a scene (`endScene`, `restoreScene`). Call `refineImagePrompt` and `chatPhotoBasePrompt` with a removed tag and negative tags. | The scene restores cleanly. Removed tags stay gone, negative tags apply, and style tags do not repeat (Bugs 18, 90, 91). |

### H-INJ: story injection

Call `onBeforeContextBuildHook({model:"glm-4-6"})`, and read the returned lorebook entries.

| ID | Priority | Condition | Expected |
|---|---|---|---|
| H-INJ-01 | P1 | Nina has messages. | The entry `📱 Phone History (Omniscient)` has `[ Private SMS Thread: Player & Nina Hart ]`. Each line has the form `Name (HH:MM): text`. |
| H-INJ-02 | P1 | `contextVisible` of Nina is `false`. | No entry has the messages of Nina. |
| H-INJ-03 | P2 | `autoStoryInjection` is `false`. | The hook returns no phone history. |
| H-INJ-04 | P2 | `storyContextTime` is on, and the clock is at 21:05. | The entry `🕒 Phone Time` has `[ Current time: 21:05 ]`. This also works when `autoStoryInjection` is `false`. |
| H-INJ-05 | P2 | The threads are larger than the injection limit. | The entries fit the limit. The newest messages stay. |
| H-INJ-06 | P2 | Call `buildDebugContext(contactId)`. | The text has the newest message. No AI call starts. |

### H-RPC: requests from external apps

Call `handleExternalRpcRequest("ext-test", {requestId, method, params})`. Replace `sendToExternalScript` with a function that records each answer. The protocol is in [external-apps.md](external-apps.md).

| ID | Priority | Method and params | Expected answer |
|---|---|---|---|
| H-RPC-01 | P1 | `isAdult` with the ID of Tim, and then of Robin | `isAdult: false` in both answers |
| H-RPC-02 | P1 | `isAdult` with no ID | `ok: false`, `Missing contactId` |
| H-RPC-03 | P1 | `adjustClickrBalance` with 100, then with -500, from 0 Credits | The first answer has `applied: true`. The second answer has `applied: false`, `insufficient: true` and 100 Credits. |
| H-RPC-04 | P1 | Two `adjustClickrBalance` calls at the same time. Together they need more Credits than exist. | Only one call has `applied: true`. |
| H-RPC-05 | P2 | `advanceClock` with 90 minutes, from 09:00 | `formatted: "10:30"` |
| H-RPC-06 | P2 | `advanceClock` with 99999999 minutes, with the date on | The answer is correct, and the date moves by one year at most. |
| H-RPC-07 | P2 | `appendThreadMessages` with one message from the persona and one message from the contact | `added: 2`. Then `getRecentThreadMessages` gives both messages in order. |
| H-RPC-08 | P2 | `appendThreadMessages` with an unknown contact | `ok: false`, `Unknown contact or no messages` |
| H-RPC-09 | P2 | `getRecentThreadMessages` with an unknown contact | `ok: true`, with an empty list |
| H-RPC-10 | P2 | `budgetGenerate` with one message | Progress `queued`, then progress `started`, then the answer. One AI call. |
| H-RPC-11 | P2 | `budgetGenerate` with no messages | `ok: false`, `Missing messages`. No AI call. |
| H-RPC-12 | P2 | `validateOutfitSlots` with `white shirt` | `missingSlots: ["bottom"]` |
| H-RPC-13 | P2 | `ensureContact` with no ID | `ok: false`, `Missing lorebookId` |
| H-RPC-14 | P2 | `noSuchMethod` | `ok: false`, `Unknown RPC method: noSuchMethod` |
| H-RPC-15 | P2 | `getChatChannel` with the ID of Nina, then with an unknown ID | First returns `{ channel, threadId, nearbyIds }` (`ok: true`). Second returns `ok: false`, `Unknown contact`. |
| H-RPC-16 | P2 | `getTtsVoices` | `ok: true` with `defaults` and non-group `contacts` voice fields. |
| H-RPC-17 | P1 | `sendThreadRoleplay` from an `adultOnly` app into the chat of Tim, or with adult content off | `ok: false`, `Adult content blocked for this chat`. |
| H-RPC-18 | P2 | `ensureContact` with `addToContacts: false` for a character not yet in contacts | `ok: true`, `inContacts: false` (the contact stays out of the contact list — Bug 124). |
| H-RPC-19 | P2 | Each other read-only RPC in `src/external-apps/rpc-requests.ts`, with correct params and with empty params (test side-effect RPCs `triggerBackgroundActivity`, `openHexModal`, `bloomrOpenChat`, and `ensureOutfitSlotCoverage` separately with mocks). | One answer for each request, expected error on missing required params, and no error in the console. |

### H-HOOKS: cross-app hooks (Hooks A to E) and incoming messages

Call `handleIncomingExternalMessage(fromScriptId, data)` and record outbound messages from `sendToExternalScript`.

| ID | Priority | Steps | Expected |
|---|---|---|---|
| H-HOOKS-01 | P2 | Hook A: send `naiphone:provider:register` (`outfit`) and `naiphone:outfit:pushSnapshot`, then resolve with `resolveEffectiveOutfit` and `getOutfitStack`. Then send `app:unregister`. | The provider snapshot merges by priority (`patch` keeps the base, `replace` swaps it). After unregister, the provider no longer supplies clothes (Bug 125). |
| H-HOOKS-02 | P2 | Hook A closet relay: send `naiphone:outfit:pushWardrobe` and addressed `naiphone:outfit:removeItem`, `addItem`, `wearOutfit`, and `releaseOutfit`. | The wardrobe stores cleanly. Addressed commands relay to the provider one time without double removal. |
| H-HOOKS-03 | P2 | Hook B: advance the clock (`emitClockTick`) two times and send `naiphone:clock:getState`. | Tick sequence numbers increase strictly. `getState` returns the current clock, date, and weather payload. |
| H-HOOKS-04 | P1 | Hook C: send two `naiphone:gallery:register` calls at the same time, and queue two `queueBridgeImagePurge` sets before the next redraw. | Both gallery entries stay (Bug 51). `takePendingBridgeImagePurgePart` merges all queued IDs (Bug 165). |
| H-HOOKS-05 | P2 | Hook D and Location Chat: register a `location` provider, push snapshots that place Nina with the Player, sync Location Chat, then move Nina away. Also push a stream with `naiphone:stream:pushState` and call `syncStreamToLocationChat` and `removeSyncedThreadMessages`. | Location Chat opens when Nina is in the same place, strips emoji from speech, and shows `Nobody else is here right now.` when alone. Stream messages sync and remove cleanly. |
| H-HOOKS-06 | P2 | Hook E and API 1.13/1.14: send `app:register`, `app:set-context` (with `slot`, `target`, `chatPlacement`, and `threadSections`), `app:set-chat-button`, `app:set-character-visual-tags`, and `app:unregister` from a different script ID and then from the owner script ID. | Context blocks, chat buttons, and visual tags register. Only the owner script can unregister the app. A change to adult content broadcasts `host:adult-changed`. |

### H-CALL: voice calls

The cases H-CALL-01 to H-CALL-17 are in [voice-calls-spec.md](voice-calls-spec.md#15-tests). They are P1, because a wrong call state changes each reply of the chat. Use `startCall(contactId)`, `generateChatReply(contactId, text)` and `hangUpCall(contactId)` with scripted replies. A reply can end with the line `CALL: ended`, `CALL: declined` or `CALL: no answer`.

### H-DATA: lorebook data of the phone and the apps

Start the main script and the apps in one message bus, as in `sandbox/test-smoke.mjs`. Run the `onScriptsLoaded` hook of each app, because Pulse and Vibes use it to find the phone. Then open each app one time with `launchExternalPhoneApp(appId,"launch")`. Run all cases with adult content on, unless the case says something different.

Call each function in the script of its app. Pass the `Sampleton.lorebook` entries to `importPulseLorebookData` and `importVibesLorebookData`. Pass the lorebook text of Nina to `parseDressRules`. Pass the loaded `state` of the app to `loadPlansFromLorebook`. No case here starts an AI call, and no case writes an error in the console.

| ID | Priority | App | Steps | Expected |
|---|---|---|---|---|
| H-DATA-01 | P1 | NAIPhone | Start the phone for the first time. | The import message and the contacts agree with the [test data](#test-data). |
| H-DATA-02 | P2 | NAIPhone | Read the character sheet of Nina. | The sheet has 25 fields and 7 stats. |
| H-DATA-03 | P2 | NAIPhone | Read the pictures of Nina and Omar. | Each picture is a `data:image/png` URL. |
| H-DATA-04 | P1 | NAIPhone | Call `buildNaiphoneLoreData()`, and then `npdParse` with its text. | The text has 10 contacts, 4 Bloomr profiles, 2 Lustron creators and the player, which is 17 blocks. |
| H-DATA-05 | P2 | NAIPhone | Turn on "Optional: New contact for NAIPhone". Start the phone. | The lorebook has a new entry for Casey Newman, and Casey is a contact. |
| H-DATA-06 | P2 | NAIPhone | Turn on "Optional: Later block for NAIPhone". Start the phone. | `replyVerbosity` of Omar is 16, and `avatarColor` is `#2980b9`. His texting rules stay. |
| H-DATA-07 | P1 | NAIPhone | Turn on "Optional: Broken data for NAIPhone". Start the phone. | The load ends. The message names `Nobody Here` as skipped. The reply length, the stats and the picture of Nina stay. Her wrong emoji type is gone. |
| H-DATA-08 | P1 | Mapr | Read the state after the first start of the app. | The world is Sampleton, with 3 districts and 15 places. The starter places are gone. |
| H-DATA-09 | P1 | Mapr | Repeat H-DATA-08 with adult content off. | The map has 14 places. `members_club` is not on the map. |
| H-DATA-10 | P2 | Mapr | Read the schedule of Nina. | It has 7 weekday blocks, 3 weekend blocks and one timed line from 14:00 to 15:30. "Thursday Delivery" is on, and "Summer Closing Week" is off. |
| H-DATA-11 | P2 | Mapr | Read the uniforms of `corner_bakery` and `water_tower`. | The bakery staff has an apron in the mode `patch`. Omar has his own coverall at the tower. |
| H-DATA-12 | P2 | Mapr | Read `_maprRulesById`. | Dana has `likes` from the shared tag entry, and `homebody` and `never` from her own entry. Nina has `follows` only for the weekend. |
| H-DATA-13 | P2 | Dressr | Read the state after the first start of the app. | There are 41 items and 5 wardrobes. Nina has 6 outfits, Omar 1, Priya 2 and Zoë 1. Tim has only daily clothes. |
| H-DATA-14 | P2 | Dressr | Call `parseDressRules` with the lorebook text of Nina. | The rules are `never_heels`, `never_color` with pink and yellow, and `never_bikinis` only for the pool. |
| H-DATA-15 | P1 | Planr | Call `loadPlansFromLorebook(state)` two times. | The messages are `Lorebook: 10 new, 0 changed.` and `Lorebook: 0 new, 0 changed.` The state has 10 plans. |
| H-DATA-16 | P2 | Planr | Call `refreshLore(true)`. | There are birthdays for Nina, Omar and Priya, and one anniversary. The birthday of Priya moves from February 29 to February 28. |
| H-DATA-17 | P2 | Needr | Call `refreshTags(true)`. | 7 characters have tags. Only Marcus Bell has a conflict: `needr:social=high conflicts with mapr:loner`. |
| H-DATA-18 | P2 | Streamr | Call `importStreamrData(true)`. | The result is 2. Zoë has 3 symbols, 4 viewers and 2 gags. One gag is pinned. The player has 1 viewer. |
| H-DATA-19 | P1 | Streamr | Call `readLoreStreamrTags(true)`. | 6 characters have tags. Tim has `never_streams` and `never_background`. |
| H-DATA-20 | P2 | Pulse | Call `importPulseLorebookData(state, entries)`. | The result is 7. |
| H-DATA-21 | P2 | Vibes | Call `importVibesLorebookData(entries)`. | The result is 7, with two devices. The power limits are 60 and 80. |
| H-DATA-22 | P1 | Pulse, Vibes | Call `isEntityAdult` for Nina, Sable, Tim and Robin. | The results are `true`, `true`, `false` and `false`. |
| H-DATA-23 | P1 | Pulse | Repeat H-DATA-22 with adult content off. | Each result is `false`. |
| H-DATA-24 | P2 | OurSpace | Call `extractAgeFromText` for each character. | Each age in digits is correct. Dana, Robin and Sable have no age. |
| H-DATA-25 | P1 | All apps | Turn on "Optional: Broken data for the apps". Load the data of each app. | Each load ends. Planr skips 1 plan. The correct data is the same as before. |
| H-DATA-26 | P1 | Tether | *(Blocked until `Sampleton.lorebook` adds `<<<TETHER_DATA>>>`.)* Load Tether data and run its adult-only age check for Nina, Sable, Tim, and Robin. | Adult characters load. Tim and Robin are excluded. |

Discard has no lorebook data format, so it has no `H-DATA` case.

### H-UI and H-LITE: screens and the Lite build

| ID | Priority | Steps | Expected |
|---|---|---|---|
| H-UI-01 | P1 | Render each main screen, settings page and pop-up with the test data. | The strict UI check accepts each tree. No AI call starts. |
| H-UI-02 | P1 | Render the same screens with no contacts and no lorebook. | The strict UI check accepts each tree. |
| H-UI-03 | P1 | Turn adult content off. Open Lustron. | Home opens, not Lustron. |
| H-LITE-01 | P1 | Run all cases of this layer with the Lite build. Skip the cases for Lustron, Scrollr, Clickr and Bloomr. | All other cases pass. |
| H-LITE-02 | P1 | Save data with the full build. Start the Lite build with the same storage, and save. Start the full build again. | The data of Lustron, Scrollr, Clickr and Bloomr is the same as before. |

## Layer 2: offline sandbox

This layer tests the things that a user sees and clicks: screens, pop-ups, buttons, inputs and reloads. [testing-in-novelai.md](testing-in-novelai.md) tells you how to run the sandbox.

### Setup

1. Run `npm run join` (or `npm run build` for `H-LITE` cases).
2. Start the sandbox on an unused port with `node sandbox/server.mjs <port>`. A new port gives an empty browser storage.
3. Open `/stories`. Turn on "Strict UI schema validation" and "Enforce header memoryLimit".
4. Make sure that the log shows `Loaded lorebook "Sampleton.lorebook"`. The sandbox loads this file by itself.
5. Load the main script.
6. Click "Phone", and stay on Home until the `Loaded from the lorebook` message shows.

### Wait rules

- Wait for a visible change, not for a fixed time.
- Find each part by its `data-partid` attribute.
- After you type in an input by script, wait until the phone saves the draft. Then click Send. An immediate click can send an empty message, because the input saves with a delay.

### Limits of the sandbox

The sandbox does not have some parts of NovelAI. Do not test these features here until somebody adds the missing part.

| Missing part | Features that you cannot test here | Layer for now |
|---|---|---|
| `api.v1.generateWithStory` | Camera photos, the story pass for chat photos, Write as prose, Hand off, Epilogue | 4 |
| Use of the `onBeforeContextBuild` result | The story injection | 1 and 3 |
| The `final` value in the `onResponse` event | Background activity and outfit scan after a story generation | 4 |
| Scripted replies, errors and delays for `generate` | Markers, failures and busy states. The sandbox `gen` log prints only the message count (not the model name) and resolves with zero delay. | 1 |
| A file from `file.prompt` (it returns `null`) | Chat import, backup restore, picture upload | 3 |
| Persistent `historyStorage` and story text after Redo | `historyStorage` lives only in memory in `sandbox/src/host-api.ts`, so chat messages do not survive a browser reload in the sandbox. | 3 |
| The real tokenizer and `script.getAllowedOutput` | Exact token limits | 4 |
| No "Clear Lorebook" button (auto-loads `Sampleton.lorebook`) | An empty-lorebook start needs an upload of an empty `{"entries":[],"categories":[]}` JSON in Story & Lore before you load the script. | 2 (with empty JSON upload) |

### S-BOOT: start and window

| ID | Priority | Steps | Expected |
|---|---|---|---|
| S-BOOT-01 | P1 | Load the script. | The console shows `booted successfully` and no error. The "Phone" button shows. |
| S-BOOT-02 | P1 | Click "Phone" for the first time. | Home shows. The import message shows one time, with the numbers from the test data. |
| S-BOOT-03 | P2 | Close the phone, and open it again. | The phone opens. The import does not run again. |
| S-BOOT-04 | P1 | Run S-BOOT-01 to 03 with the slim build and with both Lite builds. | The results are the same. Lite shows no app that it does not have. |
| S-BOOT-05 | P2 | Turn on "Load Bridge". Open Home and a chat. | The phone has the bridge style. The console shows no error. |
| S-BOOT-06 | P2 | In the Story & Lore tab, upload an empty lorebook JSON (`{"entries":[],"categories":[]}`). Then load the script. | Home and Messenger open and show an empty state. |

### S-NAV: movement between screens

| ID | Priority | Steps | Expected |
|---|---|---|---|
| S-NAV-01 | P1 | Open each app icon on Home. Go back each time. | Each app opens. Back goes to the screen before. |
| S-NAV-02 | P2 | Open each settings page. Open and close each pop-up on the page. | Each page and pop-up opens. The page behind stays. |
| S-NAV-03 | P2 | Open a pop-up from another pop-up. Click the back label (`‹ ...`). | The first pop-up opens again. |
| S-NAV-04 | P1 | Send a message. Go to Home before the reply comes. (Because sandbox `generate` has zero delay, this checks UI stability only. `H-PIPE-09` tests real concurrency.) | The screen stays on Home. The reply is in the chat later, and the unread badge shows. |
| S-NAV-05 | P2 | Open "This chat", and open each item in its groups. | Each item opens and closes. The console shows no error. |

### S-CHAT: Messenger

| ID | Priority | Steps | Expected |
|---|---|---|---|
| S-CHAT-01 | P1 | Open the chat with Nina. Type a message, and click `chat-sim-send-btn`. | The message shows with the phone time. The fixed reply shows below it. The input is empty. |
| S-CHAT-02 | P1 | Click Send two times fast. (Because sandbox `generate` has zero delay, this checks UI stability only. `H-PIPE-09` tests real concurrency.) | The chat has one new player message and one reply. |
| S-CHAT-03 | P2 | Click Send with an empty input. | No empty player bubble shows. The contact can write a message. |
| S-CHAT-04 | P2 | Type a draft. Leave the chat, and come back. | The draft is in the input. |
| S-CHAT-05 | P1 | Click Retry. Then swipe the last reply. Then click Rewind. | Retry replaces the reply. Swipe keeps the old text and the new text. Rewind removes the last message. |
| S-CHAT-06 | P2 | Edit a message. Delete a different message. Leave the chat, and come back. (Full reload persistence of chats is in `N-STORE-01`, because sandbox `historyStorage` lives only in memory.) | Only these two messages change. The changes stay after you return. |
| S-CHAT-07 | P2 | Click `chat-sim-narrate-btn` until it shows Narrate. Add a line. | The button goes through Say, Do and Narrate. The line shows as narration, not as a player message. |
| S-CHAT-08 | P2 | Send `[It rains]`. | A system message shows. The console shows no `generate` line. |
| S-CHAT-09 | P2 | Make a group with Nina and Priya. Send a message. | The group shows in the contact list. The reply has the name of a member. |
| S-CHAT-10 | P2 | Add, move and delete a contact. | The list shows each change at once and after a reload. |
| S-CHAT-11 | P1 | Switch the persona, send a message, and switch back. | Each persona has its own thread. No message is lost. |
| S-CHAT-12 | P2 | Click "Load Older Messages" in a long thread. | Older messages show in the correct order. |

### S-CALL: voice calls

The cases S-CALL-01 to S-CALL-08 are in [voice-calls-spec.md](voice-calls-spec.md#15-tests). Use `chat-sim-call-btn` to call and `chat-sim-call-end` to hang up. For `S-CALL-02` and `S-CALL-03`, edit **Mock LLM Response** in the Story & Lore tab to end with `CALL: ended` or `CALL: declined`. `H-CALL-17` tests cancel during an in-flight generation.

### S-SET: settings

| ID | Priority | Steps | Expected |
|---|---|---|---|
| S-SET-01 | P1 | On each settings page, change each control. Save, reload the page, and open the settings page again. | Each control has the new value. |
| S-SET-02 | P1 | Change two controls. Click a chat color before you save. | The two changes stay. |
| S-SET-03 | P2 | Change a control on a page with "✔️ Save Changes". Click "❌ Close". | The old value stays. |
| S-SET-04 | P1 | In the Storage tab under Header Config, turn `enable_adult_content` off and on. (Header config edits do not survive a reload in the sandbox.) | Lustron hides and shows again. |
| S-SET-05 | P1 | In Data, purge one group (for example Bloomr). | A question shows before the purge. Only that group is empty after it. |
| S-SET-06 | P2 | Change the chat model in Settings. | `user_preferences.modelName` in Storage has the new model. (`H-PIPE-20` and `A-CHAT-05` test real model execution, because the sandbox `gen` log omits the model name.) |
| S-SET-07 | P2 | Open Instructions Manager from Model Settings. Edit an instruction, clear it, and click Back. | The cleared instruction stays empty (Bug 219). Back returns to Model Settings (Bug 220). |

### S-APPS: built-in apps

| ID | Priority | Steps | Expected |
|---|---|---|---|
| S-APPS-01 | P2 | Clickr: click the bell 20 times fast. | The Credits grow with each click. The total is the same after a reload. |
| S-APPS-02 | P1 | Clickr: buy an upgrade with enough Credits, then with too few Credits. | The first purchase takes the shown price. The second purchase takes nothing. |
| S-APPS-03 | P1 | Clickr and Lustron: click each purchase two times fast. | The phone takes the price one time. |
| S-APPS-04 | P2 | Scrollr: create a post. Like it, and delete it. | The feed shows each change at once and after a reload. |
| S-APPS-05 | P2 | Bloomr: browse, shuffle and open a profile. Edit your own profile. | The profiles show. Your own profile is the same after a reload. |
| S-APPS-06 | P1 | Lustron: open the app with adult content on. Unlock a post. | Only adult characters are creators. The post is still unlocked after a reload. |
| S-APPS-07 | P2 | Clock Settings: set 23:50, then 00:10. | The time is correct. With the date on, the date moves one day forward. |
| S-APPS-08 | P2 | Tempest: change the weather. | Tempest and Home show the new weather. |
| S-APPS-09 | P2 | Hex: set a hex on Nina by hand. Remove it. | The chat shows the hex, and then shows no hex. |
| S-APPS-10 | P3 | Gallery: open it with no pictures. | An empty state shows. |
| S-APPS-11 | P2 | Camera: type a note, and select a style and coverage. Do not click Shutter. | Each control shows its new value. The console shows no error. |
| S-APPS-12 | P2 | App Store: open each app page. | The name, the version and the state are correct. |
| S-APPS-13 | P2 | Home: move, hide and show icons. | The layout is the same after a reload. |
| S-APPS-14 | P2 | Clickr, adult content on: create a group without the player (and a Location Chat or listen-in chat, if available). Then open the list of Handpicked Slip. | The list has only chats that contain the player. |
| S-APPS-15 | P1 | Upload an empty lorebook JSON (`{"entries":[],"categories":[]}`) before you load the script. Clickr, adult content on: buy Lucky Mistake in that story with no contacts. (This checks the zero-contacts refund path. `H-STATE-16` tests Bug 33.) | The phone gives the Credits back, or it does not take them. |
| S-APPS-16 | P3 | Clickr, adult content on: send at least one message to every contact, then look at Give A Hand. Repeat when only Tim or Robin has no messages. | The button is gray, and a text gives the reason (Bug 139). |

### S-HIST: Undo, Redo and reload

| ID | Priority | Steps | Expected |
|---|---|---|---|
| S-HIST-01 | P1 | Send a message. Click "Send (Simulate Gen)". Send a second message. Click Undo. | The second message goes away. The first message stays. |
| S-HIST-02 | P1 | Click Redo after S-HIST-01. | The second message is back. |
| S-HIST-03 | P1 | Click "Send (Simulate Gen)". Change a contact, a setting and a message, and buy a Clickr upgrade. Click Undo. | The message goes back, and the spent Credits come back. The contact and the setting keep their new values. |
| S-HIST-04 | P1 | Reload the page. Load the script again. | All contacts, settings and Credits are the same. (Chats live in memory in sandbox `historyStorage`. `N-STORE-01` tests chat reload persistence.) |
| S-HIST-05 | P2 | Open the Storage tab after each S-HIST case. | No store is empty or broken. |

### S-EXT: external apps in the host

| ID | Priority | Steps | Expected |
|---|---|---|---|
| S-EXT-01 | P1 | Load the phone, and then Mapr. Open Mapr from Home. | The icon shows. The app screen opens in the phone. |
| S-EXT-02 | P2 | Load Mapr first, and then the phone. | The result is the same as in S-EXT-01. |
| S-EXT-03 | P2 | Open an app, and go to Home while the app works. | Home stays on the screen. A late redraw of the app does not cover it. |
| S-EXT-04 | P1 | Stop the app worker. Open the app. | The phone stays usable. |
| S-EXT-05 | P2 | Load each app after the phone, and open it. Look at its data from the lorebook. | The screens show the data from [H-DATA](#h-data-lorebook-data-of-the-phone-and-the-apps). |

## Layer 3: online, no AI calls

This layer proves that the script works in the real NovelAI. It uses no AI output tokens. [testing-in-novelai.md](testing-in-novelai.md) tells you how to load the script, and it has the rules for each online test.

### Stop the hidden AI calls first

Some screens can start an AI call without a click on a "generate" button. Home, Gallery, Bloomr, Tempest and the chats can each start a roll for background activity. Thus do these steps before all other cases, right after the import message shows:

1. Open Settings, and then Sounds and alerts.
2. Turn off the background activity of Messenger, Scrollr and Lustron.
3. Open Settings, then Apps, then "Clothing providers (Hook A)". Turn off "Follow clothing changes in the story and RP chats".
4. Open Settings, and then Pictures. Turn off "View attached images automatically".
5. Click the token counter in the top bar of the phone. Write down the "Total" number of the "Output Token Limit" window.

Do not do these actions in this layer, because each one can start an AI call:

- Click Send in a chat, with or without text. The text `[...]` is the only exception.
- Open Hex for a contact that has no character sheet.
- Click Shutter, Retake, or another button that writes or refreshes content.
- Click Send in the story.

**Check at the end:** The "Output Token Limit" window shows no new use. The network list shows no request for text or pictures. If there is one, the layer fails. Write down the step that started the call.

NovelAI removes each use from this limit after 4 minutes. Thus check the window after each group of cases.

### N-LOAD: import, upgrade and permissions

| ID | Priority | Steps | Expected |
|---|---|---|---|
| N-LOAD-01 | P1 | Import the full build in a fresh story. | NovelAI accepts the file. The console shows `NAIPhone vX (external app host vY) booted successfully.` The "Phone" bar shows above the Send row. |
| N-LOAD-02 | P1 | Grant the permissions, and open the phone. | Each of the five boot permission requests shows one time: `fileInput`, `fileDownload`, `storyEdit`, `documentEdit` and `editorDecorations`. (`lorebookEdit` and `clipboardWrite` ask on demand when first used.) Home opens. |
| N-LOAD-03 | P1 | Deny the permissions in a second fresh story. | The phone opens. A feature that needs a permission shows a message or asks again. |
| N-LOAD-04 | P1 | Install the last release, and make data in each app. Replace it with the new build. | All data is there. The banner for the update note shows. |
| N-LOAD-05 | P1 | Import the slim build and the Lite build. | Both builds start and open Home. |
| N-LOAD-06 | P2 | Use the script in two stories. | The data of the two stories does not mix. |
| N-LOAD-07 | P2 | Import `Sampleton.lorebook` before the first start of the phone. | The import message has the numbers from the test data. |
| N-LOAD-08 | P2 | Save the data of one app to the lorebook. Open the entry in NovelAI, change one value, and load the data again. | NovelAI asks for the permission to change the lorebook one time. The app shows the changed value. The other values stay. |

### N-UI: real NovelAI page

| ID | Priority | Steps | Expected |
|---|---|---|---|
| N-UI-01 | P1 | Open each app and each settings page. | Each screen shows. NovelAI refuses no UI part. |
| N-UI-02 | P2 | Move, resize, close and open the window. | The layout is correct. |
| N-UI-03 | P2 | Repeat N-UI-01 at a page width of 375 px. | All buttons are visible, and you can click them. |
| N-UI-04 | P3 | Repeat N-UI-01 with a light NovelAI theme and a dark theme. | All text is readable. |
| N-UI-05 | P2 | Import a chat with 300 messages. Scroll, and click "Load Older Messages". | The messages show. The console shows no memory error. |

### N-CTX: story injection

Add messages with Narrate, with `[text]`, or with a chat import. These ways start no AI call.

| ID | Priority | Steps | Expected |
|---|---|---|---|
| N-CTX-01 | P1 | Add messages to the chat with Nina. In NovelAI, open Advanced, then Current Context. | The context has the phone history entry with the messages. |
| N-CTX-02 | P1 | Hide the chat from the story. Open Current Context again. | The messages are not in the context. |
| N-CTX-03 | P2 | Turn on the phone time for the story. | The context has the phone time. |
| N-CTX-04 | P2 | Use a large lorebook and long chats. | The phone entries stay inside the injection limit. The story text stays in the context. |
| N-CTX-05 | P2 | Open "This chat", then "Under the hood", then the full context. | The view shows the persona, the contact and the newest message. |

### N-STORE: storage, Undo and files

| ID | Priority | Steps | Expected |
|---|---|---|---|
| N-STORE-01 | P1 | Add messages. Reload the page. | All messages are there. |
| N-STORE-02 | P1 | Type a line in the story. Add a phone message. Use Undo and Redo in the story. | The phone message follows the story state. Contacts and settings stay. |
| N-STORE-03 | P1 | Click "Save to Lorebook" in Settings, then Data. Read the new `NAIPhone Data` entries. | The entries have the format from [naiphone-lorebook-data.md](naiphone-lorebook-data.md) (contacts, character sheets, Bloomr profiles, Lustron creators, and profile pictures). The story text has no phone data. |
| N-STORE-04 | P1 | Open another fresh story with that lorebook. Click "Load from Lorebook". | Contacts, character sheets, Bloomr profiles, Lustron creators, and profile pictures match the first story. (Chats are not stored in `NAIPhone Data`.) |
| N-STORE-05 | P1 | Make a backup of each group. Purge the group. Restore the backup. | The file dialog opens. The data is the same as before the purge. |
| N-STORE-06 | P2 | Click "Load" in the contact list, and import a chat file. Import a broken file. | The first file adds the messages. The second file shows an error and changes nothing. |
| N-STORE-07 | P2 | Upload a profile picture and a wallpaper. Reload. | Both pictures show after the reload. |
| N-STORE-08 | P2 | Do one manual "Save to Lorebook" first (to grant `lorebookEdit`). Set "Auto-save to Lorebook (minutes)" to 5 (the minimum step). Change a contact. Wait 5 real minutes. | The lorebook entry has the change. |
| N-STORE-09 | P2 | Use "Insert transcript" in the Story menu. Use Undo. | The transcript goes into the story one time. Undo removes it. |
| N-STORE-10 | P1 | After a manual "Save to Lorebook", turn on "Keep lorebook data out of the story file". Edit one field on Nina, and reload the page. | Unchanged contacts, sheets, and pictures load from `NAIPhone Data`. The edited field stays. |

### N-BRIDGE: userscript

These cases need a browser with Tampermonkey. Without Tampermonkey, the result is `blocked`.

| ID | Priority | Steps | Expected |
|---|---|---|---|
| N-BRIDGE-01 | P2 | Open the phone with no bridge. | All screens work. Only pictures, sounds and the bridge style are missing. |
| N-BRIDGE-02 | P2 | Open the phone with the current bridge. | The phone has the bridge style. No warning about the bridge version shows. |
| N-BRIDGE-03 | P2 | Open the phone with a bridge that is older than `REQUIRED_BRIDGE_VERSION`. | A warning asks for a new bridge. |
| N-BRIDGE-04 | P3 | Turn on "Phone Sounds" (`sound_effects`) in the script settings. Click a button. Turn the sounds off, and click again. | The first click has a sound. The second click has no sound. |
| N-BRIDGE-05 | P3 | Use the browser voice on a message. | The voice reads the message text and no marker. |
| N-BRIDGE-06 | P2 | Open Settings, then Updates. Click `nai-update-check-now`. | The page shows the newest versions. |
| N-BRIDGE-07 | P2 | With bridge 8.4.27 or newer (not Safari) and "Convert uploaded contact pictures to WebP" on, upload a PNG or JPEG contact picture and reload. | The picture stores as WebP and displays after the reload. |

## Layer 4: online, with AI calls

This layer proves only the things that need a real AI model: prompts, replies, limits and pictures.

### Rules for AI calls

- Run layers 1 to 3 first. Do not use an AI call to find a fault that a lower layer can find.
- Start with the setup of layer 3. Turn on a background feature only for its own case.
- NovelAI gives each script 2048 output tokens for each 4 minutes. A page reload resets this limit.
- Wait at most 12 seconds for a generation. Then look at the screen again.
- Count the calls from the `[Budget]` console lines, the "Output Token Limit" window, or the browser Network tab. Normal builds have `enableDebug` set to `false` and do not print full prompts in the console.
- If a case uses more calls than its limit, stop the case and write `fail`.

### Pass rule for text

The words of a reply change each time. Thus do not compare words. A reply passes when all of these statements are true:

1. The reply is not empty, and it is in the correct thread.
2. The correct character speaks.
3. The reply has no name label, no marker, no `<think>` text, no prompt text and no cut sentence.
4. The reply agrees with the last message and with one clear fact from the lorebook.

If a reply fails only statement 4, repeat the case one time. Two failures are a `fail`.

### A-CHAT: chat replies

| ID | Priority | Steps | Expected | Call limit |
|---|---|---|---|---|
| A-CHAT-01 | P1 | Send a question to Nina. | The reply passes the rule for text. "Output Token Limit" shows the use. | 2 |
| A-CHAT-02 | P2 | Turn on the outfit functions. Send the first message to a new contact. | The reply passes. The daily outfit has a top and a bottom, or one full-body piece. | 3 |
| A-CHAT-03 | P2 | Swipe the reply of A-CHAT-01. | Both texts stay, and you can move between them. | 1 |
| A-CHAT-04 | P2 | Send a message in a group with two characters. | Each bubble has the correct speaker. | 4 |
| A-CHAT-05 | P2 | Send one message with each other chat model in Settings. | Each reply passes the rule for text. | 1 for each model |
| A-CHAT-06 | P2 | Turn on the thoughts of characters. Send a message. | The thought is in its own place, and not in the bubble. | 1 |
| A-CHAT-07 | P2 | Turn on roleplay. Go to a new place in the message. | The scene strip has the new place. No marker shows. | 1 |
| A-CHAT-08 | P2 | Roleplay: do a hard action with Do. | The reply agrees with the outcome of the roll. | 2 |
| A-CHAT-09 | P2 | Use "Steer the next reply" in the Director. Send a message. | The reply follows the direction. The direction text is not in the bubble. | 1 |
| A-CHAT-10 | P2 | Put a visible hex on Nina. Send a message. | The reply shows the effect of the hex. | 1 |
| A-CHAT-11 | P1 | Send a message. Reload the page before the reply comes. | The player message stays. Send works again. | 2 |

### A-CALL: voice calls

The cases A-CALL-01 to A-CALL-06 are in [voice-calls-spec.md](voice-calls-spec.md#15-tests). Each spoken reply and each answer to a ring is one AI call. The limit for all cases together is 20 calls.

### A-STORY: story and phone together

| ID | Priority | Steps | Expected | Call limit |
|---|---|---|---|---|
| A-STORY-01 | P1 | Tell Nina a fact in the chat. Write a story line that asks for this fact. Click Send in the story. | The story text uses the fact. | 1 phone, 1 story |
| A-STORY-02 | P2 | Write a fact in the story. Ask Nina for it in the chat. | The reply uses the fact. | 1 phone |
| A-STORY-03 | P2 | Set the Messenger activity to the highest rate. Generate story text. | A message from a contact comes, with an unread badge. The story text has no phone data. | 2 phone, 1 story |
| A-STORY-04 | P2 | Put a jacket on Nina in the story or scene first (her default in `Sampleton.lorebook` has no jacket). Turn on "Follow clothing changes in the story and RP chats". Generate story text in which Nina takes off the jacket. | The jacket is not in the outfit of Nina. | 1 phone, 1 story |
| A-STORY-05 | P2 | Undo the story text of A-STORY-04. | Nina wears the jacket again. | 0 |
| A-STORY-06 | P2 | Use "Write as prose" with the Brief length. | The preview has one paragraph with the events of the chat in order. It goes into the story after you accept it. | 1 |
| A-STORY-07 | P3 | Use "Hand off". | The story continues from the chat. | 1 |
| A-STORY-08 | P3 | Use "Epilogue". | The text agrees with the selected time after the story. | 1 |
| A-STORY-09 | P3 | Make a story arc by hand. Reach the first beat in the chat. | The phone asks you to confirm the beat. | 3 |

### A-APPS: built-in apps

| ID | Priority | Steps | Expected | Call limit |
|---|---|---|---|---|
| A-APPS-01 | P2 | Scrollr: let a character write a post. Get one comment. | The post and the comment have the correct names. No prompt text shows. | 2 |
| A-APPS-02 | P2 | Bloomr: make one new profile. | All fields have a value. The profile opens. | 1 |
| A-APPS-03 | P2 | Clickr: buy Random Ping. | The message goes to a chat of the current persona. The phone takes the price one time. | 2 |
| A-APPS-04 | P1 | Clickr: turn the network off, and buy Random Ping. | The phone gives the Credits back. | 1 failed call |
| A-APPS-05 | P2 | Lustron, adult content on: make one creator post with the lowest spiciness. | The creator is an adult. The post has a text and a price. | 1 |
| A-APPS-06 | P1 | Look for Tim and Robin in each adult feature. | The phone does not offer them, or it refuses. No AI call starts. | 0 |
| A-APPS-07 | P2 | Fill the character sheet of Nina from the lorebook. | The sheet agrees with the lorebook. | 1 |
| A-APPS-08 | P2 | Ask Plix one question. Click "Send to Plix" two times fast. | The answer is about this chat. Only one call starts. | 1 |
| A-APPS-09 | P2 | Make a chat summary. | The summary has the main events. The old messages stay in the chat. | 1 |
| A-APPS-10 | P2 | Open an external app, and start one AI action in it. | The host runs the call. The app shows the result. | 1 |

### A-IMG: pictures

These cases need Tampermonkey and the bridge. A picture can cost Anlas, so ask the owner of the account before the first picture.

| ID | Priority | Steps | Expected | Call limit |
|---|---|---|---|---|
| A-IMG-01 | P2 | Write a short story scene with Nina. Open Camera, and click Shutter. | The photo shows Nina in the place of the story. The photo is in the Gallery. | 1 text, 1 picture |
| A-IMG-02 | P2 | Click Retake. | The prompt is the same, and the picture is new. | 1 picture |
| A-IMG-03 | P2 | Ask Nina for a photo in the chat. Click the photo button. | The picture shows in the bubble. No prompt text shows. | 1 text, 1 picture |
| A-IMG-04 | P2 | Repeat A-IMG-03 with the other picture model. | The result is the same as in A-IMG-03. | 1 text, 1 picture |
| A-IMG-05 | P2 | Turn on "View attached images automatically". Ask for a photo. | The picture opens with no click. | 1 text, 1 picture |
| A-IMG-06 | P1 | Click Shutter two times fast. | Only one photo starts. | 1 text, 1 picture |
| A-IMG-07 | P2 | Reload the page. | The old pictures show. No new picture starts. | 0 |
| A-IMG-08 | P2 | Turn on `chat_photo_story_pass` in the script settings. Write a clear story scene, then ask Nina for a photo in the chat. | The photo uses details from the story scene. | 2 text, 1 picture |
| A-IMG-09 | P2 | Open **Adjust Photo** on a texted photo. Remove a tag, add a negative tag, and click **Reshoot**. | The removed tag stays gone, style tags do not repeat, and the sender stays right (Bug 18). | 1 text, 1 picture |
| A-IMG-10 | P2 | Turn on `chat_photo_two_step` in the script settings. Open Context Preview in Nina's chat, then ask Nina for a photo. | The preview shows the short PHOTOS note, not the image rules. The message has no PHOTO line, and the photo fits the chat. | 2 text, 1 picture |
| A-IMG-11 | P2 | With `chat_photo_two_step` on, set Nina to "Photos: just them". Ask her for an old photo of her and Priya from last summer. | The message has no OLD PHOTO line. The photo shows both of them, and it does not use the place or clothes of today. | 2 text, 1 picture |

### A-LIMIT: limits and failures

| ID | Priority | Steps | Expected | Call limit |
|---|---|---|---|---|
| A-LIMIT-01 | P1 | Use no helper script. Turn on CoT and raise verbosity (or use longer generations) so that calls reach 2048 output tokens within 4 minutes. Send messages until the output limit is empty. | The phone waits or shows a clear message. The player message stays. | 20 |
| A-LIMIT-02 | P2 | Repeat A-LIMIT-01 with the Helper script on. | The helper makes the next reply. | 21 |
| A-LIMIT-03 | P1 | Turn the network off. Send a message. Turn the network on, and click Retry. | An error message shows. Retry then gives a reply. | 1, and 1 failed call |
| A-LIMIT-04 | P2 | Send a message in a chat with 300 messages and a large lorebook. | A reply comes. The `[Budget]` line and "This chat" -> "Under the hood" -> full context stay inside the context limit. | 1 |

## Known failures

These faults were open in the bug list for 9.1.11. Mark their cases as a known failure, not as a new fault.

| Bug | App | Fault | Case |
|---|---|---|---|
| 33 | Clickr | Handpicked Slip and Lucky Mistake take Credits and give nothing when the photo stops early. | H-STATE-16 |
| 36 | Clickr | Lucky Mistake can select the Location Chat, a listen-in chat, or a group without the player. | H-STATE-17, S-APPS-14 |
| 139 | Clickr | The gray Give A Hand button gives no reason. The target does not fit the condition. | S-APPS-16 |
| 141 | Clickr | Handpicked Slip and Lucky Mistake: a persona switch during the purchase can send the photo to the wrong chat. The same fault in Party Starter is fixed. | H-STATE-16 |

When somebody fixes a new bug, add one case in the lowest layer that can show the bug. Write the bug number in the case.

## Which layers to run

| Change | Layers |
|---|---|
| One function with no screen change | 1 |
| A screen, a pop-up or a setting | 1 and 2 |
| Storage, Undo, story injection or permissions | 1, 2 and 3 |
| A prompt, the reply clean-up or a model | 1, and the related cases of 4 |
| The bridge or pictures | 2, N-BRIDGE and A-IMG |
| The external app API | H-RPC, H-HOOKS, H-DATA, S-EXT and A-APPS-10 |
| A lorebook data format | H-DATA and N-LOAD-08 |
| A release | All of layer 1, and all P1 cases of layers 2, 3 and 4 |

This specification does not cover these areas: the features of the external apps, long real stories, mobile devices, other browsers, and the quality of the writing.
