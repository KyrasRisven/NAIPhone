# Recallr Live Test Checklist (NovelAI)

1. Import `dist/NAIPhone.naiscript` (with Hook F) and `apps/recallr/NAIPhone-ExtApp-Recallr.naiscript` into the same story.
2. Confirm the **🧠 Recallr** icon appears on the NAIPhone home screen and registers as `memory_provider`.
3. Open Recallr › People — verify existing contacts appear under the active persona with no errors.
4. Change a contact's relationship label in NAIPhone's Relationships menu — confirm Recallr records a `milestone` moment and updates the bond stage.
5. Trigger HackMe caught-snooping (or emit `naiphone:memory:add`) — confirm the conflict memory appears on the contact's Recallr page and in chat context.
6. Test adding a manual moment, pinning it, resolving a promise/conflict, and adding a known fact.
7. Confirm **Settings › Import Old Chat Summaries** detects any `[ ❗ Summary:` messages.
8. Confirm **Lorebook Data** export/import round-trips `<<<RECALLR_DATA>>>` cleanly.
9. Test switching personas — verify memories are strictly isolated per `characterId|personaId`.
10. Test Story Undo — auto-detected moments roll back cleanly while player-added/pinned/app memories persist.
