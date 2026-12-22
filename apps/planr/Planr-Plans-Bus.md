# Planr plans bus (`naiphone:plans:*`, version 1.2)

**Target version:** Planr 1.1.0 and later. The `community` and `rsvp` fields need Planr 1.2.0. The add message (section 10) needs Planr 1.8.0 and bus version 1.1. Its question to the player (`askPlayer`) needs Planr 1.9.0 and bus version 1.2.

Planr shares its plans with other scripts over NovelAI's script messaging (`api.v1.messaging`). A reader can be Mapr, the main NAIPhone script, or any external app. The reader learns which characters are expected, where, and when. What the reader does with a plan is the reader's work: for example, it can add a line to a chat prompt or move a character to the place.

Planr only answers. It sends no message into a chat and it moves no character. Since bus version 1.1, another app can also add a plan (section 10).

## 1. Rules

- Each message is a plain object with a `type` that starts with `naiphone:plans:`.
- Planr sends `plansApiVersion: "1.0"` with each message. The field `apiVersion` belongs to the host API.
- Times are minutes on the Hook B scale (`currTimestamp` of `naiphone:clock:tick`). One day is 1440.
- A character id is the lorebook id of the contact.
- The player is in every plan. The player's id is in `personaId`, and never in `attendeeIds`.
- The player can turn the bus off in Planr's settings (**Share plans with other apps**). Planr then sends an empty snapshot, and a query gets `ok: false`.

## 2. Messages

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:plans:ready` | Planr → Broadcast | `{ providerId: "planr", scriptId, version, plansApiVersion }`. Planr sends it after it registers with the host. |
| `naiphone:plans:query` | Reader → Planr | `{ requestId, characterIds?, characterId?, fromTs?, toTs?, includeAllDay?, includeDone?, includeCancelled? }` |
| `naiphone:plans:result` | Planr → Reader | `{ requestId, providerId, plansApiVersion, ok, error?, currTimestamp, personaId, plans, byCharacter }` |
| `naiphone:plans:pushSnapshot` | Planr → Broadcast | `{ providerId, plansApiVersion, currTimestamp, personaId, plans, byCharacter }` |
| `naiphone:plans:add` | Reader → Planr | `{ requestId, requesterId, appName?, kind?, title, note?, atTs, durationMin?, attendeeIds, placeText?, locationId?, subZoneId?, askPlayer? }` (bus 1.1, section 10) |
| `naiphone:plans:addResult` | Planr → Reader | `{ requestId, providerId, plansApiVersion, ok, error?, planId, merged, status }` (bus 1.1, section 10) |

### Query

- Send the query as a broadcast, or directly to the `scriptId` from `naiphone:plans:ready`.
- `characterIds` (or one `characterId`) limits the answer to plans with one of these characters. Without it, the answer holds every plan in the time range.
- `fromTs` and `toTs` set the time range. The default is from now to 2 days ahead. The range can be 60 days at most.
- A plan that started before `fromTs` and still runs is in the answer.
- `includeAllDay: true` adds birthdays and anniversaries.
- `includeDone: true` adds plans with the status `done` or `missed`.
- `includeCancelled: true` adds cancelled plans.
- Planr sends the result directly to the script that asked.
- `ok: false` comes with `error: "sharing_off"` or `error: "clock_unknown"`, and with an empty `plans` list.

### Snapshot

- The snapshot holds the plans that have one character or more, from now to 2 days ahead.
- It holds no all-day plan, no cancelled plan and no plan that is over.
- Planr sends it when the content changes: a new plan, an edit, a plan that starts or ends, a new day.
- A reader that starts after Planr sends one `naiphone:plans:query` to get the current plans.

## 3. Plan record

Each entry of `plans` is one plan on one day.

| Field | Meaning |
| --- | --- |
| `id` | Id of the plan. A repeated plan keeps one id for all its days. |
| `occurrenceId` | `id` + `@` + day number. It names this plan on this day. |
| `kind` | `meetup`, `date`, `call`, `deadline`, `reminder`, `birthday` or `anniversary`. |
| `title`, `note` | Text from the player. |
| `atTs` | Start time. For an all-day plan, the start of the day. |
| `durationMin` | Length in minutes. 0 is a point in time. 1440 for an all-day plan. |
| `allDay` | True for a birthday or an anniversary. |
| `repeat` | `none`, `daily`, `weekly`, `biweekly`, `monthly` or `yearly` (`daily`, `biweekly` and `monthly` since Planr 1.7.0). |
| `attendeeIds`, `attendeeNames` | The characters in the plan, without the player. For a community event, this list also holds each contact who said yes. Each host that is a character is in this list too. |
| `hostIds`, `hostNames` | The hosts of the plan (since Planr 1.5.0). A host runs the event and is there for certain. This list can hold `personaId`, when the player hosts. Empty for a plan with no host. |
| `placeText` | The place as words, or an empty string. |
| `locationId`, `subZoneId` | Ids of the location provider's place and room, when the player picked a known place in the editor (since Planr 1.4.0). Empty strings for a place as words only. |
| `status` | `confirmed` (in the future), `now` (in progress), `done`, `missed` or `cancelled`. |
| `source` | `player`, `lorebook`, `chat` or `story` (a found plan), or `app` (a plan from another app, since Planr 1.8.0). |
| `community` | True for a community event: a plan that is open to every contact (since Planr 1.2.0). |
| `major` | True for a major event: Planr keeps the plan in the story context however far away it is (since Planr 1.6.0). |
| `rsvp` | The answers so far for a community event, by character id: `{ answer: "yes" \| "no" \| "maybe", reason }`. An empty object for other plans. A contact with no entry has no answer yet. |
| `whenText` | The time as words, relative to the phone's clock: `today at 19:30`. |
| `expectedText` | One sentence for each attendee, by character id, ready for a prompt. Empty for an all-day plan. |

`byCharacter` maps each character id to the list of `occurrenceId` values of that character's plans.

Only a meetup and a date say "is expected". Since Planr 1.5.3, a call, a deadline, a reminder and a yearly date say "has": `Mira has "Project call" (call) today at 19:30 with Kai.`

Example of `expectedText`:

```json
{
  "mira": "Mira Vance is expected at Blue Door Café today at 19:30 for \"Dinner with Mira and Tom\" (meetup) with Kai and Tom.",
  "tom": "Tom is expected at Blue Door Café today at 19:30 for \"Dinner with Mira and Tom\" (meetup) with Kai and Mira Vance."
}
```

## 4. Example for a reader

```js
// Ask for the plans of one character.
api.v1.messaging.broadcast({ type: "naiphone:plans:query", requestId: "q1", characterIds: ["mira"] });

