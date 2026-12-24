// ── Contacts: relationships storage ─────────────────────────────────────────

type Relationship = {
    from: string;    // lorebookId of the "from" contact
    to: string;      // lorebookId of the "to" contact
    value: string;   // relationship status text (e.g., "FRIEND", "LOVER", custom text)
};

type RelationshipsStorage = {
    relationships: Relationship[];
};

const STORAGE_KEY_RELATIONSHIPS = "relationships";

async function getRelationships(): Promise<Relationship[]> {
    const stored = await guardedStoryStorageGet(STORAGE_KEY_RELATIONSHIPS) as RelationshipsStorage | null;
    if (!stored || !Array.isArray(stored.relationships)) return [];
    return stored.relationships;
}

async function saveRelationships(relationships: Relationship[]): Promise<void> {
    await guardedStoryStorageSet(STORAGE_KEY_RELATIONSHIPS, { relationships });
}

function findRelationship(from: string, to: string, relationships: Relationship[]): Relationship | undefined {
    return relationships.find(r => r.from === from && r.to === to);
}

function collectRelationshipContextParticipantIds(
    state: ChatStorage,
    contact: ChatContact,
    contactId: string,
    currentPersonaId: string,
    explicitLorebookAwareness: string[],
    explicitChatAwareness: string[]
): string[] {
    const ids = new Set<string>();
    if (currentPersonaId) ids.add(currentPersonaId);
    if (contact.isGroup) {
        for (const id of (contact.memberIds || [])) if (id) ids.add(id);
    } else if (contactId) {
        ids.add(contactId);
    }
    for (const id of explicitLorebookAwareness) if (id) ids.add(id);
    for (const awareThreadId of explicitChatAwareness) {
        const awareGroup = getGroupContactForThread(awareThreadId, state);
        if (awareGroup) {
            for (const id of (awareGroup.memberIds || [])) if (id) ids.add(id);
        } else {
            const pair = resolveDmThreadParticipantIds(awareThreadId, state);
            if (pair) {
                ids.add(pair[0]);
                ids.add(pair[1]);
            }
        }
    }
    return Array.from(ids).filter(id => id && id !== SYSTEM_ID && !isDeletedContact(state, id));
}

// prose (9.1.12): one [ Relationships: ... ] block of short sentences, for the chat prompt. The
// RPC for apps and the other prompts keep one line for each pair.
async function buildRelationshipContextLines(
    participantIds: string[],
    relationships: Relationship[],
    prose = false
): Promise<string[]> {
    const ids: string[] = [];
    {
        // 9.1.11: an id with no contact and no lorebook entry has no name, only "Unknown".
        const st = await getChatState();
        for (const id of Array.from(new Set(participantIds.filter(id => id && id !== SYSTEM_ID)))) {
            if (st.contacts.some(c => c.lorebookId === id) || !(await isGoneCharacter(st, id))) ids.push(id);
        }
    }
    if (ids.length < 2) return [];

    const nameById = new Map<string, string>();
    for (const id of ids) {
        nameById.set(id, await resolveContextName(id));
    }

    const lines: string[] = [];
    const pairSeen = new Set<string>();
    for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
            const a = ids[i];
            const b = ids[j];
            const pairKey = [a, b].sort().join("|");
            if (pairSeen.has(pairKey)) continue;
            if (isPairCoveredByMemoryProvider(a, b)) continue;

            const relAB = findRelationship(a, b, relationships);
            const relBA = findRelationship(b, a, relationships);
            const valAB = (relAB?.value || "").trim();
            const valBA = (relBA?.value || "").trim();
            if (!valAB && !valBA) continue;

            const aName = nameById.get(a) || a;
            const bName = nameById.get(b) || b;
            if (prose) {
                if (valAB && valBA && valAB.toLowerCase() === valBA.toLowerCase()) lines.push(`${aName} and ${bName}: ${valAB} (both ways).`);
                else {
                    if (valAB) lines.push(`${aName} sees ${bName} as ${valAB}.`);
                    if (valBA) lines.push(`${bName} sees ${aName} as ${valBA}.`);
                }
            } else if (valAB && valBA && valAB.toLowerCase() === valBA.toLowerCase()) {
                lines.push(`[ ${aName} has the following relation to ${bName}: ${valAB} ]`);
            } else {
                if (valAB) lines.push(`[ ${aName} has the following relation to ${bName}: ${valAB} ]`);
                if (valBA) lines.push(`[ ${bName} has the following relation to ${aName}: ${valBA} ]`);
            }
            pairSeen.add(pairKey);
        }
    }
    if (prose && lines.length) return [`[ Relationships: ${lines.join(" ")} ]`];
    return lines;
}

async function updateRelationship(from: string, to: string, value: string | null): Promise<void> {
    const relationships = await getRelationships();
    if (value) {
        // Add or update relationship
        const existing = findRelationship(from, to, relationships);
        if (existing) {
            existing.value = value;
        } else {
            relationships.push({ from, to, value });
        }
    } else {
        // Remove relationship
        const index = relationships.findIndex(r => r.from === from && r.to === to);
        if (index !== -1) {
            relationships.splice(index, 1);
        }
    }
    await saveRelationships(relationships);
    void broadcastMemoryBaseChanged(from, to, value);
}

