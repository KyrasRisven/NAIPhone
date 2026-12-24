# HackMe Lorebook Data Format

**Target:** HackMe `1.0.0+`.

HackMe supports inline `## hackme:` comment tags on character lorebook entries and an optional disabled `<<<HACKME_DATA>>>` block for exporting and importing profiles and pinned entries across stories.

## 1. Inline Tags (`## hackme:`)

Place on lines starting with `##` in a character's own lorebook entry (hidden from the story AI).

| Tag | Values | Default | Effect |
| --- | --- | --- | --- |
| `hackme:security` | `low`, `mid`, `high`, `paranoid` | `low` | Sets passcode length and lock type (`low`/`mid`: 4-digit PIN, `high`: 6-digit PIN, `paranoid`: biometric — requires Sneak Peek or Sync Link). |
| `hackme:tech` | `low`, `mid`, `high` | `mid` | Controls Remote Mirror phishing acceptance chance and daily battery-trace suspicion rate. |
| `hackme:style` | `open`, `guarded`, `secretive` | `guarded` | Flavors how candid or guarded generated Notes, Drafts, and Search History feel. |
| `hackme:pin` | 4 or 6 digits (e.g. `0417`) | random / birthday | Overrides the device passcode deterministically. |

### Example

```text
## hackme:security=mid hackme:tech=high hackme:style=secretive hackme:pin=0417
```

## 2. Data Block (`<<<HACKME_DATA>>>`)

Create a disabled lorebook entry (`enabled: false`, `keys: []`, `forceActivation: false`) starting with `## APP IGNORE`. You can export or import this block directly in **HackMe › Settings › Lorebook Data**.

```text
## APP IGNORE
<<<HACKME_DATA>>>
[PROFILE: Mira]
lorebook_id: char_mira
security: mid
tech: high
style: secretive
pin: 0417

[PINNED_ENTRY: char_mira]
kind: note
title: Late night coffee
adult: false
body: I keep wondering if Alex actually noticed the bracelet I left on the counter.
<<<END_HACKME_DATA>>>
```
