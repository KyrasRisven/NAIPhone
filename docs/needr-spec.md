# Needr: character needs tracker (spec, draft 1)

Status: design only. Nothing here exists in code yet.

Needr is a new external app. It tracks five needs for each character and shares them with Mapr. Mapr then uses the needs to choose where a character goes and which room they use at home.

## 1. Goals and non-goals

Goals:

- Track hunger, social need, tiredness, intimacy need and arousal for each character.
- Move the needs with the phone's clock, with what Mapr says the character does, and with the story.
- Let Mapr use the needs in its schedule rolls, its detour picks, and its room picks inside a home.
- Keep Mapr the same as today when Needr is absent, off, or silent.

Non-goals (draft 1):

- No change to the main script (`src/NAIPhone.naiscript`). Phase 2 (section 11) covers that.
- No new image generation.
- No effect on the player persona. Needr tracks contacts only.
- No penalty for a high need. A character cannot starve, fall ill, become depressed or suffer any other harm from a need. Needs only bias choices: where a character goes, which room they use, and what the activity text says.
- No alerts about needs. Needr sends no notification or banner for a high need, because a high need has no consequence to warn about.

## 2. Name and manifest

| Field | Value |
| --- | --- |
| `appId` | `needr` |
| `label`, `emoji` | `Needr`, `🌡️` |
| `adultOnly` | `false` (the adult stats hide themselves, see section 4) |
| `hasSettings` | `true` |
| `hasBackgroundActivity` | `false` (Needr reacts to clock ticks, not to background rolls) |
| Storage key | `needr_state_v1` in `api.v1.storyStorage`, the same store as Mapr and Dressr |
| Script file | `apps/needr/NAIPhone-ExtApp-Needr.naiscript` |

The name is open to change. The protocol below uses the neutral prefix `naiphone:needs:` so a rename does not touch Mapr.

## 3. The five needs

Each need is a number from 0 to 100. A high number means a strong need. Each need also has a level:

| Level | Range | Meaning |
| --- | --- | --- |
| `none` | 0–39 | The character does not think about the need. |
| `want` | 40–69 | The need nudges free-time choices. |
| `need` | 70–89 | The need shapes free-time choices and can skip a leisure slot. |
| `urgent` | 90–100 | The need can skip any slot except work, school or a sick day. |

| Need | Rises with | Falls with |
| --- | --- | --- |
| `hunger` | time awake, and slower time asleep | a meal (dining place, a room that has `eat`, or a story meal) |
| `social` | time alone (no other character or the player in the same place) | time with anyone, whether the contact is friendly or not |
| `tiredness` | time awake, faster at night and after work or school | sleep (a home room that has `sleep`), a little with rest |
| `intimacy` | time apart from a partner | time with a partner, and intimate story events with a partner |
| `arousal` | time, faster with story cues and with a partner in the same private room | a release in the story, shared or alone |

All five act as slow needs that climb until the character meets them.

`intimacy` and `arousal` are two separate needs. `intimacy` is the emotional need for love and closeness: time with a partner meets it. `arousal` is the physical need: only a release meets it, and time with a partner alone does not. Thus a couple can spend a whole evening together with `intimacy` near 0 and `arousal` still high. A casual night with someone who is not a partner lowers `arousal` but not `intimacy`.

## 4. Adult gate

`intimacy` and `arousal` exist only for an adult-eligible character. The gate matches Hook A's gate for intimate outfits:

1. The host reports adult content as on (`getHostInfo`).
2. The host's `isAdult` request returns `true` for the character. An unknown age, or no answer from the host, is not adult.
3. The Needr setting **Track adult needs** is on (default on).

When any check fails, Needr does not store, show, send or put in context those two stats. A snapshot for that character simply leaves out the two keys. Mapr then treats both as absent.

## 5. Rates and profile tags

### 5.1 Base rates

Rates are points per in-game hour. The defaults aim at a normal day: three meals, about 16 hours awake, and some time with people.

