# Planr Lorebook Data Format (`<<<PLANR_DATA>>>`)

Planr can keep its plans as plain text in a lorebook entry. Planr reads and writes this text itself, with no AI calls. Use the text to take plans to another story, or to write plans by hand.

## 1. How to use

Both buttons are in Planr's settings, under "Plans in the lorebook".

| Button | What it does |
| --- | --- |
| **Save plans to Lorebook** | Writes all plans into the first `<<<PLANR_DATA>>>` block of the lorebook. With no block, Planr makes the entry "Planr Data". NovelAI asks once for the permission to change the lorebook. |
| **Load plans from Lorebook** | Reads every `<<<PLANR_DATA>>>` block in the lorebook and puts the plans on the calendar. |

Rules:

- Save leaves out one-time plans that are over, proposed plans, and birthdays that come from character entries.
- Load never deletes a plan.
- If the calendar holds a plan with the same kind, title and time as a section, Load changes that plan. Otherwise, Load adds a plan.
- The entry starts with `## APP IGNORE`, so that NAIPhone and its apps do not read the entry as a character. Keep the entry off, so that the story AI does not read the block.

## 2. Syntax

- The data sits between `<<<PLANR_DATA>>>` and `<<<END_PLANR_DATA>>>`. One entry can hold more than one block.
- A line that starts with `#` or `//` is a comment.
- `[PLAN: Title]` starts a plan.
- A field is `key: value`, on one line. Keys ignore case, spaces, `_` and `-`.
- True or false: `true`, `yes`, `on`, `1` or `false`, `no`, `off`, `0`.

## 3. Fields

| Field | What to write |
| --- | --- |
| `kind` | `meetup`, `date`, `call`, `deadline`, `reminder`, `birthday` or `anniversary`. Default: `meetup`. |
| `date` | The day as `MM-DD`. Planr uses this field while the clock date is on. A date before today means that date of next year. A birthday or an anniversary needs this field. |
| `in_days` | The day as a number of days from today: `0` is today. Planr uses this field while the clock date is off, or when the section has no `date`. |
| `time` | The start as `HH:MM` on a 24-hour clock. Default: `12:00`. |
| `length` | The length in minutes. `0` is a point in time. |
| `repeat` | `none`, `daily`, `weekly`, `biweekly` or `monthly`. |
| `reminder` | Minutes before the start for the reminder. `0` is no reminder. |
| `with` | Names of contacts, as a comma list. Planr takes the name in the contact list, or a first name that only one contact has. |
| `hosts` | Names of the hosts, as a comma list. `player` is the player. |
| `place` | The place as words. |
| `location_id`, `sub_zone_id` | The ids of a place of a map app (Mapr). Save writes them. Leave them out when you write a plan by hand. |
| `community` | `true` for a community event. |
| `major` | `true` for a major event. |
| `status` | `cancelled` for a cancelled plan. |
| `note` | The note of the plan. |

A birthday or an anniversary uses only `kind`, `date`, `with`, `major`, `status` and `note`.

## 4. Example

```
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
