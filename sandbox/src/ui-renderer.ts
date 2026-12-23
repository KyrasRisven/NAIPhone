import { createIconSvg } from "./icons";
import { MOBILE_PROFILES, MobileProfile } from "./mobile-env";

export type InvokeCallbackFn = (scriptId: string, cbId: string, args: any[]) => void;
export type ReleaseScopeFn = (scriptId: string, scope: string) => void;
export type HandleClosedFn = (scriptId: string, handleId: string) => void;
export type TestImageSet = { widescreen: string; square: string; portrait: string };

type LiveWindow = {
    scriptId: string;
    windowId: string;
    handleId: string;
    scope: string;
    frame: HTMLElement;
    titleEl: HTMLElement;
    bodyEl: HTMLElement;
    partCbs: Map<string, string>;
};

type LiveModal = {
    scriptId: string;
    handleId: string;
    scope: string;
    backdrop: HTMLElement;
    dialog: HTMLElement;
    titleEl: HTMLElement;
    bodyEl: HTMLElement;
    partCbs: Map<string, string>;
};

function unwrapNum(v: any, fallback: number): number {
    if (typeof v === "number") return v;
    if (v && typeof v === "object" && typeof v.__naiNum === "string") {
        if (v.__naiNum === "NaN") return NaN;
        if (v.__naiNum === "Infinity") return Infinity;
        if (v.__naiNum === "-Infinity") return -Infinity;
    }
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
}

function applyStyles(el: HTMLElement, style: Record<string, any> | undefined) {
    if (!style || typeof style !== "object") return;
    for (const key of Object.keys(style)) {
        const val = style[key];
        if (val === undefined || val === null) continue;
        const strVal = String(val);
        if (key.startsWith("--")) {
            el.style.setProperty(key, strVal);
        } else {
            // Convert camelCase to kebab-case for setProperty (supports !important too).
            const cssKey = key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
            el.style.setProperty(cssKey, strVal);
        }
    }
}

export class UiRenderer {
    private windows = new Map<string, LiveWindow>();
    private modals = new Map<string, LiveModal>();
    private modalOrder: LiveModal[] = [];
    private zTop = 100;
    private windowSeq = 1;
    private modalSeq = 1;

    private toolbarEl: HTMLElement;
    private windowsLayer: HTMLElement;
    private modalsLayer: HTMLElement;
    private toastLayer: HTMLElement;

    private extensions = new Map<string, any[]>();
    private mobileProfile: MobileProfile = MOBILE_PROFILES.desktop;
    private useTestImages = true;
    private testImages: TestImageSet = {
        widescreen: "/test-images/widescreen.jpg",
        square: "/test-images/square.jpg",
        portrait: "/test-images/portrait.jpg"
    };
    private invokeCb: InvokeCallbackFn;
    private releaseScope: ReleaseScopeFn;
    private handleClosed: HandleClosedFn;

