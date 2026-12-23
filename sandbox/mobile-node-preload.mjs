// Node --import preload for running existing tests under mobile browser constraints
// without modifying any test files.
// Only used by sandbox/run-mobile-tests.mjs.
import { registerHooks } from "module";

const PROFILES = {
    "ios-safari": { memoryLimitMB: 16, maxStackKB: 512, timerClampMs: 16 },
    "android-chrome": { memoryLimitMB: 16, maxStackKB: 512, timerClampMs: 16 },
    "android-firefox": { memoryLimitMB: 16, maxStackKB: 512, timerClampMs: 16 }
};

const profileId = process.env.NAI_SANDBOX_PROFILE || "ios-safari";
const profile = PROFILES[profileId] || PROFILES["ios-safari"];

// Clamp setTimeout floor to emulate mobile browser timer throttling.
const _origSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = function mobileSetTimeout(fn, delay, ...args) {
    const raw = Number(delay) || 0;
    const clamped = raw >= 0 ? Math.max(profile.timerClampMs, raw) : profile.timerClampMs;
    return _origSetTimeout.call(this, fn, clamped, ...args);
};

// Wrap quickjs-emscripten's getQuickJS() via ESM module load hook so existing tests
// get mobile memoryLimit (16 MB cap) and maxStackSize (512 KB cap) automatically.
if (typeof registerHooks === "function") {
    const maxMemBytes = profile.memoryLimitMB * 1024 * 1024;
    const maxStackBytes = profile.maxStackKB * 1024;
    globalThis.__NAI_MOBILE_WRAP_QJS__ = (qjs) => {
        if (!qjs || qjs.__naiMobileWrapped) return qjs;
        const origNewRuntime = qjs.newRuntime.bind(qjs);
        const wrapped = Object.create(qjs);
        wrapped.__naiMobileWrapped = true;
        wrapped.newRuntime = (...args) => {
            const rt = origNewRuntime(...args);
            const origSetMem = rt.setMemoryLimit.bind(rt);
            const origSetStack = rt.setMaxStackSize.bind(rt);
            origSetMem(maxMemBytes);
            origSetStack(maxStackBytes);
            rt.setMemoryLimit = (bytes) => origSetMem(Math.min(Number(bytes) || maxMemBytes, maxMemBytes));
            rt.setMaxStackSize = (bytes) => origSetStack(Math.min(Number(bytes) || maxStackBytes, maxStackBytes));
            return rt;
        };
        return wrapped;
    };
    registerHooks({
        load(url, context, nextLoad) {
            const res = nextLoad(url, context);
            if (url.includes("quickjs-emscripten") && url.endsWith("index.mjs") && typeof res.source === "string") {
                return {
                    ...res,
                    source: res.source.replace(
                        /export\s*\{([^}]*)\bgetQuickJS\b([^}]*)\};/,
                        (_m, pre, post) => {
                            return `const __naiOrigGetQuickJS = getQuickJS;\nasync function __naiMobileGetQuickJS(...a) { const q = await __naiOrigGetQuickJS(...a); return globalThis.__NAI_MOBILE_WRAP_QJS__ ? globalThis.__NAI_MOBILE_WRAP_QJS__(q) : q; }\nexport {${pre}__naiMobileGetQuickJS as getQuickJS${post}};`;
                        }
                    )
                };
            }
            return res;
        }
    });
}
