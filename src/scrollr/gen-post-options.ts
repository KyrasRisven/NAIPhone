// ── Scrollr: gen-post options ───────────────────────────────────────────────

// Shows a modal to pick post author and generation options before calling
// generateScrollrPost(). Re-opens itself when the author selection changes so
// the active-state highlight updates without closing the modal.
async function openScrollrGenPostModal(
    preservedAuthorId: string | null = null,
    preservedForceImage: boolean     = false
): Promise<void> {
    const chatState = await getChatState();
    const available = chatState.contacts.filter(c => !c.isGroup && c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== chatState.currentPersonaId && c.inContacts !== false);

    let selectedId    = preservedAuthorId;
    let forceImage    = preservedForceImage;
    let modalHandle: any = null;

    const buildContent = () => {
        const authorBtns: UIPart[] = [
            api.v1.ui.part.button({
                iconId: "users",
                text: `Anyone${selectedId === null ? " ✓" : ""}`,
                style: {
                    marginTop: "2px", marginBottom: "2px", padding: "2px 6px",
                    height: "24px", textAlign: "left",
                    backgroundColor: selectedId === null ? "#007acc" : "transparent",
                    border: selectedId === null ? "1px solid #005999" : "1px solid var(--color-border, #444)"
                },
                callback: async () => { if (modalHandle) modalHandle.close(); await openScrollrGenPostModal(null, forceImage); }
            }),
            ...available.map(c => api.v1.ui.part.button({
                iconId: "user",
                text: `${c.displayName}${selectedId === c.lorebookId ? " ✓" : ""}`,
                style: {
                    marginTop: "2px", marginBottom: "2px", padding: "2px 6px",
                    height: "24px", textAlign: "left",
                    backgroundColor: selectedId === c.lorebookId ? "#007acc" : "transparent",
                    border: selectedId === c.lorebookId ? "1px solid #005999" : "1px solid var(--color-border, #444)"
                },
                callback: async () => { if (modalHandle) modalHandle.close(); await openScrollrGenPostModal(c.lorebookId, forceImage); }
            }))
        ];

        return [
            api.v1.ui.part.text({ text: "User Filter", style: { marginBottom: "5px", fontWeight: "bold" } }),
            api.v1.ui.part.column({ style: { maxHeight: "220px", overflowY: "auto", border: "1px solid #333", padding: "5px", borderRadius: "6px", marginBottom: "15px" }, content: authorBtns }),
            api.v1.ui.part.checkboxInput({
                label: "Contains Media",
                initialValue: forceImage,
                onChange: (val) => { forceImage = !!val; }
            }),
            api.v1.ui.part.button({
                text: "✨ Search",
                style: { marginTop: "20px", padding: "10px", fontWeight: "bold", background: "rgba(100,150,255,0.2)", border: "1px solid #4da8da", color: "#4da8da" },
                callback: async () => { modalHandle?.close(); await generateScrollrPost(selectedId, forceImage); }
            })
        ];
    };

    modalHandle = await navModalOpen({ title: "Search Posts", size: "small", content: buildContent() });
}