| Need | Rise | Fall when met |
| --- | --- | --- |
| `hunger` | +7/h awake, +2/h asleep | −60 per meal (section 6.1), then no rise for 1 h |
| `social` | +4/h alone | −20/h with anyone else in the same place, the player included |
| `tiredness` | +5/h awake, +8/h from 22:00 to 05:00 | −14/h asleep, −3/h at rest |
| `intimacy` | +1.5/h apart from a partner | −10/h with a partner, −50 per intimate event with a partner |
| `arousal` | +2/h awake, +1/h asleep, +4/h in the same private room as a partner, +10 to +25 per story cue | −80 per release (shared or solo, in the story or off-screen, section 6.5), then no rise for 2 h. The `relief` tag changes both numbers (section 6.6) |

A setting **Need speed** (0.25× to 3×) scales every rise. A time jump of 6 hours or more runs a short simulation in 30-minute steps against Mapr's past presence (section 7.3), so a skip over a night does not leave the character starved and awake.

### 5.2 Profile tags

Needr reads `needr:` words on `##` comment lines in a character's lorebook entry. This rule matches Mapr's `mapr:` tags and Dressr's `dressr:` tags. Each app reads only its own words.

```
## needr:appetite=high needr:sleep=night_owl needr:social=low
## needr:drive=low needr:partner=char_sam
```

| Tag | Values | Effect |
| --- | --- | --- |
| `appetite` | `low`, `high`, or a number | scales the `hunger` rise (0.6×, 1.5×) |
| `sleep` | `night_owl`, `early_bird`, `light`, `heavy` | moves the fast-tired hours, or scales the `tiredness` fall |
| `social` | `low`, `high`, or a number | scales the `social` rise |
| `romance` | `low`, `high`, or a number | scales the `intimacy` rise (0.5×, 1.5×) |
| `drive` | `low`, `high`, or a number | scales the `arousal` rise (0.5×, 1.5×) |
| `partner` | one or more contact ids, `player`, or `anyone` | names who counts as a partner for `intimacy`, and whom Mapr pulls toward for `arousal`. The player counts only when the host's `isAdult` says the player's persona is an adult |
| `solo` | `never`, `low`, `normal`, `high`, or a percent | how likely the character finds a release alone as an outlet for `arousal` (section 6.5). Default `normal` |
| `solo_content` | `none`, `some`, `most`, `full` | how much a solo release lowers `intimacy` (section 6.5). Default `some` |
| `relief` | `weak`, `normal`, `strong`, `total`, or a number | how much `arousal` drops per release, shared or solo (section 6.6). Default `normal` |
| `fixed` | a need name | holds that need at 0 (for a character who should never show it) |

Needr has no idea of a friend. Any other person in the same place meets `social`, the player included, and an argument counts the same as a friendly talk. Only intimate partners need a name.

The `partner` tag works in three ways:

- **Named partners.** `needr:partner=char_sam` or `needr:partner=char_sam,player`. Each named person counts as a partner in any shared place: a date at a cafe lowers `intimacy`, and so does time at home. A name can be the contact id, the full name with `_` for spaces (`mara_vance`), or a first name that only one contact has (Needr 1.2.1).
- **`anyone`.** `needr:partner=anyone` fits a polyamorous or casual character. Any adult-eligible person (section 4), the player included, counts as a partner. However, only time in the same room of a home or a private place lowers `intimacy`, so a full day at work with adult coworkers does not.
- **Both.** `needr:partner=char_sam,anyone` keeps the named rule for Sam and the `anyone` rule for everyone else.

With no `partner` tag, Needr counts nobody as a partner. In that case `intimacy` still rises, and nothing but a hand change lowers it. A release in the story lowers `arousal` whoever the other person is, and also with no other person.

A partner comes only from `needr:partner`. Mapr's `mapr:follows` tag does not count, because a followed person can be anyone the character depends on, such as a parent, a boss or a best friend.

### 5.3 Conflict check against other apps' tags

Needr acts only on its own `needr:` words. However, Needr also reads the `mapr:` words in the same entry, only to find tags that say the opposite of a `needr:` tag. Needr never changes a need from a `mapr:` word.

| `needr:` tag | Opposite `mapr:` tag |
| --- | --- |
| `social=high` | `loner`, `social=low` |
| `social=low` | `social=high`, `social` (no value) |
| `sleep=night_owl` | `early_bird` |
| `sleep=early_bird` | `night_owl`, `sleeps_in` |
| `partner=<id>` | `avoids_person=<same id>` |

Needr also flags two values of the same `needr:` tag in one entry, for example `appetite=high` and `appetite=low`. Needr also flags `solo=never` together with a `solo_content` tag, because a character with no solo release gets nothing from `solo_content`.

