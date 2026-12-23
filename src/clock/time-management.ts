// ============================================================================
// Clock: time management
// ============================================================================

type VirtualClock = {
    hour: number;
    minute: number;
    enabled: boolean;
    /** 9.1.5: midnights the phone clock has passed; the day key when the date is not tracked */
    dayIndex?: number;
    /** 9.1.11: New Years passed while the date is tracked, so the time that apps get does not go back on January 1 */
    year?: number;
};

// Formats a VirtualClock as "HH:MM" string.
function formatClockTime(clock: VirtualClock): string {
    const h = clock.hour.toString().padStart(2, '0');
    const m = clock.minute.toString().padStart(2, '0');
    return `${h}:${m}`;
}

// Returns the clock face emoji matching the given hour (0-23) and minute.
// 24 emoji cover every hour and half-hour:
//   index 0 = 🕛 (12:00)  index 1 = 🕧 (12:30)
//   index 2 = 🕐 (1:00)   index 3 = 🕜 (1:30) … index 23 = 🕦 (11:30)
// If virtualClock is disabled, returns the static ⏰ emoji.
// Returns the analog clock-face emoji (🕐…🕦) closest to the given hour and minute.
function clockEmoji(hour: number, minute: number): string {
    const CLOCK_FACES = [
        "🕛","🕧",  // 12:00, 12:30
        "🕐","🕜",  // 1:00,  1:30
        "🕑","🕝",  // 2:00,  2:30
        "🕒","🕞",  // 3:00,  3:30
        "🕓","🕟",  // 4:00,  4:30
        "🕔","🕠",  // 5:00,  5:30
        "🕕","🕡",  // 6:00,  6:30
        "🕖","🕢",  // 7:00,  7:30
        "🕗","🕣",  // 8:00,  8:30
        "🕘","🕤",  // 9:00,  9:30
        "🕙","🕥",  // 10:00, 10:30
        "🕚","🕦",  // 11:00, 11:30
    ];
    const h12 = hour % 12; // 0=12, 1=1 … 11=11
    const half = minute >= 30 ? 1 : 0;
    return CLOCK_FACES[h12 * 2 + half];
}


// 9.1.5: a clock that is SET (not advanced by minutes) does not say whether it
// went forward past midnight or back. Moving it backwards is rare, so: from
// 6 pm or later to before noon means a midnight was passed. Crossing 4 am from
// before 4 am needs no rule: phoneDayKey() already counts hours before 4 am
// as the previous day, so that move lands on the new day by itself.
function inferClockDayDelta(prevHour: number, nextHour: number): number {
    return prevHour >= 18 && nextHour < 12 ? 1 : 0;
}

// Sets the clock's time and returns the midnights it inferred (0 or 1).
function setVirtualClockTime(vc: VirtualClock, hour: number, minute: number): number {
    const d = inferClockDayDelta(vc.hour, hour);
    vc.hour = hour;
    vc.minute = minute;
    if (d) vc.dayIndex = (vc.dayIndex || 0) + d;
    return d;
}

// 9.1.11: moves the day count, and the tracked date when it is on. Changes `vc`, and gives back
// the preferences to save (the same object when the date did not change).
function moveClockDays(vc: VirtualClock, prefs: UserPrefs, dayDelta: number): UserPrefs {
    if (!dayDelta) return prefs;
    vc.dayIndex = (vc.dayIndex || 0) + dayDelta;
    return moveTrackedDate(vc, prefs, dayDelta);
}
function moveTrackedDate(vc: VirtualClock, prefs: UserPrefs, dayDelta: number): UserPrefs {
    if (!dayDelta || prefs.enableDate !== true) return prefs;
    const shifted = shiftTrackedDate(prefs.currentMonth ?? 5, prefs.currentDay ?? 9, dayDelta);
    if (shifted.years) vc.year = Math.max(0, (vc.year || 0) + shifted.years);
    return { ...prefs, currentMonth: shifted.month, currentDay: shifted.day };
}

// Moves the tracked date along with the clock (only when date tracking is on).
async function shiftTrackedDateForClock(dayDelta: number): Promise<void> {
    if (!dayDelta) return;
    const prefs = await getPrefs();
    if (prefs.enableDate !== true) return;
    const state = await getChatState();
    const year = state.virtualClock.year || 0;
    const next = moveTrackedDate(state.virtualClock, prefs, dayDelta);
    if ((state.virtualClock.year || 0) !== year) await saveChatState(state);
    await savePrefs(next);
}

