# Voice calls in Messenger (spec)

Status: phases 1 and 2 of the [work list](#14-work-list) are in the code since NAIPhone 9.1.12 (external app API 1.14). Phase 3, incoming calls, is design only.

A voice call is a third way to talk in a private chat, next to texting and in person. The two people speak out loud, but they are in different places. You read the call as text. No part of a call needs sound.

## Contents

1. [Goals and non-goals](#1-goals-and-non-goals)
2. [The three channels](#2-the-three-channels)
3. [What the player sees](#3-what-the-player-sees)
4. [Stored data and call state](#4-stored-data-and-call-state)
5. [Start, answer and end](#5-start-answer-and-end)
6. [The prompt on a call](#6-the-prompt-on-a-call)
7. [Processing of a spoken reply](#7-processing-of-a-spoken-reply)
8. [The phone clock and the call length](#8-the-phone-clock-and-the-call-length)
9. [External app API](#9-external-app-api)
10. [Rules for every app](#10-rules-for-every-app)
11. [Vibes](#11-vibes)
12. [Pulse](#12-pulse)
13. [Incoming calls](#13-incoming-calls)
14. [Work list](#14-work-list)
15. [Tests](#15-tests)
16. [Decisions](#16-decisions)

## 1. Goals and non-goals

Goals:

- A character on a call speaks. The reply has no texting style, no emoji and no picture.
- The character knows only what they can hear. They do not see you or your room.
- A call has a start, an end and a length. The chat keeps all three.
- Undo, Redo, Swipe, Rewind and Delete keep the call correct.
- External apps know when a chat is a call, before the first spoken words.
- A call uses one AI call for each turn, the same as texting.

Non-goals:

- **No sound is necessary.** Section 1.1 gives the rule.
- No microphone input. You type what you say.
- No group calls, no video calls and no voicemail in this draft.
- No calls in the Location Chat or in a listen-in chat.
- No call sounds from the bridge in this draft.

### 1.1 Sound is never assumed

Text-to-speech can be off, missing or broken at each point of a call. The call must be complete without it. This gives 7 rules:

1. All that a listener can hear is in the message text. This includes a laugh, a pause or a noise in the room.
2. The prompt tells the model that the words must carry the tone. The prompt never mentions audio, a voice setting or playback.
3. No call code calls `speakVoiceText`, `playCue` or `phoneCue`.
4. No step waits for audio to start or to end.
5. The call length comes from the text (section 8), never from playback.
6. The call screen shows no play button, no waveform and no text such as "listen". The only exception is rule 7.
7. If the player turned on "Voice Messages Only" for this contact, a spoken message also gets the play button that exists today. The full text stays visible. The call works the same if the button does nothing.

Apps must follow the same rules. An app must not read a TTS setting to decide what a listener hears.

## 2. The three channels

Today, one value, `inPerson`, means two things: "they speak" and "they are in the same place". A call separates the two.

| Channel | They speak | Same place | Pictures |
| --- | --- | --- | --- |
| `text` | no | no | yes |
| `call` | yes | no | no |
| `in_person` | yes | yes | no |

New type and functions, in a new part `src/messenger/calls.ts`:

```ts
type ChatChannel = "text" | "call" | "in_person";

function isSpokenChannel(ch: ChatChannel): boolean;   // call or in_person
async function getChatChannel(contactId: string, threadId: string, history?: ChatMessage[]): Promise<ChatChannel>;
```

`getChatChannel` uses the first rule that fits:

1. The Location Chat is `in_person`.
2. A group chat or a listen-in chat is `text`.
3. If roleplay is on and the scene card says `together === true`, the chat is `in_person`.
4. If the chat has a live call, the chat is `call`. Ringing is also `call`.
5. All other chats are `text`.

**Local context.** A chat with local context sets its own scene. There, rule 3 counts only a card that the player set by hand (`auto === false`). This is the rule that `generation-context.ts` uses today.

**Redo and Swipe.** For the new version of an old message, Core passes the history that `replyHistoryView` returns. This history does not have the old message or the lines that came with it. If it ends in a live or ringing call, the new version is spoken. This check comes before rule 3, so it also works after the call ended or after the two met.

### 2.1 Places that read the channel

Several places work out "in person" on their own today. Each of them must use `getChatChannel`.

| Place | Today | On a call |
| --- | --- | --- |
| `generation-context.ts` | `_inPerson` | spoken rules, but not the rules for the same place |
| `reply-notes.ts` | `ctx.inPerson` from `generation-context.ts` | spoken rules |
| `story-outfit-sync.ts` | `meta.inPerson` | `inPerson: false` and `channel: "call"` |
| `location-chat.ts`, `contactsNearChat` | only in person | also on a call (section 9.4) |
| `conversation-view.ts` | scene button | also the call button |
| `switches.ts`, `doContext` | "only text each other" | "on a voice call: they hear each other, but do not see each other" |
| `scene-card.ts`, `sceneCardInstruction` | IN PERSON or APART line | a third line (section 6.3) |
| `xialong-leash.ts` | "face to face" or "texting" | "on a voice call with" |

## 3. What the player sees

### 3.1 The call button

The chat header gets a phone button (`iconId: "phone"`) next to the scene button. `_quickW` counts one more button.

- The button is not in a group chat, the Location Chat or a listen-in chat.
- In person, the button is gray. A tap shows "You are together. Just talk."
- While a reply is in progress, a tap shows "Wait for the current message to finish."
- While another call is live, a tap shows "You are on a call with Nina. Hang up first."
- An offline contact can be called. Nobody answers.

### 3.2 The call bar

A bar above the input shows the state. It takes the place of the "left the chat" bar, because both never show at once.

| State | Bar text | Buttons |
| --- | --- | --- |
| Ringing (you called) | `📞 Calling Nina…` | Cancel |
| The answer failed | `📞 The call did not connect.` | Try again, Cancel |
| Live | `📞 On a call with Nina · 3 min` | Hang up |

The bar text is the only ring signal. It is text, not a sound.

On a live call, the input placeholder is "Say something…". The photo button, the attachment button and "Action only" are hidden. The chat list shows `📞 On a call` next to the name of the contact.

### 3.3 Lines in the chat

- A spoken message is a normal bubble with a small `📞` before the time.
- A short sound is in the text between asterisks, for example `*laughs softly*`.
- The start line and the end line are small system lines.

| Event | Line |
| --- | --- |
| You call | `📞 You called Nina.` |
| They call (phase 3) | `📞 Nina called you.` |
| The call ends | `📞 Call ended · 4 min` |
| They decline | `📞 Nina declined the call.` |
| Nobody answers | `📞 No answer.` |
| You cancel | `📞 You canceled the call.` |
| You miss their call (phase 3) | `📞 Missed call.` |

### 3.4 You leave the screen

A live call stays live when you open another chat, another app or close the phone. The bar is still there when you return. Nothing is generated while you are away.

## 4. Stored data and call state

### 4.1 New message fields

```ts
type CallEndReason =
    | "hangup" | "declined" | "no_answer" | "cancelled" | "missed"   // a person did it
    | "together" | "skip" | "time" | "persona" | "scene_end";        // the phone did it

type CallLine = {
    id: string;                 // the call
    phase: "start" | "end";
    by: "you" | "them";         // start: who called. end: who ended it
    answered?: boolean;         // start line of an incoming call: the player answered
    reason?: CallEndReason;     // end line only
    seconds?: number;           // end line only: the call length
};

type ChatMessage = {
    // ... the fields of today ...
    callId?: string;            // a spoken message: the call that it belongs to
    call?: CallLine;            // a system line that starts or ends a call
};
```

`callId` on a message means "this was spoken". No other mark is necessary.

Old chats need no migration, because both fields are optional. The chat export and import copy whole messages. Check that the import keeps the two fields.

### 4.2 The state comes from the chat

There is no separate store for a live call. The chat messages are in `historyStorage`, so they already follow Undo in the story. The call state then follows Undo too.

```ts
type CallState = { id: string; by: "you" | "them"; state: "ringing" | "live"; startLineId: string; seconds: number };

function readCall(history: ChatMessage[], contactId: string): CallState | null;
```

`readCall` finds the last message with a `call` field.

1. If there is none, or if its phase is `end`, there is no call.
2. If you called and no later message from the contact has this `callId`, the call is `ringing`.
3. If they called and `answered` is not `true`, the call is `ringing`.
4. In all other cases, the call is `live`.

### 4.3 One call at a time

You have one phone, so one call can exist for the active persona. Before a start, Core looks at the other private chats of the persona.

At load, a chat can have an old call that is still live. This is correct, and the bar shows it. If two chats have a live call, Core ends the older call with the reason `time`.

### 4.4 Delete, Rewind, Wipe and End scene

| Action | Result |
| --- | --- |
| Rewind to a message before the start line | The call never happened. |
| Rewind to a message between start and end | The call is live again. |
| Delete one spoken message | The call stays. If it was the contact's only message, the call rings again. |
| Delete a start line or an end line | Core deletes the other line of the same call too. A live call ends. The spoken messages stay and keep `callId`. |
| Wipe the chat | The call is gone. |
| End scene | Core ends the call first (`scene_end`), then makes the summary. |
| Time skip in this chat | Core ends the call first (`skip`), then skips. |
| Switch of persona | Core ends the call of the old persona (`persona`). |

The delete rule is necessary. Without it, a deleted end line starts the old call again.

## 5. Start, answer and end

### 5.1 You call

1. Check the rules of section 3.1.
2. If you left the chat, remove the "left" state.
3. Add the start line. The call is now `ringing`.
4. If the contact is offline, or if they left the chat, add the end line `no_answer`. Stop here. This costs no AI call.
5. Tell the apps (section 9.2) and wait for their context, 1 second at most.
6. Generate the answer with the RINGING note (section 6.4).

The model chooses one of 3 results in that one AI call:

| Reply | Result |
| --- | --- |
| Spoken words | The character answers. The message gets the `callId`, and the call is `live`. |
| `CALL: declined` | Core adds the end line `declined`. Other text in the reply becomes a normal text message, such as "can't talk, what's up?". |
| `CALL: no answer` | Core adds the end line `no_answer`. Core ignores other text. |

If the generation fails, the call stays `ringing` and the bar offers "Try again". If you tap Cancel during the generation, Core discards the result when it arrives.

### 5.2 You talk

Each message that you send gets the `callId`. Each reply gets it too. The compose modes work as follows:

- **Say:** your words, out loud.
- **Do:** an action on your side of the call. The character knows only the part that makes a sound.
- **Narrate:** an event on your side. The same rule applies.

### 5.3 The call ends

- **You hang up.** Core adds the end line. This costs no AI call. You can say goodbye first.
- **They hang up.** The reply ends with a line `CALL: ended`. Core saves the message, then adds the end line. The instruction for this appears only if the switch `rp_npc_leave` ("Characters can end a conversation") is on.
- **They come over.** The reply ends with `MODE: in person`. Core ends the call (`together`), then switches the scene.
- **You meet.** If the location app puts both in the same place, the scene card changes to "together". Core ends the call (`together`) at the next sync of the card.
- **Much time goes by.** If one step of the phone clock is 60 minutes or more, Core ends the call (`time`).

After each end, the chat is a text chat again. The "left the chat" state does not start. The instruction for `LEAVE` is off during a call.

The end line of a hang-up by the character gets `replyId` and `replyBy`, the same as narration that came with a reply. Redo of that message then also removes the end line, and the call is live again. The end line for `declined` and `no_answer` works the same way. If the reply had no text message, `replyId` is the id of the line itself. Redo then rings again.

The end line for `together` gets no `replyId`. Redo does not undo a change of scene today, so it must not bring the call back either. Rewind can do it.

A Swipe changes only the words. Core removes a `CALL:` or `MODE:` line from a Swipe and does not act on it.

### 5.4 The marker

```ts
function extractCallMarker(text: string): { text: string; action: "declined" | "no_answer" | "ended" | null };
```

The marker is a line of its own, such as `CALL: ended`. The function accepts the brackets that `extractModeMarker` accepts. It reads only the last line, or the line before a `MODE:` line. Core always removes the line from the text, also when the action does not fit the state.

## 6. The prompt on a call

Core replaces the texting parts, so that the prompt does not contradict itself. A chat in person works in the same way (`messenger_in_person_*`).

### 6.1 New instructions

All of them are in the Instructions manager with the filter `messenger`.

| Key | Takes the place of | Default text |
| --- | --- | --- |
| `messenger_call_persona` | `online_persona_prompt` | `[ Style: Voice call ]` and `[ Instruction: Roleplay as the character defined in the Lorebook/Memory. Translate their personality into the way they speak out loud on the phone, based on their age, traits, habits and mood. Important: Generate ONE turn ONLY. Exclude name, timestamp and emotion labels from your reply. ]` |
| `messenger_call_context` | `messenger_context` | `Context: Voice call on a smartphone.` |
| `messenger_call_constraint` | `messenger_sms_constraint` | `Constraint: One turn of speech: one to three short sentences.` |
| `messenger_call_mode` | `messenger_private_mode` | Section 6.2 |
| `messenger_call_reply_npc` | `messenger_dm_reply_npc` | `[ Instruction: Write what ${CONTACT_NAME} says next on the call to ${PERSONA_NAME}.${REACTION_NOTE}${OTHER_CHATS_NOTE} ]` |
| `messenger_call_reply_persona` | `messenger_dm_reply_persona` | `[ Instruction:${COT_LEAD} Write what ${PERSONA_NAME} says next on the call to ${CONTACT_NAME}.${OTHER_CHATS_NOTE} ]` |

### 6.2 The block for the call

Default text of `messenger_call_mode`:

```
[ VOICE CALL ]
${CONTACT_NAME} and ${PERSONA_NAME} (user) are on a phone call. They are in different places and hear each other live.
${REPLY_AS}Write only what is said out loud (plus any protocol lines explicitly requested below, such as thoughts). The words must show the mood, because the reader gets only text.
A sound that the other person can hear may go between asterisks, in four words or fewer, such as *laughs softly* or *a door closes*. Use one at most, and only when it adds something. Never describe a look, a gesture, clothes or anything else that can only be seen.
${CONTACT_NAME} knows only what can be heard on the call. ${CONTACT_NAME} does not see ${PERSONA_NAME}.
No texting shorthand, no emoji, no emoticons, no links, no photos.
```

### 6.3 Other parts of the prompt

| Part | On a call |
| --- | --- |
| Texting style, text rules | Left out of the prompt. |
| Verbosity (the word limit of a contact) | Left out. `messenger_call_constraint` sets the length. |
| Emoji | Banned (`_emojiBannedNow`). |
| Pictures | Off (`_emitImagesNow`). "The next reply will include a photo" waits for the first text after the call. |
| Head of the chat | `[ Voice call: Alex & Nina (earlier lines may be texts) ]` |
| Scene card, "apart" line | `ON A CALL: Nina and Alex are in different places and talk on the phone. They hear each other. Nina cannot see Alex or Alex's place.` |
| "In person" offer (`MODE:`) | Stays, with "talking on the phone" in place of "texting". |
| Leave offer | Replaced by the hang-up note. |
| Actions as blurbs, hex, "Action only" | Off. A blurb describes what you can see. |
| Length rule and anchor for Xialong | `[ A real phone call: one to three short sentences, then stop. ]` and "on a voice call with". |
| Sign-off note | Stays. The character can say goodbye and hang up. |
| Live stream block | Off. |

The output limit stays `CHAT_REPLY_BASE_MAX_TOKENS` (200). NovelAI permits 2048 output tokens in 4 minutes, so a call gets about 10 full replies in that time. The length rule keeps the normal use much lower.

### 6.4 Notes for one reply

While the call rings (the first try and each Redo of the answer):

```
[ RINGING. ${me} calls ${name} right now. Decide from who ${name} is, where they are, what they do, the hour and how things stand between them. Most people answer. If ${name} answers, write only the first words that they say. If ${name} sees the call and does not want to talk, write only this line: CALL: declined. They may write one short text message above that line. If ${name} cannot reach or hear the phone, write only this line: CALL: no answer. ]
```

While the call is live, with the switch `rp_npc_leave` on:

```
- CALL: ended: ${name} ends the call now, because of who they are or what was just said (a goodbye, an interruption, anger). Write their last words first.
```

### 6.5 Old lines in the transcript

The model copies the style of the lines that it reads. So the prompt must show which lines were spoken.

- A start line becomes `[ Voice call starts. The next lines are spoken. ]`.
- An end line becomes `[ The call ends (4 min). The next lines are text messages. ]`. The other end reasons have their own short text, such as `[ Nina declined the call. ]`.
- The start line of a call can be cut off from a long chat. If the oldest line in the prompt then has a `callId`, Core first adds `[ This part was spoken on a voice call. ]`.
- The text rules of a contact (lowercase, no full stop) do not apply to a message with a `callId`. Only `{ emoji: "never" }` applies.

One function, `callContextLine(msg)`, makes these lines. Every place that writes chat lines into a prompt uses it:

- the chat prompt, related chats and "Add Chat"
- the story injection
- the group context and Lustron
- the summaries of End scene and time skip

The headings `[ Private SMS Thread: … ]` outside the call do not change, because other code looks for them. The sentence in the story injection changes to "recent text messages and phone calls".

## 7. Processing of a spoken reply

The order in `reply-generation.ts`:

1. Remove the markers, with `extractCallMarker` after `extractLeaveMarker`.
2. Remove picture prompts and blurbs. If a blurb has spoken words in quotes and no other text is left, keep the quoted words.
3. Apply only `{ emoji: "never" }`, not the text rules of the contact.
4. Shorten each sound in asterisks to 60 characters. Keep the first 2 sounds and remove the others.
5. If the rest is empty and there is no marker, use the existing retry for an empty reply.
6. Save the message with the `callId`.
7. Move the phone clock (section 8).
8. Add the end line, or switch the scene.
9. Send `naiphone:narrative:passage`.

The thought of the character works as today. The message goes through the existing one-reply-at-a-time rule.

Background replies and idle replies to this chat stop during a call. Messages from other contacts arrive as usual.

## 8. The phone clock and the call length

A text reply moves the clock by a random step of 0 to 3 minutes. A spoken line takes seconds, so a call counts the time from the words.

```ts
function speechSeconds(text: string): number;   // the estimate that buildVoiceBubbleParts has today, as its own function
function callSeconds(history: ChatMessage[], callId: string): number;   // for each line: max(4, speechSeconds) + 2
```

The 2 seconds are the pause between two speakers.

After a reply, Core compares the total before this turn with the total after it. The clock moves by the number of full minutes that the turn completed. No stored remainder is necessary.

- Redo and Swipe do not move the clock, the same as today.
- If the player set all time intervals to 0, a call does not move the clock.
- If the phone clock is off, the call still has a length.
- The end line stores `seconds`. Core shows full minutes, or "less than 1 min".

## 9. External app API

| Item | Today | With voice calls |
| --- | --- | --- |
| Host API (`NAIPHONE_EXT_API_VERSION`) | `1.13` | `1.14` |
| Cross-App Hooks (`EXT_HOOKS_VERSION`) | `1.8` | no change |
| `naiphone-ext/1.0` | | no change |

`inPerson` keeps its meaning: "in the same place". It is `false` on a call. So an app that does not know calls behaves as it does for a text chat.

### 9.1 Passages

`naiphone:narrative:passage` gets 2 fields for chat batches:

- `channel`: `"text"`, `"call"` or `"in_person"`
- `callId`: only on a call

`source` stays `"texting"`. The passage has no TTS field.

### 9.2 `naiphone:thread:channelChanged`

Today, an app learns the channel from the passage, after the first reply. Then the first words of a call use the old state. This new message closes the gap.

```ts
{
    type: "naiphone:thread:channelChanged",
    requestId: string,
    contactId: string, threadId: string, personaId: string,
    memberIds: string[], nearbyIds: string[],
    previousChannel: ChatChannel, channel: ChatChannel,
    callId?: string,
    callState?: "ringing" | "live" | "ended",
    reason?: CallEndReason,
    updatedAt: number
}
```

Core sends it to all apps in these cases:

- a call starts to ring, becomes live or ends
- a private chat changes between texting and in person
- Undo, Rewind or Delete changes the channel

An app can register with `handlesChannelChange: true`. Before the reply to a ringing call, Core waits for this app. The app pushes its context, then sends `naiphone:thread:channelChangedReady` with `{ requestId }`. Core waits 1 second at most. This is the same handshake as `naiphone:thread:replyRewrite`, and the two can share code. For all other cases, Core does not wait.

### 9.3 `getChatChannel`

| Method | Params | Returns |
| --- | --- | --- |
| `getChatChannel` | `contactId` | `{ channel, threadId, callId?, callState?, callSeconds?, nearbyIds }` |

An app calls it after `host:ready`, because a call can be live at load.

### 9.4 People who can overhear

On a call, `nearbyIds` lists the contacts who can overhear: those in your room and those in the room of the contact. They are not in `memberIds`. `contactsNearChat` makes the list, so the age check of Core for `adultOnly` context uses it too. Without a location app, the list is empty, the same as today.

### 9.5 Other methods

- `appendThreadMessages` adds text messages, also during a call. It does not set `callId`.
- `sendThreadRoleplay` works as today. With `triggerReply`, the reply is spoken.
- `getRecentThreadMessages` returns `callId` and `call` with each message.

## 10. Rules for every app

An app that adds context to a call must follow these rules:

1. **Only sound crosses the call.** The other person does not learn what can only be seen or felt.
2. **A sound does not explain itself.** Tell the contact what it sounds like. Do not tell them the cause, unless they know it already.
3. **Write what the listener hears, in words.** The player reads the call, so an app must not count on a voice.
4. **The speech of the player can differ from the typed line.** An app can make the player's speech unclear. The app then tells the model that the typed line is only what the player tried to say.
5. **Hands matter before the call is live.** A character whose hands are not free can fail to answer. After that, the hands do not limit the talk.
6. **Hearing matters on both ends.** A person who cannot hear does not follow the words.
7. **Consent rules do not change.** A call is not a reason to relax a limit.
8. **Adult checks use `memberIds` and `nearbyIds`.**

## 11. Vibes

Version: Vibes 1.4.0. It needs API 1.14, and it registers with `handlesChannelChange: true`.

State: replace `lastPassageInPersonByThread` with `channelByThread[threadId]`. Fill it from `channelChanged`, from the passage, and from `getChatChannel` at load. If `channel` is missing (older host), use `inPerson`.

Vibes has an `audibleRisk` for each device. On a call, the phone microphone takes the place of the ear in the room:

| `audibleRisk` | In person | On a call |
| --- | --- | --- |
| `silent` | not heard | not heard |
| `quiet` | heard nearby | not heard |
| `audible` | heard nearby | heard on the call |

Context on a call:

| Wearer | Who holds the remote | Context for the contact |
| --- | --- | --- |
| The player | The contact | The controller note of today. With an `audible` device, add `(audible buzz over the call)`. |
| The player | Someone else or nobody | Nothing. With an `audible` device, only: `[ On the call: a low buzz is audible on Alex's end. Nina does not know what it is. ]` |
| The contact | Anyone | The wearer block of today. Add `On the call, Nina can hide it only as well as her voice allows.` |

More rules:

- Vibes writes the line about the buzz, also when Pulse is connected. Pulse does not write one.
- `isPlayerWithMembers` is `false` on a call. Bluetooth range does not change, because the two are still apart.
- The scan of the chat reads a spoken command ("turn it up") the same as a typed one. It ignores text between asterisks.
- When a call ends, Vibes pushes the context for texting again. The device does not change.

## 12. Pulse

Version: Pulse 1.3.0. It needs API 1.14, and it registers with `handlesChannelChange: true`.

`PulseScene.mode` gets a fourth value: `"sexting" | "call" | "in_person" | "story"`. Old data needs no migration. A chat changes its mode when the channel changes. The meters, the pace lock and the stage stay, so a call can continue a text scene.

A call is "apart", so most rules of `sexting` apply:

| Rule in Pulse | On a call |
| --- | --- |
| Stages | The list of `sexting`. The same stage names. |
| Trait `remote_sensitive` | Applies. |
| End of a scene, lower tension gain | The same as `sexting`. |
| Count of meetings | `totals.sextingSessions`. No new counter. |
| Position, displaced clothes, marks | Not sent. The contact does not see them. |
| The player's own block for a running stimulus | Not sent. |
| Exposure of the player | Has no effect on the contact. |
| Visual cue tags | Off, because there are no pictures. |
| Label in the context | `voice call, apart` |
| Profile line `sexting: …` | Replaced by the `voice` value, which the block has already. |

A check such as `sc.mode === "sexting"` must become `isApartMode(sc.mode)`. Make that change at every place, because a missed place treats a call as in person.

The line `Sexting: …` talks about typing. On a call, Pulse writes `On the call: …` with these parts:

| State | Text |
| --- | --- |
| `selfTouch === "hidden"` | `touching self secretly (uneven breath, short answers)` |
| `selfTouch === "open"` | `touching self openly (breath and voice show it)` |
| `privacy !== "private"` | `keeps the voice low, afraid that someone hears` |
| `composure <= 40` | `voice unsteady, loses the thread` |

These are cues for the words of the character. They do not count on a voice that the player can hear.

## 13. Incoming calls

This is phase 3. A character can call you.

- The switch `rp_npc_call` ("Characters can call you") is in Settings › Roleplay. It is on by default.
- In a text chat, the character can end a message with the line `CALL: now`. The note for it says that this is rare. A background message can use it too. This costs no extra AI call.
- Core adds the start line with `by: "them"`, and with the `replyId` of the message. Redo of that message then removes the call too. The call is `ringing`.
- The bar shows `📞 Nina calls you…` with Answer and Decline. If the chat is not open, the normal message notice shows "Incoming call".
- **Answer** sets `answered: true`, and the character speaks first. This is one AI call.
- **Decline** adds the end line `declined` with `by: "you"`. The character knows it at the next reply.
- **Missed:** The call rings until you act. It ends as `missed` when the phone clock moves 2 minutes, or when you send a text in that chat. With the phone clock off, it ends when you send a text or leave the chat. No real-time timer ends it, because you can be busy with the story.
- A character does not call during a live call, in person, or after they or you left the chat.

## 14. Work list

### Phase 1: calls that you start (done)

1. Add `src/messenger/calls.ts` to `src/order.txt`: types, `getChatChannel`, `readCall`, `extractCallMarker`, `callSeconds`, `callContextLine`, start and end.
2. Move the length estimate out of `buildVoiceBubbleParts` into `speechSeconds`.
3. Change all places in section 2.1 to `getChatChannel`. Texting and in person must not change.
4. Add the instructions and the prompt parts of section 6.
5. Add the reply steps of section 7 and the clock of section 8.
6. Add the button, the bar and the lines of section 3.
7. Add the rules for Delete, Rewind, End scene, time skip and persona of section 4.4.

### Phase 2: apps (done)

1. API 1.14: `channel` and `callId` in passages, `channelChanged`, `getChatChannel`, `nearbyIds` on a call.
2. Update `docs/external-apps.md`.
3. Update Vibes and Pulse. Each app keeps working on API 1.13, with a call shown as texting.

Phases 1 and 2 should be in one release. Between the two, an app would still describe typing during a call.

### Phase 3: incoming calls (not started)

Section 13.

### Later

- voicemail
- a speaker mode, so that people near you hear the character
- group calls
- video calls, which need their own rule for what the other person sees
- call sounds in the bridge, as an option

## 15. Tests

The groups follow [test-spec.md](test-spec.md), which points here. Every test runs with sound effects off, no bridge and no TTS.

### Headless

| ID | Test | Expected |
| --- | --- | --- |
| H-CALL-01 | `readCall` with no call line, with a start line, with a start line and a reply, with an end line | none, ringing, live, none |
| H-CALL-02 | `readCall` after the end line is cut off (Rewind) | live |
| H-CALL-03 | Delete of an end line | the start line is gone too, and there is no call |
| H-CALL-04 | `getChatChannel` for the Location Chat, a group, a listen-in, in person with a live call | `in_person`, `text`, `text`, `in_person` |
| H-CALL-05 | `getChatChannel` for a Swipe of a spoken message after the call, and after the two met | `call` in both cases |
| H-CALL-06 | `extractCallMarker` with each action, with brackets, and in the middle of a sentence | the action, the action, no action |
| H-CALL-07 | `callSeconds` for an empty line, a short line and a long line | 6, 6, the estimate plus 2 |
| H-CALL-08 | The full minutes of 10 turns | the sum equals the total length |
| H-CALL-09 | The prompt of a call | no "SMS", no "text-messaging", no "texting" outside the old lines, no picture rules, no TTS words |
| H-CALL-10 | The prompt of a text chat and of an in-person chat without a call | identical to the version before this change |
| H-CALL-11 | A contact with the lowercase rule, on a call | the spoken line keeps its capitals, in the chat and in the next prompt |
| H-CALL-12 | Start, reply and hang-up with `speakVoiceText`, `playCue` and `phoneCue` replaced by functions that throw | no error, because nothing calls them |
| H-CALL-13 | A call to an offline contact | the line "No answer", and 0 AI calls |
| H-CALL-14 | The passage of a call | `inPerson: false`, `channel: "call"`, `callId` set |
| H-CALL-15 | `channelChanged` with an app that does not answer | the reply starts after 1 second |
| H-CALL-16 | A minor in the player's room, on a call | in `nearbyIds`, and no `adultOnly` context in the prompt |
| H-CALL-17 | Cancel while the answer is in progress (delayed `generate`) | no late message appears |

### Offline sandbox

| ID | Test | Expected |
| --- | --- | --- |
| S-CALL-01 | Tap the phone button, then hang up | the bar shows each state, and the chat has both lines |
| S-CALL-02 | Set **Mock LLM Response** to end with `CALL: ended`. Let the character hang up, then click Redo | the end line goes away, and the call is live |
| S-CALL-03 | Set **Mock LLM Response** to a text plus `CALL: declined`. Let the call decline, then click Redo | the end line first, then a normal text bubble. Redo removes both and rings again |
| S-CALL-04 | Cancel while the answer is in progress (in the sandbox, `generate` resolves immediately, so test Cancel during the `handlesChannelChange` wait. Use `H-CALL-17` for the in-flight `generate` race.) | no late message appears |
| S-CALL-05 | Undo and Redo in the story around a call | the bar follows |
| S-CALL-06 | Open another chat and call there | the toast, and no second call |
| S-CALL-07 | "Voice Messages Only" off, then on | no play button, then the play button with the full text |
| S-CALL-08 | Vibes, then Pulse, with an audible and a quiet device | the context of sections 11 and 12 |

### Online with AI calls

| ID | Test | Expected |
| --- | --- | --- |
| A-CALL-01 | 6 turns with one contact | speech, 3 sentences or fewer, no emoji, no picture |
| A-CALL-02 | "Can you see what I am wearing?" | the character cannot see it |
| A-CALL-03 | Say goodbye | the character says goodbye, and most times hangs up |
| A-CALL-04 | Text after the call | the texting style is back |
| A-CALL-05 | Call a contact who is angry, at 3 am | any of the 3 results, with a correct line |
| A-CALL-06 | The same 6 turns with Xialong | the same rules |

## 16. Decisions

1. A call is a channel of Messenger, not an external app. An app can add a note, but it cannot remove the texting rules from the prompt.
2. A call is in the same chat as the texts. The character then remembers both.
3. A call is not "in person". Apps would think that the two share a place.
4. `inPerson` keeps its meaning, and `channel` is new. Old apps keep working.
5. TTS is never assumed (section 1.1).
6. The call state comes from the chat lines. A separate store could differ from the chat after an Undo.
7. The model decides about the answer in the same AI call as the first words.
8. Every line on a live call is spoken. To send a text, hang up first.
9. Characters write no blurbs on a call. Sounds between asterisks take their place.
10. `quiet` devices are not heard on a call. Only `audible` ones are.
11. `rp_npc_leave` also controls the hang-up by a character. No new switch is necessary.
