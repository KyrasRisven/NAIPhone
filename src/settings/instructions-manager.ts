// ── Settings: Instructions Manager ──────────────────────────────────────────

function countInstructionDisplayLines(text: string, modelFieldCount: number): number {
    const t = text || "";
    const fields = Math.max(1, modelFieldCount);
    const charsPerLine = 120 / fields;
    const charLines = Math.max(1, Math.ceil(t.length / charsPerLine));
    const newlineLines = (t.match(/\n/g) || []).length + 1;
    return Math.min(6, Math.max(charLines, newlineLines));
}

function instructionFieldHeightPx(lines: number): number {
    const n = Math.max(1, Math.min(6, lines));
    return 34 + 18 * (n - 1);
}

function instructionFieldPartId(modelCode: string, instructionKey: string): string {
    return `instr-field-${modelCode}__${instructionKey}`;
}

function instructionDefaultPartId(modelCode: string, instructionKey: string): string {
    return `instr-default-${modelCode}__${instructionKey}`;
}

function instructionCategoryEmojiPrefix(filterTags: string[]): string {
    const emojis = getAllInstructionCategoryFilters()
        .filter(f => (filterTags || []).includes(f.id))
        .map(f => f.emoji);
    return emojis.length ? `${emojis.join("")} ` : "";
}

function buildInstructionDefaultHiddenPart(modelCode: string, instructionKey: string, defaultText: string): UIPart {
    return api.v1.ui.part.box({
        id: instructionDefaultPartId(modelCode, instructionKey),
        style: { fontSize: "0", lineHeight: "0", height: "0", overflow: "hidden", margin: "0", padding: "0", border: "none" },
        content: [
            api.v1.ui.part.text({
                text: defaultText,
                style: { fontSize: "0" }
            })
        ]
    });
}

