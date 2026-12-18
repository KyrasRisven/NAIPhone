# Planr plans bus (`naiphone:plans:*`, version 1.0)

**Target version:** Planr 1.1.0 and later.

Planr shares its plans with other scripts over NovelAI's script messaging (`api.v1.messaging`). A reader can be Mapr, the main NAIPhone script, or any external app. The reader learns which characters are expected, where, and when. What the reader does with a plan is the reader's work: for example, it can add a line to a chat prompt or move a character to the place.

Planr only answers. It sends no message into a chat and it moves no character.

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
| `id` | Id of the plan. A weekly plan keeps one id for all its days. |
| `occurrenceId` | `id` + `@` + day number. It names this plan on this day. |
| `kind` | `meetup`, `date`, `call`, `deadline`, `reminder`, `birthday` or `anniversary`. |
| `title`, `note` | Text from the player. |
| `atTs` | Start time. For an all-day plan, the start of the day. |
| `durationMin` | Length in minutes. 0 is a point in time. 1440 for an all-day plan. |
| `allDay` | True for a birthday or an anniversary. |
| `repeat` | `none`, `weekly` or `yearly`. |
| `attendeeIds`, `attendeeNames` | The characters in the plan, without the player. |
| `placeText` | The place as words, or an empty string. |
| `locationId`, `subZoneId` | Empty strings in 1.0. A later version fills them with Mapr places. |
| `status` | `confirmed` (in the future), `now` (in progress), `done`, `missed` or `cancelled`. |
| `source` | `player` or `lorebook`. |
| `whenText` | The time as words, relative to the phone's clock: `today at 19:30`. |
| `expectedText` | One sentence for each attendee, by character id, ready for a prompt. Empty for an all-day plan. |

`byCharacter` maps each character id to the list of `occurrenceId` values of that character's plans.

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

## 5. How contacts get into a plan

- The player picks contacts under **With** in the plan editor.
- A contact's name in the title or the note of a plan also adds that contact when the player saves. The full name always counts. A first name counts only when one contact has it.
- Only a name that is new in the text adds a contact. So the player can remove such a contact under **With**, and the contact stays out.
