# NAIPhone Lorebook Authoring Guide (AI Reference)

Use this document to generate NovelAI `.lorebook` JSON files or structured lorebook entries that **NAIPhone** and its external apps parse deterministically with zero AI calls.

## NovelAI Lorebook File Wrapper (`lorebookVersion: 6`)

```json
{
  "lorebookVersion": 6,
  "entries": [
    {
      "text": "Mira is a florist...",
      "contextConfig": { "prefix": "", "suffix": "\n", "tokenBudget": 1, "reservedTokens": 0, "budgetPriority": 400, "trimDirection": "trimBottom", "insertionType": "newline", "maximumTrimType": "sentence", "insertionPosition": -1 },
      "lastUpdatedAt": 1700000000000,
      "displayName": "Mira",
      "id": "6f1c2a9e-0000-4000-8000-000000000001",
      "keys": ["Mira"],
      "searchRange": 1000,
      "enabled": true,
      "forceActivation": false,
      "keyRelative": false,
      "nonStoryActivatable": false,
      "category": "Characters",
      "loreBiasGroups": [],
      "advancedConditions": [],
      "useRegex": false
    }
  ],
  "settings": { "orderByKeyLocations": false },
  "categories": []
}
```

## Entry Rules: Character Entries vs. Data Block Entries

| Entry Kind | `enabled` | `keys` | `forceActivation` | First line of `text` | Purpose |
| --- | --- | --- | --- | --- | --- |
| **Character entry** | `true` | `["Name", ...]` | `false` | Narrative prose (story AI reads this) | Character lore + inline `## <app>:` comment lines (NovelAI hides `##` lines from the story AI). |
| **Data block entry** | `false` | `[]` | `false` | `## APP IGNORE` | Structured `<<<..._DATA>>>` ... `<<<END_..._DATA>>>` block. Invisible to story AI and skipped as a character by NAIPhone/apps. |

- Give every entry a unique UUID/ID string. Use exact IDs in `lorebook_id` / `lorebook_entry` / `wearer_lorebook_id` references.
- For the player character, use the portable token `__PROTAGONIST__` wherever supported.
- Never put story prose inside a `## APP IGNORE` entry.
- `##` tag lines are NovelAI comments (never sent to the story AI). Multiple tags may share one line separated by spaces. Use `_` for spaces inside unquoted values (check each app's quoting rules below).

## Inline `## <app>:` Tag Search & Precedence

| Prefix | Where read | Precedence (highest wins) |
| --- | --- | --- |
| `mapr:` | `mapr:for=Name`, inside `[CHARACTER]` block, below `mapr:for=` line, single-`[CHARACTER]` entry, or character's own entry | Own entry wins for scalars; place/people lists union. Scope: time block > day type > plain. |
| `dressr:` (`dress:`) | Character's own entry + inside `[CHARACTER]` of `<<<DRESSR_DATA>>>` | Both apply together. Scope: category prefix beats plain. |
| `streamr:` | Character's own entry, `[CHANNEL]` in `<<<STREAMR_DATA>>>`, or separate entry with `for=` | 1) Own entry, 2) `[CHANNEL]`, 3) separate `for=` entry. Scope: `guest.` > `bg.` > stream type > planned style > part of day > day type > plain. |
| `needr:` | Character's own entry (also reads `mapr:` for conflict warnings) | First valid value for scalars (`partner` and `fixed` union). |
| `planr:` | Character's own entry (also reads `Birthday:` line in text/sheet) | `planr:birthday=MM-DD` (always MM-DD). First value wins. |
| `pulse:` | Character's own entry (Tether also reads `traits`, `risk_thrill`, `limits`) | Last valid value wins; Pulse UI/block overrides win over tags. |
| `vibes:` | Character's own entry | Last valid value wins; Vibes UI/block overrides win over tags. |
| `tether:` | Character's own entry (skipped inside `## APP IGNORE` and `<<<...>>>`) | Lists append/dedupe; scalars last-valid-value wins. Tether UI/`[PROFILE]` overrides win over tags. |

## AI Authoring Checklist

1. Start every data-block entry with `## APP IGNORE`, `enabled: false`, `keys: []`, `forceActivation: false`.
2. Wrap each block with exact matching delimiters (`<<<APP_DATA>>>` ... `<<<END_APP_DATA>>>`).
3. Keep all keys in English, exact spelling as listed below. Do not invent keys (unknown keys are silently ignored).
4. Omit unknown fields instead of guessing or writing empty `key:` lines (an empty `key:` can clear existing values).
5. Use exact lowercase enum tokens and boolean forms (`true`/`false`).
6. Keep image-tag fields (`activation_tags`, `v5_tags`, `sheet.hair_color`, etc.) as concise Danbooru/V5 tags, not full sentences.
7. Set `sheet.age` explicitly for adult characters (18+); unknown or <18 ages block Bloomr, Lustron, alcohol venues, Pulse, Vibes, and Tether.
8. Cross-check IDs and names: `lorebook_id` / `home` / `work` / `school` / `district` / `from` / `to` must match exact IDs or names defined in the same lorebook.
