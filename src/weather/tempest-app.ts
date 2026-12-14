// ── Weather: Tempest app ────────────────────────────────────────────────────
// Renders the Tempest (Weather) app as a full screen in the main phone window.
// Uses a procedural SVG gradient interpolated across 6 time-of-day presets.
async function renderPhoneWeather(): Promise<void> {
    const state = await getChatState();
    const clock = resolveDisplayClockParts(state);
    const weatherBackground = buildWeatherBackgroundImage(clock.hour, clock.minute);
    const prefs = await getPrefs();
    const enableWeather = prefs.enableWeather ?? false;
    const enableGlobalContext = prefs.enableGlobalContext ?? false;
    const globalContext = prefs.globalContext ?? "";
    const currentTemperature = prefs.currentTemperature ?? 24;
    const enableDate = prefs.enableDate ?? false;
    const currentMonth = prefs.currentMonth ?? 5;
    const currentDay = prefs.currentDay ?? 9;
    const currentWeather = normalizeStoredWeatherType(prefs.currentWeather);
    const weatherState = getWeatherStateFromType(currentWeather);
    const disabledWeatherComponents = getDisabledWeatherComponents(weatherState);
    const adjustTemperature = async (delta: number) => {
        const _prefs = await getPrefs();
        const nextTemperature = (_prefs.currentTemperature ?? 24) + delta;
        await savePrefs({ ..._prefs, currentTemperature: nextTemperature });
        await renderPhoneWeather();
    };

    const saveWeatherComponent = async (component: WeatherComponent) => {
        const nextState: WeatherToggleState = { ...weatherState };
        if (component === "cloud") {
            const cloudOnly = nextState.cloud && !nextState.sun && !nextState.rain && !nextState.snow && !nextState.thunder;
            if (!nextState.cloud) {
                nextState.cloud = true;
                nextState.overcast = false;
            } else if (cloudOnly) {
                nextState.overcast = !nextState.overcast;
            } else {
                nextState.cloud = false;
                nextState.overcast = false;
            }
        } else {
            if (disabledWeatherComponents.has(component) && !nextState[component]) return;
            nextState[component] = !nextState[component];
            nextState.overcast = false;
        }

        if (nextState.snow) {
            nextState.sun = false;
            nextState.rain = false;
            nextState.thunder = false;
            nextState.cloud = true;
            nextState.overcast = false;
        }
        if (nextState.thunder) nextState.snow = false;
        if (nextState.rain) nextState.snow = false;
        if (nextState.sun) nextState.snow = false;
        if (!nextState.cloud) nextState.overcast = false;

        const nextWeather = getWeatherTypeFromState(nextState);
        const _prefs = await getPrefs();
        await savePrefs({ ..._prefs, currentWeather: nextWeather });
        await renderPhoneWeather();
    };

    const _weatherLastChatBtn = await buildLastConversationShortcutButton();
    const [statusStrip] = await buildPhoneStatusBar({
        showClock: true,
        showHome: true,
        extraRight: _weatherLastChatBtn ? [_weatherLastChatBtn] : [],
        onRefresh: () => renderPhoneWeather()
    });

    _currentScreen = "weather";
    await openMainPhoneWindow({
        id: "chat-sim-main-window",
        title: "📱 Tempest",
        defaultWidth: 380, defaultHeight: 600, resizable: true,
        content: [
            api.v1.ui.part.column({
                style: { height: "100%", display: "flex", flexDirection: "column" },
                content: [
                    api.v1.ui.part.column({ style: { flexShrink: "0" }, content: [statusStrip] }),
                    api.v1.ui.part.column({
                        style: {
                            flexGrow: "1",
                            minHeight: "0",
                            overflow: "hidden",
                            position: "relative",
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent: "center",
                            padding: "18px 16px"
                        },
                        content: [
                            api.v1.ui.part.image({
                                src: weatherBackground,
                                style: { position: "absolute", top: "0", left: "0", width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none", zIndex: "0" }
                            }),
                            api.v1.ui.part.column({
                                style: {
                                    position: "relative",
                                    zIndex: "2",
                                    width: "100%",
                                    maxWidth: "320px",
                                    alignItems: "center",
                                    gap: "8px"
                                },
                                content: [
                                    api.v1.ui.part.row({
                                        style: { width: "100%", justifyContent: "center", alignItems: "center", gap: "10px", marginBottom: "4px" },
                                        content: [
                                            { icon: "☀️", component: "sun" as WeatherComponent },
                                            { icon: "💧", component: "rain" as WeatherComponent },
                                            { icon: "☁️", component: "cloud" as WeatherComponent },
                                            { icon: "❄️", component: "snow" as WeatherComponent },
                                            { icon: "⚡", component: "thunder" as WeatherComponent },
                                        ].map(({ icon, component }) => {
                                            const active = weatherState[component];
                                            const disabled = disabledWeatherComponents.has(component) && !active;
                                            return api.v1.ui.part.button({
                                                text: icon,
                                                style: {
                                                    width: "32px",
                                                    minWidth: "32px",
                                                    height: "32px",
                                                    padding: "0",
                                                    margin: "0",
                                                    borderRadius: "999px",
                                                    display: "flex",
                                                    alignItems: "center",
                                                    justifyContent: "center",
                                                    fontSize: "1.2em",
                                                    background: active ? "rgba(255,255,255,0.26)" : "rgba(0,0,0,0.18)",
                                                    border: active ? "1px solid rgba(255,255,255,0.7)" : "1px solid rgba(255,255,255,0.22)",
                                                    color: "white",
                                                    opacity: disabled ? "0.25" : "1"
                                                },
                                                callback: async () => {
                                                    if (disabled) return;
                                                    await saveWeatherComponent(component);
                                                }
                                            });
                                        })
                                    }),
                                    api.v1.ui.part.text({
                                        text: getWeatherEmojiForType(currentWeather),
                                        style: {
                                            margin: "0",
                                            lineHeight: "1",
                                            fontSize: "8em",
                                            textShadow: "0px 3px 10px rgba(0,0,0,0.35)"
                                        }
                                    }),
                                    api.v1.ui.part.row({
                                        style: { alignItems: "center", justifyContent: "center", gap: "6px", margin: "0" },
                                        content: [
                                            api.v1.ui.part.button({
                                                iconId: "chevrons-left",
                                                text: "",
                                                style: { margin: "0", width: "16px", minWidth: "16px", height: "22px", padding: "0", border: "none", background: "transparent", color: "white", opacity: "0.5" },
                                                callback: async () => { await adjustTemperature(-5); }
                                            }),
                                            api.v1.ui.part.button({
                                                iconId: "chevron-left",
                                                text: "",
                                                style: { margin: "0", width: "16px", minWidth: "16px", height: "22px", padding: "0", border: "none", background: "transparent", color: "white", opacity: "0.5" },
                                                callback: async () => { await adjustTemperature(-1); }
                                            }),
                                            api.v1.ui.part.text({
                                                text: `${currentTemperature >= 0 ? '+' : '−'}${Math.abs(currentTemperature)}°`,
                                                style: {
                                                    margin: "0",
                                                    fontSize: "3.6em",
                                                    fontWeight: "normal",
                                                    fontFamily: "'Century Gothic', 'Futura', 'Trebuchet MS', 'Gill Sans', sans-serif",
                                                    color: "white",
                                                    lineHeight: "1",
                                                    textShadow: "0px 2px 8px rgba(0,0,0,0.6)",
                                                    letterSpacing: "2px"
                                                }
                                            }),
                                            api.v1.ui.part.button({
                                                iconId: "chevron-right",
                                                text: "",
                                                style: { margin: "0", width: "16px", minWidth: "16px", height: "22px", padding: "0", border: "none", background: "transparent", color: "white", opacity: "0.5" },
                                                callback: async () => { await adjustTemperature(+1); }
                                            }),
                                            api.v1.ui.part.button({
                                                iconId: "chevrons-right",
                                                text: "",
                                                style: { margin: "0", width: "16px", minWidth: "16px", height: "22px", padding: "0", border: "none", background: "transparent", color: "white", opacity: "0.5" },
                                                callback: async () => { await adjustTemperature(+5); }
                                            })
                                        ]
                                    }),
                                    ...(enableDate ? [
                                        api.v1.ui.part.text({
                                            text: `${currentDay}${getOrdinalSuffix(currentDay)} ${getMonthName(currentMonth)}`,
                                            style: {
                                                margin: "0",
                                                fontSize: "1.5em",
                                                color: "white",
                                                lineHeight: "1.2",
                                                textShadow: "0px 1px 4px rgba(0,0,0,0.4)"
                                            }
                                        })
                                    ] : []),
                                    api.v1.ui.part.checkboxInput({
                                        label: "Include the current weather to global context",
                                        initialValue: enableWeather,
                                        style: {
                                            background: "rgba(0,0,0,0.18)",
                                            backdropFilter: "blur(2px)",
                                            borderRadius: "10px",
                                            width: "100%",
                                            padding: "6px 10px",
                                            marginBottom: "4px"
                                        },
                                        onChange: async (val) => {
                                            const _prefs = await getPrefs();
                                            await savePrefs({ ..._prefs, enableWeather: val === true });
                                            await renderPhoneWeather();
                                        }
                                    }),
                                    api.v1.ui.part.checkboxInput({
                                        label: "Include the paragraph below to global context",
                                        initialValue: enableGlobalContext,
                                        style: {
                                            background: "rgba(0,0,0,0.18)",
                                            backdropFilter: "blur(2px)",
                                            borderRadius: "10px",
                                            width: "100%",
                                            padding: "6px 10px"
                                        },
                                        onChange: async (val) => {
                                            const _prefs = await getPrefs();
                                            await savePrefs({ ..._prefs, enableGlobalContext: val === true });
                                            await renderPhoneWeather();
                                        }
                                    }),
                                    api.v1.ui.part.multilineTextInput({
                                        initialValue: globalContext,
                                        placeholder: "Write weather and event notes...",
                                        onChange: async (val) => {
                                            const _prefs = await getPrefs();
                                            await savePrefs({ ..._prefs, globalContext: val });
                                        },
                                        style: {
                                            width: "100%",
                                            minHeight: "140px",
                                            marginTop: "0",
                                            marginBottom: "0",
                                            background: "#00000033",
                                            backdropFilter: "blur(2px)",
                                            border: "1px solid rgba(255,255,255,0.2)",
                                            borderRadius: "12px",
                                            color: "#FFFFFF",
                                            boxSizing: "border-box"
                                        }
                                    })
                                ]
                            })
                        ]
                    })
                ]
            })
        ]
    });
    currentWindowId = "chat-sim-main-window";
    triggerBackgroundScrollrActivity(2).catch(e => {});
}

