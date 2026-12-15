# Hook E: needs bus (spec, draft 1)

Status: design only. Nothing here exists in code yet. Hook E is phase 2 of [needr-spec.md](needr-spec.md).

Hook E lets NAIPhone (Core) read the needs that a needs app, such as Needr, tracks. Core then uses the needs in Messenger replies, in Scrollr posts and comments, in the choice of who texts first, and in the context bundle for external apps. Phase 1 works without Hook E: Needr and Mapr talk directly. Hook E adds Core as a third reader. Hook E does not change the phase 1 protocol.

## 1. Goals and non-goals

Goals:

- Let a character's needs color their text replies a little. For example, a tired character replies in short lines late at night.
- Let a character's needs color their Scrollr posts and comments.
- Let a character who wants company text the player first more often.
- Give external apps the needs in `getRoleplayContextBundle` and through one new RPC method.
- Keep Core the same as today when no needs app is present, or when the player turns Hook E off.

Non-goals:

- Core does not track needs. Core only stores what the needs app sends.
- Core does not change needs. Core sends no command to the needs app in draft 1.
- No change to Lustron, Camera or Bloomr prompts in draft 1.
- No needs display outside the needs app. Section 1.1 explains why.
- No penalty for a high need, the same as phase 1.

### 1.1 Who can see the needs

The player sees the needs only in the needs app (Needr). Messenger, Scrollr, contact cards and every other Core screen show no needs, no icon and no level.

The needs reach the AI as context, but the player never sees that context. So when the player asks a character "are you tired?", the AI answers in character. The character may tell the truth, play it down or change the subject. The prompt line for a need never tells the AI to reveal or to hide the need. The AI decides, the same as for any other private feeling.

## 2. Versions and names

| Item | Today | With Hook E |
| --- | --- | --- |
| Cross-App Hooks (`EXT_HOOKS_VERSION`) | `1.5` | `1.6` |
| Host API | `1.4` | `1.5` (new RPC method `getNeeds`, new bundle field) |
| `naiphone:core:ready` capabilities | `outfit_provider`, `clock_bus`, `gallery_bus`, `location_provider` | adds `needs_provider` |
| Wire protocol | `naiphone-ext/1.0` | no change |

## 3. Discovery and registration

Hook E reuses the provider handshake that Hooks A and D use.

1. Core broadcasts `naiphone:core:ready` with `needs_provider` in `capabilities`.
2. The needs app sends `naiphone:provider:register` `{ providerId: "needr", capability: "needs_provider", priority?, apiVersion: "1.0" }`. The default priority is 60.
3. Core answers `naiphone:provider:ack` with the same fields as for Hook D.

The `naiphone:provider:register` handler in Core today sends every capability that is not `location_provider` to `registerOutfitProvider`. Hook E adds a third branch for `needs_provider` (alias `needs`) before that fallback. Without this branch, a needs app would register as an outfit provider by mistake.

Core also accepts a snapshot from a script that did not register, the same as `upsertLocationSnapshot` does. Core then records that script as a provider at priority 60.

When two needs apps push for one character, Core uses the snapshot from the provider with the higher priority, then the newer `updatedAt`. Core keeps only one snapshot per character and provider.

## 4. Messages

Hook E reads the phase 1 messages as they are. Needr already broadcasts them, so Core only adds listeners.

| Message | Direction | Payload | Core action |
| --- | --- | --- | --- |
| `naiphone:needs:pushSnapshot` | needs app → all | phase 1 shape (needr-spec section 7.1) | store, then broadcast `naiphone:needs:invalidated` |
| `naiphone:needs:clear` | needs app → all | `{ characterId \| "__all__", providerId }` | remove, then broadcast `naiphone:needs:invalidated` |
| `naiphone:needs:invalidated` | Core → all | `{ characterId, providerId, top, levels, asleep, updatedAt }` | new in Hook E |

`naiphone:needs:invalidated` exists for apps that read needs through Core and do not listen to the needs app itself. The message carries no numbers and no adult stats, only the levels that pass the adult gate (section 5.3).

Core sends `naiphone:needs:query` to the top provider once at start-up, after the provider registers. Core then lives on pushes. Core never waits on the needs app during a reply.

## 5. Cache

### 5.1 Storage

Core keeps the snapshots in memory and in `api.v1.tempStorage` under `naiphone_needs_snapshots`, the same as Hook D keeps `naiphone_location_snapshots`. The needs app owns the real state in its own `storyStorage`, so Core's copy can be lost without harm. A lost cache fills again from the start-up query.

### 5.2 Staleness

Core treats a snapshot as absent when either check fails:

- `currTimestamp` of the snapshot lies 360 or more in-game minutes behind the clock (Hook B).
- `currTimestamp` of the snapshot lies ahead of the clock, because the player set the clock back.

The same rule applies in Mapr (needr-spec section 7.4).

### 5.3 Adult gate in Core

Needr already leaves out `intimacy` and `arousal` for a character who fails the adult gate. Core checks the gate a second time when Core reads a snapshot, because another needs app may not check it. Core drops both keys unless:

1. adult content is on, and
2. the contact's age is 18 or more.

Core never reads `soloOutlet` and never passes it on.

## 6. Where Core uses the needs

All uses read the cache through one function, `resolveEffectiveNeeds(characterId, appId)`. The function returns `null` when the snapshot is absent, stale, or from an app that the player turned off (section 7). Every use below does nothing on `null`.

### 6.1 Messenger replies

`buildChatGenerationContext` builds `providerLocationBlock` today from Hook D. Hook E adds `providerNeedsBlock` right after it in `systemBlocks`.

One-on-one thread:

```
[ How Mia feels right now: very hungry, a little tired. Let this color the reply a little. Mia does not need to mention it. ]
```