When Needr finds a conflict, Needr shows a warning:

- a ⚠️ mark on the character's row in the List screen,
- a line in the Detail screen that names both tags, for example "needr:social=high conflicts with mapr:loner",
- a list of every conflict under Settings › Tag conflicts.

Needr checks for conflicts each time Needr reads the lorebook tags. The warning stays in the app and never becomes a phone notification. Both apps keep their own tag, so the two biases pull against each other until the player fixes the entry.

## 6. What changes the needs

Needr has three sources. The sources stack in this order.

1. **Clock.** Needr listens to `naiphone:clock:tick` (Hook B). Each tick applies the rates for `deltaMinutes`, based on the character's last known state (asleep, alone, with whom, eating).
2. **Mapr presence.** Mapr broadcasts where each character is, which room, the activity text and who is in the same place (section 7.2). Needr uses that message to decide the state for the clock step. For example, a character in a home room that has `sleep`, from 21:00 to 09:00, counts as asleep.
3. **Story passages.** Needr listens to `naiphone:narrative:passage`. Needr first checks the text with fixed word lists ("ate", "dinner", "fell asleep", "kissed", ...) near the character's name. A setting **Read the story with the AI** adds one short `budgetGenerate` call per passage. The call returns a JSON list of `{ characterId, need, change, why }`. Changes from the story clamp to ±60 per passage. Needr reads each passage only once (section 6.4).

The player can also set any need by hand in the app. A hand change holds the need for 30 in-game minutes before the rates apply again.

Needr keeps the last 40 changes per character in a log (`at`, `need`, `from`, `to`, `source`, `why`) for the detail screen and for debugging.

### 6.1 Meals

A meal lowers `hunger` by 60 (section 5.1). Needr counts a meal in four cases:

1. **Dining visit.** The character stays 20 in-game minutes or more at a place that meets `hunger` (category `dining`, or a room that has `eat`). Needr counts one meal per visit. A visit ends when the character leaves the place.
2. **Implied meal.** At each meal time (07:00, 12:30 and 19:00), the character is at a commitment slot (work or school), or at a place that does not meet `hunger`. Needr then counts the meal as eaten there. A `needr:sleep=night_owl` tag moves the meal times 2 hours later, and `needr:sleep=early_bird` moves them 1 hour earlier.
3. **Story meal.** A story passage says that the character ate (section 6, source 3).
4. **Hand change.** The player lowers `hunger` in the app.

Needr counts at most one meal per meal time. A dining visit or a story meal within 90 minutes before a meal time takes the place of that implied meal. The implied meal stops a full day at work or school from pushing `hunger` to `urgent` every afternoon.

### 6.2 Characters that Mapr does not place

Some contacts have no Mapr presence: Mapr is absent, or Mapr has no schedule for them. Needr then uses the plain-day model for those contacts:

- asleep from 23:00 to 07:00 (moved by `needr:sleep` tags as in section 6.1),
- the three implied meals,
- alone at all other times, so `social` rises at half the normal rate.

Story passages and hand changes still apply. The List screen marks these contacts as "estimated". Needr still sends snapshots for these contacts, but Mapr has no use for them.

### 6.3 Starting values

A new character, or a character after Reset, starts from the time of day on the phone's clock:

| Need | Start value |
| --- | --- |
| `hunger` | 20 just after a meal time, rising by 7 per hour since the last meal time, at most 60 |
| `tiredness` | 15 at 07:00, rising by 5 per hour awake since 07:00, at most 85 |
| `social` | 30 |
| `intimacy` | 20 |
| `arousal` | 25 |

For example, a character first tracked at 10:00 starts with `hunger` 41 and `tiredness` 30. Between 23:00 and 07:00 the character starts asleep, with `tiredness` 40.

### 6.4 Story retries and undo

Needr keeps its state in `storyStorage`, which does not follow undo. The list of passages on the current story branch (`needr_passages_v1`, the last 60 hashes) is in `historyStorage`, which does follow undo. Needr also keeps the changes each passage made (`applied`). At each passage and each tick, a passage in `applied` that is newer than the last one still on the branch, and missing from the branch, was undone or retried: Needr takes its changes back. A passage already on the branch is skipped. A passage that the player edits gets a new hash, so the edited passage counts once more.

