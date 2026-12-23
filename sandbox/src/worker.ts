import {
    newQuickJSWASMModuleFromVariant,
    newVariant,
    QuickJSContext,
    QuickJSRuntime,
    QuickJSWASMModule,
    RELEASE_SYNC
} from "quickjs-emscripten";
import { GUEST_API_BOOTSTRAP } from "./guest-api";

type InitMessage = {
    type: "init";
    scriptId: string;
    code: string;
    memoryLimitMB?: number;
    maxStackKB?: number;
    timerClampMs?: number;
};

type SetMobileEnvMessage = {
    type: "setMobileEnv";
    timerClampMs: number;
};

type ApiResultMessage = {
    type: "apiResult";
    callId: number;
    ok: boolean;
    valueJson?: string;
    errorMsg?: string;
};

type InvokeCbMessage = {
    type: "invokeCb";
    reqId?: number;
    cbId: string;
    argsJson?: string;
};

type ReleaseScopeMessage = {
    type: "releaseScope";
    scope: string;
};

type HandleClosedMessage = {
    type: "handleClosed";
    handleId: string;
};

type GetStatsMessage = {
    type: "getStats";
};

type DisposeMessage = {
    type: "dispose";
};

type IncomingMessage =
    | InitMessage
    | SetMobileEnvMessage
    | ApiResultMessage
    | InvokeCbMessage
    | ReleaseScopeMessage
    | HandleClosedMessage
    | GetStatsMessage
    | DisposeMessage;

let qjsModulePromise: Promise<QuickJSWASMModule> | null = null;
let runtime: QuickJSRuntime | null = null;
let vm: QuickJSContext | null = null;
let scriptId = "";
let disposed = false;
let timerClampMs = 0;
const hostTimers = new Map<number, ReturnType<typeof setTimeout>>();

function getModule(): Promise<QuickJSWASMModule> {
    if (!qjsModulePromise) {
        const variant = newVariant(RELEASE_SYNC, {
            wasmLocation: "/wasm/emscripten-module.wasm"
        });
        qjsModulePromise = newQuickJSWASMModuleFromVariant(variant);
    }
    return qjsModulePromise;
}

function getMemoryStats() {
    if (!runtime || !vm) return null;
    try {
        const handle = runtime.computeMemoryUsage();
        const stats = vm.dump(handle);
        handle.dispose();
        return stats;
    } catch {
        return null;
    }
}

function formatQuickJSError(errHandle: any): string {
    if (!vm) return "QuickJS error";
    try {
        const dumped = vm.dump(errHandle);
        if (dumped && typeof dumped === "object") {
            return dumped.stack || `${dumped.name || "Error"}: ${dumped.message || String(dumped)}`;
        }
        return String(dumped);
    } catch {
        return "QuickJS error";
    }
}

function postLog(level: "log" | "error", args: string[]) {
    (self as any).postMessage({ type: "console", level, args });
}

function drainJobs() {
    if (!runtime || !vm || disposed) return;
    let guard = 0;
    while (guard++ < 10000) {
        const res = runtime.executePendingJobs();
        if (res.error) {
            const msg = formatQuickJSError(res.error);
            res.error.dispose();
            postLog("error", [`[QuickJS Unhandled] ${msg}`]);
        } else if (res.value <= 0) {
            break;
        }
    }
}

function callGuestGlobal(fnName: string, args: Array<string | number | boolean>): string | undefined {
    if (!vm || disposed) return undefined;
    const fn = vm.getProp(vm.global, fnName);
    const argHandles = args.map((a) => {
        if (typeof a === "number") return vm!.newNumber(a);
        if (typeof a === "boolean") return a ? vm!.true : vm!.false;
        return vm!.newString(String(a));
    });
    const res = vm.callFunction(fn, vm.undefined, ...argHandles);
    argHandles.forEach((h) => h.dispose());
    fn.dispose();

    let out: string | undefined;
    if (res.error) {
        const msg = formatQuickJSError(res.error);
        res.error.dispose();
        postLog("error", [`[QuickJS ${fnName}] ${msg}`]);
    } else {
        const d = vm.dump(res.value);
        out = typeof d === "string" ? d : undefined;
        res.value.dispose();
    }
    drainJobs();
    return out;
}

function clearAllTimers() {
    for (const t of hostTimers.values()) clearTimeout(t);
    hostTimers.clear();
}

function disposeRuntime() {
    disposed = true;
    clearAllTimers();
    if (vm) {
        try { vm.dispose(); } catch {}
        vm = null;
    }
    if (runtime) {
        try { runtime.dispose(); } catch {}
        runtime = null;
    }
}