// 9.1.11: the most that one call can move the clock: a year. An app could send a number so large
// that the script never came back from it.
const CLOCK_ADVANCE_MAX_MINUTES = 366 * 1440;

// Advances the virtual clock by the given number of minutes, wrapping at 24 h.
// Returns the new formatted time string, or "" if clock is disabled.
async function advanceClock(
    minutes: number,
    reason: "manual_advance" | "auto_activity" | "weather_rollover" = "auto_activity"
): Promise<string> {
    minutes = Number.isFinite(minutes) ? Math.max(-CLOCK_ADVANCE_MAX_MINUTES, Math.min(CLOCK_ADVANCE_MAX_MINUTES, Math.trunc(minutes))) : 0;
    const state = await getChatState();
    if (!state.virtualClock.enabled) return "";
    // 9.1.12: an app stopped time (time-hold.ts). No tick goes out.
    if (_timeHold) return formatClockTime(state.virtualClock);

    const prefsBefore = await getPrefs();
    const prevTimestamp = computeWorldTimestampMinutes(state.virtualClock, prefsBefore);

    const sum = state.virtualClock.hour * 60 + state.virtualClock.minute + minutes;
    const dayDelta = Math.floor(sum / 1440);
    const total = sum - dayDelta * 1440;
    state.virtualClock.hour = Math.floor(total / 60);
    state.virtualClock.minute = total % 60;
    const prefsAfter = moveClockDays(state.virtualClock, prefsBefore, dayDelta);
    if (prefsAfter !== prefsBefore) await savePrefs(prefsAfter);

    await saveChatState(state);
    await emitClockTick(prevTimestamp, computeWorldTimestampMinutes(state.virtualClock, prefsAfter), reason, state.virtualClock, prefsAfter);

    return formatClockTime(state.virtualClock);
}

// Moves the clock back to `displayTime` after messages were removed from the end of a chat.
// 9.1.11: only when the removed message was the newest one on the phone (removedAt = its real
// time) and the step back is short. Before, the clock took the time of the message that was now
// last in that one chat, which could be from days ago.
const CLOCK_ROLLBACK_MAX_MINUTES = 180;
async function rollbackClockToMessage(displayTime: string | undefined, state: ChatStorage, removedAt: number): Promise<void> {
    const vc = state.virtualClock;
    const target = parseDisplayClock(displayTime);
    if (!vc.enabled || !target || !Number.isFinite(removedAt)) return;
    for (const msgs of Object.values(state.threads)) for (const m of (msgs || [])) if (m && (m.timestamp || 0) > removedAt) return;
    const now = vc.hour * 60 + vc.minute, to = target.h * 60 + target.m;
    const back = (now - to + 1440) % 1440;
    if (!back || back > CLOCK_ROLLBACK_MAX_MINUTES) return;
    const prefs = await getPrefs();
    const prevTs = computeWorldTimestampMinutes(vc, prefs);
    vc.hour = target.h;
    vc.minute = target.m;
    const next = moveClockDays(vc, prefs, to > now ? -1 : 0);
    if (next !== prefs) await savePrefs(next);
    await emitClockTick(prevTs, computeWorldTimestampMinutes(vc, next), "sync", vc, next);
}

// 9.1.6: the clock follows undo and redo. The clock lives in story storage,
// which does not follow undo. So each clock change also writes the time to
// history storage, and an undo, redo or retry puts the time of that history
// node back into the clock. History storage keeps one value per story
// generation, so undoing a typed edit alone does not move the clock.
const STORAGE_KEY_CLOCK_HISTORY = "naiphone_clock_history";
let _clockHistoryKey = "";
let _clockHistoryQueue: Promise<void> = Promise.resolve();

function clockHistorySnap(vc: VirtualClock, prefs: UserPrefs) {
    return { h: vc.hour, m: vc.minute, d: vc.dayIndex || 0, y: vc.year || 0, mo: prefs.currentMonth ?? 5, dy: prefs.currentDay ?? 9 };
}

async function recordClockHistory(vc: VirtualClock | null | undefined, prefs: UserPrefs | null | undefined): Promise<void> {
    if (!vc || !prefs) return;
    const snap = clockHistorySnap(vc, prefs);
    const key = JSON.stringify(snap);
    if (key === _clockHistoryKey) return;
    try {
        await guardedHistoryStorageSet(STORAGE_KEY_CLOCK_HISTORY, snap);
        _clockHistoryKey = key;
    } catch { }
}