### 6.5 Solo release

A solo release is a second outlet for `arousal`, next to a shared release with another person. The adult gate (section 4) applies: a character without `arousal` never has a solo release.

**Off-screen chance.** Needr rolls once per in-game hour when all of these hold:

- `arousal` is at `need` or above,
- the character is awake,
- the character is alone in a private place: a home room with no one else in it, or a private sub-zone of any place.

The `solo` tag sets the chance per roll:

| `solo` | Chance per hour |
| --- | --- |
| `never` | 0% |
| `low` | 10% |
| `normal` | 25% |
| `high` | 50% |
| a percent, for example `solo=35` | that percent |

At `urgent`, the chance doubles, up to 90%. `never` stays at 0%.

**Effect.** A solo release lowers `arousal` by the same amount as any other release, and starts the same pause. The `relief` tag sets both (section 6.6). A solo release in the story counts the same as an off-screen one, but a story release ignores the `solo` chance.

A solo release also lowers `intimacy` by the `solo_content` amount:

| `solo_content` | `intimacy` change | Meaning |
| --- | --- | --- |
| `none` | 0 | Time alone does nothing for the need for love. |
| `some` | −10, and the `intimacy` rise halves for 6 h | Time alone holds the need back a little. |
| `most` | −30, and the `intimacy` rise halves for 6 h | Time alone holds the need back a lot. |
| `full` | −50 | The character is content alone, the same as with a partner. |

**Discretion.** An off-screen solo release never appears in the story context, in Mapr's activity text or in the snapshot to Mapr. The release appears only in Needr's change log, as "Private time".

### 6.6 Relief strength

The `relief` tag sets how much `arousal` drops per release. The tag works as the companion of `solo_content`: `solo_content` sets the `intimacy` drop, and `relief` sets the `arousal` drop. The tag applies to every release, shared or solo, in the story or off-screen.

| `relief` | `arousal` change | Pause before `arousal` rises again | Meaning |
| --- | --- | --- | --- |
| `weak` | −40 | 1 h | A release takes the edge off, and the need soon returns. |
| `normal` | −80 | 2 h | The default. |
| `strong` | −100 (to 0) | 4 h | A release fully satisfies the character for a while. |
| `total` | −100 (to 0) | 8 h | A release satisfies the character for most of a day. |
| a number, for example `relief=60` | minus that number | 2 h | A custom drop. |

`relief` changes only `arousal`. The `intimacy` drop still comes from the partner rules (section 5.1) or from `solo_content` (section 6.5).

## 7. Protocol between Needr and Mapr

Both apps talk directly over `api.v1.messaging`, in the same way that Mapr and Dressr exchange outfit commands. Core does not take part in draft 1.

### 7.1 Needr to Mapr: needs snapshot

`naiphone:needs:pushSnapshot` (broadcast)

```
{
  providerId: "needr",
  characterId,
  needs: { hunger: 72, social: 30, tiredness: 55, intimacy?: 40, arousal?: 10 },
  levels: { hunger: "need", social: "none", tiredness: "want", intimacy?: "want", arousal?: "none" },
  top: "hunger",          // the highest need at "want" or above, else ""
  asleep: false,
  partnerIds: ["char_sam"],  // named partners, "player" allowed
  partnerAnyone: false,      // true with needr:partner=anyone
  soloOutlet?: "normal",     // needr:solo level, adult-eligible characters only (section 6.5)
  currTimestamp,          // Hook B minutes at the time of the snapshot
  updatedAt
}
```

Needr sends a snapshot when a level changes, when `top` changes, or at most once per 30 in-game minutes. Needr does not send one for each small change.

Other messages:

| Message | Direction | Payload |
| --- | --- | --- |
| `naiphone:needs:clear` | Needr → all | `{ characterId \| "__all__", providerId }` |
| `naiphone:needs:query` | any app → Needr | `{ requestId, characterIds? }` |
| `naiphone:needs:result` | Needr → caller | `{ requestId, snapshots: [...] }` |
| `naiphone:needs:ready` | Needr → all | `{ providerId, apiVersion: "1.1", adultStats: boolean }` at start-up |
| `naiphone:needs:applyEvent` | any app → Needr | `{ characterId, source, event, delta?, withPartner?, why?, eventId? }` (since Needr 1.2.0, API 1.1). See 7.5 |

