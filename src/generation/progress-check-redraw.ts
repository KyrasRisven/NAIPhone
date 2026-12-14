// ── Generation: progress check & redraw ─────────────────────────────────────
// 9.1.5: background generations (the outfit extractor, app budgetGenerate
// calls) run one at a time. NovelAI refuses a second generation while one is
// running, and Mapr's story-move call starts at the same moment as the
// outfit scan after a story generation.
let _sideGenerationChain: Promise<any> = Promise.resolve();
function runSideGeneration<T>(fn: () => Promise<T>): Promise<T> {
    const p = _sideGenerationChain.then(fn, fn);
    _sideGenerationChain = p.catch(() => { });
    return p;
}

function anyGenerationInProgress(): boolean {
    return (
        isGeneratingChat ||
        isSummarizingChat ||
        isGeneratingSceneShot ||
        _isGeneratingScrollrPost ||
        _isGeneratingScrollrComment ||
        _isClickrShopBusy ||
        _isLustronBusy
    );
}

async function rerenderOpenChatIfAny(): Promise<void> {
    const screenId = _currentScreen;
    if (!screenId) return;
    const state = await getChatState();
    if (state.contacts.some(c => c.lorebookId === screenId)) {
        await renderChatWindow(screenId, false);
    }
}

// Refreshes the visible phone UI after generation ends (re-enables chat footer buttons, etc.).
async function refreshUiAfterGenerationEnded(): Promise<void> {
    if (currentWindowId === "chat-sim-main-window") {
        await rerenderCurrentPhoneScreen();
        return;
    }
    await rerenderOpenChatIfAny();
}

async function rerenderCurrentPhoneScreen(): Promise<void> {
    if (currentWindowId !== "chat-sim-main-window") return;
    const screenId = _currentScreen;
    if (!screenId) return;

    const state = await getChatState();
    if (state.contacts.some(c => c.lorebookId === screenId)) {
        await renderChatWindow(screenId, false);
        return;
    }

    if (screenId === "camera") {
        await renderPhoneCamera();
        return;
    }

    if (screenId === "contacts") {
        await renderChatWindow(null, false);
        return;
    }
    if (screenId === "home") {
        await renderPhoneHome();
        return;
    }
    if (screenId === "scrollr") {
        await renderScrollrWindow();
        return;
    }
    if (screenId === "lustron") {
        await renderLustronWindow();
        return;
    }
    if (screenId === "clickr") {
        await renderPhoneClickr();
        return;
    }
    if (screenId === "bloomr") {
        await renderPhoneBloomr();
        return;
    }
    if (screenId === "bloomr_browse") {
        // 8.71.0: stay on the profile being looked at, without counting another view.
        await (_bloomrActiveBrowseId ? renderBloomrProfileView(_bloomrActiveBrowseId, false) : renderPhoneBloomr());
        return;
    }
    if (screenId === "gallery") {
        await renderPhoneGallery();
        return;
    }
    if (screenId === "weather") {
        await renderPhoneWeather();
        return;
    }
    if (screenId.startsWith("ext:")) {
        await rerenderExternalPhoneApp(screenId.slice(4));
    }
}