async function restoreClockFromHistory(): Promise<void> {
    // The cached chat state may hold the messages from before the undo. Saving
    // it would write those messages onto this node, so read the state fresh.
    invalidateChatStateSnap();
    // The history node changed, so the last written time may not be on this node.
    _clockHistoryKey = "";
    let snap: any = null;
    try { snap = await guardedHistoryStorageGet(STORAGE_KEY_CLOCK_HISTORY); } catch { return; }
    if (!snap || typeof snap !== "object" || typeof snap.h !== "number" || typeof snap.m !== "number") return;
    const state = await getChatState();
    const vc = state.virtualClock;
    if (!vc || !vc.enabled) return;
    const prefs = await getPrefs();
    const useDate = prefs.enableDate === true && typeof snap.mo === "number" && typeof snap.dy === "number";
    const nextPrefs = useDate ? { ...prefs, currentMonth: snap.mo, currentDay: snap.dy } : prefs;
    const hour = Math.max(0, Math.min(23, Math.trunc(snap.h)));
    const minute = Math.max(0, Math.min(59, Math.trunc(snap.m)));
    const dayIndex = typeof snap.d === "number" ? Math.trunc(snap.d) : (vc.dayIndex || 0);
    const year = typeof snap.y === "number" ? Math.max(0, Math.trunc(snap.y)) : (vc.year || 0);
    const prevTs = computeWorldTimestampMinutes(vc, prefs);
    // This node already holds this time, so the tick below need not save it again.
    _clockHistoryKey = JSON.stringify(clockHistorySnap({ hour, minute, enabled: true, dayIndex, year }, nextPrefs));
    if (vc.hour === hour && vc.minute === minute && (vc.dayIndex || 0) === dayIndex && (vc.year || 0) === year
        && nextPrefs.currentMonth === prefs.currentMonth && nextPrefs.currentDay === prefs.currentDay) return;
    vc.hour = hour;
    vc.minute = minute;
    vc.dayIndex = dayIndex;
    vc.year = year;
    if (useDate) await savePrefs(nextPrefs);
    await saveChatState(state);
    // A "sync" tick tells the apps the time without a time step, so they do not
    // run the minutes between the two times.
    await emitClockTick(prevTs, computeWorldTimestampMinutes(vc, nextPrefs), "sync", vc, nextPrefs);
}

function onHistoryNavigatedHook(): void {
    _historyMoves++;
    // 9.1.11: story undo/redo/retry changes underlying storage, so drop in-memory snapshots immediately.
    invalidateChatStateSnap();
    invalidatePrefsSnap();
    invalidateAppCacheSnap();
    _clockHistoryQueue = _clockHistoryQueue
        .then(() => restoreClockFromHistory())
        .catch(e => api.v1.error("[Clock] undo sync failed", e))
        .then(() => restoreNarrativeOutfitsFromHistory())
        .catch(e => api.v1.error("[Outfit] undo sync failed", e))
        .then(() => restoreCreditsFromHistory())
        .catch(e => api.v1.error("[Clickr] undo sync failed", e))
        .then(() => replaceLostCameraWidgets())
        .catch(e => api.v1.error("[Camera] undo sync failed", e))
        // 9.1.12: an undo can start or end a voice call.
        .then(() => noteAllChannels())
        .catch(e => api.v1.error("[Calls] undo sync failed", e))
        // 9.1.11: always, not only when the clock moved. An open chat kept the undone messages.
        .then(async () => { try { await rerenderCurrentPhoneScreen(); } catch { } });
}

// Escapes special RegExp characters in a string so it can be used as a literal pattern.
const TIME_NUDGE_COLORS: Record<string, string> = {
    "-6hr": "#ff7070", "-1hr": "#da8080", "-20m": "#e19898", "-5m": "#e9b0b0", "-1m": "#f0c8c8",
    "+1m": "#c8f0c8", "+5m": "#b6e9b6", "+20m": "#a4e2a4", "+1hr": "#92db92", "+6hr": "#72d672"
};

function buildTimeNudgeButton(label: string, delta: number, onAdjust: (deltaMins: number) => Promise<void>): UIPart {
    return api.v1.ui.part.button({
        text: label,
        style: {
            height: "24px", fontSize: "11px", padding: "0 4px", minWidth: 0,
            textAlign: "center", justifyContent: "center", marginTop: "0", marginBottom: "0",
            color: TIME_NUDGE_COLORS[label] || (delta < 0 ? "#ff7070" : "#72d672")
        },
        callback: async () => { await onAdjust(delta); }
    });
}