async function handleInit(msg: InitMessage) {
    disposeRuntime();
    disposed = false;
    scriptId = msg.scriptId;
    timerClampMs = Math.max(0, Number(msg.timerClampMs) || 0);

    const QuickJS = await getModule();
    runtime = QuickJS.newRuntime();
    if (msg.memoryLimitMB && msg.memoryLimitMB > 0) {
        runtime.setMemoryLimit(Math.floor(msg.memoryLimitMB * 1024 * 1024));
    }
    runtime.setMaxStackSize(Math.floor((msg.maxStackKB || 1024) * 1024));

    vm = runtime.newContext();

    // Native async bridge: __hostSendAsync(callId, method, packedArgsJson)
    const sendAsyncFn = vm.newFunction("__hostSendAsync", (callIdH, methodH, argsH) => {
        const callId = vm!.getNumber(callIdH);
        const method = vm!.getString(methodH);
        const argsJson = vm!.getString(argsH);
        (self as any).postMessage({
            type: "apiCall",
            callId,
            method,
            argsJson
        });
    });
    vm.setProp(vm.global, "__hostSendAsync", sendAsyncFn);
    sendAsyncFn.dispose();

    // Native sync bridge: __hostSendSync(method, packedArgsJson)
    const sendSyncFn = vm.newFunction("__hostSendSync", (methodH, argsH) => {
        const method = vm!.getString(methodH);
        const argsJson = vm!.getString(argsH);
        if (method === "log" || method === "error") {
            let args: string[] = [];
            try { args = JSON.parse(argsJson); } catch { args = [argsJson]; }
            postLog(method, args);
            return vm!.undefined;
        }
        return vm!.undefined;
    });
    vm.setProp(vm.global, "__hostSendSync", sendSyncFn);
    sendSyncFn.dispose();

    // Native timer bridge: __hostSetTimer(timerId, ms) / __hostClearTimer(timerId)
    const setTimerFn = vm.newFunction("__hostSetTimer", (timerIdH, msH) => {
        const timerId = vm!.getNumber(timerIdH);
        const rawMs = Math.max(0, vm!.getNumber(msH));
        const ms = timerClampMs > 0 ? Math.max(timerClampMs, rawMs) : rawMs;
        const t = setTimeout(() => {
            hostTimers.delete(timerId);
            if (!disposed) callGuestGlobal("__guestFireTimer", [timerId]);
        }, ms);
        hostTimers.set(timerId, t);
    });
    vm.setProp(vm.global, "__hostSetTimer", setTimerFn);
    setTimerFn.dispose();

    const clearTimerFn = vm.newFunction("__hostClearTimer", (timerIdH) => {
        const timerId = vm!.getNumber(timerIdH);
        const t = hostTimers.get(timerId);
        if (t !== undefined) {
            clearTimeout(t);
            hostTimers.delete(timerId);
        }
    });
    vm.setProp(vm.global, "__hostClearTimer", clearTimerFn);
    clearTimerFn.dispose();

    // Evaluate guest API bootstrap
    const bootRes = vm.evalCode(`(${GUEST_API_BOOTSTRAP})(${JSON.stringify(scriptId)})`, "nai-guest-api.js");
    if (bootRes.error) {
        const errText = formatQuickJSError(bootRes.error);
        bootRes.error.dispose();
        (self as any).postMessage({ type: "initError", error: `Bootstrap failed: ${errText}` });
        return;
    }
    bootRes.value.dispose();

    // Evaluate transpiled user script
    const t0 = performance.now();
    const evalRes = vm.evalCode(msg.code, `${scriptId}.naiscript`);
    if (evalRes.error) {
        const errText = formatQuickJSError(evalRes.error);
        evalRes.error.dispose();
        (self as any).postMessage({ type: "initError", error: errText });
        return;
    }
    evalRes.value.dispose();
    drainJobs();

    const bootMs = Math.round((performance.now() - t0) * 10) / 10;
    (self as any).postMessage({
        type: "ready",
        bootMs,
        memoryUsage: getMemoryStats()
    });
}

(self as any).onmessage = async (ev: MessageEvent<IncomingMessage>) => {
    const msg = ev.data;
    try {
        if (msg.type === "init") {
            await handleInit(msg);
        } else if (msg.type === "setMobileEnv") {
            timerClampMs = Math.max(0, Number(msg.timerClampMs) || 0);
        } else if (msg.type === "apiResult") {
            callGuestGlobal("__guestResolveCall", [
                msg.callId,
                msg.ok,
                msg.valueJson || "",
                msg.errorMsg || ""
            ]);
        } else if (msg.type === "invokeCb") {
            const ret = callGuestGlobal("__guestInvokeCb", [
                msg.cbId,
                msg.argsJson || "[]"
            ]);
            if (msg.reqId !== undefined) {
                (self as any).postMessage({ type: "cbResult", reqId: msg.reqId, resultJson: ret || "" });
            }
        } else if (msg.type === "releaseScope") {
            callGuestGlobal("__guestReleaseScope", [msg.scope]);
        } else if (msg.type === "handleClosed") {
            callGuestGlobal("__guestResolveHandleClosed", [msg.handleId]);
        } else if (msg.type === "getStats") {
            (self as any).postMessage({ type: "stats", memoryUsage: getMemoryStats() });
        } else if (msg.type === "dispose") {
            disposeRuntime();
        }
    } catch (e: any) {
        postLog("error", [`[Worker Error] ${e?.stack || e?.message || String(e)}`]);
    }
};
