// ── Clock: Hook B tick bus ──────────────────────────────────────────────────

function computeWorldTimestampMinutes(
    clock: { hour: number; minute: number; dayIndex?: number; year?: number } | null | undefined,
    prefs: UserPrefs | null | undefined
): number {
    const h = clock && typeof clock.hour === "number" && isFinite(clock.hour) ? Math.max(0, Math.min(23, Math.trunc(clock.hour))) : 9;
    const m = clock && typeof clock.minute === "number" && isFinite(clock.minute) ? Math.max(0, Math.min(59, Math.trunc(clock.minute))) : 0;
    const month = prefs && typeof prefs.currentMonth === "number" && isFinite(prefs.currentMonth)
        ? Math.max(1, Math.min(12, Math.trunc(prefs.currentMonth)))
        : 5;
    const day = prefs && typeof prefs.currentDay === "number" && isFinite(prefs.currentDay)
        ? Math.max(1, Math.min(31, Math.trunc(prefs.currentDay)))
        : 9;
    let dayOfYear = day - 1;
    for (let mo = 1; mo < month; mo++) {
        dayOfYear += getMaxDaysInMonth(mo);
    }
    // 9.1.5: with the date off, the stored date never moves, so count days with
    // dayIndex instead. Otherwise every phone day had the same timestamp range.
    if (!prefs || prefs.enableDate !== true) {
        const di = clock && typeof clock.dayIndex === "number" && isFinite(clock.dayIndex) ? Math.trunc(clock.dayIndex) : 0;
        dayOfYear += di;
    } else if (clock && typeof clock.year === "number" && isFinite(clock.year)) {
        dayOfYear += Math.trunc(clock.year) * 365;   // 9.1.11: January 1 is after December 31
    }
    return dayOfYear * 1440 + h * 60 + m;
}

function _isWeatherOutdoorHazardous(weatherCondition: string): boolean {
    const w = normalizeStoredWeatherType(weatherCondition);
    return w === "thunderstorm" || w === "lightning" || w === "snow" || w === "rain" || w === "rain_cloudy";
}

/**
 * Builds the canonical clock + weather snapshot shared by ticks and startup syncs.
 */
function buildClockPayload(
    tickSeq: number,
    prevTimestamp: number,
    currTimestamp: number,
    reason: "manual_advance" | "auto_activity" | "weather_rollover" | "sync",
    clockObj?: VirtualClock | null,
    prefsObj?: UserPrefs | null
): Record<string, any> {
    const hour = clockObj && typeof clockObj.hour === "number" ? clockObj.hour : Math.floor((((currTimestamp % 1440) + 1440) % 1440) / 60);
    const minute = clockObj && typeof clockObj.minute === "number" ? clockObj.minute : (((currTimestamp % 1440) + 1440) % 1440) % 60;
    const condition = normalizeStoredWeatherType(prefsObj ? prefsObj.currentWeather : "sunny");
    const temperature = prefsObj && typeof prefsObj.currentTemperature === "number" ? prefsObj.currentTemperature : 24;
    const deltaMinutes = reason === "sync" ? 0 : Math.max(0, Math.trunc(currTimestamp - prevTimestamp));
    return {
        type: "naiphone:clock:tick",
        tickSeq,
        prevTimestamp,
        currTimestamp,
        deltaMinutes,
        reason,
        timeOfDay: getContextDaytime(hour),
        weather: {
            condition,
            temperature,
            isOutdoorHazardous: _isWeatherOutdoorHazardous(condition)
        },
        clock: {
            enabled: clockObj ? clockObj.enabled !== false : true,
            hour,
            minute,
            formatted: formatClockTime({ hour, minute, enabled: true }),
            enableDate: prefsObj ? prefsObj.enableDate === true : false,
            month: prefsObj && typeof prefsObj.currentMonth === "number" ? prefsObj.currentMonth : 5,
            day: prefsObj && typeof prefsObj.currentDay === "number" ? prefsObj.currentDay : 9,
            held: !!_timeHold
        },
        timeHold: timeHoldInfo()
    };
}

/**
 * Increments persisted tickSeq and broadcasts a single tick event to all listeners.
 */
async function emitClockTick(
    prevTimestamp: number,
    currTimestamp: number,
    reason: "manual_advance" | "auto_activity" | "weather_rollover" | "sync",
    clockObj?: VirtualClock | null,
    prefsObj?: UserPrefs | null
): Promise<void> {
    try {
        const rawSeq = await guardedStoryStorageGet(STORAGE_KEY_CLOCK_TICK_SEQ);
        const prevSeq = typeof rawSeq === "number" && isFinite(rawSeq) ? Math.max(0, Math.trunc(rawSeq)) : 0;
        const nextSeq = prevSeq + 1;
        await guardedStoryStorageSet(STORAGE_KEY_CLOCK_TICK_SEQ, nextSeq);
        const prefs = prefsObj || await getPrefs();
        const clock = clockObj || (await getChatState()).virtualClock;
        await recordClockHistory(clock, prefs);
        const payload = buildClockPayload(nextSeq, prevTimestamp, currTimestamp, reason, clock, prefs);
        await _broadcastHookMessage(payload);
    } catch (e) {
        api.v1.error(`[ExtHooks] emitClockTick failed: ${formatExtHostError(e)}`);
    }
    // 9.1.12: nobody stays on the phone through a big step of the clock. "sync" is an undo, not a step.
    if (reason !== "sync" && currTimestamp - prevTimestamp >= CALL_TIME_STEP_MINUTES) {
        try { await endAllOpenCalls("time"); } catch (e) { api.v1.error("[Calls] could not end a call", e); }
    }
}

async function handleClockGetState(fromScriptId: string, payload?: any): Promise<Record<string, any> | null> {
    try {
        const rawSeq = await guardedStoryStorageGet(STORAGE_KEY_CLOCK_TICK_SEQ);
        const tickSeq = typeof rawSeq === "number" && isFinite(rawSeq) ? Math.max(0, Math.trunc(rawSeq)) : 0;
        const state = await getChatState();
        const prefs = await getPrefs();
        const currTs = computeWorldTimestampMinutes(state.virtualClock, prefs);
        const clockPayload = buildClockPayload(tickSeq, currTs, currTs, "sync", state.virtualClock, prefs);
        if (payload && payload.requestId) {
            clockPayload.requestId = String(payload.requestId);
        }
        if (fromScriptId) {
            await _sendDirectHookMessage(fromScriptId, clockPayload);
        }
        return clockPayload;
    } catch (e) {
        api.v1.error(`[ExtHooks] handleClockGetState failed: ${formatExtHostError(e)}`);
        return null;
    }
}

