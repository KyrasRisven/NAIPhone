# Planr Lorebook Data (`<<<PLANR_DATA>>>`)

**Target:** Planr 1.7.0+.
Stores calendar plans/events in a data block and supports inline birthday/anniversary tags on character entries.

## Setup & Rules

- Disabled entry (`enabled: false`, `keys: []`, `forceActivation: false`), starting with `## APP IGNORE`.
- Wrap in `<<<PLANR_DATA>>>` ... `<<<END_PLANR_DATA>>>` (multiple blocks allowed; comments: `#` or `//`).
- Section: `[PLAN: Title]`. Keys ignore case, spaces, `_`, `-`.
- Booleans: `true|yes|on|1` / `false|no|off|0`.
- Load never deletes plans; updates existing plan if `kind`, `title`, and time match, otherwise adds.

## `[PLAN: Title]` Fields

| Field | Values / Notes |
| --- | --- |
| `kind` | `meetup` (default) \| `date` \| `call` \| `deadline` \| `reminder` \| `birthday` \| `anniversary` |
| `date` | `MM-DD` (used when clock date is on; past date rolls to next year; required for `birthday`/`anniversary`) |
| `in_days` | Integer days from today (`0` = today; used when clock date is off or `date` omitted) |
| `time` | `HH:MM` 24-hour (default `12:00`) |
| `length` | Duration in minutes (`0` = point in time) |
| `repeat` | `none` \| `daily` \| `weekly` \| `biweekly` \| `monthly` |
| `reminder` | Minutes before start (`0` = none) |
| `with` | Comma list of contact names (full or unique first name) |
| `hosts` | Comma list of host names (`player` = player) |
| `place` | Place display text |
| `location_id`, `sub_zone_id` | Mapr IDs (Save writes; omit by hand) |
| `community`, `major` | bool |
| `status` | `cancelled` |
| `note` | Event note |

`birthday` and `anniversary` use only `kind`, `date`, `with`, `major`, `status`, and `note`.

## Inline Character Tags (`## planr:`)

On a character's own lorebook entry (`##` comment lines; skipped on `## APP IGNORE` entries). First valid value wins.

- `## planr:birthday=MM-DD` — always month-day (a plain `Birthday: March 14` line in entry text or sheet also works, honoring Planr's `dateOrder` setting).
- `## planr:anniversary=MM-DD` — always month-day.
- `## planr:anniversary_note="first date"` — optional note (up to 200 chars; quotes stripped).

## Example

```text
## APP IGNORE
<<<PLANR_DATA>>>
[PLAN: Coffee with Mira]
kind: meetup
date: 03-14
in_days: 3
time: 19:00
length: 60
repeat: weekly
reminder: 30
place: Blue Door Café
with: Mira
note: Bring the book.

[PLAN: Night market]
kind: meetup
in_days: 5
time: 20:00
length: 180
place: Harbor Square
hosts: player, Tom
community: true
major: true

[PLAN: Mira's birthday]
kind: birthday
date: 03-14
with: Mira
<<<END_PLANR_DATA>>>
```