// In the reader's onMessage handler:
if (data.type === "naiphone:plans:result" && data.requestId === "q1" && data.ok) {
    const lines = data.plans.map(function (p) { return p.expectedText["mira"]; }).filter(Boolean);
    // Add the lines to the prompt for Mira.
}
```

## 5. Community events (since Planr 1.2.0)

The player can mark a plan as a community event in the editor (**Open to every contact**). Birthdays and anniversaries cannot be community events.

- As the plan comes near, Planr asks the AI once for each contact whether that contact plans to attend. Each question is one small generation through the host's `budgetGenerate`.
- The questions start 1 day before the plan (a setting: 6 hours, 1 day or 2 days). Planr spreads them over that time, with 2 questions per clock tick at most.
- Planr asks 8 contacts at most for each community event (a setting: 4, 8, 12, 20 or all contacts). It does not ask a contact that the player picked under **With**.
- A contact who says yes joins `attendeeIds` and gets an `expectedText` sentence. A contact who says no or maybe stays out of `attendeeIds`, and the answer is in `rsvp`.
- Each new answer changes the snapshot, so Planr sends a new `naiphone:plans:pushSnapshot`.
- A weekly community event gets new questions for each week. When the player moves a plan to another time, the old answers go.
- The **Ask now** button in the editor asks every open contact at once.

## 6. Schedule messages (since Planr 1.3.0)

Before each attendance question, Planr asks for the contact's schedule around the event. Planr puts the answer into the question, so that a contact with a work shift at that time can say no. A schedule app (Mapr) answers. Planr waits 1.5 seconds. With no answer, the question goes out without a schedule, and Planr does not ask for a schedule again for 10 minutes.

These messages are not part of the plans bus. Any app can send the query, and any schedule app can answer.

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:schedule:query` | Reader → Broadcast | `{ requestId, requesterId, characterIds, fromTs, toTs }` |
| `naiphone:schedule:result` | Schedule app → Reader | `{ requestId, providerId, ok, error?, currTimestamp, schedules }` |

- `fromTs` and `toTs` are minutes on the Hook B scale. Planr asks from 3 hours before the event to 2 hours after its end.
- `schedules` maps each character id to `{ segments, dayNote? }`. Leave out a character that the app does not track.
- `dayNote` is a short text for a state of the whole day, such as `out sick, rests at home` or `day off`.
- Each entry of `segments` is one stretch of time:

| Field | Meaning |
| --- | --- |
| `startTs`, `endTs` | Start and end, cut to the range of the query. |
| `free` | True when the character has nothing fixed in this stretch. |
| `locationId`, `locationName` | The place, when the stretch has one. |
| `activity` | What the character does there, as short text. |
| `kind` | `work`, `school`, `plan` (a Planr plan), `routine` or `free`. |
| `isCommitment` | True when the character cannot easily leave (work, school). |
| `planId` | For `kind: "plan"`, the `id` of the Planr plan. Planr skips the segment of the event that it asks about. |

The schedule app sends the result directly to the script that asked.

Example of the lines in the question:

```
Tom's schedule around the event:
- 17:00 to 21:00 (during the event): Harbor Diner, dinner shift [work]
- 21:00 to 23:00 (during the event): free time
```

## 7. Location list messages (since Planr 1.4.0)

Planr asks a location provider (Mapr) for its list of places. The plan editor then shows the places under **Known places**. A picked place fills the place text, and the plan keeps the ids in `locationId` and `subZoneId`. So a reader of the plans bus gets the exact place, not only words.