    constructor(opts: {
        toolbarEl: HTMLElement;
        windowsLayer: HTMLElement;
        modalsLayer: HTMLElement;
        toastLayer: HTMLElement;
        invokeCb: InvokeCallbackFn;
        releaseScope: ReleaseScopeFn;
        handleClosed: HandleClosedFn;
    }) {
        this.toolbarEl = opts.toolbarEl;
        this.windowsLayer = opts.windowsLayer;
        this.modalsLayer = opts.modalsLayer;
        this.toastLayer = opts.toastLayer;
        this.invokeCb = opts.invokeCb;
        this.releaseScope = opts.releaseScope;
        this.handleClosed = opts.handleClosed;

        window.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && this.modalOrder.length > 0) {
                const top = this.modalOrder[this.modalOrder.length - 1];
                this.closeModal(top.handleId);
            }
        });
    }

    private bringToFront(frame: HTMLElement) {
        this.zTop += 1;
        frame.style.zIndex = String(this.zTop);
    }

    setMobileProfile(profile: MobileProfile) {
        this.mobileProfile = profile;
        if (!profile.mobile) return;
        for (const w of this.windows.values()) {
            const cw = Math.min(w.frame.offsetWidth || 380, profile.viewportWidth);
            const ch = Math.min(w.frame.offsetHeight || 600, profile.viewportHeight);
            w.frame.style.width = `${cw}px`;
            w.frame.style.height = `${ch}px`;
            w.frame.style.left = `${Math.max(0, Math.round((window.innerWidth - cw) / 2))}px`;
            w.frame.style.top = `${Math.max(0, Math.round((window.innerHeight - ch) / 2))}px`;
        }
    }

    getUseTestImages(): boolean {
        return this.useTestImages;
    }

    setTestImages(set: Partial<TestImageSet>) {
        if (set.widescreen) this.testImages.widescreen = set.widescreen;
        if (set.square) this.testImages.square = set.square;
        if (set.portrait) this.testImages.portrait = set.portrait;
        this.refreshTestImagesInDom();
    }

    setUseTestImages(enabled: boolean) {
        this.useTestImages = !!enabled;
        this.refreshTestImagesInDom();
    }

    private classifyCardAspect(cardEl: HTMLElement, part?: any): keyof TestImageSet {
        const metaEl = cardEl.querySelector<HTMLElement>('[data-partid^="nai-meta-"]');
        if (metaEl) {
            const raw = (metaEl.textContent || "").trim();
            if (raw.startsWith("{")) {
                try {
                    const meta = JSON.parse(raw);
                    const w = Number(meta.width);
                    const h = Number(meta.height);
                    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
                        const ratio = w / h;
                        if (ratio > 1.15) return "widescreen";
                        if (ratio < 0.87) return "portrait";
                        return "square";
                    }
                    if (typeof meta.aspect === "string") {
                        const asp = meta.aspect.trim();
                        if (/^(h|wide|widescreen|landscape|16[:/]9|3[:/]2)/i.test(asp)) return "widescreen";
                        if (/^(v|tall|portrait|vertical|2[:/]3|9[:/]16)/i.test(asp)) return "portrait";
                        if (/^(s|sq|square|1[:/]1)/i.test(asp)) return "square";
                    }
                } catch {}
            }
        }
        const arStr = String(part?.style?.aspectRatio || cardEl.style.aspectRatio || "").trim();
        const arMatch = arStr.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
        if (arMatch) {
            const aw = Number(arMatch[1]);
            const ah = Number(arMatch[2]);
            if (Number.isFinite(aw) && Number.isFinite(ah) && aw > 0 && ah > 0) {
                const ratio = aw / ah;
                if (ratio > 1.15) return "widescreen";
                if (ratio < 0.87) return "portrait";
                return "square";
            }
        }
        const wPx = parseFloat(String(part?.style?.width || cardEl.style.width || ""));
        const hPx = parseFloat(String(part?.style?.height || cardEl.style.height || ""));
        if (Number.isFinite(wPx) && Number.isFinite(hPx) && wPx > 0 && hPx > 0 &&
            /px$/i.test(String(part?.style?.width || cardEl.style.width || "")) &&
            /px$/i.test(String(part?.style?.height || cardEl.style.height || ""))) {
            const ratio = wPx / hPx;
            if (ratio > 1.15) return "widescreen";
            if (ratio < 0.87) return "portrait";
            return "square";
        }
        return "square";
    }

    private applyTestImageToCard(cardEl: HTMLElement, part?: any) {
        if (cardEl.querySelector("img.nai-image") || cardEl.querySelector(".nai-preview")) {
            return;
        }
        const existing = cardEl.querySelector<HTMLImageElement>("img.nai-sandbox-test-img");
        const overlay = cardEl.querySelector<HTMLElement>('[data-partid^="nai-phase1-overlay-"]');

        if (!this.useTestImages) {
            if (existing) existing.remove();
            if (overlay && overlay.hasAttribute("data-sandbox-orig-display")) {
                const orig = overlay.getAttribute("data-sandbox-orig-display") || "";
                overlay.style.display = orig;
                overlay.removeAttribute("data-sandbox-orig-display");
            }
            return;
        }

        const aspect = this.classifyCardAspect(cardEl, part);
        const url = this.testImages[aspect];
        const img = existing || document.createElement("img");
        if (!existing) {
            img.className = "nai-sandbox-test-img";
            img.style.position = "absolute";
            img.style.inset = "0";
            img.style.width = "100%";
            img.style.height = "100%";
            img.style.objectFit = "cover";
            img.style.pointerEvents = "none";
            img.style.zIndex = "0";
            img.style.display = "block";
            cardEl.insertBefore(img, cardEl.firstChild);
        }
        if (img.getAttribute("data-aspect") !== aspect) img.setAttribute("data-aspect", aspect);
        if (img.getAttribute("src") !== url) img.src = url;
        img.alt = `Sandbox ${aspect} test image`;

        if (overlay) {
            if (!overlay.hasAttribute("data-sandbox-orig-display")) {
                overlay.setAttribute("data-sandbox-orig-display", overlay.style.display || "");
            }
            overlay.style.display = "none";
        }
    }

    private refreshTestImagesInDom() {
        for (const root of [this.windowsLayer, this.modalsLayer]) {
            root.querySelectorAll<HTMLElement>('[data-partid^="nai-card-"]').forEach((card) => {
                this.applyTestImageToCard(card);
            });
        }
    }

    applyKeyboardViewport(open: boolean) {
        if (!this.mobileProfile.mobile) return;
        if (this.mobileProfile.keyboardMode === "android-resizes-content" && open) {
            const availH = Math.max(220, this.mobileProfile.viewportHeight - this.mobileProfile.keyboardHeightPx);
            for (const w of this.windows.values()) {
                const curH = w.frame.offsetHeight || availH;
                if (curH > availH) w.frame.style.height = `${availH}px`;
                w.frame.style.top = `${Math.max(0, Math.round((availH - Math.min(curH, availH)) / 2))}px`;
            }
        }
    }

    auditMobileDom(): string[] {
        const issues: string[] = [];
        const vw = this.mobileProfile.mobile ? this.mobileProfile.viewportWidth : window.innerWidth;
        const roots = [this.windowsLayer, this.modalsLayer];
        for (const root of roots) {
            root.querySelectorAll<HTMLElement>(".nai-window-frame, .nai-modal-dialog").forEach((box) => {
                const rect = box.getBoundingClientRect();
                if (rect.width > vw + 2) {
                    issues.push(`Overflow: container width ${Math.round(rect.width)}px > viewport ${vw}px`);
                }
                if (box.scrollWidth > box.clientWidth + 2) {
                    issues.push(`Horizontal scroll: scrollWidth ${box.scrollWidth}px > clientWidth ${box.clientWidth}px`);
                }
            });
            root.querySelectorAll<HTMLElement>(".nai-button").forEach((btn) => {
                const r = btn.getBoundingClientRect();
                if (r.width > 0 && r.height > 0 && (r.width < 36 || r.height < 36)) {
                    const label = (btn.textContent || btn.getAttribute("data-partid") || "button").trim().slice(0, 24);
                    issues.push(`Small tap target (${Math.round(r.width)}×${Math.round(r.height)}px): "${label}"`);
                }
            });
            if (this.mobileProfile.minInputFontPx >= 16) {
                root.querySelectorAll<HTMLElement>("input[type='text'], input[type='number'], textarea").forEach((inp) => {
                    const fs = parseFloat(getComputedStyle(inp).fontSize || "0");
                    if (fs > 0 && fs < 16) {
                        issues.push(`iOS auto-zoom risk: input font-size ${fs.toFixed(1)}px < 16px`);
                    }
                });
            }
        }
        return issues.slice(0, 80);
    }

    registerExtensions(scriptId: string, exts: any[]) {
        this.extensions.set(scriptId, Array.isArray(exts) ? exts : []);
        this.renderToolbar();
    }

    clearScriptUi(scriptId: string) {
        this.extensions.delete(scriptId);
        this.renderToolbar();
        for (const [key, w] of [...this.windows.entries()]) {
            if (w.scriptId === scriptId) {
                w.frame.remove();
                this.windows.delete(key);
            }
        }
        for (const m of [...this.modalOrder]) {
            if (m.scriptId === scriptId) {
                m.backdrop.remove();
                this.modals.delete(m.handleId);
            }
        }
        this.modalOrder = this.modalOrder.filter((m) => m.scriptId !== scriptId);
    }

    private renderToolbar() {
        this.toolbarEl.innerHTML = "";
        let count = 0;
        for (const [scriptId, exts] of this.extensions.entries()) {
            for (const ext of exts) {
                if (ext && ext.type === "toolbarButton") {
                    count++;
                    const btn = document.createElement("button");
                    btn.type = "button";
                    btn.className = "nai-toolbar-btn";
                    if (ext.id) btn.setAttribute("data-partid", ext.id);
                    if (ext.iconId) btn.appendChild(createIconSvg(ext.iconId, 14));
                    if (ext.text) {
                        const span = document.createElement("span");
                        span.textContent = ext.text;
                        btn.appendChild(span);
                    }
                    btn.addEventListener("click", () => {
                        if (ext.callback && typeof ext.callback.__naiCb === "string") {
                            this.invokeCb(scriptId, ext.callback.__naiCb, []);
                        }
                    });
                    this.toolbarEl.appendChild(btn);
                }
            }
        }
        this.toolbarEl.style.display = count > 0 ? "flex" : "none";
    }

    private renderPart(part: any, scriptId: string, partCbs: Map<string, string>): HTMLElement {
        if (!part || typeof part !== "object") {
            const fallback = document.createElement("div");
            fallback.textContent = String(part ?? "");
            return fallback;
        }

        const type = String(part.type || "box");
        let el: HTMLElement;

        switch (type) {
            case "row": {
                el = document.createElement("div");
                el.className = "nai-part nai-row";
                if (Array.isArray(part.content)) {
                    for (const child of part.content) el.appendChild(this.renderPart(child, scriptId, partCbs));
                }
                break;
            }
            case "column": {
                el = document.createElement("div");
                el.className = "nai-part nai-column";
                if (Array.isArray(part.content)) {
                    for (const child of part.content) el.appendChild(this.renderPart(child, scriptId, partCbs));
                }
                break;
            }
            case "box": {
                el = document.createElement("div");
                el.className = "nai-part nai-box";
                if (Array.isArray(part.content)) {
                    for (const child of part.content) el.appendChild(this.renderPart(child, scriptId, partCbs));
                }
                break;
            }
            case "text": {
                el = document.createElement("div");
                el.className = "nai-part nai-text";
                el.textContent = part.text !== undefined && part.text !== null ? String(part.text) : "";
                break;
            }
            case "button": {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "nai-part nai-button";
                btn.disabled = !!part.disabled;
                if (part.iconId) btn.appendChild(createIconSvg(part.iconId, 14));
                if (part.text !== undefined && part.text !== null && String(part.text) !== "") {
                    const span = document.createElement("span");
                    span.textContent = String(part.text);
                    btn.appendChild(span);
                }
                const cbId = part.callback && typeof part.callback.__naiCb === "string" ? part.callback.__naiCb : "";
                if (part.id && cbId) partCbs.set(part.id, cbId);
                btn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const activeCb = (part.id && partCbs.get(part.id)) || cbId;
                    if (activeCb && !btn.disabled) {
                        this.invokeCb(scriptId, activeCb, []);
                    }
                });
                el = btn;
                break;
            }
            case "image": {
                const img = document.createElement("img");
                img.className = "nai-part nai-image";
                img.src = typeof part.src === "string" ? part.src : "";
                if (typeof part.alt === "string") img.alt = part.alt;
                el = img;
                break;
            }
            case "textInput": {
                const inp = document.createElement("input");
                inp.type = "text";
                inp.className = "nai-part nai-input";
                if (part.initialValue !== undefined && part.initialValue !== null) inp.value = String(part.initialValue);
                if (typeof part.placeholder === "string") inp.placeholder = part.placeholder;
                inp.disabled = !!part.disabled;
                const cbId = part.onChange && typeof part.onChange.__naiCb === "string" ? part.onChange.__naiCb : "";
                if (part.id && cbId) partCbs.set(part.id, cbId);
                inp.addEventListener("input", () => {
                    const activeCb = (part.id && partCbs.get(part.id)) || cbId;
                    if (activeCb) this.invokeCb(scriptId, activeCb, [inp.value]);
                });
                el = inp;
                break;
            }
            case "multilineTextInput": {
                const ta = document.createElement("textarea");
                ta.className = "nai-part nai-textarea";
                if (part.initialValue !== undefined && part.initialValue !== null) ta.value = String(part.initialValue);
                if (typeof part.placeholder === "string") ta.placeholder = part.placeholder;
                ta.disabled = !!part.disabled;
                const cbId = part.onChange && typeof part.onChange.__naiCb === "string" ? part.onChange.__naiCb : "";
                if (part.id && cbId) partCbs.set(part.id, cbId);
                ta.addEventListener("input", () => {
                    const activeCb = (part.id && partCbs.get(part.id)) || cbId;
                    if (activeCb) this.invokeCb(scriptId, activeCb, [ta.value]);
                });
                el = ta;
                break;
            }
            case "numberInput": {
                const inp = document.createElement("input");
                inp.type = "number";
                inp.className = "nai-part nai-input";
                const initVal = unwrapNum(part.initialValue, NaN);
                inp.value = Number.isNaN(initVal) ? "" : String(initVal);
                if (part.min !== undefined) inp.min = String(part.min);
                if (part.max !== undefined) inp.max = String(part.max);
                if (part.step !== undefined) inp.step = String(part.step);
                if (typeof part.placeholder === "string") inp.placeholder = part.placeholder;
                inp.disabled = !!part.disabled;
                const cbId = part.onChange && typeof part.onChange.__naiCb === "string" ? part.onChange.__naiCb : "";
                if (part.id && cbId) partCbs.set(part.id, cbId);
                inp.addEventListener("input", () => {
                    const activeCb = (part.id && partCbs.get(part.id)) || cbId;
                    if (activeCb) {
                        const v = inp.value.trim() === "" ? { __naiNum: "NaN" } : Number(inp.value);
                        this.invokeCb(scriptId, activeCb, [v]);
                    }
                });
                el = inp;
                break;
            }
            case "checkboxInput": {
                const wrap = document.createElement("label");
                wrap.className = "nai-part nai-checkbox";
                const cb = document.createElement("input");
                cb.type = "checkbox";
                cb.checked = !!part.initialValue;
                cb.disabled = !!part.disabled;
                const textSpan = document.createElement("span");
                textSpan.textContent = typeof part.label === "string" ? part.label : "";
                wrap.appendChild(cb);
                wrap.appendChild(textSpan);
                const cbId = part.onChange && typeof part.onChange.__naiCb === "string" ? part.onChange.__naiCb : "";
                if (part.id && cbId) partCbs.set(part.id, cbId);
                cb.addEventListener("change", () => {
                    const activeCb = (part.id && partCbs.get(part.id)) || cbId;
                    if (activeCb) this.invokeCb(scriptId, activeCb, [cb.checked]);
                });
                el = wrap;
                break;
            }
            case "sliderInput": {
                const wrap = document.createElement("div");
                wrap.className = "nai-part nai-slider";
                if (typeof part.label === "string" && part.label) {
                    const lbl = document.createElement("div");
                    lbl.className = "nai-slider-label";
                    lbl.textContent = part.label;
                    wrap.appendChild(lbl);
                }
                const inp = document.createElement("input");
                inp.type = "range";
                if (part.min !== undefined) inp.min = String(part.min);
                if (part.max !== undefined) inp.max = String(part.max);
                if (part.step !== undefined) inp.step = String(part.step);
                inp.value = String(unwrapNum(part.initialValue, 0));
                inp.disabled = !!part.disabled;
                const cbId = part.onChange && typeof part.onChange.__naiCb === "string" ? part.onChange.__naiCb : "";
                if (part.id && cbId) partCbs.set(part.id, cbId);
                inp.addEventListener("input", () => {
                    const activeCb = (part.id && partCbs.get(part.id)) || cbId;
                    if (activeCb) this.invokeCb(scriptId, activeCb, [Number(inp.value)]);
                });
                wrap.appendChild(inp);
                el = wrap;
                break;
            }
            case "collapsibleSection": {
                const det = document.createElement("details");
                det.className = "nai-part nai-collapsible";
                det.open = !part.initialCollapsed;
                const sum = document.createElement("summary");
                sum.textContent = typeof part.title === "string" ? part.title : "Section";
                det.appendChild(sum);
                const inner = document.createElement("div");
                inner.className = "nai-collapsible-body";
                if (Array.isArray(part.content)) {
                    for (const child of part.content) inner.appendChild(this.renderPart(child, scriptId, partCbs));
                }
                det.appendChild(inner);
                el = det;
                break;
            }
            default: {
                el = document.createElement("div");
                el.className = "nai-part nai-box";
                if (Array.isArray(part.content)) {
                    for (const child of part.content) el.appendChild(this.renderPart(child, scriptId, partCbs));
                }
                break;
            }
        }

        if (typeof part.id === "string" && part.id) {
            el.setAttribute("data-partid", part.id);
        }
        applyStyles(el, part.style);
        if (typeof part.id === "string" && part.id.startsWith("nai-card-")) {
            this.applyTestImageToCard(el, part);
        }
        return el;
    }

    private attachDragAndResize(frame: HTMLElement, titleBar: HTMLElement, enabledResize: boolean) {
        frame.addEventListener("mousedown", () => this.bringToFront(frame));

        titleBar.addEventListener("mousedown", (e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            e.preventDefault();
            this.bringToFront(frame);
            const startX = e.clientX;
            const startY = e.clientY;
            const rect = frame.getBoundingClientRect();
            const onMove = (ev: MouseEvent) => {
                const nx = Math.max(0, Math.min(window.innerWidth - 60, rect.left + (ev.clientX - startX)));
                const ny = Math.max(0, Math.min(window.innerHeight - 40, rect.top + (ev.clientY - startY)));
                frame.style.left = `${nx}px`;
                frame.style.top = `${ny}px`;
            };
            const onUp = () => {
                document.removeEventListener("mousemove", onMove);
                document.removeEventListener("mouseup", onUp);
            };
            document.addEventListener("mousemove", onMove);
            document.addEventListener("mouseup", onUp);
        });

        const dirs = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
        for (const dir of dirs) {
            const handle = document.createElement("div");
            handle.setAttribute("direction", dir);
            handle.className = `nai-resize-handle nai-resize-${dir}`;
            if (!enabledResize) handle.style.pointerEvents = "none";
            handle.addEventListener("mousedown", (e) => {
                if (!enabledResize) return;
                e.preventDefault();
                e.stopPropagation();
                this.bringToFront(frame);
                const startX = e.clientX;
                const startY = e.clientY;
                const r = frame.getBoundingClientRect();
                const onMove = (ev: MouseEvent) => {
                    const dx = ev.clientX - startX;
                    const dy = ev.clientY - startY;
                    let left = r.left;
                    let top = r.top;
                    let width = r.width;
                    let height = r.height;
                    if (dir.includes("e")) width = Math.max(220, r.width + dx);
                    if (dir.includes("s")) height = Math.max(180, r.height + dy);
                    if (dir.includes("w")) {
                        const nw = Math.max(220, r.width - dx);
                        left = r.right - nw;
                        width = nw;
                    }
                    if (dir.includes("n")) {
                        const nh = Math.max(180, r.height - dy);
                        top = r.bottom - nh;
                        height = nh;
                    }
                    frame.style.left = `${left}px`;
                    frame.style.top = `${top}px`;
                    frame.style.width = `${width}px`;
                    frame.style.height = `${height}px`;
                };
                const onUp = () => {
                    document.removeEventListener("mousemove", onMove);
                    document.removeEventListener("mouseup", onUp);
                };
                document.addEventListener("mousemove", onMove);
                document.addEventListener("mouseup", onUp);
            });
            frame.appendChild(handle);
        }
    }

    openWindow(scriptId: string, opts: any, scope: string): { handleId: string; id: string } {
        const windowId = String((opts && opts.id) || `win-${this.windowSeq}`);
        const key = `${scriptId}::${windowId}`;
        const existing = this.windows.get(key);

        if (existing) {
            const oldScope = existing.scope;
            existing.scope = scope;
            existing.handleId = `win_${this.windowSeq++}`;
            existing.partCbs.clear();
            existing.titleEl.textContent = String(opts?.title || "Window");
            existing.bodyEl.innerHTML = "";
            if (Array.isArray(opts?.content)) {
                for (const p of opts.content) {
                    existing.bodyEl.appendChild(this.renderPart(p, scriptId, existing.partCbs));
                }
            }
            this.bringToFront(existing.frame);
            if (oldScope && oldScope !== scope) this.releaseScope(scriptId, oldScope);
            // Do not report the old handle as closed. NovelAI does not do it when a script opens
            // the same window id again (checked 2026-12-20). NAIPhone would think that the phone closed.
            return { handleId: existing.handleId, id: windowId };
        }

        const handleId = `win_${this.windowSeq++}`;
        const frame = document.createElement("div");
        frame.className = "nai-window-frame";
        const w = this.mobileProfile.mobile ? Math.min(Number(opts?.defaultWidth) || 380, this.mobileProfile.viewportWidth) : (Number(opts?.defaultWidth) || 380);
        const h = this.mobileProfile.mobile ? Math.min(Number(opts?.defaultHeight) || 600, this.mobileProfile.viewportHeight) : (Number(opts?.defaultHeight) || 600);
        frame.style.width = `${w}px`;
        frame.style.height = `${h}px`;
        frame.style.left = `${Math.max(0, Math.round((window.innerWidth - w) / 2 + (this.mobileProfile.mobile ? 0 : 120)))}px`;
        frame.style.top = `${Math.max(0, Math.round((window.innerHeight - h) / 2))}px`;

        const innerWrap = document.createElement("div");
        innerWrap.className = "nai-window-inner";

        const titleBar = document.createElement("div");
        titleBar.className = "nai-window-titlebar";

        const titleEl = document.createElement("div");
        titleEl.className = "nai-window-title";
        titleEl.textContent = String(opts?.title || "Window");

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "nai-window-close";
        closeBtn.setAttribute("aria-label", "Close window");
        closeBtn.appendChild(createIconSvg("x", 15));
        closeBtn.addEventListener("click", () => this.closeWindowByKey(key));

        titleBar.appendChild(titleEl);
        titleBar.appendChild(closeBtn);

        const bodyEl = document.createElement("div");
        bodyEl.className = "nai-window-body";

        innerWrap.appendChild(titleBar);
        innerWrap.appendChild(bodyEl);
        frame.appendChild(innerWrap);

        // Add NovelAI-compatible resize handles (<div direction="n|s|e|w|ne|nw|se|sw">).
        this.attachDragAndResize(frame, titleBar, opts?.resizable !== false);

        const partCbs = new Map<string, string>();
        if (Array.isArray(opts?.content)) {
            for (const p of opts.content) {
                bodyEl.appendChild(this.renderPart(p, scriptId, partCbs));
            }
        }

        this.windowsLayer.appendChild(frame);
        this.bringToFront(frame);

        this.windows.set(key, {
            scriptId,
            windowId,
            handleId,
            scope,
            frame,
            titleEl,
            bodyEl,
            partCbs
        });

        return { handleId, id: windowId };
    }

    updateWindow(scriptId: string, handleId: string, nextOpts: any, scope: string) {
        for (const w of this.windows.values()) {
            if (w.scriptId === scriptId && w.handleId === handleId) {
                if (nextOpts?.title !== undefined) w.titleEl.textContent = String(nextOpts.title);
                if (Array.isArray(nextOpts?.content)) {
                    const oldScope = w.scope;
                    w.scope = scope;
                    w.partCbs.clear();
                    w.bodyEl.innerHTML = "";
                    for (const p of nextOpts.content) {
                        w.bodyEl.appendChild(this.renderPart(p, scriptId, w.partCbs));
                    }
                    if (oldScope && oldScope !== scope) this.releaseScope(scriptId, oldScope);
                }
                return;
            }
        }
    }

    closeWindow(handleId: string) {
        for (const [key, w] of this.windows.entries()) {
            if (w.handleId === handleId) {
                this.closeWindowByKey(key);
                return;
            }
        }
    }

    private closeWindowByKey(key: string) {
        const w = this.windows.get(key);
        if (!w) return;
        this.windows.delete(key);
        w.frame.remove();
        this.releaseScope(w.scriptId, w.scope);
        this.handleClosed(w.scriptId, w.handleId);
    }

    openModal(scriptId: string, opts: any, scope: string): { handleId: string } {
        const handleId = `modal_${this.modalSeq++}`;
        const backdrop = document.createElement("div");
        backdrop.className = "nai-modal-backdrop";

        const dialog = document.createElement("div");
        const size = String(opts?.size || "medium");
        dialog.className = `nai-modal-dialog nai-modal-${size}`;

        const header = document.createElement("div");
        header.className = "nai-modal-header";

        const titleEl = document.createElement("div");
        titleEl.className = "nai-modal-title";
        titleEl.textContent = String(opts?.title || "");

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "nai-window-close";
        closeBtn.setAttribute("aria-label", "Close modal");
        closeBtn.appendChild(createIconSvg("x", 15));
        closeBtn.addEventListener("click", () => this.closeModal(handleId));

        header.appendChild(titleEl);
        header.appendChild(closeBtn);

        const bodyEl = document.createElement("div");
        bodyEl.className = "nai-modal-body";

        const partCbs = new Map<string, string>();
        if (Array.isArray(opts?.content)) {
            for (const p of opts.content) {
                bodyEl.appendChild(this.renderPart(p, scriptId, partCbs));
            }
        }

        dialog.appendChild(header);
        dialog.appendChild(bodyEl);
        backdrop.appendChild(dialog);
        backdrop.addEventListener("mousedown", (e) => {
            if (e.target === backdrop) this.closeModal(handleId);
        });

        this.modalsLayer.appendChild(backdrop);
        this.bringToFront(backdrop);

        const live: LiveModal = { scriptId, handleId, scope, backdrop, dialog, titleEl, bodyEl, partCbs };
        this.modals.set(handleId, live);
        this.modalOrder.push(live);
        return { handleId };
    }

    updateModal(scriptId: string, handleId: string, nextOpts: any, scope: string) {
        const m = this.modals.get(handleId);
        if (!m || m.scriptId !== scriptId) return;
        if (nextOpts?.title !== undefined) m.titleEl.textContent = String(nextOpts.title);
        if (Array.isArray(nextOpts?.content)) {
            const oldScope = m.scope;
            m.scope = scope;
            m.partCbs.clear();
            m.bodyEl.innerHTML = "";
            for (const p of nextOpts.content) {
                m.bodyEl.appendChild(this.renderPart(p, scriptId, m.partCbs));
            }
            if (oldScope && oldScope !== scope) this.releaseScope(scriptId, oldScope);
        }
    }

    closeModal(handleId: string) {
        const m = this.modals.get(handleId);
        if (!m) return;
        this.modals.delete(handleId);
        this.modalOrder = this.modalOrder.filter((x) => x.handleId !== handleId);
        m.backdrop.remove();
        this.releaseScope(m.scriptId, m.scope);
        this.handleClosed(m.scriptId, m.handleId);
    }

    updateParts(scriptId: string, parts: any[]) {
        if (!Array.isArray(parts)) return;
        for (const patch of parts) {
            if (!patch || typeof patch.id !== "string") continue;
            const selector = `[data-partid="${CSS.escape(patch.id)}"]`;
            const targets: Array<{ el: HTMLElement; partCbs: Map<string, string> }> = [];
            for (const w of this.windows.values()) {
                const found = w.bodyEl.querySelector(selector) as HTMLElement | null;
                if (found) targets.push({ el: found, partCbs: w.partCbs });
            }
            for (const m of this.modals.values()) {
                const found = m.bodyEl.querySelector(selector) as HTMLElement | null;
                if (found) targets.push({ el: found, partCbs: m.partCbs });
            }
            for (const { el, partCbs } of targets) {
                if (patch.text !== undefined) {
                    if (el.tagName === "BUTTON") {
                        const span = el.querySelector("span");
                        if (span) span.textContent = String(patch.text);
                        else {
                            const s = document.createElement("span");
                            s.textContent = String(patch.text);
                            el.appendChild(s);
                        }
                    } else {
                        el.textContent = String(patch.text);
                    }
                }
                if (patch.src !== undefined && el instanceof HTMLImageElement) {
                    el.src = String(patch.src);
                }
                if (patch.disabled !== undefined && ("disabled" in el)) {
                    (el as HTMLButtonElement | HTMLInputElement).disabled = !!patch.disabled;
                }
                if (patch.initialValue !== undefined) {
                    if (el instanceof HTMLInputElement) {
                        if (el.type === "checkbox") el.checked = !!patch.initialValue;
                        else {
                            const v = unwrapNum(patch.initialValue, NaN);
                            el.value = el.type === "number"
                                ? (Number.isNaN(v) ? "" : String(v))
                                : String(patch.initialValue);
                        }
                    } else if (el instanceof HTMLTextAreaElement) {
                        el.value = String(patch.initialValue);
                    }
                }
                if (patch.style) applyStyles(el, patch.style);
                if (patch.callback && typeof patch.callback.__naiCb === "string") {
                    partCbs.set(patch.id, patch.callback.__naiCb);
                }
                if (patch.onChange && typeof patch.onChange.__naiCb === "string") {
                    partCbs.set(patch.id, patch.onChange.__naiCb);
                }
                if (Array.isArray(patch.content)) {
                    el.innerHTML = "";
                    for (const child of patch.content) {
                        el.appendChild(this.renderPart(child, scriptId, partCbs));
                    }
                }
                if (patch.id.startsWith("nai-card-")) {
                    this.applyTestImageToCard(el, patch);
                } else if (patch.id.startsWith("nai-meta-")) {
                    const card = el.closest<HTMLElement>('[data-partid^="nai-card-"]');
                    if (card) this.applyTestImageToCard(card);
                }
            }
        }
    }

    toast(message: string, opts: { type?: string; duration?: number } = {}) {
        const t = document.createElement("div");
        const kind = opts.type || "info";
        t.className = `nai-toast nai-toast-${kind}`;
        t.textContent = String(message || "");
        t.addEventListener("click", () => t.remove());
        this.toastLayer.appendChild(t);
        const ms = Number(opts.duration) > 0 ? Number(opts.duration) : 4500;
        setTimeout(() => t.remove(), ms);
    }
}