Group thread: one line for each member with a need at `want` or above, at most 6 members, in the same style as the group location block.

Rules for the line:

- The line names only needs at `want` or above, in plain words: "a little" for `want`, "very" for `need`, "badly" for `urgent`. The line has no numbers.
- Each need has one word: `hunger` "hungry", `social` "lonely", `tiredness` "tired".
- With every need under `want`, the block is empty and Core adds nothing.
- The adult stats follow the same rule as the other needs, in every thread and with every character, partner or not. A need for closeness or a restless mood can shape how a person acts with anyone, and the AI decides how. The only limit is the adult gate (section 5.3). The words stay mild: `intimacy` "misses closeness", `arousal` "restless".
- In an in-person scene (`_inPersonSystem`), the same line applies. The line does not repeat the place.

### 6.2 Asleep

When the snapshot says `asleep: true`, the needs block is one line instead:

```
[ Mia was asleep, and the message woke Mia up. The reply is short and drowsy. ]
```

Core still sends the reply. A sleeping character does not ignore the player.

### 6.3 Scrollr posts and comments

A character's needs color what the character posts, the same as the character's place does today. Core adds the needs line from section 6.1 next to the Hook D location line in three places:

| Function | Today | With Hook E |
| --- | --- | --- |
| `generateScrollrPost` | `scrollrLocationBlock` for the author | adds `scrollrNeedsBlock` after it |
| `_triggerBackgroundPost` | `_bgLocSuffix` in `TIME_CTX` | adds the needs line after the location line |
| `_triggerBackgroundComment` | no location line | adds the needs line for the comment author |

The line uses the same words and the same rules as section 6.1, including the adult stats. For example, a tired character may post "can this day be over" at 23:00, and a lonely one may ask who wants to get coffee. The line says "Let this color the post a little", and the AI decides whether the post shows it.

An asleep author (section 6.2) does not post in the background. `_triggerBackgroundPost` and `_triggerBackgroundComment` skip an asleep author and pick again. A post that the player asks for by hand still goes ahead.

### 6.4 Who texts first

`pickBackgroundMessengerTarget` picks which contact sends the player a message on a background roll. Hook E changes the pick in two ways:

1. A contact with `asleep: true` drops out of the pick. Group threads stay in the pick.
2. A contact with `social` at `want` or above counts twice in the pick, and three times at `need` or above.

The background message prompt for that contact gets the same needs line as section 6.1. A lonely character then tends to open with an invitation or a question.

### 6.5 Context bundle for external apps

`getRoleplayContextBundle` gets a new flag, `includeNeeds` (default `true`), and a new field:

```
needsByContactId: {
  [contactId]: {
    needs: { hunger, social, tiredness, intimacy?, arousal? },
    levels: { ... },
    top, asleep,
    line                 // the plain-words line from section 6.1, or ""
  }
}
```

Core fills the field the same way as `locationByContactId`: only for participants with a fresh snapshot. The adult keys follow section 5.3.

### 6.6 New RPC method

| Method | Params | Returns |
| --- | --- | --- |
| `getNeeds` | `characterId` or `characterIds` | `{ snapshots: { [characterId]: same shape as 6.5 } }` |

## 7. Settings

Hook E adds a row under **Settings › Apps**: **Needs providers (Hook E)**. The row works like the Hook D row:

- a switch per needs app (`hookEDisabledApps` in prefs, the same shape as `hookDDisabledApps`),
- **Use needs in Messenger replies** (default on, sections 6.1 and 6.2),
- **Use needs in Scrollr posts** (default on, section 6.3),
- **Needs change who texts first** (default on, section 6.4).

All four fields are new optional prefs with defaults. Old prefs need no migration.

## 8. Needr changes (Needr 1.3; 1.2.0 went to the Streamr bridge)

1. Send `naiphone:provider:register` with `capability: "needs_provider"` after `naiphone:core:ready`, or after `host:ready` when the host reports `extHooksVersion` 1.6 or higher.
2. Answer `naiphone:needs:query` from Core, as for Mapr.
3. No other change. The phase 1 messages already carry every field that Core needs.

## 9. Release work

Main script:

1. Add the register branch, the two listeners, the cache, `resolveEffectiveNeeds`, and sections 6.1 to 6.6.
2. Add the settings row (section 7).
3. Set `EXT_HOOKS_VERSION` to `1.6`, add `needs_provider` to both `capabilities` lists, and bump the host API to `1.5`.
4. Bump `SCRIPT_VERSION`, the header `version:` and `updatedAt:`, and add a `NEW in x.y.z` entry at the top of `updateNote`.
5. Run `npm run check`.

Docs and logs:

1. Add a **Hook E: Needs bus (`needs_provider`)** part to `docs/external-apps.md`, add `getNeeds` and `includeNeeds` to the host methods table, and update the version numbers at the top.
2. `CHANGELOG.md`: a player-facing entry, for example "Characters' hunger, loneliness and tiredness from a needs app now show in their texts".
3. `DEV_CHANGELOG.md`: the hook, the cache key, the prefs fields and the RPC method.

Size: the change should add about 6 to 9 KB. The release check prints the bytes left. When the budget is tight, drop section 6.4 first, because it is the least important part.

## 10. Decisions

1. Needs go into Scrollr posts and comments (section 6.3).
2. The player sees the needs only in the needs app. Elsewhere, the player learns about a need only from what a character says (section 1.1).
3. `intimacy` and `arousal` enter the context with every character, partner or not, within the adult gate (section 6.1).

## 11. Open questions

1. Should Core send a command back to the needs app when a text says that a character ate or went to bed? Phase 1 already reads chat lines from `naiphone:narrative:passage`, so draft 1 says no.
