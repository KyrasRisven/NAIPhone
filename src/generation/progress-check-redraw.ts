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

// 9.1.11: generations with no flag of their own: the Bloomr profiles, the Scrollr inbox
// message, the Scrollr background posts. A screen that asked during one of them can show
// its buttons as off, so the end draws it again.
let _otherGenerations = 0;
let _otherGenerationsAsked = false;
async function asOtherGeneration<T>(job: () => Promise<T>): Promise<T> {
    _otherGenerations++;
    try { return await job(); }
    finally {
        _otherGenerations--;
        if (_otherGenerations === 0 && _otherGenerationsAsked) {
            _otherGenerationsAsked = false;
            try { await refreshUiAfterGenerationEnded(); } catch (e) { api.v1.error("[Phone] redraw after a generation failed:", e); }
        }
    }
}

function anyGenerationInProgress(): boolean {
    if (_otherGenerations > 0) { _otherGenerationsAsked = true; return true; }
    return (
        isGeneratingChat ||
        isSummarizingChat ||
        isGeneratingSceneShot ||
        _isSkippingTime ||
        _isGeneratingScrollrPost ||
        _isGeneratingScrollrComment ||
        _isClickrShopBusy ||
        _isPlixBusy ||
        _isLustronBusy
    );
}

// 9.1.11: the end of a long job (a reply, a swipe, a summary, a time skip). Draws the
// chat only when the player still looks at it, so the phone does not jump back to the
// chat and does not open again after the player closed it.
async function redrawChatIfOpen(contactId: string): Promise<void> {
    if (_currentScreen === contactId && currentWindowId === "chat-sim-main-window") await renderChatWindow(contactId, false);
}

// Refreshes the visible phone UI after generation ends (re-enables chat footer buttons, etc.).
// 9.1.11: a closed phone stays closed.
async function refreshUiAfterGenerationEnded(): Promise<void> {
    await rerenderCurrentPhoneScreen();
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