// Helper function: Get month name by number (1-12)
function getMonthName(month: number): string {
    const months = ["January", "February", "March", "April", "May", "June",
                    "July", "August", "September", "October", "November", "December"];
    return months[Math.max(0, Math.min(11, month - 1))];
}

// Helper function: Get ordinal suffix for day (st, nd, rd, th)
function getOrdinalSuffix(day: number): string {
    if (day >= 11 && day <= 13) return "th";
    const lastDigit = day % 10;
    if (lastDigit === 1) return "st";
    if (lastDigit === 2) return "nd";
    if (lastDigit === 3) return "rd";
    return "th";
}

// Helper function: Get max days in month
function getMaxDaysInMonth(month: number): number {
    // 8.71.0: real month lengths (it used to give February 31 days and January 30).
    const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return days[Math.max(0, Math.min(11, Math.trunc(month) - 1))] || 30;
}

// years (9.1.11) = how many times it passed New Year, below 0 when it went back.
function shiftTrackedDate(month: number, day: number, dayDelta: number): { month: number; day: number; years: number } {
    let nextMonth = Math.max(1, Math.min(12, month));
    let nextDay = Math.max(1, day);
    let delta = dayDelta, years = 0;
    while (delta > 0) {
        const maxDays = getMaxDaysInMonth(nextMonth);
        if (nextDay < maxDays) {
            nextDay += 1;
        } else {
            nextDay = 1;
            if (nextMonth === 12) { nextMonth = 1; years += 1; } else nextMonth += 1;
        }
        delta -= 1;
    }
    while (delta < 0) {
        if (nextDay > 1) {
            nextDay -= 1;
        } else {
            if (nextMonth === 1) { nextMonth = 12; years -= 1; } else nextMonth -= 1;
            nextDay = getMaxDaysInMonth(nextMonth);
        }
        delta += 1;
    }
    return { month: nextMonth, day: nextDay, years };
}

