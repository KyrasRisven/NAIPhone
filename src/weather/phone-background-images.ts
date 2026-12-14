// ── Weather: phone background images ────────────────────────────────────────
type WeatherGradientPreset = {
    top: string;
    middle: string;
    bottom: string;
};

// Builds a full-screen SVG gradient as data URI with time-based interpolation + stars at night
function buildWeatherBackgroundImage(hour: number, minute: number): string {
    const presets: WeatherGradientPreset[] = [
        { top: "#0C1024", middle: "#1A2746", bottom: "#243A66" }, // midnight
        { top: "#2A2A45", middle: "#705A6C", bottom: "#C08A7A" }, // dawn
        { top: "#7FA5C6", middle: "#AFC6D8", bottom: "#D9E2E8" }, // morning
        { top: "#66A8D9", middle: "#89C0E8", bottom: "#D3ECF7" }, // day
        { top: "#607EA0", middle: "#A08574", bottom: "#D6B69A" }, // evening
        { top: "#2A2C47", middle: "#514F72", bottom: "#6A6E8D" }  // twilight
    ];

    const totalHours = ((hour % 24) + (minute / 60));
    const segment = Math.floor(totalHours / 4) % presets.length;
    const nextSegment = (segment + 1) % presets.length;
    const t = (totalHours % 4) / 4;

    const top = getInterpolatedColor(presets[segment].top, presets[nextSegment].top, t);
    const middle = getInterpolatedColor(presets[segment].middle, presets[nextSegment].middle, t);
    const bottom = getInterpolatedColor(presets[segment].bottom, presets[nextSegment].bottom, t);

    let starsSVG = '';

    // Adding stars for dark period (midnight to early morning + evening to night)
    if (totalHours < 5.5 || totalHours > 20.5) {
        const nightIntensity = Math.max(0, Math.min(1, 
            totalHours < 5.5 ? (5.5 - totalHours) / 3 : (totalHours - 20.5) / 3
        ));

        // Use hour as seed for deterministic star placement
        const starCount = Math.floor(50 * nightIntensity) + 15; // 15 to ~65 stars (optimized)

        for (let i = 0; i < starCount; i++) {
            // Seeded random based on hour and star index for consistency
            const seed = hour * 1000 + i;
            const x = seededRandom(seed) * 1200;
            const y = seededRandom(seed + 0.5) * 800; // Stars only in upper 40% of sky
            const baseSize = seededRandom(seed + 1) * 2.0 + 0.8;
            
            // Interpolate star sizes depending on night progress
            const size = baseSize * (0.6 + nightIntensity * 0.9);
            const opacity = 0.6 + nightIntensity * 0.4;

            // Simple star with soft glow
            starsSVG += `<g opacity="${opacity}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${size.toFixed(2)}" fill="#fff"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(size * 2.2).toFixed(2)}" fill="#fff" opacity="0.08"/></g>`;
        }
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="2000" viewBox="0 0 1200 2000" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="weather-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${top}"/><stop offset="52%" stop-color="${middle}"/><stop offset="100%" stop-color="${bottom}"/></linearGradient></defs><rect width="1200" height="2000" fill="url(#weather-bg)"/>${starsSVG}</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// Builds a full-screen pink gradient SVG background for the Bloomr app
function buildBloomrBackgroundImage(): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="2000" viewBox="0 0 1200 2000" preserveAspectRatio="xMidYMid slice">
<defs>
  <linearGradient id="bloomr-bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fff5fd"/>
    <stop offset="48%" stop-color="#ff7b9d"/>
    <stop offset="100%" stop-color="#ffb8c8"/>
  </linearGradient>
  <filter id="glow1" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur stdDeviation="80"/>
  </filter>
  <filter id="glow2" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur stdDeviation="100"/>
  </filter>
</defs>
<rect width="1200" height="2000" fill="url(#bloomr-bg)"/>
<circle cx="220" cy="380" r="220" fill="#ffeef7" opacity="0.55" filter="url(#glow1)"/>
<circle cx="980" cy="800" r="280" fill="#fff7fc" opacity="0.45" filter="url(#glow2)"/>
<circle cx="500" cy="1500" r="260" fill="#ffdeec" opacity="0.40" filter="url(#glow1)"/>
<circle cx="100" cy="1200" r="180" fill="#ffc8de" opacity="0.35" filter="url(#glow1)"/>
</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