These messages are not part of the plans bus. Any app can send the query, and any location provider can answer.

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:location:listQuery` | Reader → Broadcast | `{ requestId, requesterId }` |
| `naiphone:location:listResult` | Location provider → Reader | `{ requestId, providerId, ok, error?, locations }` |

Each entry of `locations`:

| Field | Meaning |
| --- | --- |
| `id` | Id of the place. This is the `locationId` of Hook D snapshots. |
| `name` | Name of the place. |
| `areaName` | District or area, or an empty string. |
| `category` | Kind of place, such as `home`, `dining` or `outdoors`. |
| `subZones` | Rooms or spots of the place: `[{ id, name }]`. Can be empty. |

- The provider sends the result directly to the script that asked.
- A provider can leave out a place that the player must not see, such as a hidden place.
- Planr asks when it registers and each time the editor opens, at most once per minute. It waits 1.5 seconds. With no answer, the last list stays.
- Planr keeps 80 places and 12 rooms per place at most.
- When the player types another place after a pick, the plan loses the ids and keeps the words.

## 8. Hosts (since Planr 1.5.0)

The player can set hosts for a plan in the editor (**Hosts**), from the contacts and the player. Birthdays and anniversaries have no hosts.

- A host runs the event and is there for certain. A reader must treat a host as present at the plan whatever else is true: a routine, another duty, a sick day, a need.
- Each host that is a character is in `attendeeIds`, and gets an `expectedText` sentence of its own: `Mira will host "Night market" (meetup) at Harbor Square today at 20:00, runs the event and is there for certain, with Kai and Tom.`
- The sentence of each other attendee ends with `Hosted by Mira.`
- Planr never asks a host the attendance question of a community event. The question to each other contact names the hosts.
- The story context names the hosts and says that the hosts are there for certain.

## 9. How contacts get into a plan

- The player picks contacts under **With** in the plan editor.
- A contact's name in the title or the note of a plan also adds that contact when the player saves. The full name always counts. A first name counts only when one contact has it.
- Only a name that is new in the text adds a contact. So the player can remove such a contact under **With**, and the contact stays out.

## 10. Add a plan (since Planr 1.8.0, bus version 1.1)

Another app can add a plan to Planr. For example, Mapr suggests a plan when a character answers "later" to an invite. Since Planr 1.9.0, such a plan waits for the player's answer. A confirmed plan goes into a new snapshot, so each reader of the bus learns about the plan.

| Field | Meaning |
| --- | --- |
| `requestId` | Any text. The answer has the same `requestId`. |
| `requesterId`, `appName` | The app that adds the plan. The agenda shows "from" and `appName` (or `requesterId`). |
| `kind` | `meetup`, `date`, `call`, `deadline` or `reminder`. Any other value counts as `meetup`. |
| `title`, `note` | Text of the plan. 80 and 400 characters at most. |
| `atTs` | Start time on the Hook B scale. It must be in the future. |
| `durationMin` | Length in minutes. Without it, the length of the kind. |
| `attendeeIds` | The characters of the plan. Planr leaves out the player and each id that is no contact. |
| `placeText`, `locationId`, `subZoneId` | The place, as in a plan record. |
| `askPlayer` | Since bus 1.2. Default `true`: the characters suggest the plan, and the player says yes or no first. `false`: the plan is confirmed at once. |

- Send the message as a broadcast. Planr sends `naiphone:plans:addResult` directly to the script that asked.
- Planr adds the plan with the source `app` and the reminder time of Planr's settings. `status` in the answer is `proposed` (a suggestion that waits for the player) or `confirmed`. Planr 1.8.0 sends no `status` and confirms at once.
- A suggestion waits under **Proposed** in the agenda, with **Yes** and **No**. It is in no snapshot, and in no story context, until the player says yes. A save in the editor also counts as yes. A suggestion that is still open at its start time goes away.
- Yes and No put the player's line into the chat of each character of the plan: **Sounds good.** or **Sorry, another time then.** (Planr's settings). Then Planr asks the host for a reply of the character in character, with a note that says the answer (`appendThreadMessages` with `triggerReply`, host API 1.16). With more than one character, Planr waits for each reply to end. An older host adds the line with no reply.
- A plan of the same kind at the same place that starts 30 minutes or less apart gets the new characters instead: an open suggestion for a suggestion, a confirmed plan for a plan with `askPlayer: false`. Then `merged` is true, and `planId` names that plan. The same place means the same `locationId`, or, with no ids, the same `placeText`.
- A repeated plan and a community event never get new characters this way.
- `ok: false` comes with one of these errors:
  - `sharing_off`: the player turned off **Share plans with other apps**.
  - `clock_unknown`: Planr has no clock time yet.
  - `time_past`: `atTs` is not in the future.
  - `calendar_full`: Planr holds the most plans that it can keep.
  - `bad_plan`: Planr could not read the plan.
- A reader must not wait long for the answer. An older Planr does not answer at all.
