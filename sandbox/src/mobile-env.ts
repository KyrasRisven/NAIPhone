export type MobileProfileId = "desktop" | "ios-safari" | "android-chrome" | "android-firefox";

export type MobileProfile = {
    id: MobileProfileId;
    label: string;
    mobile: boolean;
    viewportWidth: number;
    viewportHeight: number;
    dpr: number;
    maxTouchPoints: number;
    hover: boolean;
    pointer: "fine" | "coarse";
    memoryLimitMB: number;
    enforceHeaderMemoryLimit: boolean;
    maxStackKB: number;
    asyncLatencyMs: number;
    timerClampMs: number;
    backgroundTimerClampMs: number;
    storageQuotaBytes: number;
    webpEncode: boolean;
    clipboardAsyncAllowed: boolean;
    keyboardMode: "none" | "ios-overlay" | "android-resizes-content";
    keyboardHeightPx: number;
    minInputFontPx: number;
    userScriptsNonDialog: boolean;
    fileInputEmptyAccept: boolean;
};

export const MOBILE_PROFILES: Record<MobileProfileId, MobileProfile> = {
    desktop: {
        id: "desktop",
        label: "Desktop (1280×800)",
        mobile: false,
        viewportWidth: 1280,
        viewportHeight: 800,
        dpr: 1,
        maxTouchPoints: 0,
        hover: true,
        pointer: "fine",
        memoryLimitMB: 0,
        enforceHeaderMemoryLimit: false,
        maxStackKB: 2048,
        asyncLatencyMs: 0,
        timerClampMs: 0,
        backgroundTimerClampMs: 0,
        storageQuotaBytes: 0,
        webpEncode: true,
        clipboardAsyncAllowed: true,
        keyboardMode: "none",
        keyboardHeightPx: 0,
        minInputFontPx: 0,
        userScriptsNonDialog: false,
        fileInputEmptyAccept: false
    },
    "ios-safari": {
        id: "ios-safari",
        label: "iOS Safari (390×844)",
        mobile: true,
        viewportWidth: 390,
        viewportHeight: 844,
        dpr: 3,
        maxTouchPoints: 5,
        hover: false,
        pointer: "coarse",
        memoryLimitMB: 16,
        enforceHeaderMemoryLimit: true,
        maxStackKB: 512,
        asyncLatencyMs: 25,
        timerClampMs: 16,
        backgroundTimerClampMs: 1000,
        storageQuotaBytes: 5 * 1024 * 1024,
        webpEncode: false,
        clipboardAsyncAllowed: false,
        keyboardMode: "ios-overlay",
        keyboardHeightPx: 310,
        minInputFontPx: 16,
        userScriptsNonDialog: false,
        fileInputEmptyAccept: false
    },
    "android-chrome": {
        id: "android-chrome",
        label: "Android Chrome (360×800)",
        mobile: true,
        viewportWidth: 360,
        viewportHeight: 800,
        dpr: 3,
        maxTouchPoints: 5,
        hover: false,
        pointer: "coarse",
        memoryLimitMB: 16,
        enforceHeaderMemoryLimit: true,
        maxStackKB: 512,
        asyncLatencyMs: 20,
        timerClampMs: 16,
        backgroundTimerClampMs: 1000,
        storageQuotaBytes: 10 * 1024 * 1024,
        webpEncode: true,
        clipboardAsyncAllowed: true,
        keyboardMode: "android-resizes-content",
        keyboardHeightPx: 300,
        minInputFontPx: 12,
        userScriptsNonDialog: false,
        fileInputEmptyAccept: false
    },
    "android-firefox": {
        id: "android-firefox",
        label: "Android Firefox (360×800)",
        mobile: true,
        viewportWidth: 360,
        viewportHeight: 800,
        dpr: 3,
        maxTouchPoints: 5,
        hover: false,
        pointer: "coarse",
        memoryLimitMB: 16,
        enforceHeaderMemoryLimit: true,
        maxStackKB: 512,
        asyncLatencyMs: 30,
        timerClampMs: 16,
        backgroundTimerClampMs: 1000,
        storageQuotaBytes: 10 * 1024 * 1024,
        webpEncode: true,
        clipboardAsyncAllowed: true,
        keyboardMode: "android-resizes-content",
        keyboardHeightPx: 300,
        minInputFontPx: 12,
        userScriptsNonDialog: false,
        fileInputEmptyAccept: true
    }
};

export function getMobileProfile(id?: string): MobileProfile {
    if (id && id in MOBILE_PROFILES) {
        return MOBILE_PROFILES[id as MobileProfileId];
    }
    return MOBILE_PROFILES.desktop;
}

export function getActiveNodeMobileProfile(): MobileProfile | null {
    const env = (globalThis as any)?.process?.env;
    if (!env || env.NAI_SANDBOX_MOBILE !== "1") return null;
    const p = getMobileProfile(env.NAI_SANDBOX_PROFILE || "ios-safari");
    return p.mobile ? p : null;
}