Mapr sends `naiphone:needs:query` once at start-up and after `naiphone:needs:ready`. After that, Mapr only caches the pushes. As a result, the Mapr tick loop never waits on Needr.

### 7.2 Mapr to Needr: presence change

`naiphone:presence:changed` (broadcast, new in Mapr)

```
{
  providerId: "mapr",
  characterId,
  locationId, locationName, category,      // Mapr category id
  subZoneId, subZoneName, subZoneUses,     // see section 8
  isHome, status: "present" | "traveling",
  activityText,
  withIds: [...],                          // other contacts in the same place
  withPlayer: boolean,
  currTimestamp, reason                    // "arrive" | "room" | "activity" | "sync"
}
```

Mapr sends this message at the end of `handleCharacterArriveAtLocation`, after a room move in the ambient tick, and after a new ambient activity text. Mapr also sends one per character in reply to `naiphone:presence:query` (Needr sends that query at start-up).

### 7.3 Time jumps

For a jump of 6 hours or more, Needr asks Mapr for the past plan: `naiphone:presence:history` `{ requestId, characterId, fromTs, toTs }`. Mapr answers with its schedule segments for that span (`getScheduleSegments`). With no answer within 1 s, Needr uses the plain-day model from section 6.2.

### 7.4 Staleness

Mapr ignores a snapshot older than 360 in-game minutes, or one from the future (the clock went back). A stale or absent snapshot means "no needs data", and Mapr acts as it does today.

### 7.5 Events from other apps (Needr 1.2.0)

`naiphone:needs:applyEvent` (broadcast, no target) lets another app change a need. Streamr sends it for a contact's livestream. Needr runs each event in its tick queue, writes a log line with the `source`, and pushes a snapshot.

| `event` | Effect |
| --- | --- |
| `arousal_delta` | Adds `delta` (−100 to 100) to `arousal`. |
| `release` | The same as a release with a partner (`withPartner`), with the character's `needr:relief`. |
| `solo_release` | The same as a solo release. |
| `social` | Adds `delta` to `social` (a minus value meets the need). |
| `revert` | Restores the needs from before the event with this `eventId`. When Needr no longer knows the event (after a reload), it takes `delta` away from `arousal` instead. |

Needr ignores an event:

- for an unknown character,
- for `arousal` (and a release) when the character is not adult-eligible,
- while a hand change holds the need (`holdUntilTs`),
- with a plus `delta` while a release pause stops the rise (`noRiseUntilTs`).

Needr keeps the values for `revert` for the last 40 events, in memory only.

## 8. Room uses (Mapr data change)

Mapr sub-zones have no type today. Needs-based room picks need one. Draft 1 adds a `uses` key to the `[SUBZONE: ...]` section of the Mapr lorebook format:

```
[SUBZONE: bedroom]
name: Bedroom
private: true
uses: sleep, intimate, rest
```

| Use | Meets |
| --- | --- |
| `eat` | `hunger` |
| `sleep` | `tiredness` (and counts as asleep at night) |
| `rest` | a small part of `tiredness` |
| `social` | `social` when others are there |
| `intimate` | `intimacy` with a partner present, and a place for `arousal` (private rooms only) |
| `bathe` | nothing in draft 1, kept for later |

When `uses` is empty, Mapr guesses from the room name:

| Name has | Uses |
| --- | --- |
| bed, bedroom, loft | `sleep`, `intimate`, `rest` |
| kitchen, dining, breakfast | `eat`, `social` |
| living, lounge, den, family, porch | `social`, `rest` |
| bath, shower | `bathe` |
| office, study | none |

The Edit Location screen shows the uses for each sub-zone, with the guessed ones in grey. A whole place without sub-zones takes uses from its category: `dining` → `eat`, `social`; `nightlife` and `recreation` → `social`; `home` → all uses.

## 9. How Mapr uses the needs

All changes sit behind one Mapr setting, **Use needs from Needr** (default on when Needr answers), and one slider, **Needs strength** (0 to 2, default 1). With the setting off, or with no fresh snapshot, every formula below returns the old value. In the formulas, `u` means a need's urgency: `max(0, (value − 40) / 60)`, so `u` is 0 at 40 and 1 at 100.

