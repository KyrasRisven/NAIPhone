// ── Contacts: flags & activity rates ────────────────────────────────────────
async function openContactBooleanFlagModal(opts: {
    title: string;
    subtitle: string;
    field: "contactVisible" | "scrollrActivity" | "lustronActivity" | "messengerInboxActivity";
    includeGroups?: boolean;
    keepTrueExplicit?: boolean;
    allOnLabel: string;
    allOffLabel: string;
    onDone?: () => void | Promise<void>;
}): Promise<void> {
    const state = await getChatState();
    const filterableContacts = state.contacts.filter(c =>
        (opts.includeGroups ? true : (!c.isGroup && c.lorebookId !== PROTAGONIST_ID)) &&
        c.lorebookId !== state.currentPersonaId &&
        c.inContacts !== false
    );
    const flagMap = new Map<string, boolean>();
    for (const contact of filterableContacts) {
        flagMap.set(contact.lorebookId, (contact as any)[opts.field] !== false);
    }

    let modalHandle: any = null;
    const bulkBtnStyle = { flexGrow: 1, fontSize: "0.85em", height: "24px", padding: "0 8px", margin: "0", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" };
    const renderContent = (): UIPart[] => [
        api.v1.ui.part.text({ text: opts.subtitle, style: { fontSize: "0.9em", marginBottom: "8px", color: "#ffffff" } }),
        api.v1.ui.part.column({
            style: { gap: "2px", padding: "4px", border: "1px solid var(--color-border)", maxHeight: "300px", overflowY: "auto" },
            content: filterableContacts.map(contact => api.v1.ui.part.box({
                style: { background: "transparent", margin: "0", border: "none" },
                content: [
                    api.v1.ui.part.checkboxInput({
                        id: `acct-cb-${_acctGen}-${contact.lorebookId}`,
                        label: contact.displayName,
                        initialValue: flagMap.get(contact.lorebookId) ?? true,
                        onChange: (val) => flagMap.set(contact.lorebookId, val),
                        style: { margin: "0", border: "none", background: "transparent", height: "20px", minHeight: "20px" }
                    })
                ]
            }))
        }),
        api.v1.ui.part.row({
            style: { gap: "6px", marginTop: "12px", justifyContent: "space-between" },
            content: [
                api.v1.ui.part.button({
                    text: opts.allOnLabel,
                    style: bulkBtnStyle,
                    callback: () => {
                        for (const id of flagMap.keys()) flagMap.set(id, true);
                        _acctGen++; if (modalHandle) modalHandle.update({ content: renderContent() });
                    }
                }),
                api.v1.ui.part.button({
                    text: opts.allOffLabel,
                    style: bulkBtnStyle,
                    callback: () => {
                        for (const id of flagMap.keys()) flagMap.set(id, false);
                        _acctGen++; if (modalHandle) modalHandle.update({ content: renderContent() });
                    }
                })
            ]
        }),
        api.v1.ui.part.row({
            style: { marginTop: "6px" },
            content: [
                api.v1.ui.part.button({
                    text: "Apply",
                    style: { flexGrow: 1, fontSize: "0.85em", height: "28px", padding: "0 8px", margin: "0", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                    callback: async () => {
                        for (const contact of filterableContacts) {
                            const on = flagMap.get(contact.lorebookId) ?? true;
                            if (on && !opts.keepTrueExplicit) delete (contact as any)[opts.field];
                            else (contact as any)[opts.field] = on;
                        }
                        await saveContactFlagFresh(filterableContacts, opts.field);
                        if (modalHandle) modalHandle.close();
                        if (opts.onDone) await opts.onDone();
                    }
                })
            ]
        })
    ];

    modalHandle = await navModalOpen({ title: opts.title, size: "small", content: renderContent() });
}

async function openVisibilityModal() {
    await openContactBooleanFlagModal({
        title: "Visibility Settings",
        subtitle: "Select which chats shall be displayed in contacts list",
        field: "contactVisible",
        includeGroups: true,
        keepTrueExplicit: true,
        allOnLabel: "Show All Chats",
        allOffLabel: "Hide All Chats",
        onDone: () => renderChatWindow(null)
    });
}

const ACTIVITY_RATE_STEPS: readonly number[] = [25, 50, 100, 200, 400];

function normalizeActivityRate(raw: unknown): number {
    const n = typeof raw === "number" && Number.isFinite(raw) ? Math.trunc(raw) : 100;
    return (ACTIVITY_RATE_STEPS as readonly number[]).includes(n) ? n : 100;
}

function stepActivityRate(current: unknown, delta: number): number {
    const norm = normalizeActivityRate(current);
    const idx = (ACTIVITY_RATE_STEPS as readonly number[]).indexOf(norm);
    const nextIdx = Math.max(0, Math.min(ACTIVITY_RATE_STEPS.length - 1, idx + delta));
    return ACTIVITY_RATE_STEPS[nextIdx];
}

function activityRateLabelColor(rate: number): string {
    if (rate === 25) return "#ef4444";
    if (rate === 50) return "#f97316";
    if (rate === 200) return "#22c55e";
    if (rate === 400) return "#38bdf8";
    return "#ffffff";
}

function buildBackgroundActivityRateControls(opts: {
    rate: number;
    onRateChange: (next: number) => void | Promise<void>;
    rateFirst?: "minus" | "plus";
}): UIPart[] {
    const iconBtnStyle = {
        width: "20px",
        minWidth: "20px",
        height: "20px",
        padding: "0",
        margin: "0",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center"
    } as const;
    const minusBtn = api.v1.ui.part.button({
        iconId: "minus",
        text: "",
        style: iconBtnStyle,
        callback: async () => { await opts.onRateChange(stepActivityRate(opts.rate, -1)); }
    });
    const plusBtn = api.v1.ui.part.button({
        iconId: "plus",
        text: "",
        style: iconBtnStyle,
        callback: async () => { await opts.onRateChange(stepActivityRate(opts.rate, 1)); }
    });
    const label = api.v1.ui.part.text({
        text: `${opts.rate}%`,
        style: {
            width: "32px",
            minWidth: "32px",
            margin: "0",
            padding: "0",
            textAlign: "center",
            fontSize: "0.85em",
            color: activityRateLabelColor(opts.rate)
        }
    });
    return opts.rateFirst === "minus"
        ? [minusBtn, label, plusBtn]
        : [plusBtn, label, minusBtn];
}