// Opens the virtual clock settings modal (hour/minute inputs + enable toggle).
// Calls refreshCallback on save so the header clock emoji updates immediately.
async function openClockModal(refreshCallback: () => void, contactId?: string) {
    const state = await getChatState();
    let { hour, minute, enabled } = state.virtualClock;
    let tempHour = hour, tempMinute = minute, tempEnabled = enabled;
    // CLOCK_ADVANCE_POOL presets stored as serialised string for comparison
    let tempPool = [...CLOCK_ADVANCE_POOL];
    
    // Load date preferences
    const prefs = await getPrefs();
    let tempEnableDate = prefs.enableDate ?? false;
    let tempCurrentMonth = prefs.currentMonth ?? 5;
    let tempCurrentDay = prefs.currentDay ?? 9;
    // 9.1.11: the buttons know when they pass midnight, so Save adds up their days. Only a typed
    // time needs a guess (from the hour before the typing to the typed hour).
    let nudgeDays = 0, yearDelta = 0, datePicked = false;
    let typedFrom = -1, typedTo = -1;
    const typedDays = () => typedFrom >= 0 ? inferClockDayDelta(typedFrom, typedTo) : 0;
    
    let modalHandle: any = null;

    const POOLS: Record<string, number[]> = {
        off:     [0],
        slowest: [0, 0, 0, 0, 0, 0, 1, 1],
        slow:    [0, 0, 0, 0, 0, 1, 1, 2],
        normal:  [0, 0, 0, 1, 1, 1, 2, 3],
        fast:    [0, 0, 1, 1, 2, 2, 3, 3],
        fastest: [1, 1, 1, 1, 2, 2, 3, 5],
    };
    const POOL_LABELS: Record<string, string> = {
        off: "OFF", slowest: "Slowest", slow: "Slow",
        normal: "Normal", fast: "Fast", fastest: "Fastest"
    };
    const poolKey = (p: number[]) => p.join(',');
    const currentPoolKey = () => poolKey(tempPool);

    const saveAndClose = async () => {
        const stateToSave = await getChatState();
        const _savedPrefs = await getPrefs();
        const _prevClockTs = computeWorldTimestampMinutes(stateToSave.virtualClock, _savedPrefs);
        const _prevVc = stateToSave.virtualClock;
        const _typed = _prevVc.enabled && tempEnabled ? typedDays() : 0;
        const _clockDayDelta = _prevVc.enabled && tempEnabled ? nudgeDays + _typed : 0;
        // The buttons moved the date already. A typed time moves it here, unless the player picked a date.
        if (_typed && tempEnableDate && !datePicked) {
            const _sh = shiftTrackedDate(tempCurrentMonth, tempCurrentDay, _typed);
            tempCurrentMonth = _sh.month;
            tempCurrentDay = _sh.day;
            yearDelta += _sh.years;
        }
        // A picked date from December to January is the next year, and the other way round.
        if (datePicked) {
            const _from = _savedPrefs.currentMonth ?? 5;
            yearDelta = _from >= 11 && tempCurrentMonth <= 2 ? 1 : _from <= 2 && tempCurrentMonth >= 11 ? -1 : 0;
        }
        stateToSave.virtualClock = {
            ..._prevVc, hour: tempHour, minute: tempMinute, enabled: tempEnabled,
            dayIndex: (_prevVc.dayIndex || 0) + _clockDayDelta,
            year: Math.max(0, (_prevVc.year || 0) + (tempEnableDate ? yearDelta : 0))
        };
        await saveChatState(stateToSave);
        // Update global pool in-place and persist into user_preferences
        CLOCK_ADVANCE_POOL.length = 0;
        tempPool.forEach(v => CLOCK_ADVANCE_POOL.push(v));
        const _nextPrefs = {
            ..._savedPrefs,
            timeIntervals: [...CLOCK_ADVANCE_POOL],
            enableDate: tempEnableDate,
            currentMonth: tempCurrentMonth,
            currentDay: tempCurrentDay
        };
        await savePrefs(_nextPrefs);
        if (tempEnabled) {
            const _currClockTs = computeWorldTimestampMinutes(stateToSave.virtualClock, _nextPrefs);
            // 9.1.11: with the date on, the days count from the date, and from dayIndex with it off. The
            // step between the two is not time that passed.
            const _sameCount = tempEnableDate === (_savedPrefs.enableDate === true);
            await emitClockTick(_prevClockTs, _currClockTs, _sameCount ? "manual_advance" : "sync", stateToSave.virtualClock, _nextPrefs);
        }
        refreshCallback();
        if (modalHandle) modalHandle.close();
    };

    // Compact nudge button — fixed 24px width, 21px height
    // topRow=true → very light green text; topRow=false → very light red text
    const nudgeBtn = (label: string, delta: number, isHour: boolean, topRow: boolean): UIPart =>
        api.v1.ui.part.button({
            text: label,
            style: {
                minWidth: "24px", width: "24px", maxWidth: "24px", padding: "0", margin: "0",
                height: "21px", fontSize: "0.72em", flexShrink: "0",
                textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center",
                color: topRow ? "#c8f0c8" : "#f0c8c8",
            },
            callback: () => {
                // 8.74.0: going past midnight either way moves the date too.
                let totalMins = tempHour * 60 + tempMinute + (isHour ? delta * 60 : delta);
                const dayDelta = Math.floor(totalMins / 1440);
                totalMins = ((totalMins % 1440) + 1440) % 1440; // wrap 0-1439
                tempHour   = Math.floor(totalMins / 60);
                tempMinute = totalMins % 60;
                nudgeDays += dayDelta;
                if (dayDelta !== 0 && tempEnableDate) {
                    const nd = shiftTrackedDate(tempCurrentMonth, tempCurrentDay, dayDelta);
                    tempCurrentMonth = nd.month;
                    tempCurrentDay = nd.day;
                    yearDelta += nd.years;
                }
                if (modalHandle) modalHandle.update({ content: renderContent() });
            }
        });

    // 3×2 grid of nudge buttons — 4px gap between buttons
    const nudgeGrid = (top: UIPart[], bot: UIPart[]): UIPart =>
        api.v1.ui.part.column({
            style: { gap: "4px", flexShrink: "0", alignSelf: "stretch" },
            content: [
                api.v1.ui.part.row({ style: { gap: "4px", margin: "0", padding: "0" }, content: top }),
                api.v1.ui.part.row({ style: { gap: "4px", margin: "0", padding: "0" }, content: bot }),
            ]
        });

    // Speed preset button
    const speedBtn = (key: string): UIPart => {
        const active = currentPoolKey() === poolKey(POOLS[key]);
        return api.v1.ui.part.button({
            text: POOL_LABELS[key],
            style: {
                minWidth: "0", width: "auto", padding: "0 6px", height: "20px", margin: "0",
                fontSize: "0.72em", flexShrink: "0",
                backgroundColor: active ? "var(--loader-color, #6366f1)" : "",
                color:           active ? "var(--background-color, #111)" : "",
                borderColor:     active ? "var(--loader-color, #6366f1)" : "",
            },
            callback: () => {
                tempPool = [...POOLS[key]];
                if (modalHandle) modalHandle.update({ content: renderContent() });
            }
        });
    };

    const renderContent = (): UIPart[] => {
        const dim = (s: any) => ({ ...s, opacity: tempEnabled ? 1 : 0.4 });
        return [
            // 9.1.12: the way out when an app holds time and does not let go.
            ...(_timeHold ? [
                api.v1.ui.part.text({ text: `⏸ ${_timeHold.label} stopped time.`, style: { fontSize: "0.85em", margin: "4px 0 0" } }),
                api.v1.ui.part.button({
                    id: "clock-modal-btn-release", text: "Let time move again", iconId: "play",
                    style: { margin: "4px 0", width: "100%" },
                    callback: async () => {
                        await releaseTimeHold("", "player");
                        if (modalHandle) modalHandle.update({ content: renderContent() });
                    }
                })
            ] : []),
            // "Time Progress" label + 6 speed preset buttons in one row
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "6px", margin: "10px 0" },
                content: [
                    api.v1.ui.part.text({ text: "Time Progress", style: { fontSize: "0.85em", opacity: 0.8, flexShrink: "0", margin: "0" } }),
                    api.v1.ui.part.row({
                        style: { gap: "3px", marginLeft: "auto", flexShrink: "0", flexWrap: "nowrap" },
                        content: ["off", "slowest", "slow", "normal", "fast", "fastest"].map(k => speedBtn(k))
                    })
                ]
            }),

            // Time row: [hour nudges] [hour field] [:] [minute field] [minute nudges]
            api.v1.ui.part.row({
                style: { alignItems: "stretch", gap: "4px", margin: "0", padding: "0" },
                content: [
                    nudgeGrid(
                        [nudgeBtn("+6", +6, true, true),  nudgeBtn("+2", +2, true, true),  nudgeBtn("+1", +1, true, true)],
                        [nudgeBtn("-6", -6, true, false), nudgeBtn("-2", -2, true, false), nudgeBtn("-1", -1, true, false)]
                    ),
                    api.v1.ui.part.numberInput({
                        id: "clock-modal-hour-input",
                        initialValue: tempHour,
                        disabled: !tempEnabled,
                        onChange: (val) => {
                            const parsed = typeof val === "number" ? val : parseInt(String(val).replace(/\D/g, "") || "0", 10);
                            if (typedFrom < 0) typedFrom = tempHour;
                            tempHour = Math.max(0, Math.min(23, isNaN(parsed) ? 0 : parsed));
                            typedTo = tempHour;
                            // 8.74.0: no redraw while typing (it moved the cursor and clamped mid-number).
                        },
                        style: dim({ textAlign: "right", fontSize: "1.8em", fontFamily: "monospace", padding: "0 8px", marginTop: "0", marginBottom: "0", minWidth: "0", width: "80px", flexShrink: "0" })
                    }),
                    api.v1.ui.part.text({ text: ":", style: { fontSize: "1.8em", opacity: tempEnabled ? 1 : 0.4, lineHeight: "1", alignSelf: "center", margin: "0", padding: "0" } }),
                    api.v1.ui.part.numberInput({
                        id: "clock-modal-minute-input",
                        initialValue: tempMinute,
                        disabled: !tempEnabled,
                        onChange: (val) => {
                            const parsed = typeof val === "number" ? val : parseInt(String(val).replace(/\D/g, "") || "0", 10);
                            tempMinute = Math.max(0, Math.min(59, isNaN(parsed) ? 0 : parsed));
                        },
                        style: dim({ fontSize: "1.8em", fontFamily: "monospace", padding: "0 8px", marginTop: "0", marginBottom: "0", minWidth: "0", width: "80px", flexShrink: "0" })
                    }),
                    nudgeGrid(
                        [nudgeBtn("+1",  +1,  false, true),  nudgeBtn("+5",  +5,  false, true),  nudgeBtn("+20", +20, false, true)],
                        [nudgeBtn("-1",  -1,  false, false), nudgeBtn("-5",  -5,  false, false), nudgeBtn("-20", -20, false, false)]
                    ),
                ]
            }),

            // Date tracking section
            api.v1.ui.part.box({
                style: { height: "2px", background: "var(--color-border, #444)", margin: "4px 0" },
                content: []
            }),
            api.v1.ui.part.checkboxInput({
                label: "Enable date and change of day",
                initialValue: tempEnableDate,
                onChange: (val) => {
                    tempEnableDate = val;
                    if (modalHandle) modalHandle.update({ content: renderContent() });
                },
                style: { margin: "12px 0 0 0" }
            }),

            // Month and Day picker (shown when enableDate is true)
            ...(tempEnableDate ? [
                api.v1.ui.part.row({
                    style: { gap: "12px", alignItems: "center", margin: "0", justifyContent: "center" },
                    content: [
                        // Month picker
                        api.v1.ui.part.button({
                            iconId: "chevron-left", text: "",
                            style: { width: "16px", minWidth: "16px", height: "32px", padding: "0", margin: "0", border: "none", background: "transparent" },
                            callback: () => {
                                datePicked = true;
                                tempCurrentMonth = tempCurrentMonth === 1 ? 12 : tempCurrentMonth - 1;
                                tempCurrentDay = Math.min(tempCurrentDay, getMaxDaysInMonth(tempCurrentMonth));
                                if (modalHandle) modalHandle.update({ content: renderContent() });
                            }
                        }),
                        api.v1.ui.part.text({
                            text: getMonthName(tempCurrentMonth),
                            style: { width: "128px", fontSize: "1.5em", textAlign: "center", margin: "0" }
                        }),
                        api.v1.ui.part.button({
                            iconId: "chevron-right", text: "",
                            style: { width: "16px", minWidth: "16px", height: "32px", padding: "0", margin: "0", border: "none", background: "transparent" },
                            callback: () => {
                                datePicked = true;
                                tempCurrentMonth = tempCurrentMonth === 12 ? 1 : tempCurrentMonth + 1;
                                tempCurrentDay = Math.min(tempCurrentDay, getMaxDaysInMonth(tempCurrentMonth));
                                if (modalHandle) modalHandle.update({ content: renderContent() });
                            }
                        }),
                        // Day picker
                        api.v1.ui.part.button({
                            iconId: "chevron-left", text: "",
                            style: { width: "16px", minWidth: "16px", height: "32px", padding: "0", margin: "0", border: "none", background: "transparent" },
                            callback: () => {
                                datePicked = true;
                                const maxDays = getMaxDaysInMonth(tempCurrentMonth);
                                tempCurrentDay = tempCurrentDay === 1 ? maxDays : tempCurrentDay - 1;
                                if (modalHandle) modalHandle.update({ content: renderContent() });
                            }
                        }),
                        api.v1.ui.part.numberInput({
                            id: "clock-modal-day-input",
                            initialValue: tempCurrentDay,
                            onChange: (val) => {
                                // 9.1.11: an empty field gave NaN. No redraw while typing, as in the hour field.
                                const numVal = typeof val === "number" ? val : parseInt(String(val ?? "").replace(/\D/g, "") || "0", 10);
                                if (!Number.isFinite(numVal) || numVal < 1) return;
                                datePicked = true;
                                tempCurrentDay = Math.min(getMaxDaysInMonth(tempCurrentMonth), Math.trunc(numVal));
                            },
                            style: { width: "60px", textAlign: "center", padding: "4px", fontSize: "1.5em", margin: "0" }
                        }),
                        api.v1.ui.part.button({
                            iconId: "chevron-right", text: "",
                            style: { width: "16px", minWidth: "16px", height: "32px", padding: "0", margin: "0", border: "none", background: "transparent" },
                            callback: () => {
                                datePicked = true;
                                const maxDays = getMaxDaysInMonth(tempCurrentMonth);
                                tempCurrentDay = tempCurrentDay === maxDays ? 1 : tempCurrentDay + 1;
                                if (modalHandle) modalHandle.update({ content: renderContent() });
                            }
                        })
                    ]
                })
            ] : []),

            api.v1.ui.part.button({
                id: "clock-modal-btn-save", text: "Save & Close", iconId: "check",
                style: { margin: "8px 0", width: "100%" },
                callback: () => saveAndClose()
            }),
            // ── Skip Time (shown only when called from a chat) ─────────────────
            ...(contactId ? [
                api.v1.ui.part.box({
                    style: { height: "1px", background: "var(--color-border, #444)", margin: "4px 0 6px 0" },
                    content: []
                }),
                api.v1.ui.part.text({ text: "Skip Time:", style: { fontSize: "0.8em", opacity: 0.6, margin: "8px 0 0" } }),
                ...([[["🕐 5 min", 5], ["🕑 10 min", 10], ["🕔 20 min", 20], ["🕕 30 min", 30], ["🕘 45 min", 45]], [["🕐 1 hr", 60], ["🕑 3 hr", 180], ["🕒 6 hr", 360], ["🕕 12 hr", 720], ["🕛 24 hr", 1440]]] as [string, number][][]).map((rowItems, rIdx) =>
                    api.v1.ui.part.row({
                        style: rIdx === 0 ? { gap: "4px", margin: "0" } : { gap: "4px" },
                        content: rowItems.map(([label, minutes]) =>
                            api.v1.ui.part.button({
                                text: label,
                                style: { flexGrow: 1, borderRadius: "16px", padding: "3px 0", fontSize: "0.78em", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", margin: "4px 0" },
                                callback: async () => {
                                    if (timeHoldBlocksSkip()) return;
                                    const hrs = minutes >= 60 ? Math.floor(minutes / 60) : 0;
                                    const mins = minutes % 60;
                                    const msg = hrs > 0 && mins === 0 ? `[${hrs} hour${hrs > 1 ? 's' : ''} later...]` : hrs > 0 ? `[${hrs}h ${mins}m later...]` : `[${minutes} minutes later...]`;
                                    const newTime = await advanceClock(minutes);
                                    if (newTime) api.v1.ui.toast(`🕐 ${newTime}`, { type: "info" });
                                    await insertSystemMessage(contactId!, msg);
                                    if (modalHandle) modalHandle.close();
                                }
                            })
                        )
                    })
                )
            ] : [])
        ];
    };

    modalHandle = await navModalOpen({ title: "Clock Settings", size: "small", content: renderContent() });
}