### 9.1 Follow-the-schedule roll (`resolveEffectiveSlotWithDetours`, Tier B)

Today, the chance to follow a slot is `slot.probability`, after the `mapr:` tags change it. Needr adds one step after the tags.

1. Find the top need at `need` or `urgent`.
2. If the scheduled place meets that need (by category or by its rooms), raise the chance: `prob = prob + (1 − prob) × u`.
3. If the scheduled place does not meet that need, lower the chance: `prob = prob × (1 − 0.5 × u × strength)`.
4. Never lower the chance for a work or school slot, except for `tiredness` or `hunger` at `urgent`. Even then, the floor is `0.5 × prob`.
5. A sick day and a `routine=strict` tag win over the needs.

The roll still locks per block (`pr.blockDecision`). Thus a need change in the middle of a block does not make a character flicker between places.

### 9.2 Detour weights (`pickWeightedDetourCandidate`)

After the existing weight math, Needr multiplies each candidate's weight:

| Top need | Candidate meets it when | Multiplier |
| --- | --- | --- |
| `hunger` | category `dining`, or a room with `eat` | `1 + 3u` |
| `social` | others are present, or category `nightlife` / `recreation` / `dining` | `1 + 2u` (a `mapr:loner` tag halves the bonus) |
| `tiredness` | home | `1 + 4u` (other places: `1 / (1 + u)`) |
| `intimacy` | a named partner is present, or a named partner's home. With `anyone`: an adult-eligible person is present at a `nightlife` or `dining` place | `1 + 3u` |
| `arousal` | home or a private place, with a partner present or due (any adult-eligible person with `anyone`) | `1 + 2u`, only at `need` or above |

Every need at `want` or above applies its row, not only the top need. The multipliers stack, and the result keeps Mapr's `never` and `avoids_person` rules.

### 9.3 Home against going out (`selectDetourForSlot`)

Today, fixed odds decide "linger", "home" or "public place" (55/70 and so on, moved by `homebody` and `wanderer`). Needr moves the home share:

- `tiredness` adds `+30u` points to the home share.
- `social` takes `−25u` points from the home share. When the character lives with others, the move is half as large, because home also meets `social`.
- `hunger` with a home room that has `eat` adds `+10u`. Otherwise `hunger` sends more weight to the public pool.

The home share stays between 5 and 95.

### 9.4 Room picks (the main sub-decision)

Today, the ambient tick moves a character to a random open room 30% of the time, at any place with two or more rooms. Arrival at home picks the first room. Needr changes both, and adds a need check (section 9.4.1):

1. **Arrival.** `initiateCharacterTravel` to home, with no room named by the slot, picks the room with the best score.
2. **Ambient room move.** The chance to move becomes `30% + 40% × u_top`. The target is the best-scored room, with a weighted roll rather than a fixed pick.
3. **Score.** For each open room: `1 + Σ (u_need × 3)` over each need the room meets. The score adds +2 when anyone else is in that room and `social` is at `want` or above. The score subtracts 2 when the room has the player and the character's `social` is at `none` with `tiredness` at `need` or above. When `arousal` is at `need` or above, no partner is present, and the `solo` tag is not `never`, an empty private room adds `u_arousal × 3` (× 2 with `solo=high`). Mapr reads the `solo` level from a new snapshot field, `soloOutlet` (`never`, `low`, `normal` or `high`). The ambient activity text for this room move stays neutral, for example "Some time alone".
4. **Sleep.** From 21:00 to 09:00, `tiredness` at `need` or above (checked by the need check in section 9.4.1) sends the character to a `sleep` room, with the activity "Asleep". Mapr then pins the character with `setCharacterPin`. A Mapr pin uses an end time, not a need value, so Mapr computes the pin length as the hours that `tiredness` needs to fall to 20: `(tiredness − 20) ÷ 14` hours. The pin lasts at most 10 hours, and `setCharacterPin` already ends a pin early at a commitment. A `sleep` room in a named partner's home also counts for sleep, because a named partner's home already gets weight for `intimacy` (section 9.2).
5. **Activity text.** The room move sets a short activity from the need, such as "Making a snack" (`hunger`, `eat`) or "Watching TV with Ana" (`social`). The next ambient AI call replaces it.

The existing rules stay in force: private rooms only for residents, no move into or out of the player's room, and no move on a sick day.