async function openInstructionsManagerModal(): Promise<void> {
    await ensureLlmInstructions();
    let prefs = await getPrefs();
    const currentModelCode = mapModelDisplayNameToCode(prefs.modelName || "GLM 4.6") || "glm-4-6";
    prefs = normalizeLlmInstructionFiltersPrefs(prefs, currentModelCode);
    let filterCategory = prefs.llm_instructions_filter_category || "global";
    let filterModels = normalizeLlmInstructionFilterModels(prefs.llm_instructions_filter_models, currentModelCode);

    if (
        filterCategory !== prefs.llm_instructions_filter_category ||
        JSON.stringify(filterModels) !== JSON.stringify(prefs.llm_instructions_filter_models || [])
    ) {
        await savePrefs({ ...prefs, llm_instructions_filter_category: filterCategory, llm_instructions_filter_models: filterModels });
        prefs = await getPrefs();
        filterCategory = prefs.llm_instructions_filter_category || "global";
        filterModels = normalizeLlmInstructionFilterModels(prefs.llm_instructions_filter_models, currentModelCode);
    }

    let modalHandle: any = null;

    async function reopen(): Promise<void> {
        prefs = await getPrefs();
        filterCategory = prefs.llm_instructions_filter_category || "global";
        filterModels = normalizeLlmInstructionFilterModels(prefs.llm_instructions_filter_models, currentModelCode);
        if (modalHandle) modalHandle.close();
        modalHandle = await navModalOpen({
            title: "Instructions Manager",
            size: "large",
            content: buildContent()
        });
    }

    const selectCategoryFilter = async (id: string) => {
        if (!isInstructionCategoryFilter(id) || filterCategory === id) return;
        filterCategory = id;
        await savePrefs({ ...(await getPrefs()), llm_instructions_filter_category: filterCategory });
        await reopen();
    };

    const toggleModelFilter = async (modelCode: string) => {
        if (!isInstructionModelCode(modelCode)) return;
        const has = filterModels.includes(modelCode);
        if (has && filterModels.length <= 1) return;
        filterModels = has ? filterModels.filter(m => m !== modelCode) : [...filterModels, modelCode];
        filterModels = normalizeLlmInstructionFilterModels(filterModels, currentModelCode);
        await savePrefs({ ...(await getPrefs()), llm_instructions_filter_models: filterModels });
        await reopen();
    };

    const categoryToggleBtn = (id: string, emoji: string) => {
        const on = filterCategory === id;
        return api.v1.ui.part.button({
            text: emoji,
            style: {
                width: "34px",
                height: "34px",
                minWidth: "34px",
                minHeight: "34px",
                padding: "0",
                margin: "0",
                fontSize: "1.1em",
                lineHeight: "1",
                textAlign: "center",
                justifyContent: "center",
                display: "flex",
                alignItems: "center",
                borderRadius: "6px",
                border: on ? "2px solid #93c5fd" : "1px solid rgba(255,255,255,0.2)",
                background: on ? "rgba(59,130,246,0.25)" : "transparent",
                opacity: on ? "1" : "0.45"
            },
            callback: async () => { await selectCategoryFilter(id); }
        });
    };

    const modelToggleBtn = (modelCode: string, label: string, color: string) => {
        const on = filterModels.includes(modelCode);
        return api.v1.ui.part.button({
            text: label,
            style: {
                width: "auto",
                minWidth: "0",
                height: "auto",
                minHeight: "28px",
                padding: "4px 10px",
                margin: "0",
                fontSize: "0.78em",
                fontWeight: "bold",
                flexShrink: "0",
                textAlign: "center",
                justifyContent: "center",
                display: "flex",
                alignItems: "center",
                borderRadius: "6px",
                border: on ? `2px solid ${color}` : "1px solid rgba(255,255,255,0.2)",
                background: on ? `${color}33` : "transparent",
                opacity: on ? "1" : "0.45",
                color: on ? color : "inherit"
            },
            callback: async () => { await toggleModelFilter(modelCode); }
        });
    };

    const buildInstructionBlocks = (): UIPart[] => {
        const store = prefs.llm_instructions || buildDefaultLlmInstructionsStore();
        const models = filterModels;
        const blocks: UIPart[] = [];

        for (const key of Object.keys(getCombinedLlmInstructionCatalog())) {
            const sample = store[models[0] || "glm-4-6"]?.[key] || store["glm-4-6"]?.[key];
            if (!sample) continue;
            if (!sample.filter.includes(filterCategory)) continue;

            const resetBtns: UIPart[] = models.length <= 1
                ? [api.v1.ui.part.button({
                    text: "Reset",
                    style: { padding: "2px 8px", height: "24px", minHeight: "24px", fontSize: "0.78em", margin: "0" },
                    callback: async () => {
                        await resetLlmInstructionUser(models[0], key);
                        prefs = await getPrefs();
                        await reopen();
                    }
                })]
                : models.map(mc => api.v1.ui.part.button({
                    text: `Reset ${mapModelCodeToDisplayName(mc)}`,
                    style: { padding: "2px 6px", height: "24px", minHeight: "24px", fontSize: "0.72em", margin: "0" },
                    callback: async () => {
                        await resetLlmInstructionUser(mc, key);
                        prefs = await getPrefs();
                        await reopen();
                    }
                }));

            const modelValues = models.map(mc => {
                const entry = store[mc]?.[key] || store["glm-4-6"]?.[key];
                const defText = entry?.default || "";
                const userText = (entry?.user || "").trim();
                return userText || defText;
            });
            const displayLines = modelValues.reduce(
                (max, v) => Math.max(max, countInstructionDisplayLines(v, models.length)),
                1
            );
            const fieldHeightPx = instructionFieldHeightPx(displayLines);
            const fieldHeightStyle = `${fieldHeightPx}px`;
            const fieldMinHeightStyle = `${instructionFieldHeightPx(1)}px`;

            const fieldParts: UIPart[] = models.map((mc, idx) => {
                const entry = store[mc]?.[key] || store["glm-4-6"]?.[key];
                const defText = entry?.default || "";
                const value = modelValues[idx] || "";
                const borderColor = getModelColor(prefs, mc);
                const fieldStyle: Record<string, string> = {
                    width: "100%",
                    minWidth: "0",
                    height: fieldHeightStyle,
                    minHeight: fieldMinHeightStyle,
                    resize: "vertical",
                    margin: "0",
                    padding: "6px 8px",
                    border: `2px solid ${borderColor}`,
                    borderRadius: "6px",
                    fontFamily: "monospace",
                    fontSize: "0.82em",
                    lineHeight: "1.35",
                    overflow: "auto",
                    boxSizing: "border-box"
                };
                return api.v1.ui.part.column({
                    style: { flex: "1", minWidth: "0", margin: "0", padding: "0", gap: "0" },
                    content: [
                        buildInstructionDefaultHiddenPart(mc, key, defText),
                        api.v1.ui.part.multilineTextInput({
                            id: instructionFieldPartId(mc, key),
                            initialValue: value,
                            onChange: async (v: string) => {
                                await setLlmInstructionUser(mc, key, v);
                            },
                            style: fieldStyle
                        })
                    ]
                });
            });

            const labelText = `${instructionCategoryEmojiPrefix(sample.filter)}${sample.description || key}`;
            const _instrLabelEllipsisStyle: Record<string, string> = {
                fontSize: "0.88em",
                fontWeight: "bold",
                margin: "0",
                flex: "1 1 0",
                minWidth: "0",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
            };

            blocks.push(
                api.v1.ui.part.row({
                    style: { alignItems: "center", justifyContent: "flex-start", gap: "8px", margin: "12px 0 4px", width: "100%", minWidth: "0" },
                    content: [
                        api.v1.ui.part.row({
                            style: { alignItems: "center", gap: "8px", flex: "1 1 0", minWidth: "0", margin: "0", overflow: "hidden" },
                            content: [
                                api.v1.ui.part.text({
                                    text: labelText,
                                    style: _instrLabelEllipsisStyle
                                }),
                                api.v1.ui.part.button({
                                    text: key,
                                    iconId: "copy",
                                    style: {
                                        height: "20px",
                                        minHeight: "20px",
                                        width: "auto",
                                        padding: "0 8px",
                                        margin: "0",
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        flexShrink: "0",
                                        background: "rgba(255, 255, 255, 0.1)",
                                        border: "1px solid rgba(255, 255, 255, 0.5)",
                                        borderRadius: "4px",
                                        boxSizing: "border-box",
                                        fontFamily: "monospace",
                                        fontSize: "0.72em",
                                        lineHeight: "1",
                                        whiteSpace: "nowrap",
                                        color: "rgba(255, 255, 255, 0.5)",
                                        fontWeight: "normal",
                                        gap: "4px"
                                    },
                                    callback: async () => { await copyToClipboard(key, "Copied to clipboard.", "Copy failed."); }
                                })
                            ]
                        }),
                        api.v1.ui.part.row({ style: { gap: "4px", flexShrink: "0", margin: "0" }, content: resetBtns })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { gap: "8px", margin: "0", padding: "0", border: "none", background: "transparent" },
                    content: fieldParts
                })
            );
        }

        if (blocks.length === 0) {
            blocks.push(api.v1.ui.part.text({
                text: "No instructions match the active filters.",
                style: { opacity: 0.7, fontSize: "0.9em", margin: "16px 0", textAlign: "center" }
            }));
        }
        return blocks;
    };

    const buildContent = (): UIPart[] => [
        api.v1.ui.part.row({
            style: { justifyContent: "space-between", alignItems: "center", gap: "8px", margin: "0 0 8px", width: "100%", minWidth: "0", flexWrap: "nowrap" },
            content: [
                api.v1.ui.part.text({
                    text: "Do not remove ${VAR} looking strings unless you know what you're doing",
                    style: {
                        flex: "1 1 0",
                        minWidth: "0",
                        margin: "0",
                        fontSize: "0.78em",
                        color: "rgba(255, 255, 255, 0.5)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap"
                    }
                }),
                api.v1.ui.part.row({
                    style: { justifyContent: "flex-end", alignItems: "center", gap: "6px", flexShrink: "0", margin: "0", flexWrap: "wrap" },
                    content: [
                        ...getAllInstructionCategoryFilters().map(f => categoryToggleBtn(f.id, f.emoji)),
                        api.v1.ui.part.text({ text: "|", style: { margin: "0 2px", opacity: 0.35 } }),
                        modelToggleBtn("glm-4-6", "GLM 4.6", getModelColor(prefs, "GLM 4.6")),
                        modelToggleBtn("xialong-v1", "Xialong", getModelColor(prefs, "Xialong"))
                    ]
                })
            ]
        }),
        // 9.1.11: an empty field does not turn an instruction off (getLlmInstructionText).
        api.v1.ui.part.text({
            text: "An empty field uses the standard text.",
            style: { margin: "0 0 4px", fontSize: "0.78em", color: "rgba(255, 255, 255, 0.5)" }
        }),
        ...buildInstructionBlocks()
    ];

    modalHandle = await navModalOpen({
        title: "Instructions Manager",
        size: "large",
        content: buildContent()
    });
}