// Returns [hour, minute] from virtual clock when enabled, otherwise system time.
function resolveDisplayClockParts(state: ChatStorage): { hour: number; minute: number } {
    if (state.virtualClock.enabled) {
        return { hour: state.virtualClock.hour, minute: state.virtualClock.minute };
    }
    const now = new Date();
    return { hour: now.getHours(), minute: now.getMinutes() };
}

function parseDisplayClock(displayTime: string | undefined): { h: number; m: number } | null {
    if (!displayTime) return null;
    const m = displayTime.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
    return { h: Math.max(0, Math.min(23, h)), m: Math.max(0, Math.min(59, min)) };
}

function minutesElapsedOnVirtualClock(fromH: number, fromM: number, toH: number, toM: number): number {
    const fromTotal = fromH * 60 + fromM;
    let toTotal = toH * 60 + toM;
    if (toTotal < fromTotal) toTotal += 1440;
    return toTotal - fromTotal;
}

// 9.1.5: the phone's day (daily outfits, texting outfits) turns over at 4 am
// on the phone's own clock, not at midnight: a lot of texting happens around
// midnight and still belongs to the evening before. With the date tracked,
// the key is that date (the one before it until 4 am); without it, the
// clock's own midnight count (dayIndex). Real time only when the clock is off.
const PHONE_DAY_ROLLOVER_HOUR = 4;

async function phoneDayKey(): Promise<string> {
    const prefs = await getPrefs();
    let vc: VirtualClock | null = null;
    try {
        const st = await getChatState();
        if (st.virtualClock && st.virtualClock.enabled) vc = st.virtualClock;
    } catch { }
    if (vc) {
        const early = vc.hour < PHONE_DAY_ROLLOVER_HOUR;
        if (prefs.enableDate) {
            const m = prefs.currentMonth ?? 5, d = prefs.currentDay ?? 9;
            const sh = early ? shiftTrackedDate(m, d, -1) : { month: m, day: d };
            return `d${sh.month}-${sh.day}`;
        }
        return `p${(vc.dayIndex || 0) - (early ? 1 : 0)}`;
    }
    const t = new Date(Date.now() - PHONE_DAY_ROLLOVER_HOUR * 3600 * 1000);
    return `r${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`;
}

let CLOCK_ADVANCE_POOL = [0, 0, 0, 1, 1, 1, 2, 3]; // "normal" preset; synced from user_preferences.timeIntervals