Items 1 and 2 apply at home. The need check in section 9.4.1 applies at any place.

#### 9.4.1 Need check

The ambient tick runs only when NAIPhone rolls background activity, and each roll picks one random character. So the ambient tick alone cannot react in time when a need gets high. The need check closes this gap.

**When the check runs.** Mapr runs the need check inside `processClockTick`, for each character, each time the schedule check runs (`shouldEvalSchedules`: every 30 in-game minutes, at a slot boundary, or after a time jump). The need check runs after the schedule step for that character. A new snapshot from Needr does not move anyone on arrival. The snapshot waits for the next schedule check, so a character reacts within 30 in-game minutes at most.

**Trigger.** The check fires for one need when one of these holds:

- The need's level in the latest snapshot is `need` or `urgent`, and Mapr did not yet act on that need at that level. Mapr keeps the need and level it last acted on in `pr.needRoomActed` (for example `{ hunger: "need" }`). A rise from `need` to `urgent` fires the check again. A fall below `need` clears the entry, so the next rise fires again.
- The sleep rule (item 4) applies, and the character is not in a `sleep` room.

When several needs fire at once, the check takes the need with the highest value. The sleep rule comes first at night.

**Conditions.** Mapr skips the check for a character when any of these holds:

1. No fresh snapshot exists for the character (section 7.4), or **Use needs from Needr** is off.
2. The character is not present (`pr.status` is `traveling`).
3. The schedule step moved the character in this same tick. The arrival room pick (item 1) already used the needs.
4. The character is pinned (`pr.pinnedUntilTs` lies ahead), except for a sleep move.
5. The current slot is work or school (`getCurrentBlockPlan(...).isCommitment`), or the character is sick that day (`isCharacterSickToday`).
6. The character is in the player's room. The character also cannot move into the player's room.
7. The current room already meets the need.
8. Mapr moved the character by a need check less than 60 in-game minutes ago (`pr.needRoomMoveTs`). This limit stops a character who bounces between a hunger room and a social room. A sleep move ignores this limit.

**Room pick.** Mapr looks only at rooms of the current place that meet the firing need and that are open to the character (`isSubZoneOpenTo`). Mapr scores those rooms as in item 3 and picks one with a weighted roll. For `arousal`, only an empty private room counts. When no room in the current place meets the need, the check does nothing and records nothing. In that case the place choice (sections 9.1 to 9.3) can still take the character elsewhere at the next slot.

**The move.** Mapr calls `initiateCharacterTravel(state, cid, loc, roomId, activity, { instant: true })`, the same call that the ambient tick uses, so uniform rules and the travel log still run. The activity text follows item 5, and the text for an `arousal` move stays neutral (item 3). Mapr then sets `pr.needRoomActed[need]` to the current level and `pr.needRoomMoveTs` to now. A sleep move also sets the pin from item 4. The move then reaches Needr as a `naiphone:presence:changed` message with reason `room`.

**Places other than home.** The check works at any place with rooms, for example a room with `eat` in another character's apartment or a private hotel room. A character at a place without sub-zones never gets a room move from the check.

### 9.5 Prompts

Mapr adds one variable, `{{NEEDS}}`, to two prompts:

- `ambient_activity`: for example "Mia is very hungry and a little tired." The activity then fits the need.
- the invitation prompt (`evaluateMeetupInvitations`): the same line. A tired character then tends to say no to a late club, and a hungry one tends to say yes to dinner.

The line names only needs at `want` or above. The line uses plain words ("a little", "very", "badly") rather than numbers. The adult stats appear in the line for every place and every person, within the adult gate (section 4), because they shape how a character acts with anyone. The AI decides how.

### 9.6 What Mapr does not change

- Weather diversion, uniform rules, commitments, sick days and pins all come before the needs.
- Characters with the player in a scene do not move (the 1.0.22 rule stays).
- Children (Mapr `ageGroup` `child`) take `hunger`, `social` and `tiredness` only, and only at half strength for place choices.

## 10. Needr UI and context

### 10.1 Screens

- **List.** One row per tracked contact: avatar, name, five small bars, and the top need as an icon. Contacts that Mapr does not place carry an "estimated" mark (section 6.2). A filter hides these contacts.
- **Detail.** The five bars with levels, the current state from Mapr (place, room, with whom, asleep), the change log, and a slider per need for a hand change.
- **Settings.** Need speed, Track adult needs, Read the story with the AI, Add needs to story context, Send needs to Mapr, Tag conflicts (section 5.3), and a Reset button per character.

