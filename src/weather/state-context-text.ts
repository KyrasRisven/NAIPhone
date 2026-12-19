// ── Weather: state & context text ───────────────────────────────────────────
type WeatherComponent = 'sun' | 'cloud' | 'rain' | 'snow' | 'thunder';

type WeatherToggleState = {
    sun: boolean;
    cloud: boolean;
    rain: boolean;
    snow: boolean;
    thunder: boolean;
    overcast: boolean;
};

function normalizeStoredWeatherType(weatherType: string | undefined | null): string {
    const value = (weatherType || "").trim().toLowerCase();
    if (value === "sun") return "sunny";
    if (value === "cloud") return "cloudy";
    if (value === "storm") return "thunderstorm";
    if (value === "") return "sunny";
    return value;
}

function getWeatherEmojiForType(weatherType: string | undefined | null): string {
    switch (normalizeStoredWeatherType(weatherType)) {
        case "sunny": return "☀️";
        case "fair": return "🌤️";
        case "cloudy": return "⛅";
        case "overcast": return "☁️";
        case "rain": return "🌧️";
        case "rain_cloudy": return "🌧️";
        case "showers": return "🌦️";
        case "showers_cloudy": return "🌦️";
        case "thunderstorm": return "⛈️";
        case "lightning": return "🌩️";
        case "snow": return "🌨️";
        default: return "☀️";
    }
}

function getWeatherStateFromType(weatherType: string | undefined | null): WeatherToggleState {
    switch (normalizeStoredWeatherType(weatherType)) {
        case "fair":
            return { sun: true, cloud: true, rain: false, snow: false, thunder: false, overcast: false };
        case "cloudy":
            return { sun: false, cloud: true, rain: false, snow: false, thunder: false, overcast: false };
        case "overcast":
            return { sun: false, cloud: true, rain: false, snow: false, thunder: false, overcast: true };
        case "rain":
            return { sun: false, cloud: false, rain: true, snow: false, thunder: false, overcast: false };
        case "rain_cloudy":
            return { sun: false, cloud: true, rain: true, snow: false, thunder: false, overcast: false };
        case "showers":
            return { sun: true, cloud: false, rain: true, snow: false, thunder: false, overcast: false };
        case "showers_cloudy":
            return { sun: true, cloud: true, rain: true, snow: false, thunder: false, overcast: false };
        case "thunderstorm":
            return { sun: false, cloud: true, rain: true, snow: false, thunder: true, overcast: false };
        case "lightning":
            return { sun: false, cloud: false, rain: false, snow: false, thunder: true, overcast: false };
        case "snow":
            return { sun: false, cloud: true, rain: false, snow: true, thunder: false, overcast: false };
        case "sunny":
        default:
            return { sun: true, cloud: false, rain: false, snow: false, thunder: false, overcast: false };
    }
}

function getWeatherTypeFromState(state: WeatherToggleState): string {
    const { sun, cloud, rain, snow, thunder, overcast } = state;
    if (snow) return "snow";
    if (thunder) return rain || cloud ? "thunderstorm" : "lightning";
    if (rain) {
        if (sun) return cloud ? "showers_cloudy" : "showers";
        return cloud ? "rain_cloudy" : "rain";
    }
    if (sun && cloud) return "fair";
    if (cloud) return overcast ? "overcast" : "cloudy";
    if (sun) return "sunny";
    return "sunny";
}

function getDisabledWeatherComponents(state: WeatherToggleState): Set<WeatherComponent> {
    const disabled = new Set<WeatherComponent>();
    if (state.snow) {
        disabled.add('sun');
        disabled.add('rain');
        disabled.add('thunder');
    }
    if (state.thunder) {
        disabled.add('snow');
    }
    if (state.rain) {
        disabled.add('snow');
    }
    if (state.sun) {
        disabled.add('snow');
    }
    return disabled;
}

function getContextWeatherDescription(weatherType: string | undefined | null): string {
    switch (normalizeStoredWeatherType(weatherType)) {
        case "sunny": return "sunny";
        case "fair": return "partly cloudy";
        case "cloudy": return "cloudy";
        case "overcast": return "overcast";
        case "rain":
        case "rain_cloudy":
        case "showers":
        case "showers_cloudy":
            return "raining";
        case "thunderstorm":
            return "storming";
        case "lightning":
            return "lightning";
        case "snow":
            return "snowing";
        default:
            return "clear";
    }
}

function getContextSeason(month: number, day: number): string {
    const mm = Math.max(1, Math.min(12, month));
    const dd = Math.max(1, Math.min(getMaxDaysInMonth(mm), day));
    const mmdd = mm * 100 + dd;
    if (mmdd >= 320 && mmdd <= 620) return "spring";
    if (mmdd >= 621 && mmdd <= 922) return "summer";
    if (mmdd >= 923 && mmdd <= 1220) return "autumn";
    return "winter";
}

function getContextDaytime(hour: number): string {
    const h = ((Math.floor(hour) % 24) + 24) % 24;
    if (h >= 5 && h < 12) return "morning";
    if (h >= 12 && h < 18) return "afternoon";
    if (h >= 18 && h < 22) return "evening";
    return "night";
}

function formatSignedTemperature(temp: number): string {
    const rounded = Math.round(temp);
    return `${rounded >= 0 ? '+' : '-'}${Math.abs(rounded)}°`;
}

function formatGlobalContextBlock(description: string): string {
    const text = (description || "").trim();
    if (!text) return "";
    return `[ GLOBAL CONTEXT (Important): ${text} ]`;
}

function getStrengthenedGlobalContextBlock(prefs: UserPrefs): string {
    if (prefs.strengthenGlobalContext !== true) return "";
    const enableGlobalContext = prefs.enableGlobalContext ?? false;
    const globalContext = (prefs.globalContext || "").trim();
    if (!enableGlobalContext || !globalContext) return "";
    return formatGlobalContextBlock(globalContext);
}

function buildPhoneEnvironmentContext(
    clock: { enabled: boolean; hour: number; minute: number },
    prefs: UserPrefs
): string {
    const enableDate = prefs.enableDate ?? false;
    const currentMonth = prefs.currentMonth ?? 5;
    const currentDay = prefs.currentDay ?? 9;
    const enableWeather = prefs.enableWeather ?? false;
    const enableGlobalContext = prefs.enableGlobalContext ?? false;
    const globalContext = (prefs.globalContext || "").trim();

    const timeSuffix = enableDate ? `, ${getMonthName(currentMonth)} ${currentDay}` : "";
    // 9.1.11: with the clock off, only the time is left out. The weather and the global context stay.
    let ctx = clock.enabled ? `\n[ Current Phone Time: ${formatClockTime(clock)}${timeSuffix} ]` : "";

    if (enableWeather) {
        const season = getContextSeason(currentMonth, currentDay);
        const daytime = clock.enabled ? getContextDaytime(clock.hour) : "day";
        const weatherDescription = getContextWeatherDescription(prefs.currentWeather);
        const temperature = formatSignedTemperature(prefs.currentTemperature ?? 24);
        ctx += `\n[ It is ${temperature} and ${weatherDescription} outside at this ${season} ${daytime}. ]`;
    }
    if (enableGlobalContext && globalContext && prefs.strengthenGlobalContext !== true) {
        ctx += `\n${formatGlobalContextBlock(globalContext)}`;
    }

    return ctx;
}