### 10.2 Story context

With **Add needs to story context** on, Needr calls `app:set-context` with header `[ 🌡️ Needs ]` and priority 43 (just after Mapr's 42). Needr writes one short line per character with a need at `need` or above, for example "Mia: hungry, very tired." The block lists at most 6 characters, the ones with the highest needs first. The adult stats appear only when adult content is on.

## 11. Phase 2: Core hook (later)

Draft 1 keeps Core out. The full phase 2 spec is in [hook-e-spec.md](hook-e-spec.md). In short, a later phase can add a Hook E, `needs_provider`, to `docs/external-apps.md`:

- Core caches `naiphone:needs:pushSnapshot` like Hook D snapshots.
- Messenger reply prompts get the same plain-words line as section 9.5, so a tired character answers texts in a short, sleepy way.
- `getRoleplayContextBundle` gets `needsByContactId`.

That change touches the main script, so the change needs a `SCRIPT_VERSION` bump and a Hook version bump to `1.6`.

## 12. Storage shape

```
needr_state_v1 = {
  version: 1,
  settings: { speed, trackAdult, readStoryAi, addContext, sendToMapr },
  chars: {
    [characterId]: {
      needs: { hunger, social, tiredness, intimacy?, arousal? },
      holdUntilTs: { [need]: number },
      lastFedTs, asleep, lastPresence,   // last naiphone:presence:changed payload
      estimated: boolean,                // no Mapr presence (section 6.2)
      diningVisit: { locationId, sinceTs, counted } | null,   // section 6.1
      lastMealSlotKey,                   // "<day>:<meal time>" of the last meal counted
      lastSoloRollTs,                    // last hourly solo roll (section 6.5)
      intimacySlowUntilTs,               // end of the halved intimacy rise after a solo release
      log: [{ at, need, from, to, source, why }]   // last 40
    }
  },
  applied: [{ id, deltas: { [cid]: { [need]: change } } }],   // last 60 (section 6.4)
  lastTickSeq, lastTimestamp
}
```

Needr ignores a tick with a `tickSeq` at or below `lastTickSeq`, like Mapr. When the clock goes back (`currTimestamp < lastTimestamp`), Needr does not run the rates backward. Needr only records the new time.

## 13. Work list

Needr (new app):

1. Copy the client SDK and UI helpers from `apps/discard/`.
2. Build the state, rates, tags and clock step (sections 5, 6, 12).
3. Add the messages in section 7 and the story-passage reader.
4. Build the three screens and the context block.

Mapr (1.0.32):

1. Add `uses` to sub-zones, the name guess, and the Edit Location field (section 8). Update `Mapr-Lorebook-Data-Format.md`.
2. Add the needs cache, the `naiphone:needs:*` listeners, and the two settings.
3. Send `naiphone:presence:changed` and answer `presence:query` and `presence:history`.
4. Add the hooks in sections 9.1 to 9.5, and the need check in section 9.4.1 with its two presence fields (`needRoomActed`, `needRoomMoveTs`). Each hook returns the old value when no fresh snapshot exists.

Docs: add a "Needs bus" part to `docs/external-apps.md`, and add Needr to `apps/README.md`.

## 14. Decisions

1. Each app acts only on its own tag words. Needr reads `mapr:` words only to warn about opposite tags (section 5.3).
2. A partner comes only from `needr:partner`, which takes contact ids, `player` or `anyone`. `mapr:follows` stays separate (section 5.2).
3. Needr has no idea of a friend. Any person in the same place meets `social`, even in a negative scene (section 5.2).
4. The player has no needs for now.
5. Needr stays quiet: no notification for a high need, because a high need has no penalty (section 1).
6. `intimacy` is the emotional need for love, and `arousal` is the physical need. `arousal` builds over time, and only a release lowers it (section 3).
7. A solo release is an outlet for `arousal`. The `solo` tag sets how often a character finds one, and the `solo_content` tag sets how much it also lowers `intimacy` (section 6.5).
8. The `relief` tag sets how much `arousal` drops per release, shared or solo (section 6.6).
