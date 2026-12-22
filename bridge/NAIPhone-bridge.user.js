// ==UserScript==
// @name         NAI V4.5 Chat Simulator Bridge
// @namespace    http://tampermonkey.net/
// @version      8.4.43
// @description  Generates NAI V4.5 images for Chat Simulator. Reads metadata from hidden DOM nodes, injects results back into bubbles. Also paints Camera snapshots into the story and plays the phone sounds (the Story Painter, built in since 8.4.26).
// @match        https://novelai.net/*
// @grant        none
// @license      MIT
// @require      https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js
// @updateURL    https://mpotts93.github.io/NAIPhone/latest/NAIPhone-bridge.user.js
// @downloadURL  https://mpotts93.github.io/NAIPhone/latest/NAIPhone-bridge.user.js
// ==/UserScript==

// 8.4.29: Tampermonkey updates the bridge from @updateURL / @downloadURL, once a
// day by default, when the @version there is higher. The link points at GitHub
// Pages: the workflow .github/workflows/pages.yml copies the bridge out of each
// new release zip to that place. So the release zip must hold this file under
// the exact name "NAIPhone-bridge.user.js". The workflow
// writes the address of its own Pages site into the two links of its copy, so a
// bridge that you install from a repo gets its updates from that repo. Tampermonkey
// takes only one address. The repo list of the phone (8.4.30, Settings > Updates)
// does not change it, so updateCheck below looks in the repos of that list.

/* global JSZip */

(function () {
    'use strict';

    const JPEG_QUALITY = 0.72;
    const CACHE_MAX    = 200;   // max number of JPEG previews kept in IDB; ~150 KB each ≈ 30 MB
    const DEBUG = false; // set to false in production

    // When false, images with status="pending" but no cached preview are NOT auto-generated
    // on page load. This prevents hammering the API when opening a story with many old image messages.
    // The user can still generate them manually via the "👁️ View Image" button.
    const AUTO_RESTORE_ON_LOAD = false;

    if (window.__naiBridgeLoaded) { console.log('[NAI Bridge] Already loaded.'); return; }
    window.__naiBridgeLoaded = true;

    // 8.4.39: @match covers novelai.net/* so SPA navigation from home/login into /stories
    // still loads the bridge on mobile Firefox. Wait until the URL is /stories* before booting.
    function runOnStories(fn) {
        const onStories = () => /^\/stories(?:\/|$)/i.test(String(location.pathname || ''));
        if (onStories()) { fn(); return; }
        let started = false;
        const check = () => {
            if (started || !onStories()) return;
            started = true;
            clearInterval(timer);
            window.removeEventListener('popstate', check);
            fn();
        };
        const timer = setInterval(check, 500);
        window.addEventListener('popstate', check);
    }

    runOnStories(function () {

    // Survive re-injection by storing state on window
    if (!window.__naiBridgeInProgress)   window.__naiBridgeInProgress   = new Set();
    if (!window.__naiBridgeRetryPending) window.__naiBridgeRetryPending = new Set();
    if (!window.__naiBridgeAutoviewQueued) window.__naiBridgeAutoviewQueued = new Set();
    if (!window.__naiBridgeMemPreview) window.__naiBridgeMemPreview = new Map();
    if (!window.__naiBridgeRecentDoneAt) window.__naiBridgeRecentDoneAt = new Map();
    if (window.__naiGenLockToastShown === undefined) window.__naiGenLockToastShown = false;
    const inProgress   = window.__naiBridgeInProgress;
    const retryPending = window.__naiBridgeRetryPending;
    const autoviewQueued = window.__naiBridgeAutoviewQueued;
    const memPreview = window.__naiBridgeMemPreview;
    const recentDoneAt = window.__naiBridgeRecentDoneAt;

    const AUTO_REGEN_COOLDOWN_MS = 6000;

    function markRecentDone(msgId) {
        if (!msgId) return;
        recentDoneAt.set(msgId, Date.now());
    }

    function isRecentDone(msgId) {
        if (!msgId) return false;
        const ts = recentDoneAt.get(msgId);
        if (!ts) return false;
        if ((Date.now() - ts) > AUTO_REGEN_COOLDOWN_MS) {
            recentDoneAt.delete(msgId);
            return false;
        }
        return true;
    }

    // ── Toast ─────────────────────────────────────────────────────────────────
    function toast(msg, color, duration) {
        const el = document.createElement('div');
        el.textContent = '[NAI] ' + msg;
        el.style.cssText = [
            'position:fixed', 'bottom:' + (60 + (window.__naiToastCount || 0) * 42) + 'px',
            'right:16px', 'z-index:999999', 'background:' + (color || '#1a1a2e'),
            'color:#fff', 'padding:8px 14px', 'border-radius:8px',
            'font-size:13px', 'font-family:monospace', 'max-width:420px',
            'word-break:break-all', 'box-shadow:0 2px 12px rgba(0,0,0,0.6)', 'transition:opacity 0.4s'
        ].join(';');
        window.__naiToastCount = (window.__naiToastCount || 0) + 1;
        document.body.appendChild(el);
        const delay = duration || 6000;
        setTimeout(() => {
            el.style.opacity = '0';
            setTimeout(() => { el.remove(); window.__naiToastCount = Math.max(0, (window.__naiToastCount || 1) - 1); }, 400);
        }, delay);
        console.log('[NAI Bridge]', msg);
    }
    function dbg(msg) { if (DEBUG) toast('[DBG] ' + msg, '#1e3a5f', 3000); }

    // ── Document title activity indicator during image generation ───────────
    const TITLE_SPINNER_FRAMES = ['◱', '◰', '◳', '◲'];

    function startTitleSpinner() {
        if (window.__naiTitleSpinnerRefCount === undefined) window.__naiTitleSpinnerRefCount = 0;
        if (window.__naiTitleSpinnerFrameIndex === undefined) window.__naiTitleSpinnerFrameIndex = 0;
        if (window.__naiTitleSpinnerBaseTitle === undefined) window.__naiTitleSpinnerBaseTitle = '';
        if (window.__naiTitleSpinnerTimer === undefined) window.__naiTitleSpinnerTimer = null;

        window.__naiTitleSpinnerRefCount += 1;
        if (window.__naiTitleSpinnerRefCount > 1) return;

        window.__naiTitleSpinnerBaseTitle = String(document.title || 'NovelAI');
        window.__naiTitleSpinnerFrameIndex = 0;

        const tick = () => {
            const frame = TITLE_SPINNER_FRAMES[window.__naiTitleSpinnerFrameIndex % TITLE_SPINNER_FRAMES.length];
            window.__naiTitleSpinnerFrameIndex += 1;
            document.title = `${frame} ${window.__naiTitleSpinnerBaseTitle}`;
        };

        tick();
        window.__naiTitleSpinnerTimer = setInterval(tick, 250);
    }

    function stopTitleSpinner() {
        if (window.__naiTitleSpinnerRefCount === undefined) window.__naiTitleSpinnerRefCount = 0;
        window.__naiTitleSpinnerRefCount = Math.max(0, window.__naiTitleSpinnerRefCount - 1);
        if (window.__naiTitleSpinnerRefCount > 0) return;

        if (window.__naiTitleSpinnerTimer) {
            clearInterval(window.__naiTitleSpinnerTimer);
            window.__naiTitleSpinnerTimer = null;
        }

        if (typeof window.__naiTitleSpinnerBaseTitle === 'string' && window.__naiTitleSpinnerBaseTitle) {
            document.title = window.__naiTitleSpinnerBaseTitle;
        }
    }

    async function withTitleSpinner(task) {
        startTitleSpinner();
        try {
            return await task();
        } finally {
            stopTitleSpinner();
        }
    }

    function syncStripedButtonVars(btn) {
        if (!(btn instanceof HTMLElement)) return;
        const cs = window.getComputedStyle(btn);
        const bg = cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : '#1a3d1a';
        const border = cs.borderColor && cs.borderColor !== 'rgba(0, 0, 0, 0)' ? cs.borderColor : bg;

        // Soft stripe color: same border hue, but half-transparent per UX request.
        const borderSoft = (() => {
            const m = border.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
            if (!m) return 'rgba(45,125,45,0.5)';
            const r = Math.max(0, Math.min(255, Math.round(Number(m[1]))));
            const g = Math.max(0, Math.min(255, Math.round(Number(m[2]))));
            const b = Math.max(0, Math.min(255, Math.round(Number(m[3]))));
            return `rgba(${r}, ${g}, ${b}, 0.5)`;
        })();

        // Size-aware stripe geometry to reduce shimmer/pixel jitter on different button sizes.
        const rect = btn.getBoundingClientRect();
        const minSide = Math.max(1, Math.min(rect.width || 0, rect.height || 0));
        const stripeSize = Math.max(4, Math.min(8, Math.round(minSide / 6)));
        const stripePeriod = stripeSize * 2;
            const projectedPeriodX = stripePeriod / 0.81915204428; // sin(55deg) — horizontal repeat of -55deg gradient
        const cycles = Math.max(1, Math.round((rect.width || 24) / projectedPeriodX));
        const shift = Math.max(projectedPeriodX, Math.round(cycles * projectedPeriodX));

        btn.style.setProperty('--nai-btn-bg', bg);
        btn.style.setProperty('--nai-btn-border', border);
        btn.style.setProperty('--nai-btn-border-soft', borderSoft);
        btn.style.setProperty('--nai-stripe-size', `${stripeSize}px`);
        btn.style.setProperty('--nai-stripe-shift', `${shift}px`);
    }

    // ── Styles ────────────────────────────────────────────────────────────────
    function injectStyles() {
        if (document.getElementById('nai-bridge-styles')) return;
        const s = document.createElement('style');
        s.id = 'nai-bridge-styles';
        s.textContent = `
        /* 8.4.24: Mapr pin drag (9.1.9: the merged remote 8.4.23 holds the device voices). Only in Pin mode, where Mapr adds mapr-drop-pin. */
        [data-partid="mapr-canvas-box"]:has([data-partid="mapr-drop-pin"]) [data-partid^="mapr-pin-"] {
            cursor: grab !important;
            touch-action: none !important;
            user-select: none !important;
        }
        [data-partid^="mapr-pin-"].nai-pin-dragging {
            cursor: grabbing !important;
            opacity: 0.85 !important;
            z-index: 20 !important;
            transition: none !important;
        }
        .nai-generating {
            animation: nai-generate-pulse 1.15s ease-in-out infinite !important;
            outline: none !important;
        }
        @keyframes nai-generate-pulse {
            0%, 100% { box-shadow: 0 0 0 1px rgba(99,102,241,0.55), 0 0 10px rgba(99,102,241,0.35); }
            50%      { box-shadow: 0 0 0 1px rgba(236,72,153,0.65), 0 0 16px rgba(236,72,153,0.45); }
        }
        @keyframes nai-lustron-generate-pulse {
            0%, 100% { box-shadow: 0 0 0 1px rgba(220,80,100,0.55), 0 0 10px rgba(255,140,155,0.35); }
            50%      { box-shadow: 0 0 0 1px rgba(255,120,140,0.75), 0 0 16px rgba(255,160,175,0.5); }
        }
        /* 8.4.26: a pace bar for external apps. A script cannot define keyframes, but an
           inline style can name these. The knob is position:absolute, 30% of its track's
           height, and moves from the top to the bottom and back in one cycle:
           animation: nai-pace-bar <cycle>s ease-in-out infinite. */
        @keyframes nai-pace-bar {
            0%, 100% { top: 0%; }
            50%      { top: 70%; }
        }
        [data-partid^="lustron-post-"] [data-partid^="nai-card-"].nai-generating {
            animation: none !important;
            box-shadow: none !important;
            outline: none !important;
        }
        [data-partid^="lustron-post-"] .nai-spinner .ndot {
            fill: rgba(255, 150, 165, 0.92) !important;
        }
        [data-partid^="lustron-post-"] {
            flex-shrink: 0 !important;
            min-height: auto !important;
        }
        [data-partid^="lustron-post-"] [data-partid^="nai-card-"],
        [data-partid^="lustron-post-"] [data-partid^="lustron-post-image-lock-"] {
            border-radius: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            flex-shrink: 0 !important;
            position: relative !important;
        }
        [data-partid^="lustron-post-"] [data-partid^="nai-card-"] img,
        [data-partid^="lustron-post-"] [data-partid^="nai-card-"] .nai-preview {
            border-radius: 0 !important;
            position: absolute !important;
            top: 0 !important;
            left: 0 !important;
            inset: 0 !important;
            width: 100% !important;
            height: 100% !important;
            max-width: 100% !important;
            object-fit: cover !important;
            display: block !important;
        }
        [data-partid^="lustron-post-"] [data-partid^="nai-btn-aspect-"],
        [data-partid^="lustron-post-"] [data-partid^="nai-btn-gen-"],
        [data-partid^="lustron-post-"] [data-partid^="nai-btn-dl-"],
        [data-partid^="lustron-post-"] [data-partid^="nai-meta-"] {
            color: #ffffff !important;
            background: transparent !important;
            filter: drop-shadow(0 0 2px rgba(0,0,0,1)) !important;
        }
        [data-partid^="lustron-poll-opt-btn-"] {
            background-color: #ffffff !important;
            background-image: linear-gradient(90deg, rgba(239,180,180,1) 0%, rgba(239,180,180,1) 100%) !important;
            background-repeat: no-repeat !important;
            background-size: 0% 100% !important;
            background-position: left center !important;
            color: rgb(160, 60, 60) !important;
            transition: background-size 520ms cubic-bezier(0.445, 0.050, 0.550, 0.950), color 360ms cubic-bezier(0.445, 0.050, 0.550, 0.950) !important;
        }
        [data-partid^="lustron-poll-opt-btn-"]:hover {
            background-size: 100% 100% !important;
            color: #DC143C !important;
        }
        @keyframes bloomr-heartbeat {
            0%, 100% { transform: scale(1); }
            30% { transform: scale(1.06); }
            55% { transform: scale(0.98); }
            75% { transform: scale(1.04); }
        }
        @keyframes bloomr-sway {
            0%, 100% { transform: rotate(-3deg); }
            50% { transform: rotate(3deg); }
        }
        @keyframes nai-bloomr-x-bounce-turn {
            0% { transform: rotate(0deg) scale(1); }
            55% { transform: rotate(96deg) scale(0.92); }
            78% { transform: rotate(86deg) scale(1.08); }
            100% { transform: rotate(90deg) scale(1); }
        }
        @keyframes nai-bloomr-heart-doublebeat {
            0%, 100% { transform: scale(1); box-shadow: 0 0 10px rgba(255, 80, 148, 0.24); }
            14% { transform: scale(1.16); box-shadow: 0 0 20px rgba(255, 80, 148, 0.48); }
            24% { transform: scale(1); box-shadow: 0 0 12px rgba(255, 80, 148, 0.28); }
            36% { transform: scale(1.1); box-shadow: 0 0 18px rgba(255, 80, 148, 0.42); }
            48% { transform: scale(1); box-shadow: 0 0 10px rgba(255, 80, 148, 0.24); }
        }
        @keyframes nai-bloomr-heart-particle-left {
            0% { transform: translate(-2px, 0) scale(0.8); opacity: 0; }
            15% { opacity: 0.85; }
            100% { transform: translate(-26px, -36px) scale(0.35); opacity: 0; }
        }
        @keyframes nai-bloomr-heart-particle-right {
            0% { transform: translate(2px, 0) scale(0.8); opacity: 0; }
            15% { opacity: 0.85; }
            100% { transform: translate(26px, -36px) scale(0.35); opacity: 0; }
        }
        @keyframes nai-bloomr-heart-click {
            0% { transform: scale(1); }
            10% { transform: scale(1.5); }
            24% { transform: scale(1.2); }
            34% { transform: scale(1.2); }
            44% { transform: scale(1.38); }
            54% { transform: scale(1.15); }
            64% { transform: scale(1.3); }
            74% { transform: scale(1.08); }
            100% { transform: scale(1); }
        }
        @keyframes nai-bloomr-mail-buzz {
            0%, 56%, 100% { transform: translateX(0) rotate(0deg); }
            62% { transform: translateX(-2px) rotate(-6deg); }
            68% { transform: translateX(2px) rotate(6deg); }
            74% { transform: translateX(-2px) rotate(-5deg); }
            80% { transform: translateX(2px) rotate(5deg); }
        }
        @keyframes nai-bloomr-view-heart-float {
            0% { transform: translate3d(0, 0, 0); opacity: 1; }
            100% { transform: translate3d(0, -120px, 0); opacity: 0; }
        }
        [data-partid^="bloomr_browse_view_img_"] img,
        .bloomr-browse-img {
            image-rendering: auto !important;
            -ms-interpolation-mode: bicubic !important;
            backface-visibility: hidden !important;
            transform: translateZ(0) !important;
        }
        .nai-bloomr-x-btn { transition: transform 160ms ease !important; }
        .nai-bloomr-x-btn:hover { animation: nai-bloomr-x-bounce-turn 260ms ease-out forwards !important; }
        .nai-bloomr-swipe-btn { transition: background 180ms ease !important; }
        .nai-bloomr-swipe-btn:hover { background: linear-gradient(to right, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.04) 100%) !important; }
        .nai-bloomr-heart-btn { transition: transform 140ms ease !important; position: relative !important; overflow: visible !important; }
        .nai-bloomr-heart-btn:hover { animation: nai-bloomr-heart-doublebeat 900ms ease-in-out infinite !important; }
        .nai-bloomr-heart-btn.nai-heart-clicked { animation: nai-bloomr-heart-click 1240ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards !important; }
        .nai-bloomr-heart-btn::before,
        .nai-bloomr-heart-btn::after {
            content: '♥';
            position: absolute;
            bottom: 36%;
            left: 50%;
            color: rgba(255, 130, 180, 0.88);
            font-size: 0.62em;
            pointer-events: none;
            opacity: 0;
        }
        .nai-bloomr-heart-btn:hover::before { animation: nai-bloomr-heart-particle-left 900ms ease-out infinite !important; }
        .nai-bloomr-heart-btn:hover::after { animation: nai-bloomr-heart-particle-right 900ms ease-out infinite !important; }
        .nai-bloomr-mail-btn { transition: transform 140ms ease !important; }
        .nai-bloomr-mail-btn:hover { animation: nai-bloomr-mail-buzz 1.25s linear infinite !important; }
        @keyframes nai-bloomr-fire-hover {
            0% { transform: scale(1) rotate(0deg); }
            50% { transform: scale(1.18) rotate(-8deg); }
            100% { transform: scale(1.12) rotate(-4deg); }
        }
        @keyframes nai-clickr-jackpot-pop {
            0% { transform: translate(-50%, -50%) scale(0.15) rotate(-8deg); opacity: 0; filter: brightness(1.4); }
            12% { transform: translate(-50%, -50%) scale(1.35) rotate(6deg); opacity: 1; filter: brightness(1.8); }
            22% { transform: translate(-50%, -50%) scale(1.15) rotate(-5deg); opacity: 1; }
            32% { transform: translate(-50%, -50%) scale(1.28) rotate(4deg); opacity: 1; }
            42% { transform: translate(-50%, -50%) scale(1.18) rotate(-3deg); opacity: 1; }
            52% { transform: translate(-50%, -50%) scale(1.25) rotate(2deg); opacity: 1; }
            72% { transform: translate(-50%, -50%) scale(1.22) rotate(-1deg); opacity: 1; }
            88% { transform: translate(-50%, -50%) scale(1.3) rotate(0deg); opacity: 0.85; }
            100% { transform: translate(-50%, -50%) scale(0.05) rotate(12deg); opacity: 0; filter: brightness(2); }
        }
        @keyframes nai-clickr-jackpot-rainbow {
            0% { background-position: 0% 50%; }
            100% { background-position: 200% 50%; }
        }
        @keyframes nai-clickr-confetti-fall {
            0% { transform: translate3d(0, 0, 0) rotate(0deg); opacity: 1; }
            100% { transform: translate3d(var(--nai-confetti-dx, 0px), var(--nai-confetti-dy, 120px), 0) rotate(var(--nai-confetti-spin, 360deg)); opacity: 0; }
        }
        .nai-clickr-jackpot-overlay {
            position: fixed;
            left: 50%;
            top: 42%;
            transform: translate(-50%, -50%);
            z-index: 10050;
            pointer-events: none;
            font-size: clamp(42px, 9vw, 72px);
            font-weight: 900;
            letter-spacing: 0.08em;
            line-height: 1;
            text-transform: uppercase;
            white-space: nowrap;
            background: linear-gradient(90deg, #ff0000, #ff9900, #ffff00, #00ff00, #00ffff, #0066ff, #cc00ff, #ff0000);
            background-size: 200% auto;
            -webkit-background-clip: text;
            background-clip: text;
            color: transparent;
            -webkit-text-fill-color: transparent;
            text-shadow: none;
            filter: drop-shadow(0 0 12px rgba(255,255,255,0.55)) drop-shadow(0 4px 18px rgba(0,0,0,0.45));
            animation: nai-clickr-jackpot-pop 2s cubic-bezier(0.34, 1.56, 0.64, 1) forwards,
                       nai-clickr-jackpot-rainbow 0.8s linear infinite;
        }
        .nai-bloomr-fire-btn { transition: transform 160ms ease !important; transform-origin: center center !important; }
        .nai-bloomr-fire-btn:hover { animation: nai-bloomr-fire-hover 180ms ease-out forwards !important; }
        .nai-bloomr-update-spice-row { margin: 0 !important; }
        .nai-bloomr-update-names-list { gap: 2px !important; }
        .nai-gen-striped {
            --nai-stripe-bg: var(--nai-btn-bg, #1a3d1a);
            --nai-stripe-border: var(--nai-btn-border, #2d7a2d);
            --nai-stripe-border-soft: var(--nai-btn-border-soft, rgba(45,125,45,0.5));
            --nai-stripe-size: 6px;
                --nai-stripe-shift: 44px;
            animation: nai-stripes 3.12s linear infinite !important;
            outline: none !important;
            box-shadow: none !important;
            border-color: var(--nai-stripe-border) !important;
            background-color: var(--nai-stripe-bg) !important;
            will-change: background-position !important;
            backface-visibility: hidden !important;
            transform: translateZ(0) !important;
            image-rendering: auto !important;
            background-image: repeating-linear-gradient(
                -55deg,
                var(--nai-stripe-bg) 0 var(--nai-stripe-size),
                var(--nai-stripe-border-soft) var(--nai-stripe-size) calc(var(--nai-stripe-size) * 2)
            ) !important;
            background-size: var(--nai-stripe-shift) 100% !important;
        }
        @keyframes nai-stripes {
            0% { background-position: 0 0; }
            100% { background-position: var(--nai-stripe-shift) 0; }
        }
.nai-avatar-gen {
    animation: nai-avatar-pulse 1.2s ease-in-out infinite !important;
    outline: none !important;
}
@keyframes nai-avatar-pulse {
    0%, 100% { box-shadow: 0 0 0 2px #6366f1, 0 0 8px rgba(99,102,241,0.5); }
    50%       { box-shadow: 0 0 0 2px #ec4899, 0 0 16px rgba(236,72,153,0.6); }
}
@keyframes nai-header-avatar-radius-bounce {
    0% { border-radius: 50%; }
    70% { border-radius: 15%; }
    100% { border-radius: 25%; }
}
[data-partid="chat-sim-header-row"] img {
    border-radius: 50%;
    transition: border-radius 360ms cubic-bezier(0.22, 1, 0.36, 1);
    will-change: border-radius !important;
}
.nai-emoji-btn {
    transition: transform 0.15s ease !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
}
.nai-emoji-btn:hover { transform: scale(1.35) rotate(8deg) !important; }
.nai-kaomoji-btn {
    transition: transform 0.15s ease !important;
    transform-origin: center center !important;
}
.nai-kaomoji-btn:hover { transform: scale(1.10) rotate(4deg) !important; }
.nai-img-btn {
    transition: background-color 0.15s ease, filter 0.15s ease !important;
}
.nai-img-btn:hover { background-color: #484854 !important; filter: brightness(1.10) !important; }
/* Input overlay buttons (☺ emoji and paperclip) — white on hover */
[data-partid="chat-sim-send-btn"] ~ button,
button[style*="marginLeft: \"-60px\""],
button[style*="marginLeft: \"-10px\""] {
    transition: opacity 0.2s ease, color 0.2s ease !important;
}
/* Target by approximate overlay style — marginLeft negative = input overlay */
.nai-input-overlay {
    transition: transform 0.15s ease, opacity 0.2s ease, color 0.2s ease, filter 0.15s ease !important;
    transform-origin: center center !important;
}
.nai-input-overlay:hover {
    opacity: 1 !important;
    color: white !important;
    transform: scale(1.18) !important;
    filter: brightness(1.12) !important;
}
.nai-scrollr-action-btn,
.nai-close-btn {
    transition: transform 0.15s ease, opacity 0.2s ease, color 0.2s ease, filter 0.15s ease !important;
    transform-origin: center center !important;
}
.nai-close-btn:hover {
    opacity: 0.8 !important;
    color: white !important;
    transform: scale(1.2) !important;
    filter: brightness(1.15) !important;
}
.nai-play-btn {
    transition: transform 0.15s ease, opacity 0.2s ease, filter 0.15s ease !important;
    transform-origin: center center !important;
}
.nai-play-btn:hover {
    opacity: 1 !important;
    transform: scale(1.5) !important;
    filter: brightness(1.12) !important;
}
.nai-scrollr-action-btn,
.nai-scrollr-comment-action-btn {
    transition: transform 0.15s ease, opacity 0.15s ease, filter 0.15s ease !important;
    transform-origin: center center !important;
}
.nai-scrollr-action-btn:hover,
.nai-scrollr-comment-action-btn:hover {
    transform: scale(1.18) !important;
    filter: brightness(1.12) !important;
}
.nai-scrollr-comment-smile {
    transition: opacity 0.2s ease, color 0.2s ease !important;
}
.nai-scrollr-comment-smile:hover {
    opacity: 1 !important;
    color: white !important;
}
.nai-scrollr-comment-send {
    transition: transform 0.15s ease, color 0.2s ease, filter 0.15s ease !important;
    transform-origin: center center !important;
}
.nai-scrollr-comment-send:hover {
    transform: scale(1.35) rotate(8deg) !important;
    filter: brightness(1.15) !important;
}
.nai-chat-footer-shine,
[data-partid="chat-sim-rewind-btn"],
[data-partid="chat-sim-retry-btn"],
[data-partid="chat-sim-send-btn"] {
    position: relative !important;
    overflow: hidden !important;
    isolation: isolate !important;
}
.nai-chat-footer-shine::before,
[data-partid="chat-sim-rewind-btn"]::before,
[data-partid="chat-sim-retry-btn"]::before,
[data-partid="chat-sim-send-btn"]::before {
    content: '';
    position: absolute;
    top: -35%;
    left: -130%;
    width: 58%;
    height: 170%;
    pointer-events: none;
    opacity: 0;
    transform: skewX(-22deg);
    filter: blur(2px);
    background: linear-gradient(100deg,
        rgba(255,255,255,0) 0%,
        rgba(255,255,255,0.12) 32%,
        rgba(255,255,255,0.45) 50%,
        rgba(255,255,255,0.1) 68%,
        rgba(255,255,255,0) 100%);
    transition: left 0.4s ease, opacity 0.16s ease;
}
.nai-chat-footer-shine:hover::before,
[data-partid="chat-sim-rewind-btn"]:hover::before,
[data-partid="chat-sim-retry-btn"]:hover::before,
[data-partid="chat-sim-send-btn"]:hover::before {
    left: 135%;
    opacity: 1;
}
/* CPU overlay — layout from NAIScript; shine here only (no position:relative). */
[data-partid="chat-sim-sim-btn"],
[data-partid="chat-sim-resim-btn"] {
    width: 18px !important;
    height: 18px !important;
    min-width: 18px !important;
    min-height: 18px !important;
    max-width: 18px !important;
    max-height: 18px !important;
    padding: 1px !important;
    box-sizing: border-box !important;
    border-radius: 50% !important;
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
    line-height: 1 !important;
    overflow: hidden !important;
    isolation: isolate !important;
}
[data-partid="chat-sim-sim-btn"] svg,
[data-partid="chat-sim-resim-btn"] svg {
    width: 14px !important;
    height: 14px !important;
    flex-shrink: 0 !important;
}
[data-partid="chat-sim-sim-btn"]::before,
[data-partid="chat-sim-resim-btn"]::before {
    content: '';
    position: absolute;
    top: -35%;
    left: -130%;
    width: 58%;
    height: 170%;
    pointer-events: none;
    opacity: 0;
    transform: skewX(-22deg);
    filter: blur(2px);
    background: linear-gradient(100deg,
        rgba(255,255,255,0) 0%,
        rgba(255,255,255,0.12) 32%,
        rgba(255,255,255,0.45) 50%,
        rgba(255,255,255,0.1) 68%,
        rgba(255,255,255,0) 100%);
    transition: left 0.4s ease, opacity 0.16s ease;
}
[data-partid="chat-sim-sim-btn"]:hover::before,
[data-partid="chat-sim-resim-btn"]:hover::before {
    left: 135%;
    opacity: 1;
}
.nai-png-import-dropzone {
    width: 100%;
    margin: 0;
    border: 1px solid rgba(255,255,255,0.18);
    background: rgba(120,120,120,0.28);
    display: flex;
    align-items: center;
    justify-content: center;
    color: rgba(230,230,230,0.9);
    cursor: pointer;
    box-sizing: border-box;
    flex-shrink: 0;
    user-select: none;
}
.nai-png-import-dropzone:hover {
    background: rgba(120,120,120,0.34);
    border-color: rgba(255,255,255,0.26);
    box-shadow: inset 0 0 0 1px rgba(255,255,255,0.08);
}
.nai-png-import-dropzone.nai-png-import-dragover {
    background: rgba(120,120,120,0.42);
    border-color: rgba(255,255,255,0.35);
    box-shadow: inset 0 0 0 1px rgba(255,255,255,0.12);
}
.nai-scrollr-comment-reload {
    transition: transform 0.2s ease, opacity 0.2s ease !important;
    transform-origin: center center !important;
}
.nai-scrollr-comment-reload:hover {
    transform: rotate(180deg) !important;
}
[data-partid^="scrollr-post-nest-"].nai-scrollr-post-nest-has-image {
    margin: 0 8px 0 0 !important;
}
/* Phase 1 corner buttons — only aspect visible */
.nai-card-corner-p1 {
    background: transparent !important;
    border: none !important;
    opacity: 0.55 !important;
    transition: opacity 0.2s ease !important;
}
.nai-card-corner-p1:hover { opacity: 1 !important; transition: opacity 0.4s ease !important; }
/* Phase 3 corner buttons — over image, subtle until hover */
.nai-card-corner-p3 {
    background: transparent !important;
    border: none !important;
    opacity: 0.2 !important;
    transition: opacity 0.2s ease !important;
}
.nai-card-corner-p3:hover { opacity: 1 !important; transition: opacity 0.4s ease !important; }
/* Scene Visualization cards in system blocks (centered, not in chat bubbles) */
[data-partid^="nai-card-"].nai-system-scene-card {
    margin: 0 0 8px !important;
}
/* Phase 1 overlay — visibility controlled by JS only (no display here) */
[data-partid^="nai-phase1-overlay-"] {
    position: absolute !important;
    top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important;
    flex-direction: column !important;
    align-items: center !important;
    justify-content: center !important;
    pointer-events: none !important;
    gap: 0 !important;
}
[data-partid^="nai-phase1-overlay-"] button {
    font-size: 24px !important;
    width: 24px !important; height: 24px !important;
    background: transparent !important; border: none !important;
    color: white !important; opacity: 0.9 !important;
    display: flex !important; align-items: center !important; justify-content: center !important;
    padding: 0 !important; line-height: 1 !important;
}
[data-partid^="nai-phase1-overlay-"] span,
[data-partid^="nai-phase1-overlay-"] div:not([data-partid]) {
    font-size: 12px !important;
    color: white !important; opacity: 0.85 !important;
    margin-top: 4px !important;
    text-align: center !important;
}
.nai-typing-dots {
    display: inline-flex !important;
    gap: 5px !important;
    align-items: center !important;
    padding: 4px 2px !important;
}
.nai-typing-dots span {
    width: 7px !important; height: 7px !important;
    border-radius: 50% !important;
    background: rgba(255,255,255,0.75) !important;
    display: inline-block !important;
    animation: nai-dot-pulse 1.2s ease-in-out infinite !important;
}
.nai-typing-dots span:nth-child(2) { animation-delay: 0.2s !important; }
.nai-typing-dots span:nth-child(3) { animation-delay: 0.4s !important; }
[data-partid="discard-table-typing-indicator-wrap"] {
    width: 100% !important;
    display: flex !important;
    justify-content: center !important;
    align-items: center !important;
    margin: 4px 0 6px !important;
    min-height: 32px !important;
}
[data-partid="discard-table-typing-indicator"] {
    display: inline-flex !important;
    justify-content: center !important;
    align-items: center !important;
    margin: 0 auto !important;
    text-align: center !important;
    min-width: 52px !important;
    min-height: 20px !important;
}
[data-partid="discard-table-typing-indicator"].nai-typing-dots {
    gap: 10px !important;
    padding: 10px 6px !important;
}
[data-partid="discard-table-typing-indicator"].nai-typing-dots span {
    width: 13px !important;
    height: 13px !important;
    background: rgba(255,255,255,0.9) !important;
}
@keyframes nai-dot-pulse {
    0%, 80%, 100% { transform: scale(0.7); opacity: 0.35; }
    40% { transform: scale(1.15); opacity: 1; }
}
.nai-autoview-bubble-hidden {
    visibility: hidden !important;
    max-height: 0 !important;
    overflow: hidden !important;
    margin-bottom: 0 !important;
    padding-top: 0 !important;
    padding-bottom: 0 !important;
    border: none !important;
}
.nai-autoview-placeholder {
    align-self: flex-start;
    background: #2d2d30;
    border-radius: 15px 15px 15px 2px;
    padding: 10px 16px;
    margin: 0 6px 8px 6px;
    box-shadow: 0 2px 8px rgba(0,0,0,0.4);
    animation: nai-pulse 1.5s ease-in-out infinite;
    outline: 1px solid #6366f1;
    outline-offset: 1px;
}
/* The phone window: screens up to the edge, and a slim title bar (markPhoneWindow sets the marks) */
[data-nai-phone-screen] {
    padding: 0 !important;
}
[data-nai-phone-bar] {
    height: 30px !important;
    padding: 0 0 0 10px !important;
}
[data-nai-phone-bar] > div:first-child {
    margin-top: 2px !important;
}
/* Remove NAI framework default border from avatar containers in contact list */
[data-nai-phone-screen] *[style*="border: 1px solid rgb(34, 37, 63)"] {
    border: none !important;
}
[data-partid="chat-sim-contacts-pov-block"],
[data-partid="chat-sim-contacts-control-block"] {
    padding: 0 8px !important;
    border: none !important;
}
/* Chat screen container compensation by explicit data-partid (no heuristics) */
[data-partid="chat-sim-header-row"],
[data-partid="chat-sim-input-row"] {
    padding-left: 8px !important;
    padding-right: 8px !important;
}
[data-partid="chat-sim-input-row"] {
    padding-bottom: 8px !important;
}
[data-partid="chat-sim-chat-log-container"] {
    margin: 0 8px !important;
    padding: 0 !important;
}

/* Home app icons only (button, not label) */
[data-partid^="chat-sim-home-app-icon-"] {
    transform-origin: 50% 60%;
    will-change: transform;
}
[data-partid^="chat-sim-home-app-icon-"]:hover {
    animation: nai-app-wobble-soft 0.8s;
}
@keyframes nai-app-wobble-soft {
    0%,
    100% {
        transform: translateX(0%);
    }
    15% {
        transform: translateX(-5%) rotate(-2.5deg);
    }
    30% {
        transform: translateX(4%) rotate(1.5deg);
    }
    45% {
        transform: translateX(-3%) rotate(-1.5deg);
    }
    60% {
        transform: translateX(2%) rotate(1deg);
    }
    75% {
        transform: translateX(-1%) rotate(-0.5deg);
    }
}
@keyframes nai-bloomr-spin {
    to { transform: rotate(360deg); }
}
.nai-bloomr-loading-ring {
    width: 52px;
    height: 52px;
    border-radius: 50%;
    border: 4px solid rgba(255, 228, 240, 0.22);
    border-top-color: rgb(255, 228, 240);
    animation: nai-bloomr-spin 0.9s linear infinite;
    flex-shrink: 0;
    z-index: 1;
}
[data-partid$="-alert-section"] > [class*="-11"] {
    padding: 0 10px !important;
    background: transparent !important;
    font-size: 8px !important;
}
[data-partid$="-alert-section"] > [class*="-12"] {
    padding: 0 10px !important;
    background: transparent !important;
}
/* ── Collapsible Section Headers ── */
[data-partid$="-section"] > [class*="-11"] {
    padding: 4px 12px !important;
}
/* ── Modal dialog padding ── */
[role="dialog"] > *:first-child {
    padding: 10px !important;
}
/* Discard strip-poker character portraits */
[data-partid^="card-image-"] {
    padding: 0 !important;
}
[data-partid^="card-image-area-"] {
    padding: 0 !important;
    margin: 0 !important;
}
[data-partid="cards-images-scroll"] {
    justify-content: center !important;
}
/* Discard poker playing cards */
.nai-discard-poker-card-wrap {
    transform-origin: center bottom;
    transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.35s cubic-bezier(0.22, 1, 0.36, 1);
    transform: translateY(calc(var(--discard-selected, 0) * -8px));
    opacity: calc(1 - var(--discard-selected, 0) * 0.2);
}
html.nai-discard-animate-cards [data-partid^="discard-poker-card-"]:not([data-partid$="-back"]):not([data-partid$="-front"]):not(.nai-discard-poker-ready) {
    opacity: 0 !important;
    pointer-events: none !important;
}
.nai-discard-poker-face {
    overflow: hidden;
    position: relative;
    background: transparent !important;
    box-shadow: none !important;
    border: none !important;
}
.nai-discard-flip-back,
.nai-discard-flip-front {
    position: absolute;
    inset: 0;
    box-shadow: inset 0 0 0 1px #ffffff;
}
.nai-discard-poker-card-wrap:not(.nai-discard-poker-face-up) .nai-discard-flip-front {
    visibility: hidden;
}
.nai-discard-poker-card-wrap.nai-discard-poker-face-up:not(.nai-discard-poker-flipping) .nai-discard-flip-back {
    visibility: hidden;
}
.nai-discard-poker-card-wrap.nai-discard-poker-flipping .nai-discard-flip-front {
    visibility: hidden;
}
.nai-discard-poker-card-wrap.nai-discard-poker-flipping .nai-discard-flip-back {
    visibility: visible;
}
.nai-discard-poker-card-wrap:hover {
    transform: translateY(calc(var(--discard-selected, 0) * -8px)) scale(1.05);
}
.nai-discard-durak-card-wrap {
    transform-origin: center bottom;
    transition: transform 0.38s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.38s cubic-bezier(0.22, 1, 0.36, 1);
}
.nai-discard-durak-card-wrap.nai-discard-durak-static:hover {
    transform: translate(var(--durak-discard-x, 0px), var(--durak-discard-y, 0px)) rotate(var(--durak-discard-r, 0deg)) !important;
}
.nai-discard-durak-card-wrap.nai-discard-durak-discard-pile,
.nai-discard-durak-card-wrap.nai-discard-durak-ready {
    transform: translate(var(--durak-discard-x, 0px), var(--durak-discard-y, 0px)) rotate(var(--durak-discard-r, 0deg));
}
[data-partid^="cards-avatar-"].nai-discard-durak-thinking {
    animation: nai-durak-think-ring 1.15s ease-in-out infinite;
    border: 2px solid rgba(250, 204, 21, 0.9) !important;
    box-shadow: none !important;
}
@keyframes nai-durak-think-ring {
    0%, 100% { border-color: rgba(250, 204, 21, 0.45); filter: drop-shadow(0 0 2px rgba(250, 204, 21, 0.2)); }
    50% { border-color: rgba(250, 204, 21, 1); filter: drop-shadow(0 0 10px rgba(250, 204, 21, 0.65)); }
}
.nai-discard-durak-card-wrap.nai-discard-durak-trump-card {
    transform: none !important;
}
[data-partid="discard-durak-trump-peek-slot"] [data-partid^="discard-durak-card-durak-trump-peek-"] {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%) rotate(90deg);
    transform-origin: center center;
}
html.nai-discard-animate-cards [data-partid^="discard-durak-card-"]:not([data-partid$="-back"]):not([data-partid$="-front"]):not(.nai-discard-durak-ready) {
    opacity: 0 !important;
    pointer-events: none !important;
}
.nai-discard-poker-card-wrap.nai-discard-poker-highlight {
    animation: nai-discard-poker-wiggle 2.2s cubic-bezier(0.22, 1, 0.36, 1) infinite;
}
.nai-discard-poker-card-wrap.nai-discard-poker-highlight .nai-discard-poker-face {
    animation: none !important;
}
@keyframes nai-discard-poker-wiggle {
    0%, 100% { transform: rotate(-5deg); }
    50% { transform: rotate(5deg); }
}
.nai-discard-poker-card-wrap.nai-discard-poker-scatter {
    transition: transform 0.30s cubic-bezier(0.4, 0, 0.9, 0.6), opacity 0.30s cubic-bezier(0.4, 0, 0.9, 0.6) !important;
    transform: translate(var(--scatter-x, 0px), var(--scatter-y, -200px)) rotate(var(--scatter-r, 0deg)) !important;
    opacity: 0 !important;
    pointer-events: none !important;
}
.nai-discard-poker-card-wrap.nai-discard-poker-scatter .nai-discard-poker-face {
    transform: none !important;
    opacity: 1 !important;
}
.nai-discard-poker-card-wrap.nai-discard-poker-scatter-gone {
    opacity: 0 !important;
    visibility: hidden !important;
    pointer-events: none !important;
}
.nai-discard-poker-face.nai-discard-poker-flipping {
    animation: nai-discard-flip-reveal 0.42s linear forwards;
    transform-origin: center center;
    opacity: 1 !important;
}
@keyframes nai-discard-flip-reveal {
    0% { transform: scaleX(1); animation-timing-function: cubic-bezier(0.4, 0, 1, 1); }
    45% { transform: scaleX(0.02); animation-timing-function: cubic-bezier(0.4, 0, 1, 1); }
    55% { transform: scaleX(0.02); animation-timing-function: cubic-bezier(0, 0, 0.2, 1); }
    100% { transform: scaleX(1); }
}
[data-partid^="cards-avatar-"].nai-discard-out-avatar {
    box-shadow: inset 0 0 0 9999px rgba(160, 0, 0, 0.42);
}
[data-partid^="card-image-area-"] img.nai-preview {
    filter: contrast(1.1) !important;
    transition: opacity 0.28s ease;
}
[data-partid^="card-image-area-"] img.nai-preview.nai-discard-preview-out {
    opacity: 0 !important;
    pointer-events: none !important;
}
@keyframes nai-discard-preview-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
}
[data-partid^="card-image-area-"] img.nai-preview.nai-discard-preview-in {
    opacity: 0;
    animation: nai-discard-preview-fade-in 0.38s ease forwards;
}
/* Discard title screen */
[data-partid^="discard-title-slot-"] {
    transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1) !important;
    transform-origin: center center !important;
    will-change: transform !important;
}
[data-partid^="discard-title-slot-"]:hover {
    transform: scale(1.08) !important;
    z-index: 2 !important;
}
@keyframes nai-discard-title-glow {
    0%, 100% { box-shadow: 0 0 0 1px rgba(180, 255, 200, 0.55), 0 0 16px rgba(120, 255, 160, 0.45); }
    50% { box-shadow: 0 0 0 0 rgba(160, 255, 190, 0), 0 0 8px rgba(120, 220, 150, 0.2); }
}
[data-partid="discard-title-context"],
[data-partid="discard-title-clear"],
[data-partid^="discard-wager-minus-"],
[data-partid^="discard-wager-plus-"] {
    transition: transform 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease !important;
}
[data-partid="discard-title-context"]:hover,
[data-partid="discard-title-clear"]:hover,
[data-partid^="discard-wager-minus-"]:hover,
[data-partid^="discard-wager-plus-"]:hover {
    transform: scale(1.06) !important;
    animation: nai-discard-title-glow 1.08s ease-in-out infinite !important;
    background-color: rgba(40, 90, 55, 0.55) !important;
}
[data-partid^="discard-play-"]:not([data-partid*="side-"]) {
    position: relative !important;
    overflow: hidden !important;
    isolation: isolate !important;
    transition: transform 0.32s ease, box-shadow 0.32s ease, opacity 0.32s ease !important;
}
[data-partid^="discard-play-"]:not([data-partid*="side-"])::before {
    content: "" !important;
    position: absolute !important;
    inset: -35% !important;
    border-radius: 50% !important;
    background: radial-gradient(circle at center, rgba(140, 255, 175, 0.55) 0%, rgba(80, 200, 120, 0.18) 42%, transparent 68%) !important;
    opacity: 0.35 !important;
    pointer-events: none !important;
    z-index: 0 !important;
    transform: scale(0.92) !important;
    transition: opacity 0.35s ease, transform 0.35s ease !important;
    animation: nai-discard-play-radial 3.2s ease-in-out infinite !important;
}
[data-partid^="discard-play-"]:not([data-partid*="side-"]):not(:disabled):hover::before {
    opacity: 0.85 !important;
    animation-duration: 2.2s !important;
}
[data-partid^="discard-play-"]:not([data-partid*="side-"]):disabled::before {
    opacity: 0 !important;
    animation: none !important;
}
@keyframes nai-discard-play-radial {
    0%, 100% { transform: scale(0.88); opacity: 0.3; }
    50% { transform: scale(1.12); opacity: 0.75; }
}
[data-partid^="discard-play-"]:not([data-partid*="side-"]):not(:disabled):hover {
    transform: scale(1.03) !important;
    box-shadow: 0 0 20px rgba(100, 230, 140, 0.35), 0 0 40px rgba(60, 180, 100, 0.2) !important;
}
[data-partid^="discard-play-side-"] {
    transition: transform 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease !important;
}
[data-partid^="discard-play-side-"]:hover {
    transform: scale(1.06) !important;
    animation: nai-discard-title-glow 1.08s ease-in-out infinite !important;
    background-color: rgba(40, 90, 55, 0.55) !important;
}
[data-partid="discard-wager-chip-row"] {
    perspective: 520px !important;
}
[data-partid^="discard-wager-chip-"]:not([data-partid="discard-wager-chip-row"]) {
    transform-style: preserve-3d !important;
    transition: transform 0.08s linear !important;
    will-change: transform !important;
}
[data-partid^="discard-wager-chip-"]:not([data-partid="discard-wager-chip-row"]) img {
    backface-visibility: hidden !important;
}
`;
        document.head.appendChild(s);
    }

    // ── Auth ──────────────────────────────────────────────────────────────────
    function getToken() {
        try { return JSON.parse(localStorage.getItem('session') || '{}').auth_token || null; }
        catch { return null; }
    }

    // ── Model selection ─────────────────────────────────────────────────────
    //
    // 4.5 remains the default everywhere. A request may name a different model
    // in its meta, which is how the Camera's per-shot V5 toggle reaches here.
    //
    // PRECISE REFERENCE FORCES 4.5. NovelAI has not shipped Precise Reference
    // for V5 — their own interface silently falls back to 4.5 when a reference
    // is attached, and sending references to V5 would either be ignored or
    // error. Losing the likeness is a worse outcome than not using V5, so the
    // fallback happens here rather than being left to the caller.
    // Filenames follow the model that ACTUALLY ran, not the one requested — a
    // shot that asked for V5 and fell back to 4.5 must not be labelled V5.
    function modelFilePrefix(model) {
        return (model === 'nai-diffusion-5-full' || model === 'nai-diffusion-5-curated') ? 'NAI-V5-' : 'NAI-V4.5-';
    }

    const NAI_MODEL_DEFAULT = 'nai-diffusion-4-5-full';
    const NAI_MODEL_ALLOWED = ['nai-diffusion-4-5-full', 'nai-diffusion-5-full'];

    function isV5ModelBridge(model) {
        return model === 'nai-diffusion-5-full' || model === 'nai-diffusion-5-curated';
    }

    // 8.4.12: the script names the bridge version it needs; say so if this is older.
    const BRIDGE_VERSION = '8.4.43';
    function verCmp(a, b) {
        const pa = String(a).split('.').map(n => parseInt(n, 10) || 0), pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
        return 0;
    }
    let _bridgeVerWarned = '';
    setInterval(() => {
        try {
            const el = document.querySelector('[data-partid="nai-required-bridge"]');
            if (!el) return;
            const need = String(el.textContent || '').trim();
            if (!/^\d+\.\d+\.\d+$/.test(need) || _bridgeVerWarned === need) return;
            _bridgeVerWarned = need;
            if (verCmp(BRIDGE_VERSION, need) < 0) {
                toast('NAIPhone needs bridge ' + need + ' or newer. You have ' + BRIDGE_VERSION + '. Update it in Tampermonkey.', '#7f3d1a', 12000);
            }
        } catch (_) {}
    }, 4000);

    // 8.4.11: steps / prompt guidance / guidance rescale from the script's Image
    // Generation settings (meta.genSettings, per model). Falls back to the old
    // fixed values when an older script sends nothing. A shot's own cfgRescale
    // (Camera) still wins over the setting.
    function applyGenSettings(params, meta, model) {
        let gs = null;
        try {
            const raw = meta && meta.genSettings;
            gs = typeof raw === 'string' && raw ? JSON.parse(raw) : (raw && typeof raw === 'object' ? raw : null);
        } catch (_) { gs = null; }
        const one = gs ? (isV5ModelBridge(model) ? gs.v5 : gs.v45) : null;
        if (one && typeof one === 'object') {
            if (typeof one.steps === 'number' && one.steps >= 1 && one.steps <= 50) params.steps = Math.round(one.steps);
            if (typeof one.scale === 'number' && one.scale >= 0 && one.scale <= 10) params.scale = one.scale;
            const hasShotRescale = meta && typeof meta.cfgRescale === 'number';
            if (!hasShotRescale && typeof one.rescale === 'number' && one.rescale >= 0 && one.rescale <= 1) params.cfg_rescale = one.rescale;
        }
        return params;
    }

    // 8.4.6: NovelAI's own V5 page uses 23 steps (seen in its request); 4.5 keeps 28.
    function stepsForModelBridge(model) {
        return isV5ModelBridge(model) ? 23 : 28;
    }

    // 8.4.6: one console line per image so slow V5 shots can be timed.
    // 8.4.12: "what was sent" for each photo, kept for the newest 150. Shown when
    // you hover a photo, and naiphoneWhatWasSent() in the console lists them.
    const SENT_KEY = 'naiphone_sent_v1';
    function sentLoad() { try { const o = JSON.parse(localStorage.getItem(SENT_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } }
    function sentSave(o) {
        try {
            const ids = Object.keys(o).sort((a, b) => (o[a].at || 0) - (o[b].at || 0));
            while (ids.length > 150) delete o[ids.shift()];
            localStorage.setItem(SENT_KEY, JSON.stringify(o));
        } catch (_) {}
    }
    function sentSummaryText(e) {
        if (!e) return '';
        const refs = (e.refs || []).map(r => r.type + ' ' + r.strength).join(', ');
        return (isV5ModelBridge(e.model) ? 'V5' : '4.5') + ' · ' + e.w + '×' + e.h + ' · ' + e.steps + ' steps · guidance ' + e.scale
            + (e.rescale ? ' (rescale ' + e.rescale + ')' : '')
            + '\nReferences: ' + (refs || 'none')
            + '\n' + e.secs + 's' + (e.stream ? ' (stream)' : '');
    }
    function noteWhatWasSent(msgId, model, params, ref, secs) {
        if (!msgId) return;
        try {
            const desc = (ref && ref.director_reference_descriptions) || [];
            const str = (ref && ref.director_reference_strength_values) || [];
            const refs = str.map((v, i) => ({ type: (desc[i] && desc[i].caption && desc[i].caption.base_caption) || 'ref', strength: Math.round(v * 100) / 100 }));
            const o = sentLoad();
            o[msgId] = { model, w: params.width, h: params.height, steps: params.steps, scale: params.scale,
                rescale: params.cfg_rescale || 0, refs, secs, stream: !!window.__naiLastStream, at: Date.now() };
            sentSave(o);
        } catch (_) {}
    }
    try {
        window.naiphoneWhatWasSent = function () {
            const o = sentLoad();
            return Object.keys(o).sort((a, b) => (o[b].at || 0) - (o[a].at || 0)).slice(0, 20).map(k => k + '\n' + sentSummaryText(o[k])).join('\n\n');
        };
    } catch (_) {}

    function logGenTiming(where, model, ref, bodyLen, t0) {
        try {
            const viaShortcut = !!window.__naiLastRefShortcut;
            window.__naiLastRefShortcut = false;
            if (typeof window.__naiLastRefSentLen === 'number') bodyLen = window.__naiLastRefSentLen;
            const dims = (window.__naiLastGenDims ? ' (' + window.__naiLastGenDims + ')' : '') + (window.__naiLastStream ? ' [stream]' : '');
            const n = ref && Array.isArray(ref.director_reference_strength_values) ? ref.director_reference_strength_values.length : 0;
            const secs = ((performance.now() - t0) / 1000).toFixed(1);
            const line = '[NAIPhone] ' + where + ': ' + model + dims + ', ' + n + ' reference' + (n === 1 ? '' : 's') + ', ' + (viaShortcut ? 'photos not re-sent (shortcut)' : Math.round(bodyLen / 1024) + ' KB sent') + ', ' + secs + 's';
            console.log(line);
            window.__naiLastGenTiming = line;
        } catch (_) {}
    }

    // 8.4.7: V5 reference shortcut, self-learning.
    // NovelAI's own page sends a 64-hex fingerprint (director_reference_images_cached)
    // instead of the full photo once the server has seen it. How the fingerprint is
    // made isn't published, so this tries a few likely ways, only for photos the
    // server has already received in full, and always falls back to the full photo.
    // A way that fails twice is dropped; if all fail, the shortcut switches off.
    const REF_SC_STATE_KEY = 'naiphone_v5_refshortcut_v1';
    const REF_SC_SEEN_KEY = 'naiphone_v5_refseen_v1';
    const REF_SC_WAYS = ['bytes', 'b64', 'dataurl'];
    function refScState() {
        try {
            const st = JSON.parse(localStorage.getItem(REF_SC_STATE_KEY) || 'null');
            if (st && typeof st === 'object') { st.fails = st.fails || {}; return st; }
        } catch (_) {}
        return { learned: null, fails: {}, off: false, miss: 0 };
    }
    function refScSave(st) { try { localStorage.setItem(REF_SC_STATE_KEY, JSON.stringify(st)); } catch (_) {} }
    function refScSeen() {
        try { const a = JSON.parse(localStorage.getItem(REF_SC_SEEN_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; }
    }
    function refScSaveSeen(arr) { try { localStorage.setItem(REF_SC_SEEN_KEY, JSON.stringify(arr.slice(-300))); } catch (_) {} }
    async function refScSha(bytes) {
        const d = await crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    function refScBytes(b64) {
        const bin = atob(b64);
        const u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        return u;
    }
    async function refScKey(img, way) {
        const clean = String(img || '').replace(/^data:[^,]*,/, '');
        if (way === 'bytes') return refScSha(refScBytes(clean));
        if (way === 'b64') return refScSha(new TextEncoder().encode(clean));
        return refScSha(new TextEncoder().encode('data:image/png;base64,' + clean));
    }
    // 8.4.8: a reference was going out as a 1024x1536 PNG of about 2.8 MB. On V5 it is
    // now sent as a JPEG (a few hundred KB). If NovelAI ever refuses a JPEG reference,
    // the photo is resent as PNG and PNG is used from then on.
    const REF_JPEG_KEY = 'naiphone_v5_refjpeg_v1';
    const refJpegMem = new Map();
    function refJpegAllowed() { try { return localStorage.getItem(REF_JPEG_KEY) !== 'no'; } catch (_) { return true; } }
    async function refAsJpeg(png) {
        const clean = String(png || '').replace(/^data:[^,]*,/, '');
        const k = clean.length + '|' + clean.slice(0, 64) + '|' + clean.slice(-64);
        if (refJpegMem.has(k)) return refJpegMem.get(k);
        const j = await pngToJpeg(clean, 0.92);
        if (refJpegMem.size > 40) refJpegMem.clear();
        refJpegMem.set(k, j);
        return j;
    }
    async function fetchFullRefs(url, init, body, params, imgs, send) {
        send = send || (b => fetch(url, Object.assign({}, init, { body: b })));
        let jpegs = null;
        if (refJpegAllowed()) {
            try { jpegs = await Promise.all(imgs.map(refAsJpeg)); } catch (e) { jpegs = null; dbg('ref jpeg failed: ' + e); }
        }
        if (jpegs) {
            const p2 = Object.assign({}, params, { director_reference_images: jpegs });
            const jBody = JSON.stringify(Object.assign({}, body, { parameters: p2 }));
            window.__naiLastRefSentLen = jBody.length;
            const res = await send(jBody);
            if (!res || res.ok || res.status !== 400) return res;
            let txt = '';
            try { txt = (await res.text()).slice(0, 200); } catch (_) {}
            console.log('[NAIPhone] V5 refused a JPEG reference: ' + txt + ' — using PNG from now on.');
            try { localStorage.setItem(REF_JPEG_KEY, 'no'); } catch (_) {}
        }
        window.__naiLastRefSentLen = String(init.body || '').length;
        return send(init.body);
    }
    try {
        window.naiphoneResetRefJpeg = function () {
            try { localStorage.removeItem(REF_JPEG_KEY); } catch (_) {}
            return 'JPEG references re-enabled.';
        };
    } catch (_) {}

    // 8.4.10: V5 through NovelAI's streaming address (/ai/generate-image-stream), the one
    // its own page uses. Asked for as SSE text; the finished image is wrapped back into a
    // zip so every caller works unchanged. Any failure falls back to the old address, and
    // a refusal (400/404/405/415/422) turns streaming off for this browser.
    const V5_STREAM_KEY = 'naiphone_v5_stream_v1';
    function v5StreamAllowed() { try { return localStorage.getItem(V5_STREAM_KEY) !== 'no'; } catch (_) { return true; } }
    function v5StreamOff(why) {
        console.log('[NAIPhone] V5 streaming not usable (' + why + ') — using the regular address from now on.');
        try { localStorage.setItem(V5_STREAM_KEY, 'no'); } catch (_) {}
    }
    try {
        window.naiphoneResetV5Stream = function () {
            try { localStorage.removeItem(V5_STREAM_KEY); } catch (_) {}
            return 'V5 streaming will be tried again.';
        };
    } catch (_) {}
    function parseSseFinalImage(text) {
        let finalImg = null;
        const extras = [];
        const blocks = String(text || '').split(/\r?\n\r?\n/);
        for (const blk of blocks) {
            const data = blk.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).replace(/^ /, '')).join('\n');
            if (!data) continue;
            let ev = null;
            try { ev = JSON.parse(data); } catch (_) { continue; }
            if (!ev || typeof ev !== 'object') continue;
            if (ev.event_type === 'final' && typeof ev.image === 'string') finalImg = ev.image;
            else if (ev.event_type !== 'intermediate') {
                const copy = {};
                for (const k of Object.keys(ev)) copy[k] = (typeof ev[k] === 'string' && ev[k].length > 120) ? '<' + ev[k].length + ' chars>' : ev[k];
                extras.push(copy);
            }
        }
        return { finalImg, extras };
    }
    async function tryV5Stream(url, bodyObj, init) {
        const sUrl = url.replace('/ai/generate-image', '/ai/generate-image-stream');
        const p2 = Object.assign({}, bodyObj.parameters, { stream: 'sse', image_format: 'png' });
        const sBody = JSON.stringify(Object.assign({}, bodyObj, { parameters: p2 }));
        let res;
        try { res = await fetch(sUrl, Object.assign({}, init, { body: sBody })); }
        catch (e) { dbg('v5 stream fetch failed: ' + e); return null; }
        if (!res.ok) {
            if ([401, 402, 403, 429].indexOf(res.status) !== -1) return res;
            let txt = '';
            try { txt = (await res.text()).slice(0, 200); } catch (_) {}
            if ([400, 404, 405, 415, 422].indexOf(res.status) !== -1) v5StreamOff('HTTP ' + res.status + ' ' + txt);
            else console.log('[NAIPhone] V5 streaming error HTTP ' + res.status + ' ' + txt + ' — retrying on the regular address.');
            return null;
        }
        const ctype = String(res.headers.get('content-type') || '');
        const raw = await res.arrayBuffer();
        const head = new Uint8Array(raw.slice(0, 4));
        if (head[0] === 0x50 && head[1] === 0x4b) {  // already a zip
            window.__naiLastStream = true;
            return new Response(raw, { status: 200 });
        }
        const text = new TextDecoder().decode(raw);
        const { finalImg, extras } = parseSseFinalImage(text);
        if (extras.length) console.log('[NAIPhone] V5 stream extra events:', JSON.stringify(extras).slice(0, 600));
        if (!finalImg) {
            v5StreamOff('no final image; content-type ' + ctype + ', starts ' + JSON.stringify(text.slice(0, 60)));
            return null;
        }
        const zip = new JSZip();
        zip.file('image_0.png', finalImg.replace(/^data:[^,]*,/, ''), { base64: true });
        const blob = await zip.generateAsync({ type: 'blob' });
        window.__naiLastStream = true;
        return new Response(blob, { status: 200 });
    }

    async function fetchGenerateImage(url, init) {
        window.__naiLastStream = false;
        if (v5StreamAllowed()) {
            let b0 = null;
            try { b0 = JSON.parse(init && init.body); } catch (_) { b0 = null; }
            if (b0 && isV5ModelBridge(b0.model)) {
                const inner = await fetchGenerateImageClassic(url, init, true);
                if (inner) return inner;
            }
        }
        return fetchGenerateImageClassic(url, init, false);
    }

    async function fetchGenerateImageClassic(url, init, viaStream) {
        let body = null;
        try { body = JSON.parse(init && init.body); } catch (_) { body = null; }
        const params = body && body.parameters;
        const imgs = params && params.director_reference_images;
        window.__naiLastRefSentLen = null;
        window.__naiLastGenDims = params && params.width ? (params.width + 'x' + params.height + ', ' + params.steps + ' steps') : '';
        const send = async (bodyStr) => {
            if (viaStream) {
                let bo = null;
                try { bo = JSON.parse(bodyStr); } catch (_) { return null; }
                return tryV5Stream(url, bo, init);
            }
            return fetch(url, Object.assign({}, init, { body: bodyStr }));
        };
        if (!body || !isV5ModelBridge(body.model) || !Array.isArray(imgs) || !imgs.length) return send(init.body);
        // Fingerprint what actually gets sent (the JPEG copy when JPEG is in use).
        let sendImgs = imgs;
        if (refJpegAllowed()) { try { sendImgs = await Promise.all(imgs.map(refAsJpeg)); } catch (_) { sendImgs = imgs; } }
        let ids = null;
        try { ids = await Promise.all(sendImgs.map(i => refScKey(i, 'bytes'))); } catch (_) { return send(init.body); }
        const st = refScState();
        const seen = refScSeen();
        // 8.4.9: switched off. NovelAI answers INVALID_CACHE_KEYS, so fingerprints have to be
        // registered by something the bridge doesn't do; each failed try only added delay.
        const REF_SC_ENABLED = false;
        const way = (!REF_SC_ENABLED || st.off) ? null : (st.learned || REF_SC_WAYS.find(w => (st.fails[w] || 0) < 2) || null);
        if (way && ids.every(id => seen.indexOf(id) !== -1)) {
            try {
                const keys = await Promise.all(sendImgs.map(i => refScKey(i, way)));
                const p2 = Object.assign({}, params);
                delete p2.director_reference_images;
                p2.director_reference_images_cached = keys.map(k => ({ cache_secret_key: k }));
                const res = await fetch(url, Object.assign({}, init, { body: JSON.stringify(Object.assign({}, body, { parameters: p2 })) }));
                if (res.ok) {
                    window.__naiLastRefShortcut = true;
                    if (st.learned !== way || st.miss) {
                        if (st.learned !== way) console.log('[NAIPhone] V5 reference shortcut works (' + way + '); photos are no longer re-sent.');
                        st.learned = way; st.miss = 0; refScSave(st);
                    }
                    return res;
                }
                // Real problems (login, Anlas, rate limit, server busy) are returned as they are.
                if ([401, 402, 403, 429, 502, 503, 504].indexOf(res.status) !== -1) return res;
                let txt = '';
                try { txt = (await res.text()).slice(0, 200); } catch (_) {}
                console.log('[NAIPhone] V5 reference shortcut (' + way + ') not accepted: HTTP ' + res.status + ' ' + txt + ' — sending full photos.');
                if (st.learned === way) {
                    // Probably the server forgot the photo; resend it in full. Unlearn after 3 misses in a row.
                    st.miss = (st.miss || 0) + 1;
                    if (st.miss >= 3) { st.learned = null; st.miss = 0; st.fails[way] = 2; }
                } else {
                    st.fails[way] = (st.fails[way] || 0) + 1;
                    if (REF_SC_WAYS.every(w => (st.fails[w] || 0) >= 2)) {
                        st.off = true;
                        console.log('[NAIPhone] V5 reference shortcut: no way matched, switched off. Full photos will be sent.');
                    }
                }
                refScSave(st);
            } catch (e) { dbg('ref shortcut error: ' + e); }
        }
        window.__naiLastRefShortcut = false;
        const res = await fetchFullRefs(url, init, body, params, imgs, send);
        if (res && res.ok) {
            const next = seen.filter(id => ids.indexOf(id) === -1).concat(ids);
            refScSaveSeen(next);
        }
        return res;
    }
    // Console helper: window.naiphoneResetRefShortcut() starts the learning over.
    try {
        window.naiphoneResetRefShortcut = function () {
            try { localStorage.removeItem(REF_SC_STATE_KEY); } catch (_) {}
            return 'V5 reference shortcut reset.';
        };
    } catch (_) {}

    // 8.4.4: V5 has Precise Reference now, so references no longer force 4.5.
    function pickModel(meta, directorRef) {
        void directorRef;
        const asked = meta && typeof meta.model === 'string' ? meta.model.trim() : '';
        if (!asked || NAI_MODEL_ALLOWED.indexOf(asked) === -1) return NAI_MODEL_DEFAULT;
        return asked;
    }

    // Shapes the reference fields for the model that will actually run.
    // V5 (from NovelAI's own V5 request, 24 Nov 2026): the same director_reference_*
    // fields; Fidelity is gone, so secondary strength is 0; strength runs to 5;
    // normalize_reference_strength_multiple is on. 4.5: unchanged, strength <= 1.
    // Always removes the private __strengthV5 so it is never sent.
    function finalizeDirectorRefForModel(ref, model) {
        if (!ref || typeof ref !== 'object') return ref;
        const v5Strengths = ref.__strengthV5;
        delete ref.__strengthV5;
        const imgs = ref.director_reference_images;
        if (!Array.isArray(imgs) || imgs.length === 0) return ref;
        const n = imgs.length;
        if (isV5ModelBridge(model)) {
            const base = Array.isArray(v5Strengths) && v5Strengths.length === n ? v5Strengths
                : (Array.isArray(ref.director_reference_strength_values) ? ref.director_reference_strength_values : imgs.map(() => 1));
            ref.director_reference_strength_values = base.map(v => clampStrengthV5Bridge(v, 1));
            ref.director_reference_secondary_strength_values = imgs.map(() => 0);
            ref.normalize_reference_strength_multiple = true;
        } else if (Array.isArray(ref.director_reference_strength_values)) {
            ref.director_reference_strength_values = ref.director_reference_strength_values.map(v => clampRefFloatBridge(v, 1));
        }
        return ref;
    }

    // Build NAI v4 char_captions array from stored charCaptions metadata.
    // forNegative=true → use charNegative field; false → use charPrompt field.
    // Both arrays must have the same number of entries — no filtering.
    function buildCharCaptions(charCaptions, forNegative) {
        if (!charCaptions || charCaptions.length === 0) return [];
        return charCaptions.map(cc => ({
            char_caption: forNegative ? (cc.charNegative || '') : (cc.charPrompt || ''),
            centers: [{ x: 0.5, y: 0.5 }]
        }));
    }

    function stripB64DataUrl(s) {
        const m = String(s || '').match(/^data:image\/[a-z0-9+.-]+;base64,(.+)$/i);
        return m ? m[1] : String(s || '').trim();
    }

    // ── Precise Reference source + prepared PNG cache (IDB references store) ──
    const memRefPrepared = new Map();
    const memRefSource = new Map();
    let memContactsRoster = [];
    let _lastRefSyncGen = 0;

    function refCacheGet(lorebookId) {
        return idbGet(IDB_STORE_REFERENCES, lorebookId);
    }

    function refCachePut(record) {
        return idbPut(IDB_STORE_REFERENCES, record);
    }

    function refCacheDelete(lorebookId) {
        return idbDelete(IDB_STORE_REFERENCES, lorebookId);
    }

    // Diffusion V5's reference strength runs 0..5; 4.5's stops at 1.
    function clampStrengthV5Bridge(v, fallback) {
        const n = typeof v === 'number' && isFinite(v) ? v : fallback;
        return Math.max(0, Math.min(5, Math.round(n * 100) / 100));
    }
    function entryStrengthV5Bridge(entry) {
        return clampStrengthV5Bridge(entry && entry.strengthV5, clampRefFloatBridge(entry && entry.strength, 1));
    }

    function clampRefFloatBridge(v, fallback) {
        const n = typeof v === 'number' && isFinite(v) ? v : fallback;
        return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
    }

    function referenceCaptionTokenBridge(character, style) {
        if (character && style) return 'character&style';
        if (character) return 'character';
        if (style) return 'style';
        return null;
    }

    function referenceEntryAppliesToGenerationBridge(ref) {
        if (!ref || ref.enabled === false || !String(ref.image || '').trim()) return false;
        return !!referenceCaptionTokenBridge(ref.character !== false, ref.style !== false);
    }

    // 8.4.21: an outfit ("costume") photo no longer needs a character photo.
    // A character with only an outfit goes out as one costume-only reference,
    // and only on V5 (4.5 has no costume reference, so it is left out there).
    function referenceEntryHasOutfitBridge(ref) {
        return !!(ref && ref.outfitEnabled === true && String(ref.outfitImage || '').trim());
    }

    function isCostumeDescriptionBridge(d) {
        return !!(d && d.caption && d.caption.base_caption === 'costume');
    }

    function referenceImagePrepSig(image) {
        const img = String(image || '').trim();
        if (!img) return '';
        const sig = `prep|${img.length}|${img.slice(0, 80)}|${img.slice(-80)}`;
        let h = 0;
        for (let i = 0; i < sig.length; i++) h = ((h << 5) - h + sig.charCodeAt(i)) | 0;
        return (h >>> 0).toString(16);
    }

    async function getRefSourceEntry(lorebookId) {
        const key = String(lorebookId || '').trim();
        if (!key) return null;
        const mem = memRefSource.get(key);
        if (mem && (mem.image || mem.outfitImage)) return mem;
        try {
            const rec = await refCacheGet(key);
            if (rec && (rec.image || rec.outfitImage)) {
                memRefSource.set(key, rec);
                return rec;
            }
        } catch (e) { dbg('refSourceGet failed: ' + e); }
        return null;
    }

    async function upsertRefSourceEntry(id, entry) {
        const key = String(id || '').trim();
        if (!key || !entry) return;
        const incomingImage = String(entry.image || '').trim();
        let image = incomingImage;
        let existing = null;
        if (!image) {
            if (typeof entry.outfitImage === 'string' && entry.outfitImage.trim()) {
                // 8.4.21: a full update with an outfit photo and no character
                // photo is an outfit-only reference (the character photo was
                // removed, or never added). A settings-only update has no
                // outfitImage field at all and still keeps the stored photos.
                image = '';
            } else {
                existing = await getRefSourceEntry(key);
                if (!existing || (!existing.image && !existing.outfitImage)) return;
                image = existing.image ? String(existing.image) : '';
            }
        }
        // Outfit photo: present in a full update (possibly "" to remove it);
        // absent in a settings-only update, where the stored one is kept.
        let outfitImage = '';
        if (typeof entry.outfitImage === 'string') outfitImage = entry.outfitImage.trim();
        else {
            if (!existing) existing = await getRefSourceEntry(key);
            outfitImage = existing && existing.outfitImage ? String(existing.outfitImage) : '';
        }
        const record = {
            id: key,
            image,
            outfitImage,
            outfitEnabled: entry.outfitEnabled === true && !!outfitImage,
            outfitStrength: clampStrengthV5Bridge(entry.outfitStrength, 1),
            enabled: entry.enabled !== false,
            character: entry.character !== false,
            style: entry.style !== false,
            strength: clampRefFloatBridge(entry.strength, existing ? existing.strength : 1),
            strengthV5: clampStrengthV5Bridge(entry.strengthV5,
                existing && typeof existing.strengthV5 === 'number' ? existing.strengthV5 : clampRefFloatBridge(entry.strength, 1)),
            fidelity: clampRefFloatBridge(entry.fidelity, existing ? existing.fidelity : 1),
            styleOverride: entry.styleOverride === true,
            sourceSig: String(entry.cacheSig || entry.sourceSig || '').trim(),
            ts: Date.now()
        };
        if (!record.sourceSig && existing) record.sourceSig = existing.sourceSig || '';
        record.prepSig = referenceImagePrepSig(image);
        try {
            if (!existing) existing = await refCacheGet(key);
            if (image && existing && existing.prepSig === record.prepSig && existing.data) {
                record.data = existing.data;
            }
        } catch (_) {}
        memRefSource.set(key, record);
        const prevPrepSig = existing ? (existing.prepSig || referenceImagePrepSig(existing.image)) : '';
        if (prevPrepSig && prevPrepSig !== record.prepSig) memRefPrepared.delete(key);
        await refCachePut(record);
        dbg('refSource STORE ' + key.slice(0, 8));
    }

    async function deleteRefSourceEntry(id) {
        const key = String(id || '').trim();
        if (!key) return;
        memRefSource.delete(key);
        memRefPrepared.delete(key);
        try { await refCacheDelete(key); } catch (e) { dbg('refSourceDelete failed: ' + e); }
        dbg('refSource DELETE ' + key.slice(0, 8));
    }

    async function syncImageReferencesFromDom() {
        // Every copy on the page, newest gen wins. The home screen and an open
        // modal can both carry one; reading only the first meant an older copy
        // could hide the change you just made.
        //
        // The payload can be megabytes (every reference photo). Its gen is in
        // the first few characters, so read that first and only parse the copy
        // that is actually new. Parsing all of it on every scan was the lag in
        // stories with many references.
        let best = null, bestGen = _lastRefSyncGen;
        for (const el of document.querySelectorAll('[data-partid="nai-image-references-sync"]')) {
            const g = peekHiddenPartGen(el);
            if (g > bestGen) { best = el; bestGen = g; }
        }
        if (!best) return;
        const parsed = parseJsonFromHiddenPart(best);
        if (!parsed || typeof parsed.gen !== 'number' || parsed.gen <= _lastRefSyncGen) return;
        _lastRefSyncGen = parsed.gen;
        if (Array.isArray(parsed.contacts) && parsed.contacts.length) {
            memContactsRoster = parsed.contacts;
        }
        const action = String(parsed.action || '');
        if (action === 'bulk' && parsed.references && typeof parsed.references === 'object') {
            for (const [id, entry] of Object.entries(parsed.references)) {
                await upsertRefSourceEntry(id, entry);
            }
            dbg('refSource bulk sync gen=' + parsed.gen + ' count=' + Object.keys(parsed.references).length);
        } else if (action === 'upsert' && parsed.references && typeof parsed.references === 'object') {
            for (const [id, entry] of Object.entries(parsed.references)) {
                await upsertRefSourceEntry(id, entry);
            }
            dbg('refSource upsert sync gen=' + parsed.gen);
        } else if (action === 'delete' && Array.isArray(parsed.ids)) {
            for (const id of parsed.ids) {
                await deleteRefSourceEntry(id);
            }
            dbg('refSource delete sync gen=' + parsed.gen);
        }
        _imageRefsDomCache = null;
    }

    function findContactByAngleNameBridge(namePart, fallbackContact) {
        const trimmed = String(namePart || '').trim();
        if (!trimmed) return fallbackContact || null;
        const lc = trimmed.toLowerCase();
        const lcFst = lc.split(/\s+/)[0] || lc;
        const match = (c) => {
            const displayName = typeof c.displayName === 'string' ? c.displayName : '';
            const cId = String(c.charId || '').toLowerCase();
            const cDN = displayName.toLowerCase();
            const cLB = String(c.lorebookId || '').toLowerCase();
            const cFull = String(c.fullName || '').toLowerCase();
            const cFullFst = cFull.split(/\s+/)[0] || cFull;
            return cId === lc || cId === lcFst ||
                cDN === lc || cDN === lcFst ||
                cDN.startsWith(lcFst) ||
                cLB === lc || cLB === lcFst ||
                cFull === lc || cFull === lcFst ||
                cFullFst === lc || cFullFst === lcFst;
        };
        return memContactsRoster.find(match) || null;
    }

    function collectPreciseReferenceContactIdsFromPrompt(promptForParse, senderContact) {
        const text = String(promptForParse || '');
        if (!text.includes('\u2997') && !text.includes('\u27ec')) return [];
        const ordered = [];
        const seen = new Set();
        const pushId = (namePart, fallback) => {
            const c = findContactByAngleNameBridge(namePart, fallback);
            const id = c && c.lorebookId ? String(c.lorebookId).trim() : '';
            if (!id || seen.has(id)) return;
            seen.add(id);
            ordered.push(id);
        };
        const sceneMatch = text.match(/\u2997([\s\S]*?)\u2998/);
        if (sceneMatch) {
            const baseNameMatch = sceneMatch[1].match(/\u27e8([^\u27e9]*)\u27e9/);
            if (baseNameMatch) pushId(baseNameMatch[1].trim(), senderContact || null);
        }
        const charRegex = /\u27ec([\s\S]*?)\u27ed/g;
        let cm;
        while ((cm = charRegex.exec(text)) !== null) {
            const block = cm[1];
            const nameMatch = block.match(/\u27e8([^\u27e9]*)\u27e9/);
            pushId(nameMatch ? nameMatch[1].trim() : '', senderContact || null);
        }
        return ordered;
    }

    async function buildPreciseReferencePayloadFromIdb(contactIds) {
        const descriptions = [];
        const images = [];
        const extracted = [];
        const secondaryStrength = [];
        const strength = [];
        const strengthV5 = [];
        const lorebookIds = [];
        const cacheSig = [];
        for (const id of contactIds) {
            const entry = await getRefSourceEntry(id);
            if (!referenceEntryAppliesToGenerationBridge(entry)) {
                // 8.4.21: no usable character photo, but an outfit photo still goes alone.
                if (referenceEntryHasOutfitBridge(entry)) {
                    const _os = clampStrengthV5Bridge(entry.outfitStrength, 1);
                    descriptions.push({ caption: { base_caption: 'costume', char_captions: [] }, legacy_uc: false });
                    images.push(id);
                    lorebookIds.push(id);
                    cacheSig.push((entry.sourceSig || '') + '#outfit');
                    extracted.push(1);
                    secondaryStrength.push(0);
                    strength.push(Math.min(1, _os));
                    strengthV5.push(_os);
                }
                continue;
            }
            const character = entry.character !== false;
            const style = entry.style !== false;
            const base_caption = referenceCaptionTokenBridge(character, style);
            if (!base_caption) continue;
            descriptions.push({ caption: { base_caption, char_captions: [] }, legacy_uc: false });
            images.push(id);
            lorebookIds.push(id);
            cacheSig.push(entry.sourceSig || '');
            extracted.push(1);
            secondaryStrength.push(clampRefFloatBridge(1 - clampRefFloatBridge(entry.fidelity, 1), 1));
            strength.push(clampRefFloatBridge(entry.strength, 1));
            strengthV5.push(entryStrengthV5Bridge(entry));
        }
        if (!images.length) return null;
        return { descriptions, images, extracted, secondaryStrength, strength, strengthV5, lorebookIds, cacheSig };
    }

    async function resolvePreciseReferenceForGeneration(meta) {
        if (!meta || typeof meta !== 'object') return null;
        const prompt = String(meta.flexyPrompt || meta.prompt || '');
        let contactIds = [];
        if (meta.preciseReference && Array.isArray(meta.preciseReference.lorebookIds) && meta.preciseReference.lorebookIds.length) {
            contactIds = meta.preciseReference.lorebookIds.map(id => String(id || '').trim()).filter(Boolean);
        } else if (prompt) {
            const senderContact = meta.senderLorebookId
                ? memContactsRoster.find(c => c.lorebookId === meta.senderLorebookId) || null
                : null;
            contactIds = collectPreciseReferenceContactIdsFromPrompt(prompt, senderContact);
        }
        if (!contactIds.length && meta.senderLorebookId) {
            contactIds = [String(meta.senderLorebookId).trim()].filter(Boolean);
        }
        if (!contactIds.length) return null;
        return buildPreciseReferencePayloadFromIdb(contactIds);
    }

    async function getPreparedReferenceImage(lorebookId, sourceB64OrDataUrl) {
        const key = String(lorebookId || '').trim();
        let sourceImage = String(sourceB64OrDataUrl || '').trim();
        const srcMem = key ? memRefSource.get(key) : null;
        if (!sourceImage && srcMem?.image) sourceImage = String(srcMem.image);
        if (!sourceImage && key) {
            const srcEntry = await getRefSourceEntry(key);
            if (srcEntry?.image) sourceImage = String(srcEntry.image);
        }
        if (!sourceImage) throw new Error('empty reference image');
        const prepSig = referenceImagePrepSig(sourceImage);
        if (key && prepSig) {
            const mem = memRefPrepared.get(key);
            if (mem && mem.prepSig === prepSig && mem.data) {
                dbg('refCache mem HIT ' + key.slice(0, 8));
                return mem.data;
            }
            if (srcMem?.data) {
                const srcPrepSig = srcMem.prepSig || referenceImagePrepSig(srcMem.image);
                if (srcPrepSig === prepSig) {
                    memRefPrepared.set(key, { data: srcMem.data, prepSig });
                    dbg('refCache memSrc HIT ' + key.slice(0, 8));
                    return srcMem.data;
                }
            }
            try {
                const rec = await refCacheGet(key);
                if (rec && typeof rec.data === 'string' && rec.data) {
                    const recPrepSig = rec.prepSig || referenceImagePrepSig(rec.image || sourceImage);
                    if (recPrepSig === prepSig) {
                        memRefPrepared.set(key, { data: rec.data, prepSig });
                        if (srcMem) {
                            srcMem.data = rec.data;
                            srcMem.prepSig = prepSig;
                        }
                        dbg('refCache idb HIT ' + key.slice(0, 8));
                        return rec.data;
                    }
                }
            } catch (e) { dbg('refCacheGet failed: ' + e); }
        }
        const prepared = await normalizeDirectorReferenceImage(sourceImage);
        if (key && prepSig) {
            memRefPrepared.set(key, { data: prepared, prepSig });
            try {
                const existing = await refCacheGet(key);
                const record = {
                    id: key,
                    ...(existing && existing.image ? existing : {}),
                    data: prepared,
                    prepSig,
                    ts: Date.now()
                };
                if (!record.image) record.image = sourceImage;
                memRefSource.set(key, record);
                refCachePut(record).catch(e => dbg('refCachePut failed: ' + e));
            } catch (e) { dbg('refCachePut failed: ' + e); }
            dbg('refCache STORE ' + key.slice(0, 8) + ' len=' + prepared.length);
        }
        return prepared;
    }

    // Source may be any image/* data URL from naiscript storage — output raw PNG 1024×1536 letterbox.
    function normalizeDirectorReferenceImage(b64OrDataUrl) {
        return new Promise((resolve, reject) => {
            const src = String(b64OrDataUrl || '').trim();
            if (!src) { reject(new Error('empty reference image')); return; }
            const img = new Image();
            img.onload = () => {
                try {
                    const targetW = 1024;
                    const targetH = 1536;
                    const srcW = img.naturalWidth || img.width;
                    const srcH = img.naturalHeight || img.height;
                    if (!srcW || !srcH) { reject(new Error('invalid reference dimensions')); return; }
                    const srcRatio = srcW / srcH;
                    const targetRatio = targetW / targetH;
                    let newW, newH;
                    if (srcRatio > targetRatio) {
                        newW = targetW;
                        newH = Math.round(targetW / srcRatio);
                    } else {
                        newH = targetH;
                        newW = Math.round(targetH * srcRatio);
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = targetW;
                    canvas.height = targetH;
                    const ctx = canvas.getContext('2d');
                    ctx.fillStyle = '#000';
                    ctx.fillRect(0, 0, targetW, targetH);
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'high';
                    const offX = Math.floor((targetW - newW) / 2);
                    const offY = Math.floor((targetH - newH) / 2);
                    ctx.drawImage(img, offX, offY, newW, newH);
                    resolve(canvas.toDataURL('image/png').split(',')[1]);
                } catch (e) { reject(e); }
            };
            img.onerror = () => reject(new Error('reference image load failed'));
            img.src = src.startsWith('data:') ? src : ('data:image/png;base64,' + stripB64DataUrl(src));
        });
    }

    function overlayPreciseReferenceFlagsFromMem(metaPr) {
        if (!metaPr || !Array.isArray(metaPr.lorebookIds) || !metaPr.lorebookIds.length) return null;
        const descriptions = [];
        const images = [];
        const extracted = [];
        const secondaryStrength = [];
        const strength = [];
        const strengthV5 = [];
        const lorebookIds = [];
        const cacheSig = [];
        // A shot can carry its own strength (the Camera's Adjust panel). Those
        // numbers were being overwritten with the contact's saved Strength.
        const shotStrength = metaPr.shotStrength === true && Array.isArray(metaPr.strength)
            && metaPr.strength.length === metaPr.lorebookIds.length;
        for (let _mi = 0; _mi < metaPr.lorebookIds.length; _mi++) {
            const id = metaPr.lorebookIds[_mi];
            const key = String(id || '').trim();
            if (!key) continue;
            const entry = memRefSource.get(key);
            if (entry && !referenceEntryAppliesToGenerationBridge(entry) && referenceEntryHasOutfitBridge(entry)) {
                // 8.4.21: outfit photo without a usable character photo.
                const _os = clampStrengthV5Bridge(entry.outfitStrength, 1);
                descriptions.push({ caption: { base_caption: 'costume', char_captions: [] }, legacy_uc: false });
                images.push(key);
                lorebookIds.push(key);
                cacheSig.push((entry.sourceSig || '') + '#outfit');
                extracted.push(1);
                secondaryStrength.push(0);
                strength.push(Math.min(1, _os));
                strengthV5.push(_os);
                continue;
            }
            if (!entry || !referenceEntryAppliesToGenerationBridge(entry)) continue;
            const character = entry.character !== false;
            const style = entry.style !== false;
            const base_caption = referenceCaptionTokenBridge(character, style);
            if (!base_caption) continue;
            descriptions.push({ caption: { base_caption, char_captions: [] }, legacy_uc: false });
            images.push(key);
            lorebookIds.push(key);
            cacheSig.push(entry.sourceSig || '');
            extracted.push(1);
            secondaryStrength.push(clampRefFloatBridge(1 - clampRefFloatBridge(entry.fidelity, 1), 1));
            strength.push(clampRefFloatBridge(shotStrength ? metaPr.strength[_mi] : entry.strength, 1));
            const _shotV5 = shotStrength && Array.isArray(metaPr.strengthV5) ? metaPr.strengthV5[_mi]
                : shotStrength ? metaPr.strength[_mi] : undefined;
            strengthV5.push(_shotV5 !== undefined ? clampStrengthV5Bridge(_shotV5, 1) : entryStrengthV5Bridge(entry));
        }
        if (!images.length) return null;
        return { descriptions, images, extracted, secondaryStrength, strength, strengthV5, lorebookIds, cacheSig };
    }

    // 8.4.14: a style reference for every V5 image (Settings > Image Generation
    // in the script). Stored like a character reference under the id __style__,
    // sent with base_caption "style". Independent of character references, so it
    // still goes when a shot has none, or when Focus says "No references".
    const STYLE_REF_ID = '__style__';
    async function buildDirectorReferenceParams(preciseReference, meta) {
        const base = await buildCharacterReferenceParams(preciseReference, meta);
        try {
            const model = pickModel(meta || {}, null);
            if (!isV5ModelBridge(model)) return base;
            if (meta && meta.noStyleReference === true) return base;
            const e = memRefSource.get(STYLE_REF_ID) || await getRefSourceEntry(STYLE_REF_ID);
            if (!e || e.enabled === false || !e.image) return base;
            const img = await getPreparedReferenceImage(STYLE_REF_ID, e.image);
            const sV5 = clampStrengthV5Bridge(e.strengthV5, 1);
            const desc = { caption: { base_caption: 'style', char_captions: [] }, legacy_uc: false };
            if (!base || !Array.isArray(base.director_reference_images) || !base.director_reference_images.length) {
                return {
                    deliberate_euler_ancestral_bug: false,
                    controlnet_strength: 1,
                    director_reference_descriptions: [desc],
                    director_reference_images: [img],
                    director_reference_information_extracted: [1],
                    director_reference_secondary_strength_values: [0],
                    director_reference_strength_values: [Math.min(1, sV5)],
                    __strengthV5: [sV5]
                };
            }
            const n0 = base.director_reference_images.length;
            const v5 = Array.isArray(base.__strengthV5) && base.__strengthV5.length === n0
                ? base.__strengthV5 : base.director_reference_strength_values.slice();
            base.director_reference_descriptions = base.director_reference_descriptions.concat([desc]);
            base.director_reference_images = base.director_reference_images.concat([img]);
            base.director_reference_information_extracted = base.director_reference_information_extracted.concat([1]);
            base.director_reference_secondary_strength_values = base.director_reference_secondary_strength_values.concat([0]);
            base.director_reference_strength_values = base.director_reference_strength_values.concat([Math.min(1, sV5)]);
            base.__strengthV5 = v5.concat([sV5]);
            return base;
        } catch (err) {
            dbg('style reference skipped: ' + err);
            return base;
        }
    }

    // 8.4.21: references from generated images in the preview cache. The PNG is used
    // when the cache has it. A missing image is skipped. Null when none is found.
    async function buildGeneratedImageReferenceParams(ids) {
        const images = [];
        for (const raw of ids.slice(0, 4)) {
            const id = String(raw || '').trim();
            if (!id) continue;
            try {
                const cached = await sessionLoad(id);
                const src = cached && (cached.pngBase64 || cached.jpegBase64);
                if (!src) { dbg('reference image ' + id.slice(0, 24) + ' is not in the cache'); continue; }
                images.push(await getPreparedReferenceImage('genref#' + id, src));
            } catch (e) { dbg('reference image ' + id.slice(0, 24) + ' skipped: ' + e); }
        }
        if (!images.length) {
            toast('The reference image is not on this device yet. This image uses no reference.', '#78350f', 5500);
            return null;
        }
        const desc = images.map(() => ({ caption: { base_caption: 'character', char_captions: [] }, legacy_uc: false }));
        return {
            deliberate_euler_ancestral_bug: false,
            controlnet_strength: 1,
            director_reference_descriptions: desc,
            director_reference_images: images,
            director_reference_information_extracted: images.map(() => 1),
            director_reference_secondary_strength_values: images.map(() => 0),
            director_reference_strength_values: images.map(() => 1),
            __strengthV5: null
        };
    }

    async function buildCharacterReferenceParams(preciseReference, meta) {
        // An explicit refusal, and it has to be checked FIRST.
        //
        // The script removes preciseReference from the meta when a shot must not
        // carry references — V5, or Focus set to "No references". The fallback
        // below then rebuilt them from the local cache using the names in the
        // meta, so the refusal was silently undone and V5 shots kept using the
        // reference photos. Swapping a character's reference visibly changed the
        // result, which is how this was caught.
        //
        // noReferences says "this was deliberate, do not reconstruct".
        if (meta && meta.noReferences === true) {
            dbg('references suppressed for this generation');
            return {};
        }

        // 8.4.21: an external app can name earlier generated images as the
        // references (meta.referenceImageIds), such as Streamr's VTuber base avatar.
        // They replace the contact references for this card.
        if (meta && Array.isArray(meta.referenceImageIds) && meta.referenceImageIds.length) {
            const fromIds = await buildGeneratedImageReferenceParams(meta.referenceImageIds);
            if (fromIds) return fromIds;
        }

        let pr = preciseReference;
        if (meta?.preciseReference?.lorebookIds?.length) {
            pr = overlayPreciseReferenceFlagsFromMem(meta.preciseReference)
                || await resolvePreciseReferenceForGeneration(meta)
                || meta.preciseReference;
        } else if (meta) {
            const fromIdb = await resolvePreciseReferenceForGeneration(meta);
            if (fromIdb) pr = fromIdb;
        }
        if (!pr || !Array.isArray(pr.images) || pr.images.length === 0) return {};
        let descriptions = Array.isArray(pr.descriptions) ? pr.descriptions : [];
        if (descriptions.length === 0) return {};
        // 8.4.21: costume-only entries (an outfit with no character photo) exist
        // on V5 only. On 4.5 they are dropped, and if that leaves nothing, so is
        // the whole reference block.
        if (!isV5ModelBridge(pickModel(meta, null)) && descriptions.some(isCostumeDescriptionBridge)) {
            const _n = pr.images.length;
            const _keep = [];
            for (let i = 0; i < _n; i++) if (!isCostumeDescriptionBridge(descriptions[i])) _keep.push(i);
            if (!_keep.length) return {};
            const _sel = (arr) => (Array.isArray(arr) && arr.length === _n) ? _keep.map(i => arr[i]) : null;
            pr = {
                ...pr,
                descriptions: _sel(descriptions) || descriptions,
                images: _keep.map(i => pr.images[i]),
                extracted: _sel(pr.extracted),
                secondaryStrength: _sel(pr.secondaryStrength),
                strength: _sel(pr.strength),
                strengthV5: _sel(pr.strengthV5),
                lorebookIds: _sel(pr.lorebookIds) || pr.lorebookIds,
                cacheSig: _sel(pr.cacheSig) || pr.cacheSig
            };
            descriptions = pr.descriptions;
        }
        try {
            const loreIds = Array.isArray(pr.lorebookIds) ? pr.lorebookIds : [];
            const images = [];
            const _costumeIds = new Set();
            for (let i = 0; i < pr.images.length; i++) {
                const loreId = loreIds[i] || `ref${i}`;
                if (isCostumeDescriptionBridge(descriptions[i])) {
                    const ce = memRefSource.get(loreId) || await getRefSourceEntry(loreId);
                    if (!ce || !ce.outfitImage) throw new Error('empty outfit image');
                    _costumeIds.add(loreId);
                    images.push(await getPreparedReferenceImage(loreId + '#outfit', ce.outfitImage));
                } else {
                    images.push(await getPreparedReferenceImage(loreId, ''));
                }
            }
            let n = images.length;
            let desc = descriptions.length === n ? descriptions : descriptions.slice(0, n);
            // Outfit references (V5 only, NovelAI calls them "costume"): one more
            // reference per character who has an outfit photo switched on.
            let _outfitStrengths = [];
            const _model = pickModel(meta, null);
            if (isV5ModelBridge(_model)) {
                const extraImgs = [], extraDesc = [];
                for (const id of loreIds) {
                    if (!id) continue;
                    if (_costumeIds.has(id)) continue;
                    const e = memRefSource.get(id) || await getRefSourceEntry(id);
                    if (!e || e.outfitEnabled !== true || !e.outfitImage) continue;
                    try {
                        extraImgs.push(await getPreparedReferenceImage(id + '#outfit', e.outfitImage));
                        extraDesc.push({ caption: { base_caption: 'costume', char_captions: [] }, legacy_uc: false });
                        _outfitStrengths.push(clampStrengthV5Bridge(e.outfitStrength, 1));
                    } catch (oe) { dbg('outfit reference skipped for ' + String(id).slice(0, 8) + ': ' + oe); }
                }
                if (extraImgs.length) {
                    dbg('adding ' + extraImgs.length + ' outfit reference(s)');
                    const baseN = n;
                    images.push(...extraImgs);
                    desc = desc.slice(0, baseN).concat(extraDesc);
                    n = images.length;
                    const pad = (arr, fill, extra) => (Array.isArray(arr) && arr.length === baseN ? arr : Array.from({ length: baseN }, () => fill)).concat(extra);
                    pr = {
                        ...pr,
                        extracted: pad(pr.extracted, 1, extraImgs.map(() => 1)),
                        secondaryStrength: pad(pr.secondaryStrength, 0, extraImgs.map(() => 0)),
                        strength: pad(pr.strength, 1, _outfitStrengths.map(v => Math.min(1, v))),
                        strengthV5: pad(pr.strengthV5, 1, _outfitStrengths)
                    };
                }
            }
            return {
                deliberate_euler_ancestral_bug: false,
                controlnet_strength: 1,
                director_reference_descriptions: desc,
                director_reference_images: images,
                director_reference_information_extracted: (Array.isArray(pr.extracted) && pr.extracted.length === n)
                    ? pr.extracted : images.map(() => 1),
                director_reference_secondary_strength_values: (Array.isArray(pr.secondaryStrength) && pr.secondaryStrength.length === n)
                    ? pr.secondaryStrength : images.map(() => 0),
                director_reference_strength_values: (Array.isArray(pr.strength) && pr.strength.length === n)
                    ? pr.strength : images.map(() => 1),
                // Not sent: finalizeDirectorRefForModel swaps these in on V5.
                __strengthV5: (Array.isArray(pr.strengthV5) && pr.strengthV5.length === n) ? pr.strengthV5 : null
            };
        } catch (e) {
            console.error('[NAI Bridge] director reference prep failed:', e);
            toast('Precise Reference image invalid — skipped for this generation.', '#78350f', 5500);
            return {};
        }
    }

    function buildV4PromptPayload(prompt, negative, charCaptions) {
        return {
            v4_prompt: {
                caption: {
                    base_caption: prompt,
                    char_captions: buildCharCaptions(charCaptions, false)
                },
                use_coords: false,
                use_order: true,
                legacy_uc: false
            },
            v4_negative_prompt: {
                caption: {
                    base_caption: negative,
                    char_captions: buildCharCaptions(charCaptions, true)
                },
                use_coords: false,
                use_order: true,
                legacy_uc: false
            }
        };
    }

    // ── Meta cache ────────────────────────────────────────────────────────────
    let _metaCache = null;

    function invalidateMetaCache() {
        _metaCache = null;
        _imageRefsDomCache = null;
    }

    let _imageRefsDomCache = null;

    function isLikelyBase64ImagePayload(value) {
        const t = String(value || '').trim();
        if (!t) return false;
        if (t.startsWith('data:image')) return true;
        return t.length > 180;
    }

    // Reads "gen" from the head of a hidden JSON part without touching the rest.
    function peekHiddenPartGen(el) {
        if (!el) return -1;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
        let node;
        while ((node = walker.nextNode())) {
            const head = node.data.slice(0, 200);
            if (head.indexOf('{') === -1) continue;
            const m = head.match(/"gen"\s*:\s*(\d+)/);
            return m ? Number(m[1]) : -1;
        }
        return -1;
    }

    function parseJsonFromHiddenPart(el) {
        if (!el) return null;
        let jsonText = '';
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
        let node;
        while ((node = walker.nextNode())) {
            const t = node.textContent.trim();
            if (t.startsWith('{')) { jsonText = t; break; }
        }
        if (!jsonText) {
            const raw = el.textContent || '';
            const idx = raw.indexOf('{');
            if (idx !== -1) jsonText = raw.slice(idx);
        }
        if (!jsonText.startsWith('{')) return null;
        try { return JSON.parse(jsonText); } catch { return null; }
    }

    function readImageReferencesStoreFromDom() {
        if (_imageRefsDomCache) return _imageRefsDomCache;
        const el = document.querySelector('[data-partid="nai-image-references-store"]');
        const parsed = parseJsonFromHiddenPart(el);
        const refs = (parsed && parsed.references && typeof parsed.references === 'object') ? parsed.references : {};
        _imageRefsDomCache = refs;
        return refs;
    }

    async function resolvePreciseReferenceImageSourceAsync(lorebookId, imagesSlot, cacheSig) {
        const id = String(lorebookId || '').trim();
        const slot = String(imagesSlot || '').trim();
        const sig = String(cacheSig || '').trim();
        if (id) {
            const fromIdb = await getRefSourceEntry(id);
            if (fromIdb && fromIdb.image) {
                return { b64: fromIdb.image, sig: fromIdb.sourceSig || sig };
            }
        }
        if (slot && !isLikelyBase64ImagePayload(slot)) {
            const store = readImageReferencesStoreFromDom();
            const entry = store[id] || store[slot];
            if (entry && entry.image) return { b64: entry.image, sig };
        }
        if (slot && isLikelyBase64ImagePayload(slot)) return { b64: slot, sig };
        const store = readImageReferencesStoreFromDom();
        if (id && store[id] && store[id].image) return { b64: store[id].image, sig };
        return { b64: slot, sig };
    }

    // Parsed meta per element, reused while its text (and its flexy text) is
    // unchanged. The meta cache is cleared on every DOM change, so without this
    // every visible card's JSON was re-parsed after every new bubble.
    const _metaParseCache = new WeakMap();

    function findAllMetas() {
        if (_metaCache) return _metaCache;
        const results = [];
        // One pass for all flexy nodes instead of a whole-page search per card.
        const _flexyIdx = new Map();
        for (const fn of document.querySelectorAll('[data-partid^="nai-flexy-"]')) {
            _flexyIdx.set(fn.getAttribute('data-partid'), fn);
        }
        for (const el of document.querySelectorAll('[data-partid^="nai-meta-"]')) {
            const _rawText = el.textContent || '';
            const _cached = _metaParseCache.get(el);
            if (_cached && _cached.text === _rawText) {
                const _fid = _cached.flexId;
                const _fn = _fid ? _flexyIdx.get('nai-flexy-' + _fid) : null;
                const _ft = _fn ? (_fn.textContent || '') : '';
                if (_ft === _cached.flexText) {
                    if (_cached.data) results.push({ ..._cached.data });
                    continue;
                }
            }
            // The meta JSON is stored as button label text (text: metaJson, fontSize:0px)
            // Walk all text nodes to find the JSON string, skipping SVG content
            let jsonText = '';
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
            let node;
            while ((node = walker.nextNode())) {
                const t = node.textContent.trim();
                if (t.startsWith('{')) { jsonText = t; break; }
                if (t.includes('{') && t.includes('"msgId"')) { jsonText = t.slice(t.indexOf('{')); break; }
            }
            // Fallback: raw textContent, extract JSON substring
            if (!jsonText) {
                const raw = el.textContent || '';
                const idx = raw.indexOf('{"msgId"');
                if (idx !== -1) jsonText = raw.slice(idx);
            }
            if (!jsonText.startsWith('{')) continue;
            try {
                const data = JSON.parse(jsonText);
                if (data && (data.msgId || data.imageId) && data.prompt !== undefined) {
                    const flexId = data.msgId || data.imageId;
                    const flexyNode = _flexyIdx.get('nai-flexy-' + flexId) || null;
                    if (flexyNode) {
                        const flexy = parseFlexyJsonFromNode(flexyNode);
                        if (flexy) Object.assign(data, flexy);
                    }
                    _metaParseCache.set(el, { text: _rawText, flexId, flexText: flexyNode ? (flexyNode.textContent || '') : '', data: { ...data } });
                    results.push(data);
                } else {
                    _metaParseCache.set(el, { text: _rawText, flexId: '', flexText: '', data: null });
                }
            } catch {}
        }
        _metaCache = results;
        return results;
    }

    // Read the auto-download flag — takes msgId so it reads from the correct message's node
    // Cache of the most recently observed autoDownload setting.
    // Updated every time nai-dl-cfg nodes are visible so generate() can still
    // respect the flag even after the user navigates away and the DOM unmounts.
    let _cachedAutoDownload = false;

    function readDownloadFlag(msgId) {
        const el = document.querySelector(`[data-partid="nai-dl-cfg-${msgId}"]`);
        if (!el) {
            // Node not found — safe default: do NOT download
            return false;
        }
        const text = (el.textContent || '').trim();
        // Explicit check: only return true if text ends with ":true"
        const val = text.endsWith(':true');
        _cachedAutoDownload = val; // refresh cache while node is visible
        return val;
    }

    // Refresh the cached download/autoView flags from any visible config node.
    function refreshAutoDownloadCache() {
        const dlNode = document.querySelector('[data-partid^="nai-dl-cfg-"]');
        if (dlNode) {
            const text = (dlNode.textContent || '').trim();
            _cachedAutoDownload = text.endsWith(':true');
        }
    }

    // ── Bubble / anchor finding ───────────────────────────────────────────────
    // Primary: data-partid="msg-{msgId}" set by NAIScript on the bubble box.
    // Fallback: walk up from meta node to first div with bubble background color.
    const BUBBLE_BG = ['rgb(45, 45, 48)', 'rgb(0, 122, 204)'];
    const _bubbleCache = new Map();

    function findBubble(msgId) {
        if (_bubbleCache.has(msgId)) {
            const cached = _bubbleCache.get(msgId);
            if (cached && cached.isConnected) return cached;
            _bubbleCache.delete(msgId);
        }

        const byPartId = document.querySelector(`[data-partid="msg-${msgId}"]`);
        if (byPartId) { _bubbleCache.set(msgId, byPartId); return byPartId; }

        // Fallback: walk up from meta node
        const metaNode = document.querySelector(`[data-partid="nai-meta-${msgId}"]`);
        if (metaNode) {
            let node = metaNode.parentElement;
            for (let d = 0; node && node !== document.body && d < 20; d++, node = node.parentElement) {
                if (BUBBLE_BG.includes(node.style && node.style.backgroundColor)) {
                    _bubbleCache.set(msgId, node);
                    return node;
                }
            }
        }
        return null;
    }

    // Find the direct child of bubble that wraps the meta node — insertion anchor for preview/spinner
    function findMetaAnchor(bubble, msgId) {
        const metaNode = document.querySelector(`[data-partid="nai-meta-${msgId}"]`);
        if (!metaNode || !bubble) return null;
        let node = metaNode;
        while (node.parentElement && node.parentElement !== bubble) node = node.parentElement;
        return node.parentElement === bubble ? node : null;
    }

    // Insert el after the meta anchor, before any existing spinner/preview
    function insertAfterMeta(bubble, msgId, el) {
        const anchor = findMetaAnchor(bubble, msgId);
        if (anchor) {
            const firstInjected = bubble.querySelector('.nai-spinner, .nai-preview');
            if (firstInjected && firstInjected !== el) bubble.insertBefore(el, firstInjected);
            else anchor.after(el);
        } else {
            bubble.appendChild(el);
        }
    }

    // ── Status label ──────────────────────────────────────────────────────────
    function findLabelEl(msgId) {
        return document.querySelector(`[data-partid="nai-label-${msgId}"]`) || null;
    }

    function setBubbleLabel(msgId, text) {
        const el = findLabelEl(msgId);
        if (!el) return;
        if (text) {
            el.textContent = text;
            el.style.display = 'block';
        } else {
            el.style.display = 'none';
        }
    }

    function hideBubbleLabel(msgId) {
        setBubbleLabel(msgId, '');
    }

    // ── Button management ─────────────────────────────────────────────────────
    function findButtons(msgId) {
        return {
            gen:    document.querySelector(`[data-partid="nai-btn-gen-${msgId}"]`),
            aspect: document.querySelector(`[data-partid="nai-btn-aspect-${msgId}"]`),
            dl:     document.querySelector(`[data-partid="nai-btn-dl-${msgId}"]`)
        };
    }

    // ── Animated border ───────────────────────────────────────────────────────
    // Applied to the chat scroll area during generation.
    // NAIScript renders the scroll area with a specific gradient background and border-radius:16px.
    // Find the chat message scroll area.
    // Primary: data-partid="chat-scroll-area" set by NAIScript.
    function findChatScrollArea() {
        return document.querySelector('[data-partid="chat-scroll-area"]');
    }

    function isDiscardMsgId(msgId) {
        return String(msgId || '').startsWith('discard-');
    }

    function parseDiscardContactId(msgId, meta) {
        if (meta && meta.discardContactId) return String(meta.discardContactId);
        const m = String(msgId || '').match(/^discard-\d+-(.+)$/);
        if (m) return m[1];
        return String(msgId || '').replace(/^discard-/, '');
    }

    function getDiscardImageAreaEl(msgId, contactId) {
        const cid = contactId || parseDiscardContactId(msgId);
        if (cid) {
            const area = document.querySelector(`[data-partid="card-image-area-${cid}"]`);
            if (area) return area;
        }
        return document.querySelector(`[data-partid="nai-card-${msgId}"]`);
    }

    function isLustronCard(msgId) {
        const card = document.querySelector(`[data-partid="nai-card-${msgId}"]`);
        return !!(card && card.closest('[data-partid^="lustron-post-"]'));
    }

    function applyLustronPostImageSizing(msgId, width, height) {
        if (!msgId) return;
        const w = Number(width) || 0;
        const h = Number(height) || 0;
        if (w <= 0 || h <= 0) return;
        const ar = `${w} / ${h}`;
        const targets = [
            document.querySelector(`[data-partid="nai-card-${msgId}"]`),
            document.querySelector(`[data-partid="lustron-post-image-lock-${msgId}"]`)
        ];
        for (const el of targets) {
            if (!(el instanceof HTMLElement)) continue;
            if (el.dataset.naiLustronAspect === ar) continue;
            el.dataset.naiLustronAspect = ar;
            el.style.width = '100%';
            el.style.maxWidth = '100%';
            el.style.flexShrink = '0';
            el.style.borderRadius = '0';
            el.style.aspectRatio = ar;
            el.style.height = '';
            el.style.minHeight = '0';
        }
    }

    function applyLustronCardAspectRatio(msgId, width, height) {
        if (!msgId || !isLustronCard(msgId)) return;
        applyLustronPostImageSizing(msgId, width, height);
    }

    function syncLustronPostAspectsFromDom() {
        invalidateMetaCache();
        for (const meta of findAllMetas()) {
            if (!isLustronCard(meta.msgId)) continue;
            const w = meta.displayWidth || meta.width;
            const h = meta.displayHeight || meta.height;
            if (w && h) applyLustronPostImageSizing(meta.msgId, w, h);
        }
    }

    function getImageCardEl(msgId, contactId) {
        if (isDiscardMsgId(msgId)) return getDiscardImageAreaEl(msgId, contactId);
        return document.querySelector(`[data-partid="nai-card-${msgId}"]`);
    }

    function addGeneratingBorder(bubble, msgId) {
        if (msgId && isDiscardMsgId(msgId)) return;
        if (msgId && isLustronCard(msgId)) return;
        const isScrollrBubble = !!(bubble && bubble.querySelector && bubble.querySelector('[data-partid^="scrollr-post-nest-"]'));
        if (isScrollrBubble) {
            bubble.classList.add('nai-generating');
            return;
        }
        const card = msgId ? document.querySelector(`[data-partid="nai-card-${msgId}"]`) : null;
        if (card) {
            card.classList.add('nai-generating');
            return;
        }
        if (bubble) bubble.classList.add('nai-generating');
    }

    function removeGeneratingBorder(msgId) {
        if (!msgId) {
            document.querySelectorAll('.nai-generating').forEach(el => el.classList.remove('nai-generating'));
            return;
        }
        if (isDiscardMsgId(msgId)) return;

        const bubble = findBubble(msgId);
        if (bubble) bubble.classList.remove('nai-generating');

        const card = document.querySelector(`[data-partid="nai-card-${msgId}"]`);
        if (card) card.classList.remove('nai-generating');
    }

    // ── Emoji button hover ────────────────────────────────────────────────────
    // NAIScript marks emoji/kaomoji picker buttons with explicit data-partid.
    function applyEmojiButtonStyles() {
        document.querySelectorAll('[data-partid^="emoji-chat-"], [data-partid^="emoji-scrollr-"]').forEach(btn => {
            btn.classList.add('nai-emoji-btn');
        });

        document.querySelectorAll('[data-partid^="kaomoji-chat-"], [data-partid^="kaomoji-scrollr-"]').forEach(btn => {
            btn.classList.add('nai-kaomoji-btn');
        });
    }

    function applyScrollrButtonStyles() {
        document.querySelectorAll('[data-partid^="msg-"]').forEach(card => {
            if (!(card instanceof HTMLElement)) return;
            // Restrict to Scrollr post cards only.
            if (!card.querySelector('[data-partid^="scrollr-post-nest-"]')) return;

            card.querySelectorAll('button').forEach(btn => {
                const s = btn.style || {};
                const partId = btn.getAttribute('data-partid') || '';
                const txt = (btn.textContent || '').trim();

                // Interaction bar under post: icon buttons 20x20, transparent bg.
                if (s.width === '20px' && s.height === '20px' && s.background === 'transparent' && s.border === 'none') {
                    btn.classList.add('nai-scrollr-action-btn');
                }

                // Right-side comment action buttons: 12x12.
                if (s.width === '12px' && s.height === '12px' && s.background === 'transparent' && s.border === 'none') {
                    btn.classList.add('nai-scrollr-comment-action-btn');
                }

                // Comment input row smile button.
                if (txt === '☺' && s.width === '24px' && s.height === '28px') {
                    btn.classList.add('nai-scrollr-comment-smile');
                }

                // Comment input row send button.
                if (!partId.startsWith('scrollr-refresh-') && txt === '' && s.width === '24px' && s.height === '26px') {
                    btn.classList.add('nai-scrollr-comment-send');
                }

                // Comment input row refresh button.
                if (partId.startsWith('scrollr-refresh-')) {
                    btn.classList.add('nai-scrollr-comment-reload');
                }
            });
        });
    }

    function applyImgButtonStyles() {
        // Tag input overlay buttons (☺ and paperclip) for hover-white CSS
        document.querySelectorAll('button').forEach(btn => {
            if (btn.classList.contains('nai-input-overlay')) return;
            const s = btn.style;
            if (s.marginLeft && (s.marginLeft.includes('-60') || s.marginLeft.includes('-10')) && s.zIndex === '2') {
                btn.classList.add('nai-input-overlay');
            }

            // Attachment modal top-right smile / x (20x20, transparent, opacity 0.55)
            if (s.width === '20px' && s.height === '20px' && s.opacity === '0.55' && s.background === 'transparent' && s.border === 'none') {
                btn.classList.add('nai-input-overlay');
            }

            // Generic clear X buttons in modals (Edit Contact, Context Menu, User Settings)
            if (((s.width === '28px' && s.marginLeft === '-32px') || (s.width === '24px' && s.marginLeft === '-24px')) && s.background === 'transparent' && s.border === 'none') {   // 8.4.17: the script uses 24px now
                btn.classList.add('nai-close-btn');
            }

            // Voice message play-circle button
            if (!btn.classList.contains('nai-play-btn') && s.width === '16px' && s.height === '22px' && s.background === 'transparent' && s.border === 'none') {
                btn.classList.add('nai-play-btn');
            }
        });

        document.querySelectorAll('[data-partid]').forEach(el => {
            if (!(el instanceof HTMLElement)) return;
            const partId = el.getAttribute('data-partid') || '';

            if (partId.startsWith('nai-btn-aspect-') ||
                partId.startsWith('nai-btn-gen-') ||
                partId.startsWith('nai-btn-dl-') ||
                partId.startsWith('nai-meta-')) {
                const msgId = partId.replace(/^nai-btn-(?:aspect|gen|dl)-|^nai-meta-/, '');
                if (partId.startsWith('nai-meta-') && isDiscardMsgId(msgId)) {
                    hideDiscardMetaButton(msgId);
                    return;
                }
                if (!el.classList.contains('nai-card-corner-p1') && !el.classList.contains('nai-card-corner-p3')) {
                    el.classList.add('nai-card-corner-p1');
                }
                // Don't restore buttons on locked (generating) cards — except cached dl.
                const card = getImageCardEl(msgId);
                if (card && card.dataset.naiGenLocked) {
                    if (!(partId.startsWith('nai-btn-dl-') && isDlPngCachedButton(el))) return;
                }

                // If a card already has an image after reload (inline/base64 render),
                // treat it as phase3 so corner buttons are stable and visible.
                if (card && (card.querySelector('.nai-preview') || card.querySelector('img'))) {
                    el.classList.remove('nai-card-corner-p1');
                    el.classList.add('nai-card-corner-p3');
                }

                const isP3 = el.classList.contains('nai-card-corner-p3');
                if (partId.startsWith('nai-btn-gen-') && !isP3 && !isDiscardMsgId(msgId)) { el.style.display = 'none'; return; }
                if (partId.startsWith('nai-btn-gen-') && isDiscardMsgId(msgId) && isP3) { el.style.display = 'flex'; }
                if (partId.startsWith('nai-btn-dl-') && el.dataset.naiScanHidden) return;
                if (el.style.display === 'none' && !el.dataset.naiScanHidden) el.style.display = 'flex';
            }

            if (partId.startsWith('nai-phase1-overlay-')) {
                const msgId = partId.replace('nai-phase1-overlay-', '');
                const card = getImageCardEl(msgId);
                const hasImage = card && card.querySelector('.nai-preview');
                const isP3 = card && card.querySelector('.nai-card-corner-p3');
                const isLocked = card && card.dataset.naiGenLocked;
                if (hasImage || isP3 || isLocked) {
                    el.style.setProperty('display', 'none', 'important');
                } else if (!el.style.display || el.style.display === '') {
                    el.style.setProperty('display', 'flex', 'important');
                }
            }

            // Compact-mode square cards (90x90): force center-crop for inline previews too
            // so Scene Visualization thumbnails behave the same as regular message thumbs.
            if (partId.startsWith('nai-card-')) {
                const card = el;
                const isCompactSquare = card.style.width === '90px' || card.style.height === '90px' || card.style.minWidth === '90px' || card.style.minHeight === '90px';
                if (isCompactSquare) {
                    const inlineImg = card.querySelector('img:not(.nai-preview)');
                    if (inlineImg instanceof HTMLElement) {
                        inlineImg.style.setProperty('width', '100%', 'important');
                        inlineImg.style.setProperty('height', '100%', 'important');
                        inlineImg.style.setProperty('object-fit', 'cover', 'important');
                        inlineImg.style.setProperty('display', 'block', 'important');
                    }
                }
            }

            if (isManagedGenerateButton(partId)) {
                syncStripedButtonVars(el);
                el.disabled = _anyGenInProgress;
                el.style.opacity = _anyGenInProgress ? '0.35' : '';
            }
        });
    }

    const ATTACH_DROP_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="icon icon-tabler icons-tabler-outline icon-tabler-drag-drop"><path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M19 11v-2a2 2 0 0 0 -2 -2h-8a2 2 0 0 0 -2 2v8a2 2 0 0 0 2 2h2" /><path d="M13 13l9 3l-4 2l-2 4l-3 -9" /><path d="M3 3l0 .01" /><path d="M7 3l0 .01" /><path d="M11 3l0 .01" /><path d="M15 3l0 .01" /><path d="M3 7l0 .01" /><path d="M3 11l0 .01" /><path d="M3 15l0 .01" /></svg>';

    // 8.4.18: modal titles are only looked for inside open dialogs, and not at
    // all while none is open (these ran over the whole page every scan).
    // 8.4.19: a pop-up opened from a narrow phone window could hang off the
    // right edge of the screen while there was room on the left. Nudge it back.
    function keepDialogsOnScreen() {
        const dialogs = document.querySelectorAll('[role="dialog"]');
        if (!dialogs.length) return;
        const vw = window.innerWidth || document.documentElement.clientWidth || 0;
        if (!vw) return;
        dialogs.forEach(d => {
            let panel = d;
            const r0 = d.getBoundingClientRect();
            // A full-screen backdrop: the panel is inside it.
            if (r0.width >= vw - 2 && d.firstElementChild) panel = d.firstElementChild;
            const prev = parseFloat(panel.dataset.naiNudgeX || '0') || 0;
            const r = panel.getBoundingClientRect();
            const natRight = r.right - prev, natLeft = r.left - prev;   // where it would be without our nudge
            let shift = 0;
            if (natRight > vw - 6) shift = -Math.min(natRight - (vw - 6), Math.max(0, natLeft - 6));
            if (Math.abs(shift - prev) < 1) return;
            panel.style.translate = shift ? `${Math.round(shift)}px 0` : '';
            panel.dataset.naiNudgeX = String(Math.round(shift));
        });
    }

    function _dialogTextNodes() {
        const dialogs = document.querySelectorAll('[role="dialog"]');
        if (!dialogs.length) return [];
        const out = [];
        dialogs.forEach(d => { out.push(...d.querySelectorAll('h1,h2,h3,div,span')); });
        return out;
    }

    function _findAttachmentModalRoot() {
        const titleNode = _dialogTextNodes().find(el =>
            (el.textContent || '').trim() === 'Attachment'
        );
        if (!titleNode) return null;

        let node = titleNode;
        for (let i = 0; node && i < 12; i++) {
            if (!(node instanceof HTMLElement)) {
                node = node.parentElement;
                continue;
            }
            const hasTextarea = !!node.querySelector('textarea');
            const buttons = Array.from(node.querySelectorAll('button'));
            const hasCancel = buttons.some(b => /Cancel/i.test((b.textContent || '').trim()));
            const hasSend = buttons.some(b => /Send/i.test((b.textContent || '').trim()));
            if (hasTextarea && hasCancel && hasSend) return node;
            node = node.parentElement;
        }
        return null;
    }

    function _isAttachmentImageCategoryActive(modalRoot) {
        if (!modalRoot) return false;
        const imageBtn = Array.from(modalRoot.querySelectorAll('button')).find(btn => {
            const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
            return /Image$/i.test(txt) || txt.includes('🖼️ Image');
        });
        if (!imageBtn) return false;
        return !!(imageBtn.style.backgroundColor || imageBtn.style.borderColor);
    }

    function _readPngTextChunkPayload(data, decoder) {
        const nullIdx = data.indexOf(0);
        if (nullIdx < 0) return '';
        return decoder.decode(data.subarray(nullIdx + 1));
    }

    function _parseNAIPhoneChunkJson(raw) {
        if (!raw || typeof raw !== 'string') return null;
        const trimmed = raw.trim();
        if (!trimmed) return null;
        try {
            const parsed = JSON.parse(trimmed);
            if (parsed && typeof parsed === 'object') return parsed;
        } catch (_) {
            const start = trimmed.indexOf('{"flexyPrompt"');
            const slice = start >= 0 ? trimmed.slice(start) : trimmed;
            const braceStart = slice.indexOf('{');
            const braceEnd = slice.lastIndexOf('}');
            if (braceStart >= 0 && braceEnd > braceStart) {
                try {
                    const parsed = JSON.parse(slice.slice(braceStart, braceEnd + 1));
                    if (parsed && typeof parsed === 'object') return parsed;
                } catch (_) {}
            }
        }
        return null;
    }

    function _formatNAIPhoneFlexyImport(parsed) {
        if (!parsed || typeof parsed !== 'object') return null;
        const flexyPrompt = typeof parsed.flexyPrompt === 'string' ? parsed.flexyPrompt.trim() : '';
        const flexyStyle = typeof parsed.flexyStyle === 'string' ? parsed.flexyStyle.trim() : '';
        const flexyQuality = typeof parsed.flexyQuality === 'string' ? parsed.flexyQuality.trim() : '';
        const flexyNegative = typeof parsed.flexyNegative === 'string' ? parsed.flexyNegative.trim() : '';
        if (flexyPrompt) return flexyPrompt;
        const parts = [flexyQuality, flexyStyle].filter(Boolean);
        if (parts.length) return parts.join(', ');
        if (flexyNegative) return flexyNegative;
        return null;
    }

    // The three values Myrmex asked to compare. _formatNAIPhoneFlexyImport
    // collapses them into a prompt string; this keeps them separate so a
    // mismatch against current settings can be detected and offered.
    function _naiphoneFlexyFields(parsed) {
        if (!parsed || typeof parsed !== 'object') return null;
        const t = v => typeof v === 'string' ? v.trim() : '';
        return {
            style:    t(parsed.flexyStyle),
            quality:  t(parsed.flexyQuality),
            negative: t(parsed.flexyNegative)
        };
    }

    let _lastImportFlexy = null;   // set by the extractor, read on drop

    function _extractNAIPhoneFromPngBuffer(buffer) {
        try {
            const bytes = new Uint8Array(buffer);
            if (bytes.length < 8) return null;
            const sig = [137, 80, 78, 71, 13, 10, 26, 10];
            for (let i = 0; i < 8; i++) if (bytes[i] !== sig[i]) return null;

            let pos = 8;
            const decoder = new TextDecoder('utf-8');
            let textChunkFallback = null;
            while (pos + 12 <= bytes.length) {
                const len = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
                const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
                if (pos + 12 + len > bytes.length) break;

                if (type === 'tEXt') {
                    const data = bytes.subarray(pos + 8, pos + 8 + len);
                    const nullIdx = data.indexOf(0);
                    if (nullIdx >= 0) {
                        const keyword = decoder.decode(data.subarray(0, nullIdx));
                        if (keyword === 'Comment') {
                            try {
                                const obj = JSON.parse(decoder.decode(data.subarray(nullIdx + 1)));
                                if (obj && obj.NAIPhone) {
                                    try {
                                        _lastImportFlexy = _naiphoneFlexyFields(
                                            typeof obj.NAIPhone === 'object'
                                                ? obj.NAIPhone
                                                : _parseNAIPhoneChunkJson(String(obj.NAIPhone))
                                        );
                                    } catch (_) { _lastImportFlexy = null; }
                                    const formatted = _formatNAIPhoneFlexyImport(
                                        typeof obj.NAIPhone === 'object' ? obj.NAIPhone : _parseNAIPhoneChunkJson(String(obj.NAIPhone))
                                    );
                                    if (formatted) return formatted;
                                }
                            } catch (_) {}
                        } else if (keyword === 'NAIPhone') {
                            const raw = _readPngTextChunkPayload(data, decoder);
                            const formatted = _formatNAIPhoneFlexyImport(_parseNAIPhoneChunkJson(raw));
                            if (formatted) textChunkFallback = formatted;
                        }
                    }
                }
                if (type === 'IEND') break;
                pos += 12 + len;
            }
            return textChunkFallback;
        } catch (_) {}
        return null;
    }

    function _extractRawPromptFromPngBuffer(buffer) {
        try {
            const bytes = new Uint8Array(buffer);
            if (bytes.length < 8) return null;
            const sig = [137, 80, 78, 71, 13, 10, 26, 10];
            for (let i = 0; i < 8; i++) if (bytes[i] !== sig[i]) return null;

            let pos = 8;
            const decoder = new TextDecoder();
            let commentPrompt = null;
            while (pos + 12 <= bytes.length) {
                const len = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
                const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
                if (pos + 12 + len > bytes.length) break;

                if (type === 'tEXt') {
                    const data = bytes.subarray(pos + 8, pos + 8 + len);
                    const nullIdx = data.indexOf(0);
                    if (nullIdx > 0) {
                        const keyword = decoder.decode(data.subarray(0, nullIdx));
                        if (keyword === 'Comment') {
                            const raw = decoder.decode(data.subarray(nullIdx + 1));
                            let parsed = null;
                            try { parsed = JSON.parse(raw); } catch { parsed = null; }
                            if (parsed && typeof parsed === 'object') {
                                const v4Prompt = (parsed && parsed.v4_prompt) || (parsed && parsed.parameters && parsed.parameters.v4_prompt) || null;
                                const caption = v4Prompt && v4Prompt.caption ? v4Prompt.caption : null;
                                const baseCaption = caption && typeof caption.base_caption === 'string' ? caption.base_caption.trim() : '';
                                const charCaptions = caption && Array.isArray(caption.char_captions)
                                    ? caption.char_captions
                                        .map(cc => cc && typeof cc.char_caption === 'string' ? cc.char_caption.trim() : '')
                                        .filter(Boolean)
                                    : [];

                                const lines = [];
                                if (baseCaption) lines.push(`⦗${baseCaption}⦘`);
                                for (const cc of charCaptions) lines.push(`⟬${cc}⟭`);
                                if (lines.length > 0) commentPrompt = lines.join('\n');
                            }
                        }
                    }
                }
                if (type === 'IEND') break;
                pos += 12 + len;
            }
            return commentPrompt;
        } catch (_) {}
        return null;
    }

    function _extractSeedFromCommentObject(parsed) {
        if (!parsed || typeof parsed !== 'object') return null;
        const candidates = [
            parsed.seed,
            parsed.parameters && parsed.parameters.seed,
            parsed.info && parsed.info.seed
        ];
        for (const c of candidates) {
            if (c === undefined || c === null) continue;
            const n = typeof c === 'number' ? c : parseInt(String(c), 10);
            if (!Number.isNaN(n)) return n;
        }
        return null;
    }

    function _extractSeedFromPngBuffer(buffer) {
        try {
            const bytes = new Uint8Array(buffer);
            if (bytes.length < 8) return null;
            const sig = [137, 80, 78, 71, 13, 10, 26, 10];
            for (let i = 0; i < 8; i++) if (bytes[i] !== sig[i]) return null;

            let pos = 8;
            const decoder = new TextDecoder('utf-8');
            while (pos + 12 <= bytes.length) {
                const len = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
                const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
                if (pos + 12 + len > bytes.length) break;
                if (type === 'tEXt') {
                    const data = bytes.subarray(pos + 8, pos + 8 + len);
                    const nullIdx = data.indexOf(0);
                    if (nullIdx >= 0) {
                        const keyword = decoder.decode(data.subarray(0, nullIdx));
                        if (keyword === 'Comment') {
                            try {
                                const parsed = JSON.parse(decoder.decode(data.subarray(nullIdx + 1)));
                                const seed = _extractSeedFromCommentObject(parsed);
                                if (seed !== null) return seed;
                            } catch (_) {}
                        }
                    }
                }
                if (type === 'IEND') break;
                pos += 12 + len;
            }
        } catch (_) {}
        return null;
    }

    function _readPngDimensions(buffer) {
        try {
            const bytes = new Uint8Array(buffer);
            if (bytes.length < 24) return null;
            const sig = [137, 80, 78, 71, 13, 10, 26, 10];
            for (let i = 0; i < 8; i++) if (bytes[i] !== sig[i]) return null;
            if (bytes[12] !== 73 || bytes[13] !== 72 || bytes[14] !== 68 || bytes[15] !== 82) return null;
            const width = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
            const height = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
            if (width > 0 && height > 0) return { width, height };
        } catch (_) {}
        return null;
    }

    function _dimensionsToImportAspectLabel(width, height) {
        if (width === 1216 && height === 832) return 'H';
        if (width === 832 && height === 1216) return 'V';
        if (width === 1024 && height === 1024) return 'S';
        return null;
    }

    function _buildPngImportMetaSuffix(width, height, seed) {
        const lines = [];
        if (seed !== null && seed !== undefined && !Number.isNaN(seed)) lines.push('seed:' + seed);
        const aspect = _dimensionsToImportAspectLabel(width, height);
        if (aspect) lines.push('aspect:' + aspect);
        else if (width > 0 && height > 0) lines.push('size:' + width + 'x' + height);
        return lines.length ? '\n' + lines.join('\n') : '';
    }

    function _extractPromptFromPngBuffer(buffer) {
        const seed = _extractSeedFromPngBuffer(buffer);
        const dims = _readPngDimensions(buffer);
        const naiphone = _extractNAIPhoneFromPngBuffer(buffer);
        if (naiphone) return { prompt: naiphone, source: 'naiphone', seed, width: dims && dims.width, height: dims && dims.height };
        const raw = _extractRawPromptFromPngBuffer(buffer);
        if (raw) return { prompt: raw, source: 'comment', seed, width: dims && dims.width, height: dims && dims.height };
        return null;
    }

    function _isVisibleElement(el) {
        if (!(el instanceof HTMLElement)) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
    }

    function _findEditMessageModalRoot() {
        const titleNodes = _dialogTextNodes().filter(el =>
            (el.textContent || '').trim() === 'Edit Message' && _isVisibleElement(el)
        );
        for (const titleNode of titleNodes) {
            let node = titleNode;
            for (let i = 0; node && i < 14; i++) {
                if (!(node instanceof HTMLElement)) {
                    node = node.parentElement;
                    continue;
                }
                const hasTextarea = !!node.querySelector('textarea');
                const buttons = Array.from(node.querySelectorAll('button'));
                const hasApply = buttons.some(b => /Apply/i.test((b.textContent || '').trim()) || (b.textContent || '').includes('✔️'));
                const hasCancel = buttons.some(b => /Cancel/i.test((b.textContent || '').trim()) || (b.textContent || '').includes('❌'));
                if (hasTextarea && hasApply && hasCancel) return node;
                node = node.parentElement;
            }
        }
        return null;
    }

    function _findModalBottomActionRow(modalRoot, requireSend) {
        return Array.from(modalRoot.querySelectorAll('div')).find(el => {
            const buttons = Array.from(el.querySelectorAll('button'));
            const hasCancel = buttons.some(b => /Cancel/i.test((b.textContent || '').trim()) || (b.textContent || '').includes('❌'));
            const hasApply = buttons.some(b => /Apply/i.test((b.textContent || '').trim()) || (b.textContent || '').includes('✔️'));
            const hasSend = buttons.some(b => /Send/i.test((b.textContent || '').trim()));
            if (requireSend) return hasCancel && hasSend;
            return hasCancel && hasApply;
        }) || null;
    }

    function _findImagePromptToolbarRow(modalRoot) {
        const addBtn = Array.from(modalRoot.querySelectorAll('button')).find(b =>
            /^Add\s/.test((b.textContent || '').trim())
        );
        if (!addBtn) return null;
        let row = addBtn.parentElement;
        while (row && row !== modalRoot) {
            const btnCount = row.querySelectorAll('button').length;
            if (btnCount >= 3 && btnCount <= 6) return row;
            row = row.parentElement;
        }
        return addBtn.parentElement;
    }

    function _findCreatePostBottomRow(modalRoot) {
        return Array.from(modalRoot.querySelectorAll('div')).find(el => {
            const buttons = Array.from(el.querySelectorAll('button'));
            const hasCancel = buttons.some(b => /Cancel/i.test((b.textContent || '').trim()) || (b.textContent || '').includes('❌'));
            const hasShare = buttons.some(b => /Share/i.test((b.textContent || '').trim()) || (b.textContent || '').includes('📨'));
            return hasCancel && hasShare;
        }) || null;
    }

    function _findDropInsertBefore(modalRoot, mode) {
        const toolbar = _findImagePromptToolbarRow(modalRoot);
        const parent = toolbar && toolbar.parentElement instanceof HTMLElement ? toolbar.parentElement : null;
        if (parent) {
            if (mode === 'attachment') {
                const sendRow = _findModalBottomActionRow(modalRoot, true);
                if (sendRow && sendRow.parentElement === parent) return sendRow;
            } else if (mode === 'createPost') {
                const shareRow = _findCreatePostBottomRow(modalRoot);
                if (shareRow && shareRow.parentElement === parent) return shareRow;
            } else {
                const deleteBtn = Array.from(modalRoot.querySelectorAll('button')).find(b =>
                    /Delete/i.test((b.textContent || '').trim())
                );
                if (deleteBtn) {
                    let row = deleteBtn.parentElement;
                    while (row && row !== modalRoot) {
                        if (row.parentElement === parent) return row;
                        row = row.parentElement;
                    }
                }
            }
            if (toolbar.nextElementSibling) return toolbar.nextElementSibling;
        }
        if (mode === 'attachment') return _findModalBottomActionRow(modalRoot, true);
        if (mode === 'createPost') return _findCreatePostBottomRow(modalRoot) || _findModalBottomActionRow(modalRoot, false);
        return _findModalBottomActionRow(modalRoot, false);
    }

    function _setTextareaValue(field, text) {
        if (!(field instanceof HTMLTextAreaElement)) return;
        const proto = window.HTMLTextAreaElement && window.HTMLTextAreaElement.prototype;
        const desc = proto && Object.getOwnPropertyDescriptor(proto, 'value');
        if (desc && typeof desc.set === 'function') desc.set.call(field, text);
        else field.value = text;
        try {
            field.dispatchEvent(new InputEvent('input', {
                bubbles: true,
                cancelable: true,
                inputType: 'insertFromPaste',
                data: text
            }));
        } catch (_) {
            field.dispatchEvent(new Event('input', { bubbles: true }));
        }
        field.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function _readAppCacheJson() {
        try {
            const raw = localStorage.getItem('app_cache');
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch (_) {
            return null;
        }
    }

    function _writeAppCacheJson(cache) {
        if (!cache || typeof cache !== 'object') return;
        try { localStorage.setItem('app_cache', JSON.stringify(cache)); } catch (_) {}
    }

    function _stageAttachmentMediaBody(text) {
        // 8.4.17: wrote to a localStorage key the script never reads. The
        // field's own input/change events (above) are what reach the script.
        return;
        const cache = _readAppCacheJson() || {};
        const contactId = typeof cache.lastConversation === 'string' ? cache.lastConversation : '';
        if (!contactId) return;
        if (!cache.chat_sim_attachment_media_body) cache.chat_sim_attachment_media_body = {};
        cache.chat_sim_attachment_media_body[contactId] = text;
        _writeAppCacheJson(cache);
    }

    function _syncAttachmentModalFieldsBeforeSend(modalRoot) {
        if (!(modalRoot instanceof HTMLElement)) return;
        const textareas = Array.from(modalRoot.querySelectorAll('textarea'));
        const mediaField = textareas.length > 0 ? textareas[textareas.length - 1] : null;
        if (!(mediaField instanceof HTMLTextAreaElement)) return;
        const mediaValue = mediaField.value || '';
        _setTextareaValue(mediaField, mediaValue);
        _stageAttachmentMediaBody(mediaValue);
    }

    function _bindAttachmentSendSync(modalRoot) {
        if (!(modalRoot instanceof HTMLElement)) return;
        const actionRow = _findModalBottomActionRow(modalRoot, true);
        if (!(actionRow instanceof HTMLElement)) return;
        const sendBtn = Array.from(actionRow.querySelectorAll('button')).find(b =>
            /Send/i.test((b.textContent || '').trim())
        );
        if (!(sendBtn instanceof HTMLButtonElement)) return;
        if (sendBtn.dataset.naiAttachSendSyncBound === '1') return;
        sendBtn.dataset.naiAttachSendSyncBound = '1';
        sendBtn.addEventListener('click', () => {
            _syncAttachmentModalFieldsBeforeSend(modalRoot);
        }, true);
    }

    function _stylePngImportDropZone(zone, heightPx) {
        const iconScale = heightPx <= 32 ? '1.1' : '1.8';
        zone.className = 'nai-png-import-dropzone';
        zone.style.height = heightPx + 'px';
        zone.style.margin = '8px 0 0';
        zone.title = 'Drop or tap to import prompt from PNG (NAIPhone / NAI Comment + seed)';
        if (!zone.querySelector('.nai-png-import-dropzone-icon')) {
            zone.innerHTML = '<div class="nai-png-import-dropzone-icon" style="transform:scale(' + iconScale + ');line-height:1;opacity:.92;pointer-events:none;">' + ATTACH_DROP_ICON_SVG + '</div>';
        }
    }

    // Current style/quality/negative, read from the hidden flexy meta the script
    // renders next to each message. That part is the only place the bridge can
    // see the user's live settings.
    function _currentFlexySettings() {
        try {
            const el = document.querySelector('[data-partid^="nai-flexy-"]');
            if (!el) return null;
            const obj = JSON.parse((el.textContent || '').trim());
            return {
                style:    typeof obj.flexyStyle === 'string' ? obj.flexyStyle.trim() : '',
                quality:  typeof obj.flexyQuality === 'string' ? obj.flexyQuality.trim() : '',
                negative: typeof obj.flexyNegative === 'string' ? obj.flexyNegative.trim() : ''
            };
        } catch (_) { return null; }
    }

    // Offers the choice Myrmex described: apply the imported settings to THIS
    // generation only by writing them into the prompt as parameters, or adopt
    // them as the current settings.
    //
    // Defaults to neither. Silently changing someone's global style because
    // they dropped in an image would be the worst of the three outcomes.
    function _offerImportedFlexy(imported, current, promptField) {
        const diffs = [];
        for (const k of ['style', 'quality', 'negative']) {
            const a = (imported && imported[k]) || '';
            const b = (current && current[k]) || '';
            if (a && a !== b) diffs.push({ key: k, from: b, to: a });
        }
        if (diffs.length === 0) return;

        const wrap = document.createElement('div');
        wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,0.55);' +
            'display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;';
        const card = document.createElement('div');
        card.style.cssText = 'background:#15161c;color:#eee;max-width:460px;width:90%;padding:18px 20px;' +
            'border-radius:14px;border:1px solid rgba(255,255,255,0.12);box-shadow:0 10px 40px rgba(0,0,0,0.6);';
        const rows = diffs.map(d =>
            '<div style="margin:0 0 8px;font-size:12.5px;line-height:1.5">' +
            '<b style="text-transform:capitalize">' + d.key + '</b><br>' +
            '<span style="opacity:.55">now:</span> ' + (d.from ? _esc(d.from) : '<i>empty</i>') + '<br>' +
            '<span style="opacity:.55">image:</span> ' + _esc(d.to) + '</div>').join('');
        card.innerHTML =
            '<div style="font-size:15px;font-weight:600;margin:0 0 4px">This image was made with different settings</div>' +
            '<div style="font-size:12.5px;opacity:.65;line-height:1.5;margin:0 0 12px">' +
            'Reproducing it exactly needs the settings below. Nothing has been changed.</div>' +
            rows +
            '<div style="display:flex;gap:8px;margin-top:14px">' +
            '<button id="nai-flexy-cancel" style="flex:1;padding:9px;border-radius:9px;border:1px solid rgba(255,255,255,.15);background:transparent;color:#ccc;cursor:pointer">Ignore</button>' +
            '<button id="nai-flexy-once" style="flex:1.4;padding:9px;border-radius:9px;border:none;background:#2b3a55;color:#fff;cursor:pointer">This image only</button>' +
            '<button id="nai-flexy-adopt" style="flex:1.4;padding:9px;border-radius:9px;border:none;background:#0A84FF;color:#fff;cursor:pointer">Use as my settings</button>' +
            '</div>';
        wrap.appendChild(card);
        document.body.appendChild(wrap);
        const close = () => { try { wrap.remove(); } catch (_) {} };
        wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
        card.querySelector('#nai-flexy-cancel').onclick = close;

        // This image only: written into the prompt as parameters, which the
        // script's parser already understands and strips before generating.
        card.querySelector('#nai-flexy-once').onclick = () => {
            const add = diffs.map(d => d.key + ': ' + d.to).join('\n');
            const cur = (promptField && promptField.value) || '';
            _setTextareaValue(promptField, cur + (cur ? '\n' : '') + add);
            _stageAttachmentMediaBody((promptField && promptField.value) || '');
            close();
            toast('Applied to this image only', '#1f3d2b', 2600);
        };

        // Adopt: clicks the script's own settings fields through the same
        // back-channel the rest of the bridge uses, so the script stays the
        // owner of its settings.
        card.querySelector('#nai-flexy-adopt').onclick = () => {
            const payload = {};
            for (const d of diffs) payload[d.key] = d.to;
            // Typed into a hidden input the script owns, the same way the
            // prompt box is filled. The script's onChange does the saving.
            const host = document.querySelector('[data-partid="nai-flexy-adopt"]');
            const input = host && (host.matches('input,textarea') ? host : host.querySelector('input,textarea'));
            if (input) {
                const proto = input instanceof HTMLTextAreaElement
                    ? window.HTMLTextAreaElement.prototype
                    : window.HTMLInputElement.prototype;
                const desc = Object.getOwnPropertyDescriptor(proto, 'value');
                if (desc && typeof desc.set === 'function') desc.set.call(input, JSON.stringify(payload));
                else input.value = JSON.stringify(payload);
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new Event('change', { bubbles: true }));
                toast('Settings updated from image', '#1f3d2b', 2600);
            } else {
                toast('Could not reach settings \u2014 use "This image only"', '#7f3d1a', 3800);
            }
            close();
        };
    }

    function _esc(t) {
        return String(t == null ? '' : t).replace(/[&<>"]/g, c =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    }

    async function _importPromptFromPngFile(file, promptField) {
        if (!file) return;
        const isPng = (file.type || '').toLowerCase() === 'image/png' || /\.png$/i.test(file.name || '');
        if (!isPng) {
            toast('Choose a PNG file to import prompt metadata', '#7f3d1a', 3500);
            return;
        }

        let extracted = null;
        try {
            const buf = await file.arrayBuffer();
            extracted = _extractPromptFromPngBuffer(buf);
        } catch (_) {
            extracted = null;
        }

        if (!extracted || !extracted.prompt) {
            toast('PNG metadata prompt not found', '#7f1d1d', 3500);
            return;
        }

        let importText = extracted.prompt;
        const imgW = extracted.width || 0;
        const imgH = extracted.height || 0;
        if (imgW > 0 && imgH > 0) {
            importText += _buildPngImportMetaSuffix(imgW, imgH, extracted.seed);
        } else if (extracted.seed !== null && extracted.seed !== undefined && !Number.isNaN(extracted.seed)) {
            importText = importText + (importText ? '\n' : '') + 'seed:' + extracted.seed;
        }
        _setTextareaValue(promptField, importText);
        _stageAttachmentMediaBody(importText);
        try { _offerImportedFlexy(_lastImportFlexy, _currentFlexySettings(), promptField); }
        catch (e) { dbg('flexy compare failed: ' + e); }
        _lastImportFlexy = null;
        const srcLabel = extracted.source === 'naiphone' ? 'NAIPhone (Comment/tEXt)' : 'NAI Comment';
        toast('Prompt imported from ' + srcLabel, '#166534', 2800);
    }

    function _bindPngImportDropZone(zone, promptField, heightPx) {
        _stylePngImportDropZone(zone, heightPx);
        if (zone.dataset.naiDropBound === '1') return;
        zone.dataset.naiDropBound = '1';

        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = 'image/png,.png';
        fileInput.style.display = 'none';
        zone.appendChild(fileInput);

        const prevent = (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
        };

        let dragDepth = 0;
        const setDragOver = (on) => {
            zone.classList.toggle('nai-png-import-dragover', !!on);
        };

        zone.addEventListener('dragenter', (ev) => {
            prevent(ev);
            dragDepth += 1;
            setDragOver(true);
        });
        zone.addEventListener('dragover', prevent);
        zone.addEventListener('dragleave', (ev) => {
            prevent(ev);
            dragDepth = Math.max(0, dragDepth - 1);
            if (dragDepth === 0) setDragOver(false);
        });
        zone.addEventListener('drop', async (ev) => {
            prevent(ev);
            dragDepth = 0;
            setDragOver(false);
            const files = ev.dataTransfer && ev.dataTransfer.files ? ev.dataTransfer.files : null;
            if (!files || files.length === 0) return;
            await _importPromptFromPngFile(files[0], promptField);
        });
        zone.addEventListener('click', (ev) => {
            if (ev.target === fileInput) return;
            fileInput.click();
        });
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            fileInput.value = '';
            if (!file) return;
            await _importPromptFromPngFile(file, promptField);
        });
    }

    function _ensurePngImportDropZone(modalRoot, options) {
        const {
            zoneId,
            heightPx,
            insertBefore,
            requireSend
        } = options;
        if (!(modalRoot instanceof HTMLElement)) return;

        const textareas = Array.from(modalRoot.querySelectorAll('textarea'));
        const promptField = textareas.length > 0 ? textareas[textareas.length - 1] : null;
        if (!(promptField instanceof HTMLTextAreaElement)) return;

        let zone = modalRoot.querySelector('#' + zoneId);
        if (!(zone instanceof HTMLElement)) {
            zone = document.createElement('div');
            zone.id = zoneId;
        }

        const toolbar = _findImagePromptToolbarRow(modalRoot);
        if (toolbar && toolbar.parentElement instanceof HTMLElement) {
            const parent = toolbar.parentElement;
            const wantsAfterToolbar = zone.parentElement !== parent || zone.previousElementSibling !== toolbar;
            if (wantsAfterToolbar) {
                if (toolbar.nextSibling) parent.insertBefore(zone, toolbar.nextSibling);
                else parent.appendChild(zone);
            }
        } else {
            const anchorEl = insertBefore || _findModalBottomActionRow(modalRoot, !!requireSend);
            if (!(anchorEl instanceof HTMLElement) || !(anchorEl.parentElement instanceof HTMLElement)) return;
            const parent = anchorEl.parentElement;
            const needsMove = zone.parentElement !== parent || zone.nextSibling !== anchorEl;
            if (needsMove) parent.insertBefore(zone, anchorEl);
        }

        _bindPngImportDropZone(zone, promptField, heightPx);
    }

    function applyAttachmentImageDropZone() {
        const modalRoot = _findAttachmentModalRoot();
        if (!modalRoot) return;

        const existing = modalRoot.querySelector('#nai-attachment-dropzone');
        const imageActive = _isAttachmentImageCategoryActive(modalRoot);
        if (!imageActive) {
            if (existing) existing.remove();
            delete modalRoot.dataset.naiAttachDropReady;
            return;
        }

        if (modalRoot.dataset.naiAttachDropReady === '1' && existing) return;

        _ensurePngImportDropZone(modalRoot, {
            zoneId: 'nai-attachment-dropzone',
            heightPx: 32,
            insertBefore: _findDropInsertBefore(modalRoot, 'attachment'),
            requireSend: true
        });
        _bindAttachmentSendSync(modalRoot);
        modalRoot.dataset.naiAttachDropReady = '1';
    }

    function _findCreatePostModalRoot() {
        const titleNodes = _dialogTextNodes().filter(el =>
            (el.textContent || '').trim() === 'Create Post' && _isVisibleElement(el)
        );
        for (const titleNode of titleNodes) {
            let node = titleNode;
            for (let i = 0; node && i < 14; i++) {
                if (!(node instanceof HTMLElement)) {
                    node = node.parentElement;
                    continue;
                }
                const textareas = Array.from(node.querySelectorAll('textarea'));
                const hasShare = Array.from(node.querySelectorAll('button')).some(b =>
                    /Share/i.test((b.textContent || '').trim()) || (b.textContent || '').includes('📨')
                );
                const hasCancel = Array.from(node.querySelectorAll('button')).some(b =>
                    /Cancel/i.test((b.textContent || '').trim()) || (b.textContent || '').includes('❌')
                );
                if (textareas.length >= 1 && hasShare && hasCancel) return node;
                node = node.parentElement;
            }
        }
        return null;
    }

    function applyEditMessageImageDropZone() {
        const modalRoot = _findEditMessageModalRoot();
        const stale = document.getElementById('nai-edit-message-dropzone');
        if (!modalRoot) {
            if (stale) stale.remove();
            return;
        }

        if (modalRoot.dataset.naiEditDropReady === '1' && stale) return;

        _ensurePngImportDropZone(modalRoot, {
            zoneId: 'nai-edit-message-dropzone',
            heightPx: 32,
            insertBefore: _findDropInsertBefore(modalRoot, 'edit'),
            requireSend: false
        });
        modalRoot.dataset.naiEditDropReady = '1';
    }

    function applyCreatePostImageDropZone() {
        const modalRoot = _findCreatePostModalRoot();
        const stale = document.getElementById('nai-create-post-dropzone');
        if (!modalRoot) {
            if (stale) stale.remove();
            return;
        }

        const toolbar = _findImagePromptToolbarRow(modalRoot);
        if (!toolbar) {
            if (stale) stale.remove();
            delete modalRoot.dataset.naiCreatePostDropReady;
            return;
        }

        if (modalRoot.dataset.naiCreatePostDropReady === '1' && stale) return;

        _ensurePngImportDropZone(modalRoot, {
            zoneId: 'nai-create-post-dropzone',
            heightPx: 32,
            insertBefore: _findDropInsertBefore(modalRoot, 'createPost'),
            requireSend: false
        });
        modalRoot.dataset.naiCreatePostDropReady = '1';
    }

    function applyBloomrBrowseButtonStyles() {
        const hasBrowse = !!document.querySelector('[data-partid^="bloomr_browse_view_data_"]') ||
            !!document.querySelector('[data-partid^="bloomr_browse_view_img_"]');
        if (!hasBrowse) return;

        document.querySelectorAll('[data-partid^="bloomr-browse-x-btn-"]').forEach(btn => btn.classList.add('nai-bloomr-x-btn'));
        document.querySelectorAll('[data-partid^="bloomr-browse-heart-btn-"]').forEach(btn => {
            btn.classList.add('nai-bloomr-heart-btn');
            if (btn.dataset.naiHeartAnimBound === '1') return;
            btn.dataset.naiHeartAnimBound = '1';
            btn.addEventListener('click', () => {
                btn.classList.remove('nai-heart-clicked');
                // Restart CSS animation reliably on repeated clicks.
                void btn.offsetWidth;
                btn.classList.add('nai-heart-clicked');
            });
            btn.addEventListener('animationend', () => {
                btn.classList.remove('nai-heart-clicked');
            });
        });
        document.querySelectorAll('[data-partid^="bloomr-browse-mail-btn-"]').forEach(btn => btn.classList.add('nai-bloomr-mail-btn'));
        document.querySelectorAll('[data-partid^="bloomr-browse-prev-btn-"],[data-partid^="bloomr-browse-next-btn-"]').forEach(btn => btn.classList.add('nai-bloomr-swipe-btn'));
        document.querySelectorAll('[data-partid^="bloomr-browse-dl-btn-"]').forEach(btn => btn.classList.add('nai-bloomr-swipe-btn'));
    }

    function applyBloomrUpdateModalStyles() {
        const updateTitle = _dialogTextNodes().find(el =>
            (el.textContent || '').trim() === 'Update Database'
        );
        if (!updateTitle) return;

        document.querySelectorAll('button').forEach(btn => {
            const txt = (btn.textContent || '').trim();
            if (txt === '🌶️' || txt === '🎲') btn.classList.add('nai-bloomr-fire-btn');
        });

        const randomCb = Array.from(document.querySelectorAll('label,input,span,div')).find(el =>
            (el.textContent || '').trim() === 'Random'
        );
        if (randomCb) {
            const row = randomCb.closest('div');
            if (row) row.classList.add('nai-bloomr-update-spice-row');
        }
    }

    // Reduce vertical padding on collapsible section headers inside Settings.
    // Targets: any element whose data-partid contains "section", header = first child
    // whose class list contains a class with "-11" in its name.
    function applySettingsSectionHeaderPadding() {
        document.querySelectorAll('[data-partid*="section"]').forEach(section => {
            if (!(section instanceof HTMLElement)) return;
            const header = Array.from(section.children).find(child =>
                child instanceof HTMLElement &&
                Array.from(child.classList).some(cls => cls.includes('-11'))
            );
            if (!(header instanceof HTMLElement)) return;
            if (header.dataset.naiSectionPadded === '1') return;
            header.style.setProperty('padding', '4px 12px', 'important');
            header.dataset.naiSectionPadded = '1';
        });
    }

    const INSTR_FIELD_MATCHES_DEFAULT_COLOR = 'rgba(255, 255, 255, 0.78)';
    let _instrHeightSyncLock = false;

    function instructionKeyFromFieldPartId(partId) {
        const sep = partId.indexOf('__');
        return sep >= 0 ? partId.slice(sep + 2) : null;
    }

    function instructionRowTextareas(instructionKey) {
        const out = [];
        document.querySelectorAll('[data-partid^="instr-field-"]').forEach(el => {
            const partId = el.getAttribute('data-partid');
            if (!partId || instructionKeyFromFieldPartId(partId) !== instructionKey) return;
            const ta = el.tagName === 'TEXTAREA' ? el : el.querySelector('textarea');
            if (ta) out.push(ta);
        });
        return out;
    }

    function syncInstructionRowHeight(sourceTextarea) {
        if (_instrHeightSyncLock || !sourceTextarea) return;
        const fieldRoot = sourceTextarea.closest('[data-partid^="instr-field-"]')
            || (sourceTextarea.matches('[data-partid^="instr-field-"]') ? sourceTextarea : null);
        const partId = fieldRoot?.getAttribute('data-partid') || sourceTextarea.getAttribute('data-partid');
        if (!partId) return;
        const instructionKey = instructionKeyFromFieldPartId(partId);
        if (!instructionKey) return;
        const row = instructionRowTextareas(instructionKey);
        if (row.length < 2) return;
        const heightPx = Math.round(sourceTextarea.getBoundingClientRect().height);
        if (heightPx <= 0) return;
        const heightStyle = `${heightPx}px`;
        _instrHeightSyncLock = true;
        try {
            for (const ta of row) {
                if (Math.abs(ta.getBoundingClientRect().height - heightPx) <= 1) continue;
                ta.style.height = heightStyle;
            }
        } finally {
            _instrHeightSyncLock = false;
        }
    }

    function wireInstructionRowHeightSync(textarea) {
        if (!textarea || textarea.dataset.naiInstrHeightSync === '1') return;
        if (typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(() => {
            syncInstructionRowHeight(textarea);
        });
        ro.observe(textarea);
        textarea.dataset.naiInstrHeightSync = '1';
        textarea._naiInstrResizeObs = ro;
        _instrResizeObservers.add(textarea);
        // 8.4.18: let go of observers whose box has left the page.
        _instrResizeObservers.forEach(t => {
            if (!t.isConnected) {
                try { t._naiInstrResizeObs && t._naiInstrResizeObs.disconnect(); } catch {}
                _instrResizeObservers.delete(t);
            }
        });
    }
    const _instrResizeObservers = new Set();

    function readInstructionDefaultText(defaultPartId) {
        const el = document.querySelector(`[data-partid="${defaultPartId}"]`);
        if (!el) return null;
        const leaf = el.querySelector('span, p, div') || el;
        return leaf.textContent || el.textContent || '';
    }

    function resolveInstructionTextarea(fieldPartId) {
        const root = document.querySelector(`[data-partid="${fieldPartId}"]`);
        if (!root) return null;
        if (root.tagName === 'TEXTAREA') return root;
        return root.querySelector('textarea');
    }

    function applyInstructionFieldColor(textarea, defaultText) {
        if (!textarea) return;
        const val = textarea.value ?? '';
        textarea.style.color = val === defaultText ? INSTR_FIELD_MATCHES_DEFAULT_COLOR : '';
    }

    function wireInstructionManagerField(fieldPartId) {
        const textarea = resolveInstructionTextarea(fieldPartId);
        if (!textarea) return;

        textarea.style.setProperty('resize', 'vertical', 'important');
        textarea.style.removeProperty('max-height');
        textarea.style.removeProperty('maxHeight');

        if (textarea.dataset.naiInstrWired === '1') return;

        const suffix = fieldPartId.replace(/^instr-field-/, '');
        const defaultPartId = `instr-default-${suffix}`;
        const defaultText = readInstructionDefaultText(defaultPartId);
        if (defaultText === null) return;

        applyInstructionFieldColor(textarea, defaultText);
        wireInstructionRowHeightSync(textarea);
        textarea.dataset.naiInstrWired = '1';
        textarea.addEventListener('input', () => {
            applyInstructionFieldColor(textarea, defaultText);
        }, { passive: true });
    }

    function wireInstructionManagerFields() {
        document.querySelectorAll('[data-partid^="instr-field-"]').forEach(el => {
            const partId = el.getAttribute('data-partid');
            if (partId) wireInstructionManagerField(partId);
        });
    }

    function applyFindByNameModalStyles() {
        const titleNode = _dialogTextNodes().find(el =>
            (el.textContent || '').trim() === 'Find By Name'
        );
        if (!titleNode) return;

        const labels = Array.from(document.querySelectorAll('label')).filter(el =>
            (el.textContent || '').trim().length > 0 &&
            (el.textContent || '').trim() !== 'Random'
        );
        if (labels.length > 0) {
            const list = labels[0].closest('div')?.parentElement;
            if (list) list.classList.add('nai-bloomr-update-names-list');
        }
    }

    function applyTypingIndicator() {
        // Find the NAI-rendered "..." typing indicator by data-partid and replace with animated dots
        const el = document.querySelector('[data-partid="chat-sim-typing-indicator"]');
        if (!el || el.classList.contains('nai-typing-dots')) return;
        el.classList.add('nai-typing-dots');
        el.textContent = '';
        for (let i = 0; i < 3; i++) {
            const dot = document.createElement('span');
            el.appendChild(dot);
        }
        // Also handle alt-gen typing indicators inside message bubbles
        for (const altEl of document.querySelectorAll('[data-partid^="chat-sim-alt-typing-"]')) {
            if (altEl.classList.contains('nai-typing-dots')) continue;
            altEl.classList.add('nai-typing-dots');
            altEl.textContent = '';
            for (let i = 0; i < 3; i++) {
                const dot = document.createElement('span');
                altEl.appendChild(dot);
            }
        }
    }

    function discardRegenQueuePreviewsReady(state) {
        if (!state || !state.stripRegenActive) return false;
        const items = readDiscardRegenQueueItems(state);
        if (!items.length) return false;
        return items.every(item => {
            if (!item || !item.msgId) return true;
            return discardCardHasPreview(item.msgId, item.discardContactId);
        });
    }

    function applyDiscardTableTypingIndicator() {
        const state = readDiscardBridgeState();
        const busy = !!(state && state.stripPortraitBusy);
        const show = busy && !discardRegenQueuePreviewsReady(state);
        const el = document.querySelector('[data-partid="discard-table-typing-indicator"]');
        if (!el) return;
        if (!show) {
            el.classList.remove('nai-typing-dots', 'nai-discard-table-typing');
            el.replaceChildren();
            return;
        }
        if (!el.classList.contains('nai-typing-dots')) {
            el.classList.add('nai-typing-dots', 'nai-discard-table-typing');
        }
        if (el.querySelectorAll('span').length !== 3) {
            el.replaceChildren();
            for (let i = 0; i < 3; i++) {
                const dot = document.createElement('span');
                el.appendChild(dot);
            }
        }
    }

    // ── Spinner ───────────────────────────────────────────────────────────────
    const SPINNER_SVG = '<svg width="52" height="52" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg"><style>.ndot{animation:nblink 1.2s infinite both;fill:rgba(255,255,255,0.8);}.ndot:nth-child(2){animation-delay:.15s}.ndot:nth-child(3){animation-delay:.30s}.ndot:nth-child(4){animation-delay:.45s}.ndot:nth-child(5){animation-delay:.60s}.ndot:nth-child(6){animation-delay:.75s}.ndot:nth-child(7){animation-delay:.90s}.ndot:nth-child(8){animation-delay:1.05s}@keyframes nblink{0%,80%,100%{opacity:.15}40%{opacity:1}}</style><circle class="ndot" cx="24" cy="6" r="3.5"/><circle class="ndot" cx="36.97" cy="11.03" r="3.5"/><circle class="ndot" cx="42" cy="24" r="3.5"/><circle class="ndot" cx="36.97" cy="36.97" r="3.5"/><circle class="ndot" cx="24" cy="42" r="3.5"/><circle class="ndot" cx="11.03" cy="36.97" r="3.5"/><circle class="ndot" cx="6" cy="24" r="3.5"/><circle class="ndot" cx="11.03" cy="11.03" r="3.5"/></svg>';

    function showSpinner(bubble, msgId) {
        // New card: inject spinner centered into the card
        const card = getImageCardEl(msgId);
        if (card) {
            card.querySelectorAll('.nai-spinner').forEach(el => el.remove());
            if (bubble) hideSpinner(bubble);
            const wrap = document.createElement('div');
            wrap.className = 'nai-spinner';
            wrap.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;z-index:10;pointer-events:none;';
            wrap.innerHTML = SPINNER_SVG;
            card.style.position = 'relative';
            card.appendChild(wrap);
            return;
        }
        if (!bubble) return;
        hideSpinner(bubble);
        // Legacy fallback
        const wrap = document.createElement('div');
        wrap.className = 'nai-spinner';
        wrap.style.cssText = 'display:flex;align-items:center;justify-content:center;padding:6px 0 2px 0;';
        wrap.innerHTML = SPINNER_SVG;
        insertAfterMeta(bubble, msgId, wrap);
    }

    function findButtonRow(msgId) {
        const gen = document.querySelector(`[data-partid="nai-btn-gen-${msgId}"]`);
        if (!gen) return null;
        let el = gen.parentElement;
        while (el && el.tagName !== 'DIV') el = el.parentElement;
        return el || null;
    }

    // Overlay helpers — use !important to beat NAI's inline styles
    function hideOverlay(msgId) {
        const el = document.querySelector(`[data-partid="nai-phase1-overlay-${msgId}"]`);
        if (el) el.style.setProperty('display', 'none', 'important');
    }
    function showOverlay(msgId) {
        const el = document.querySelector(`[data-partid="nai-phase1-overlay-${msgId}"]`);
        if (el) el.style.setProperty('display', 'flex', 'important');
    }

    function hideAllCorners(msgId) {
        const card = getImageCardEl(msgId);
        if (!card) return;
        card.dataset.naiGenLocked = '1';  // prevent applyImgButtonStyles from restoring
        const cachedDl = document.querySelector(`[data-partid="nai-btn-dl-${msgId}"]`);
        const keepDl = isDlPngCachedButton(cachedDl);
        card.querySelectorAll('.nai-card-corner-p1, .nai-card-corner-p3').forEach(el => {
            const pid = el.getAttribute('data-partid') || '';
            if (keepDl && pid === `nai-btn-dl-${msgId}`) {
                el.style.setProperty('display', 'flex', 'important');
                el.disabled = false;
                el.style.opacity = '';
                return;
            }
            el.style.setProperty('display', 'none', 'important');
        });
        hideOverlay(msgId);
    }

    function setButtonsDuringGeneration(msgId) {
        hideOverlay(msgId);
        hideAllCorners(msgId);
        applyDlLockExemptions().catch(() => {});
    }

    function hideDiscardMetaButton(msgId) {
        const meta = document.querySelector(`[data-partid="nai-meta-${msgId}"]`);
        if (!meta) return;
        meta.style.display = 'none';
        meta.style.opacity = '0';
        meta.style.visibility = 'hidden';
        meta.style.pointerEvents = 'none';
    }

    function setButtonsAfterSuccess(msgId) {
        hideOverlay(msgId);
        const discardCard = isDiscardMsgId(msgId);
        const card = getImageCardEl(msgId);
        if (card) {
            delete card.dataset.naiGenLocked;  // allow applyImgButtonStyles to manage again
            card.querySelectorAll('.nai-card-corner-p1').forEach(el => {
                el.classList.remove('nai-card-corner-p1');
                el.classList.add('nai-card-corner-p3');
            });
        }
        const aspect = document.querySelector(`[data-partid="nai-btn-aspect-${msgId}"]`);
        if (aspect) aspect.style.display = discardCard ? 'none' : 'flex';
        const gen = document.querySelector(`[data-partid="nai-btn-gen-${msgId}"]`);
        if (gen) gen.style.display = 'flex';
        const dl = document.querySelector(`[data-partid="nai-btn-dl-${msgId}"]`);
        if (dl) { dl.style.display = 'flex'; delete dl.dataset.naiScanHidden; }
        if (discardCard) hideDiscardMetaButton(msgId);
        else {
            const meta = document.querySelector(`[data-partid="nai-meta-${msgId}"]`);
            if (meta) meta.style.display = 'flex';
        }
    }

    function setButtonsAfterError(msgId) {
        showOverlay(msgId);  // restore eye/label so user can retry
        const aspect = document.querySelector(`[data-partid="nai-btn-aspect-${msgId}"]`);
        if (aspect) aspect.style.display = 'flex';
        const gen = document.querySelector(`[data-partid="nai-btn-gen-${msgId}"]`);
        if (gen) gen.style.display = 'flex';
        if (isDiscardMsgId(msgId)) hideDiscardMetaButton(msgId);
        else {
            const meta = document.querySelector(`[data-partid="nai-meta-${msgId}"]`);
            if (meta) meta.style.display = 'flex';
        }
    }

    function hideSpinner(bubble) {
        if (bubble) bubble.querySelectorAll('.nai-spinner').forEach(el => el.remove());
    }

    function hideSpinnerByMsgId(msgId) {
        const bubble = findBubble(msgId);
        if (bubble) hideSpinner(bubble);
        const card = getImageCardEl(msgId);
        if (card) card.querySelectorAll('.nai-spinner').forEach(el => el.remove());
    }

    // Step-down square thumbnail for small previews (Create Post share slot, compact cards).
    function buildSquareThumb(fullSrc, target) {
        return new Promise((resolve) => {
            const sourceImg = new Image();
            sourceImg.onload = () => {
                try {
                    const srcW = sourceImg.naturalWidth || target;
                    const srcH = sourceImg.naturalHeight || target;
                    const cropSize = Math.min(srcW, srcH);
                    const cropX = Math.floor((srcW - cropSize) / 2);
                    const cropY = Math.floor((srcH - cropSize) / 2);

                    let curCanvas = document.createElement('canvas');
                    curCanvas.width = cropSize;
                    curCanvas.height = cropSize;
                    let curCtx = curCanvas.getContext('2d');
                    if (!curCtx) { resolve(fullSrc); return; }
                    curCtx.imageSmoothingEnabled = true;
                    curCtx.imageSmoothingQuality = 'high';
                    curCtx.drawImage(sourceImg, cropX, cropY, cropSize, cropSize, 0, 0, cropSize, cropSize);

                    let curSize = cropSize;
                    while (curSize > target * 2) {
                        const nextSize = Math.max(target, Math.floor(curSize / 2));
                        const nextCanvas = document.createElement('canvas');
                        nextCanvas.width = nextSize;
                        nextCanvas.height = nextSize;
                        const nextCtx = nextCanvas.getContext('2d');
                        if (!nextCtx) break;
                        nextCtx.imageSmoothingEnabled = true;
                        nextCtx.imageSmoothingQuality = 'high';
                        nextCtx.drawImage(curCanvas, 0, 0, curSize, curSize, 0, 0, nextSize, nextSize);
                        curCanvas = nextCanvas;
                        curCtx = nextCtx;
                        curSize = nextSize;
                    }

                    if (curSize !== target) {
                        const finalCanvas = document.createElement('canvas');
                        finalCanvas.width = target;
                        finalCanvas.height = target;
                        const finalCtx = finalCanvas.getContext('2d');
                        if (!finalCtx) { resolve(fullSrc); return; }
                        finalCtx.imageSmoothingEnabled = true;
                        finalCtx.imageSmoothingQuality = 'high';
                        finalCtx.drawImage(curCanvas, 0, 0, curSize, curSize, 0, 0, target, target);
                        curCanvas = finalCanvas;
                    }

                    resolve(curCanvas.toDataURL('image/jpeg', 0.9));
                } catch {
                    resolve(fullSrc);
                }
            };
            sourceImg.onerror = () => resolve(fullSrc);
            sourceImg.src = fullSrc;
        });
    }

    // ── Preview ───────────────────────────────────────────────────────────────
    function tryInsertPreview(msgId, jpegBase64, seed, width, height) {
        const card = isDiscardMsgId(msgId)
            ? getDiscardImageAreaEl(msgId)
            : document.querySelector(`[data-partid="nai-card-${msgId}"]`);
        if (isDiscardMsgId(msgId) && !discardRestoreSeedAllowed(msgId, seed)) return false;
        if (card && (card.querySelector('.nai-preview') || card.querySelector('img'))) return false;
        insertPreview(msgId, jpegBase64, seed, width, height);
        return true;
    }

    function flushPreviewRestores(queue) {
        if (!queue || !queue.length) return;
        const STAGGER_THRESHOLD = 5;
        if (queue.length < STAGGER_THRESHOLD) {
            let inserted = false;
            for (const item of queue) {
                if (tryInsertPreview(item.msgId, item.jpegBase64, item.seed, item.width, item.height)) inserted = true;
            }
            if (inserted) tintRecentDlButton();
            return;
        }
        queue.forEach((item, i) => {
            setTimeout(() => {
                if (tryInsertPreview(item.msgId, item.jpegBase64, item.seed, item.width, item.height)) {
                    tintRecentDlButton();
                }
            }, i * 100);
        });
    }

    function insertPreview(msgId, jpegBase64, seed, width, height) {
        const bubble = findBubble(msgId);
        const isDiscardCard = isDiscardMsgId(msgId);
        const card = isDiscardCard
            ? getDiscardImageAreaEl(msgId)
            : document.querySelector(`[data-partid="nai-card-${msgId}"]`);
        if (!bubble && !card) return;

        hideSpinnerByMsgId(msgId);
        removeGeneratingBorder(msgId);

        const ph = document.getElementById('nai-av-ph-' + msgId);
        if (ph) ph.remove();
        if (bubble) bubble.classList.remove('nai-autoview-bubble-hidden');

        if (card) {
            card.querySelectorAll('.nai-preview').forEach(el => el.remove());
            const hadInlineImageBeforeInsert = !!card.querySelector('img:not(.nai-preview)');
            const isLustronPostCardEarly = isLustronCard(msgId);
            if (isLustronPostCardEarly) {
                card.querySelectorAll('img:not(.nai-preview)').forEach(el => el.remove());
            }

            // Hide the full-card view/gen overlay so it doesn't intercept image clicks
            const viewBtn = document.querySelector(`[data-partid="nai-btn-view-${msgId}"]`);
            if (viewBtn) viewBtn.style.display = 'none';
            const previewBtn = document.querySelector(`[data-partid="nai-btn-preview-${msgId}"]`);
            if (previewBtn) previewBtn.style.display = 'none';

            // Scrollr post cards are always square (140px), cropped by center.
            // Compact chat cards are always square (90px).
            // Regular chat message cards are resized to match image proportions.
            const isScrollrCard = !!document.querySelector(`[data-partid="scrollr-post-nest-${msgId}"]`);
            const isLustronPostCard = isLustronCard(msgId);
            const hasCompactCardSize = card.style.width === '90px' || card.style.height === '90px' || card.style.minWidth === '90px' || card.style.minHeight === '90px';
            const isCompactCard = !!document.querySelector(`[data-partid="nai-compact-row-${msgId}"]`) || hasCompactCardSize;
            // Keep already-rendered thumbnails stable on aspect toggle.
            // Resize only when this is a fresh insert into placeholder/loading card.
            if (!hadInlineImageBeforeInsert) {
                if (isDiscardCard) {
                    // 8.4.17: two-person cards are wider (137px), not squashed into 80.
                    const _dw = String(msgId).indexOf('-pair-') !== -1 ? '137px' : '80px';
                    card.style.width = _dw;
                    card.style.height = '200px';
                    card.style.minWidth = _dw;
                    card.style.borderRadius = '0';
                    const discardWrap = card.closest('[data-partid^="card-image-"]');
                    if (discardWrap instanceof HTMLElement) {
                        discardWrap.style.width = _dw;
                        discardWrap.style.height = '200px';
                        discardWrap.style.minWidth = _dw;
                        discardWrap.style.flexShrink = '0';
                        discardWrap.style.borderRadius = '0';
                        discardWrap.style.background = '#000';
                        discardWrap.style.padding = '0';
                    }
                    card.style.padding = '0';
                    if (!window.__naiDiscardDoneIds) window.__naiDiscardDoneIds = new Set();
                    window.__naiDiscardDoneIds.add(msgId);
                } else if (isScrollrCard) {
                    card.style.width  = '140px';
                    card.style.height = '140px';
                } else if (isLustronPostCard) {
                    card.style.width = '100%';
                    card.style.maxWidth = '100%';
                    card.style.borderRadius = '0';
                    card.style.flexShrink = '0';
                    if (width && height) {
                        card.style.aspectRatio = `${width} / ${height}`;
                        card.style.height = '';
                    }
                } else if (isCompactCard) {
                    card.style.width  = '90px';
                    card.style.height = '90px';
                } else {
                    // Resize card to match actual image proportions (max width 200px).
                    // Square message images use a larger 200x200 card in non-compact mode.
                    const aspect = (width && height) ? width / height : 1;
                    const isSquare = Math.abs(aspect - 1) <= 0.03;
                    const cardW = isSquare ? 200 : Math.min(200, Math.round(140 * Math.max(aspect, 1)));
                    const cardH = isSquare ? 200 : Math.round(cardW / aspect);
                    card.style.width  = cardW + 'px';
                    card.style.height = cardH + 'px';
                }
            }
            if (isLustronPostCard) {
                card.style.width = '100%';
                card.style.maxWidth = '100%';
                card.style.borderRadius = '0';
                card.style.flexShrink = '0';
                if (width && height) {
                    card.style.aspectRatio = `${width} / ${height}`;
                    card.style.height = '';
                }
            }
            card.style.background = isDiscardCard ? '#000' : 'none';
            if (!isScrollrCard && !isCompactCard && !isDiscardCard && !isLustronPostCard) {
                const alignSelf = (card.style.alignSelf || window.getComputedStyle(card).alignSelf || '').toLowerCase();
                if (alignSelf === 'center') {
                    card.classList.add('nai-system-scene-card');
                    card.style.margin = '0 0 8px';
                }
            }

            const img = document.createElement('img');
            img.className = 'nai-preview';
            if (isDiscardCard) img.classList.add('nai-discard-preview-in');
            if (typeof seed === 'number' && Number.isFinite(seed)) img.dataset.naiSeed = String(seed);
            const fullSrc = previewSrc(jpegBase64);
            img.src = fullSrc;
            img.style.cssText = isLustronPostCard
                ? 'position:static;width:100%;height:auto;max-width:100%;object-fit:contain;border-radius:0;cursor:zoom-in;display:block;image-rendering:auto;-ms-interpolation-mode:bicubic;backface-visibility:hidden;transform:translateZ(0);'
                : `position:absolute;inset:0;width:100%;height:100%;object-fit:${(isDiscardCard || isScrollrCard || isCompactCard) ? 'cover' : 'contain'};border-radius:${isDiscardCard ? '0' : '8px'};cursor:zoom-in;display:block;image-rendering:auto;-ms-interpolation-mode:bicubic;backface-visibility:hidden;transform:translateZ(0);`;
            img.title = seed + previewExt(jpegBase64) + ' (' + (width || '?') + 'x' + (height || '?') + ')';
            try { const _ws = sentLoad()[msgId]; if (_ws) img.title += '\n' + sentSummaryText(_ws); } catch (_) {}
            img.addEventListener('click', (ev) => { ev.stopPropagation(); openLightbox(fullSrc, seed, width, height); });
            if (isDiscardCard) {
                img.addEventListener('animationend', () => img.classList.remove('nai-discard-preview-in'), { once: true });
            }
            if (isScrollrCard || isCompactCard) {
                const targetThumb = isScrollrCard ? 140 : 90;
                buildSquareThumb(fullSrc, targetThumb).then((thumbSrc) => {
                    if (img.isConnected) img.src = thumbSrc;
                });
            }
            card.insertBefore(img, card.firstChild);
            setButtonsAfterSuccess(msgId);
            tintRecentDlButton();
            return;
        }

        // Legacy fallback
        if (!bubble) return;
        bubble.querySelectorAll('.nai-preview').forEach(el => el.remove());
        const wrap = document.createElement('div');
        wrap.className = 'nai-preview';
        wrap.style.cssText = 'width:100%;margin:0 0 2px 0;';
        const img = document.createElement('img');
        img.src = previewSrc(jpegBase64);
        img.style.cssText = 'max-width:100%;max-height:200px;border-radius:8px;cursor:zoom-in;display:block;object-fit:contain;';
        img.title = seed + previewExt(jpegBase64) + ' (' + (width || '?') + 'x' + (height || '?') + ')';
        img.addEventListener('click', () => openLightbox(img.src, seed, width, height));
        wrap.appendChild(img);
        insertAfterMeta(bubble, msgId, wrap);
        setButtonsAfterSuccess(msgId);
        tintRecentDlButton();
    }

    function clearPreview(msgId) {
        const bubble = findBubble(msgId);
        if (bubble) bubble.querySelectorAll('.nai-preview').forEach(el => el.remove());
        const card = isDiscardMsgId(msgId)
            ? getDiscardImageAreaEl(msgId)
            : document.querySelector(`[data-partid="nai-card-${msgId}"]`);
        if (card) {
            card.querySelectorAll('.nai-preview').forEach(el => el.remove());
            // Restore phase1 overlay only if we haven't started generating yet
            // (i.e. this is a fresh clear, not a retry mid-generation)
            // Overlay state is managed by setButtonsDuringGeneration — don't restore here
        }
    }

    async function clearDiscardPreviewForRegen(msgId, contactId) {
        if (!isDiscardMsgId(msgId)) {
            clearPreview(msgId);
            return;
        }
        const card = getDiscardImageAreaEl(msgId, contactId);
        if (!card) {
            clearPreview(msgId);
            return;
        }
        const previews = card.querySelectorAll('.nai-preview');
        const staleImgs = card.querySelectorAll('img:not(.nai-preview):not(.nai-spinner *)');
        const fadeTargets = previews.length ? previews : staleImgs;
        if (!fadeTargets.length) {
            clearPreview(msgId);
            return;
        }
        fadeTargets.forEach(el => {
            if (el instanceof HTMLElement) el.classList.add('nai-discard-preview-out');
        });
        await sleep(280);
        clearPreview(msgId);
    }

    // ── Lightbox ──────────────────────────────────────────────────────────────
    function openLightbox(src, seed, width, height) {
        const ov = document.createElement('div');
        ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.92);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:99999;cursor:zoom-out;';
        const img = document.createElement('img');
        img.src = src;
        img.style.cssText = 'max-width:90vw;max-height:88vh;border-radius:4px;box-shadow:0 8px 32px rgba(0,0,0,0.8);';
        const info = document.createElement('div');
        info.textContent = seed + (String(src || '').startsWith('data:image/png') ? '.png  ' : '.jpg  ') + width + 'x' + height;
        info.style.cssText = 'margin-top:10px;color:rgba(255,255,255,0.4);font-size:12px;font-family:monospace;';
        ov.append(img, info);
        ov.addEventListener('click', () => ov.remove());
        document.body.appendChild(ov);
    }

    // ── IndexedDB cache ───────────────────────────────────────────────────────
    // images: JPEG previews (keyed by msgId) + recent full PNG slots per scope.
    // references: Precise Reference source entries + prepared PNG (1024×1536) per lorebookId.
    // No size limit enforced by the browser at this scale.
    // LRU eviction via CACHE_MAX still applied to keep the store tidy.
    const IDB_NAME    = 'nai_bridge_cache';
    const IDB_VERSION = 2;
    const IDB_STORE   = 'images';  // JPEG previews + optional inline PNG per msgId
    const IDB_STORE_REFERENCES = 'references';  // PR source + prepared PNG per lorebookId
    const IDB_PNG_KEY_PREFIX = '__last_png__';
    const PINNED_IMAGE_ID_PREFIX = 'pin-';

    // Open (or create) the IDB; resolves to the db instance.
    const _idbReady = (() => {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(IDB_NAME, IDB_VERSION);
            req.onupgradeneeded = e => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(IDB_STORE)) {
                    const store = db.createObjectStore(IDB_STORE, { keyPath: 'id' });
                    store.createIndex('ts', 'ts', { unique: false });
                }
                if (!db.objectStoreNames.contains(IDB_STORE_REFERENCES)) {
                    const refStore = db.createObjectStore(IDB_STORE_REFERENCES, { keyPath: 'id' });
                    refStore.createIndex('ts', 'ts', { unique: false });
                }
            };
            req.onsuccess = e => resolve(e.target.result);
            req.onerror   = e => reject(e.target.error);
        });
    })();

    function idbPut(storeName, record) {
        return _idbReady.then(db => new Promise((res, rej) => {
            const tx = db.transaction(storeName, 'readwrite');
            tx.objectStore(storeName).put(record);
            tx.oncomplete = () => res();
            tx.onerror = e => rej(e.target.error);
        }));
    }

    function idbGet(storeName, id) {
        return _idbReady.then(db => new Promise((res, rej) => {
            const req = db.transaction(storeName, 'readonly').objectStore(storeName).get(id);
            req.onsuccess = e => res(e.target.result || null);
            req.onerror   = e => rej(e.target.error);
        }));
    }

    function idbDelete(storeName, id) {
        return _idbReady.then(db => new Promise((res, rej) => {
            const tx = db.transaction(storeName, 'readwrite');
            tx.objectStore(storeName).delete(id);
            tx.oncomplete = () => res();
            tx.onerror = e => rej(e.target.error);
        }));
    }

    // Evict oldest JPEG entries (by ts) keeping total ≤ CACHE_MAX.
    function idbEvictOldest() {
        return _idbReady.then(db => new Promise(res => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            const store = tx.objectStore(IDB_STORE);
            const idx   = store.index('ts');
            const keys  = [];
            idx.openKeyCursor().onsuccess = e => {
                const cur = e.target.result;
                if (cur) {
                    const pk = String(cur.primaryKey || '');
                    // 8.4.21: an image whose ID starts with "pin-" is never evicted. An external
                    // app keeps images there that it shows again and again (Streamr's VTuber models).
                    if (!pk.startsWith(IDB_PNG_KEY_PREFIX) && !pk.startsWith(PINNED_IMAGE_ID_PREFIX)) keys.push(cur.primaryKey);
                    cur.continue();
                }
                else {
                    const excess = keys.length - CACHE_MAX;
                    for (let i = 0; i < excess; i++) store.delete(keys[i]);
                }
            };
            tx.oncomplete = () => res();
            tx.onerror    = () => res(); // non-fatal
        }));
    }

    // ── JPEG session cache (IDB only) ─────────────────────────────────────────

    // A miss is remembered briefly. Cards with no stored preview (not generated,
    // failed, or a device without the userscript) were costing a database read
    // on every scan, and scans run after almost every DOM change.
    const _previewMissAt = new Map();
    const PREVIEW_MISS_TTL_MS = 15000;

    // 8.4.11: the original PNG is now kept for every photo, not just Bloomr, so
    // downloads (and the story painter) give the PNG with its metadata instead
    // of the JPEG preview. PNGs are large, so only the newest PNG_KEEP keep theirs;
    // older ones fall back to the JPEG preview. The model is stored for file names.
    const PNG_KEEP = 80;
    const PNG_LRU_KEY = 'naiphone_png_lru_v1';
    function notePngKept(msgId) {
        let arr = [];
        try { const a = JSON.parse(localStorage.getItem(PNG_LRU_KEY) || '[]'); if (Array.isArray(a)) arr = a; } catch (_) {}
        arr = arr.filter(x => x !== msgId);
        arr.push(msgId);
        const drop = arr.length > PNG_KEEP ? arr.splice(0, arr.length - PNG_KEEP) : [];
        try { localStorage.setItem(PNG_LRU_KEY, JSON.stringify(arr)); } catch (_) {}
        for (const id of drop) {
            const m = memPreview.get(id);
            if (m) m.pngBase64 = null;
            idbGet(IDB_STORE, id).then(rec => {
                if (rec && rec.png) return idbPut(IDB_STORE, Object.assign({}, rec, { png: null }));
            }).catch(() => {});
        }
    }
    async function loadStoredPng(msgId, scope) {
        let model = null;
        const mem = memPreview.get(msgId);
        if (mem && mem.model) model = mem.model;
        if (mem && mem.pngBase64) return { png: mem.pngBase64, model };
        try {
            const rec = await idbGet(IDB_STORE, msgId);
            if (rec && rec.model) model = rec.model;
            if (rec && typeof rec.png === 'string' && rec.png) return { png: rec.png, model };
        } catch (_) {}
        try {
            const last = await loadLastPng(msgId, scope || 'chat');
            if (last) return { png: last, model };
        } catch (_) {}
        return { png: null, model };
    }
    function pngFileName(model, seed, pngBase64) {
        if (pngBase64) { const m = modelFromPngSource(pngBase64); if (m) model = m; }
        const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
        return modelFilePrefix(model) + (seed !== undefined && seed !== null && String(seed).trim() !== '' ? String(seed) : 'seed') + '-' + ts + '.png';
    }

    // 8.4.17: photos already generated once (message, seed and prompt). If the
    // preview cache later drops one, the photo waits for a tap instead of being
    // generated again by itself, which spent Anlas on every old photo in a feed.
    const GEN_DONE_KEY = 'naiphone_gen_done_v1';
    let _genDone = null;
    function _genDoneSet() {
        if (!_genDone) { try { _genDone = new Set(JSON.parse(localStorage.getItem(GEN_DONE_KEY) || '[]')); } catch { _genDone = new Set(); } }
        return _genDone;
    }
    function _genKey(msgId, seed, prompt) {
        let h = 0; const t = String(prompt || '');
        for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
        return msgId + ':' + seed + ':' + (h >>> 0).toString(36);
    }
    function markGenDone(meta) {
        if (!meta || !meta.msgId || meta.seed == null) return;
        const set = _genDoneSet(); const k = _genKey(meta.msgId, meta.seed, meta.prompt);
        if (set.has(k)) return;
        set.add(k);
        if (set.size > 6000) _genDone = new Set(Array.from(set).slice(-5000));
        try { localStorage.setItem(GEN_DONE_KEY, JSON.stringify(Array.from(_genDone))); } catch {}
    }
    function wasGenDone(meta) { return !!(meta && meta.msgId && meta.seed != null && _genDoneSet().has(_genKey(meta.msgId, meta.seed, meta.prompt))); }

    function sessionSave(msgId, b64, seed, width, height, pngBase64, opts) {
        _previewMissAt.delete(msgId);
        const _o = opts || {};
        const _hasPng = typeof pngBase64 === 'string' && pngBase64.length > 0;
        // Fast in-memory cache to survive rapid re-renders before IDB write completes.
        memPreview.set(msgId, {
            jpegBase64: b64,
            pngBase64: (_hasPng && _o.memPng !== false) ? pngBase64 : null,
            model: _o.model || null,
            seed,
            width,
            height,
            ts: Date.now()
        });

        idbGet(IDB_STORE, msgId)
            .catch(() => null)
            .then(prev => {
                const prevPng = prev && typeof prev.png === 'string' ? prev.png : null;
                const nextPng = _hasPng ? pngBase64 : prevPng;
                const model = _o.model || (prev && prev.model) || null;
                return idbPut(IDB_STORE, { id: msgId, data: b64, png: nextPng, model, seed, width, height, ts: Date.now() });
            })
            .then(() => { if (_hasPng) notePngKept(msgId); })
            .then(() => idbEvictOldest())
            .catch(e => dbg('idb sessionSave failed: ' + e));
    }

    function sessionDelete(msgId) {
        memPreview.delete(msgId);
        recentDoneAt.delete(msgId);
        idbDelete(IDB_STORE, msgId).catch(e => dbg('idb sessionDelete failed: ' + e));
    }

    async function awaitSessionDelete(msgId) {
        memPreview.delete(msgId);
        recentDoneAt.delete(msgId);
        try { await idbDelete(IDB_STORE, msgId); } catch (e) { dbg('idb sessionDelete failed: ' + e); }
    }

    // Returns a Promise resolving to { jpegBase64, pngBase64, seed, width, height } | null
    async function sessionLoad(msgId) {
        const _missAt = _previewMissAt.get(msgId);
        if (_missAt && Date.now() - _missAt < PREVIEW_MISS_TTL_MS && !memPreview.has(msgId)) return null;
        const mem = memPreview.get(msgId);
        if (mem && typeof mem.jpegBase64 === 'string' && mem.jpegBase64.length > 0) {
            mem.ts = Date.now();
            return {
                jpegBase64: mem.jpegBase64,
                pngBase64: mem.pngBase64 || null,
                seed: mem.seed,
                width: mem.width,
                height: mem.height
            };
        }

        try {
            const rec = await idbGet(IDB_STORE, msgId);
            if (rec) {
                // Touch ts for LRU
                idbPut(IDB_STORE, { ...rec, ts: Date.now() }).catch(() => {});
                memPreview.set(msgId, {
                    jpegBase64: rec.data,
                    pngBase64: rec.png || null,
                    seed: rec.seed,
                    width: rec.width,
                    height: rec.height,
                    ts: Date.now()
                });
                return { jpegBase64: rec.data, pngBase64: rec.png || null, seed: rec.seed, width: rec.width, height: rec.height };
            }
        } catch(e) { dbg('idb sessionLoad failed: ' + e); }
        _previewMissAt.set(msgId, Date.now());
        return null;
    }

    // ── Recent PNG slots (IDB) ───────────────────────────────────────────────
    // Keep two recent full-size PNGs per scope: chat / scrollr / bloomr.
    const RECENT_PNG_SLOTS = 2;
    const RECENT_PNG_STATE_KEY = 'nai_img_recent_state_v2';
    const RECENT_PNG_SCOPES = ['chat', 'scrollr', 'bloomr'];

    function normalizeRecentScope(scope) {
        return RECENT_PNG_SCOPES.includes(scope) ? scope : 'chat';
    }

    function recentPngSlotKey(scope, slotIndex) {
        return `${IDB_PNG_KEY_PREFIX}_${normalizeRecentScope(scope)}_${slotIndex}`;
    }

    function _loadRecentPngState() {
        try {
            const raw = localStorage.getItem(RECENT_PNG_STATE_KEY);
            if (!raw) return { chat: [], scrollr: [], bloomr: [] };
            const parsed = JSON.parse(raw);
            const out = { chat: [], scrollr: [], bloomr: [] };
            for (const scope of RECENT_PNG_SCOPES) {
                const arr = Array.isArray(parsed?.[scope]) ? parsed[scope] : [];
                const uniq = [];
                for (const id of arr) {
                    if (typeof id !== 'string' || !id || uniq.includes(id)) continue;
                    uniq.push(id);
                    if (uniq.length >= RECENT_PNG_SLOTS) break;
                }
                out[scope] = uniq;
            }
            return out;
        } catch {
            return { chat: [], scrollr: [], bloomr: [] };
        }
    }

    function _persistRecentPngState() {
        try { localStorage.setItem(RECENT_PNG_STATE_KEY, JSON.stringify(_recentPngState)); } catch {}
    }

    let _recentPngState = _loadRecentPngState();

    function saveLastPng(msgId, pngBase64, scope = 'chat') {
        const sc = normalizeRecentScope(scope);
        const prevTopId = _recentPngState[sc]?.[0] || null;
        _recentPngState[sc] = [msgId, ...(_recentPngState[sc] || []).filter(id => id !== msgId)].slice(0, RECENT_PNG_SLOTS);
        _persistRecentPngState();

        const slot0 = recentPngSlotKey(sc, 0);
        const slot1 = recentPngSlotKey(sc, 1);
        idbGet(IDB_STORE, slot0)
            .catch(() => null)
            .then(prevTop => {
                const ops = [];
                if (prevTop && prevTop.msgId && prevTop.msgId !== msgId) {
                    ops.push(idbPut(IDB_STORE, { ...prevTop, id: slot1, scope: sc, ts: Date.now() }));
                } else if (prevTopId && prevTopId !== msgId) {
                    // Keep slot1 stale only when we truly have no previous slot0 record.
                    ops.push(Promise.resolve());
                }
                ops.push(idbPut(IDB_STORE, { id: slot0, data: pngBase64, msgId, scope: sc, ts: Date.now() }));
                return Promise.allSettled(ops);
            })
            .catch(e => dbg('idb saveLastPng failed: ' + e));
        dbg('saveLastPng[' + sc + ']: stored msgId=' + msgId.slice(0, 8) + ' len=' + pngBase64.length);
    }

    // Returns a Promise resolving to base64 PNG string | null
    async function loadLastPng(msgId, scope = 'chat') {
        const sc = normalizeRecentScope(scope);
        try {
            for (let i = 0; i < RECENT_PNG_SLOTS; i++) {
                const rec = await idbGet(IDB_STORE, recentPngSlotKey(sc, i));
                if (rec && rec.msgId === msgId && typeof rec.data === 'string' && rec.data) {
                    dbg('loadLastPng[' + sc + ']: HIT msgId=' + msgId.slice(0, 8) + ' slot=' + i);
                    return rec.data;
                }
            }
        } catch(e) { dbg('idb loadLastPng failed: ' + e); }
        dbg('loadLastPng[' + sc + ']: MISS msgId=' + msgId.slice(0, 8));
        return null;
    }

    function clearLastPng(msgId, scope = 'chat') {
        const sc = normalizeRecentScope(scope);
        _recentPngState[sc] = (_recentPngState[sc] || []).filter(id => id !== msgId).slice(0, RECENT_PNG_SLOTS);
        _persistRecentPngState();
        for (let i = 0; i < RECENT_PNG_SLOTS; i++) {
            idbGet(IDB_STORE, recentPngSlotKey(sc, i))
                .then(rec => {
                    if (rec && rec.msgId === msgId) return idbDelete(IDB_STORE, recentPngSlotKey(sc, i));
                })
                .catch(() => {});
        }
    }

    function getLastPngMsgId(scope = 'chat') {
        const sc = normalizeRecentScope(scope);
        return (_recentPngState[sc] && _recentPngState[sc][0]) ? _recentPngState[sc][0] : null;
    }

    function detectRecentPngScopeForMsg(msgId) {
        const bubble = findBubble(msgId);
        if (bubble && bubble.querySelector && bubble.querySelector('[data-partid^="scrollr-post-nest-"]')) {
            return 'scrollr';
        }
        return 'chat';
    }

    async function hasOriginalPngCached(msgId, scope = 'chat') {
        if (!msgId) return false;
        const sc = normalizeRecentScope(scope);
        try {
            // Per-image cache can include original PNG alongside JPEG preview.
            const direct = await idbGet(IDB_STORE, msgId);
            if (direct && typeof direct.png === 'string' && direct.png.length > 0) return true;

            // Also check the rolling recent-PNG slots for this scope.
            for (let i = 0; i < RECENT_PNG_SLOTS; i++) {
                const rec = await idbGet(IDB_STORE, recentPngSlotKey(sc, i));
                if (rec && rec.msgId === msgId && typeof rec.data === 'string' && rec.data.length > 0) {
                    return true;
                }
            }
        } catch {}
        return false;
    }

    function isDlPngCachedButton(el) {
        return el instanceof HTMLElement && el.dataset.naiPngCached === '1';
    }

    async function applyDlLockExemptions() {
        if (!_anyGenInProgress && !window.__naiAnyGenInProgress) return;
        const btns = Array.from(document.querySelectorAll('[data-partid^="nai-btn-dl-"]'));
        await Promise.all(btns.map(async (el) => {
            if (!(el instanceof HTMLElement)) return;
            const pid = el.getAttribute('data-partid') || '';
            const btnMsgId = pid.replace('nai-btn-dl-', '');
            if (!btnMsgId) return;
            let cached = isDlPngCachedButton(el);
            if (!cached) {
                const scope = detectRecentPngScopeForMsg(btnMsgId);
                cached = await hasOriginalPngCached(btnMsgId, scope);
                if (cached) el.dataset.naiPngCached = '1';
                else delete el.dataset.naiPngCached;
            }
            if (!cached) return;
            el.disabled = false;
            el.style.opacity = '';
            if (!el.dataset.naiScanHidden) el.style.setProperty('display', 'flex', 'important');
        }));
    }

    function isManagedGenerateButton(partId) {
        return partId === 'nai-avatar-gen-btn' ||
            partId.startsWith('nai-avatar-gen-btn-') ||
            partId === 'nai-wallpaper-gen-btn' ||
                partId.startsWith('nai-contact-open-gen-btn-');
    }

    // ── Global generation lock ────────────────────────────────────────────────
    // Prevents any new gen/dl while a request is already in flight.
    // Covers all nai-btn-gen, nai-btn-dl buttons and the Contact avatar Generate btn.
    if (window.__naiAnyGenInProgress === undefined) window.__naiAnyGenInProgress = false;
    Object.defineProperty(window, "_naiGenLockVal", { get: () => window.__naiAnyGenInProgress, set: (v) => { window.__naiAnyGenInProgress = v; }, configurable: true });
    let _anyGenInProgress = window.__naiAnyGenInProgress;

    function setGlobalGenLock(locked) {
        _anyGenInProgress = locked;
        window.__naiAnyGenInProgress = locked;
        if (!locked) window.__naiGenLockToastShown = false;
        // Dim gen buttons site-wide; dl stays active when PNG is already cached.
        document.querySelectorAll('[data-partid]').forEach(el => {
            const pid = el.getAttribute('data-partid') || '';
            if (pid.startsWith('nai-btn-dl-')) {
                if (locked && isDlPngCachedButton(el)) {
                    el.disabled = false;
                    el.style.opacity = '';
                    return;
                }
                el.disabled = locked;
                el.style.opacity = locked ? '0.35' : '';
                return;
            }
            if (pid.startsWith('nai-btn-gen-') || isManagedGenerateButton(pid)) {
                el.disabled = locked;
                el.style.opacity = locked ? '0.35' : '';
            }
        });
        if (locked) applyDlLockExemptions().catch(() => {});
    }

    // Atomic lock acquire to prevent race between retry/autoview/manual paths.
    function tryAcquireGenLock(warnText) {
        if (_anyGenInProgress || window.__naiAnyGenInProgress) {
            if (!window.__naiGenLockToastShown) {
                window.__naiGenLockToastShown = true;
                toast(warnText || 'Another generation in progress', '#78350f');
            }
            return false;
        }
        setGlobalGenLock(true);
        return true;
    }

    // ── Bloomr image queue (sequential with random delay) ───────────────────
    if (!window.__naiBloomrQueue) window.__naiBloomrQueue = [];
    if (!window.__naiBloomrQueueRunning) window.__naiBloomrQueueRunning = false;
    if (!window.__naiBloomrAmbientHearts) window.__naiBloomrAmbientHearts = { lorebookId: '', startedAt: 0, timerId: null };
    const bloomrQueue = window.__naiBloomrQueue;
    const bloomrAmbientHearts = window.__naiBloomrAmbientHearts;
    if (!window.__naiBloomrEnqueuedIds) window.__naiBloomrEnqueuedIds = new Set();
    const bloomrEnqueuedIds = window.__naiBloomrEnqueuedIds;
    // 8.4.17: a Bloomr photo that failed is not queued again by itself (the
    // error toast changed the page, which re-queued it: an endless retry loop
    // against the image API). Cleared when a new batch starts.
    const bloomrFailedIds = (window.__naiBloomrFailedIds = window.__naiBloomrFailedIds || new Set());
    const bloomrIsFailed = (imageId, marker) => bloomrFailedIds.has(imageId) || !!(marker && marker.getAttribute('data-bloomr-error') === '1');

    const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

    function randomInterGenDelayMs() {
        return Math.floor(20 + Math.random() * 101);
    }

    async function paceBeforeNextGeneration() {
        if (window.__naiHadPriorGeneration) {
            await sleep(randomInterGenDelayMs());
        }
        window.__naiHadPriorGeneration = true;
    }

    function getPartId(el) {
        return el && el.getAttribute ? (el.getAttribute('data-partid') || '') : '';
    }

    function readHiddenNodeText(node) {
        if (!node) return '';
        // Prefer full aggregated text (NAI nests JSON inside inner wrapper divs).
        const aggregated = (node.textContent || '').trim();
        if (aggregated) return aggregated;
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, null);
        let n;
        const parts = [];
        while ((n = walker.nextNode())) {
            const t = (n.textContent || '').trim();
            if (t) parts.push(t);
        }
        return parts.join('').trim();
    }

    function findBloomrSquareByImageId(imageId) {
        const marker = document.querySelector(`[data-partid="bloomr_image_status_${imageId}"]`);
        if (!marker) return null;
        let p = marker.parentElement;
        while (p) {
            const pid = getPartId(p);
            if (pid.startsWith('bloomr_profile_status_')) return p;
            p = p.parentElement;
        }
        return null;
    }

    function injectBloomrLoadingRing() {
        const progressLabel = document.querySelector('[data-partid="bloomr-progress-label"]');
        if (!progressLabel) { document.querySelectorAll('.nai-bloomr-loading-ring').forEach(el => el.remove()); return; }
        // Find the overlay flex-column (parent of progress label)
        const col = progressLabel.parentElement;
        if (!col) return;
        if (col.querySelector('.nai-bloomr-loading-ring')) return; // already injected
        const ring = document.createElement('div');
        ring.className = 'nai-bloomr-loading-ring';
        // Insert before the first non-absolute child (background image is absolute)
        const firstRelChild = Array.from(col.children).find(c => getComputedStyle(c).position !== 'absolute');
        if (firstRelChild) col.insertBefore(ring, firstRelChild);
        else col.appendChild(ring);
    }

    function syncBloomrFinishButton() {
        const finishBtn = document.querySelector('[data-partid="bloomr-finish-btn"]');
        if (!finishBtn) return;
        const progressLabel = document.querySelector('[data-partid="bloomr-progress-label"]');
        // Disable circular loading ring on Bloomr generation screen.
        document.querySelectorAll('.nai-bloomr-loading-ring').forEach(el => el.remove());
        const markers = Array.from(document.querySelectorAll('[data-partid^="bloomr_image_status_"]'));
        // A failed photo is not "still coming": it must not keep FINISH locked.
        const pendingByMarkers = markers.filter(m => (m.getAttribute('data-bloomr-ready') || '') !== '1' && m.getAttribute('data-bloomr-error') !== '1').length;

        let meta = { total: 0, current: 0, awaitFinish: false, generating: false };
        const metaNode = document.querySelector('[data-partid="bloomr_finish_meta"]');
        if (metaNode) {
            try {
                const raw = readHiddenNodeText(metaNode);
                const parsed = JSON.parse(raw || '{}');
                meta = {
                    total: Number(parsed.total) || 0,
                    current: Number(parsed.current) || 0,
                    awaitFinish: !!parsed.awaitFinish,
                    generating: !!parsed.generating
                };
            } catch {}
        }

        if (meta.generating && meta.current === 0 && bloomrFailedIds.size) bloomrFailedIds.clear();   // a new batch
        const pendingByMeta = Math.max(0, (meta.total || 0) - (meta.current || 0));
        const pending = markers.length > 0 ? pendingByMarkers : pendingByMeta;
        if (meta.generating) {
            finishBtn.textContent = 'FINISH';
            finishBtn.disabled = true;
            if (progressLabel && meta.total > 0) {
                progressLabel.textContent = `${Math.min(meta.current, meta.total)}/${meta.total}`;
            }
            return;
        }

        if (meta.awaitFinish) {
            if (pending > 0) {
                finishBtn.textContent = `${pending} images left...`;
                finishBtn.disabled = true;
                if (progressLabel && meta.total > 0) {
                    progressLabel.textContent = `${Math.min(meta.current, meta.total)}/${meta.total}`;
                }
            } else {
                finishBtn.textContent = 'FINISH';
                finishBtn.disabled = false;
                if (progressLabel) progressLabel.textContent = 'Done!';
            }
            return;
        }

        finishBtn.textContent = 'FINISH';
        finishBtn.disabled = true;
    }

    function clearBloomrBrowseQueuedByImageId(imageId) {
        const nodes = Array.from(document.querySelectorAll('[data-partid^="bloomr_browse_view_data_"]'));
        nodes.forEach(node => {
            try {
                const meta = JSON.parse(readHiddenNodeText(node) || '{}');
                if (meta && meta.imageId === imageId) node.setAttribute('data-browse-queued', '0');
            } catch {}
        });
    }

    function hideBloomrBrowseSpinnerForImageId(imageId) {
        const nodes = Array.from(document.querySelectorAll('[data-partid^="bloomr_browse_view_data_"]'));
        nodes.forEach(node => {
            try {
                const meta = JSON.parse(readHiddenNodeText(node) || '{}');
                if (!meta || meta.imageId !== imageId) return;
                const pid = getPartId(node);
                const lorebookId = pid.replace('bloomr_browse_view_data_', '');
                const container = document.querySelector(`[data-partid="bloomr_browse_view_img_${lorebookId}"]`);
                if (!container) return;
                const spinner = container.querySelector('.bloomr-browse-spinner');
                if (spinner) spinner.remove();
            } catch {}
        });
    }

    function bloomrJobHasSeed(job) {
        const seed = job && job.seed;
        return seed !== undefined && seed !== null && String(seed).trim() !== '';
    }

    function isBloomrJobQueued(imageId) {
        return bloomrQueue.some(j => j && j.imageId === imageId);
    }

    function buildBloomrJobFromMeta(imageId, meta) {
        if (!meta || typeof meta !== 'object') return null;
        const prompt = meta.prompt || '';
        const seed = meta.seed;
        if (!prompt || !bloomrJobHasSeed({ seed })) return null;
        const job = {
            imageId,
            prompt,
            negative: meta.negative || '',
            seed,
            width: meta.width || 512,
            height: meta.height || 768,
            charCaptions: Array.isArray(meta.charCaptions) ? meta.charCaptions : [],
            flexyPrompt: meta.flexyPrompt || '',
            flexyStyle: meta.flexyStyle || '',
            flexyQuality: meta.flexyQuality || '',
            flexyNegative: meta.flexyNegative || '',
            // 8.4.11: the job dropped these, so Bloomr always ran on 4.5.
            model: meta.model || '',
            noReferences: meta.noReferences === true,
            genSettings: meta.genSettings || ''
        };
        if (meta.preciseReference && typeof meta.preciseReference === 'object'
            && Array.isArray(meta.preciseReference.images) && meta.preciseReference.images.length > 0) {
            job.preciseReference = meta.preciseReference;
        }
        return job;
    }

    async function enqueueBloomrPendingFromStorage() {
        const node = document.querySelector('[data-partid="bloomr-pending-queue"]');
        if (!node) return;
        let items = [];
        try { items = JSON.parse(readHiddenNodeText(node) || '[]'); } catch { return; }
        if (!Array.isArray(items)) return;

        for (const item of items) {
            const imageId = item && item.imageId;
            if (!imageId || isBloomrJobQueued(imageId) || bloomrEnqueuedIds.has(imageId)) continue;
            if (bloomrIsFailed(imageId, document.querySelector(`[data-partid="bloomr_image_status_${imageId}"]`))) continue;
            let cached = null;
            try { cached = await sessionLoad(imageId); } catch {}
            if (cached && cached.jpegBase64) continue;

            const marker = document.querySelector(`[data-partid="bloomr_image_status_${imageId}"]`);
            if (marker && (marker.getAttribute('data-bloomr-ready') || '') === '1') continue;

            const job = buildBloomrJobFromMeta(imageId, item);
            if (!job) continue;
            bloomrEnqueuedIds.add(imageId);
            bloomrQueue.push(job);
        }
    }

    async function processBloomrQueue() {
        if (window.__naiBloomrQueueRunning) return;
        window.__naiBloomrQueueRunning = true;
        try {
            while (bloomrQueue.length > 0) {
                const job = bloomrQueue.shift();
                if (!job || !job.imageId) continue;

                const imageId = job.imageId;
                const prompt = job.prompt || '';
                const negative = job.negative || '';
                const seed = job.seed;
                const width = job.width || (job.isBrowse ? 1024 : 512);
                const height = job.height || (job.isBrowse ? 1024 : 768);
                const charCaptions = Array.isArray(job.charCaptions) ? job.charCaptions : [];
                const naiphoneMeta = job;

                if (!prompt || !bloomrJobHasSeed(job)) {
                    if (job.isBrowse) clearBloomrBrowseQueuedByImageId(imageId);
                    toast('Bloomr: incomplete image request (no prompt or seed)', '#7f1d1d', 5000);
                    continue;
                }

                const marker = document.querySelector(`[data-partid="bloomr_image_status_${imageId}"]`);
                if (marker && (marker.getAttribute('data-bloomr-ready') || '') === '1') continue;

                await paceBeforeNextGeneration();

                // Wait while another generation is active.
                let lockAttempts = 0;
                while ((_anyGenInProgress || window.__naiAnyGenInProgress) && lockAttempts < 200) {
                    await sleep(120);
                    lockAttempts += 1;
                }
                if (!tryAcquireGenLock('Another generation in progress')) {
                    if (marker) marker.setAttribute('data-bloomr-queued', '0');
                    if (job.isBrowse) clearBloomrBrowseQueuedByImageId(imageId);
                    bloomrEnqueuedIds.delete(imageId);
                    bloomrQueue.push(job);
                    toast('Bloomr: waiting — another image is generating', '#78350f', 3500);
                    break;
                }

                try {
                    const token = getToken();
                    if (!token) throw new Error('no auth token');

                    const _bloomrDirectorRef = await buildDirectorReferenceParams(naiphoneMeta?.preciseReference, naiphoneMeta);
            const _bloomrModel = pickModel(naiphoneMeta, _bloomrDirectorRef);
            finalizeDirectorRefForModel(_bloomrDirectorRef, _bloomrModel);
                    const res = await withTitleSpinner(() => fetchGenerateImage('https://image.novelai.net/ai/generate-image', {
                        method: 'POST',
                        headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            input: prompt,
                            model: _bloomrModel,
                            parameters: applyGenSettings({
                                width,
                                height,
                                seed,
                                steps: stepsForModelBridge(_bloomrModel),
                                scale: 5,
                                sampler: 'k_euler_ancestral',
                                noise_schedule: 'karras',
                                n_samples: 1,
                                uc: negative,
                                ucPreset: 0,
                                ...buildV4PromptPayload(prompt, negative, charCaptions),
                                ..._bloomrDirectorRef
                            }, naiphoneMeta, _bloomrModel)
                        })
                    }));
                    if (!res.ok) throw new Error('HTTP ' + res.status);

                    // Ensure blob can be decoded similarly to chat generation.
                    const zip = await JSZip.loadAsync(await res.blob());
                    const files = Object.values(zip.files);
                    const pngFile = files.find(f => f.name.endsWith('.png')) || files[0];
                    if (!pngFile) throw new Error('No PNG in ZIP');
                    const rawPngBase64 = await pngFile.async('base64');
                    const pngBase64 = pngFinalize(rawPngBase64, negative, naiphoneMeta);

                    // Save to IDB so the BROWSE view can display it.
                    try {
                        const jpegB64 = await previewFromPng(pngBase64, null, 0.88);
                        sessionSave(imageId, jpegB64, seed, width, height, pngBase64, { model: _bloomrModel });
                        saveLastPng(imageId, pngBase64, 'bloomr');
                        injectBloomrBrowseImage(imageId, jpegB64);
                    } catch (_saveErr) {}

                    bloomrEnqueuedIds.add(imageId);
                    if (marker) {
                        marker.setAttribute('data-bloomr-ready', '1');
                        marker.removeAttribute('data-bloomr-error');
                    }
                    const square = findBloomrSquareByImageId(imageId);
                    if (square) square.style.background = '#ff9f2a';
                } catch (err) {
                    const errMsg = String(err && err.message ? err.message : err).slice(0, 140);
                    toast('Bloomr image failed: ' + errMsg, '#7f1d1d', 6500);
                    console.error('[NAI Bridge] Bloomr image generation failed:', err);
                    bloomrEnqueuedIds.delete(imageId);
                    bloomrFailedIds.add(imageId);
                    if (job.isBrowse) {
                        clearBloomrBrowseQueuedByImageId(imageId);
                        hideBloomrBrowseSpinnerForImageId(imageId);
                    }
                    if (marker) {
                        marker.setAttribute('data-bloomr-ready', '0');
                        marker.setAttribute('data-bloomr-queued', '0');
                        marker.setAttribute('data-bloomr-error', '1');
                    }
                    const square = findBloomrSquareByImageId(imageId);
                    if (square) square.style.background = '#b84a4a';
                } finally {
                    setGlobalGenLock(false);
                    syncBloomrFinishButton();
                }
            }
        } finally {
            window.__naiBloomrQueueRunning = false;
            syncBloomrFinishButton();
        }
    }

    // ── Discard strip-poker image queue (sequential, 30–200ms delay) ─────────
    if (!window.__naiDiscardQueue) window.__naiDiscardQueue = [];
    if (!window.__naiDiscardQueueRunning) window.__naiDiscardQueueRunning = false;
    if (!window.__naiDiscardEnqueuedIds) window.__naiDiscardEnqueuedIds = new Set();
    if (!window.__naiDiscardDoneIds) window.__naiDiscardDoneIds = new Set();
    if (!window.__naiDiscardCompleteSignaled) window.__naiDiscardCompleteSignaled = false;
    if (!window.__naiDiscardQueueHash) window.__naiDiscardQueueHash = '';
    if (!window.__naiDiscardProcessedRegenHash) window.__naiDiscardProcessedRegenHash = '';
    if (!window.__naiDiscardPokerCardSeen) window.__naiDiscardPokerCardSeen = new Set();
    if (!window.__naiDiscardPokerCardPrev) window.__naiDiscardPokerCardPrev = new Map();
    const discardQueue = window.__naiDiscardQueue;
    const discardEnqueuedIds = window.__naiDiscardEnqueuedIds;
    const discardDoneIds = window.__naiDiscardDoneIds;

    function resetDiscardImageSession(state) {
        const session = state && typeof state.discardImageSession === 'number' ? state.discardImageSession : null;
        if (session === null) return;
        if (window.__naiDiscardImageSession === session) return;
        window.__naiDiscardImageSession = session;
        discardDoneIds.clear();
        discardEnqueuedIds.clear();
        discardQueue.length = 0;
        window.__naiDiscardQueueHash = '';
        window.__naiDiscardProcessedRegenHash = '';
        window.__naiDiscardCompleteSignaled = false;
        window.__naiDiscardHadPriorGen = false;
        window.__naiDiscardPokerCardSeen = new Set();
        window.__naiDiscardPokerCardPrev = new Map();
        window.__naiDiscardStripRegenToken = 0;
        window.__naiDiscardRegenKickSig = '';
        window.__naiDiscardRegenGenDoneSig = '';
        window.__naiDiscardRegenKickTokenSeen = '';
        window.__naiDiscardRegenClearedSig = '';
        window.__naiDiscardRegenRetryAfter = 0;
        // New discardImageSession = new game: drop stale card previews (same contactId areas, old msgIds).
        document.querySelectorAll('[data-partid^="card-image-area-"] .nai-preview').forEach(el => el.remove());
        document.querySelectorAll('[data-partid^="card-image-"] .nai-preview').forEach(el => el.remove());
    }

    function discardRandomInterGenDelayMs() {
        return Math.floor(30 + Math.random() * 171);
    }

    function readDiscardBridgeState() {
        const node = document.querySelector('[data-partid="discard-bridge-state"]');
        if (!node) return null;
        try { return JSON.parse(readHiddenNodeText(node) || '{}'); } catch { return null; }
    }

    function syncDiscardDealButton() {
        const state = readDiscardBridgeState();
        const deal = document.querySelector('[data-partid="discard-deal-btn"]');
        if (!deal) return;
        if (state && state.stripRegenActive) {
            deal.style.display = 'none';
            return;
        }
        if (state && state.strip && state.enableImages && (state.stripBootstrap === 'images' || state.stripBootstrap === 'outfits')) {
            deal.style.display = 'none';
            return;
        }
        deal.style.display = '';
        const disable = !!(state && state.strip && state.enableImages && state.stripBootstrap === 'images');
        deal.disabled = disable;
        deal.style.opacity = disable ? '0.4' : '';
        deal.style.pointerEvents = disable ? 'none' : '';
    }

    function syncDiscardCardsOverlay() {
        const el = document.querySelector('[data-partid="cards-overlay"]');
        if (!el) return;
        const state = readDiscardBridgeState();
        if (!state || !state.strip) {
            el.style.display = 'none';
            return;
        }
        if ((state.stripBootstrap === 'images' || state.stripBootstrap === 'outfits') && state.enableImages) {
            el.style.display = 'flex';
        } else if (state.stripBootstrap === 'ready') {
            el.style.display = 'none';
        }
    }

    function syncDiscardImageZone() {
        const state = readDiscardBridgeState();
        const zone = document.querySelector('[data-partid="cards-images-zone"]');
        if (!zone) return;
        const show = !!(state && state.strip && state.enableImages && (state.stripBootstrap === 'images' || state.stripBootstrap === 'ready'));
        const h = show ? '120px' : '0px';
        zone.style.height = h;
        zone.style.minHeight = h;
        zone.style.maxHeight = h;
        zone.style.overflow = 'hidden';
        const scroll = document.querySelector('[data-partid="cards-images-scroll"]');
        if (scroll instanceof HTMLElement) {
            scroll.style.overflowY = show ? 'auto' : 'hidden';
            scroll.style.overflowX = show ? 'auto' : 'hidden';
            scroll.style.padding = '0';
            scroll.style.gap = '0';
            scroll.style.justifyContent = 'center';
        }
    }

    function discardCardHasPreview(msgId, contactId) {
        const card = getDiscardImageAreaEl(msgId, contactId);
        return !!(card && (card.querySelector('.nai-preview') || card.querySelector('img')));
    }

    function discardCardPreviewSeed(msgId, contactId) {
        const card = getDiscardImageAreaEl(msgId, contactId);
        if (!card) return null;
        const img = card.querySelector('.nai-preview, img');
        if (!img) return null;
        const raw = img.dataset && img.dataset.naiSeed;
        if (raw) {
            const n = parseInt(raw, 10);
            if (Number.isFinite(n)) return n;
        }
        const title = img.title || '';
        const m = /^(\d+)\.(?:jpg|png)/.exec(title);
        if (m) {
            const n = parseInt(m[1], 10);
            if (Number.isFinite(n)) return n;
        }
        return null;
    }

    function discardExpectedRegenSeed(msgId, state) {
        if (!state || !msgId) return null;
        const items = readDiscardRegenQueueItems(state);
        const item = items.find(i => i && i.msgId === msgId);
        if (item && typeof item.seed === 'number' && Number.isFinite(item.seed)) return item.seed;
        return null;
    }

    function discardRestoreSeedAllowed(msgId, seed) {
        if (!isDiscardMsgId(msgId)) return true;
        const state = readDiscardBridgeState();
        if (!state) return true;
        if (state.stripPortraitBusy) {
            const expected = discardExpectedRegenSeed(msgId, state);
            if (expected !== null) return seed === expected;
            return false;
        }
        if (state.stripRegenActive && discardMsgIdIsForceRegenTarget(msgId, state)) {
            const expected = discardExpectedRegenSeed(msgId, state);
            if (expected !== null) return seed === expected;
        }
        return true;
    }

    function discardCardHasValidRegenPreview(msgId, contactId, item) {
        if (!discardCardHasPreview(msgId, contactId)) return false;
        if (!item || typeof item.seed !== 'number' || !Number.isFinite(item.seed)) return true;
        const got = discardCardPreviewSeed(msgId, contactId);
        return got === item.seed;
    }

    function triggerPokerScatter(card) {
        if (!(card instanceof HTMLElement)) return;
        const angleFromUp = (Math.random() - 0.5) * 60;
        const rad = angleFromUp * Math.PI / 180;
        const dist = 190 + Math.random() * 20;
        const x = Math.sin(rad) * dist;
        const y = -Math.cos(rad) * dist;
        card.classList.add('nai-discard-poker-ready');
        card.style.setProperty('--scatter-x', `${x.toFixed(1)}px`);
        card.style.setProperty('--scatter-y', `${y.toFixed(1)}px`);
        card.style.setProperty('--scatter-r', `${(angleFromUp * 0.45).toFixed(1)}deg`);
        card.classList.add('nai-discard-poker-scatter');
        setTimeout(() => {
            card.classList.remove('nai-discard-poker-scatter');
            card.classList.add('nai-discard-poker-scatter-gone');
            card.style.transform = '';
            card.style.opacity = '';
        }, 300);
    }

    function tagFlipLayers(face) {
        if (!(face instanceof HTMLElement)) return;
        const kids = Array.from(face.children).filter(c => c instanceof HTMLElement && c.tagName !== 'BUTTON');
        if (kids[0]) kids[0].classList.add('nai-discard-flip-back');
        if (kids[1]) kids[1].classList.add('nai-discard-flip-front');
    }

    function triggerPokerFlip(wrap, face) {
        if (!(face instanceof HTMLElement) || !(wrap instanceof HTMLElement)) return;
        if (wrap.classList.contains('nai-discard-poker-flipping')) return;
        wrap.classList.add('nai-discard-poker-flipping');
        face.classList.add('nai-discard-poker-flipping');
        setTimeout(() => {
            wrap.classList.add('nai-discard-poker-face-up');
            wrap.classList.remove('nai-discard-poker-flipping');
        }, 190);
        setTimeout(() => face.classList.remove('nai-discard-poker-flipping'), 440);
    }

    function syncDiscardPokerAnimateMode() {
        const on = !!document.querySelector('[data-partid="cards-poker-table"]');
        document.documentElement.classList.toggle('nai-discard-animate-cards', on);
    }

    function isDiscardPokerCardWrap(el) {
        if (!(el instanceof HTMLElement)) return false;
        const pid = el.getAttribute('data-partid') || '';
        return pid.startsWith('discard-poker-card-') && !pid.endsWith('-back') && !pid.endsWith('-front');
    }

    function findPokerCardFace(wrap) {
        for (const child of Array.from(wrap.children)) {
            if (!(child instanceof HTMLElement)) continue;
            if (child.tagName === 'BUTTON') continue;
            return child;
        }
        return null;
    }

    function syncDiscardDurakThinking() {
        const state = readDiscardBridgeState();
        const thinkId = state && state.durakThinkingId ? String(state.durakThinkingId) : '';
        document.querySelectorAll('[data-partid^="cards-avatar-"]').forEach(node => {
            if (!(node instanceof HTMLElement)) return;
            const cid = (node.getAttribute('data-partid') || '').replace(/^cards-avatar-/, '');
            node.classList.toggle('nai-discard-durak-thinking', !!thinkId && cid === thinkId);
        });
    }

    function syncDiscardOutAvatars() {
        const state = readDiscardBridgeState();
        const outIds = state && Array.isArray(state.charactersOut) ? state.charactersOut : [];
        const outSet = new Set(outIds.map(String));
        document.querySelectorAll('[data-partid^="cards-avatar-"]').forEach(node => {
            if (!(node instanceof HTMLElement)) return;
            const cid = (node.getAttribute('data-partid') || '').replace(/^cards-avatar-/, '');
            node.classList.toggle('nai-discard-out-avatar', outSet.has(cid));
        });
        syncDiscardDurakThinking();
    }

    function isDiscardDurakCardWrap(el) {
        if (!(el instanceof HTMLElement)) return false;
        const pid = el.getAttribute('data-partid') || '';
        return pid.startsWith('discard-durak-card-') && !pid.endsWith('-back') && !pid.endsWith('-front');
    }

    function cacheDiscardCardRects(table) {
        const map = new Map();
        if (!(table instanceof HTMLElement)) return map;
        table.querySelectorAll('[data-partid="discard-durak-deck"], [data-partid^="discard-poker-card-"], [data-partid^="discard-durak-card-"]').forEach(node => {
            if (!(node instanceof HTMLElement)) return;
            const pid = node.getAttribute('data-partid') || '';
            if (pid.endsWith('-back') || pid.endsWith('-front')) return;
            map.set(pid, node.getBoundingClientRect());
        });
        return map;
    }

    function resolveDurakFlyTargetRect(table, fly, prevRects) {
        let toRect = prevRects.get(fly.toId);
        if (!toRect && table instanceof HTMLElement) {
            const el = table.querySelector('[data-partid="' + fly.toId + '"]');
            if (el instanceof HTMLElement) toRect = el.getBoundingClientRect();
        }
        return toRect;
    }

    function runDurakFlyToCard(card, pid, fly, prevRects, doneSet, readyClass) {
        if (!fly || fly.mode === 'from' || doneSet.has('to:' + pid)) return false;
        if (fly.toId !== pid) return false;
        const fromRect = prevRects.get(fly.fromId);
        const toRect = card.getBoundingClientRect();
        if (!fromRect || toRect.width <= 0) return false;
        doneSet.add('to:' + pid);
        const fx = fromRect.left + fromRect.width / 2;
        const fy = fromRect.top + fromRect.height / 2;
        const tx = toRect.left + toRect.width / 2;
        const ty = toRect.top + toRect.height / 2;
        const ready = readyClass || 'nai-discard-durak-ready';
        if (Math.abs(fx - tx) < 3 && Math.abs(fy - ty) < 3) {
            card.classList.add(ready);
            return true;
        }
        card.classList.remove(ready);
        card.style.transition = 'none';
        card.style.transform = `translate(${fx - tx}px, ${fy - ty}px)`;
        card.style.opacity = '0';
        void card.offsetWidth;
        card.style.transition = 'transform 0.42s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.42s cubic-bezier(0.22, 1, 0.36, 1)';
        requestAnimationFrame(() => {
            card.style.transform = '';
            card.style.opacity = '';
            card.classList.add(ready);
        });
        setTimeout(() => { card.style.transition = ''; }, 480);
        return true;
    }

    function runDurakFlyFromCard(card, pid, fly, prevRects, doneSet, table) {
        if (!fly || fly.mode !== 'from' || doneSet.has('from:' + pid)) return false;
        if (fly.fromId !== pid) return false;
        const fromRect = card.getBoundingClientRect();
        const toRect = resolveDurakFlyTargetRect(table, fly, prevRects);
        if (!toRect || fromRect.width <= 0) return false;
        doneSet.add('from:' + pid);
        const fx = fromRect.left + fromRect.width / 2;
        const fy = fromRect.top + fromRect.height / 2;
        const tx = toRect.left + toRect.width / 2;
        const ty = toRect.top + toRect.height / 2;
        if (Math.abs(tx - fx) < 3 && Math.abs(ty - fy) < 3) {
            card.classList.add('nai-discard-durak-ready');
            return true;
        }
        card.classList.remove('nai-discard-durak-ready');
        card.style.transition = 'none';
        card.style.transform = 'translate(0px, 0px)';
        card.style.opacity = '1';
        void card.offsetWidth;
        card.style.transition = 'transform 0.42s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.42s cubic-bezier(0.22, 1, 0.36, 1)';
        requestAnimationFrame(() => {
            card.style.transform = `translate(${tx - fx}px, ${ty - fy}px)`;
            card.style.opacity = '0';
        });
        setTimeout(() => { card.style.transition = ''; }, 480);
        return true;
    }

    function syncDiscardDurakCardAnimations() {
        const state = readDiscardBridgeState();
        const table = document.querySelector('[data-partid="cards-poker-table"]');
        if (!state || state.tableMode !== 'durak' || !(table instanceof HTMLElement)) return;

        if (!window.__naiDiscardCardPrevRects) window.__naiDiscardCardPrevRects = new Map();
        if (!window.__naiDiscardDurakFlyDone) window.__naiDiscardDurakFlyDone = new Set();
        if (!window.__naiDiscardDurakSeen) window.__naiDiscardDurakSeen = new Set();

        const flyToken = typeof state.durakFlyToken === 'number' ? state.durakFlyToken : 0;
        const playToken = typeof state.durakPlayToken === 'number' ? state.durakPlayToken : 0;
        if (window.__naiDiscardDurakFlyToken !== flyToken) {
            window.__naiDiscardDurakFlyToken = flyToken;
            window.__naiDiscardDurakFlyDone = new Set();
        }
        if (window.__naiDiscardDurakPlayToken !== playToken) {
            window.__naiDiscardDurakPlayToken = playToken;
        }

        const fly = state.durakFly && typeof state.durakFly === 'object' ? state.durakFly : null;
        const trumpPhase = state.durakTrumpRevealPhase || '';
        if (window.__naiDurakTrumpFlyToken !== flyToken) {
            window.__naiDurakTrumpFlyToken = flyToken;
            window.__naiDurakTrumpFlyAnim = false;
        }
        if (trumpPhase === 'flying' && !window.__naiDurakTrumpFlyAnim) {
            const peekSlot = table.querySelector('[data-partid="discard-durak-trump-peek-slot"]');
            const peekCard = peekSlot instanceof HTMLElement
                ? peekSlot.querySelector('[data-partid="discard-durak-card-durak-trump-peek-0"]')
                : table.querySelector('[data-partid="discard-durak-card-durak-trump-peek-0"]');
            const deckEl = table.querySelector('[data-partid="discard-durak-deck"]');
            if (peekCard instanceof HTMLElement && deckEl instanceof HTMLElement) {
                window.__naiDurakTrumpFlyAnim = true;
                const tableRect = table.getBoundingClientRect();
                const deckRect = deckEl.getBoundingClientRect();
                const pr = peekCard.getBoundingClientRect();
                const flyDist = Math.max(80, tableRect.width * 0.2);
                const startX = pr.left + pr.width / 2;
                const startY = pr.top + pr.height / 2;
                const deckCx = deckRect.left + deckRect.width / 2;
                const deckBottom = deckRect.bottom;
                peekCard.style.transition = 'none';
                peekCard.style.transform = 'translate(-50%, -50%) rotate(90deg)';
                peekCard.style.opacity = '1';
                peekCard.style.zIndex = '30';
                void peekCard.offsetWidth;
                peekCard.style.transition = 'transform 0.45s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.45s';
                const midX = -flyDist * 0.7;
                const midY = flyDist * 0.7;
                requestAnimationFrame(() => {
                    peekCard.style.transform = `translate(calc(-50% + ${midX}px), calc(-50% + ${midY}px)) rotate(135deg)`;
                });
                setTimeout(() => {
                    const endX = deckCx - startX;
                    const endY = deckBottom - startY - pr.height * 0.45;
                    peekCard.style.transition = 'transform 0.5s cubic-bezier(0.33, 1, 0.44, 1), opacity 0.5s';
                    peekCard.style.transform = `translate(calc(-50% + ${endX}px), calc(-50% + ${endY}px)) rotate(0deg)`;
                    peekCard.style.opacity = '0.2';
                }, 460);
            }
        }
        if (trumpPhase === 'peek') {
            window.__naiDurakTrumpFlyAnim = false;
        }

        const flyBatch = state.durakFlyBatch && Array.isArray(state.durakFlyBatch) ? state.durakFlyBatch : null;
        const prevRects = window.__naiDiscardCardPrevRects;
        if (flyBatch && flyBatch.length) {
            flyBatch.forEach(item => {
                if (!item || typeof item.fromId !== 'string') return;
                const card = table.querySelector('[data-partid="' + item.fromId + '"]');
                if (!(card instanceof HTMLElement) || !isDiscardDurakCardWrap(card)) return;
                runDurakFlyFromCard(card, item.fromId, item, prevRects, window.__naiDiscardDurakFlyDone, table);
            });
        }
        table.querySelectorAll('[data-partid^="discard-durak-card-"]').forEach(card => {
            if (!(card instanceof HTMLElement)) return;
            if (!isDiscardDurakCardWrap(card)) return;
            const pid = card.getAttribute('data-partid') || '';
            if ((trumpPhase === 'peek' || trumpPhase === 'flying') && (pid.includes('durak-trump-peek') || pid.includes('durak-trump-0'))) {
                card.classList.add('nai-discard-durak-ready');
                return;
            }
            card.classList.remove('nai-discard-poker-card-wrap');
            card.classList.add('nai-discard-durak-card-wrap');
            const face = findPokerCardFace(card);
            if (face) {
                face.classList.add('nai-discard-poker-face');
                tagFlipLayers(face);
                const faceUp = card.style.getPropertyValue('--discard-face-up').trim() === '1';
                card.classList.toggle('nai-discard-poker-face-up', faceUp);
            }

            const isStatic = card.style.getPropertyValue('--discard-durak-static').trim() === '1';
            card.classList.toggle('nai-discard-durak-static', isStatic);
            card.classList.toggle('nai-discard-durak-discard-pile', pid.includes('durak-discard'));
            const readyClass = 'nai-discard-durak-ready';
            const flyInvolves = !!(fly && (fly.fromId === pid || fly.toId === pid));
            if (window.__naiDiscardDurakFlyDone.has('from:' + pid)) return;
            if (card.classList.contains(readyClass) && !flyInvolves && !isStatic) return;
            const isTrumpCard = card.style.getPropertyValue('--durak-trump-card').trim() === '1';
            card.classList.toggle('nai-discard-durak-trump-card', isTrumpCard);
            const rawR = card.style.getPropertyValue('--durak-discard-r').trim().replace(/deg$/i, '');
            const rNum = parseFloat(rawR);
            if (Number.isFinite(rNum) && !isTrumpCard) {
                const clamped = Math.max(-30, Math.min(30, rNum));
                if (Math.abs(rNum - clamped) > 0.01) {
                    card.style.setProperty('--durak-discard-r', `${clamped}deg`);
                }
            }
            if (isStatic) {
                card.classList.add('nai-discard-durak-ready');
                return;
            }

            if (runDurakFlyFromCard(card, pid, fly, prevRects, window.__naiDiscardDurakFlyDone, table)) return;
            if (runDurakFlyToCard(card, pid, fly, prevRects, window.__naiDiscardDurakFlyDone)) return;
            if (flyInvolves) {
                if (window.__naiDiscardDurakFlyDone.has('from:' + pid) || window.__naiDiscardDurakFlyDone.has('to:' + pid)) {
                    card.classList.add(readyClass);
                }
                return;
            }

            window.__naiDiscardDurakSeen.add(pid);
            card.classList.add(readyClass);
        });

        if (fly) {
            table.querySelectorAll('[data-partid^="discard-poker-card-"]').forEach(card => {
                if (!(card instanceof HTMLElement)) return;
                if (!isDiscardPokerCardWrap(card)) return;
                const pid = card.getAttribute('data-partid') || '';
                if (!runDurakFlyToCard(card, pid, fly, prevRects, window.__naiDiscardDurakFlyDone, 'nai-discard-poker-ready')) return;
            });
        }

        window.__naiDiscardCardPrevRects = cacheDiscardCardRects(table);
        syncDiscardDurakThinking();
    }

    function syncDiscardPokerCardAnimations() {
        const state = readDiscardBridgeState();
        syncDiscardPokerAnimateMode();
        syncDiscardOutAvatars();
        const animateDeal = !!document.querySelector('[data-partid="cards-poker-table"]');
        const hand = state && typeof state.handNumber === 'number' ? state.handNumber : 0;
        if (window.__naiDiscardPokerHand !== hand) {
            window.__naiDiscardPokerHand = hand;
            window.__naiDiscardPokerCardSeen = new Set();
            window.__naiPokerScatterDone = new Set();
            window.__naiDiscardPokerCardPrev = new Map();
        }
        const scatterToken = state && typeof state.pokerScatterToken === 'number' ? state.pokerScatterToken : 0;
        const scatterIds = state && Array.isArray(state.pokerScatterIds) ? state.pokerScatterIds : [];
        const holeCardsHidden = !!(state && state.holeCardsHidden);
        const scatterActive = scatterIds.length > 0;
        const pokerDealing = !!(state && state.pokerDealing);
        const cardsRevealed = !!(state && state.cardsRevealed);
        if (cardsRevealed !== window.__naiDiscardCardsRevealed) {
            window.__naiDiscardCardsRevealed = cardsRevealed;
        }
        if (scatterToken !== window.__naiPokerScatterToken) {
            window.__naiPokerScatterToken = scatterToken;
            window.__naiPokerScatterDone = new Set();
        }
        const table = document.querySelector('[data-partid="cards-poker-table"]');
        if (!table) return;
        const tableRect = table.getBoundingClientRect();
        const centerX = tableRect.left + tableRect.width / 2;
        const centerY = tableRect.top + tableRect.height / 2;
        const durakMode = !!(state && state.tableMode === 'durak');
        const durakFly = durakMode && state.durakFly && typeof state.durakFly === 'object' ? state.durakFly : null;
        const cards = table.querySelectorAll('[data-partid^="discard-poker-card-"]');
        cards.forEach(card => {
            if (!(card instanceof HTMLElement)) return;
            const pid = card.getAttribute('data-partid') || '';
            if (isDiscardDurakCardWrap(card)) {
                card.classList.remove('nai-discard-poker-card-wrap');
                return;
            }
            if (!isDiscardPokerCardWrap(card)) {
                card.classList.remove('nai-discard-poker-card-wrap');
                return;
            }
            card.classList.add('nai-discard-poker-card-wrap');
            const face = findPokerCardFace(card);
            if (face) {
                face.classList.add('nai-discard-poker-face');
                tagFlipLayers(face);
                const selected = card.style.getPropertyValue('--discard-selected').trim() === '1';
                const highlighted = card.style.getPropertyValue('--discard-highlight').trim() === '1';
                const faceUp = card.style.getPropertyValue('--discard-face-up').trim() === '1';
                card.classList.toggle('nai-discard-poker-selected', selected);
                card.classList.toggle('nai-discard-poker-highlight', highlighted);
                if (!window.__naiDiscardPokerCardPrev.has(pid)) {
                    window.__naiDiscardPokerCardPrev.set(pid, faceUp);
                    card.classList.toggle('nai-discard-poker-face-up', faceUp);
                } else {
                    const prevFaceUp = window.__naiDiscardPokerCardPrev.get(pid);
                    if (prevFaceUp === false && faceUp) {
                        triggerPokerFlip(card, face);
                    } else {
                        card.classList.toggle('nai-discard-poker-face-up', faceUp);
                    }
                    if (prevFaceUp !== faceUp) window.__naiDiscardPokerCardPrev.set(pid, faceUp);
                }
            }
            if (durakMode) {
                if (!(durakFly && durakFly.toId === pid)) {
                    window.__naiDiscardPokerCardSeen.add(pid);
                    card.classList.add('nai-discard-poker-ready');
                }
                return;
            }
            if (holeCardsHidden && !scatterActive) {
                if (!card.classList.contains('nai-discard-poker-scatter') && !card.classList.contains('nai-discard-poker-scatter-gone')) {
                    card.classList.add('nai-discard-poker-scatter-gone');
                }
                card.classList.add('nai-discard-poker-ready');
                return;
            }
            const isScattering = scatterActive && scatterIds.includes(pid) && !window.__naiPokerScatterDone.has(pid);
            if (scatterActive) {
                if (isScattering) {
                    window.__naiPokerScatterDone.add(pid);
                    card.classList.remove('nai-discard-poker-selected');
                    card.classList.remove('nai-discard-poker-highlight');
                    requestAnimationFrame(() => triggerPokerScatter(card));
                }
            } else {
                card.classList.remove('nai-discard-poker-scatter');
                card.classList.remove('nai-discard-poker-scatter-gone');
                card.style.removeProperty('--scatter-x');
                card.style.removeProperty('--scatter-y');
                card.style.removeProperty('--scatter-r');
            }
            if (scatterIds.length > 0) {
                card.classList.add('nai-discard-poker-ready');
            } else if (!animateDeal || pokerDealing) {
                window.__naiDiscardPokerCardSeen.add(pid);
                card.classList.add('nai-discard-poker-ready');
            } else if (window.__naiDiscardPokerCardSeen.has(pid)) {
                card.classList.add('nai-discard-poker-ready');
            } else {
                window.__naiDiscardPokerCardSeen.add(pid);
                const cardRect = card.getBoundingClientRect();
                const dx = centerX - (cardRect.left + cardRect.width / 2);
                const dy = centerY - (cardRect.top + cardRect.height / 2);
                card.classList.remove('nai-discard-poker-ready');
                card.style.transition = 'none';
                card.style.transform = `translate(${dx}px, ${dy}px)`;
                card.style.opacity = '0';
                void card.offsetWidth;
                card.style.transition = 'transform 0.42s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.42s cubic-bezier(0.22, 1, 0.36, 1)';
                requestAnimationFrame(() => {
                    card.style.transform = '';
                    card.style.opacity = '';
                    card.classList.add('nai-discard-poker-ready');
                });
                setTimeout(() => { card.style.transition = ''; }, 480);
            }
        });
    }

    function readDiscardImageQueueItems() {
        const qNode = document.querySelector('[data-partid="discard-image-queue"]');
        try {
            const items = JSON.parse(readHiddenNodeText(qNode) || '[]');
            return Array.isArray(items) ? items : [];
        } catch { return []; }
    }

    function readDiscardRegenQueueItems(state) {
        if (state && state.stripRegenActive && Array.isArray(state.regenQueue) && state.regenQueue.length) {
            return state.regenQueue;
        }
        return readDiscardImageQueueItems();
    }

    function discardMsgIdIsForceRegenTarget(msgId, state) {
        if (!msgId || !state || !state.stripRegenActive) return false;
        return readDiscardRegenQueueItems(state).some(item => item && item.forceRegen && item.msgId === msgId);
    }

    function discardRegenQueueSig(items, regenToken) {
        if (!Array.isArray(items) || !items.length) return '';
        const body = items
            .filter(item => item && item.forceRegen && item.msgId)
            .map(item => `${item.msgId}:${item.seed ?? ''}`)
            .sort()
            .join('|');
        const token = typeof regenToken === 'number' ? regenToken : 0;
        return body ? `${token}|${body}` : '';
    }

    function syncDiscardRegenToken(state) {
        const token = state && typeof state.stripRegenToken === 'number' ? state.stripRegenToken : 0;
        if (window.__naiDiscardStripRegenToken === token) return false;
        window.__naiDiscardStripRegenToken = token;
        window.__naiDiscardProcessedRegenHash = '';
        window.__naiDiscardQueueHash = '';
        window.__naiDiscardRegenGenDoneSig = '';
        window.__naiDiscardRegenKickSig = '';
        window.__naiDiscardRegenClearedSig = '';
        window.__naiDiscardRegenRetryAfter = 0;
        window.__naiDiscardRegenInflightSig = '';
        const qItems = readDiscardRegenQueueItems(state);
        for (const item of qItems) {
            if (!item || !item.forceRegen || !item.msgId) continue;
            discardDoneIds.delete(item.msgId);
            discardEnqueuedIds.delete(item.msgId);
        }
        return true;
    }

    function discardQueueShouldProcess(state) {
        if (!state || !state.strip || !state.enableImages) return false;
        if (state.stripRegenHold) return false;
        if (state.stripBootstrap === 'images') return true;
        if (state.stripRegenActive) return true;
        return readDiscardRegenQueueItems(state).length > 0;
    }

    function syncDiscardInProgressUi() {
        for (const msgId of inProgress) {
            if (!isDiscardMsgId(msgId)) continue;
            const card = getImageCardEl(msgId);
            if (!card) continue;
            card.dataset.naiGenLocked = '1';
            hideOverlay(msgId);
            if (!card.querySelector('.nai-spinner')) showSpinner(null, msgId);
        }
    }

    function readDiscardMetaFromDom(msgId) {
        const metaNode = document.querySelector(`[data-partid="nai-meta-${msgId}"]`);
        if (!metaNode) return null;
        try {
            const meta = JSON.parse(readHiddenNodeText(metaNode) || '{}');
            return meta && meta.msgId ? meta : null;
        } catch { return null; }
    }

    async function tryStartDiscardRegenGenerate(job, regenSig) {
        const msgId = job && job.msgId;
        if (!msgId) return 'invalid';
        if (inProgress.has(msgId)) return 'running';
        if (regenSig && window.__naiDiscardRegenInflightSig === regenSig) return 'running';
        if (!job.prompt || typeof job.seed !== 'number' || !Number.isFinite(job.seed)) return 'invalid';
        if (!getToken()) return 'no_token';
        if (_anyGenInProgress || window.__naiAnyGenInProgress || inProgress.size > 0) return 'locked';
        if (regenSig) window.__naiDiscardRegenInflightSig = regenSig;
        try {
            await generate(job);
            if (discardDoneIds.has(msgId)) return 'done';
            return 'failed';
        } catch (err) {
            return 'failed';
        }
    }

    async function discardKickStripRegenGeneration() {
        const state = readDiscardBridgeState();
        if (!state || !state.strip || !state.enableImages || !state.stripRegenActive) return false;

        syncDiscardRegenToken(state);

        const kickNode = document.querySelector('[data-partid="discard-regen-kick-signal"]');
        const kickToken = kickNode ? readHiddenNodeText(kickNode).trim() : '';
        if (kickToken && window.__naiDiscardRegenKickTokenSeen !== kickToken) {
            window.__naiDiscardRegenKickTokenSeen = kickToken;
            window.__naiDiscardRegenKickSig = '';
            window.__naiDiscardProcessedRegenHash = '';
            window.__naiDiscardRegenGenDoneSig = '';
            window.__naiDiscardRegenClearedSig = '';
            window.__naiDiscardRegenRetryAfter = 0;
            window.__naiDiscardRegenInflightSig = '';
        }

        if (Date.now() < (window.__naiDiscardRegenRetryAfter || 0)) return false;

        const items = readDiscardRegenQueueItems(state).filter(item => item && item.forceRegen && item.msgId);
        if (!items.length) return false;

        const regenSig = discardRegenQueueSig(items, state.stripRegenToken);
        if (!regenSig) return false;
        if (window.__naiDiscardRegenGenDoneSig === regenSig) {
            trySignalDiscardRegenComplete();
            return false;
        }
        if (window.__naiDiscardProcessedRegenHash === regenSig) return false;
        if (window.__naiDiscardRegenInflightSig === regenSig) {
            if (items.some(item => inProgress.has(item.msgId))) return true;
            const waitingItem = items.find(item => item && item.msgId);
            if (waitingItem && discardDoneIds.has(waitingItem.msgId)) {
                window.__naiDiscardRegenGenDoneSig = regenSig;
                trySignalDiscardRegenComplete();
            }
            return false;
        }

        for (const item of items) {
            const msgId = item.msgId;
            const contactId = item.discardContactId || parseDiscardContactId(msgId, item);
            if (inProgress.has(msgId)) return true;
            if (discardDoneIds.has(msgId) && discardCardHasValidRegenPreview(msgId, contactId, item)) {
                window.__naiDiscardRegenGenDoneSig = regenSig;
                trySignalDiscardRegenComplete();
                return false;
            }
            if (discardCardHasValidRegenPreview(msgId, contactId, item)) {
                discardDoneIds.add(msgId);
                window.__naiDiscardRegenClearedSig = regenSig;
                window.__naiDiscardRegenGenDoneSig = regenSig;
                trySignalDiscardRegenComplete();
                return false;
            }
            if (discardDoneIds.has(msgId)) discardDoneIds.delete(msgId);

            let meta = readDiscardMetaFromDom(msgId) || item;
            meta = { ...meta, forceRegen: true, discardCard: true, discardContactId: meta.discardContactId || contactId };
            const job = buildDiscardJobFromMeta(meta);
            if (!job) {
                console.warn('[NAI Bridge] Discard regen: invalid job meta for', msgId);
                return false;
            }

            if (window.__naiDiscardRegenClearedSig !== regenSig) {
                discardDoneIds.delete(msgId);
                discardEnqueuedIds.delete(msgId);
                await clearDiscardPreviewForRegen(msgId, contactId);
                await awaitSessionDelete(msgId);
                window.__naiDiscardRegenClearedSig = regenSig;
                window.__naiDiscardRegenKickSig = regenSig;
            }

            for (let attempt = 0; attempt < 1; attempt++) {
                if (inProgress.has(msgId)) return true;
                if (discardDoneIds.has(msgId) && discardCardHasValidRegenPreview(msgId, contactId, item)) {
                    window.__naiDiscardRegenGenDoneSig = regenSig;
                    trySignalDiscardRegenComplete();
                    return false;
                }
                const status = await tryStartDiscardRegenGenerate(job, regenSig);
                if (status === 'done') {
                    window.__naiDiscardRegenKickSig = regenSig;
                    window.__naiDiscardRegenGenDoneSig = regenSig;
                    trySignalDiscardRegenComplete();
                    return false;
                }
                if (status === 'running' || status === 'locked') {
                    window.__naiDiscardRegenKickSig = regenSig;
                    return true;
                }
                if (status === 'failed') {
                    window.__naiDiscardRegenKickSig = '';
                    window.__naiDiscardRegenRetryAfter = Date.now() + 4500;
                    window.__naiDiscardRegenInflightSig = '';
                    return false;
                }
                if (status === 'invalid' || status === 'no_token') return false;
            }

            window.__naiDiscardRegenKickSig = '';
            if (Date.now() >= (window.__naiDiscardRegenRetryAfter || 0)) {
                window.__naiDiscardRegenInflightSig = '';
            }
            setTimeout(() => scheduleScan(), 800);
            return false;
        }
        return false;
    }

    function trySignalDiscardRegenComplete() {
        const state = readDiscardBridgeState();
        if (!state || state.stripBootstrap === 'images') return;
        const qItems = readDiscardRegenQueueItems(state);
        if (!qItems.length) return;
        if (!qItems.every(item => item && item.forceRegen)) return;
        const regenSig = discardRegenQueueSig(qItems, state && state.stripRegenToken);
        if (!regenSig || window.__naiDiscardRegenGenDoneSig !== regenSig) return;
        const allDone = qItems.every(item => {
            const mid = item && item.msgId;
            if (!mid) return true;
            if (inProgress.has(mid) || isDiscardJobQueued(mid)) return false;
            if (discardDoneIds.has(mid)) return true;
            return discardCardHasValidRegenPreview(mid, item.discardContactId, item);
        });
        if (!allDone || inProgress.size > 0 || discardQueue.length > 0) return;
        const signal = document.querySelector('[data-partid="discard-regen-complete-signal"]');
        if (!signal) {
            console.warn('[NAI Bridge] discard-regen-complete-signal node missing');
            return;
        }
        window.__naiDiscardProcessedRegenHash = regenSig;
        window.__naiDiscardRegenInflightSig = '';
        signal.click();
        window.__naiDiscardQueueHash = '';
        window.__naiDiscardRegenGenDoneSig = '';
        window.__naiDiscardRegenKickSig = '';
        discardEnqueuedIds.clear();
    }

    function trySignalDiscardQueueComplete() {
        if (window.__naiDiscardCompleteSignaled) return;
        const state = readDiscardBridgeState();
        if (!state || state.stripBootstrap !== 'images') return;
        const qNode = document.querySelector('[data-partid="discard-image-queue"]');
        let qItems = [];
        try { qItems = JSON.parse(readHiddenNodeText(qNode) || '[]'); } catch { return; }
        if (!Array.isArray(qItems) || qItems.length === 0) return;
        const allDone = qItems.every(item => {
            const mid = item && item.msgId;
            if (!mid) return true;
            return discardDoneIds.has(mid) || discardCardHasPreview(mid, item.discardContactId);
        });
        if (!allDone || inProgress.size > 0 || discardQueue.length > 0) return;
        window.__naiDiscardCompleteSignaled = true;
        const signal = document.querySelector('[data-partid="discard-images-complete-signal"]');
        if (signal) signal.click();
    }

    function isDiscardJobQueued(msgId) {
        return discardQueue.some(j => j && j.msgId === msgId);
    }

    function buildDiscardJobFromMeta(meta) {
        if (!meta || !meta.msgId) return null;
        const prompt = meta.prompt || '';
        const seed = meta.seed;
        if (!prompt || typeof seed !== 'number' || !Number.isFinite(seed)) return null;
        return {
            msgId: meta.msgId,
            prompt,
            negative: meta.negative || '',
            seed,
            width: meta.width || 640,
            height: meta.height || 1600,
            charCaptions: Array.isArray(meta.charCaptions) ? meta.charCaptions : [],
            discardCard: true,
            discardContactId: meta.discardContactId || parseDiscardContactId(meta.msgId, meta),
            // 8.4.17: kept, so strip-poker cards use the chosen model and references.
            ...(meta.model ? { model: meta.model } : {}),
            ...(meta.preciseReference ? { preciseReference: meta.preciseReference } : {}),
            ...(meta.noReferences ? { noReferences: true } : {}),
            ...(meta.genSettings ? { genSettings: meta.genSettings } : {}),
            ...(Array.isArray(meta.discardPairIds) ? { discardPairIds: meta.discardPairIds } : {})
        };
    }

    async function enqueueDiscardFromQueue() {
        const state = readDiscardBridgeState();
        resetDiscardImageSession(state);
        if (!discardQueueShouldProcess(state)) return;
        if (state.stripRegenActive) return;

        const tokenChanged = syncDiscardRegenToken(state);
        syncDiscardDealButton();
        syncDiscardCardsOverlay();
        syncDiscardImageZone();

        const items = readDiscardRegenQueueItems(state);
        if (!Array.isArray(items) || !items.length) return;
        const queueText = JSON.stringify(items);

        const allForceRegen = items.length > 0 && items.every(item => item && item.forceRegen);
        const regenSig = allForceRegen ? discardRegenQueueSig(items, state && state.stripRegenToken) : '';
        if (allForceRegen && regenSig && window.__naiDiscardProcessedRegenHash === regenSig && !tokenChanged) return;

        if (queueText !== window.__naiDiscardQueueHash || tokenChanged) {
            window.__naiDiscardQueueHash = queueText;
            window.__naiDiscardCompleteSignaled = false;
            if (allForceRegen) {
                const prevSig = window.__naiDiscardRegenSig || '';
                if (regenSig !== prevSig || tokenChanged) {
                    window.__naiDiscardRegenSig = regenSig;
                    window.__naiDiscardProcessedRegenHash = '';
                    window.__naiDiscardRegenGenDoneSig = '';
                    for (const item of items) {
                        const mid = item && item.msgId;
                        if (mid && !inProgress.has(mid)) discardDoneIds.delete(mid);
                    }
                }
            }
        }
        if (allForceRegen && regenSig && window.__naiDiscardProcessedRegenHash === regenSig && !tokenChanged) return;

        for (const item of items) {
            const msgId = item && item.msgId;
            if (!msgId || isDiscardJobQueued(msgId)) continue;

            const forceRegen = !!(item && item.forceRegen);
            const contactId = item && item.discardContactId;

            if (forceRegen && inProgress.has(msgId)) continue;

            if (forceRegen) {
                discardEnqueuedIds.delete(msgId);
                discardDoneIds.delete(msgId);
                clearPreview(msgId);
                await awaitSessionDelete(msgId);
            } else {
                if (discardEnqueuedIds.has(msgId)) continue;
                if (discardCardHasPreview(msgId, contactId)) {
                    discardDoneIds.add(msgId);
                    continue;
                }
                if (discardDoneIds.has(msgId)) continue;
                discardDoneIds.delete(msgId);
            }

            const job = buildDiscardJobFromMeta(item);
            if (!job) continue;
            discardEnqueuedIds.add(msgId);
            discardQueue.push(job);
            if (allForceRegen && regenSig) window.__naiDiscardRegenSig = regenSig;
        }
        trySignalDiscardQueueComplete();
        trySignalDiscardRegenComplete();
    }

    async function processDiscardQueue() {
        if (window.__naiDiscardQueueRunning) return;
        window.__naiDiscardQueueRunning = true;
        syncDiscardDealButton();
        syncDiscardCardsOverlay();
        try {
            while (discardQueue.length > 0) {
                const job = discardQueue.shift();
                if (!job || !job.msgId) continue;

                const state = readDiscardBridgeState();
                if (!discardQueueShouldProcess(state)) {
                    discardEnqueuedIds.delete(job.msgId);
                    continue;
                }

                if (window.__naiDiscardHadPriorGen) {
                    await sleep(discardRandomInterGenDelayMs());
                }
                window.__naiDiscardHadPriorGen = true;

                let cardWait = 0;
                while (!getDiscardImageAreaEl(job.msgId, job.discardContactId) && cardWait < 40) {
                    await sleep(60);
                    cardWait += 1;
                }

                try {
                    await generate(job);
                } catch (err) {
                    console.error('[NAI Bridge] Discard image generation failed:', err);
                }
                discardEnqueuedIds.delete(job.msgId);
            }

            trySignalDiscardQueueComplete();
            trySignalDiscardRegenComplete();
        } finally {
            window.__naiDiscardQueueRunning = false;
            syncDiscardDealButton();
            syncDiscardCardsOverlay();
        }
    }

    function discardTitleDesktopPointer() {
        try { return window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch { return false; }
    }

    function stopDiscardTitleChipParallax() {
        window.__naiDiscardChipParallaxActive = false;
        if (window.__naiDiscardChipParallaxRaf) {
            cancelAnimationFrame(window.__naiDiscardChipParallaxRaf);
            window.__naiDiscardChipParallaxRaf = 0;
        }
        document.querySelectorAll('[data-partid^="discard-wager-chip-"]:not([data-partid="discard-wager-chip-row"])').forEach(chip => {
            if (chip instanceof HTMLElement) chip.style.transform = '';
        });
        window.__naiDiscardChipParallaxTarget = 0;
        window.__naiDiscardChipParallaxCurrent = 0;
    }

    function syncDiscardTitleChipParallax() {
        const onTitle = !!document.querySelector('[data-partid="discard-title-screen"]');
        const row = document.querySelector('[data-partid="discard-wager-chip-row"]');
        if (!onTitle || !row || !discardTitleDesktopPointer()) {
            stopDiscardTitleChipParallax();
            return;
        }
        window.__naiDiscardChipParallaxActive = true;
        if (typeof window.__naiDiscardChipParallaxTarget !== 'number') window.__naiDiscardChipParallaxTarget = 0;
        if (typeof window.__naiDiscardChipParallaxCurrent !== 'number') window.__naiDiscardChipParallaxCurrent = 0;

        if (!window.__naiDiscardChipParallaxMoveBound) {
            window.__naiDiscardChipParallaxMoveBound = true;
            document.addEventListener('mousemove', (e) => {
                if (!window.__naiDiscardChipParallaxActive) return;
                const rowEl = document.querySelector('[data-partid="discard-wager-chip-row"]');
                if (!rowEl) return;
                const r = rowEl.getBoundingClientRect();
                const padY = 80;
                if (e.clientX < r.left - 120 || e.clientX > r.right + 120 || e.clientY < r.top - padY || e.clientY > r.bottom + padY) {
                    window.__naiDiscardChipParallaxTarget = 0;
                    return;
                }
                const cx = r.left + r.width / 2;
                const norm = Math.max(-1, Math.min(1, (e.clientX - cx) / Math.max(r.width * 0.5, 1)));
                window.__naiDiscardChipParallaxTarget = norm * 20;
            }, { passive: true });
        }

        if (window.__naiDiscardChipParallaxRaf) return;

        const tick = () => {
            window.__naiDiscardChipParallaxRaf = requestAnimationFrame(tick);
            if (!window.__naiDiscardChipParallaxActive) {
                stopDiscardTitleChipParallax();
                return;
            }
            const rowEl = document.querySelector('[data-partid="discard-wager-chip-row"]');
            if (!rowEl) return;
            const cur = window.__naiDiscardChipParallaxCurrent;
            const tgt = window.__naiDiscardChipParallaxTarget;
            const next = cur + (tgt - cur) * 0.14;
            window.__naiDiscardChipParallaxCurrent = Math.abs(tgt - next) < 0.05 && Math.abs(tgt) < 0.05 ? 0 : next;
            const chips = rowEl.querySelectorAll('[data-partid^="discard-wager-chip-"]:not([data-partid="discard-wager-chip-row"])');
            chips.forEach((chip) => {
                if (!(chip instanceof HTMLElement)) return;
                chip.style.transform = `rotateY(${window.__naiDiscardChipParallaxCurrent}deg)`;
            });
        };
        window.__naiDiscardChipParallaxRaf = requestAnimationFrame(tick);
    }

    function syncDiscardTitleScreen() {
        const onTitle = !!document.querySelector('[data-partid="discard-title-screen"]');
        document.documentElement.classList.toggle('nai-discard-title-active', onTitle);
        if (!onTitle) {
            stopDiscardTitleChipParallax();
            return;
        }
        syncDiscardTitleChipParallax();
    }

    async function scanDiscardImages() {
        syncDiscardTitleScreen();
        const state = readDiscardBridgeState();
        resetDiscardImageSession(state);
        syncDiscardDealButton();
        syncDiscardCardsOverlay();
        syncDiscardImageZone();
        syncDiscardPokerCardAnimations();
        syncDiscardDurakCardAnimations();
        syncDiscardInProgressUi();
        applyDiscardTableTypingIndicator();
        if (!state || !state.strip || !state.enableImages) return;

        if (state.stripRegenActive) {
            await discardKickStripRegenGeneration();
            trySignalDiscardRegenComplete();
        } else if (state.stripBootstrap === 'images' || readDiscardRegenQueueItems(state).length > 0) {
            if (discardQueueShouldProcess(state)) {
                await enqueueDiscardFromQueue();
                const qItems = readDiscardRegenQueueItems(state);
                const hasForceRegen = qItems.some(item => item && item.forceRegen);
                if (hasForceRegen) {
                    await processDiscardQueue();
                } else {
                    void processDiscardQueue();
                }
                trySignalDiscardRegenComplete();
            }
        } else {
            window.__naiDiscardHadPriorGen = false;
            window.__naiDiscardCompleteSignaled = false;
            if (state.stripBootstrap !== 'ready') {
                window.__naiDiscardQueueHash = '';
            }
        }
    }

    async function enqueueBloomrFromDom() {
        const markers = Array.from(document.querySelectorAll('[data-partid^="bloomr_image_status_"]'));
        markers.forEach(marker => {
            const pid = getPartId(marker);
            const imageId = pid.replace('bloomr_image_status_', '');
            if (!imageId) return;
            if ((marker.getAttribute('data-bloomr-ready') || '') === '1') return;
            if ((marker.getAttribute('data-bloomr-queued') || '') === '1') return;
            if (isBloomrJobQueued(imageId)) return;
            if (bloomrIsFailed(imageId, marker)) return;

            const metaNode = document.querySelector(`[data-partid="bloomr_image_meta_${imageId}"]`);
            let meta = null;
            if (metaNode) {
                try { meta = JSON.parse(readHiddenNodeText(metaNode) || '{}'); } catch { meta = null; }
            }
            const job = buildBloomrJobFromMeta(imageId, meta);
            if (!job) {
                toast('Bloomr: image metadata missing for ' + imageId.slice(0, 8) + '…', '#7f1d1d', 5000);
                return;
            }
            marker.setAttribute('data-bloomr-queued', '1');
            bloomrEnqueuedIds.add(imageId);
            bloomrQueue.push(job);
        });
        await enqueueBloomrPendingFromStorage();
        syncBloomrFinishButton();
        processBloomrQueue();
        scanBloomrBrowseView();
    }

    // ── Bloomr BROWSE screen image injection ─────────────────────────────────
    // Detects bloomr_browse_view_data_{lorebookId} nodes and either injects
    // a cached IDB image or enqueues generation.
    function injectBloomrBrowseImage(imageId, jpegBase64) {
        const dataNodes = Array.from(document.querySelectorAll('[data-partid^="bloomr_browse_view_data_"]'));
        dataNodes.forEach(dataNode => {
            const pid = getPartId(dataNode);
            const lorebookId = pid.replace('bloomr_browse_view_data_', '');
            let meta;
            try { meta = JSON.parse(readHiddenNodeText(dataNode) || '{}'); } catch { return; }
            if (!meta.imageId || meta.imageId !== imageId) return;
            const container = document.querySelector(`[data-partid="bloomr_browse_view_img_${lorebookId}"]`);
            if (!container) return;
            let existing = container.querySelector('img.bloomr-browse-img');
            if (existing && existing.dataset.replacingWith === imageId) {
                // Old image is still visible — crossfade: load new image on top, then remove old
                const newImg = document.createElement('img');
                newImg.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;display:block;z-index:2;border-radius:0;image-rendering:auto;-ms-interpolation-mode:bicubic;opacity:0;transition:opacity 640ms ease;';
                container.appendChild(newImg);
                const oldImg = existing;
                newImg.onload = () => {
                    newImg.style.opacity = '1';
                    setTimeout(() => {
                        if (oldImg.parentElement) oldImg.remove();
                        newImg.className = 'bloomr-browse-img';
                        newImg.dataset.imageId = imageId;
                        newImg.style.zIndex = '1';
                        const spinner = container.querySelector('.bloomr-browse-spinner');
                        if (spinner) spinner.remove();
                        const avatar = Array.from(container.querySelectorAll('img')).find(el => el !== newImg && el !== oldImg);
                        if (avatar) { avatar.style.transition = 'opacity 660ms ease 200ms'; avatar.style.opacity = '0'; }
                    }, 700);
                };
                newImg.src = previewSrc(jpegBase64);
                return;
            }
            if (!existing) {
                const img = document.createElement('img');
                img.className = 'bloomr-browse-img';
                img.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;display:block;z-index:1;border-radius:0;image-rendering:auto;-ms-interpolation-mode:bicubic;opacity:0;transition:opacity 640ms ease;';
                container.style.position = 'relative';
                container.appendChild(img);
                existing = img;
            }
            existing.dataset.imageId = imageId;
            existing.style.opacity = '0';
            // Force style flush so cached image swaps still animate reliably.
            void existing.offsetWidth;
            existing.onload = () => {
                existing.style.opacity = '1';
                const spinner = container.querySelector('.bloomr-browse-spinner');
                if (spinner) spinner.remove();
                const avatar = Array.from(container.querySelectorAll('img')).find(el => !el.classList.contains('bloomr-browse-img'));
                if (avatar) {
                    avatar.style.transition = 'opacity 660ms ease 200ms';
                    avatar.style.opacity = '0';
                }
            };
            existing.src = previewSrc(jpegBase64);
        });
    }

    function clearBloomrAmbientHeartTimer() {
        if (bloomrAmbientHearts.timerId) {
            clearTimeout(bloomrAmbientHearts.timerId);
            bloomrAmbientHearts.timerId = null;
        }
    }

    function emitBloomrAmbientHeart(container) {
        if (!(container instanceof HTMLElement)) return;
        const badgeBtn = Array.from(container.querySelectorAll('button')).find(btn => {
            const txt = (btn.textContent || '').trim();
            return btn.disabled && (/^\d+$/.test(txt) || txt === '?');
        });
        const heart = document.createElement('div');
        heart.textContent = '♡';
        heart.style.cssText = 'position:absolute;left:18px;bottom:18px;color:white;font-size:32px;line-height:1;pointer-events:none;z-index:9;opacity:1;text-shadow:0 2px 8px rgba(0,0,0,0.35);';
        if (badgeBtn instanceof HTMLElement) {
            const containerRect = container.getBoundingClientRect();
            const badgeRect = badgeBtn.getBoundingClientRect();
            heart.style.left = `${Math.max(0, badgeRect.left - containerRect.left + Math.round((badgeRect.width - 32) / 2) + (Math.random() * 16 - 8))}px`;
            heart.style.bottom = `${Math.max(8, containerRect.bottom - badgeRect.bottom + badgeRect.height - 10)}px`;
        }
        heart.__naiFx = true; container.appendChild(heart);
        heart.style.animation = 'nai-bloomr-view-heart-float 2s ease-out forwards';
        setTimeout(() => { if (heart.parentElement) heart.remove(); }, 2100);
    }

    function scheduleBloomrAmbientHeart(lorebookId, delayMs) {
        clearBloomrAmbientHeartTimer();
        bloomrAmbientHearts.timerId = setTimeout(() => {
            const container = document.querySelector(`[data-partid="bloomr_browse_view_img_${lorebookId}"]`);
            if (!(container instanceof HTMLElement)) {
                bloomrAmbientHearts.lorebookId = '';
                bloomrAmbientHearts.startedAt = 0;
                bloomrAmbientHearts.timerId = null;
                return;
            }
            emitBloomrAmbientHeart(container);
            scheduleBloomrAmbientHeart(lorebookId, 1000 + Math.floor(Math.random() * 11000));
        }, delayMs);
    }

    function manageBloomrAmbientHearts() {
        const container = document.querySelector('[data-partid^="bloomr_browse_view_img_"]');
        if (!(container instanceof HTMLElement)) {
            bloomrAmbientHearts.lorebookId = '';
            bloomrAmbientHearts.startedAt = 0;
            clearBloomrAmbientHeartTimer();
            return;
        }
        const pid = getPartId(container);
        const lorebookId = pid.replace('bloomr_browse_view_img_', '');
        if (!lorebookId) {
            clearBloomrAmbientHeartTimer();
            return;
        }
        if (bloomrAmbientHearts.lorebookId !== lorebookId) {
            bloomrAmbientHearts.lorebookId = lorebookId;
            bloomrAmbientHearts.startedAt = Date.now();
            scheduleBloomrAmbientHeart(lorebookId, 20000);
            return;
        }
        if (!bloomrAmbientHearts.timerId) {
            const elapsed = Date.now() - (bloomrAmbientHearts.startedAt || Date.now());
            scheduleBloomrAmbientHeart(lorebookId, Math.max(0, 20000 - elapsed));
        }
    }

    function showBloomrBrowseSpinner(container) {
        if (!container) return;
        let sp = container.querySelector('.bloomr-browse-spinner');
        if (!sp) {
            sp = document.createElement('div');
            sp.className = 'bloomr-browse-spinner';
            sp.style.cssText = 'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:104px;height:104px;z-index:8;pointer-events:none;';
            sp.innerHTML = '<svg width="104" height="104" viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg"><style>.bs{transform-origin:48px 48px;animation:bloomr-spin 1s linear infinite;}.bs circle{fill:none;stroke:rgb(255,228,240);stroke-width:8;stroke-dasharray:128;stroke-dashoffset:36;stroke-linecap:round;}@keyframes bloomr-spin{to{transform:rotate(360deg)}}</style><g class="bs"><circle cx="48" cy="48" r="34"/></g></svg>';
            container.style.position = 'relative';
            container.appendChild(sp);
        }
    }

    async function scanBloomrBrowseView() {
        manageBloomrAmbientHearts();
        const dataNodes = Array.from(document.querySelectorAll('[data-partid^="bloomr_browse_view_data_"]'));
        for (const dataNode of dataNodes) {
            const pid = getPartId(dataNode);
            const lorebookId = pid.replace('bloomr_browse_view_data_', '');
            let meta;
            try { meta = JSON.parse(readHiddenNodeText(dataNode) || '{}'); } catch { continue; }
            const imageId = meta.imageId;
            if (!imageId) continue;

            const container = document.querySelector(`[data-partid="bloomr_browse_view_img_${lorebookId}"]`);
            if (container) {
                // 8.4.17: Prev/Next reuses the same box for another person. Drop the
                // last person's photo and show the placeholder again.
                if (container.dataset.bloomrLorebookId && container.dataset.bloomrLorebookId !== lorebookId) {
                    container.querySelectorAll('img.bloomr-browse-img').forEach(n => n.remove());
                    container.querySelectorAll('img').forEach(n => { n.style.opacity = '1'; });
                }
                container.dataset.bloomrLorebookId = lorebookId;
                const existingImg = container.querySelector('img.bloomr-browse-img');
                if (existingImg) {
                    const shownImageId = existingImg.dataset.imageId || '';
                    if (shownImageId === imageId) continue;
                    // Keep old image visible until new one loads — mark as being replaced
                    if (existingImg.dataset.replacingWith === imageId) continue;
                    existingImg.dataset.replacingWith = imageId;
                }
            }

            // Try IDB cache first
            let cached = null;
            try { cached = await sessionLoad(imageId); } catch {}
            if (cached) {
                if (container) injectBloomrBrowseImage(imageId, cached.jpegBase64);
                continue;
            }

            const prompt = meta.prompt || '';
            const seed = meta.seed;
            const hasSeed = seed !== undefined && seed !== null && String(seed).trim() !== '';
            if (!prompt || !hasSeed) continue;

            const inQueue = isBloomrJobQueued(imageId);
            const flaggedQueued = (dataNode.getAttribute('data-browse-queued') || '') === '1';
            if (container && (inQueue || flaggedQueued || bloomrEnqueuedIds.has(imageId))) {
                showBloomrBrowseSpinner(container);
            }

            if (!inQueue && !bloomrEnqueuedIds.has(imageId)) {
                const job = buildBloomrJobFromMeta(imageId, meta);
                if (!job) {
                    toast('Bloomr browse: incomplete image metadata', '#7f1d1d', 5000);
                    dataNode.setAttribute('data-browse-queued', '0');
                    continue;
                }
                dataNode.setAttribute('data-browse-queued', '1');
                job.isBrowse = true;
                job.width = meta.width || 1024;
                job.height = meta.height || 1024;
                bloomrEnqueuedIds.add(imageId);
                bloomrQueue.push(job);
            } else if (flaggedQueued && !inQueue && !bloomrEnqueuedIds.has(imageId)) {
                // Stale browse flag without an active queue entry — recover.
                dataNode.setAttribute('data-browse-queued', '0');
                const job = buildBloomrJobFromMeta(imageId, meta);
                if (job) {
                    dataNode.setAttribute('data-browse-queued', '1');
                    job.isBrowse = true;
                    job.width = meta.width || 1024;
                    job.height = meta.height || 1024;
                    bloomrEnqueuedIds.add(imageId);
                    bloomrQueue.push(job);
                }
            }
        }
        if (bloomrQueue.length > 0) processBloomrQueue();
    }

    // Force zero padding on NAIPhone main screens and nearest padded wrappers.
    // Keep it simple: target known wrapper class suffix and parent chain.
    // 8.4.37: marks the title bar and the screen of the phone window for the CSS above.
    // NovelAI's class names change with its updates, and the window id is no longer in the
    // page. So fitFrame finds the window by a part of the phone.
    function markPhoneWindow() {
        const frame = fitFrame();
        if (!frame) return;
        const screen = phoneScreenOf(frame), bar = frame.firstElementChild;
        if (screen && !screen.hasAttribute('data-nai-phone-screen')) screen.setAttribute('data-nai-phone-screen', '1');
        if (bar && bar !== screen && !bar.hasAttribute('data-nai-phone-bar')) bar.setAttribute('data-nai-phone-bar', '1');
    }
    // The child of the window frame that holds the phone.
    function phoneScreenOf(frame) {
        return Array.from(frame.children).find(c => c.querySelector('[data-partid="nai-required-bridge"]')) || null;
    }

    // ── 8.4.16: Full page ("tablet mode") ─────────────────────────────────
    // A ⤢ button on the phone window pins it over the whole page, with the
    // screens held in a centred column so nothing stretches across a wide
    // monitor. Esc or ⤡ goes back. Remembered in this browser.
    const FULLPAGE_KEY = 'naiphone_fullpage_v1';
    const FULLPAGE_COL = 780;
    let _fullPage = (() => { try { return localStorage.getItem(FULLPAGE_KEY) === '1'; } catch (_) { return false; } })();
    function setFullPage(on) {
        _fullPage = !!on;
        try { localStorage.setItem(FULLPAGE_KEY, _fullPage ? '1' : '0'); } catch (_) {}
        applyFullPage();
    }
    // 8.4.37: drawUpdateNotice, for each scan, so that the notification leaves with the home screen.
    let _onPhoneScan = null;
    const FP_FRAME_PROPS = ['position', 'top', 'left', 'right', 'bottom', 'width', 'height', 'max-width', 'max-height', 'transform', 'border-radius', 'z-index'];
    function applyFullPage() {
        // 8.4.37: NovelAI no longer writes the window id "chat-sim-main-window" into the page,
        // so the button was gone. fitFrame finds the window by a part of the phone.
        const frame = fitFrame();
        // Undo on any frame we styled that is no longer wanted.
        document.querySelectorAll('[data-nai-fullpage="1"]').forEach(f => {
            if (_fullPage && f === frame) return;
            // 8.4.17: put back the window's own position and size, not blank them.
            const saved = f.__naiSavedFrameStyle || {};
            FP_FRAME_PROPS.forEach(p => {
                const sv = saved[p];
                if (sv && sv.v) f.style.setProperty(p, sv.v, sv.pr || '');
                else f.style.removeProperty(p);
            });
            delete f.__naiSavedFrameStyle;
            f.removeAttribute('data-nai-fullpage');
            f.querySelectorAll('[data-nai-fullpage-col="1"]').forEach(c => {
                ['max-width', 'margin-left', 'margin-right', 'width', 'font-size'].forEach(p => c.style.removeProperty(p));
                c.removeAttribute('data-nai-fullpage-col');
            });
            f.querySelectorAll('div[direction]').forEach(h => h.style.removeProperty('display'));
        });
        if (!frame) return;
        // The toggle button, on the frame's top-right corner.
        let btn = frame.querySelector(':scope > .nai-fullpage-btn');
        if (!btn) {
            btn = document.createElement('button');
            btn.className = 'nai-fullpage-btn';
            btn.type = 'button';
            btn.style.cssText = 'position:absolute;top:4px;right:34px;z-index:5;width:22px;height:22px;padding:0;border:none;border-radius:5px;background:transparent;color:inherit;opacity:.6;cursor:pointer;font-size:14px;line-height:22px;';
            btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setFullPage(!_fullPage); });
            btn.addEventListener('mousedown', (e) => e.stopPropagation());
            frame.appendChild(btn);
        }
        // In the title bar, to the left of NovelAI's close button. The close button is the last
        // one, because "Disable This Script?" can be in front of it.
        const bar = frame.firstElementChild, closeBtn = bar && Array.from(bar.querySelectorAll('button')).pop();
        if (closeBtn) {
            const f = frame.getBoundingClientRect(), c = closeBtn.getBoundingClientRect();
            btn.style.top = Math.round(c.top - f.top - frame.clientTop + (c.height - 22) / 2) + 'px';
            btn.style.right = Math.round(f.right - frame.clientLeft - c.left + 4) + 'px';
        }
        // Only on a change: new text in the page starts the next scan.
        const sign = _fullPage ? '\u2921' : '\u2922';
        if (btn.textContent !== sign) btn.textContent = sign;
        btn.title = _fullPage ? 'Back to a floating window (Esc)' : 'Fill the page';
        if (!_fullPage) return;
        if (!frame.hasAttribute('data-nai-fullpage')) {
            const snap = {};
            FP_FRAME_PROPS.forEach(p => { snap[p] = { v: frame.style.getPropertyValue(p), pr: frame.style.getPropertyPriority(p) }; });
            frame.__naiSavedFrameStyle = snap;
        }
        frame.setAttribute('data-nai-fullpage', '1');
        const set = (k, v) => frame.style.setProperty(k, v, 'important');
        set('position', 'fixed'); set('top', '0'); set('left', '0'); set('right', 'auto'); set('bottom', 'auto');
        set('width', '100vw'); set('height', '100vh'); set('max-width', '100vw'); set('max-height', '100vh');
        set('transform', 'none'); set('border-radius', '0');
        // Over the page and the sidebars (203), but under NovelAI's pop-ups (300).
        set('z-index', '299');
        // No resize handles while it fills the page.
        frame.querySelectorAll('div[direction]').forEach(h => h.style.setProperty('display', 'none', 'important'));
        // Centre the screens in a column.
        const col = phoneScreenOf(frame);
        if (col) {
            col.setAttribute('data-nai-fullpage-col', '1');
            col.style.setProperty('max-width', FULLPAGE_COL + 'px', 'important');
            col.style.setProperty('width', '100%', 'important');
            col.style.setProperty('margin-left', 'auto', 'important');
            col.style.setProperty('margin-right', 'auto', 'important');
            if (window.innerWidth >= 700) col.style.setProperty('font-size', '1.06em', 'important');
        }
    }
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !_fullPage) return;
        // Esc closes pop-ups first. The cookie banner keeps hidden dialogs in the page.
        if (Array.from(document.querySelectorAll('[role="dialog"]')).some(d => d.offsetWidth && getComputedStyle(d).visibility !== 'hidden')) return;
        setFullPage(false);
    }, true);

    // ── Fit the phone window around the keyboard (8.4.33) ─────────────────
    // On a touch screen, the keyboard makes the page shorter (Android: NovelAI's viewport
    // tag has interactive-widget=resizes-content). NovelAI then makes its windows smaller
    // and moves them up, but never puts them back. With the phone setting on, the bridge
    // remembers the size and place from before the keyboard, and puts them back when the
    // keyboard closes. On iOS the keyboard lies over the page and NovelAI changes nothing,
    // so there the bridge also makes the window fit above the keyboard.
    // The setting comes in the hidden part "nai-bridge-fit-window" ("fit:on" / "fit:off").
    // This browser remembers the last value, like "Keep photos as PNG".
    const FIT_WINDOW_KEY = 'naiphone_fit_window_v1';
    const FIT_KEYBOARD_MIN = 120;   // px: less than this is an address bar, not a keyboard
    let _fitWindow = (() => { try { return localStorage.getItem(FIT_WINDOW_KEY) === '1'; } catch (_) { return false; } })();
    // The page without a keyboard, and the window before the keyboard came ({x,y,w,h}).
    let _fitPage = null, _fitBefore = null, _fitTimer = 0, _fitBusy = false;

    function readFitSetting() {
        const el = document.querySelector('[data-partid="nai-bridge-fit-window"]');
        const v = el ? String(el.textContent || '').trim() : '';
        if (v !== 'fit:on' && v !== 'fit:off') return;
        const on = v === 'fit:on';
        if (on === _fitWindow) return;
        _fitWindow = on;
        _fitPage = _fitBefore = null;
        try { localStorage.setItem(FIT_WINDOW_KEY, on ? '1' : '0'); } catch (_) {}
        if (on) _fitPage = fitPageNow();
        dbg('fit window around the keyboard: ' + on);
    }
    // The window frame: the box around the phone screens that has NovelAI's resize handles.
    // "nai-required-bridge" is on every phone screen, so it finds the phone and no other window.
    function fitFrame() {
        let n = document.querySelector('[data-partid="nai-required-bridge"]');
        for (let i = 0; n && n !== document.body && i < 24; n = n.parentElement, i++) {
            if (n.querySelector(':scope > div[direction="s"]')) return n;
        }
        return null;
    }
    function fitGeometry(frame) {
        const r = frame.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    function fitPageNow() {
        const vv = window.visualViewport;
        return { w: window.innerWidth, h: Math.round(vv ? vv.height : window.innerHeight), top: vv ? vv.offsetTop : 0 };
    }
    const fitWait = (ms) => new Promise(r => setTimeout(r, ms));
    // NovelAI keeps the size and place in React and sets the style from there, so a style
    // set here would jump back at the next drag. This does what a player does: it drags the
    // title bar or a resize handle. NovelAI adds its move listeners after a render, so the
    // steps need a short wait between them.
    async function fitDrag(el, dx, dy) {
        if (!el || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) return;
        const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        const fire = (target, type, cx, cy) => target.dispatchEvent(new MouseEvent(type, {
            bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: type === 'mouseup' ? 0 : 1
        }));
        fire(el, 'mousedown', x, y);
        try {
            await fitWait(40);
            fire(document, 'mousemove', x + dx, y + dy);
            await fitWait(40);
        } finally { fire(document, 'mouseup', x + dx, y + dy); }
        await fitWait(40);
    }
    async function fitSet(frame, want) {
        const bar = frame.firstElementChild && frame.firstElementChild.firstElementChild;
        const size = async () => {
            const g = fitGeometry(frame);
            await fitDrag(frame.querySelector(':scope > div[direction="se"]'), want.w - g.w, want.h - g.h);
        };
        const place = async () => {
            const g = fitGeometry(frame);
            await fitDrag(bar, want.x - g.x, want.y - g.y);
        };
        // NovelAI keeps a window inside the page, so the smaller step goes first.
        if (want.h < fitGeometry(frame).h) { await size(); await place(); }
        else { await place(); await size(); }
    }
    async function fitApply() {
        if (!_fitWindow || _fitBusy || !_fitPage) return;
        const frame = fitFrame();
        const page = fitPageNow();
        // Turned the phone: the old size means nothing now.
        if (page.w !== _fitPage.w) { _fitPage = page; _fitBefore = null; return; }
        const open = _fitPage.h - page.h >= FIT_KEYBOARD_MIN;
        if (!frame || frame.hasAttribute('data-nai-fullpage')) { if (!open) { _fitPage = page; _fitBefore = null; } return; }
        _fitBusy = true;
        try {
            if (!open) {
                const b = _fitBefore;
                _fitPage = page;
                // The address bar can be back, so the page can be a little shorter than before.
                if (b) await fitSet(frame, { x: b.x, y: Math.max(0, Math.min(b.y, page.h - b.h)), w: b.w, h: Math.min(b.h, page.h) });
                // Keep it when the keyboard opened again during the drag.
                if (page.h - fitPageNow().h < FIT_KEYBOARD_MIN) _fitBefore = null;
            } else if (window.innerHeight - page.h >= FIT_KEYBOARD_MIN && _fitBefore) {
                // iOS: the keyboard covers the page. Fill the part that the player sees.
                const h = Math.min(_fitBefore.h, page.h - 8);
                const g = fitGeometry(frame), y = page.top + 4;
                if (Math.abs(g.y - y) > 4 || Math.abs(g.h - h) > 4) await fitSet(frame, { x: _fitBefore.x, y, w: _fitBefore.w, h });
            }
        } catch (e) { dbg('fit window failed: ' + e); }
        finally { _fitBusy = false; }
        // The page changed again during the drag.
        const after = fitPageNow();
        if (after.w !== page.w || Math.abs(after.h - page.h) > 4 || Math.abs(after.top - page.top) > 4) fitSoon();
    }
    function fitSoon() {
        clearTimeout(_fitTimer);
        _fitTimer = setTimeout(fitApply, 180);   // the keyboard moves in steps
    }
    // Keeps the window's size from just before the keyboard. NovelAI changes the window a
    // moment after the page, so in the first resize event the style still has the old size.
    function fitRemember() {
        if (!_fitWindow || _fitBusy || _fitBefore) return;
        if (!_fitPage) _fitPage = fitPageNow();
        const frame = fitFrame();
        if (frame && !frame.hasAttribute('data-nai-fullpage')) _fitBefore = fitGeometry(frame);
    }
    function fitOnPageChange() {
        if (!_fitWindow) return;
        const vv = window.visualViewport;
        if (vv && Math.abs(vv.scale - 1) > 0.05) return;   // pinch zoom, not a keyboard
        const page = fitPageNow();
        if (_fitPage && page.w === _fitPage.w && page.h < _fitPage.h) fitRemember();
        fitSoon();
    }
    if (navigator.maxTouchPoints > 0) {
        setInterval(() => { try { readFitSetting(); } catch (_) {} }, 1000);
        if (_fitWindow) _fitPage = fitPageNow();
        window.addEventListener('resize', fitOnPageChange);
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', fitOnPageChange);
            window.visualViewport.addEventListener('scroll', fitOnPageChange);
        }
    }

    function hideDisableThisScriptButton() {
        document.querySelectorAll('button').forEach(btn => {
            const txt = (btn.textContent || '').trim();
            if (txt === 'Disable This Script?') {
                btn.style.setProperty('display', 'none', 'important');
            }
        });
    }

    function animateTopClockButton() {
        const candidates = Array.from(document.querySelectorAll('button')).filter(btn => {
            const txt = (btn.textContent || '').trim();
            return /^\d{1,2}:\d{2}$/.test(txt) || txt === '⏰';
        });
        if (candidates.length === 0) return;

        let target = candidates[0];
        let bestTop = Number.POSITIVE_INFINITY;
        candidates.forEach(btn => {
            const r = btn.getBoundingClientRect();
            if (r.top < bestTop) {
                bestTop = r.top;
                target = btn;
            }
        });

        if (typeof target.animate === 'function') {
            target.animate(
                [
                    { transform: 'scale(1)' },
                    { transform: 'scale(1.26)' },
                    { transform: 'scale(0.93)' },
                    { transform: 'scale(1)' }
                ],
                { duration: 240, easing: 'ease-out' }
            );
        }
    }

    function bindManageTimeClockPulse() {
        document.querySelectorAll('button').forEach(btn => {
            const txt = (btn.textContent || '').trim();
            if (!txt.startsWith('Set phone clock to ')) return;
            if (btn.dataset.naiClockPulseBound === '1') return;
            btn.dataset.naiClockPulseBound = '1';
            btn.addEventListener('click', () => {
                animateTopClockButton();
            }, { passive: true });
        });
    }

    // Compensates layout after removing main window padding (TM-only patch layer).
    function applyMainLayoutCompensation() {
        // 1) Resize hitboxes: 8px instead of default 10px.
        document.querySelectorAll('div[direction]').forEach(el => {
            const dir = (el.getAttribute('direction') || '').toLowerCase();
            if (!dir) return;
            if (dir === 'e' || dir === 'w') {
                el.style.setProperty('width', '8px', 'important');
            } else if (dir === 'n' || dir === 's') {
                el.style.setProperty('height', '8px', 'important');
            } else {
                el.style.setProperty('width', '8px', 'important');
                el.style.setProperty('height', '8px', 'important');
            }
        });

        // The other rules for the chat screen are in the CSS ("Chat screen container compensation").
        const headerRow = document.querySelector('[data-partid="chat-sim-header-row"]');
        if (headerRow) headerRow.style.removeProperty('width');
    }

    // Avatar hover morph: trigger from overlay button, animate underlying image.
    function applyHeaderAvatarHoverAnimation() {
        document.querySelectorAll('[data-partid="chat-sim-header-row"]').forEach(row => {
            if (!(row instanceof HTMLElement)) return;

            const avatarImage = row.querySelector('img');
            if (!(avatarImage instanceof HTMLElement)) return;
            avatarImage.classList.add('nai-header-avatar-img');

            const overlayButton = Array.from(row.querySelectorAll('button')).find(btn => {
                if (!(btn instanceof HTMLElement)) return false;
                const cs = window.getComputedStyle(btn);
                return cs.borderRadius === '50%' && cs.backgroundColor === 'rgba(0, 0, 0, 0)' && Number.parseFloat(cs.width || '0') >= 40;
            });
            if (!(overlayButton instanceof HTMLElement)) return;
            if (overlayButton.dataset.naiAvatarHoverBound === '1') return;

            overlayButton.dataset.naiAvatarHoverBound = '1';

            const stopAnim = () => {
                const prevAnim = avatarImage.__naiAvatarAnim;
                if (prevAnim && typeof prevAnim.cancel === 'function') {
                    try { prevAnim.cancel(); } catch (_) {}
                }
                avatarImage.__naiAvatarAnim = null;
            };

            overlayButton.addEventListener('mouseenter', () => {
                stopAnim();
                const anim = avatarImage.animate([
                    { borderRadius: '50%' },
                    { offset: 0.7, borderRadius: '15%' },
                    { borderRadius: '25%' }
                ], {
                    duration: 280,
                    easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
                    fill: 'forwards'
                });
                avatarImage.__naiAvatarAnim = anim;
            });
            overlayButton.addEventListener('mouseleave', () => {
                const currentRadius = window.getComputedStyle(avatarImage).borderRadius || '25%';
                stopAnim();
                avatarImage.style.borderRadius = currentRadius;
                const anim = avatarImage.animate([
                    { borderRadius: currentRadius },
                    { borderRadius: '50%' }
                ], {
                    duration: 360,
                    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    fill: 'forwards'
                });
                anim.addEventListener('finish', () => {
                    avatarImage.style.borderRadius = '50%';
                }, { once: true });
                avatarImage.__naiAvatarAnim = anim;
            });
        });
    }

    function isClickrScoreDoublingActive() {
        const flag = document.querySelector('[data-partid="clickr-x2-active"]');
        if (flag && (flag.textContent || '').trim() === '1') return true;
        return !!document.querySelector('[data-partid="clickr-bell-x2-label"]');
    }

    const CLICKR_SCORE_LABEL_GOLD = '#ffd700';

    function resetClickrScoreLabelColor(scoreLabel) {
        if (!(scoreLabel instanceof HTMLElement)) return;
        if (scoreLabel.__naiClickrFlashTimeout) {
            clearTimeout(scoreLabel.__naiClickrFlashTimeout);
            scoreLabel.__naiClickrFlashTimeout = null;
        }
        scoreLabel.style.color = CLICKR_SCORE_LABEL_GOLD;
    }

    function flashClickrScoreLabel(scoreLabel, flashColor, durationMs) {
        if (!(scoreLabel instanceof HTMLElement)) return;
        if (scoreLabel.__naiClickrFlashTimeout) {
            clearTimeout(scoreLabel.__naiClickrFlashTimeout);
            scoreLabel.__naiClickrFlashTimeout = null;
        }
        scoreLabel.style.color = flashColor;
        scoreLabel.__naiClickrFlashTimeout = window.setTimeout(() => {
            resetClickrScoreLabelColor(scoreLabel);
        }, durationMs || 300);
    }

    function spawnClickrGoldParticles(centerX, centerY, count) {
        const n = Math.max(0, Math.min(40, count || 20));
        for (let i = 0; i < n; i++) {
            const angle = (i / n) * Math.PI * 2;
            const speed = 150 + Math.random() * 100;
            const vx = Math.cos(angle) * speed;
            const vy = Math.sin(angle) * speed;

            const particle = document.createElement('div');
            particle.style.position = 'fixed';
            particle.style.left = centerX + 'px';
            particle.style.top = centerY + 'px';
            particle.style.width = '6px';
            particle.style.height = '6px';
            particle.style.borderRadius = '50%';
            particle.style.backgroundColor = i % 3 === 0 ? '#ff9800' : i % 3 === 1 ? '#ffb74d' : '#ffd700';
            particle.style.pointerEvents = 'none';
            particle.style.zIndex = '9999';
            particle.style.boxShadow = '0 0 4px rgba(255, 152, 0, 0.6)';
            particle.__naiFx = true; document.body.appendChild(particle);

            const startTime = performance.now();
            const duration = 1200;
            const gravity = 200;

            const animParticle = (currentTime) => {
                const elapsed = (currentTime - startTime) / 1000;
                const x = centerX + vx * elapsed;
                const y = centerY + vy * elapsed + 0.5 * gravity * elapsed * elapsed;
                const opacity = Math.max(0, 1 - elapsed / (duration / 1000));

                particle.style.left = x + 'px';
                particle.style.top = y + 'px';
                particle.style.opacity = opacity;

                if (opacity > 0) {
                    requestAnimationFrame(animParticle);
                } else {
                    particle.remove();
                }
            };

            requestAnimationFrame(animParticle);
        }
    }

    function bindClickrGoldButtonEffects(btn, opts) {
        if (!btn || btn.dataset.naiClickrGoldBtnBound === '1') return;
        btn.dataset.naiClickrGoldBtnBound = '1';

        const options = opts || {};
        const hoverScale = typeof options.hoverScale === 'number' ? options.hoverScale : 1;
        const particleCount = typeof options.particleCount === 'number' ? options.particleCount : 20;
        const idleBackground = 'rgba(255,215,0,0.22)';
        const fillBackground = 'linear-gradient(90deg, rgba(255,215,0,1) 0%, rgba(255,215,0,1) 100%)';
        const sharedTransition = 'background-size 520ms cubic-bezier(0.445, 0.050, 0.550, 0.950), color 360ms cubic-bezier(0.445, 0.050, 0.550, 0.950), border-color 360ms cubic-bezier(0.445, 0.050, 0.550, 0.950), transform 180ms cubic-bezier(0.445, 0.050, 0.550, 0.950)';

        btn.style.transformOrigin = 'center center';

        btn.addEventListener('mouseenter', () => {
            btn.style.background = fillBackground;
            btn.style.backgroundRepeat = 'no-repeat';
            btn.style.backgroundSize = '0% 100%';
            btn.style.backgroundPosition = 'left center';
            btn.style.transition = sharedTransition;
            btn.style.color = '#b8860b';
            btn.style.borderColor = '#ffd700';
            if (hoverScale > 1) btn.style.transform = `scale(${hoverScale})`;
            void btn.offsetWidth;
            window.setTimeout(() => {
                btn.style.backgroundSize = '100% 100%';
            }, 20);
        });

        btn.addEventListener('mouseleave', () => {
            btn.style.background = idleBackground;
            btn.style.backgroundSize = '0% 100%';
            btn.style.color = '#ffd700';
            btn.style.borderColor = '#ffd700';
            if (hoverScale > 1) btn.style.transform = 'scale(1)';
        });

        btn.addEventListener('click', () => {
            const rect = btn.getBoundingClientRect();
            spawnClickrGoldParticles(rect.left + rect.width / 2, rect.top + rect.height / 2, particleCount);
        });
    }

    function applyLustronPollAnimations() {
        // No-op: lustron poll buttons use CSS hover rules.
    }

    function clickrHeartStyleForTier(tier, gain) {
        const t = String(tier || 'yellow').toLowerCase();
        const g = Math.max(0, Math.trunc(Number(gain) || 0));
        const doubling = isClickrScoreDoublingActive();
        if (t === 'red') {
            return { emoji: '❤️', scale: doubling ? 1.75 : 1.6, flash: true, flashColor: '#FF4444' };
        }
        if (t === 'orange') {
            return { emoji: '🧡', scale: doubling ? 1.35 : 1.25, flash: true, flashColor: '#FF9800' };
        }
        if (doubling && g >= 2) {
            return { emoji: '🧡', scale: 1.25, flash: true, flashColor: '#FF9800' };
        }
        return { emoji: '💛', scale: 1, flash: false, flashColor: '#ffd700' };
    }

    /** @deprecated use clickrHeartStyleForTier */
    function clickrHeartStyleForGain(gain) {
        const g = Math.max(0, Math.trunc(Number(gain) || 0));
        const doubling = isClickrScoreDoublingActive();
        if (doubling) {
            if (g >= 10) return { emoji: '❤️', scale: 1.6, flash: true, flashColor: '#FF4444' };
            if (g >= 4) return { emoji: '❤️', scale: 1.45, flash: true, flashColor: '#FF4444' };
            return { emoji: '🧡', scale: 1.25, flash: true, flashColor: '#FF9800' };
        }
        if (g >= 5) return { emoji: '❤️', scale: 1.6, flash: true, flashColor: '#FF4444' };
        if (g >= 2) return { emoji: '🧡', scale: 1.25, flash: true, flashColor: '#FF9800' };
        return { emoji: '💛', scale: 1, flash: false, flashColor: '#ffd700' };
    }

    function readClickrHeartTierFromDom() {
        const tierEl = document.querySelector('[data-partid="clickr-last-heart-tier"]');
        const tier = (tierEl?.textContent || 'yellow').trim().toLowerCase();
        if (tier === 'orange' || tier === 'red') return tier;
        return 'yellow';
    }

    function readClickrJackpotSeqFromDom() {
        const el = document.querySelector('[data-partid="clickr-jackpot-seq"]');
        if (!el) return null;
        const seq = Number.parseInt((el.textContent || '').trim(), 10);
        return Number.isFinite(seq) ? seq : null;
    }

    function readClickrJackpotGainFromDom() {
        const el = document.querySelector('[data-partid="clickr-jackpot-gain"]');
        if (!el) return 0;
        const gain = Number.parseInt((el.textContent || '').trim(), 10);
        return Number.isFinite(gain) && gain > 0 ? gain : 0;
    }

    function spawnClickrConfetti(originX, originY, count) {
        const colors = ['#ff0044', '#ff9900', '#ffee00', '#00e676', '#00bcd4', '#7c4dff', '#ff4081'];
        const n = Math.max(0, Math.min(80, count || 36));
        for (let i = 0; i < n; i++) {
            const piece = document.createElement('div');
            const size = 4 + Math.random() * 7;
            const dx = (Math.random() - 0.5) * 260;
            const dy = 80 + Math.random() * 180;
            const spin = (Math.random() > 0.5 ? 1 : -1) * (180 + Math.random() * 540);
            piece.style.cssText = [
                'position:fixed',
                `left:${originX + (Math.random() - 0.5) * 40}px`,
                `top:${originY + (Math.random() - 0.5) * 20}px`,
                `width:${size}px`,
                `height:${Math.max(3, size * (0.35 + Math.random() * 0.65))}px`,
                `background:${colors[i % colors.length]}`,
                'border-radius:1px',
                'pointer-events:none',
                'z-index:10049',
                'opacity:1',
                `--nai-confetti-dx:${dx.toFixed(1)}px`,
                `--nai-confetti-dy:${dy.toFixed(1)}px`,
                `--nai-confetti-spin:${spin.toFixed(1)}deg`
            ].join(';');
            piece.style.animation = `nai-clickr-confetti-fall ${900 + Math.random() * 700}ms cubic-bezier(0.25, 0.8, 0.35, 1) forwards`;
            piece.__naiFx = true; document.body.appendChild(piece);
            window.setTimeout(() => { if (piece.parentElement) piece.remove(); }, 1800);
        }
    }

    function showClickrJackpotAnimation(jackpotGain) {
        const bellWrap = document.querySelector('[data-partid="clickr-bell-wrap"]');
        const scoreLabel = document.querySelector('[data-partid="clickr-score-label"]');
        const rect = bellWrap?.getBoundingClientRect() || scoreLabel?.getBoundingClientRect();
        const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
        const cy = rect ? rect.top + rect.height / 2 : window.innerHeight * 0.42;

        const overlay = document.createElement('div');
        overlay.className = 'nai-clickr-jackpot-overlay';
        overlay.textContent = 'JACKPOT';
        document.body.appendChild(overlay);
        window.setTimeout(() => { if (overlay.parentElement) overlay.remove(); }, 2100);

        spawnClickrConfetti(cx, cy, 48);

        if (scoreLabel instanceof HTMLElement) {
            const anim = scoreLabel.animate(
                [
                    { transform: 'scale(1)', color: CLICKR_SCORE_LABEL_GOLD },
                    { transform: 'scale(1.35)', color: '#ff4444' },
                    { transform: 'scale(1.15)', color: '#ff9900' },
                    { transform: 'scale(1)', color: CLICKR_SCORE_LABEL_GOLD }
                ],
                { duration: 900, easing: 'ease-out' }
            );
            anim.finished.then(() => resetClickrScoreLabelColor(scoreLabel)).catch(() => {});
        }

        if (jackpotGain > 0 && scoreLabel) {
            const anchorRect = scoreLabel.getBoundingClientRect();
            const bonus = document.createElement('div');
            bonus.textContent = `+${jackpotGain}`;
            bonus.style.cssText = [
                'position:fixed',
                `left:${anchorRect.left + anchorRect.width / 2}px`,
                `top:${anchorRect.top - 8}px`,
                'transform:translate(-50%, 0)',
                'color:#ff4444',
                'font-size:28px',
                'font-weight:900',
                'pointer-events:none',
                'z-index:10051',
                'text-shadow:0 2px 10px rgba(0,0,0,0.45)'
            ].join(';');
            bonus.__naiFx = true; document.body.appendChild(bonus);
            bonus.animate(
                [
                    { transform: 'translate(-50%, 0) scale(0.6)', opacity: 0 },
                    { transform: 'translate(-50%, -24px) scale(1.2)', opacity: 1, offset: 0.2 },
                    { transform: 'translate(-50%, -64px) scale(1)', opacity: 0 }
                ],
                { duration: 1400, easing: 'ease-out', fill: 'forwards' }
            );
            window.setTimeout(() => { if (bonus.parentElement) bonus.remove(); }, 1500);
        }
    }

    function showClickrGainHeartPopup(gain, tier) {
        const scoreLabel = document.querySelector('[data-partid="clickr-score-label"]');
        if (!scoreLabel) return;
        const style = clickrHeartStyleForTier(tier || readClickrHeartTierFromDom(), gain);
        const anchorRect = scoreLabel.getBoundingClientRect();

        const popup = document.createElement('div');
        popup.textContent = style.emoji;
        popup.style.position = 'fixed';
        popup.style.left = (anchorRect.left + Math.random() * Math.max(8, anchorRect.width)) + 'px';
        popup.style.top = (anchorRect.top + anchorRect.height / 2) + 'px';
        popup.style.fontSize = '16px';
        popup.style.fontWeight = '600';
        popup.style.pointerEvents = 'none';
        popup.style.zIndex = '9999';
        document.body.appendChild(popup);

        if (style.flash && scoreLabel instanceof HTMLElement) {
            flashClickrScoreLabel(scoreLabel, style.flashColor, 300);
        }

        const startTime = performance.now();
        const duration = 650;
        const distance = 100;
        const animPopup = (currentTime) => {
            const elapsed = currentTime - startTime;
            const progress = Math.min(1, elapsed / duration);
            const easeProgress = 1 - Math.pow(1 - progress, 3);
            const y = -distance * easeProgress;
            const opacity = 1 - Math.pow(progress, 1.35);
            popup.style.transform = `translateY(${y}px) scale(${style.scale})`;
            popup.style.opacity = String(opacity);
            if (progress < 1) {
                requestAnimationFrame(animPopup);
            } else {
                popup.remove();
            }
        };
        requestAnimationFrame(animPopup);
    }

    function readClickrGainSeqFromDom() {
        const seqEl = document.querySelector('[data-partid="clickr-last-gain-seq"]');
        if (!seqEl) return null;
        const seq = Number.parseInt((seqEl.textContent || '').trim(), 10);
        return Number.isFinite(seq) ? seq : null;
    }

    function readClickrGainFromDom() {
        const gainEl = document.querySelector('[data-partid="clickr-last-gain"]');
        if (!gainEl) return null;
        const gain = Number.parseInt((gainEl.textContent || '').trim(), 10);
        return Number.isFinite(gain) && gain > 0 ? gain : null;
    }

    /** Show heart when naiscript re-render exposes a new clickrClickSeq (full DOM replace, not mutation). */
    function flushClickrGainPopupsIfNew() {
        const seq = readClickrGainSeqFromDom();
        if (seq === null || seq <= 0) return false;
        const lastSeen = window.__clickrLastSeenSeq || 0;
        if (seq <= lastSeen) return false;
        window.__clickrLastSeenSeq = seq;

        const jackpotSeq = readClickrJackpotSeqFromDom();
        const lastJackpotSeen = window.__clickrLastSeenJackpotSeq || 0;
        const jackpotGain = readClickrJackpotGainFromDom();
        if (jackpotSeq !== null && jackpotSeq > lastJackpotSeen && jackpotGain > 0) {
            window.__clickrLastSeenJackpotSeq = jackpotSeq;
            showClickrJackpotAnimation(jackpotGain);
        }

        showClickrGainHeartPopup(readClickrGainFromDom() || 1, readClickrHeartTierFromDom());
        return true;
    }

    function syncClickrLastSeenSeqFromDom() {
        const seq = readClickrGainSeqFromDom();
        if (seq !== null) {
            window.__clickrLastSeenSeq = Math.max(window.__clickrLastSeenSeq || 0, seq);
        }
        const jackpotSeq = readClickrJackpotSeqFromDom();
        if (jackpotSeq !== null) {
            window.__clickrLastSeenJackpotSeq = Math.max(window.__clickrLastSeenJackpotSeq || 0, jackpotSeq);
        }
    }

    function waitForClickrGainAfterClick(seqBefore) {
        let tries = 0;
        const tick = () => {
            const seq = readClickrGainSeqFromDom();
            if (seq !== null && seq > seqBefore) {
                flushClickrGainPopupsIfNew();
                return;
            }
            if (++tries < 120) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }

    function applyClickrAnimations() {
        // Track click count for scaling bonus every 5 clicks
        if (!window.__clickrClickCount) window.__clickrClickCount = 0;

        syncClickrLastSeenSeqFromDom();

        const bellBtn = document.querySelector('[data-partid="clickr-main-bell-btn"]');
        if (!bellBtn) return;
        const btn = bellBtn;
        if (btn.dataset.naiClickrAnimBound === '1') return;
        btn.dataset.naiClickrAnimBound = '1';

        // Hover: cyclical smooth scale up and down (2x duration for down)
        let hoverAnimId = null;
        btn.addEventListener('mouseenter', () => {
            if (hoverAnimId) clearInterval(hoverAnimId);

            const duration = 1000; // 1s for up, 2s for down = 3s total cycle
            let elapsed = 0;
            const animate = () => {
                const upPhase = 0.33; // up takes 1s out of 3s
                const progress = (elapsed % (duration * 3)) / (duration * 3);

                let scale;
                if (progress < upPhase) {
                    // Up phase: 0 -> 1 in 1s
                    const upProgress = progress / upPhase;
                    scale = 1 + upProgress * 0.05; // scale from 1.0 to 1.05
                } else {
                    // Down phase: 1 -> 0 in 2s
                    const downProgress = (progress - upPhase) / (1 - upPhase);
                    scale = 1.05 - downProgress * 0.05;
                }

                btn.style.transform = `scale(${scale})`;
                elapsed += 16;
            };

            hoverAnimId = setInterval(animate, 16);
        });

        btn.addEventListener('mouseleave', () => {
            if (hoverAnimId) {
                clearInterval(hoverAnimId);
                hoverAnimId = null;
            }
            btn.style.transform = 'scale(1)';
        });

        // Click: scale up (20% or 33% every 5th), rotate, pop score text
        btn.addEventListener('click', () => {
            const seqBefore = readClickrGainSeqFromDom() ?? (window.__clickrLastSeenSeq || 0);
            window.__clickrClickCount = (window.__clickrClickCount || 0) + 1;
            const isFifthClick = window.__clickrClickCount % 5 === 0;
            waitForClickrGainAfterClick(seqBefore);
            const scaleGain = isFifthClick ? 0.25 : 0.15;
            const maxScale = 1 + scaleGain;
            const rotation = (Math.random() > 0.5 ? 1 : -1) * (5 + Math.random() * 10);

            // Bell button animation
            btn.animate(
                [
                    { transform: `scale(1) rotate(0deg)`, offset: 0 },
                    { transform: `scale(${maxScale}) rotate(${rotation}deg)`, offset: 0.15 },
                    { transform: `scale(1) rotate(0deg)`, offset: 1 }
                ],
                {
                    duration: isFifthClick ? 720 : 360, // 2x duration for 5th click
                    easing: 'ease-out'
                }
            );

            // Score popup text near clickrScore label
            let scoreLabel = document.querySelector('[data-partid="clickr-score-label"]');
            if (!scoreLabel) {
                const parent = btn.parentElement?.parentElement || btn.parentElement;
                if (parent) {
                    const siblings = Array.from(parent.children);
                    const bellWrap = btn.parentElement;
                    const bellIndex = bellWrap ? siblings.indexOf(bellWrap) : siblings.indexOf(btn);
                    for (let i = bellIndex - 1; i >= 0; i--) {
                        const el = siblings[i];
                        const txt = (el.textContent || '').trim();
                        if (/^\d+$/.test(txt)) {
                            scoreLabel = el;
                            break;
                        }
                    }
                }
            }
            if (scoreLabel) {
                scoreLabel.animate(
                    [
                        { transform: 'scale(1)' },
                        { transform: 'scale(1.1)' },
                        { transform: 'scale(1)' }
                    ],
                    {
                        duration: 180,
                        easing: 'ease-out'
                    }
                );
            }
        });
    }

    function applyClickrBellX2Sway() {
        const label = document.querySelector('[data-partid="clickr-bell-x2-label"]');
        if (!label) return;
        const el = label;
        if (el.dataset.naiClickrX2AnimBound === '1') return;
        el.dataset.naiClickrX2AnimBound = '1';

        el.animate(
            [
                { transform: 'rotate(-7deg)', offset: 0 },
                { transform: 'rotate(7deg)', offset: 0.5 },
                { transform: 'rotate(-7deg)', offset: 1 }
            ],
            {
                duration: 2400,
                iterations: Infinity,
                easing: 'ease-in-out'
            }
        );
    }

    function applyClickrShopAnimations() {
        document.querySelectorAll('[data-partid^="clickr-shop-"][data-partid$="-btn"]').forEach((btn) => {
            bindClickrGoldButtonEffects(btn, { hoverScale: 1, particleCount: 20 });
        });
    }

    function applyClickrUpgradeAnimations() {
        document.querySelectorAll('[data-partid^="clickr-upgrade-"][data-partid$="-btn"]').forEach((btn) => {
            bindClickrGoldButtonEffects(btn, { hoverScale: 1.12, particleCount: 20 });
        });
    }

    function bindLustronAtSignCoinFlip(btn) {
        if (!btn || btn.dataset.naiLustronAtBound === '1') return;
        btn.dataset.naiLustronAtBound = '1';
        const el = btn;
        const RED = '#DC143C';
        const WHITE = '#ffffff';
        el.style.transformOrigin = 'center center';
        el.style.overflow = 'hidden';

        let activeAnim = null;

        const runFlip = (toHover) => {
            if (activeAnim) {
                activeAnim.cancel();
                activeAnim = null;
            }
            const collapse = el.animate([
                {
                    transform: 'scaleX(1)',
                    backgroundColor: toHover ? 'rgba(0,0,0,0)' : RED,
                    color: toHover ? RED : WHITE,
                    borderColor: RED
                },
                {
                    transform: 'scaleX(0)',
                    backgroundColor: RED,
                    color: WHITE,
                    borderColor: RED
                }
            ], {
                duration: 170,
                easing: 'cubic-bezier(0.55, 0.06, 0.68, 0.19)',
                fill: 'forwards'
            });
            activeAnim = collapse;
            collapse.onfinish = () => {
                const expand = el.animate([
                    {
                        transform: 'scaleX(0)',
                        backgroundColor: RED,
                        color: WHITE,
                        borderColor: RED
                    },
                    {
                        transform: 'scaleX(1)',
                        backgroundColor: toHover ? RED : 'rgba(0,0,0,0)',
                        color: toHover ? WHITE : RED,
                        borderColor: RED
                    }
                ], {
                    duration: 210,
                    easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
                    fill: 'forwards'
                });
                activeAnim = expand;
                expand.onfinish = () => {
                    activeAnim = null;
                    el.style.backgroundColor = toHover ? RED : 'transparent';
                    el.style.color = toHover ? WHITE : RED;
                    el.style.borderColor = RED;
                    el.style.transform = 'scaleX(1)';
                };
            };
        };

        el.addEventListener('mouseenter', () => runFlip(true));
        el.addEventListener('mouseleave', () => runFlip(false));
    }

    function applyLustronAtSignAnimation() {
        const btn = document.querySelector('[data-partid="lustron-at-sign-btn"]');
        if (btn) bindLustronAtSignCoinFlip(btn);
    }

    function applyClockInputNormalization() {
        const getInputByPartId = (partId) => {
            const host = document.querySelector(`[data-partid="${partId}"]`);
            if (!host) return null;
            if (host instanceof HTMLInputElement) return host;
            const nested = host.querySelector('input');
            return nested instanceof HTMLInputElement ? nested : null;
        };

        const bindClockField = (partId, maxValue) => {
            const input = getInputByPartId(partId);
            if (!input) return;

            if (input.type !== 'text') input.type = 'text';
            input.inputMode = 'numeric';
            input.pattern = '[0-9]*';

            const clamp = (raw) => {
                const digits = String(raw || '').replace(/\D/g, '');
                const num = Number.parseInt(digits || '0', 10);
                const safe = Number.isFinite(num) ? num : 0;
                return Math.max(0, Math.min(maxValue, safe));
            };
            const format = (num) => String(num).padStart(2, '0');
            let isApplying = false;
            const applyValue = (num, emit) => {
                if (isApplying) return;
                isApplying = true;
                input.value = format(num);
                if (emit) {
                    // change is enough for NAIScript onChange handlers without re-trigger loops
                    input.dispatchEvent(new Event('change', { bubbles: true }));
                }
                isApplying = false;
            };

            if (input.dataset.naiClockFieldBound !== '1') {
                input.dataset.naiClockFieldBound = '1';

                input.addEventListener('wheel', (ev) => {
                    ev.preventDefault();
                    const current = clamp(input.value);
                    const next = ev.deltaY < 0 ? current + 1 : current - 1;
                    applyValue(Math.max(0, Math.min(maxValue, next)), true);
                }, { passive: false });

                // 8.4.18: while typing, only drop non-digits; the number is
                // padded and clamped when you leave the box (it jumped mid-typing).
                input.addEventListener('input', () => {
                    const digits = String(input.value || '').replace(/\D/g, '').slice(0, 2);
                    if (digits !== input.value) input.value = digits;
                    input.dispatchEvent(new Event('change', { bubbles: true }));
                });

                input.addEventListener('blur', () => {
                    applyValue(clamp(input.value), true);
                });
            }

            if (document.activeElement !== input) applyValue(clamp(input.value), false);
        };

        bindClockField('clock-modal-hour-input', 23);
        bindClockField('clock-modal-minute-input', 59);
    }

    // Tints nai-btn-dl-{msgId}:
    // - darker green background for most-recent slot item (existing behavior)
    // - pale green text when original PNG for this id exists in cache
    let _dlTintRun = 0;
    function tintRecentDlButton() {
        const runId = ++_dlTintRun;
        const btns = Array.from(document.querySelectorAll('[data-partid]')).filter(el => {
            const pid = el.getAttribute('data-partid') || '';
            return pid.startsWith('nai-btn-dl-');
        });

        btns.forEach(el => {
            const pid = el.getAttribute('data-partid') || '';
            const btnMsgId = pid.replace('nai-btn-dl-', '');
            const btnScope = detectRecentPngScopeForMsg(btnMsgId);
            const recentMsgId = getLastPngMsgId(btnScope);
            if (recentMsgId && btnMsgId === recentMsgId) {
                el.style.backgroundColor = '#14532d';
                el.style.borderColor = '#16a34a';
            } else {
                el.style.backgroundColor = '';
                el.style.borderColor = '';
            }
        });

        Promise.all(btns.map(async (el) => {
            const pid = el.getAttribute('data-partid') || '';
            const btnMsgId = pid.replace('nai-btn-dl-', '');
            const btnScope = detectRecentPngScopeForMsg(btnMsgId);
            const hasPng = await hasOriginalPngCached(btnMsgId, btnScope);
            if (runId !== _dlTintRun) return;
            if (hasPng) el.dataset.naiPngCached = '1';
            else delete el.dataset.naiPngCached;
            el.style.color = hasPng ? '#b8f5c7' : '';
            if (hasPng && (_anyGenInProgress || window.__naiAnyGenInProgress)) {
                el.disabled = false;
                el.style.opacity = '';
                if (!el.dataset.naiScanHidden) el.style.setProperty('display', 'flex', 'important');
            }
        })).catch(() => {});
    }

    // ── PNG uc metadata patch ─────────────────────────────────────────────────
    // NAI V4.5 server sometimes omits "uc" from the PNG Comment metadata.
    // Parses PNG tEXt chunks, finds "Comment", injects negative into "uc" if empty.
    function uint8ToBase64(buf) {
        let binary = '';
        const chunk = 8192;
        for (let i = 0; i < buf.length; i += chunk) {
            binary += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
        }
        return btoa(binary);
    }

    function base64ToUint8(b64) {
        const binStr = atob(b64);
        const buf = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) buf[i] = binStr.charCodeAt(i);
        return buf;
    }

    function crc32(data) {
        let crc = 0xFFFFFFFF;
        for (let i = 0; i < data.length; i++) {
            crc ^= data[i];
            for (let j = 0; j < 8; j++) crc = (crc & 1) ? (0xEDB88320 ^ (crc >>> 1)) : (crc >>> 1);
        }
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    function jsonStringifyAsciiUnicode(value) {
        return JSON.stringify(value).replace(/[\u0080-\uffff]/g, (ch) => {
            const code = ch.charCodeAt(0);
            return '\\u' + code.toString(16).padStart(4, '0');
        });
    }

    function stringifyCommentForPng(obj) {
        if (!obj || typeof obj !== 'object') return JSON.stringify(obj);
        const naiphone = obj.NAIPhone;
        const rest = { ...obj };
        delete rest.NAIPhone;
        const restStr = JSON.stringify(rest);
        if (!naiphone) return restStr;
        const naiStr = jsonStringifyAsciiUnicode(naiphone);
        if (restStr === '{}') return '{"NAIPhone":' + naiStr + '}';
        return restStr.slice(0, -1) + ',"NAIPhone":' + naiStr + '}';
    }

    function pngReplaceCommentChunkAt(buf, pos, len, obj) {
        const enc = new TextEncoder();
        const kw = enc.encode('Comment');
        const cv = enc.encode(stringifyCommentForPng(obj));
        const newData = new Uint8Array(kw.length + 1 + cv.length);
        newData.set(kw);
        newData[kw.length] = 0;
        newData.set(cv, kw.length + 1);

        const newLen = newData.length;
        const crcInput = new Uint8Array(4 + newLen);
        crcInput.set([0x74, 0x45, 0x58, 0x74]);
        crcInput.set(newData, 4);
        const crcVal = crc32(crcInput);
        const chunkHdr = new Uint8Array([newLen >>> 24 & 255, newLen >>> 16 & 255, newLen >>> 8 & 255, newLen & 255, 0x74, 0x45, 0x58, 0x74]);
        const crcBytes = new Uint8Array([crcVal >>> 24 & 255, crcVal >>> 16 & 255, crcVal >>> 8 & 255, crcVal & 255]);

        const before = buf.subarray(0, pos);
        const after = buf.subarray(pos + 12 + len);
        const out = new Uint8Array(before.length + 8 + newLen + 4 + after.length);
        let off = 0;
        out.set(before, off); off += before.length;
        out.set(chunkHdr, off); off += 8;
        out.set(newData, off); off += newLen;
        out.set(crcBytes, off); off += 4;
        out.set(after, off);
        return out;
    }

    /** Standard NAI tEXt keywords (novelai.com reads these for PNG info / verification). */
    const NAI_STD_PNG_TEXT_KEYS = ['Title', 'Description', 'Software', 'Source', 'Generation time'];

    function extractPngTextChunks(pngBase64) {
        const out = {};
        if (!pngBase64) return out;
        try {
            const bytes = base64ToUint8(pngBase64);
            let pos = 8;
            const decoder = new TextDecoder('utf-8');
            while (pos + 12 <= bytes.length) {
                const len = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
                const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
                if (pos + 12 + len > bytes.length) break;
                if (type === 'tEXt') {
                    const data = bytes.subarray(pos + 8, pos + 8 + len);
                    const nullIdx = data.indexOf(0);
                    if (nullIdx >= 0) {
                        const keyword = decoder.decode(data.subarray(0, nullIdx));
                        out[keyword] = decoder.decode(data.subarray(nullIdx + 1));
                    }
                }
                if (type === 'IEND') break;
                pos += 12 + len;
            }
            if (out['Generation_time'] && !out['Generation time']) {
                out['Generation time'] = out['Generation_time'];
            }
        } catch (_) {}
        return out;
    }

    function pickDescriptionFromComment(commentObj, promptFallback) {
        if (commentObj && typeof commentObj === 'object') {
            const v4 = commentObj.v4_prompt || (commentObj.parameters && commentObj.parameters.v4_prompt);
            const caption = v4 && v4.caption;
            if (caption && typeof caption.base_caption === 'string' && caption.base_caption.trim()) {
                return caption.base_caption.trim();
            }
            if (typeof commentObj.prompt === 'string' && commentObj.prompt.trim()) {
                return commentObj.prompt.trim();
            }
        }
        return typeof promptFallback === 'string' ? promptFallback.trim() : '';
    }

    function buildNaiPngTextChunkValues(serverPngBase64, serverComment, fallbacks) {
        const chunks = extractPngTextChunks(serverPngBase64);
        const fb = fallbacks || {};
        const commentObj = serverComment || extractPngCommentObject(serverPngBase64);
        const pick = (key, fallback) => {
            const v = chunks[key];
            return (typeof v === 'string' && v.length) ? v : fallback;
        };
        return {
            Title: pick('Title', fb.title || 'AI generated image'),
            Description: pick('Description', fb.description || pickDescriptionFromComment(commentObj, fb.prompt)),
            Software: pick('Software', 'NovelAI'),
            Source: pick('Source', fb.source || 'Stable Diffusion'),
            'Generation time': pick('Generation time', fb.generationTime || new Date().toISOString())
        };
    }

    function injectNaiStandardPngTextChunks(pngBase64, chunkValues, skipKeys) {
        const skip = skipKeys ? new Set(skipKeys) : null;
        let out = pngBase64;
        for (const key of NAI_STD_PNG_TEXT_KEYS) {
            if (skip && skip.has(key)) continue;
            const text = chunkValues && chunkValues[key];
            if (text != null && String(text).length) {
                out = pngInjectTextChunk(out, key, String(text));
            }
        }
        return out;
    }

    function extractPngCommentObject(pngBase64) {
        const chunks = extractPngTextChunks(pngBase64);
        const raw = chunks.Comment;
        if (!raw) return null;
        try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') return parsed;
        } catch (_) {}
        return null;
    }

    // Patch the NAI "Comment" tEXt chunk (same path NAI uses — reliable in viewers/tools).
    function pngPatchCommentJson(pngBase64, mutator) {
        if (typeof mutator !== 'function') return pngBase64;
        try {
            const buf = base64ToUint8(pngBase64);
            let pos = 8;
            const decoder = new TextDecoder('utf-8');
            while (pos + 12 <= buf.length) {
                const len = ((buf[pos] << 24) | (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3]) >>> 0;
                const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);
                if (pos + 12 + len > buf.length) break;

                if (type === 'tEXt') {
                    const data = buf.subarray(pos + 8, pos + 8 + len);
                    const nullIdx = data.indexOf(0);
                    if (nullIdx >= 0) {
                        const keyword = decoder.decode(data.subarray(0, nullIdx));
                        if (keyword === 'Comment') {
                            const commentStr = decoder.decode(data.subarray(nullIdx + 1));
                            let obj;
                            try { obj = JSON.parse(commentStr); } catch { break; }
                            if (!obj || typeof obj !== 'object') break;
                            const next = mutator(obj);
                            if (!next || typeof next !== 'object') return pngBase64;
                            const out = pngReplaceCommentChunkAt(buf, pos, len, next);
                            return uint8ToBase64(out);
                        }
                    }
                }
                if (type === 'IEND') break;
                pos += 12 + len;
            }
        } catch (e) {
            console.warn('[NAI Bridge] pngPatchCommentJson failed:', e);
        }
        return pngBase64;
    }

    function pngInjectUc(pngBase64, negative) {
        if (!negative) return pngBase64;
        return pngPatchCommentJson(pngBase64, (obj) => {
            if (obj.uc !== undefined && String(obj.uc).trim() !== '') {
                dbg('uc already present: ' + String(obj.uc).slice(0, 30));
                return obj;
            }
            dbg('injecting uc: ' + negative.slice(0, 30));
            obj.uc = negative;
            return obj;
        });
    }

    function parseFlexyJsonFromNode(node) {
        if (!node) return null;
        const raw = readHiddenNodeText(node);
        if (!raw) return null;
        const start = raw.indexOf('{"flexyPrompt"');
        const slice = start >= 0 ? raw.slice(start) : raw;
        try {
            const parsed = JSON.parse(slice);
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch (_) {
            const braceStart = slice.indexOf('{');
            const braceEnd = slice.lastIndexOf('}');
            if (braceStart >= 0 && braceEnd > braceStart) {
                try {
                    const parsed = JSON.parse(slice.slice(braceStart, braceEnd + 1));
                    return parsed && typeof parsed === 'object' ? parsed : null;
                } catch (_) {}
            }
        }
        return null;
    }

    function enrichMetaWithFlexy(meta) {
        if (!meta || typeof meta !== 'object') return meta;
        const flexId = meta.msgId || meta.imageId;
        let flexy = null;
        if (flexId) {
            const flexyNode = document.querySelector(`[data-partid="nai-flexy-${flexId}"]`);
            if (flexyNode) flexy = parseFlexyJsonFromNode(flexyNode);
        }
        if (!flexy) {
            const fp = meta.flexyPrompt || '';
            const fs = meta.flexyStyle || '';
            const fq = meta.flexyQuality || '';
            const fn = meta.flexyNegative || '';
            if (fp.trim() || fs.trim() || fq.trim() || fn.trim()) {
                flexy = { flexyPrompt: fp, flexyStyle: fs, flexyQuality: fq, flexyNegative: fn };
            }
        }
        if (!flexy) return meta;
        return { ...meta, ...flexy };
    }

    function buildFlexyPayload(meta) {
        const m = enrichMetaWithFlexy(meta);
        if (!m || typeof m !== 'object') return null;
        const flexyPrompt = typeof m.flexyPrompt === 'string' ? m.flexyPrompt : '';
        const flexyStyle = typeof m.flexyStyle === 'string' ? m.flexyStyle : '';
        const flexyQuality = typeof m.flexyQuality === 'string' ? m.flexyQuality : '';
        const flexyNegative = typeof m.flexyNegative === 'string' ? m.flexyNegative : '';
        if (!flexyPrompt.trim() && !flexyStyle.trim() && !flexyQuality.trim() && !flexyNegative.trim()) return null;
        return { flexyPrompt, flexyStyle, flexyQuality, flexyNegative };
    }

    function buildNAIPhoneChunkText(meta) {
        const payload = buildFlexyPayload(meta);
        return payload ? JSON.stringify(payload) : null;
    }

    // 8.4.13: the model named inside the PNG itself (NovelAI writes a "Source"
    // text chunk, e.g. "NovelAI Diffusion V5 ..."). Used for download names, so a
    // file is named for what actually made it, whatever the cache remembers.
    function modelFromPngSource(pngBase64) {
        try {
            const buf = base64ToUint8(pngBase64);
            let pos = 8;
            const decoder = new TextDecoder('utf-8');
            while (pos + 12 <= buf.length) {
                const len = ((buf[pos] << 24) | (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3]) >>> 0;
                const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);
                if (pos + 12 + len > buf.length) break;
                if (type === 'tEXt' || type === 'iTXt') {
                    const data = buf.subarray(pos + 8, pos + 8 + len);
                    const nullIdx = data.indexOf(0);
                    if (nullIdx >= 0 && decoder.decode(data.subarray(0, nullIdx)) === 'Source') {
                        const v = decoder.decode(data.subarray(nullIdx + 1));
                        if (/\bV5\b/i.test(v)) return 'nai-diffusion-5-full';
                        if (/V4\.5|V4\b|V3\b/i.test(v)) return 'nai-diffusion-4-5-full';
                        return null;
                    }
                }
                if (type === 'IDAT' || type === 'IEND') break;
                pos += 12 + len;
            }
        } catch (_) {}
        return null;
    }

    function pngHasNAIPhoneChunk(pngBase64) {
        try {
            const buf = base64ToUint8(pngBase64);
            let pos = 8;
            const decoder = new TextDecoder('utf-8');
            while (pos + 12 <= buf.length) {
                const len = ((buf[pos] << 24) | (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3]) >>> 0;
                const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);
                if (pos + 12 + len > buf.length) break;
                if (type === 'tEXt') {
                    const data = buf.subarray(pos + 8, pos + 8 + len);
                    const nullIdx = data.indexOf(0);
                    if (nullIdx >= 0) {
                        const keyword = decoder.decode(data.subarray(0, nullIdx));
                        if (keyword === 'NAIPhone') return true;
                        if (keyword === 'Comment') {
                            try {
                                const obj = JSON.parse(decoder.decode(data.subarray(nullIdx + 1)));
                                if (obj && obj.NAIPhone && typeof obj.NAIPhone === 'object') return true;
                            } catch (_) {}
                        }
                    }
                }
                if (type === 'IEND') break;
                pos += 12 + len;
            }
        } catch (_) {}
        return false;
    }

    function pngInjectTextChunk(pngBase64, keyword, text) {
        if (!keyword || !text) return pngBase64;
        try {
            const buf = base64ToUint8(pngBase64);
            let pos = 8;
            let replacePos = -1;
            let replaceLen = 0;
            let iendPos = -1;

            while (pos + 12 <= buf.length) {
                const len = ((buf[pos] << 24) | (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3]) >>> 0;
                const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);
                if (pos + 12 + len > buf.length) break;

                if (type === 'tEXt') {
                    const data = buf.subarray(pos + 8, pos + 8 + len);
                    const nullIdx = data.indexOf(0);
                    if (nullIdx >= 0) {
                        const kw = new TextDecoder('utf-8').decode(data.subarray(0, nullIdx));
                        if (kw === keyword) {
                            replacePos = pos;
                            replaceLen = 12 + len;
                        }
                    }
                }
                if (type === 'IEND') { iendPos = pos; break; }
                pos += 12 + len;
            }

            const enc = new TextEncoder();
            const kwBytes = enc.encode(keyword);
            const valBytes = enc.encode(text);
            const newData = new Uint8Array(kwBytes.length + 1 + valBytes.length);
            newData.set(kwBytes);
            newData[kwBytes.length] = 0;
            newData.set(valBytes, kwBytes.length + 1);

            const newLen = newData.length;
            const crcInput = new Uint8Array(4 + newLen);
            crcInput.set([0x74, 0x45, 0x58, 0x74]);
            crcInput.set(newData, 4);
            const crcVal = crc32(crcInput);
            const chunkHdr = new Uint8Array([newLen >>> 24 & 255, newLen >>> 16 & 255, newLen >>> 8 & 255, newLen & 255, 0x74, 0x45, 0x58, 0x74]);
            const crcBytes = new Uint8Array([crcVal >>> 24 & 255, crcVal >>> 16 & 255, crcVal >>> 8 & 255, crcVal & 255]);
            const newChunk = new Uint8Array(8 + newLen + 4);
            newChunk.set(chunkHdr, 0);
            newChunk.set(newData, 8);
            newChunk.set(crcBytes, 8 + newLen);

            let out;
            if (replacePos >= 0) {
                const before = buf.subarray(0, replacePos);
                const after = buf.subarray(replacePos + replaceLen);
                out = new Uint8Array(before.length + newChunk.length + after.length);
                out.set(before, 0);
                out.set(newChunk, before.length);
                out.set(after, before.length + newChunk.length);
            } else if (iendPos >= 0) {
                const before = buf.subarray(0, iendPos);
                const after = buf.subarray(iendPos);
                out = new Uint8Array(before.length + newChunk.length + after.length);
                out.set(before, 0);
                out.set(newChunk, before.length);
                out.set(after, before.length + newChunk.length);
            } else {
                return pngBase64;
            }
            return uint8ToBase64(out);
        } catch (e) {
            console.warn('[NAI Bridge] pngInjectTextChunk failed:', e);
            return pngBase64;
        }
    }

    function pngFinalize(pngBase64, negative, meta) {
        let out = pngInjectUc(pngBase64, negative);
        const flexyPayload = buildFlexyPayload(meta);
        if (flexyPayload) {
            const naiphoneText = jsonStringifyAsciiUnicode(flexyPayload);
            out = pngPatchCommentJson(out, (obj) => {
                obj.NAIPhone = flexyPayload;
                return obj;
            });
            out = pngInjectTextChunk(out, 'NAIPhone', naiphoneText);
            dbg('pngFinalize: NAIPhone flexyPrompt len=' + (flexyPayload.flexyPrompt || '').length);
        } else {
            dbg('pngFinalize: no flexy payload for msgId=' + String(meta && meta.msgId || '').slice(0, 8));
        }
        return out;
    }

    // ── Indexed PNG compression (palette quantize + zlib — TinyPNG-style size reduction) ──
    const AVATAR_PNG_SIZE = 128;
    const AVATAR_PNG_MAX_BYTES = 300 * 1024;
    /** AVATAR-INDEX-PNG: set true to enable palette indexed compression (quantizeRgbaToIndexed). */
    const AVATAR_PNG_INDEXED_COLOR_QUANTIZE = false;

    function writeU32BE(buf, off, val) {
        buf[off] = (val >>> 24) & 255;
        buf[off + 1] = (val >>> 16) & 255;
        buf[off + 2] = (val >>> 8) & 255;
        buf[off + 3] = val & 255;
    }

    function pngChunkBytes(type, data) {
        const len = data.length;
        const out = new Uint8Array(12 + len);
        writeU32BE(out, 0, len);
        out[4] = type.charCodeAt(0);
        out[5] = type.charCodeAt(1);
        out[6] = type.charCodeAt(2);
        out[7] = type.charCodeAt(3);
        out.set(data, 8);
        const crcVal = crc32(out.subarray(4, 8 + len));
        writeU32BE(out, 8 + len, crcVal);
        return out;
    }

    async function zlibDeflateBytes(raw) {
        if (typeof CompressionStream === 'undefined') {
            throw new Error('CompressionStream unavailable');
        }
        const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    function resizeSourceToRgba(pngBase64, targetSize) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                try {
                    let src = img;
                    let sw = img.naturalWidth || img.width;
                    let sh = img.naturalHeight || img.height;
                    let c, ctx;
                    while (sw > targetSize * 2 || sh > targetSize * 2) {
                        const nw = Math.max(Math.ceil(sw / 2), targetSize);
                        const nh = Math.max(Math.ceil(sh / 2), targetSize);
                        c = document.createElement('canvas');
                        c.width = nw;
                        c.height = nh;
                        ctx = c.getContext('2d');
                        ctx.imageSmoothingEnabled = true;
                        ctx.imageSmoothingQuality = 'high';
                        ctx.drawImage(src, 0, 0, nw, nh);
                        src = c;
                        sw = nw;
                        sh = nh;
                    }
                    const final = document.createElement('canvas');
                    final.width = targetSize;
                    final.height = targetSize;
                    const fctx = final.getContext('2d');
                    fctx.imageSmoothingEnabled = true;
                    fctx.imageSmoothingQuality = 'high';
                    fctx.drawImage(src, 0, 0, targetSize, targetSize);
                    const id = fctx.getImageData(0, 0, targetSize, targetSize);
                    resolve({ rgba: id.data, w: targetSize, h: targetSize });
                } catch (e) { reject(e); }
            };
            img.onerror = () => reject(new Error('avatar resize failed'));
            img.src = 'data:image/png;base64,' + pngBase64;
        });
    }

    function nearestPaletteIndex(r, g, b, palette, count) {
        let best = 0;
        let bestD = Infinity;
        for (let i = 0; i < count; i++) {
            const o = i * 3;
            const dr = r - palette[o];
            const dg = g - palette[o + 1];
            const db = b - palette[o + 2];
            const d = dr * dr + dg * dg + db * db;
            if (d < bestD) { bestD = d; best = i; }
        }
        return best;
    }

    function pixelSaturation(r, g, b) {
        const max = Math.max(r, g, b);
        if (max <= 0) return 0;
        const min = Math.min(r, g, b);
        return (max - min) / max;
    }

    function pixelChroma(r, g, b) {
        return Math.max(r, g, b) - Math.min(r, g, b);
    }

    function colorDistSq(r1, g1, b1, r2, g2, b2) {
        const dr = r1 - r2;
        const dg = g1 - g2;
        const db = b1 - b2;
        return dr * dr + dg * dg + db * db;
    }

    function paletteColorTooClose(r, g, b, palette, count, minDistSq) {
        for (let i = 0; i < count; i++) {
            const o = i * 3;
            if (colorDistSq(r, g, b, palette[o], palette[o + 1], palette[o + 2]) < minDistSq) return true;
        }
        return false;
    }

    function quantizeRgbaToIndexed(rgba, w, h, maxColors) {
        const n = w * h;
        const bucketCount = new Map();
        const bucketRgb = new Map();
        const bucketAccentScore = new Map();
        for (let i = 0; i < n; i++) {
            const o = i * 4;
            const r = rgba[o];
            const g = rgba[o + 1];
            const b = rgba[o + 2];
            const br = r >> 3;
            const bg = g >> 3;
            const bb = b >> 3;
            const key = (br << 10) | (bg << 5) | bb;
            bucketCount.set(key, (bucketCount.get(key) || 0) + 1);
            if (!bucketRgb.has(key)) bucketRgb.set(key, { sr: 0, sg: 0, sb: 0, n: 0 });
            const acc = bucketRgb.get(key);
            acc.sr += r;
            acc.sg += g;
            acc.sb += b;
            acc.n += 1;
            const sat = pixelSaturation(r, g, b);
            const chroma = pixelChroma(r, g, b);
            if (sat > 0.16 || chroma > 24) {
                bucketAccentScore.set(key, (bucketAccentScore.get(key) || 0) + 1 + sat * 10 + chroma * 0.08);
            }
        }

        const palette = new Uint8Array(maxColors * 3);
        const keyToIdx = new Map();
        let colorCount = 0;
        const accentBudget = Math.min(
            Math.max(28, Math.floor(maxColors * 0.24)),
            Math.max(0, maxColors - 12)
        );

        const addBucketColor = (key, minDistSq) => {
            if (colorCount >= maxColors || keyToIdx.has(key)) return false;
            const acc = bucketRgb.get(key);
            if (!acc || !acc.n) return false;
            const r = Math.round(acc.sr / acc.n);
            const g = Math.round(acc.sg / acc.n);
            const b = Math.round(acc.sb / acc.n);
            if (paletteColorTooClose(r, g, b, palette, colorCount, minDistSq)) return false;
            const idx = colorCount++;
            palette[idx * 3] = r;
            palette[idx * 3 + 1] = g;
            palette[idx * 3 + 2] = b;
            keyToIdx.set(key, idx);
            return true;
        };

        const accentSorted = [...bucketAccentScore.entries()].sort((a, b) => b[1] - a[1]);
        for (const [key] of accentSorted) {
            if (colorCount >= accentBudget) break;
            addBucketColor(key, 640);
        }

        const freqSorted = [...bucketCount.entries()].sort((a, b) => b[1] - a[1]);
        for (const [key] of freqSorted) {
            if (colorCount >= maxColors) break;
            addBucketColor(key, 256);
        }

        const indices = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
            const o = i * 4;
            const r = rgba[o];
            const g = rgba[o + 1];
            const b = rgba[o + 2];
            indices[i] = nearestPaletteIndex(r, g, b, palette, colorCount);
        }
        return { indices, palette, colorCount };
    }

    async function buildIndexedPng(width, height, indices, palette, paletteSize) {
        const ihdr = new Uint8Array(13);
        writeU32BE(ihdr, 0, width);
        writeU32BE(ihdr, 4, height);
        ihdr[8] = 8;
        ihdr[9] = 3;
        ihdr[10] = 0;
        ihdr[11] = 0;
        ihdr[12] = 0;
        const plte = palette.subarray(0, paletteSize * 3);
        const rowLen = 1 + width;
        const raw = new Uint8Array(rowLen * height);
        for (let y = 0; y < height; y++) {
            const rowOff = y * rowLen;
            raw[rowOff] = 0;
            raw.set(indices.subarray(y * width, (y + 1) * width), rowOff + 1);
        }
        const compressed = await zlibDeflateBytes(raw);
        const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
        const chunks = [
            signature,
            pngChunkBytes('IHDR', ihdr),
            pngChunkBytes('PLTE', plte),
            pngChunkBytes('IDAT', compressed),
            pngChunkBytes('IEND', new Uint8Array(0))
        ];
        let total = 0;
        for (const c of chunks) total += c.length;
        const out = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) { out.set(c, off); off += c.length; }
        return out;
    }

    function canvasPng256Fallback(pngBase64) {
        return resizeSourceToRgba(pngBase64, AVATAR_PNG_SIZE).then(({ rgba, w, h }) => {
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
            return c.toDataURL('image/png').split(',')[1];
        });
    }

    async function encodeCompressedAvatarPng256(pngBase64, maxBytes) {
        // AVATAR-INDEX-PNG: indexed palette compression disabled — truecolor 128×128 PNG via canvas.
        // Re-enable: AVATAR_PNG_INDEXED_COLOR_QUANTIZE = true (quantizeRgbaToIndexed + buildIndexedPng below).
        if (!AVATAR_PNG_INDEXED_COLOR_QUANTIZE) {
            return canvasPng256Fallback(pngBase64);
        }
        const limit = maxBytes || AVATAR_PNG_MAX_BYTES;
        try {
            const { rgba, w, h } = await resizeSourceToRgba(pngBase64, AVATAR_PNG_SIZE);
            let best = null;
            for (const maxColors of [256, 192, 128, 96, 64, 48, 32]) {
                const q = quantizeRgbaToIndexed(rgba, w, h, maxColors);
                const buf = await buildIndexedPng(w, h, q.indices, q.palette, q.colorCount);
                if (!best || buf.length < best.length) best = buf;
                if (buf.length <= limit) {
                    dbg('avatar png indexed colors=' + q.colorCount + ' bytes=' + buf.length);
                    return uint8ToBase64(buf);
                }
            }
            if (best) {
                dbg('avatar png indexed best bytes=' + best.length);
                return uint8ToBase64(best);
            }
        } catch (e) {
            dbg('avatar indexed png failed: ' + e);
        }
        dbg('avatar png fallback canvas encode');
        return canvasPng256Fallback(pngBase64);
    }

    // ── JPEG comment metadata patch ─────────────────────────────────────────
    // Injects a COM segment (FF FE) right after SOI (FF D8).
    // Used for avatar/wallpaper JPEG downloads so generation params travel with the file.
    function jpegInjectComment(jpegBase64, commentText) {
        if (!commentText) return jpegBase64;
        try {
            const buf = base64ToUint8(jpegBase64);
            if (buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) return jpegBase64;

            const enc = new TextEncoder();
            let data = enc.encode(commentText);
            const maxData = 65533; // segment length field includes 2 bytes for length
            if (data.length > maxData) data = data.subarray(0, maxData);

            const segLen = data.length + 2;
            const seg = new Uint8Array(4 + data.length);
            seg[0] = 0xFF;
            seg[1] = 0xFE;
            seg[2] = (segLen >>> 8) & 255;
            seg[3] = segLen & 255;
            seg.set(data, 4);

            const out = new Uint8Array(2 + seg.length + (buf.length - 2));
            out.set(buf.subarray(0, 2), 0);
            out.set(seg, 2);
            out.set(buf.subarray(2), 2 + seg.length);
            return uint8ToBase64(out);
        } catch (e) {
            console.warn('[NAI Bridge] jpegInjectComment failed:', e);
            return jpegBase64;
        }
    }

    // ── JPEG EXIF metadata patch ───────────────────────────────────────────
    // Injects a minimal APP1 Exif segment containing the same JSON payload in:
    //   - ImageDescription (IFD0)
    //   - UserComment (Exif IFD)
    // This mirrors the metadata JSON we preserve in PNG Comment/tEXt and JPEG COM.
    function jpegInjectExif(jpegBase64, exifText) {
        if (!exifText) return jpegBase64;
        try {
            const buf = base64ToUint8(jpegBase64);
            if (buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) return jpegBase64;

            const enc = new TextEncoder();
            const asciiPrefix = new Uint8Array([0x41, 0x53, 0x43, 0x49, 0x49, 0x00, 0x00, 0x00]); // ASCII\0\0\0
            let textBytes = enc.encode(exifText);

            const buildExifPayload = (payloadBytes) => {
                const descBytes = new Uint8Array(payloadBytes.length + 1);
                descBytes.set(payloadBytes, 0);
                descBytes[descBytes.length - 1] = 0;

                const userBytes = new Uint8Array(asciiPrefix.length + payloadBytes.length);
                userBytes.set(asciiPrefix, 0);
                userBytes.set(payloadBytes, asciiPrefix.length);

                const TIFF_HEADER_LEN = 8;
                const IFD0_LEN = 2 + (2 * 12) + 4;
                const EXIF_IFD_LEN = 2 + 12 + 4;
                const dataStart = TIFF_HEADER_LEN + IFD0_LEN + EXIF_IFD_LEN;
                const descOffset = dataStart;
                const userOffset = descOffset + descBytes.length;
                const exifIfdOffset = TIFF_HEADER_LEN + IFD0_LEN;

                const tiff = new Uint8Array(dataStart + descBytes.length + userBytes.length);
                const dv = new DataView(tiff.buffer);

                tiff[0] = 0x49; tiff[1] = 0x49;           // II
                dv.setUint16(2, 42, true);                // TIFF magic
                dv.setUint32(4, 8, true);                 // IFD0 offset

                dv.setUint16(8, 2, true);                 // IFD0 entry count

                // IFD0: ImageDescription
                dv.setUint16(10, 0x010E, true);           // tag
                dv.setUint16(12, 2, true);                // ASCII
                dv.setUint32(14, descBytes.length, true); // count
                dv.setUint32(18, descOffset, true);       // offset

                // IFD0: ExifIFDPointer
                dv.setUint16(22, 0x8769, true);           // tag
                dv.setUint16(24, 4, true);                // LONG
                dv.setUint32(26, 1, true);                // count
                dv.setUint32(30, exifIfdOffset, true);    // offset to Exif IFD

                dv.setUint32(34, 0, true);                // next IFD = none

                dv.setUint16(exifIfdOffset, 1, true);     // Exif IFD entry count

                // Exif IFD: UserComment
                dv.setUint16(exifIfdOffset + 2, 0x9286, true);                // tag
                dv.setUint16(exifIfdOffset + 4, 7, true);                     // UNDEFINED
                dv.setUint32(exifIfdOffset + 6, userBytes.length, true);      // count
                dv.setUint32(exifIfdOffset + 10, userOffset, true);           // offset

                dv.setUint32(exifIfdOffset + 14, 0, true);                    // next IFD = none

                tiff.set(descBytes, descOffset);
                tiff.set(userBytes, userOffset);

                const exifHeader = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]); // Exif\0\0
                const payload = new Uint8Array(exifHeader.length + tiff.length);
                payload.set(exifHeader, 0);
                payload.set(tiff, exifHeader.length);
                return payload;
            };

            let exifPayload = buildExifPayload(textBytes);
            const maxPayload = 65533; // APP1 length includes 2-byte length field
            if (exifPayload.length > maxPayload) {
                const hardCap = Math.max(0, Math.floor((maxPayload - 6 - 56 - 8 - 1) / 2));
                textBytes = textBytes.subarray(0, hardCap);
                exifPayload = buildExifPayload(textBytes);
            }
            if (exifPayload.length > maxPayload) return jpegBase64;

            const segLen = exifPayload.length + 2;
            const seg = new Uint8Array(4 + exifPayload.length);
            seg[0] = 0xFF;
            seg[1] = 0xE1; // APP1
            seg[2] = (segLen >>> 8) & 255;
            seg[3] = segLen & 255;
            seg.set(exifPayload, 4);

            const out = new Uint8Array(2 + seg.length + (buf.length - 2));
            out.set(buf.subarray(0, 2), 0);
            out.set(seg, 2);
            out.set(buf.subarray(2), 2 + seg.length);
            return uint8ToBase64(out);
        } catch (e) {
            console.warn('[NAI Bridge] jpegInjectExif failed:', e);
            return jpegBase64;
        }
    }

    // 8.4.21: the preview of a card whose meta has keepAlpha stays a PNG, so a
    // transparent background stays transparent. The preview code still names the
    // field "jpegBase64", but previewSrc labels each preview by its real format.
    // 8.4.21: the phone setting "Keep photos as PNG" does the same for every
    // picture. The script sends it in the hidden part "nai-bridge-keep-png"
    // ("png:on" / "png:off"). The bridge remembers the last value in this
    // browser, so a screen without the part keeps the choice.
    const KEEP_PNG_KEY = 'naiphone_keep_png_v1';
    let _keepPng = (() => { try { return localStorage.getItem(KEEP_PNG_KEY) === '1'; } catch (_) { return false; } })();
    setInterval(() => {
        try {
            const el = document.querySelector('[data-partid="nai-bridge-keep-png"]');
            if (!el) return;
            const v = String(el.textContent || '').trim();
            if (v !== 'png:on' && v !== 'png:off') return;
            const on = v === 'png:on';
            if (on === _keepPng) return;
            _keepPng = on;
            localStorage.setItem(KEEP_PNG_KEY, on ? '1' : '0');
            dbg('keep PNG previews: ' + on);
        } catch (_) {}
    }, 2000);

    // 8.4.27: contact pictures as WebP. NovelAI's api.v1.file.prompt makes a hidden
    // <input type=file>, copies the script's "accept" value onto it, and reads
    // input.files in its own "change" listener on the input. With the phone
    // setting "Convert uploaded contact pictures to WebP" on, the script adds
    // ".naiphone-webp" to "accept" for contact picture uploads. This listener on
    // window, capture phase, runs before NovelAI's listener: it stops the first
    // "change", puts a WebP copy of the file on the input, then fires "change"
    // again for NovelAI. The file stays as it is when the browser cannot make
    // WebP (Safari returns a PNG instead), when the WebP copy is not smaller, for
    // GIF (WebP from a canvas loses the animation) and for SVG.
    const WEBP_ACCEPT_MARK = '.naiphone-webp';
    const WEBP_QUALITY = 0.85;
    function fileToWebp(file) {
        return new Promise((resolve) => {
            const type = String(file.type || '').toLowerCase();
            if (!type.startsWith('image/') || type === 'image/webp' || type === 'image/gif' || type === 'image/svg+xml') { resolve(file); return; }
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                try {
                    const c = document.createElement('canvas');
                    c.width = img.naturalWidth; c.height = img.naturalHeight;
                    c.getContext('2d').drawImage(img, 0, 0);
                    URL.revokeObjectURL(url);
                    c.toBlob((blob) => {
                        if (!blob || blob.type !== 'image/webp') { toast('This browser cannot make WebP, so the picture stays as it is', '#78350f'); resolve(file); return; }
                        if (blob.size >= file.size) { toast('WebP was not smaller, so the picture stays as it is', '#1a1a2e'); resolve(file); return; }
                        const name = String(file.name || 'picture').replace(/\.[^.]*$/, '') + '.webp';
                        toast('Picture as WebP: ' + Math.round(file.size / 1024) + ' KB to ' + Math.round(blob.size / 1024) + ' KB', '#166534');
                        resolve(new File([blob], name, { type: 'image/webp', lastModified: file.lastModified }));
                    }, 'image/webp', WEBP_QUALITY);
                } catch (e) { URL.revokeObjectURL(url); console.warn('[NAI Bridge] WebP conversion failed:', e); resolve(file); }
            };
            img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
            img.src = url;
        });
    }
    window.addEventListener('change', (e) => {
        const input = e.target;
        if (!input || input.nodeType !== 1 || String(input.tagName || '').toUpperCase() !== 'INPUT' || input.type !== 'file') return;
        if (!String(input.accept || '').split(',').some(a => a.trim() === WEBP_ACCEPT_MARK)) return;
        // The second "change" (fired below) goes through to NovelAI.
        if (input.dataset.naiWebp === 'done') return;
        const files = input.files;
        if (!files || files.length === 0) return;
        e.stopImmediatePropagation();
        input.dataset.naiWebp = 'done';
        (async () => {
            try {
                const dt = new DataTransfer();
                for (const f of Array.from(files)) dt.items.add(await fileToWebp(f));
                input.files = dt.files;
            } catch (err) { console.warn('[NAI Bridge] WebP upload swap failed:', err); }
            input.dispatchEvent(new Event('change'));
        })();
    }, true);

    // 8.4.43: convert existing contact pictures to WebP one at a time. The script
    // opens a small progress window with a hidden request text part
    // ("nai-webp-conv-req": JSON { job, seq, url }) and a hidden multiline text
    // input ("nai-webp-conv-res"). The bridge draws the data URL onto a canvas,
    // encodes it as WebP at WEBP_QUALITY, and writes the reply JSON back through
    // the prototype value setter so the script's onChange fires.
    function dataUrlToWebp(dataUrl) {
        return new Promise((resolve) => {
            const src = String(dataUrl || '').trim();
            if (!src.startsWith('data:image/')) { resolve({ status: 'error' }); return; }
            const img = new Image();
            img.onload = () => {
                try {
                    const c = document.createElement('canvas');
                    c.width = img.naturalWidth;
                    c.height = img.naturalHeight;
                    c.getContext('2d').drawImage(img, 0, 0);
                    c.toBlob((blob) => {
                        if (!blob || blob.type !== 'image/webp') { resolve({ status: 'unsupported' }); return; }
                        const reader = new FileReader();
                        reader.onload = () => {
                            const out = String(reader.result || '');
                            if (!/^data:image\/webp;base64,/i.test(out)) { resolve({ status: 'error' }); return; }
                            if (out.length >= src.length) { resolve({ status: 'not_smaller', before: src.length, after: out.length }); return; }
                            resolve({ status: 'ok', url: out, before: src.length, after: out.length });
                        };
                        reader.onerror = () => resolve({ status: 'error' });
                        reader.readAsDataURL(blob);
                    }, 'image/webp', WEBP_QUALITY);
                } catch (e) {
                    console.warn('[NAI Bridge] Batch WebP conversion failed:', e);
                    resolve({ status: 'error' });
                }
            };
            img.onerror = () => resolve({ status: 'error' });
            img.src = src;
        });
    }
    let _webpBatchBusy = false;
    let _webpBatchLastKey = '';
    setInterval(async () => {
        if (_webpBatchBusy) return;
        const reqEl = document.querySelector('[data-partid="nai-webp-conv-req"]');
        if (!reqEl) return;
        const raw = String(reqEl.textContent || '').trim();
        if (!raw) return;
        let req;
        try { req = JSON.parse(raw); } catch (_) { return; }
        if (!req || !req.job || typeof req.seq !== 'number' || !req.url) return;
        const key = req.job + ':' + req.seq;
        if (key === _webpBatchLastKey) return;
        _webpBatchBusy = true;
        _webpBatchLastKey = key;
        try {
            const result = await dataUrlToWebp(req.url);
            const resHost = document.querySelector('[data-partid="nai-webp-conv-res"]');
            const input = resHost && (resHost.matches('textarea,input') ? resHost : resHost.querySelector('textarea,input'));
            if (!input) return;
            const payload = JSON.stringify({ job: req.job, seq: req.seq, ...result });
            const proto = String(input.tagName || '').toUpperCase() === 'TEXTAREA'
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
            const desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && typeof desc.set === 'function') desc.set.call(input, payload);
            else input.value = payload;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        } catch (err) {
            console.warn('[NAI Bridge] Batch WebP reply failed:', err);
        } finally {
            _webpBatchBusy = false;
        }
    }, 150);

    // 8.4.28: import several scripts at once. NovelAI's Import button in the User
    // Scripts window lets you pick several files, but inside a story NovelAI keeps
    // only the last file while it asks "Where do you want to add this script?".
    // So when you pick 2 or more files there, the bridge stops NovelAI's "change"
    // and gives NovelAI one file at a time. For each file it waits until NovelAI's
    // prompts close. The first "To My Account" / "To This Story" prompt waits for
    // your click, and the bridge clicks the same button for every later file.
    // "Script Already Exists" with Upgrade or Replace: the bridge clicks it.
    // Downgrade, and any other prompt, waits for your click. A prompt counts as
    // the choice prompt by its English question, or else by its shape (exactly 2
    // buttons, each with an icon, a title and a description). NovelAI renders
    // "To My Account" as the first button and "To This Story" as the second, so
    // the bridge stores the button index, not the text.
    (function scriptBatchImport() {
        let _feeding = false;   // true while the bridge itself fires "change"
        let _running = false;
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
        const isElement = (el) => !!(el && el.nodeType === 1);
        const isFileInput = (el) => isElement(el) && String(el.tagName || '').toUpperCase() === 'INPUT' && el.type === 'file';
        const DIALOG_SEL = '[role="dialog"], [aria-modal="true"], dialog';
        const isImportBtn = (b) => {
            if (!isElement(b) || b.hasAttribute('data-nai-release-btn') || b.classList.contains('modal-close')) return false;
            const t = String(b.title || '').trim(), a = String(b.getAttribute('aria-label') || '').trim(), txt = String(b.textContent || '').trim();
            return /^import(\s+script)?$/i.test(t) || /^import(\s+script)?$/i.test(a) || /^import(\s+script)?$/i.test(txt);
        };
        const hasScriptsSections = (root) => {
            if (!isElement(root)) return false;
            const leaves = root.querySelectorAll('h1,h2,h3,div,span');
            for (let i = 0; i < leaves.length; i++) {
                const el = leaves[i];
                if (el.children.length) continue;
                const t = String(el.textContent || '').trim();
                if (t === 'Account Scripts' || t === 'Story Scripts') return true;
            }
            return false;
        };
        const isScriptsHost = (root) => isElement(root) && root !== document.body && root !== document.documentElement && root.id !== '__next'
            && !root.querySelector('.ProseMirror')
            && (!!root.querySelector('button[title="Import Script"], button[aria-label="Import Script"]') || hasScriptsSections(root));
        const scriptDialogOf = (el) => {
            if (!isElement(el)) return null;
            const d = el.closest('[role="dialog"]') || el.closest(DIALOG_SEL);
            if (d) return d;
            let cur = el.parentElement;
            while (cur && cur !== document.body && cur !== document.documentElement && cur.id !== '__next') {
                // Never climb from a page-level input into the story editor or an ancestor holding a modal.
                if (cur.querySelector('.ProseMirror') || cur.querySelector(DIALOG_SEL)) break;
                if (isScriptsHost(cur)) return cur;
                cur = cur.parentElement;
            }
            return null;
        };
        const isScriptInput = (el) => {
            if (!isFileInput(el)) return false;
            const host = scriptDialogOf(el);
            if (!host) return false;
            const acc = String(el.accept || '').trim();
            if (/naiscript/i.test(acc)) return true;
            return (!acc || acc === '*/*') && isScriptsHost(host);
        };
        const findImportButton = (host, input) => {
            if (!isElement(host)) return null;
            const direct = host.querySelector('button[title="Import Script"], button[aria-label="Import Script"]');
            if (direct) return direct;
            const byText = Array.from(host.querySelectorAll('button')).find(isImportBtn);
            if (byText) return byText;
            // Fallback for icon-only or browser-translated mobile buttons next to the file input.
            if (input && input.parentElement && input.parentElement !== host) {
                const isUsable = (b) => isElement(b) && String(b.tagName || '').toUpperCase() === 'BUTTON'
                    && !b.hasAttribute('data-nai-release-btn') && !b.classList.contains('modal-close');
                const sib = [input.previousElementSibling, input.nextElementSibling].find(isUsable);
                if (sib) return sib;
                const btns = Array.from(input.parentElement.querySelectorAll('button')).filter(isUsable);
                if (btns.length >= 1 && btns.length <= 3) return btns[0];
            }
            return null;
        };
        const findScriptInput = () => {
            const all = Array.from(document.querySelectorAll('input[type="file"]')).filter(isFileInput);
            // 1. Prefer explicit dialog input accepting .naiscript (exact desktop behavior).
            const exact = all.find(el => /naiscript/i.test(String(el.accept || '')) && !!(el.closest('[role="dialog"]') || el.closest(DIALOG_SEL)));
            if (exact) return exact;
            // 2. Android empty/*/* accept inside an explicit User Scripts dialog.
            const dlgEmpty = all.find(el => {
                const acc = String(el.accept || '').trim();
                const d = el.closest('[role="dialog"]') || el.closest(DIALOG_SEL);
                return (!acc || acc === '*/*') && d && isScriptsHost(d);
            });
            if (dlgEmpty) return dlgEmpty;
            // 3. Mobile non-dialog panel fallback.
            return all.find(isScriptInput) || null;
        };
        // Open NovelAI prompts: every visible dialog except the User Scripts window.
        const openPrompts = (host) => Array.from(document.querySelectorAll(DIALOG_SEL))
            .filter(d => d !== host && !d.contains(host) && !host.contains(d) && !d.querySelector('input[type="file"]') && String(d.innerText || '').trim());
        const isChoicePrompt = (d) => {
            const btns = d.querySelectorAll('button');
            if (btns.length !== 2) return false;
            return /where do you want to add this script/i.test(d.innerText || '')
                || Array.from(btns).every(b => b.children.length >= 3);
        };
        const isAutoConfirm = (d) => {
            const btns = d.querySelectorAll('button');
            const last = btns[btns.length - 1];
            return btns.length === 2 && /script already exists/i.test(d.innerText || '')
                && /^(upgrade|replace)$/i.test(String(last && last.textContent || '').trim());
        };
        // Resolves with the index of the button that you click in the prompt, or
        // -1 when the prompt closes without a click on one of its buttons.
        const waitUserChoice = (p) => new Promise((resolve) => {
            const btns = Array.from(p.querySelectorAll('button'));
            const onClick = (e) => {
                const i = btns.findIndex(b => b.contains(e.target));
                if (i >= 0) { cleanup(); resolve(i); }
            };
            const timer = setInterval(() => { if (!p.isConnected) { cleanup(); resolve(-1); } }, 200);
            function cleanup() { document.removeEventListener('click', onClick, true); clearInterval(timer); }
            document.addEventListener('click', onClick, true);
        });

        // 8.4.35: places (for the App Store) has one entry for each file: 0 = account,
        // 1 = story, or undefined = you choose. Returns true when every file went in.
        async function runBatch(host, files, places) {
            _running = true;
            let choice = -1;
            try {
                if (!places) toast(files.length === 1 ? 'Choose where the script goes' : 'Import of ' + files.length + ' scripts: choose where the first one goes', '#1e3a5f');
                else if (places.some(x => x === undefined)) toast('Choose where the app goes', '#1e3a5f');
                for (let n = 0; n < files.length; n++) {
                    const input = findScriptInput();
                    if (!host.isConnected || !input) { toast('Script import stopped: the User Scripts window closed', '#7f1d1d'); return false; }
                    const dt = new DataTransfer();
                    dt.items.add(files[n]);
                    _feeding = true;
                    try { input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); }
                    finally { _feeding = false; }
                    // Wait until this file's prompts close. A file with no prompt
                    // (outside a story, or a file that NovelAI rejects) waits 1.5 s.
                    let quiet = 0, seen = false;
                    for (;;) {
                        await sleep(150);
                        if (!host.isConnected) break;
                        const prompts = openPrompts(host);
                        if (prompts.length === 0) {
                            quiet += 150;
                            if (quiet >= (seen ? 600 : 1500)) break;
                            continue;
                        }
                        quiet = 0; seen = true;
                        const p = prompts[prompts.length - 1];
                        if (p.dataset.naiBatch === 'clicked') continue;
                        if (isChoicePrompt(p)) {
                            const place = places ? places[n] : undefined;
                            if (place !== undefined) {
                                p.dataset.naiBatch = 'clicked';
                                const btn = p.querySelectorAll('button')[place];
                                if (btn) btn.click();
                            } else if (choice < 0) {
                                p.dataset.naiBatch = 'clicked';
                                choice = await waitUserChoice(p);
                                if (choice < 0) { toast('Script import stopped: no place chosen', '#7f1d1d'); return false; }
                            } else {
                                p.dataset.naiBatch = 'clicked';
                                const btn = p.querySelectorAll('button')[choice];
                                if (btn) btn.click();
                            }
                        } else if (isAutoConfirm(p)) {
                            p.dataset.naiBatch = 'clicked';
                            const btns = p.querySelectorAll('button');
                            btns[btns.length - 1].click();
                        }
                    }
                }
                return true;
            } catch (e) {
                console.warn('[NAI Bridge] script import failed:', e);
                toast('Script import stopped: ' + String(e).slice(0, 80), '#7f1d1d');
                return false;
            } finally {
                _running = false;
            }
        }

        window.addEventListener('change', (e) => {
            if (_feeding) return;
            const input = e.target;
            if (!isScriptInput(input)) return;
            if (_running) {
                e.stopImmediatePropagation();
                toast('Wait until the script import ends', '#78350f');
                return;
            }
            const host = scriptDialogOf(input);
            const files = Array.from(input.files || []);
            if (files.some(isZip)) {
                e.stopImmediatePropagation();
                // Without this, the same zip a second time gives no "change".
                input.value = '';
                importZip(host, files);
                return;
            }
            if (files.length < 2) return;
            e.stopImmediatePropagation();
            runBatch(host, files).then((ok) => {
                if (ok) toast('Script import done: ' + files.length + ' files. A new script is off at first: tap the dot next to its name.', '#166534', 9000);
            });
        }, true);

        // 8.4.36: NovelAI's Import button also takes a .zip, for example the zip of a
        // full release. NovelAI itself cannot read a zip, and its file box does not
        // offer one. So the bridge adds ".zip" to "accept" just before the file box
        // opens (NovelAI clicks the hidden input), and the "change" listener above
        // keeps the zip away from NovelAI. The scripts in the zip go into the same
        // list as "Latest release" (showReleasePicker). Scripts that you pick beside
        // the zip go into that list too.
        const isZip = (f) => /\.zip$/i.test(f.name) || /^application\/(x-)?zip/i.test(f.type || '');
        window.addEventListener('click', (e) => {
            const el = e.target;
            if (isScriptInput(el) && el.accept && !/\.zip/i.test(el.accept)) el.accept += ',.zip';
        }, true);
        async function readZipScripts(files) {
            const found = [];
            let bridgeVersion = '', skipped = 0;
            const add = (path, text) => {
                const h = headerOf(text);
                if (h && h.id && h.name) found.push({ id: h.id, name: h.name, version: h.version, data: new File([text], path.split('/').pop(), { type: '' }) });
                else skipped++;
            };
            for (const f of files) {
                if (!isZip(f)) {
                    if (/\.naiscript$/i.test(f.name)) add(f.name, await f.text());
                    else skipped++;
                    continue;
                }
                if (typeof JSZip === 'undefined') throw new Error('the zip library did not load. Reload the page');
                let zip;
                try { zip = await JSZip.loadAsync(f); } catch (_) { throw new Error(f.name + ' is not a zip that the bridge can read'); }
                for (const z of Object.values(zip.files)) {
                    // macOS adds a "._" copy of each file, in the folder __MACOSX.
                    if (z.dir || /(^|\/)(__MACOSX\/|\._)/.test(z.name)) continue;
                    if (/\.naiscript$/i.test(z.name)) add(z.name, await z.async('string'));
                    else if (/bridge[^\/]*\.user\.js$/i.test(z.name)) {
                        const m = /@version\s+(\S+)/.exec((await z.async('string')).slice(0, 2000));
                        if (m) bridgeVersion = m[1];
                    }
                }
            }
            // Two versions of one script: only the newest one is in the list.
            const scripts = found.filter((s, i) => !found.some((o, j) => {
                if (j === i || o.id !== s.id || o.name !== s.name) return false;
                const d = cmpVer(o.version, s.version);
                return d > 0 || (d === 0 && j < i);
            }));
            sortScripts(scripts);
            return { scripts, bridgeVersion, skipped };
        }
        async function importZip(host, files) {
            if (_releaseBusy || _installBusy || document.querySelector('[data-nai-release-picker]')) { toast('Wait until the script import ends', '#78350f'); return; }
            _releaseBusy = true;
            try {
                const rel = await readZipScripts(files);
                if (!rel.scripts.length) throw new Error('there is no NovelAI script (.naiscript) in it');
                if (!host.isConnected) { toast('The User Scripts window is closed, so nothing was imported', '#78350f'); return; }
                showReleasePicker(host, { ...rel, zip: files.map(f => f.name).join(', ') });
            } catch (e) {
                console.warn('[NAI Bridge] zip import failed:', e);
                toast('Zip not imported: ' + String(e && e.message || e).slice(0, 160), '#7f1d1d', 9000);
            } finally { _releaseBusy = false; }
        }

        // 8.4.29: "Latest release" button under Import / New in the User Scripts
        // window. It reads the newest scripts from GitHub Pages (the workflow
        // .github/workflows/pages.yml puts them there, because the release files on
        // github.com send no CORS header). It imports the ticked ones through
        // runBatch above, so the first place prompt still waits for your click.
        // 8.4.31: latest.json has the list "scripts" ({ app, id, name, version,
        // file, release, needsNaiphone }), with the newest version of each script
        // from the full releases and the app releases (tools/pages-site.mjs). Only
        // the ticked files are downloaded, after the tap on Import.
        // A tick is on at first for a script that is in this window with a lower
        // version. If the window has no NAIPhone at all, the full NAIPhone is
        // ticked. Files with the same script ID (NAIPhone and NAIPhone Lite)
        // exclude each other, because the second one would replace the first.
        // 8.4.30: the phone page Settings > Updates holds up to three repos. The
        // script sends them in the hidden part "nai-bridge-update-repos" as
        // "repos:<address> <address> ...". The bridge tries them in this order and
        // uses the first one that answers. It remembers the last list in this
        // browser, because the phone can be closed while the window is open.
        // A nightly version is the last release plus the time of the commit: 9.1.11.20261219.1432.
        const isNightlyVersion = (v) => /^\d+\.\d+\.\d+\.\d{8}\.\d+$/.test(String(v || ''));
        const RELEASE_REPOS_KEY = 'naiphone_update_repos_v1';
        const RELEASE_REPOS_CUSTOM_KEY = 'naiphone_update_repos_custom_v1';
        const RELEASE_REPO_DEFAULTS = ['https://mpotts93.github.io/NAIPhone', 'https://kyrasrisven.github.io/NAIPhone'];
        // 8.4.41: tools/nightly-site.mjs writes '<PAGES>/nightly' here in the nightly bridge.
        // Fallback reads @updateURL/@downloadURL via GM_info or detects a nightly BRIDGE_VERSION
        // so nightly builds made before tools/nightly-site.mjs is updated on main still work.
        const NIGHTLY_REPO = '';
        const nightlyFromMeta = () => {
            try {
                const s = typeof GM_info !== 'undefined' && GM_info && GM_info.script;
                const u = String((s && (s.updateURL || s.downloadURL)) || '').trim();
                const m = /^(https:\/\/[^\s]+?\/nightly)\/latest\/[^/]+$/i.exec(u);
                return m ? m[1] : '';
            } catch (_) { return ''; }
        };
        const EFFECTIVE_NIGHTLY_REPO = NIGHTLY_REPO || nightlyFromMeta()
            || (isNightlyVersion(BRIDGE_VERSION) ? 'https://kyrasrisven.github.io/NAIPhone/nightly' : '');
        const BRIDGE_DEFAULT_REPOS = EFFECTIVE_NIGHTLY_REPO
            ? Array.from(new Set([EFFECTIVE_NIGHTLY_REPO, EFFECTIVE_NIGHTLY_REPO.replace(/\/nightly$/i, '')]))
            : RELEASE_REPO_DEFAULTS;
        const TRUSTED_RELEASE_REPOS = Array.from(new Set([...RELEASE_REPO_DEFAULTS, ...BRIDGE_DEFAULT_REPOS]));
        const sameRepoList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((u, i) => u === b[i]);
        const isBuiltinDefaultRepos = (list) => sameRepoList(list, RELEASE_REPO_DEFAULTS)
            || sameRepoList(list, BRIDGE_DEFAULT_REPOS)
            || (Array.isArray(list) && list.length === 2 && /\/nightly$/i.test(list[0])
                && list[0].replace(/\/nightly$/i, '') === list[1] && RELEASE_REPO_DEFAULTS.includes(list[1]));
        const resolveRepos = (list, custom) => {
            if (EFFECTIVE_NIGHTLY_REPO && !custom && sameRepoList(list, RELEASE_REPO_DEFAULTS)) return BRIDGE_DEFAULT_REPOS;
            return list;
        };
        const parseRepoPart = (v) => {
            const m = /^repos:(.*)$/.exec(String(v || '').trim());
            if (!m) return null;
            const parts = m[1].split(' ').filter(Boolean);
            const custom = parts.includes('custom');
            const list = parts.map(u => u.replace(/\/+$/, '')).filter(u => /^https:\/\/[^\s\/]+/i.test(u));
            return { list: Array.from(new Set(list)).slice(0, 3), custom };
        };
        let _lastRepoPart = '';
        const readRepoPart = () => {
            const el = document.querySelector('[data-partid="nai-bridge-update-repos"]');
            const v = el ? String(el.textContent || '').trim() : '';
            if (!v || v === _lastRepoPart) return;
            const parsed = parseRepoPart(v);
            if (!parsed) return;
            _lastRepoPart = v;
            try {
                if (parsed.custom || !isBuiltinDefaultRepos(parsed.list)) {
                    localStorage.setItem(RELEASE_REPOS_KEY, JSON.stringify(parsed.list));
                    if (parsed.custom) localStorage.setItem(RELEASE_REPOS_CUSTOM_KEY, '1');
                    else localStorage.removeItem(RELEASE_REPOS_CUSTOM_KEY);
                } else {
                    localStorage.removeItem(RELEASE_REPOS_KEY);
                    localStorage.removeItem(RELEASE_REPOS_CUSTOM_KEY);
                }
            } catch (_) {}
        };
        const releaseRepos = () => {
            const now = parseRepoPart(_lastRepoPart);
            if (now) return resolveRepos(now.list, now.custom);
            try {
                const a = JSON.parse(localStorage.getItem(RELEASE_REPOS_KEY) || 'null');
                if (Array.isArray(a)) {
                    const list = a.filter(u => typeof u === 'string' && /^https:\/\//i.test(u));
                    const custom = localStorage.getItem(RELEASE_REPOS_CUSTOM_KEY) === '1';
                    return resolveRepos(list, custom);
                }
            } catch (_) {}
            return BRIDGE_DEFAULT_REPOS;
        };
        const repoLabel = (u) => u.replace(/^https:\/\//i, '');
        const MAIN_SCRIPT_ID = 'chat-simulator-v3';
        const headerOf = (text) => {
            const m = /^\s*\/\*---\r?\n([\s\S]*?)---\*\//.exec(text);
            if (!m) return null;
            const g = (k) => {
                const r = new RegExp('^' + k + ':[ \\t]*(.*?)[ \\t]*\\r?$', 'm').exec(m[1]);
                return r ? r[1].replace(/^["']|["']$/g, '') : '';
            };
            return { id: g('id'), name: g('name'), version: g('version') };
        };
        const cmpVer = (a, b) => {
            const pa = String(a || '').split('.').map(n => parseInt(n, 10) || 0);
            const pb = String(b || '').split('.').map(n => parseInt(n, 10) || 0);
            for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
                const d = (pa[i] || 0) - (pb[i] || 0);
                if (d) return d > 0 ? 1 : -1;
            }
            return 0;
        };
        const sortScripts = (list) => list.sort((a, b) => (a.id === MAIN_SCRIPT_ID ? 0 : 1) - (b.id === MAIN_SCRIPT_ID ? 0 : 1) || a.name.localeCompare(b.name));
        // Name -> version of the scripts that the window lists, from the rows
        // "Name" + "v1.2.3 • Author".
        const installedScripts = (host) => {
            const out = new Map();
            host.querySelectorAll('div').forEach((el) => {
                if (el.children.length) return;
                const m = /^v(\S+) • /.exec(String(el.textContent || ''));
                const nameEl = m && el.previousElementSibling;
                if (nameEl) out.set(String(nameEl.textContent || '').trim(), m[1]);
            });
            return out;
        };
        async function loadRelease() {
            readRepoPart();
            const repos = releaseRepos();
            if (!repos.length) throw new Error('no repo is set in the phone, Settings > Updates');
            const failed = [];
            for (const repo of repos) {
                try {
                    return Object.assign(await loadReleaseFrom(repo + '/latest/'), { repo, failed });
                } catch (e) {
                    console.warn('[NAI Bridge] no release from ' + repo + ':', e);
                    failed.push(repo);
                }
            }
            throw new Error('no answer from ' + failed.map(repoLabel).join(', '));
        }
        async function loadReleaseInfo(base) {
            // A server that does not answer must not block the next repo.
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), 15000);
            try {
                const infoRes = await fetch(base + 'latest.json', { cache: 'no-store', signal: ctl.signal });
                if (!infoRes.ok) throw new Error('latest.json: HTTP ' + infoRes.status);
                return await infoRes.json();
            } finally { clearTimeout(timer); }
        }
        async function loadReleaseFrom(base) {
            const info = await loadReleaseInfo(base);
            const scripts = (Array.isArray(info.scripts) ? info.scripts : []).filter(x => x && x.id && x.name
                && /^\d+(\.\d+)*$/.test(String(x.version)) && /^[\w.-]+\.naiscript$/i.test(String(x.file)));
            if (!scripts.length) throw new Error('latest.json: no scripts');
            sortScripts(scripts);
            return { base, info, scripts, bridgeVersion: String(info.bridgeVersion || '') };
        }
        async function downloadScript(base, s) {
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), 60000);
            try {
                const res = await fetch(base + s.file + '?v=' + s.version, { cache: 'no-store', signal: ctl.signal });
                if (!res.ok) throw new Error(s.file + ': HTTP ' + res.status);
                const text = await res.text();
                // Just after a release, the server can still send the older file.
                const h = headerOf(text);
                if (!h || h.id !== s.id || h.version !== s.version) throw new Error(s.file + ' is not version ' + s.version + ' yet. Try again in a few minutes');
                return new File([text], s.file, { type: '' });
            } finally { clearTimeout(timer); }
        }
        // rel: the newest versions from a repo (loadRelease), or the scripts of a zip
        // (importZip: rel.zip is the file name, and each script holds its file in "data").
        function showReleasePicker(host, rel) {
            // 8.4.42: a zip that you picked yourself shows everything.
            const hideAdult = !rel.zip && adultApps() !== 'show' && rel.scripts.some(s => s.adultOnly === true);
            if (hideAdult) rel = { ...rel, scripts: rel.scripts.filter(s => s.adultOnly !== true) };
            const have = installedScripts(host);
            const ov = document.createElement('div');
            ov.setAttribute('data-nai-release-picker', '1');
            ov.style.cssText = 'position:fixed;inset:0;z-index:1000000;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;';
            const box = document.createElement('div');
            box.style.cssText = 'background:#1a1a2e;color:#fff;border-radius:10px;padding:16px;max-width:520px;width:92vw;max-height:85vh;overflow:auto;font-size:14px;box-shadow:0 4px 24px rgba(0,0,0,0.7);';
            const title = document.createElement('div');
            title.textContent = rel.zip ? 'Scripts in the zip: choose the ones to import' : 'Newest versions: choose the scripts';
            title.style.cssText = 'font-weight:700;font-size:16px;margin-bottom:6px;';
            box.appendChild(title);
            const src = document.createElement('div');
            src.style.cssText = 'opacity:0.75;font-size:12px;margin-bottom:6px;line-height:1.4;';
            src.textContent = rel.zip
                ? 'From ' + rel.zip + '.' + (rel.skipped ? ' Not in this list: ' + rel.skipped + (rel.skipped === 1 ? ' file that is' : ' files that are') + ' not a NovelAI script.' : '')
                : 'From ' + repoLabel(rel.repo) + '. Last full release: ' + (rel.info.name || rel.info.tag || 'unknown') + '.'
                + (rel.failed.length ? ' No answer from ' + rel.failed.map(repoLabel).join(', ') + '.' : '');
            box.appendChild(src);
            if (hideAdult && !adultApps()) {
                const a = document.createElement('div');
                a.style.cssText = src.style.cssText;
                a.textContent = 'Adult-only apps are not in this list. To see them, turn on adult content in NAIPhone and open the phone.';
                box.appendChild(a);
            }
            if (rel.bridgeVersion) {
                const b = document.createElement('div');
                b.style.cssText = 'opacity:0.75;font-size:12px;margin-bottom:10px;line-height:1.4;';
                const newer = cmpVer(rel.bridgeVersion, BRIDGE_VERSION) > 0;
                b.textContent = (rel.zip ? 'Bridge in the zip: ' : 'Newest bridge: ') + rel.bridgeVersion + ', yours: ' + BRIDGE_VERSION + '. '
                    + (!newer ? '' : rel.zip ? 'This import cannot update the bridge. Add the bridge file from the zip to Tampermonkey.' : 'To update: ');
                if (newer && !rel.zip) {
                    const a = document.createElement('a');
                    a.href = rel.base + 'NAIPhone-bridge.user.js';
                    a.target = '_blank';
                    a.rel = 'noopener';
                    a.textContent = 'install the new bridge';
                    a.style.color = '#93c5fd';
                    b.appendChild(a);
                }
                box.appendChild(b);
            }
            const rows = [];
            const anyMain = rel.scripts.some(s => s.id === MAIN_SCRIPT_ID && have.has(s.name));
            for (const s of rel.scripts) {
                const inst = have.get(s.name);
                const row = document.createElement('label');
                row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:5px 0;border-top:1px solid rgba(255,255,255,0.08);cursor:pointer;';
                const cb = document.createElement('input');
                cb.type = 'checkbox';
                // NovelAI's page style makes an input fill its row, so the size is set here.
                cb.style.cssText = 'width:16px;height:16px;min-width:16px;flex:0 0 16px;margin:0;';
                cb.checked = inst ? cmpVer(s.version, inst) > 0
                    : (!anyMain && s.id === MAIN_SCRIPT_ID && !/lite/i.test(s.name));
                const txt = document.createElement('span');
                txt.style.cssText = 'flex:1 1 auto;min-width:0;line-height:1.3;';
                txt.textContent = s.name + ' ' + s.version;
                const need = document.createElement('div');
                need.style.cssText = 'font-size:12px;color:#fbbf24;';
                txt.appendChild(need);
                const st = document.createElement('span');
                st.style.cssText = 'font-size:12px;opacity:0.7;white-space:nowrap;';
                st.textContent = !inst ? 'new' : cmpVer(s.version, inst) > 0 ? 'you have ' + inst : cmpVer(s.version, inst) < 0 ? 'you have ' + inst + ' (newer)' : 'up to date';
                row.append(cb, txt, st);
                box.appendChild(row);
                rows.push({ s, cb, need });
            }
            // 8.4.31: an app can need a newer NAIPhone (needsNaiphone in
            // apps/apps.json). The NAIPhone that counts is the one that you have
            // after the import: the ticked one, or else the one in this window.
            const mainVersion = () => {
                const ticked = rows.find(r => r.cb.checked && r.s.id === MAIN_SCRIPT_ID);
                if (ticked) return ticked.s.version;
                return rel.scripts.filter(s => s.id === MAIN_SCRIPT_ID && have.has(s.name)).map(s => have.get(s.name)).sort(cmpVer).pop() || '';
            };
            const unmet = (s) => !!s.needsNaiphone && cmpVer(mainVersion(), s.needsNaiphone) < 0;
            rows.forEach((r) => { if (unmet(r.s)) r.cb.checked = false; });
            // 8.4.36: a zip with apps only, and nothing to update: you picked it for its new scripts.
            if (rel.zip && !rows.some(r => r.cb.checked) && !rel.scripts.some(s => s.id === MAIN_SCRIPT_ID)) {
                rows.forEach((r, i) => { r.cb.checked = !have.has(r.s.name) && !rows.slice(0, i).some(o => o.s.id === r.s.id && o.cb.checked); });
            }
            const btnRow = document.createElement('div');
            btnRow.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:12px;';
            const mk = (label, bg) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.textContent = label;
                b.style.cssText = 'padding:6px 14px;border-radius:6px;border:1px solid rgba(255,255,255,0.3);background:' + bg + ';color:#fff;cursor:pointer;font-size:14px;';
                return b;
            };
            const cancel = mk('Cancel', 'transparent');
            const go = mk('', '#166534');
            let loading = false;
            const refresh = () => {
                const n = rows.filter(r => r.cb.checked).length;
                go.textContent = loading ? 'Loading…' : 'Import ' + n;
                go.disabled = loading || n === 0;
                go.style.opacity = go.disabled ? '0.5' : '1';
                rows.forEach((r) => {
                    r.cb.disabled = loading;
                    r.need.textContent = unmet(r.s) ? 'Needs NAIPhone ' + r.s.needsNaiphone + ' or newer' : '';
                });
            };
            rows.forEach((r) => r.cb.addEventListener('change', () => {
                if (r.cb.checked) rows.forEach(o => { if (o !== r && o.s.id === r.s.id) o.cb.checked = false; });
                refresh();
            }));
            refresh();
            const close = () => ov.remove();
            cancel.addEventListener('click', close);
            ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
            go.addEventListener('click', async () => {
                if (loading) return;
                if (_running) { toast('Wait until the script import ends', '#78350f'); return; }
                const picked = rows.filter(r => r.cb.checked).map(r => r.s);
                if (!picked.length) return;
                loading = true;
                refresh();
                let files;
                try {
                    files = rel.zip ? picked.map(s => s.data) : await Promise.all(picked.map(s => downloadScript(rel.base, s)));
                } catch (e) {
                    // Nothing is imported, so a failed download leaves no mixed versions.
                    console.warn('[NAI Bridge] script download failed:', e);
                    toast('Download failed: ' + String(e && e.message || e).slice(0, 160), '#7f1d1d');
                    loading = false;
                    refresh();
                    return;
                }
                // Cancel during the download, or a closed User Scripts window.
                if (!ov.isConnected) return;
                close();
                if (!host.isConnected) { toast('The User Scripts window is closed, so nothing was imported', '#78350f'); return; }
                if (_running) { toast('Wait until the script import ends', '#78350f'); return; }
                const before = scriptRows(host);
                if (await runBatch(host, files)) await switchOnNew(host, picked, before);
            });
            btnRow.append(cancel, go);
            box.appendChild(btnRow);
            ov.appendChild(box);
            document.body.appendChild(ov);
        }
        // 8.4.37: looks for updates in the repos of the list (loadRelease), every 4 hours,
        // or every 5 minutes with a nightly build. The newest versions stay in this browser,
        // so a reload or a second tab asks no new question. After no answer, the next try
        // comes after an hour at most.
        const UPDATE_CHECK_KEY = 'naiphone_update_check_v1';
        const UPDATE_DISMISS_KEY = 'naiphone_update_dismissed_v1';
        const UPDATE_CHECK_MS = 4 * 60 * 60 * 1000, UPDATE_NIGHTLY_MS = 5 * 60 * 1000, UPDATE_RETRY_MS = 60 * 60 * 1000;
        const readStored = (key) => {
            try { const o = JSON.parse(localStorage.getItem(key) || 'null'); return o && typeof o === 'object' ? o : null; } catch (_) { return null; }
        };
        const writeStored = (key, o) => { try { localStorage.setItem(key, JSON.stringify(o)); } catch (_) {} };
        // The versions in this story, from the hidden part of the phone:
        // "versions:main=9.1.12 mapr=1.0.58" ("lite" in place of "main" in NAIPhone Lite).
        // null when the phone is closed, or older than 9.1.12.
        let _seenNightly = false;
        const phoneVersions = () => {
            const el = document.querySelector('[data-partid="nai-bridge-versions"]');
            const m = /^versions:(.+)$/.exec(el ? String(el.textContent || '').trim() : '');
            if (!m) return null;
            const out = {};
            for (const w of m[1].split(' ')) { const i = w.indexOf('='); if (i > 0) out[w.slice(0, i)] = w.slice(i + 1); }
            _seenNightly = isNightlyVersion(out.main || out.lite);
            if ((out.adult === 'hide' || out.adult === 'show') && out.adult !== _adultSeen) {
                _adultSeen = out.adult;
                try { localStorage.setItem(ADULT_APPS_KEY, _adultSeen); } catch (_) {}
            }
            return out;
        };
        // 8.4.42: 'show' or 'hide' for adult-only apps, as the App Store of the phone does
        // ("adult=" in the part above). The User Scripts window also opens with no phone open,
        // so the last value stays: first of this tab, then of this browser. '' = not known yet
        // (no phone with NAIPhone 9.1.12+ was open), which counts as 'hide'.
        const ADULT_APPS_KEY = 'naiphone_adult_apps_v1';
        let _adultSeen = '';
        const adultApps = () => {
            phoneVersions();
            if (_adultSeen) return _adultSeen;
            try { const v = localStorage.getItem(ADULT_APPS_KEY); return v === 'show' || v === 'hide' ? v : ''; } catch (_) { return ''; }
        };
        let _updateBusy = false;
        async function updateCheck() {
            if (_updateBusy || document.hidden) return;
            readRepoPart();
            phoneVersions();
            const repos = releaseRepos().join(' ');
            if (!repos) return;
            let c = readStored(UPDATE_CHECK_KEY);
            if (c && c.repos !== repos) c = null;
            if (c) {
                const period = !!EFFECTIVE_NIGHTLY_REPO || _seenNightly || c.nightly ? UPDATE_NIGHTLY_MS : UPDATE_CHECK_MS;
                const age = Date.now() - c.at;
                if (age >= 0 && age < (c.failed ? Math.min(period, UPDATE_RETRY_MS) : period)) return;
            }
            try { await askForUpdates(c, repos); } catch (_) {}
        }
        // Asks the repos now, and keeps the answer. c: the last answer, which stays after a failure.
        async function askForUpdates(c, repos) {
            _updateBusy = true;
            // Before the download, so that a second tab does not ask too.
            writeStored(UPDATE_CHECK_KEY, { ...c, repos, at: Date.now(), failed: true });
            try {
                const rel = await loadRelease();
                const now = {
                    repos, at: Date.now(), base: rel.base, repo: rel.repo, bridge: rel.bridgeVersion,
                    nightly: rel.scripts.some(s => isNightlyVersion(s.version)) || /\/nightly$/i.test(rel.repo),
                    scripts: rel.scripts.map(s => ({ id: s.id, app: String(s.app || ''), name: s.name, version: s.version, needs: String(s.needsNaiphone || '') }))
                };
                writeStored(UPDATE_CHECK_KEY, now);
                return now;
            } finally { _updateBusy = false; }
        }
        // 8.4.38: the "Check now" button in the phone, Settings > Updates. It does not wait for
        // the timer, always says what it found, and shows updates that you hid with ✕ again.
        const CHECK_NOW_PART = 'nai-update-check-now';
        let _checkNowBusy = false;
        async function checkNow() {
            if (_checkNowBusy) return;
            _checkNowBusy = true;
            try {
                toast('Looking for updates…', '#1e3a5f', 2000);
                while (_updateBusy) await sleep(100);
                readRepoPart();
                const repos = releaseRepos().join(' ');
                const last = readStored(UPDATE_CHECK_KEY);
                const c = await askForUpdates(last && last.repos === repos ? last : null, repos);
                try { localStorage.removeItem(UPDATE_DISMISS_KEY); } catch (_) {}
                const list = pendingUpdates(c);
                if (list.length) toast((list.length === 1 ? 'Update available: ' : list.length + ' updates available: ')
                    + list.map(u => u.label + ' ' + u.version + ' (you have ' + u.have + ')').join(', ')
                    + '. The home screen of the phone has the button for it.', '#166534', 10000);
                else toast('Everything is up to date.', '#166534', 6000);
            } catch (e) {
                toast('Cannot look for updates: ' + String(e && e.message || e).slice(0, 160), '#7f1d1d', 10000);
            } finally { _checkNowBusy = false; }
        }
        // What can be updated now: [{ key, label, version, have }]. The bridge comes last.
        function pendingUpdates(c) {
            const out = [];
            const have = phoneVersions();
            if (have) {
                const kind = have.lite ? 'lite' : 'main', mine = have[kind];
                const main = c.scripts.filter(s => s.id === MAIN_SCRIPT_ID && /lite/i.test(s.name) === !!have.lite).map(s => s.version).sort(cmpVer).pop() || '';
                if (mine && cmpVer(main, mine) > 0) out.push({ key: kind, label: 'NAIPhone', version: main, have: mine });
                const mainThen = [main, mine || ''].sort(cmpVer).pop();
                for (const s of c.scripts) {
                    // An app that needs a NAIPhone that is not out yet cannot be updated.
                    if (!s.app || !have[s.app] || cmpVer(s.version, have[s.app]) <= 0 || (s.needs && cmpVer(mainThen, s.needs) < 0)) continue;
                    out.push({ key: s.app, label: s.name.replace(/^NAIPhone ExtApp\s+\S\s+/, ''), version: s.version, have: have[s.app] });
                }
            }
            if (/^\d+(\.\d+)+$/.test(c.bridge || '') && cmpVer(c.bridge, BRIDGE_VERSION) > 0) out.push({ key: 'bridge', label: 'Bridge', version: c.bridge, have: BRIDGE_VERSION });
            return out;
        }
        // The notification lies over the home screen of the phone, inside the window frame,
        // like the full page button. NovelAI draws the screens again and again, so nothing
        // goes into the screens themselves. ✕ hides these versions. A newer one shows again.
        // Its place is over the big clock: below the profile and menu buttons (about 40px), and
        // above the app icons. The status bar shows the time too.
        function placeUpdateNotice(box, frame, icon) {
            let body = icon.parentElement;
            while (body && body !== frame && !/auto|scroll/.test(getComputedStyle(body).overflowY)) body = body.parentElement;
            if (!body) return;
            const f = frame.getBoundingClientRect(), b = body.getBoundingClientRect();
            const w = Math.min(b.width - 24, 420);
            const set = (k, v) => { if (box.style[k] !== v) box.style[k] = v; };
            set('width', Math.round(w) + 'px');
            set('left', Math.round(b.left - f.left - frame.clientLeft + (b.width - w) / 2) + 'px');
            set('top', Math.round(b.top - f.top - frame.clientTop + 44) + 'px');
        }
        let _bridgeInstallFor = '';
        function drawUpdateNotice() {
            const old = document.querySelector('[data-nai-update-notice]');
            const c = readStored(UPDATE_CHECK_KEY);
            const icon = document.querySelector('[data-partid^="chat-sim-home-app-icon-"]');
            const frame = icon && !_installBusy && c && Array.isArray(c.scripts) ? fitFrame() : null;
            const list = frame && frame.contains(icon) ? pendingUpdates(c) : [];
            const hidden = readStored(UPDATE_DISMISS_KEY) || {};
            if (!list.some(u => hidden[u.key] !== u.version)) { if (old) old.remove(); return; }
            const sig = JSON.stringify([list, _bridgeInstallFor]);
            if (old && old.parentElement === frame && old.__naiSig === sig) { placeUpdateNotice(old, frame, icon); return; }
            if (old) old.remove();
            const box = document.createElement('div');
            box.__naiSig = sig;
            box.setAttribute('data-nai-update-notice', '1');
            box.style.cssText = 'position:absolute;z-index:4;box-sizing:border-box;display:flex;align-items:center;gap:8px;padding:7px 8px 7px 11px;border-radius:13px;background:#181a2c;color:#fff;font-size:12px;line-height:1.35;box-shadow:0 3px 14px rgba(0,0,0,0.5);';
            // A drag on the notification must not move the window.
            box.addEventListener('mousedown', (e) => e.stopPropagation());
            const txt = document.createElement('div');
            txt.style.cssText = 'flex:1 1 auto;min-width:0;';
            const head = document.createElement('div');
            head.style.fontWeight = '700';
            head.textContent = '🔄 ' + (list.length === 1 ? 'Update available' : list.length + ' updates available');
            const names = document.createElement('div');
            names.style.cssText = 'opacity:0.8;font-size:11px;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;';
            const bridge = list.find(u => u.key === 'bridge');
            names.textContent = bridge && _bridgeInstallFor === bridge.version ? 'Reload NovelAI after the install of the bridge.'
                : list.map(u => list.length === 1 ? u.label + ' ' + u.version : u.label).join(', ');
            box.title = list.map(u => u.label + ' ' + u.have + ' → ' + u.version).join('\n') + '\nFrom ' + repoLabel(c.repo);
            txt.append(head, names);
            box.appendChild(txt);
            const css = 'flex:0 0 auto;margin:0;padding:4px 11px;border:0;border-radius:12px;background:#2563eb;color:#fff;font:inherit;font-weight:700;cursor:pointer;text-decoration:none;white-space:nowrap;';
            const button = (label, title, onTap) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.textContent = label;
                b.title = title;
                b.style.cssText = css;
                b.addEventListener('click', (e) => { e.stopPropagation(); if (e.isTrusted) onTap(); });
                box.appendChild(b);
                return b;
            };
            if (list.some(u => u.key !== 'bridge')) button('Update', 'Update NAIPhone and its apps', () => { installFromStore('all'); drawUpdateNotice(); });
            if (bridge) {
                // Tampermonkey opens its install page for this link, so you confirm there.
                const a = document.createElement('a');
                a.href = c.base + 'NAIPhone-bridge.user.js';
                a.target = '_blank';
                a.rel = 'noopener';
                a.textContent = list.length === 1 ? 'Install' : 'Bridge';
                a.title = 'Install the new bridge';
                a.style.cssText = css;
                a.addEventListener('click', () => { _bridgeInstallFor = bridge.version; setTimeout(drawUpdateNotice, 0); });
                box.appendChild(a);
            }
            const x = button('✕', 'Hide until the next update', () => {
                writeStored(UPDATE_DISMISS_KEY, { ...hidden, ...Object.fromEntries(list.map(u => [u.key, u.version])) });
                drawUpdateNotice();
            });
            x.style.background = 'transparent';
            x.style.padding = '4px 5px';
            x.style.opacity = '0.7';
            frame.appendChild(box);
            placeUpdateNotice(box, frame, icon);
        }
        _onPhoneScan = drawUpdateNotice;
        setInterval(() => { try { updateCheck(); drawUpdateNotice(); } catch (_) {} }, 2000);

        // 8.4.31: the App Store of the phone has the app versions of the NAIPhone
        // build. An app release can be newer, so the bridge types the list from
        // GitHub Pages into the hidden input "nai-app-versions" of the App Store:
        // {"base":"https://.../latest/","apps":{"mapr":{"v":"1.0.57","f":"<file>","n":"9.1.12"}}}
        // ("n" = needsNaiphone, or ""). Each input gets the same list only once.
        // 8.4.35: also "main" (the newest NAIPhone version) and "install" (1 = this
        // bridge can install apps here, see installFromStore below).
        const STORE_KEEP_MS = 10 * 60 * 1000, STORE_RETRY_MS = 60 * 1000;
        const _storeSent = new WeakMap();
        let _storeData = null, _storeNext = 0, _storeBusy = false, _storeRepos = '';
        const findStoreInput = () => {
            const part = document.querySelector('[data-partid="nai-app-versions"]');
            return part && (part.matches('input,textarea') ? part : part.querySelector('input,textarea'));
        };
        const typeIntoStore = (input, text) => {
            // Through the setter of the prototype, so that NovelAI's page sees the change.
            const proto = String(input.tagName || '').toUpperCase() === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, text);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        };
        setInterval(async () => {
            if (_storeBusy) return;
            const input = findStoreInput();
            if (!input) return;
            _storeBusy = true;
            try {
                readRepoPart();
                const reposNow = releaseRepos().join(' ');
                if (Date.now() >= _storeNext || _storeRepos !== reposNow) {
                    _storeNext = Date.now() + STORE_RETRY_MS;
                    const rel = await loadRelease();
                    const apps = {};
                    for (const x of rel.scripts) if (x.app) apps[x.app] = { v: x.version, f: x.file, n: String(x.needsNaiphone || '') };
                    const main = rel.scripts.filter(x => x.id === MAIN_SCRIPT_ID).map(x => x.version).sort(cmpVer).pop() || '';
                    _storeData = { base: rel.base, apps, main };
                    _storeRepos = reposNow;
                    _storeNext = Date.now() + STORE_KEEP_MS;
                }
                if (!_storeData || !input.isConnected) return;
                const text = JSON.stringify({ ..._storeData, install: findEditScriptsButton() ? 1 : 0 });
                if (_storeSent.get(input) === text) return;
                _storeSent.set(input, text);
                typeIntoStore(input, text);
            } catch (_) {} finally { _storeBusy = false; }
        }, 1000);

        // 8.4.35: the Install and Update buttons of the phone's App Store. A NovelAI
        // script cannot add another script, so the bridge opens the User Scripts window
        // (its button is in the page also while the sidebar is closed), gives the file
        // to NovelAI through runBatch above, and closes the window again.
        // The part id of the button names the target: "nai-app-install-<app id>",
        // "nai-app-install-main" (NAIPhone itself) or "nai-app-install-all" (every
        // NAIPhone script with a newer version). An update goes to the place of the old
        // copy. For a new app, you answer NovelAI's question. NovelAI adds a new script
        // switched off, so the bridge switches it on. When it cannot install,
        // it types {"fail":"<app id>"} into the hidden input, and the App Store shows
        // the steps by hand.
        const INSTALL_PART = 'nai-app-install-';
        function findEditScriptsButton() {
            return Array.from(document.querySelectorAll('button')).find(b => String(b.textContent || '').trim() === 'Edit User Scripts') || null;
        }
        // Every row of the User Scripts window: { name, version, on, place, btn }.
        // btn is the switch of the row.
        // place: 0 = account, 1 = story, undefined = not known.
        function scriptRows(host) {
            const leaves = Array.from(host.querySelectorAll('div')).filter(el => !el.children.length);
            const head = (t) => leaves.find(el => String(el.textContent || '').trim() === t);
            const acc = head('Account Scripts'), story = head('Story Scripts');
            const after = (a, b) => !!(a && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
            const rows = [];
            for (const el of leaves) {
                const m = /^v(\S+) • /.exec(String(el.textContent || ''));
                const nameEl = m && el.previousElementSibling;
                if (!nameEl) continue;
                let box = el.parentElement;
                while (box && box !== host && !box.querySelector('button')) box = box.parentElement;
                const btn = box && box !== host ? box.querySelector('button') : null;
                rows.push({
                    name: String(nameEl.textContent || '').trim(), version: m[1],
                    on: !(btn && /^enable/i.test(btn.title || '')), btn,
                    place: after(story, el) ? 1 : after(acc, el) ? 0 : undefined
                });
            }
            return rows;
        }
        // 8.4.36: after an import from the list, looks if each script is in the window with
        // its new version. NovelAI adds a new script switched off, so the bridge switches
        // on the scripts that were not in the window before.
        async function switchOnNew(host, picked, before) {
            // NovelAI reads a version like 1.10 as a number and shows 1.1.
            const same = (s, r) => r.name === s.name && (r.version === s.version || (/^\d+\.\d+$/.test(s.version) && String(Number(s.version)) === r.version));
            const isNew = (s) => !before.some(r => r.name === s.name);
            const tapped = new Set();
            let left = picked;
            for (let i = 0; i < 30 && host.isConnected; i++) {
                const rows = scriptRows(host);
                left = picked.filter(s => !rows.some(r => same(s, r) && (r.on || !isNew(s))));
                if (!left.length) break;
                // One at a time, because NovelAI draws the list again.
                for (const s of left) {
                    const r = isNew(s) && !tapped.has(s) && rows.find(x => same(s, x) && x.btn);
                    if (r) { tapped.add(s); r.btn.click(); break; }
                }
                await sleep(100);
            }
            if (left.length) toast('Look at the list in the User Scripts window. Not imported or still off: ' + left.map(s => s.name).join(', ') + '.', '#78350f', 10000);
            else toast('Script import done: ' + picked.map(s => s.name + ' ' + s.version).join(', ') + '.', '#166534', 9000);
        }
        async function openScriptsWindow() {
            const hostNow = () => { const i = findScriptInput(); return i && scriptDialogOf(i); };
            let host = hostNow();
            if (host) return { host, opened: false };
            const btn = findEditScriptsButton();
            if (!btn) return null;
            btn.click();
            for (let i = 0; i < 60 && !host; i++) { await sleep(100); host = hostNow(); }
            // The list can come a moment after the window.
            for (let i = 0; host && i < 20 && !scriptRows(host).length; i++) await sleep(100);
            return host ? { host, opened: true } : null;
        }
        // The work for one tap: { s, place, isNew, turnOn, noFile }. NAIPhone comes last.
        // noFile: the newest version is there already, and only switched off.
        function installJobs(target, scripts, rows) {
            const isMain = (s) => s.id === MAIN_SCRIPT_ID;
            const of = (s) => rows.filter(r => r.name === s.name);
            const old = (s) => of(s).filter(r => r.on && cmpVer(s.version, r.version) > 0).map(r => ({ s, place: r.place, isNew: false }));
            const mainJobs = scripts.filter(isMain).flatMap(old);
            if (target === 'main') return { jobs: mainJobs };
            const mainHave = rows.filter(r => r.on && scripts.some(s => isMain(s) && s.name === r.name)).map(r => r.version).sort(cmpVer).pop() || '';
            const fits = (s, main) => !s.needsNaiphone || cmpVer(main, s.needsNaiphone) >= 0;
            if (target === 'all') {
                const mainThen = mainJobs.map(j => j.s.version).concat(mainHave).sort(cmpVer).pop();
                const adult = adultApps() === 'show';
                return { jobs: scripts.filter(s => !isMain(s) && (adult || s.adultOnly !== true) && fits(s, mainThen)).flatMap(old).concat(mainJobs) };
            }
            const s = scripts.find(x => x.app === target);
            if (!s) return { jobs: [], why: 'the app is not in the list of the update site' };
            if (!fits(s, mainHave)) return { jobs: [], why: s.name + ' needs NAIPhone ' + s.needsNaiphone + ' or newer' };
            if (!of(s).length) return { jobs: [{ s, place: undefined, isNew: true, turnOn: true }] };
            if (!of(s).some(r => r.on)) {
                // Switched off. In the account, the switch counts for other stories too, so that one is yours.
                const r = of(s).find(x => x.place === 1);
                if (!r) return { jobs: [], off: s };
                return { jobs: [{ s, place: 1, isNew: true, turnOn: true, noFile: cmpVer(s.version, r.version) <= 0 }] };
            }
            return { jobs: old(s) };
        }
        let _installBusy = false;
        async function installFromStore(target) {
            if (_installBusy || _running || _releaseBusy) { toast('Wait until the script import ends', '#78350f'); return; }
            _installBusy = true;
            let win = null, keepOpen = false;
            try {
                toast('Looking for the newest version…', '#1e3a5f', 3000);
                const rel = await loadRelease();
                win = await openScriptsWindow();
                if (!win) throw new Error('the User Scripts window did not open');
                const plan = installJobs(target, rel.scripts, scriptRows(win.host));
                if (plan.off) {
                    keepOpen = true;
                    toast(plan.off.name + ' is in this list already, but it is switched off. Switch it on here.', '#78350f', 10000);
                    return;
                }
                if (plan.why) throw new Error(plan.why);
                const jobs = plan.jobs;
                if (!jobs.length) { toast('You have the newest version already. Reload the story if the App Store shows something else.', '#1e3a5f', 8000); return; }
                // Another script in the story can write the repo list, so an address that
                // is not one of NAIPhone's own needs your OK.
                const names = jobs.map(j => j.s.name + ' ' + j.s.version);
                if (!TRUSTED_RELEASE_REPOS.includes(rel.repo)
                    && !window.confirm('Import from ' + repoLabel(rel.repo) + '?\n\n' + names.join('\n'))) return;
                const withFile = jobs.filter(j => !j.noFile);
                const files = await Promise.all(withFile.map(j => downloadScript(rel.base, j.s)));
                if (!win.host.isConnected) throw new Error('the User Scripts window closed');
                // false: runBatch said why.
                if (files.length && !await runBatch(win.host, files, withFile.map(j => j.place))) return;
                const rowOf = (j) => scriptRows(win.host).find(r => r.name === j.s.name && (j.noFile || r.version === j.s.version) && (j.place === undefined || r.place === j.place));
                const landed = (j) => {
                    const r = rowOf(j);
                    if (!r || !j.turnOn || r.on) return !!r;
                    if (r.btn && !j.tapped) { j.tapped = true; r.btn.click(); }
                    return false;
                };
                let missing = jobs;
                for (let i = 0; i < 30; i++) {
                    missing = jobs.filter(j => !landed(j));
                    if (!missing.length || !win.host.isConnected) break;
                    await sleep(100);
                }
                if (missing.length) { keepOpen = true; throw new Error(missing.some(rowOf) ? 'switch on ' + missing.map(j => j.s.name).join(', ') + ' in this list' : 'NovelAI did not take ' + missing.map(j => j.s.name).join(', ')); }
                // NovelAI starts every script again after an import, so the phone closes.
                toast((jobs[0].isNew ? 'Installed: ' : 'Updated: ') + names.join(', ') + '. Open the phone again.', '#166534', 10000);
            } catch (e) {
                console.warn('[NAI Bridge] App Store install failed:', e);
                toast('Not installed: ' + String(e && e.message || e).slice(0, 160), '#7f1d1d', 10000);
                const input = findStoreInput();
                if (input) typeIntoStore(input, JSON.stringify({ fail: target, at: Date.now() }));
            } finally {
                if (win && win.opened && !keepOpen && win.host.isConnected) {
                    const x = win.host.querySelector('button.modal-close');
                    if (x) x.click();
                }
                _installBusy = false;
            }
        }
        // Only a real tap starts an install or a check, not a click from a script.
        window.addEventListener('click', (e) => {
            if (!e.isTrusted || !isElement(e.target)) return;
            const btn = e.target.closest('[data-partid^="' + INSTALL_PART + '"]');
            if (btn) installFromStore(btn.getAttribute('data-partid').slice(INSTALL_PART.length));
            else if (e.target.closest('[data-partid="' + CHECK_NOW_PART + '"]')) checkNow();
        }, true);

        let _releaseBusy = false;
        setInterval(() => {
            try {
                readRepoPart();
                const input = findScriptInput();
                const host = (input && scriptDialogOf(input))
                    || Array.from(document.querySelectorAll(DIALOG_SEL)).find(isScriptsHost) || null;
                if (!host || host.querySelector('[data-nai-release-btn]')) return;
                const imp = findImportButton(host, input);
                if (!imp || !imp.parentElement) return;
                const wrap = document.createElement('div');
                wrap.style.cssText = 'display:flex;flex-shrink:0;width:100%;box-sizing:border-box;margin:6px 0;';
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.setAttribute('data-nai-release-btn', '1');
                btn.className = imp.className;
                btn.title = 'Import the newest NAIPhone and apps';
                btn.textContent = '⬇ Latest release';
                btn.style.cssText = 'flex:1 1 0%;width:100%;justify-content:center;font-size:0.875rem;';
                btn.addEventListener('click', async () => {
                    if (_releaseBusy || _running) return;
                    _releaseBusy = true;
                    btn.textContent = 'Loading…';
                    try {
                        showReleasePicker(host, await loadRelease());
                    } catch (e) {
                        console.warn('[NAI Bridge] latest release failed:', e);
                        toast('Could not load the latest release: ' + String(e && e.message || e).slice(0, 160), '#7f1d1d');
                    } finally {
                        _releaseBusy = false;
                        btn.textContent = '⬇ Latest release';
                    }
                });
                wrap.appendChild(btn);
                imp.parentElement.insertAdjacentElement('afterend', wrap);
            } catch (_) {}
        }, 1000);
    })();

    // 8.4.22: voice messages with the browser's voice. With the phone setting
    // "Read voice messages with the browser's voice" on, the script writes
    // "nai-tts:<uuid>|<voice>|<text>" into the hidden part "nai-tts-cue" when you
    // tap play. The bridge speaks the text once per uuid. <voice> is a language
    // code ("fr-FR") or part of a voice name. Empty means the browser default.
    // The tap on play is the user action that browsers ask for before speech.
    let _lastTtsCue = '';
    function pickTtsVoice(hint) {
        const voices = (window.speechSynthesis && window.speechSynthesis.getVoices()) || [];
        const h = String(hint || '').trim().toLowerCase();
        if (!h || !voices.length) return null;
        const lang = (v) => String(v.lang || '').replace('_', '-').toLowerCase();
        const pool = voices.filter(v => lang(v) === h)
            .concat(voices.filter(v => lang(v).startsWith(h.slice(0, 2)) && /^[a-z]{2}(-[a-z]{2})?$/.test(h)))
            .concat(voices.filter(v => String(v.name || '').toLowerCase().includes(h)));
        return pool.find(v => v.localService) || pool[0] || null;
    }
    setInterval(() => {
        try {
            const el = document.querySelector('[data-partid="nai-tts-cue"]');
            if (!el) return;
            const v = String(el.textContent || '');
            if (v === _lastTtsCue) return;
            _lastTtsCue = v;
            const m = /^nai-tts:([^|]+)\|([^|]*)\|([\s\S]+)$/.exec(v.trim());
            if (!m || !window.speechSynthesis) return;
            const u = new SpeechSynthesisUtterance(m[3]);
            const voice = pickTtsVoice(m[2]);
            if (voice) { u.voice = voice; u.lang = voice.lang; }
            else if (/^[a-z]{2}(-[a-z]{2})?$/i.test(m[2].trim())) u.lang = m[2].trim();
            // NAIPhone 9.1.7-TTS: speed and pitch ride in the cue id as ";r=1.2;p=0.9".
            const ttsNum = (k) => {
                const mm = new RegExp(';' + k + '=([0-9.]+)').exec(m[1]);
                const n = mm ? parseFloat(mm[1]) : 1;
                return Number.isFinite(n) ? Math.min(2, Math.max(0.5, n)) : 1;
            };
            u.rate = ttsNum('r');
            u.pitch = ttsNum('p');
            window.speechSynthesis.cancel();
            window.speechSynthesis.speak(u);
            dbg('browser voice: ' + (voice ? voice.name : 'default') + ', rate ' + u.rate + ', pitch ' + u.pitch + ', ' + m[3].length + ' chars');
        } catch (_) {}
    }, 300);
    // Some browsers load their voice list late. Asking once here starts the load.
    try { window.speechSynthesis && window.speechSynthesis.getVoices(); } catch (_) {}

    // NAIPhone 9.1.7-TTS: the voice-language drop-down. The script can't see the
    // device's voices, so it renders a hidden input with placeholder
    // "nai-tts-voices"; the bridge fills it with the voice list as JSON
    // ([{n:name,l:lang,d:1}]) and fires input/change so the script receives it.
    (function ttsVoiceListFeed() {
        const synth = window.speechSynthesis;
        if (!synth) return;
        const MARK = 'nai-tts-voices';
        let payload = '';
        const build = () => {
            try {
                const vs = synth.getVoices() || [];
                payload = vs.length
                    ? JSON.stringify(vs.map(x => (x.default ? { n: x.name, l: x.lang, d: 1 } : { n: x.name, l: x.lang })))
                    : '';
            } catch (_) { payload = ''; }
        };
        const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        const setVal = desc && desc.set;
        const fill = (el, force) => {
            if (!payload || !setVal) return;
            const sig = String(payload.length);
            if (!force && el.dataset.naiVoices === sig) return;
            el.dataset.naiVoices = sig;
            setVal.call(el, payload);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        const scan = (force) => {
            try { document.querySelectorAll('input[placeholder="' + MARK + '"]').forEach(el => fill(el, force)); } catch (_) {}
        };
        let queued = false;
        new MutationObserver(() => {
            if (queued) return;
            queued = true;
            requestAnimationFrame(() => { queued = false; scan(false); });
        }).observe(document.documentElement, { childList: true, subtree: true });
        const onVoices = () => { build(); scan(true); dbg('tts voices: ' + (payload ? JSON.parse(payload).length : 0)); };
        try {
            if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', onVoices);
            else synth.onvoiceschanged = onVoices;
        } catch (_) {}
        build();
        let tries = 0;
        const poll = setInterval(() => {
            if (!payload) { build(); if (payload) scan(true); }
            if (payload || ++tries > 30) clearInterval(poll);
        }, 500);
    })();

    // 8.4.21: a preview's data URL and file type come from its bytes. With the
    // fixed "image/jpeg" label, a PNG preview still saved as a .jpg file.
    function previewIsPng(b64) { return String(b64 || '').startsWith('iVBORw0KGgo'); }
    function previewSrc(b64) { return 'data:' + (previewIsPng(b64) ? 'image/png' : 'image/jpeg') + ';base64,' + b64; }
    function previewExt(b64) { return previewIsPng(b64) ? '.png' : '.jpg'; }

    async function previewFromPng(pngBase64, meta, quality) {
        if (_keepPng || (meta && meta.keepAlpha === true)) return pngBase64;
        return pngToJpeg(pngBase64, typeof quality === 'number' ? quality : JPEG_QUALITY);
    }

    // ── PNG to JPEG ───────────────────────────────────────────────────────────
    function pngToJpeg(pngBase64, quality) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                const c = document.createElement('canvas');
                c.width = img.naturalWidth; c.height = img.naturalHeight;
                c.getContext('2d').drawImage(img, 0, 0);
                const q = quality > 1 ? quality / 100 : quality;   // 8.4.17: 88 meant 0.88
                resolve(c.toDataURL('image/jpeg', q).split(',')[1]);
            };
            img.onerror = reject;
            img.src = 'data:image/png;base64,' + pngBase64;
        });
    }

    // ── Direct download ───────────────────────────────────────────────────────
    const _dlInProgress = new Set();

    async function downloadDirect(meta) {
        const { msgId, prompt, negative, seed, width, height } = meta;
        const _dlScope = detectRecentPngScopeForMsg(msgId);
        if (_dlInProgress.has(msgId)) return;
        if (!seed) { toast('No seed yet — generate first', '#78350f'); return; }

        // [1] Instant download of the stored original PNG, if there is one
        const _stored = await loadStoredPng(msgId, _dlScope);
        const cachedPng = _stored.png;
        if (cachedPng) {
            const patchedPng = pngHasNAIPhoneChunk(cachedPng) ? cachedPng : pngFinalize(cachedPng, negative, meta);
            const a = Object.assign(document.createElement('a'), {
                href: 'data:image/png;base64,' + patchedPng,
                download: pngFileName(_stored.model || meta.model, seed, cachedPng)
            });
            document.body.appendChild(a); a.click(); a.remove();
            tintRecentDlButton();
            toast('Downloaded from cache', '#166534');
            return;
        }

        const token = getToken();
        if (!token) { toast('ERROR: no auth token', '#7f1d1d'); return; }
        if (!tryAcquireGenLock('Another generation in progress')) return;

        _dlInProgress.add(msgId);
        addGeneratingBorder(findBubble(msgId), msgId);

        try {
            const _dlDirectorRef = await buildDirectorReferenceParams(meta.preciseReference, meta);
            const _dlModel = pickModel(meta, _dlDirectorRef);
            finalizeDirectorRefForModel(_dlDirectorRef, _dlModel);
            const res = await withTitleSpinner(() => fetchGenerateImage('https://image.novelai.net/ai/generate-image', {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    input: prompt, model: _dlModel,
                    parameters: applyGenSettings({
                        width, height, seed, steps: stepsForModelBridge(_dlModel), scale: 5,
                        ...(typeof meta.cfgRescale === 'number' ? { cfg_rescale: meta.cfgRescale } : {}),
                        sampler: 'k_euler_ancestral', noise_schedule: 'karras', n_samples: 1,
                        uc: negative, ucPreset: 0,
                        ...buildV4PromptPayload(prompt, negative, meta.charCaptions),
                        ..._dlDirectorRef
                    }, meta, _dlModel)
                })
            }));
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const zip = await JSZip.loadAsync(await res.blob());
            const files = Object.values(zip.files);
            const pngFile = files.find(f => f.name.endsWith('.png')) || files[0];
            if (!pngFile) throw new Error('No PNG in ZIP');
            const rawPngBase64 = await pngFile.async('base64');
            const pngBase64 = pngFinalize(rawPngBase64, negative, meta);

            // Cache PNG so the next DL press is instant
            saveLastPng(msgId, pngBase64, _dlScope);
            // Also update JPEG preview cache
            const jpegBase64 = await previewFromPng(pngBase64, meta);
            sessionSave(msgId, jpegBase64, seed, width, height, pngBase64, { memPng: false, model: _dlModel });
            setTimeout(() => tintRecentDlButton(), 150);

            const a = Object.assign(document.createElement('a'), {
                href: 'data:image/png;base64,' + pngBase64,
                download: pngFileName(_dlModel, seed, pngBase64)
            });
            document.body.appendChild(a); a.click(); a.remove();
            toast('Downloaded', '#166534');
        } catch (err) {
            toast('Download FAILED: ' + String(err).slice(0, 100), '#7f1d1d');
            console.error('[NAI Bridge] downloadDirect failed:', err);
        } finally {
            _dlInProgress.delete(msgId);
            setGlobalGenLock(false);
            removeGeneratingBorder(msgId);
        }
    }

    async function downloadBloomrBrowseFromCache(lorebookId) {
        if (!lorebookId) return;
        const dataNode = document.querySelector(`[data-partid="bloomr_browse_view_data_${lorebookId}"]`);
        if (!dataNode) { toast('Bloomr data not found', '#7f3d1a'); return; }

        let meta;
        try { meta = JSON.parse(readHiddenNodeText(dataNode) || '{}'); } catch { meta = null; }
        const imageId = meta && meta.imageId ? meta.imageId : '';
        if (!imageId) { toast('Image id not found', '#7f3d1a'); return; }

        const container = document.querySelector(`[data-partid="bloomr_browse_view_img_${lorebookId}"]`);

        let cached = null;
        try { cached = await sessionLoad(imageId); } catch {}
        let pngBase64 = (cached && cached.pngBase64) ? cached.pngBase64 : null;
        let _bdModel = null;
        if (!pngBase64) {
            try { const st = await loadStoredPng(imageId, 'bloomr'); pngBase64 = st.png; _bdModel = st.model; } catch {}
        }
        if (!pngBase64) {
            if (_dlInProgress.has(imageId)) return;
            const prompt = meta?.prompt || '';
            const negative = meta?.negative || '';
            const seed = meta?.seed;
            const hasSeed = seed !== undefined && seed !== null && String(seed).trim() !== '';
            if (!prompt || !hasSeed) {
                toast('Original PNG is not available for generation', '#7f3d1a');
                return;
            }
            const token = getToken();
            if (!token) { toast('ERROR: no auth token', '#7f1d1d'); return; }
            if (!tryAcquireGenLock('Another generation in progress')) return;

            _dlInProgress.add(imageId);
            if (container) showBloomrBrowseSpinner(container);
            toast('Generating PNG...', '#1a3d6a', 10000);
            try {
                const width = Number(meta?.width) || 1024;
                const height = Number(meta?.height) || 1024;
                const charCaptions = Array.isArray(meta?.charCaptions) ? meta.charCaptions : [];
                // 8.4.11: was hard-coded to 4.5.
                const _bdRef = await buildDirectorReferenceParams(meta?.preciseReference, meta || {});
                _bdModel = pickModel(meta || {}, _bdRef);
                finalizeDirectorRefForModel(_bdRef, _bdModel);
                const res = await withTitleSpinner(() => fetchGenerateImage('https://image.novelai.net/ai/generate-image', {
                    method: 'POST',
                    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        input: prompt,
                        model: _bdModel,
                        parameters: applyGenSettings({
                            width,
                            height,
                            seed,
                            steps: stepsForModelBridge(_bdModel),
                            scale: 5,
                            sampler: 'k_euler_ancestral',
                            noise_schedule: 'karras',
                            n_samples: 1,
                            uc: negative,
                            ucPreset: 0,
                            ...buildV4PromptPayload(prompt, negative, charCaptions),
                            ..._bdRef
                        }, meta || {}, _bdModel)
                    })
                }));
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const zip = await JSZip.loadAsync(await res.blob());
                const files = Object.values(zip.files);
                const pngFile = files.find(f => f.name.endsWith('.png')) || files[0];
                if (!pngFile) throw new Error('No PNG in ZIP');
                const rawPngBase64 = await pngFile.async('base64');
                pngBase64 = pngFinalize(rawPngBase64, negative, meta);
                const jpegBase64 = await previewFromPng(pngBase64, meta);
                sessionSave(imageId, jpegBase64, seed, width, height, pngBase64, { model: _bdModel });
                saveLastPng(imageId, pngBase64, 'bloomr');
                if (container) injectBloomrBrowseImage(imageId, jpegBase64);
            } catch (err) {
                toast('Download FAILED: ' + String(err).slice(0, 100), '#7f1d1d');
                console.error('[NAI Bridge] Bloomr PNG generation failed:', err);
                if (container) {
                    const spinner = container.querySelector('.bloomr-browse-spinner');
                    if (spinner) spinner.remove();
                }
                return;
            } finally {
                _dlInProgress.delete(imageId);
                setGlobalGenLock(false);
            }
        }

        const _rawSeed = (cached && cached.seed != null) ? cached.seed : (meta && meta.seed);   // 8.4.17
        const fileSeed = (_rawSeed !== undefined && _rawSeed !== null && String(_rawSeed).trim() !== '')
            ? String(_rawSeed)
            : 'seed';
        const a = Object.assign(document.createElement('a'), {
            href: 'data:image/png;base64,' + pngBase64,
            download: pngFileName(_bdModel || (cached && cached.model) || meta?.model, fileSeed, pngBase64)
        });
        document.body.appendChild(a); a.click(); a.remove();
        if (container) {
            const spinner = container.querySelector('.bloomr-browse-spinner');
            if (spinner) spinner.remove();
        }
        toast('Downloaded from cache', '#166534');
    }

    // ── Generate ──────────────────────────────────────────────────────────────
    async function generate(meta) {
        const { msgId, prompt, negative, seed, width, height } = meta;

        if (typeof seed !== 'number' || !Number.isFinite(seed)) { dbg('Skip generate: no seed in meta for ' + String(msgId || '').slice(0, 8)); return; }
        if (inProgress.has(msgId)) { toast('Skip: in progress', '#78350f'); return; }
        if (!prompt) { toast('Skip: no prompt', '#7f1d1d'); return; }
        const token = getToken();
        if (!token) { toast('ERROR: no auth token', '#7f1d1d'); return; }
        if (!tryAcquireGenLock('Another generation in progress')) return;

        await paceBeforeNextGeneration();

        inProgress.add(msgId);
        const _wasRetry = retryPending.has(msgId);
        retryPending.delete(msgId);

        // Read the auto-download flag NOW while the DOM node is still mounted.
        // If the user navigates away during the fetch, the node disappears and
        // readDownloadFlag() would fall back to cached value.
        const _dlNode = document.querySelector(`[data-partid="nai-dl-cfg-${msgId}"]`);
        const _dlNodeText = _dlNode ? (_dlNode.textContent || '').trim() : '(node missing – using cache)';
        const shouldAutoDownload = readDownloadFlag(msgId);
        dbg(`autoDownload=${shouldAutoDownload} node="${_dlNodeText}"`);

        const bubble = findBubble(msgId);
        const isDiscardForceRegen = !!(meta.discardCard && meta.forceRegen);
        let skipDiscardClear = false;
        if (isDiscardForceRegen) {
            const regenState = readDiscardBridgeState();
            const qItems = readDiscardRegenQueueItems(regenState);
            const regenSig = discardRegenQueueSig(qItems, regenState && regenState.stripRegenToken);
            skipDiscardClear = !!(regenSig && window.__naiDiscardRegenClearedSig === regenSig);
        }
        if (!skipDiscardClear) clearPreview(msgId);
        setButtonsDuringGeneration(msgId);
        addGeneratingBorder(bubble, msgId);
        showSpinner(bubble, msgId);

        try {
            const _genDirectorRef = await buildDirectorReferenceParams(meta.preciseReference, meta);
            const _genModel = pickModel(meta, _genDirectorRef);
            finalizeDirectorRefForModel(_genDirectorRef, _genModel);
            const _genBody = JSON.stringify({
                    input: prompt, model: _genModel,
                    parameters: applyGenSettings({
                        width, height, seed, steps: stepsForModelBridge(_genModel), scale: 5,
                        ...(typeof meta.cfgRescale === 'number' ? { cfg_rescale: meta.cfgRescale } : {}),
                        sampler: 'k_euler_ancestral', noise_schedule: 'karras', n_samples: 1,
                        uc: negative, ucPreset: 0,
                        ...buildV4PromptPayload(prompt, negative, meta.charCaptions),
                        ..._genDirectorRef
                    }, meta, _genModel)
                });
            const _genT0 = performance.now();
            const res = await withTitleSpinner(() => fetchGenerateImage('https://image.novelai.net/ai/generate-image', {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                body: _genBody
            }));
            if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + (await res.text()));

            const zip = await JSZip.loadAsync(await res.blob());
            try { noteWhatWasSent(msgId, _genModel, JSON.parse(_genBody).parameters, _genDirectorRef, ((performance.now() - _genT0) / 1000).toFixed(1)); } catch (_) {}
            logGenTiming('photo', _genModel, _genDirectorRef, _genBody.length, _genT0);
            const files = Object.values(zip.files);
            const pngFile = files.find(f => f.name.endsWith('.png')) || files[0];
            if (!pngFile) throw new Error('No PNG in ZIP');

            const rawPngBase64 = await pngFile.async('base64');
            const pngBase64 = pngFinalize(rawPngBase64, negative, meta);

            // Always cache for instant DL re-use regardless of auto-download setting
            saveLastPng(msgId, pngBase64, detectRecentPngScopeForMsg(msgId));

            if (shouldAutoDownload) {
                const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
                const a = Object.assign(document.createElement('a'), {
                    href: 'data:image/png;base64,' + pngBase64,
                    download: modelFilePrefix(modelFromPngSource(pngBase64) || _genModel) + seed + '-' + ts + '.png'
                });
                document.body.appendChild(a); a.click(); a.remove();
            }

            const jpegBase64 = await previewFromPng(pngBase64, meta);
            sessionSave(msgId, jpegBase64, seed, width, height, pngBase64, { memPng: false, model: _genModel });
            markGenDone(meta);
            insertPreview(msgId, jpegBase64, seed, width, height);
            if (meta.discardCard) {
                discardDoneIds.add(msgId);
                const regenState = readDiscardBridgeState();
                if (discardMsgIdIsForceRegenTarget(msgId, regenState)) {
                    const qItems = readDiscardRegenQueueItems(regenState);
                    const regenSig = discardRegenQueueSig(qItems, regenState && regenState.stripRegenToken);
                    window.__naiDiscardRegenGenDoneSig = regenSig;
                }
                trySignalDiscardRegenComplete();
                setTimeout(() => trySignalDiscardRegenComplete(), 250);
            }
            setButtonsAfterSuccess(msgId);
            markRecentDone(msgId);
            // If this was a retry on a message not near the bottom, scroll to it;
            // otherwise keep the usual scroll-to-bottom behaviour (handled by scan).
            if (_wasRetry && !isMessageNearBottom(msgId)) {
                setTimeout(() => scrollToBubble(msgId), 200);
            }
            // Tint dl button green after render
            setTimeout(() => tintRecentDlButton(), 150);
            setTimeout(() => tintRecentDlButton(), 600);

        } catch (err) {
            const errText = String(err && err.message ? err.message : err);
            const suppressDiscardRegenToast = !!(meta.discardCard && meta.forceRegen);
            if (!suppressDiscardRegenToast) {
                toast('FAILED: ' + errText.slice(0, 150), '#7f1d1d');
            }
            console.error('[NAI Bridge] Generation failed:', err);
            if (meta.discardCard && meta.forceRegen) {
                window.__naiDiscardRegenKickSig = '';
                if (errText.includes('429')) {
                    window.__naiDiscardRegenRetryAfter = Date.now() + 4500;
                } else {
                    window.__naiDiscardRegenInflightSig = '';
                }
            }
            removeGeneratingBorder(msgId);
            const _errBubble = findBubble(msgId);
            hideSpinnerByMsgId(msgId);
            // Remove autoview placeholder and restore bubble visibility on error
            const _errPh = document.getElementById('nai-av-ph-' + msgId);
            if (_errPh) _errPh.remove();
            if (_errBubble) _errBubble.classList.remove('nai-autoview-bubble-hidden');
            // Only show failure label if no image is already displayed (avoids
            // labelling a cached/previously-generated image as failed when the
            // error occurs after insertPreview or on a redundant retry).
            const _cardAlreadyHasImage = !!(getImageCardEl(msgId) && getImageCardEl(msgId).querySelector('.nai-preview'));
            if (!_cardAlreadyHasImage) {
                setBubbleLabel(msgId, '❌ Generation failed');
            }
            setButtonsAfterError(msgId);
        } finally {
            inProgress.delete(msgId);
            setGlobalGenLock(false);
        }
    }

    // ── Avatar generation ─────────────────────────────────────────────────────
    // Triggered by click on button with data-partid="nai-avatar-gen-btn-{lorebookId}".
    // Isolated from the chat image pipeline — does not touch nai_img_requests or chat bubbles.
    // Result: 128×128 PNG; NAI server Comment preserved, flexy via pngFinalize.

    // Snapshot of prompt text keyed by lorebookId — captured at click time before modal closes.
    const _avatarPromptCache = {};
    const _avatarInProgress = new Set();

    function findAvatarGenButtons(lorebookId) {
        const selectors = [
            `[data-partid="nai-avatar-gen-btn-${lorebookId}"]`,
            `[data-partid="nai-contact-open-gen-btn-${lorebookId}"]`,
            `[data-partid="nai-group-open-gen-btn-${lorebookId}"]`
        ];
        const out = [];
        selectors.forEach(sel => {
            const el = document.querySelector(sel);
            if (el) out.push(el);
        });
        return out;
    }

    function setAvatarGenBtn(lorebookId, disabled) {
        const buttons = findAvatarGenButtons(lorebookId);
        if (!buttons.length) return;
        buttons.forEach(btn => {
            syncStripedButtonVars(btn);
            btn.disabled = disabled;
            btn.style.opacity = disabled ? '0.4' : '';
            if (disabled) btn.classList.add('nai-gen-striped');
            else btn.classList.remove('nai-gen-striped');
        });
    }

    // Animate the 60x60 avatar circle in the chat header while generating
    function findHeaderAvatarImg() {
        // Primary: img with 60px size and border-radius 50%
        for (const el of document.querySelectorAll('img, button')) {
            const s = el.style || {};
            if (s.width === '60px' && s.height === '60px' && s.borderRadius === '50%') return el;
        }
        return null;
    }

    function addHeaderAvatarAnim() {
        const img = findHeaderAvatarImg();
        if (img) img.classList.add('nai-avatar-gen');
    }

    function removeHeaderAvatarAnim() {
        document.querySelectorAll('.nai-avatar-gen').forEach(el => el.classList.remove('nai-avatar-gen'));
    }

    // Build SD avatar prompt in NAI (nai-avatar-sd-prompt-* node) — TM just reads and sends.
    // No local prompt building needed.

    async function generateContactAvatar(lorebookId) {
        if (_avatarInProgress.has(lorebookId)) return;
        setAvatarGenBtn(lorebookId, true);
        const token = getToken();
        if (!token) {
            toast('ERROR: no auth token for avatar gen', '#7f1d1d');
            setAvatarGenBtn(lorebookId, false);
            return;
        }
        if (!tryAcquireGenLock('Another generation in progress')) {
            setAvatarGenBtn(lorebookId, false);
            return;
        }

        await paceBeforeNextGeneration();

        const cached = _avatarPromptCache[lorebookId] || {};
        const sdPrompt   = typeof cached === 'object' ? (cached.prompt   || '') : String(cached);
        const sdNegative = typeof cached === 'object' ? (cached.negative || '') : '';
        const avatarCharCaptions = typeof cached === 'object' && Array.isArray(cached.charCaptions) ? cached.charCaptions : [];
        let avatarPreciseReference = null;
        try {
            avatarPreciseReference = await buildPreciseReferencePayloadFromIdb([lorebookId]);
        } catch (_) {}
        if (!avatarPreciseReference) {
            const refNode = document.querySelector(`[data-partid="nai-avatar-precise-ref-${lorebookId}"]`);
            if (refNode) {
                try {
                    const refJson = readHiddenNodeText(refNode);
                    if (refJson) avatarPreciseReference = JSON.parse(refJson);
                } catch (_) {}
            }
        }

        if (!sdPrompt) {
            toast('No avatar SD prompt cached for ' + lorebookId.slice(0, 8), '#78350f');
            setGlobalGenLock(false);
            setAvatarGenBtn(lorebookId, false);
            return;
        }

        _avatarInProgress.add(lorebookId);
        setAvatarGenBtn(lorebookId, true);
        addHeaderAvatarAnim();

        const seed = Math.floor(Math.random() * 4294967296);

        try {
            const _avatarDirectorRef = await buildDirectorReferenceParams(avatarPreciseReference, { senderLorebookId: lorebookId, preciseReference: avatarPreciseReference });
            finalizeDirectorRefForModel(_avatarDirectorRef, 'nai-diffusion-4-5-full');
            const res = await withTitleSpinner(() => fetchGenerateImage('https://image.novelai.net/ai/generate-image', {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    input: sdPrompt, model: 'nai-diffusion-4-5-full',
                    parameters: {
                        width: 1024, height: 1024, seed, steps: 28, scale: 5,
                        sampler: 'k_euler_ancestral', noise_schedule: 'karras', n_samples: 1,
                        uc: sdNegative, ucPreset: 0,
                        ...buildV4PromptPayload(sdPrompt, sdNegative, avatarCharCaptions),
                        ..._avatarDirectorRef
                    }
                })
            }));

            if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + (await res.text().catch(() => '')).slice(0, 200));

            const zip = await JSZip.loadAsync(await res.blob());
            const files = Object.values(zip.files);
            const pngFile = files.find(f => f.name.endsWith('.png')) || files[0];
            if (!pngFile) throw new Error('No PNG in ZIP');

            const pngBase64 = await pngFile.async('base64');
            const serverComment = extractPngCommentObject(pngBase64);
            const naiTextChunks = buildNaiPngTextChunkValues(pngBase64, serverComment, { prompt: sdPrompt });
            let avatarPngRaw = await encodeCompressedAvatarPng256(pngBase64, AVATAR_PNG_MAX_BYTES);
            avatarPngRaw = injectNaiStandardPngTextChunks(avatarPngRaw, naiTextChunks);
            if (serverComment) {
                avatarPngRaw = pngInjectTextChunk(avatarPngRaw, 'Comment', stringifyCommentForPng(serverComment));
            }
            const avatarPngBase64 = pngFinalize(avatarPngRaw, sdNegative, {
                flexyPrompt: sdPrompt,
                flexyNegative: sdNegative,
                flexyStyle: '',
                flexyQuality: ''
            });

            const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

            const a = Object.assign(document.createElement('a'), {
                href: 'data:image/png;base64,' + avatarPngBase64,
                download: 'avatar-' + lorebookId.slice(0, 8) + '-' + ts + '.png'
            });
            document.body.appendChild(a); a.click(); a.remove();

            toast('Avatar downloaded (128px PNG)', '#166534');

        } catch (err) {
            toast('Avatar gen FAILED: ' + String(err).slice(0, 100), '#7f1d1d');
            console.error('[NAI Bridge] Avatar generation failed:', err);
        } finally {
            _avatarInProgress.delete(lorebookId);
            setGlobalGenLock(false);
            setAvatarGenBtn(lorebookId, false);
            removeHeaderAvatarAnim();
        }
    }

    // ── Wallpaper generation ──────────────────────────────────────────────────
    // Generates a 768×1280 portrait wallpaper image and downloads it as JPEG.
    // Called from the click interceptor when user clicks nai-wallpaper-gen-btn.
    // Prompt is read from the textarea in the modal; negative from nai-wallpaper-sd-negative.
    async function generateWallpaper(prompt, negative, genBtnRef) {
        const wallpaperOpenBtn = document.querySelector('[data-partid="nai-wallpaper-open-gen-btn"]');
        const activeButtons = [genBtnRef, wallpaperOpenBtn].filter(Boolean);

        activeButtons.forEach(btn => {
            syncStripedButtonVars(btn);
            btn.disabled = true;
            btn.style.opacity = '0.4';
            btn.classList.add('nai-gen-striped');
        });

        if (!tryAcquireGenLock('Another generation in progress')) {
            activeButtons.forEach(btn => {
                if (!btn || !btn.isConnected) return;
                btn.disabled = false;
                btn.style.opacity = '';
                btn.classList.remove('nai-gen-striped');
            });
            return;
        }

        const token = getToken();
        if (!token) {
            toast('ERROR: no auth token', '#7f1d1d');
            setGlobalGenLock(false);
            activeButtons.forEach(btn => {
                if (!btn || !btn.isConnected) return;
                btn.disabled = false;
                btn.style.opacity = '';
                btn.classList.remove('nai-gen-striped');
            });
            return;
        }

        toast('Generating wallpaper…', '#1a3d6a', 10000);

        const seed = Math.floor(Math.random() * 4294967296);
        const W = 768, H = 1280;

        try {
            const res = await withTitleSpinner(() => fetchGenerateImage('https://image.novelai.net/ai/generate-image', {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    input: prompt, model: 'nai-diffusion-4-5-full',
                    parameters: {
                        width: W, height: H, seed, steps: 28, scale: 5,
                        sampler: 'k_euler_ancestral', noise_schedule: 'karras', n_samples: 1,
                        uc: negative || '', ucPreset: 0,
                        ...buildV4PromptPayload(prompt, negative || '', [])
                    }
                })
            }));
            if (!res.ok) throw new Error('HTTP ' + res.status);

            const zip = await JSZip.loadAsync(await res.blob());
            const files = Object.values(zip.files);
            const pngFile = files.find(f => f.name.endsWith('.png')) || files[0];
            if (!pngFile) throw new Error('No PNG in ZIP');

            const pngBase64 = await pngFile.async('base64');

            // Compress to JPEG iteratively: start at 0.9, step down by 0.05
            // until payload is <= 270 KB, then stop at the first quality that fits.
            const jpegRaw = await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = () => {
                    const c = document.createElement('canvas');
                    c.width = img.naturalWidth;
                    c.height = img.naturalHeight;
                    const ctx = c.getContext('2d');
                    if (!ctx) { reject(new Error('Canvas context unavailable')); return; }
                    ctx.drawImage(img, 0, 0);

                    const MAX_WALLPAPER_BYTES = 270 * 1024;
                    let chosen = '';
                    for (let q = 0.9; q >= 0.05; q -= 0.05) {
                        const qRounded = Math.round(q * 100) / 100;
                        const b64 = c.toDataURL('image/jpeg', qRounded).split(',')[1];
                        const bytes = b64.length * 0.75;
                        chosen = b64;
                        if (bytes <= MAX_WALLPAPER_BYTES) break;
                    }
                    resolve(chosen);
                };
                img.onerror = reject;
                img.src = 'data:image/png;base64,' + pngBase64;
            });

            const wallpaperMeta = JSON.stringify({
                source: 'NAIPhone_Bridge',
                type: 'wallpaper',
                model: 'nai-diffusion-4-5-full',
                prompt: prompt || '',
                negative: negative || '',
                seed,
                width: W,
                height: H,
                format: 'jpeg'
            });
            const jpegWithExif = jpegInjectExif(jpegRaw, wallpaperMeta);
            const jpegBase64 = jpegInjectComment(jpegWithExif, wallpaperMeta);

            const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
            const a = Object.assign(document.createElement('a'), {
                href: 'data:image/jpeg;base64,' + jpegBase64,
                download: 'wallpaper-' + ts + '.jpg'
            });
            document.body.appendChild(a); a.click(); a.remove();

            toast('Wallpaper downloaded (' + W + 'x' + H + ')', '#166534');
        } catch (err) {
            toast('Wallpaper gen FAILED: ' + String(err).slice(0, 100), '#7f1d1d');
            console.error('[NAI Bridge] Wallpaper generation failed:', err);
        } finally {
            setGlobalGenLock(false);
            activeButtons.forEach(btn => {
                if (!btn || !btn.isConnected) return;
                btn.disabled = false;
                btn.style.opacity = '';
                btn.classList.remove('nai-gen-striped');
            });
        }
    }

    // ── Auto-scroll ───────────────────────────────────────────────────────────
    // Scrolls the chat message list to the bottom after each scan.
    // Uses the same scroll area element identified by findChatScrollArea().
    // Can be temporarily suppressed (e.g. Gallery eye -> target message jump).
    let _suppressBottomScrollUntil = 0;
    let _chatReplyPending = false;

    function suppressBottomScroll(ms = 3000) {
        _suppressBottomScrollUntil = Math.max(_suppressBottomScrollUntil, Date.now() + ms);
    }

    function isBottomScrollSuppressed() {
        return Date.now() < _suppressBottomScrollUntil;
    }

    // 8.4.24: with New Messages at Top (NAIPhone 9.1.9) the newest message is
    // the first one, so "scroll to the newest" means scroll to the top.
    function isChatNewestAtTop() {
        return !!document.querySelector('[data-partid="chat-newest-at-top-flag"]');
    }

    function scrollChatToBottom() {
        const area = findChatScrollArea();
        if (!area) return;
        area.scrollTop = isChatNewestAtTop() ? 0 : area.scrollHeight;
    }

    // Image cards resize asynchronously after scan — re-snap so the last bubble is fully visible.
    function scrollChatToBottomSettled() {
        const area = findChatScrollArea();
        if (!area) return;
        const snap = () => { area.scrollTop = isChatNewestAtTop() ? 0 : area.scrollHeight; };
        snap();
        requestAnimationFrame(snap);
        setTimeout(snap, 50);
        setTimeout(snap, 150);
        setTimeout(snap, 350);
        setTimeout(snap, 600);
    }

    function getLastMessageIdInChat() {
        const area = findChatScrollArea();
        if (!area) return null;
        const bubbles = area.querySelectorAll('[data-partid^="msg-"]');
        if (!bubbles.length) return null;
        const last = isChatNewestAtTop() ? bubbles[0] : bubbles[bubbles.length - 1];
        const pid = last.getAttribute('data-partid') || '';
        return pid.startsWith('msg-') ? pid.slice(4) : null;
    }

    function isNewestChatMessage(msgId) {
        return !!msgId && getLastMessageIdInChat() === msgId;
    }

    function isChatNearBottom(threshold = 56) {
        const area = findChatScrollArea();
        if (!area) return true;
        if (isChatNewestAtTop()) return area.scrollTop <= threshold;
        const distance = area.scrollHeight - area.scrollTop - area.clientHeight;
        return distance <= threshold;
    }

    // Returns true if the bubble for msgId is among the last `n` child elements
    // of the scroll area (i.e. close to the bottom of the chat).
    function isMessageNearBottom(msgId, n = 5) {
        const area = findChatScrollArea();
        if (!area) return true; // can't tell — default to bottom behaviour
        const bubble = findBubble(msgId);
        if (!bubble) return true;
        // Walk up to the direct child of the scroll area
        let node = bubble;
        while (node && node.parentElement !== area) node = node.parentElement;
        if (!node) return true;
        const children = Array.from(area.children);
        const idx = children.indexOf(node);
        if (isChatNewestAtTop()) return idx === -1 || idx < n + 2;
        return idx === -1 || idx >= children.length - n;
    }

    function scrollToBubble(msgId, attempts = 12) {
        const bubble = findBubble(msgId);
        const metaEl = document.querySelector(`[data-partid="nai-meta-${msgId}"]`);
        const targetEl = bubble || metaEl;
        if (targetEl) {
            const area = findChatScrollArea();
            if (area) {
                if (isNewestChatMessage(msgId)) {
                    scrollChatToBottomSettled();
                    return;
                }
                let node = targetEl;
                while (node && node.parentElement !== area) node = node.parentElement;
                (node || targetEl).scrollIntoView({ block: 'center', behavior: 'smooth' });
                return;
            }
        }
        if (attempts > 0) setTimeout(() => scrollToBubble(msgId, attempts - 1), 150);
    }

    // ── Streamr chat (8.4.32) ─────────────────────────────────────────────────
    // Keeps the newest message of the Streamr chat in view: the chat under the
    // image, and the chat box on the image in Cinema mode. Streamr always puts
    // the newest message first in the DOM. With the newest message at the bottom,
    // the list is a reversed column. So scrollTop = 0 shows the newest message in
    // both orders. Only a change of the newest rows scrolls, so a redraw with no
    // new message leaves a player who reads older messages in place.
    const _streamrChatSig = new WeakMap();
    function followStreamrChat() {
        for (const area of document.querySelectorAll('[data-partid="streamr-live-chat-feed"], [data-partid="streamr-chat-overlay"]')) {
            let sig = String(area.childElementCount);
            for (let el = area.firstElementChild, i = 0; el && i < 3; el = el.nextElementSibling, i++) sig += '\n' + el.textContent;
            if (_streamrChatSig.get(area) === sig) continue;
            _streamrChatSig.set(area, sig);
            area.scrollTop = 0;
        }
    }

    // ── Scan & process ────────────────────────────────────────────────────────
    // Called after DOM mutations (debounced at 90ms). For each image meta node found:
    //   - retryPending: clear old preview and regenerate with a new seed
    //   - no preview + cached: restore JPEG from localStorage without an API call
    //   - status==="pending" + seed present + (user-triggered or AUTO_RESTORE_ON_LOAD): generate()
    let debounceTimer = null;

    // ── Startup guard ─────────────────────────────────────────────────────────
    // NAI Script performs several renderChatWindow() calls during startup
    // (e.g. when restoring isTyping state from cache). Each re-render adds/removes
    // nai-btn-gen nodes, which triggers MutationObserver → scheduleScan().
    // We must treat ALL scans within the startup window as "first scan" so that
    // none of them fire generate() without user interaction.
    //
    // startupDeadline: timestamp after which scans are considered "user-triggered".
    // 2500ms covers the worst-case multi-render startup sequence.
    const _startupDeadline = Date.now() + 2500;
    const _isStartupScan = () => Date.now() < _startupDeadline;

    // Also reset the global gen lock on fresh page load (may have been left dirty).
    if (window.__naiAnyGenInProgress) {
        window.__naiAnyGenInProgress = false;
        console.log('[NAI Bridge] Reset stale gen lock on startup.');
    }

    // 60ms debounce — intervals of 100ms+ from the click handler fire as independent scans.
    function scheduleScan() { clearTimeout(debounceTimer); debounceTimer = setTimeout(scanAndProcess, 60); }
    let _lastConsumedForceBottomFlagNode = null;

    async function scanAndProcess() {
        injectStyles();
        // Fail-safe: release stale global lock if nothing is currently generating.
        if ((_anyGenInProgress || window.__naiAnyGenInProgress) && inProgress.size === 0 && _avatarInProgress.size === 0) {
            setGlobalGenLock(false);
        }
        markPhoneWindow();
        applyFullPage();
        if (_onPhoneScan) try { _onPhoneScan(); } catch (_) {}
        keepDialogsOnScreen();
        applyMainLayoutCompensation();
        hideDisableThisScriptButton();
        bindManageTimeClockPulse();
        applyHeaderAvatarHoverAnimation();
        applyClockInputNormalization();
        applyClickrAnimations();
        applyClickrBellX2Sway();
        applyClickrShopAnimations();
        applyClickrUpgradeAnimations();
        applyLustronPollAnimations();
        applyLustronAtSignAnimation();
        flushClickrGainPopupsIfNew();
        applyEmojiButtonStyles();
        applyScrollrButtonStyles();
        applyImgButtonStyles();
        applyAttachmentImageDropZone();
        applyEditMessageImageDropZone();
        applyCreatePostImageDropZone();
        applyBloomrBrowseButtonStyles();
        applyBloomrUpdateModalStyles();
        applyFindByNameModalStyles();
        applySettingsSectionHeaderPadding();
        wireInstructionManagerFields();
        applyTypingIndicator();
        await syncImageReferencesFromDom();
        const typingNow = !!document.querySelector('[data-partid="chat-sim-typing-indicator"], [data-partid^="chat-sim-alt-typing-"]');
        if (typingNow) {
            _chatReplyPending = true;
        } else if (_chatReplyPending) {
            if (!isBottomScrollSuppressed()) scrollChatToBottomSettled();
            _chatReplyPending = false;
        }
        refreshAutoDownloadCache(); // cache autoDownload while DOM is still alive
        await renderScrollrShareThumbs();
        const _wasNearBottomBeforeScan = isChatNearBottom();
        const _forceBottomFlagNode = document.querySelector('[data-partid="chat-force-scroll-bottom-flag"]');
        const _forceBottomFlag = !!_forceBottomFlagNode;

        const isFirstScan = _isStartupScan();
        const pendingPreviewRestores = [];

        // ── Image generation scan ─────────────────────────────────────────────
        // Handles BOTH chat message cards and Scrollr post cards.
        // NAIScript embeds a nai-meta-{msgId} node in every image card with the
        // generation parameters as JSON. Chat bubbles use data-partid="msg-{msgId}";
        // Scrollr post cards also use data-partid="msg-{postId}" for findBubble().
        // One pass for bubbles and cards instead of two whole-page searches per card.
        const _partIdx = new Map();
        for (const pe of document.querySelectorAll('[data-partid^="msg-"], [data-partid^="nai-card-"]')) {
            _partIdx.set(pe.getAttribute('data-partid'), pe);
        }
        for (const meta of findAllMetas()) {
            const { msgId, status, seed } = meta;

            if (meta.discardCard) {
                const areaCard = getDiscardImageAreaEl(msgId, meta.discardContactId);
                if (!areaCard) continue;
                const bridgeState = readDiscardBridgeState();
                if (bridgeState && bridgeState.stripPortraitBusy) continue;
                const regenPending = discardMsgIdIsForceRegenTarget(msgId, bridgeState);
                const regenSig = bridgeState && bridgeState.stripRegenActive
                    ? discardRegenQueueSig(readDiscardRegenQueueItems(bridgeState), bridgeState.stripRegenToken)
                    : '';
                const regenFinished = discardDoneIds.has(msgId)
                    || !!(regenSig && window.__naiDiscardRegenGenDoneSig === regenSig);
                const regenInFlight = !!(regenSig && window.__naiDiscardRegenClearedSig === regenSig && !regenFinished);
                if (inProgress.has(msgId) || regenInFlight || (regenPending && !regenFinished)) continue;
                const hasPreview = !!(areaCard.querySelector('.nai-preview') || areaCard.querySelector('img'));
                if (!hasPreview) {
                    const cached = await sessionLoad(msgId);
                    if (cached && discardRestoreSeedAllowed(msgId, cached.seed)) {
                        pendingPreviewRestores.push({
                            msgId,
                            jpegBase64: cached.jpegBase64,
                            seed: cached.seed,
                            width: cached.width,
                            height: cached.height
                        });
                    }
                }
                continue;
            }

            const bubble = _partIdx.get('msg-' + msgId) || findBubble(msgId);
            const card = _partIdx.get('nai-card-' + msgId) || null;
            if (!bubble && !card) continue;

            const hasPreview = !!(
                (bubble && bubble.querySelector('.nai-preview')) ||
                (card && (card.querySelector('.nai-preview') || card.querySelector('img')))
            );
            const isRetry    = retryPending.has(msgId);

            if (isRetry) {
                continue;
            }

            // Hide download button if no preview exists yet
            if (!hasPreview) {
                const { dl } = findButtons(msgId);
                if (dl) { dl.style.display = 'none'; dl.dataset.naiScanHidden = '1'; }

                let cached = await sessionLoad(msgId);
                // 8.4.17: a cached picture for another seed is an old photo.
                if (cached && meta.seed && cached.seed && String(cached.seed) !== String(meta.seed)) cached = null;
                if (cached) {
                    pendingPreviewRestores.push({
                        msgId,
                        jpegBase64: cached.jpegBase64,
                        seed: cached.seed,
                        width: cached.width,
                        height: cached.height
                    });
                    continue;
                }

                const fallbackId = meta.fallback && meta.fallback.id;
                if (fallbackId) {
                    const fallbackCached = await sessionLoad(fallbackId);
                    if (fallbackCached) {
                        pendingPreviewRestores.push({
                            msgId,
                            jpegBase64: fallbackCached.jpegBase64,
                            seed: meta.seed || fallbackCached.seed,
                            width: meta.width || fallbackCached.width,
                            height: meta.height || fallbackCached.height
                        });
                        continue;
                    }
                }
            }

            // Read autoView flag for this message
            const _autoViewNode = document.querySelector(`[data-partid="nai-auto-view-cfg-${msgId}"]`);
            const _autoView = _autoViewNode && (_autoViewNode.textContent || '').trim().endsWith(':true');

            // Determine if we will actually trigger generation this pass
            const recentlyDone = isRecentDone(msgId);
            const willGenerate = status === 'pending' && seed && !inProgress.has(msgId) && !hasPreview && !recentlyDone &&
                !wasGenDone(meta) &&
                (!isFirstScan || AUTO_RESTORE_ON_LOAD || _autoView);

            // Safety: if bubble was previously auto-hidden but we are not actively
            // auto-generating now (or preview already exists), restore it.
            if (bubble && bubble.classList.contains('nai-autoview-bubble-hidden') && (hasPreview || (!inProgress.has(msgId) && (!_autoView || !willGenerate)))) {
                bubble.classList.remove('nai-autoview-bubble-hidden');
                const stalePh = document.getElementById('nai-av-ph-' + msgId);
                if (stalePh) stalePh.remove();
            }

            if (willGenerate) {
                if (_autoView) {
                    if (!autoviewQueued.has(msgId)) {
                        autoviewQueued.add(msgId);
                        setTimeout(() => {
                            autoviewQueued.delete(msgId);
                            if (!inProgress.has(msgId)) generate(meta);
                        }, 80);
                    }
                } else {
                    generate(meta);
                }
            }
        }

        flushPreviewRestores(pendingPreviewRestores);

        if (_forceBottomFlag) {
            if (_forceBottomFlagNode !== _lastConsumedForceBottomFlagNode) {
                scrollChatToBottomSettled();
                _chatReplyPending = false;
                _lastConsumedForceBottomFlagNode = _forceBottomFlagNode;
            }
        } else {
            _lastConsumedForceBottomFlagNode = null;
        }
        tintRecentDlButton();

        // ── Scrollr generation state UI ─────────────────────────────────────
        syncScrollrGenState();

        // ── Bloomr profile image queue + finish button sync ────────────────
        enqueueBloomrFromDom();
        scanBloomrBrowseView();

        // ── Discard strip-poker NPC image queue ───────────────────────────
        await scanDiscardImages();

        // ── External app explicit memory purge (e.g. Streamr old frames) ── 8.4.20, by Kyras
        const purgeNode = document.querySelector('[data-partid="nai-purge-image-ids"]');
        if (purgeNode) {
            const rawPurge = readHiddenNodeText(purgeNode);
            if (rawPurge && rawPurge !== window.__naiLastPurgePayload) {
                window.__naiLastPurgePayload = rawPurge;
                try {
                    const purgeList = JSON.parse(rawPurge);
                    if (Array.isArray(purgeList)) {
                        for (const pid of purgeList) {
                            const cleanPid = typeof pid === 'string' ? pid.trim() : '';
                            if (!cleanPid || inProgress.has(cleanPid)) continue;
                            sessionDelete(cleanPid);
                            clearLastPng(cleanPid, 'chat');
                            try {
                                const lru = JSON.parse(localStorage.getItem(PNG_LRU_KEY) || '[]');
                                if (Array.isArray(lru) && lru.includes(cleanPid)) {
                                    localStorage.setItem(PNG_LRU_KEY, JSON.stringify(lru.filter(x => x !== cleanPid)));
                                }
                            } catch (_) {}
                        }
                    }
                } catch (_) {}
            }
        }

        syncLustronPostAspectsFromDom();
    }

    // ── Scrollr generation state UI ───────────────────────────────────────────
    // NAIScript injects hidden flag nodes during Scrollr post/comment generation.
    // scrollr-gen-post-flag: set during generateScrollrPost
    // scrollr-gen-comment-flag-{postId}: set during generateScrollrComment
    function syncScrollrGenState() {
        const postFlag    = document.querySelector('[data-partid="scrollr-gen-post-flag"]');
        const commentFlag = document.querySelector('[data-partid^="scrollr-gen-comment-flag-"]');
        const isScrollrGen = !!(postFlag || commentFlag);

        // Explore button: animate with striped class during post gen
        const exploreBtn = document.querySelector('[data-partid="scrollr-explore-btn"]');
        if (exploreBtn) {
            syncStripedButtonVars(exploreBtn);
            if (postFlag) {
                if (!exploreBtn.classList.contains('nai-gen-striped')) exploreBtn.classList.add('nai-gen-striped');
            } else {
                exploreBtn.classList.remove('nai-gen-striped');
            }
            exploreBtn.disabled = isScrollrGen;
        }

        // All refresh-cw buttons: disable during any scrollr gen
        document.querySelectorAll('[data-partid^="scrollr-refresh-"]').forEach(btn => {
            btn.disabled = isScrollrGen;
            btn.style.opacity = isScrollrGen ? '0.25' : '';
        });

        // During comment gen: inject typing dots into the target post card
        if (commentFlag) {
            const commentPartId = commentFlag.getAttribute('data-partid') || '';
            const targetPostId  = commentPartId.replace('scrollr-gen-comment-flag-', '');
            const postCard = findBubble(targetPostId);
            // Keep "No comments yet" hidden for the duration of generation (re-render may restore it)
            const noCommentsEl = postCard && postCard.querySelector(`[data-partid="scrollr-no-comments-${targetPostId}"]`);
            if (noCommentsEl) noCommentsEl.style.display = 'none';
            if (postCard && !postCard.querySelector('.nai-scrollr-comment-dots')) {
                const dotsContainer = document.createElement('div');
                dotsContainer.className = 'nai-scrollr-comment-dots';
                dotsContainer.style.cssText = 'padding:4px 0;text-align:left;';
                const dots = document.createElement('div');
                dots.className = 'nai-typing-dots';
                for (let i = 0; i < 3; i++) { const s = document.createElement('span'); dots.appendChild(s); }
                dotsContainer.appendChild(dots);
                // Insert ABOVE the comment input row (explicit row id from NAIScript)
                const inputRow = postCard.querySelector(`[data-partid="scrollr-comment-input-row-${targetPostId}"]`);
                const insertBefore = inputRow && inputRow.parentElement === postCard ? inputRow : postCard.lastChild;
                postCard.insertBefore(dotsContainer, insertBefore);
            }
        } else {
            // No comment gen active — remove any injected dots
            document.querySelectorAll('.nai-scrollr-comment-dots').forEach(e => e.remove());
        }
    }

    // ── Click interception ────────────────────────────────────────────────────
    document.addEventListener('click', e => {
        const btn = e.target.closest('button');
        if (!btn) return;
        const partId = btn.getAttribute('data-partid') || '';

        // Profile Options modal: show browse spinner immediately on image regen actions.
        const btnText = (btn.textContent || '').trim();
        if (btnText === 'Update Image' || btnText === 'Update ALL') {
            const hasProfileOptions = Array.from(document.querySelectorAll('h1,h2,h3,div,span')).some(el => (el.textContent || '').trim() === 'Profile Options');
            if (hasProfileOptions) {
                const container = document.querySelector('[data-partid^="bloomr_browse_view_img_"]');
                if (container) showBloomrBrowseSpinner(container);
            }
        }

        if (!/^(nai-|scrollr-|chat-sim-|bloomr-)/.test(partId)) return;

        if (partId.startsWith('bloomr-browse-dl-btn-')) {
            e.stopImmediatePropagation();
            e.preventDefault();
            const lorebookId = partId.replace('bloomr-browse-dl-btn-', '');
            downloadBloomrBrowseFromCache(lorebookId);
            return;
        }

        if (partId === 'nai-btn-load-older') {
            suppressBottomScroll(2200);
            const area = findChatScrollArea();
            if (area) area.scrollTop = 0;
            return;
        }

        if (partId === 'chat-sim-send-btn') {
            _chatReplyPending = true;
            return;
        }

        // Avatar gen button — snapshot ready SD prompt and negative (built by NAI) before modal closes
        if (partId.startsWith('nai-avatar-gen-btn-')) {
            const lorebookId = partId.replace('nai-avatar-gen-btn-', '');
            if (!lorebookId) return;
            const promptNode   = document.querySelector(`[data-partid="nai-avatar-sd-prompt-${lorebookId}"]`);
            const negativeNode = document.querySelector(`[data-partid="nai-avatar-sd-negative-${lorebookId}"]`);
            const charPromptNode = document.querySelector(`[data-partid="nai-avatar-sd-charprompt-${lorebookId}"]`);
            const charNegativeNode = document.querySelector(`[data-partid="nai-avatar-sd-charnegative-${lorebookId}"]`);
            const readNodeText = (node) => {
                if (!node) return '';
                // NAI renders box > text as wrapper div > inner element; try deepest text first
                const leaf = node.querySelector('span, p, div') || node;
                return (leaf.textContent || node.textContent || '').trim();
            };
            // 8.4.17: the script's app cache is not in localStorage, so this
            // could never find anything; the hidden parts are the source.
            const liveFromCache = null;
            const promptFromNode = readNodeText(promptNode);
            const negativeFromNode = readNodeText(negativeNode);
            const charPromptFromNode = readNodeText(charPromptNode);
            const charNegativeFromNode = readNodeText(charNegativeNode);
            // Never scrape arbitrary <textarea> values — NovelAI's story Memory field
            // sits on the same page and was incorrectly used as the SD prompt.
            const resolvedPrompt = promptFromNode || (liveFromCache && liveFromCache.prompt) || '';
            const resolvedNegative = negativeFromNode || (liveFromCache && liveFromCache.negative) || '';
            const charPrompt = charPromptFromNode || (liveFromCache && liveFromCache.charPrompt) || '';
            const charNegative = charNegativeFromNode || (liveFromCache && liveFromCache.charNegative) || '';

            _avatarPromptCache[lorebookId] = {
                prompt: resolvedPrompt,
                negative: resolvedNegative,
                charCaptions: charPrompt || charNegative ? [{ charPrompt, charNegative }] : []
            };
            dbg('avatar prompt: ' + (_avatarPromptCache[lorebookId].prompt || '').slice(0, 40));
            dbg('avatar neg: ' + readNodeText(negativeNode).slice(0,40));
            setTimeout(() => generateContactAvatar(lorebookId), 80);
            return;
        }

        // ── Wallpaper generation ──────────────────────────────────────────────
        // NAI renders a "Generate Wallpaper" modal with:
        //   - a <textarea> for the prompt (read directly from DOM)
        //   - data-partid="nai-wallpaper-sd-negative" (hidden node with negative from prefs)
        //   - data-partid="nai-wallpaper-gen-btn" (this button)
        // Bridge intercepts the click, reads prompt + negative, generates 768×1280, downloads JPEG.
        // ── Scrollr comment refresh ───────────────────────────────────────────
        // When user clicks the refresh-cw button on a post that shows "No comments yet",
        // immediately remove that placeholder so it doesn't flicker during generation.
        if (partId.startsWith('scrollr-refresh-')) {
            const targetPostId = partId.replace('scrollr-refresh-', '');
            const postCard = document.querySelector(`[data-partid="msg-${targetPostId}"]`);
            if (postCard) {
                const noCommentsLabel = postCard.querySelector(`[data-partid="scrollr-no-comments-${targetPostId}"]`);
                if (noCommentsLabel) {
                    noCommentsLabel.style.display = 'none';
                } else {
                    const walker = document.createTreeWalker(postCard, NodeFilter.SHOW_TEXT, null);
                    let tNode;
                    while ((tNode = walker.nextNode())) {
                        if (tNode.textContent && tNode.textContent.includes('No comments yet')) {
                            const el = tNode.parentElement;
                            if (el) { el.style.display = 'none'; }
                            break;
                        }
                    }
                }
            }
            return; // let NAI handle the actual click / callback
        }

        if (partId === 'nai-wallpaper-gen-btn') {
            // 8.4.17: the click is no longer swallowed, so the script's own
            // callback closes the window (it stayed stuck open).

            // Find the prompt textarea — walk up from the button to the modal, then find <textarea>
            let modalEl = btn.parentElement;
            for (let d = 0; modalEl && d < 20; d++, modalEl = modalEl.parentElement) {
                if (modalEl.querySelector('textarea')) break;
            }
            const textarea = modalEl ? modalEl.querySelector('textarea') : null;
            const prompt   = textarea ? textarea.value.trim() : '';

            const negNode   = document.querySelector('[data-partid="nai-wallpaper-sd-negative"]');
            const readNText = (n) => {
                if (!n) return '';
                const leaf = n.querySelector('span, p, div') || n;
                return (leaf.textContent || n.textContent || '').trim();
            };
            const negative = readNText(negNode);

            if (!prompt) {
                e.stopImmediatePropagation();
                e.preventDefault();
                toast('Enter a wallpaper description first.', '#7f3d1a', 4000);
                return;
            }

            generateWallpaper(prompt, negative, btn);
            return;
        }

        const isGenBtn    = partId.startsWith('nai-btn-gen-');
        const isDlBtn     = partId.startsWith('nai-btn-dl-');
        const isViewBtn   = partId.startsWith('nai-btn-view-');  // full-card button (phase 1)
        // Retry: gen button after image already exists
        const isRetryBtn  = isGenBtn;
        if (!isGenBtn && !isDlBtn && !isViewBtn) return;

        const foundMsgId = partId.replace(/^nai-btn-(gen|dl|view)-/, '');
        if (!foundMsgId) return;

        const runGenerateWhenNodeReady = (meta, clearPreviewFirst = false, attempts = 24) => {
            const tryRun = (left) => {
                if (inProgress.has(foundMsgId)) return;
                const bubbleNow = findBubble(foundMsgId);
                const cardNow = document.querySelector(`[data-partid="nai-card-${foundMsgId}"]`);
                if (bubbleNow || cardNow || left <= 0) {
                    if (clearPreviewFirst) clearPreview(foundMsgId);
                    generate(meta);
                    return;
                }
                setTimeout(() => tryRun(left - 1), 60);
            };
            tryRun(attempts);
        };

        if (isDlBtn) {
            e.stopImmediatePropagation();
            e.preventDefault();
            invalidateMetaCache();
            const metas = findAllMetas();
            const meta = metas.find(m => m.msgId === foundMsgId);
            if (meta) {
                downloadDirect(enrichMetaWithFlexy(meta));
            } else {
                toast('Image metadata not found — open the chat/post and retry', '#7f3d1a', 4000);
            }
            return;
        }

        // nai-btn-view-: full-card click in phase 1 — prevent NAI's modal, trigger nai-btn-gen instead
        if (isViewBtn) {
            e.stopImmediatePropagation();
            e.preventDefault();
            // Click the hidden gen button to trigger NAI's _genCallback (requestImageGeneration)
            const genBtn = document.querySelector(`[data-partid="nai-btn-gen-${foundMsgId}"]`);
            if (genBtn) {
                genBtn.click();
            }
            // Poll for new seed then generate
            invalidateMetaCache();
            const pollForSeed = (attempts) => {
                if (attempts <= 0) { scheduleScan(); return; }
                invalidateMetaCache();
                const metas = findAllMetas();
                const m = metas.find(x => x.msgId === foundMsgId);
                if (m && m.seed && m.status === 'pending' && !inProgress.has(foundMsgId)) {
                    runGenerateWhenNodeReady(m, false);
                } else {
                    setTimeout(() => pollForSeed(attempts - 1), 60);
                }
            };
            setTimeout(() => pollForSeed(25), 100);
            return;
        }

        if (isRetryBtn) {
            if (isDiscardMsgId(foundMsgId)) {
                e.stopImmediatePropagation();
                e.preventDefault();
                invalidateMetaCache();
                const metas = findAllMetas();
                const m = metas.find(x => x.msgId === foundMsgId);
                if (m && !inProgress.has(foundMsgId)) {
                    sessionDelete(foundMsgId);
                    clearPreview(foundMsgId);
                    hideAllCorners(foundMsgId);
                    const retryMeta = {
                        ...m,
                        seed: Math.floor(Math.random() * 4294967296),
                        status: 'pending',
                        discardCard: true
                    };
                    generate(retryMeta);
                }
                return;
            }
            sessionDelete(foundMsgId);
            retryPending.add(foundMsgId);
            suppressBottomScroll(2200);
            hideAllCorners(foundMsgId);  // hide all buttons immediately during retry
            if (isLustronCard(foundMsgId)) {
                invalidateMetaCache();
                const lustronMeta = findAllMetas().find(x => x.msgId === foundMsgId);
                if (lustronMeta) {
                    const lw = lustronMeta.displayWidth || lustronMeta.width;
                    const lh = lustronMeta.displayHeight || lustronMeta.height;
                    applyLustronCardAspectRatio(foundMsgId, lw, lh);
                }
            }
            // NAI's callback runs AFTER TM's click capture:
            //   1. TM intercepts click here (capture=true)
            //   2. NAI's onClick runs: upsertImgRequest (writes new seed to IDB) → renderChatWindow (updates DOM)
            // We must wait for DOM to reflect the new seed before reading meta.
            // Poll the nai-meta node until seed changes from the current value.
            const oldSeed = (() => {
                const metas = findAllMetas();
                const m = metas.find(x => x.msgId === foundMsgId);
                return m ? m.seed : null;
            })();
            invalidateMetaCache();

            const pollForNewSeed = (attempts) => {
                if (attempts <= 0) {
                    dbg('retry poll timeout — using current DOM meta');
                    if (!inProgress.has(foundMsgId)) {
                        const metas = findAllMetas();
                        const m = metas.find(x => x.msgId === foundMsgId);
                        if (m && m.seed && (!oldSeed || m.seed !== oldSeed)) {
                            runGenerateWhenNodeReady(m, true);
                        } else {
                            retryPending.delete(foundMsgId);
                            setButtonsAfterError(foundMsgId);
                            setBubbleLabel(foundMsgId, '⚠️ Retry timeout');
                            scheduleScan();
                        }
                    }
                    return;
                }
                invalidateMetaCache();
                const metas = findAllMetas();
                const m = metas.find(x => x.msgId === foundMsgId);
                if (m && m.seed && m.seed !== oldSeed) {
                    dbg('retry: new seed=' + m.seed + ' w=' + m.width + ' h=' + m.height);
                    if (isLustronCard(foundMsgId)) {
                        const lw = m.displayWidth || m.width;
                        const lh = m.displayHeight || m.height;
                        applyLustronCardAspectRatio(foundMsgId, lw, lh);
                    }
                    if (!inProgress.has(foundMsgId)) runGenerateWhenNodeReady(m, true);
                } else {
                    setTimeout(() => pollForNewSeed(attempts - 1), 60);
                }
            };
            dbg('retry: oldSeed=' + oldSeed + ', polling...');
            // Slow storage/UI updates can take >1s; allow a wider retry window before giving up.
            setTimeout(() => pollForNewSeed(70), 80);

        } else {
            setBubbleLabel(foundMsgId, '📥 Downloading...');
            // NAI callback runs after TM's capture listener. Poll DOM until seed appears.
            const pollForSeed = (attempts) => {
                if (attempts <= 0) {
                    dbg('first-press poll timeout for ' + foundMsgId.slice(0, 8));
                    scheduleScan(); // last resort fallback
                    return;
                }
                invalidateMetaCache();
                const metas = findAllMetas();
                const m = metas.find(x => x.msgId === foundMsgId);
                if (m && m.seed && m.status === 'pending' && !inProgress.has(foundMsgId)) {
                    dbg('first-press: seed=' + m.seed);
                    runGenerateWhenNodeReady(m, false);
                } else {
                    setTimeout(() => pollForSeed(attempts - 1), 60);
                }
            };
            // Same resilience for first generation presses.
            setTimeout(() => pollForSeed(70), 80);
        }
    }, true);

    // Attribute mutations (e.g. CSS animations, class toggles) are intentionally not observed
    // to avoid triggering scans on every animation frame.
    // 8.4.18: Clickr and Bloomr effects add and remove dozens of nodes; those
    // changes alone no longer set off a full page scan.
    const _onlyFx = (records) => records.every(r =>
        Array.from(r.addedNodes).concat(Array.from(r.removedNodes)).every(n => n && n.__naiFx === true));
    // 8.4.25: Settings › Debug info (NAIPhone 9.1.9) cannot see the bridge, so the
    // bridge writes its own version over the text box's "Bridge: not found" line.
    // The script's onChange for that box does nothing, so the new text stays.
    function fillDebugInfoBridgeLine() {
        try {
            const host = document.querySelector('[data-partid="nai-debug-info"]');
            if (!host) return;
            const input = host.matches('textarea,input') ? host : host.querySelector('textarea,input');
            if (!input || !/^Bridge: not found.*$/m.test(input.value)) return;
            const next = input.value.replace(/^Bridge: not found.*$/m, 'Bridge: ' + BRIDGE_VERSION);
            const proto = input instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
            const desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && typeof desc.set === 'function') desc.set.call(input, next);
            else input.value = next;
            input.dispatchEvent(new Event('input', { bubbles: true }));
        } catch (_) {}
    }

    const observer = new MutationObserver((records) => {
        if (records && records.length && _onlyFx(records)) return;
        fillDebugInfoBridgeLine();
        invalidateMetaCache();
        _bubbleCache.clear();
        followStreamrChat();
        scheduleScan();
        // Also check if a gallery host just appeared
        tryBuildGallery();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // Some app windows open by toggling existing DOM nodes instead of inserting new ones.
    // Rescan shortly after clicks so padding overrides still apply on manual open.
    document.addEventListener('click', (e) => {
        const target = e.target instanceof Element ? e.target.closest('[data-partid]') : null;
        const p = target instanceof HTMLElement ? (target.getAttribute('data-partid') || '') : '';
        if (!/^(nai-|scrollr-|chat-sim-)/.test(p)) return;
        scheduleScan();
        window.setTimeout(scheduleScan, 120);
        window.setTimeout(scheduleScan, 300);
    }, true);

    // ── Mapr pin drag (8.4.24) ────────────────────────────────────────────────
    // Mapr draws each map pin as a button "mapr-pin-<locationId>", placed in %
    // inside "mapr-canvas-box". In Pin mode, Mapr also adds a hidden text input
    // "mapr-drop-pin". The bridge drags a pin only while that input exists. On
    // drop it types {"locationId","x","y","n"} into the input, and Mapr saves
    // the new place. The script cannot see pointer events, so this is the path.
    // A re-render can replace the pin element during a drag, so every step
    // looks the pin up again by its part ID.
    const PIN_DRAG_START_PX = 5;
    let _pinDrag = null;
    let _pinDragEatClickUntil = 0;

    function _pinDropInput() {
        const host = document.querySelector('[data-partid="mapr-drop-pin"]');
        if (!host) return null;
        return host.matches('input,textarea') ? host : host.querySelector('input,textarea');
    }
    function _pinEl(partId) {
        return document.querySelector('[data-partid="' + partId + '"]');
    }
    function _pinPercent(clientX, clientY) {
        const box = document.querySelector('[data-partid="mapr-canvas-box"]');
        const r = box && box.getBoundingClientRect();
        if (!r || r.width < 10 || r.height < 10) return null;
        // Mapr draws a pin at x 8..90 and y 10..90, so a drop outside that
        // range lands on the nearest edge, the same as on the map.
        const x = Math.max(8, Math.min(90, ((clientX - r.left) / r.width) * 100));
        const y = Math.max(10, Math.min(90, ((clientY - r.top) / r.height) * 100));
        return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    }
    function _pinDragEnd(cancel) {
        const d = _pinDrag;
        _pinDrag = null;
        if (!d || !d.moving) return;
        const el = _pinEl(d.partId);
        if (el) el.classList.remove('nai-pin-dragging');
        const input = _pinDropInput();
        if (cancel || !d.last || !input) {
            if (el) { el.style.left = d.left; el.style.top = d.top; }
            return;
        }
        const value = JSON.stringify({
            locationId: d.partId.slice('mapr-pin-'.length),
            x: d.last.x, y: d.last.y,
            n: Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
        });
        const desc = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
        if (desc && typeof desc.set === 'function' && input instanceof HTMLInputElement) desc.set.call(input, value);
        else input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    document.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !(e.target instanceof Element)) return;
        const pin = e.target.closest('[data-partid^="mapr-pin-"]');
        if (!pin || !_pinDropInput()) return;
        if (!pin.closest('[data-partid="mapr-canvas-box"]')) return;
        _pinDrag = {
            partId: pin.getAttribute('data-partid'),
            pointerId: e.pointerId,
            startX: e.clientX, startY: e.clientY,
            left: pin.style.left, top: pin.style.top,
            moving: false, last: null
        };
    }, true);

    window.addEventListener('pointermove', (e) => {
        const d = _pinDrag;
        if (!d || e.pointerId !== d.pointerId) return;
        if (!d.moving) {
            if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < PIN_DRAG_START_PX) return;
            if (!_pinDropInput()) { _pinDrag = null; return; }
            d.moving = true;
        }
        e.preventDefault();
        const pos = _pinPercent(e.clientX, e.clientY);
        const el = _pinEl(d.partId);
        if (!pos || !el) return;
        d.last = pos;
        el.classList.add('nai-pin-dragging');
        el.style.left = pos.x + '%';
        el.style.top = pos.y + '%';
    }, { capture: true, passive: false });

    window.addEventListener('pointerup', (e) => {
        const d = _pinDrag;
        if (!d || e.pointerId !== d.pointerId) return;
        // A drag ends with a click on the pin. Mapr would read that click as
        // "select this pin" and draw the map again before the drop arrives.
        if (d.moving) _pinDragEatClickUntil = Date.now() + 400;
        _pinDragEnd(false);
    }, true);
    window.addEventListener('pointercancel', (e) => {
        if (_pinDrag && e.pointerId === _pinDrag.pointerId) _pinDragEnd(true);
    }, true);
    window.addEventListener('click', (e) => {
        if (Date.now() > _pinDragEatClickUntil) return;
        if (!(e.target instanceof Element) || !e.target.closest('[data-partid^="mapr-pin-"]')) return;
        _pinDragEatClickUntil = 0;
        e.preventDefault();
        e.stopImmediatePropagation();
    }, true);

    // ── Gallery ───────────────────────────────────────────────────────────────
    // NAI Script opens a modal with two special nodes:
    //   data-partid="nai-gallery-meta"  → hidden JSON array of GalleryItem
    //   data-partid="nai-gallery-grid"  → host container TM fills with real DOM
    //
    // GalleryItem: { msgId, contactId, seed, prompt, negative, width, height }

    let _galleryItems  = [];
    let _galleryDlLock = false;
    let _galleryUiCfg = { cornerInset: 4, eyeTop: 4, iconSize: 12 };

    let _galleryBuildTimer = null;

    const GALLERY_BTN_ICONS = {
        share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><path d="M8.59 13.51 15.42 17.49"></path><path d="M15.41 6.51 8.59 10.49"></path></svg>',
        eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12Z"></path><circle cx="12" cy="12" r="3"></circle></svg>',
        download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><path d="M7 10l5 5 5-5"></path><path d="M12 15V3"></path></svg>'
    };

    function setGalleryButtonIcon(btn, iconName) {
        btn.textContent = '';
        btn.innerHTML = GALLERY_BTN_ICONS[iconName] || '';
    }

    function parseMetaText(el) {
        let jsonText = '';
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
        let node;
        while ((node = walker.nextNode())) {
            const t = (node.textContent || '').trim();
            if (t.startsWith('{') || t.startsWith('[')) { jsonText = t; break; }
            if (t.includes('{') && t.includes('"msgId"')) {
                jsonText = t.slice(t.indexOf('{'));
                break;
            }
        }
        if (!jsonText) jsonText = (el.textContent || '').trim();
        return jsonText;
    }

    function parseGalleryUiConfig() {
        const cfgEl = document.querySelector('[data-partid="nai-gallery-ui-config"]');
        if (!cfgEl) return;
        const raw = parseMetaText(cfgEl);
        if (!raw || !raw.startsWith('{')) return;
        try {
            const parsed = JSON.parse(raw);
            const cornerInset = Number(parsed.cornerInset);
            const eyeTop = Number(parsed.eyeTop);
            const iconSize = Number(parsed.iconSize);
            _galleryUiCfg = {
                cornerInset: Number.isFinite(cornerInset) ? Math.max(0, cornerInset) : 4,
                eyeTop: Number.isFinite(eyeTop) ? Math.max(0, eyeTop) : 4,
                iconSize: Number.isFinite(iconSize) ? Math.max(8, iconSize) : 12
            };
        } catch (_) {
            _galleryUiCfg = { cornerInset: 4, eyeTop: 4, iconSize: 12 };
        }
    }

    async function renderScrollrShareThumbs() {
        const metaNodes = document.querySelectorAll('[data-partid^="nai-share-meta-"]');
        for (const metaNode of metaNodes) {
            const raw = parseMetaText(metaNode);
            if (!raw || !raw.startsWith('{')) continue;
            let meta;
            try { meta = JSON.parse(raw); } catch { continue; }
            const host = document.querySelector(`[data-partid="nai-share-thumb-${meta.msgId}"]`);
            if (!host) continue;
            const cached = await sessionLoad(meta.msgId);
            const existing = host.querySelector('img[data-nai-share-thumb="1"]');
            if (!cached) {
                if (existing) existing.remove();
                continue;
            }
            if (existing) continue;
            const img = document.createElement('img');
            const fullSrc = previewSrc(cached.jpegBase64);
            img.dataset.naiShareThumb = '1';
            img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;pointer-events:none;image-rendering:high-quality;-ms-interpolation-mode:bicubic;backface-visibility:hidden;transform:translateZ(0);';
            host.insertBefore(img, host.firstChild);
            buildSquareThumb(fullSrc, 90).then((thumbSrc) => {
                if (img.isConnected) img.src = thumbSrc;
            });
        }
    }

    function tryBuildGallery(attempt) {
        attempt = attempt || 0;
        const metaEl = document.querySelector('[data-partid="nai-gallery-meta"]');
        const gridEl = document.querySelector('[data-partid="nai-gallery-grid"]');

        // If nodes not yet in DOM, retry up to 20 times (2 seconds total)
        if (!metaEl || !gridEl) {
            if (attempt < 20) {
                clearTimeout(_galleryBuildTimer);
                _galleryBuildTimer = setTimeout(() => tryBuildGallery(attempt + 1), 100);
            }
            return;
        }
        if (gridEl.querySelector('.nai-gal-inner')) return; // already built

        parseGalleryUiConfig();

        // Parse JSON from hidden text node (NAI renders id→data-partid on box elements)
        let items = [];
        try {
            // Try every text-containing child because NAI wraps text in extra spans
            const allText = Array.from(metaEl.querySelectorAll('*'))
                .map(el => el.childNodes)
                .reduce((acc, nl) => { nl.forEach(n => { if (n.nodeType === 3) acc.push(n.textContent); }); return acc; }, [])
                .join('');
            const raw = allText.trim() || (metaEl.textContent || '').trim();
            if (raw.startsWith('[')) items = JSON.parse(raw);
            else {
                // May not be fully rendered yet — retry
                if (attempt < 20) {
                    clearTimeout(_galleryBuildTimer);
                    _galleryBuildTimer = setTimeout(() => tryBuildGallery(attempt + 1), 100);
                }
                return;
            }
        } catch(e) {
            console.error('[NAI Gallery] meta parse error', e);
            if (attempt < 10) setTimeout(() => tryBuildGallery(attempt + 1), 150);
            return;
        }

        _galleryItems = items;
        renderGalleryGrid(gridEl, items);
    }

    async function renderGalleryGrid(gridEl, items) {
        // Inject gallery CSS once
        if (!document.getElementById('nai-gal-css')) {
            const st = document.createElement('style');
            st.id = 'nai-gal-css';
            st.textContent = `
.nai-gal-inner{display:flex;flex-wrap:wrap;gap:4px;align-content:flex-start;justify-content:flex-start;align-items:flex-start;
    margin:0;padding:4px 4px;flex:1 1 auto;max-height:none;overflow-y:auto;overflow-x:hidden;box-sizing:border-box;width:100%;}
.nai-gal-scroll{width:100%;padding:4px 0;margin:0;background:transparent;border:none;
    color:#ccc;font-size:0.85em;line-height:1.2;cursor:pointer;flex:0 0 auto;}
.nai-gal-cell{position:relative;width:60px;height:60px;min-width:60px;border-radius:4px;
    overflow:hidden;background:#2a2a2e;border:none;flex-shrink:0;}
.nai-gal-cell img{width:100%;height:100%;object-fit:cover;display:block;cursor:zoom-in;
    image-rendering:high-quality;-ms-interpolation-mode:bicubic;}
.nai-gal-ph{width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:22px;}
.nai-gal-dl,.nai-gal-go,.nai-gal-share{position:absolute;background:transparent;border:none;padding:0;
    width:16px;height:16px;line-height:1;cursor:pointer;display:flex;
    align-items:center;justify-content:center;opacity:0.7;transition:opacity 0.12s;
    color:#fff;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.9)) drop-shadow(0 0 2px rgba(0,0,0,0.7));}
.nai-gal-dl{bottom:4px;right:4px;}
.nai-gal-go{top:4px;right:4px;}
.nai-gal-share{bottom:4px;left:4px;}
.nai-gal-dl svg,.nai-gal-go svg,.nai-gal-share svg{width:12px;height:12px;pointer-events:none;}
.nai-gal-dl:hover,.nai-gal-go:hover,.nai-gal-share:hover{opacity:1;}
.nai-gal-dl:disabled{opacity:0.2;cursor:default;}
.nai-gal-busy{animation:nai-gal-pulse 1.5s ease-in-out infinite;
    outline:2px solid #6366f1;outline-offset:2px;}
@keyframes nai-gal-pulse{
    0%,100%{outline-color:#6366f1;box-shadow:0 0 4px rgba(99,102,241,0.7);}
    50%{outline-color:#ec4899;box-shadow:0 0 8px rgba(236,72,153,0.85);}}
`;
            document.head.appendChild(st);
        }

        const inner = document.createElement('div');
        inner.className = 'nai-gal-inner';

        if (items.length === 0) {
            const msg = document.createElement('div');
            msg.style.cssText = 'width:100%;padding:20px 0;text-align:center;opacity:0.6;font-size:0.9em;';
            msg.textContent = 'No generated images found.';
            inner.appendChild(msg);
        } else {
            const cells = await Promise.all(items.map((item, idx) => buildGalleryCell(item, idx, inner)));
            cells.forEach(cell => inner.appendChild(cell));
        }

        const parent = gridEl.parentElement;
        if (parent) {
            parent.style.display = 'flex';
            parent.style.flexDirection = 'column';
            parent.style.flex = '1 1 auto';
            parent.style.minHeight = '0';
            parent.style.overflow = 'hidden';
            parent.querySelectorAll('.nai-gal-scroll-ext').forEach(el => el.remove());
        }

        gridEl.innerHTML = '';
        gridEl.style.display = 'flex';
        gridEl.style.flex = '1 1 auto';
        gridEl.style.flexDirection = 'column';
        gridEl.style.overflow = 'hidden';
        gridEl.style.padding = '0';
        gridEl.style.margin = '0';
        gridEl.style.background = 'rgba(0, 0, 0, 0.3)';
        gridEl.style.borderTop = '1px solid rgba(255,255,255,0.12)';
        gridEl.style.borderBottom = '1px solid rgba(255,255,255,0.12)';
        gridEl.style.borderLeft = 'none';
        gridEl.style.borderRight = 'none';
        gridEl.style.borderRadius = '0';
        gridEl.style.boxSizing = 'border-box';
        gridEl.style.minHeight = '0';
        gridEl.appendChild(inner);

        if (items.length > 0 && parent) {
            const resolveNativeScrollBtn = (partId, label) => {
                const byPart = parent.querySelector(`[data-partid="${partId}"]`) || document.querySelector(`[data-partid="${partId}"]`);
                if (byPart) {
                    if (byPart.tagName === 'BUTTON') return byPart;
                    const nested = byPart.querySelector('button');
                    if (nested) return nested;
                }
                const allBtns = Array.from(parent.querySelectorAll('button'));
                return allBtns.find(btn => (btn.textContent || '').includes(label));
            };
            const topNative = resolveNativeScrollBtn('nai-gallery-scroll-top', 'Scroll to the top');
            const bottomNative = resolveNativeScrollBtn('nai-gallery-scroll-bottom', 'Scroll to the bottom');

            const bindNativeScroll = (btn, toBottom) => {
                if (!btn || btn.dataset.naiGalScrollBound === '1') return;
                btn.dataset.naiGalScrollBound = '1';
                btn.addEventListener('click', () => {
                    inner.scrollTop = toBottom ? inner.scrollHeight : 0;
                });
            };

            const styleNativeScroll = (btn) => {
                if (!btn) return;
                // TM re-enables native scroll controls; NAI sets them disabled by default (opacity 0.45).
                btn.disabled = false;
                btn.style.opacity = '';
                btn.style.display = '';
            };

            bindNativeScroll(topNative, false);
            bindNativeScroll(bottomNative, true);
            styleNativeScroll(topNative);
            styleNativeScroll(bottomNative);
        }
    }

    async function buildGalleryCell(item, idx, innerRef) {
        const cell = document.createElement('div');
        cell.className = 'nai-gal-cell';
        cell.dataset.gidx = String(idx);

        // Load JPEG preview from IDB cache.
        const cached = await sessionLoad(item.msgId);
        const jpegB64 = cached ? cached.jpegBase64 : null;

        if (jpegB64) {
            attachImg(cell, jpegB64, item);
        } else {
            const ph = document.createElement('div');
            ph.className = 'nai-gal-ph';
            ph.textContent = '🖼️';
            cell.appendChild(ph);
        }

        // 📥 Download button (bottom-right)
        const dlBtn = document.createElement('button');
        dlBtn.className = 'nai-gal-dl';
        dlBtn.title = 'Download';
        setGalleryButtonIcon(dlBtn, 'download');
        dlBtn.addEventListener('click', e => {
            e.stopPropagation();
            galDownload(item, cell, innerRef);
        });
        cell.appendChild(dlBtn);

        // 👁 Go-to-chat: TM creates visible button; on click it .click()s the hidden
        // NAI-rendered button (data-partid="nai-gal-go-{msgId}") which has the real
        // renderChatWindow(contactId) callback baked in by NAI Script.
        const goBtn = document.createElement('button');
        goBtn.className = 'nai-gal-go';
        goBtn.title = 'Go to message';
        setGalleryButtonIcon(goBtn, 'eye');
        goBtn.addEventListener('click', e => {
            e.stopPropagation();

            // Close the gallery modal: walk up from grid to fixed/high-z container, find × button
            const gridEl = document.querySelector('[data-partid="nai-gallery-grid"]');
            // 8.4.17: only when the gallery is in a dialog; inside the phone this
            // found and closed the whole phone window.
            const _galDialog = gridEl ? gridEl.closest('[role="dialog"]') : null;
            if (_galDialog) {
                const node = _galDialog;
                {
                    const closeBtn = Array.from(node.querySelectorAll('button')).find(b =>
                        ['×', '✕', 'x', 'X', '✖'].includes((b.textContent || '').trim()) ||
                        (b.getAttribute('aria-label') || '').toLowerCase() === 'close'
                    );
                    if (closeBtn) closeBtn.click();
                }
            }

            // Click the hidden NAI button to open the correct chat
            const naiBtn = document.querySelector(`[data-partid="nai-gal-go-${item.msgId}"] button`) ||
                           document.querySelector(`[data-partid="nai-gal-go-${item.msgId}"]`);
            if (naiBtn) naiBtn.click();

            // After NAI re-renders the chat window, scroll to the target bubble.
            // Suppress default bottom scroll while this jump is in progress.
            const targetMsgId = item.msgId;
            suppressBottomScroll(5000);
            setTimeout(() => scrollToBubble(targetMsgId, 30), 220);
        });
        cell.appendChild(goBtn);

        // 🔗 Share button (bottom-left) calls hidden NAI callback.
        const shareBtn = document.createElement('button');
        shareBtn.className = 'nai-gal-share';
        shareBtn.title = 'Share';
        setGalleryButtonIcon(shareBtn, 'share');
        shareBtn.addEventListener('click', e => {
            e.stopPropagation();
            const naiShareBtn = document.querySelector(`[data-partid="nai-gal-share-${item.msgId}"] button`) ||
                               document.querySelector(`[data-partid="nai-gal-share-${item.msgId}"]`);
            if (naiShareBtn) naiShareBtn.click();
        });
        cell.appendChild(shareBtn);

        const applyGalleryButtonGeometry = (btn, role) => {
            const inset = _galleryUiCfg.cornerInset;
            const eyeTop = _galleryUiCfg.eyeTop;
            const size = _galleryUiCfg.iconSize;
            btn.style.width = size + 'px';
            btn.style.height = size + 'px';
            if (role === 'go') {
                btn.style.top = eyeTop + 'px';
                btn.style.right = inset + 'px';
            } else if (role === 'share') {
                btn.style.bottom = inset + 'px';
                btn.style.left = inset + 'px';
            } else {
                btn.style.bottom = inset + 'px';
                btn.style.right = inset + 'px';
            }
            const svg = btn.querySelector('svg');
            if (svg) {
                svg.style.width = size + 'px';
                svg.style.height = size + 'px';
            }
        };
        applyGalleryButtonGeometry(goBtn, 'go');
        applyGalleryButtonGeometry(shareBtn, 'share');
        applyGalleryButtonGeometry(dlBtn, 'dl');

        return cell;
    }

    function attachImg(cell, jpegB64, item) {
        const src = previewSrc(jpegB64);

        const insertImgEl = (thumbSrc) => {
            const img = document.createElement('img');
            img.src   = thumbSrc;
            img.title = item.seed + '.jpg  ' + item.width + '×' + item.height;
            img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;cursor:zoom-in;';
            img.addEventListener('click', () => openLightbox(src, item.seed, item.width, item.height));
            const firstBtn = cell.querySelector('.nai-gal-dl, .nai-gal-go');
            if (firstBtn) cell.insertBefore(img, firstBtn);
            else          cell.appendChild(img);
        };

        // Step-down canvas resize — produces smooth mipmap-quality thumbnail in all browsers
        const buildCanvasThumb = (image, w, h) => {
            const THUMB = 120;
            let cur = image, cw = w, ch = h;
            while (cw > THUMB * 2 || ch > THUMB * 2) {
                const nw = Math.max(Math.ceil(cw / 2), THUMB);
                const nh = Math.max(Math.ceil(ch / 2), THUMB);
                const tmp = document.createElement('canvas');
                tmp.width = nw; tmp.height = nh;
                const tctx = tmp.getContext('2d');
                tctx.imageSmoothingEnabled = true;
                tctx.imageSmoothingQuality = 'high';
                tctx.drawImage(cur, 0, 0, nw, nh);
                cur = tmp; cw = nw; ch = nh;
            }
            const cv = document.createElement('canvas');
            cv.width = THUMB; cv.height = THUMB;
            const ctx = cv.getContext('2d');
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            const scale = Math.max(THUMB / cw, THUMB / ch);
            const dw = cw * scale, dh = ch * scale;
            ctx.drawImage(cur, (THUMB - dw) / 2, (THUMB - dh) / 2, dw, dh);
            return cv.toDataURL('image/jpeg', 0.88);
        };

        const srcImg = new Image();
        srcImg.onload = () => {
            const w = srcImg.naturalWidth, h = srcImg.naturalHeight;
            const THUMB = 120;
            // Try createImageBitmap first — uses browser's native Lanczos/high-quality resampler
            if (typeof createImageBitmap === 'function') {
                // Compute crop rect (center-crop to square at source resolution)
                const side = Math.min(w, h);
                const sx = Math.floor((w - side) / 2), sy = Math.floor((h - side) / 2);
                createImageBitmap(srcImg, sx, sy, side, side, {
                    resizeWidth: THUMB, resizeHeight: THUMB, resizeQuality: 'high'
                }).then(bmp => {
                    const cv = document.createElement('canvas');
                    cv.width = THUMB; cv.height = THUMB;
                    cv.getContext('2d').drawImage(bmp, 0, 0);
                    bmp.close();
                    insertImgEl(cv.toDataURL('image/jpeg', 0.88));
                }).catch(() => {
                    insertImgEl(buildCanvasThumb(srcImg, w, h));
                });
            } else {
                insertImgEl(buildCanvasThumb(srcImg, w, h));
            }
        };
        srcImg.onerror = () => insertImgEl(src); // fallback: raw JPEG via CSS
        srcImg.src = src;
    }

    async function galDownload(item, cell, innerRef) {
        if (_galleryDlLock) { toast('Download already in progress', '#78350f'); return; }
        const _galleryScope = detectRecentPngScopeForMsg(item.msgId);

        // Try the stored original PNG first (instant re-download)
        const _galStored = await loadStoredPng(item.msgId, _galleryScope);
        const cachedPng = _galStored.png;
        if (cachedPng) {
            const patchedPng = pngHasNAIPhoneChunk(cachedPng) ? cachedPng : pngFinalize(cachedPng, item.negative, item);
            const a  = Object.assign(document.createElement('a'), {
                href: 'data:image/png;base64,' + patchedPng,
                download: pngFileName(_galStored.model || item.model, item.seed, cachedPng)
            });
            document.body.appendChild(a); a.click(); a.remove();
            tintRecentDlButton();
            toast('Downloaded from cache', '#166534');
            return;
        }

        const token = getToken();
        if (!token) { toast('ERROR: no auth token', '#7f1d1d'); return; }
        if (!tryAcquireGenLock('Another generation in progress')) return;

        _galleryDlLock = true;
        // Animate grid container; disable all download buttons
        if (innerRef) innerRef.classList.add('nai-gal-busy');
        document.querySelectorAll('.nai-gal-dl').forEach(b => b.disabled = true);

        try {
            const _galDirectorRef = await buildDirectorReferenceParams(item.preciseReference, item);
            const _galModel = pickModel(item, _galDirectorRef);
            finalizeDirectorRefForModel(_galDirectorRef, _galModel);
            const res = await withTitleSpinner(() => fetchGenerateImage('https://image.novelai.net/ai/generate-image', {
                method:  'POST',
                headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    input: item.prompt,
                    model: _galModel,
                    parameters: applyGenSettings({
                        width: item.width, height: item.height,
                        seed: item.seed, steps: stepsForModelBridge(_galModel), scale: 5,
                        sampler: 'k_euler_ancestral', noise_schedule: 'karras', n_samples: 1,
                        uc: item.negative, ucPreset: 0,
                        ...buildV4PromptPayload(item.prompt, item.negative, item.charCaptions),
                        ..._galDirectorRef
                    }, item, _galModel)
                })
            }));
            if (!res.ok) throw new Error('HTTP ' + res.status);

            const zip     = await JSZip.loadAsync(await res.blob());
            const files   = Object.values(zip.files);
            const pngFile = files.find(f => f.name.endsWith('.png')) || files[0];
            if (!pngFile) throw new Error('No PNG in ZIP');

            const rawB64   = await pngFile.async('base64');
            const pngB64   = pngFinalize(rawB64, item.negative, item);
            const jpegB64  = await previewFromPng(pngB64, item);

            // Cache both formats
            saveLastPng(item.msgId, pngB64, _galleryScope);
            sessionSave(item.msgId, jpegB64, item.seed, item.width, item.height, pngB64, { memPng: false, model: _galModel });

            // Update placeholder → real preview if cell had no image yet
            const ph = cell.querySelector('.nai-gal-ph');
            if (ph) { ph.remove(); attachImg(cell, jpegB64, item); }

            // Trigger download
            const a  = Object.assign(document.createElement('a'), {
                href: 'data:image/png;base64,' + pngB64,
                download: pngFileName(_galModel, item.seed, pngB64)
            });
            document.body.appendChild(a); a.click(); a.remove();
            toast('Downloaded', '#166534');

        } catch(err) {
            toast('Gallery DL failed: ' + String(err).slice(0, 80), '#7f1d1d');
            console.error('[NAI Gallery] download error:', err);
        } finally {
            _galleryDlLock = false;
            setGlobalGenLock(false);
            if (innerRef) innerRef.classList.remove('nai-gal-busy');
            document.querySelectorAll('.nai-gal-dl').forEach(b => b.disabled = false);
        }
    }

    // galGoToChat removed: go-to-chat is handled by NAI Script buttons (nai-gal-go-{msgId})
    // which have real api.v1.ui callbacks calling renderChatWindow(contactId).

    injectStyles();
    console.log('[NAI Bridge] v' + ((typeof GM_info !== 'undefined' && GM_info && GM_info.script && GM_info.script.version) || '8.4.3') + ' loaded.');

    }); // end runOnStories

})();


/* =============================================================================
 * STORY PAINTER & SOUNDS (built in since bridge 8.4.26)
 *
 * This was a separate userscript, "NAIPhone — Story Painter & Sounds" (1.6.1).
 * It paints Camera snapshots into the story editor and plays the phone's
 * notification sounds. Merged into the bridge so a fresh install needs one
 * userscript instead of two. The code below is that script, unchanged.
 *
 * If the old standalone painter is still installed, whichever loads first runs
 * and the other stops at the __naiCamPainterLoaded check, so nothing is painted
 * or played twice. Players should still remove the old one.
 * ========================================================================== */

/* =============================================================================
 * WHAT THIS IS. A standalone companion to the Chat Simulator Bridge. It does
 * exactly one job: find camera sentinels in NovelAI's story editor and paint
 * the matching image into them.
 *
 * WHY IT IS SEPARATE. It needs nothing from the bridge except the bytes, and
 * the bytes are already in IndexedDB. Keeping it out of the 6000-line bridge
 * means no merge surgery and no risk to a file that is working.
 *
 * THE CONTRACT. The naiscript anchors one node widget per snapshot, below the
 * paragraph the shutter was pressed on. The widget's entire content is a
 * transparent text node reading 'nai-cam:' + id. This file TreeWalks for that
 * string, climbs to its container, and paints there.
 *
 * WHY A TREEWALKER AND NOT querySelector. Inside a document decoration widget
 * a script cannot name an element — `id:` on a UIPart does not come out the
 * other side as a queryable data-partid the way it does in the phone panel. It
 * can only put text inside a container.
 *
 * PENDING IS A REAL STATE. The widget is anchored the instant the shutter
 * fires, before any bytes exist. An id that resolves to no cached image means
 * the generation is still in flight, so we paint a spinner.
 *
 * FAILURE TEARS THE WIDGET DOWN. A dead generation would otherwise leave a
 * spinner standing forever. After CAM_TIMEOUT_MS this file clicks the script's
 * hidden nai-cam-fail-<id> button, which disposes the decoration script-side —
 * the only side that holds the handle. If the phone panel is closed the click
 * is a no-op and the naiscript's own reaper handles it on next open.
 * ========================================================================== */

(function () {
    'use strict';

    if (window.__naiCamPainterLoaded) { console.log('[NAI Cam] already loaded'); return; }
    window.__naiCamPainterLoaded = true;

    function runOnStories(fn) {
        const onStories = () => /^\/stories(?:\/|$)/i.test(String(location.pathname || ''));
        if (onStories()) { fn(); return; }
        let started = false;
        const check = () => {
            if (started || !onStories()) return;
            started = true;
            clearInterval(timer);
            window.removeEventListener('popstate', check);
            fn();
        };
        const timer = setInterval(check, 500);
        window.addEventListener('popstate', check);
    }

    runOnStories(function () {

    // Stamped into the boot log and __naiCamDiag(). Tampermonkey does not
    // auto-update a pasted script, so "is the new one actually running" is a
    // question worth being able to answer in one line.
    const CAM_VERSION    = '1.6.2';
    const CAM_SENTINEL   = 'nai-cam:';       // MUST match the naiscript constant
    const CAM_TIMEOUT_MS = 180000;           // matches CAMERA_PENDING_TIMEOUT_MS script-side
    const DEBUG          = false;

    // Same store the bridge writes its previews to. Read-only from here.
    const IDB_NAME    = 'nai_bridge_cache';
    const IDB_VERSION = 2;
    const IDB_STORE   = 'images';
    const IDB_STORE_REFERENCES = 'references';

    const dbg = (...a) => { if (DEBUG) console.log('[NAI Cam]', ...a); };

    // ── IndexedDB ───────────────────────────────────────────────────────────
    // Version and upgrade handler replicate the bridge's exactly, so whichever
    // script opens the DB first creates the same shape and the other does not
    // trigger a spurious upgrade.
    const _idbReady = new Promise((resolve, reject) => {
        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = e => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) {
                db.createObjectStore(IDB_STORE, { keyPath: 'id' })
                  .createIndex('ts', 'ts', { unique: false });
            }
            if (!db.objectStoreNames.contains(IDB_STORE_REFERENCES)) {
                db.createObjectStore(IDB_STORE_REFERENCES, { keyPath: 'id' })
                  .createIndex('ts', 'ts', { unique: false });
            }
        };
        req.onsuccess = e => resolve(e.target.result);
        req.onerror   = e => reject(e.target.error);
    });

    // The promise is created at load and not awaited until the first paint, so
    // a failed open (private browsing, blocked storage) surfaces as an
    // unhandled rejection before anything is there to catch it. This no-op
    // marks it handled; every real caller still gets the rejection.
    _idbReady.catch(() => {});

    function idbGet(id) {
        return _idbReady.then(db => new Promise((res, rej) => {
            const r = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(id);
            r.onsuccess = e => res(e.target.result || null);
            r.onerror   = e => rej(e.target.error);
        }));
    }

    function idbDelete(id) {
        return _idbReady.then(db => new Promise(res => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).delete(id);
            tx.oncomplete = () => res();
            tx.onerror    = () => res();   // non-fatal
        }));
    }

    // ── State ───────────────────────────────────────────────────────────────
    let _camObs = null;
    let _camTmr = null;
    const _camWrapMap  = new WeakMap();   // host element -> our injected frame
    const _camFirstSeen = new Map();      // id -> ts, drives the failure timeout
    const _camGaveUp    = new Set();      // ids already reported failed

    // ── Finding ─────────────────────────────────────────────────────────────
    function findSentinels() {
        const out = [];
        let walker;
        try {
            walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
                acceptNode(n) {
                    return (n.nodeValue && n.nodeValue.indexOf(CAM_SENTINEL) === 0)
                        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
                }
            });
        } catch (e) { return out; }
        let n;
        while ((n = walker.nextNode())) out.push(n);
        return out;
    }

    // Bounded climb. Stops the moment an ancestor holds anything besides our
    // sentinel, so a miss can never walk to <body> and blank the page.
    function containerFor(textNode) {
        let el = textNode.parentElement;
        let best = el;
        let hops = 0;
        while (el && hops < 4) {
            if (el.hasAttribute && el.hasAttribute('data-nai-cam')) return el;
            const t = (el.textContent || '').trim();
            if (t.indexOf(CAM_SENTINEL) !== 0 || t.length > 80) break;
            best = el;
            el = el.parentElement;
            hops++;
        }
        return best;
    }

    // ── Styles ──────────────────────────────────────────────────────────────
    function ensureCss() {
        if (document.getElementById('nai-cam-css')) return;
        const st = document.createElement('style');
        st.id = 'nai-cam-css';
        st.textContent = [
            '@keyframes nai-cam-spin{to{transform:rotate(360deg)}}',
            '.nai-cam-frame{position:relative;width:fit-content;max-width:100%;margin:10px 0;',
            'border-radius:8px;overflow:hidden;box-shadow:0 6px 18px rgba(0,0,0,0.45)}',
            '.nai-cam-img{display:block;width:auto;max-width:100%;height:auto;cursor:zoom-in}',
            '.nai-cam-pend{display:flex;align-items:center;gap:10px;padding:14px 18px;',
            'margin:10px 0;background:rgba(0,0,0,0.28);',
            'border:1px dashed rgba(255,255,255,0.22);border-radius:8px;',
            'font-size:13px;opacity:0.75}',
            '.nai-cam-missing{border-style:dashed;opacity:0.9}',
            '.nai-cam-restore{border:1px solid currentColor;background:transparent;',
            'color:inherit;border-radius:6px;padding:3px 9px;font-size:12px;cursor:pointer;',
            'white-space:nowrap}',
            '.nai-cam-restore:hover{background:rgba(255,255,255,0.1)}',
            '.nai-cam-spin{width:14px;height:14px;border-radius:50%;flex-shrink:0;',
            'border:2px solid currentColor;border-top-color:transparent;',
            'animation:nai-cam-spin 0.8s linear infinite}',
            '.nai-cam-corner{position:absolute;width:24px;height:24px;border:none;',
            'background:rgba(0,0,0,0.55);color:#fff;border-radius:6px;cursor:pointer;',
            'opacity:0;transition:opacity 0.15s;display:flex;align-items:center;',
            'justify-content:center;padding:0;font-size:13px;line-height:1}',
            '.nai-cam-frame:hover .nai-cam-corner{opacity:0.85}',
            '.nai-cam-tag{position:absolute;bottom:6px;left:36px;',
            'background:rgba(0,0,0,0.55);color:rgba(255,255,255,0.75);',
            'border-radius:5px;padding:2px 7px;font-size:10px;line-height:1.4;',
            'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;',
            'letter-spacing:0.04em;pointer-events:none;user-select:text}',
            '.nai-cam-corner.bl{bottom:6px;left:6px}',
            '.nai-cam-corner.tl{top:6px;left:6px}',
            '.nai-cam-corner.tr{top:6px;right:6px}',
            '.nai-cam-corner.br{bottom:6px;right:6px}',
            '.nai-cam-lightbox{position:fixed;inset:0;z-index:999999;',
            'background:rgba(0,0,0,0.88);display:flex;align-items:center;',
            'justify-content:center;cursor:zoom-out}',
            '.nai-cam-lightbox img{max-width:92vw;max-height:92vh;object-fit:contain}'
        ].join('');
        document.head.appendChild(st);
    }

    function lightbox(src) {
        const ov = document.createElement('div');
        ov.className = 'nai-cam-lightbox';
        const img = document.createElement('img');
        img.src = src;
        ov.appendChild(img);
        ov.addEventListener('click', () => ov.remove());
        document.body.appendChild(ov);
    }

    // ── Painting ────────────────────────────────────────────────────────────
    // Our own wrapper only. NEVER innerHTML='' on the host: the sentinel text
    // node must survive or the next scan has nothing to find.
    function clearWrap(host) {
        const prev = _camWrapMap.get(host);
        if (prev && prev.parentNode === host) host.removeChild(prev);
        _camWrapMap.delete(host);
    }

    function corner(cls, label, title, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'nai-cam-corner ' + cls;
        b.textContent = label;
        b.title = title;
        b.setAttribute('aria-label', title);
        b.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); onClick(); });
        return b;
    }

    // A sentinel with no cached image means one of two very different things,
    // and treating them alike is what makes a second computer look broken.
    //
    //   meta node present -> the bridge has a live job; this is genuinely
    //                        generating, and a stall really is a failure
    //   meta node absent  -> nothing is generating. The bytes live in
    //                        IndexedDB, which is per-browser, so this is almost
    //                        always a photo made on another machine
    //
    // The old code called both "pending", span the spinner forever, and after
    // the timeout reported FAILURE — which on a second computer would have
    // removed every synced photo from the story.
    function metaPresent(id) {
        return !!document.querySelector('[data-partid="nai-meta-' + id + '"]');
    }

    function paintMissing(host, id) {
        if (!host.isConnected) return;
        if (host.getAttribute && host.getAttribute('data-nai-cam') === 'missing:' + id) return;
        ensureCss();
        host.setAttribute('data-nai-cam', 'missing:' + id);
        clearWrap(host);

        const box = document.createElement('div');
        box.className = 'nai-cam-pend nai-cam-missing';

        const lbl = document.createElement('span');
        lbl.style.flex = '1';
        lbl.textContent = 'Photo #' + id.replace(/^cam_/, '') + ' isn\u2019t on this device';
        box.appendChild(lbl);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nai-cam-restore';
        btn.textContent = '\u27f3 Rebuild';
        btn.title = 'Regenerate it here from the stored seed';
        btn.addEventListener('click', e => {
            e.stopPropagation();
            // The seed and prompt are in storyStorage, so this reproduces the
            // same picture rather than rolling a new one.
            if (!signal(id, 'restore')) {
                alert('Open the phone\u2019s Camera app first, then press Rebuild.');
            }
        });
        box.appendChild(btn);

        host.appendChild(box);
        _camWrapMap.set(host, box);
    }

    function paintPending(host, id) {
        if (!host.isConnected) return;
        if (host.getAttribute && host.getAttribute('data-nai-cam') === 'pending:' + id) return;
        ensureCss();
        host.setAttribute('data-nai-cam', 'pending:' + id);
        clearWrap(host);

        const box = document.createElement('div');
        box.className = 'nai-cam-pend';
        const spin = document.createElement('span');
        spin.className = 'nai-cam-spin';
        const lbl = document.createElement('span');
        lbl.textContent = 'Developing #' + id.replace(/^cam_/, '') + '\u2026';
        box.append(spin, lbl);
        host.appendChild(box);
        _camWrapMap.set(host, box);
    }

    function paintImage(host, id, rec) {
        // Race guard: host was captured synchronously and we arrived through an
        // IDB round-trip. If NAI has torn the widget out since, mutating it
        // races NAI's own teardown and can crash the page.
        if (!host.isConnected) return;
        if (host.getAttribute && host.getAttribute('data-nai-cam') === 'done:' + id) return;
        ensureCss();
        host.setAttribute('data-nai-cam', 'done:' + id);
        clearWrap(host);

        const src = 'data:image/jpeg;base64,' + rec.data;
        const frame = document.createElement('div');
        frame.className = 'nai-cam-frame';

        const img = document.createElement('img');
        img.className = 'nai-cam-img';
        img.src = src;
        img.alt = 'story snapshot';
        img.addEventListener('click', () => lightbox(rec.png ? 'data:image/png;base64,' + rec.png : src));
        frame.appendChild(img);

        frame.appendChild(corner('tl', '\u2913', 'Download', () => {
            const a = document.createElement('a');
            a.href = rec.png ? 'data:image/png;base64,' + rec.png : src;
            a.download = id + '.png';
            document.body.appendChild(a); a.click(); a.remove();
        }));

        // The id tag is how a photo in the editor is matched to its row in the
        // Camera app. Without it, three snapshots in one story are three
        // identical-looking pictures and no way to tell which control drives
        // which. Always visible, not hover-only, for exactly that reason.
        const tag = document.createElement('div');
        tag.className = 'nai-cam-tag';
        tag.textContent = '#' + id.replace(/^cam_/, '');
        tag.title = 'Shot id — matches the # in the Camera app';
        frame.appendChild(tag);

        frame.appendChild(corner('bl', '\u270e', 'Open in the Camera app', () => {
            if (!signal(id, 'edit')) {
                alert('Open the phone\u2019s Camera app first \u2014 then press this again to jump to this shot.');
            }
        }));

        frame.appendChild(corner('tr', '\u27f3', 'Retake this shot', () => {
            // The prompt, the seed and the anchor all live script-side; this
            // button only knocks on the door. A closed phone panel means no
            // door, which is worth saying out loud rather than failing mute.
            if (!signal(id, 'retake')) {
                alert('Open the phone\u2019s Camera app to retake this shot.');
            }
        }));

        frame.appendChild(corner('br', '\u2715', 'Remove from story', () => {
            if (!confirm('Remove this photo from the story? This cannot be undone.')) return;
            // SIGNAL FIRST, DELETE SECOND. The decoration handle lives
            // script-side, so only the script can drop the widget. Deleting the
            // bytes before knowing the widget will go leaves the sentinel
            // resolving to nothing, and the next scan repaints it as a spinner
            // that never finishes — worse than not deleting at all.
            if (!signal(id, 'remove')) {
                alert('Open the phone\u2019s Camera app first \u2014 only it can remove a photo from the story. Nothing was deleted.');
                return;
            }
            idbDelete(id);
        }));

        host.appendChild(frame);
        _camWrapMap.set(host, frame);
    }

    // ── Back-channel to the naiscript ───────────────────────────────────────
    // The naiscript renders nai-cam-done-<id> / nai-cam-fail-<id> as hidden
    // buttons while the Camera screen is mounted. Clicking one is how this file
    // reports a result. A closed panel makes it a silent no-op, which is why
    // the naiscript keeps its own timeout reaper.
    function signal(id, kind) {
        const el = document.querySelector('[data-partid="nai-cam-' + kind + '-' + id + '"]');
        if (!el) { dbg('no ' + kind + ' door for ' + id + ' (panel closed)'); return false; }
        try { el.click(); return true; } catch (e) { return false; }
    }

    // 8.4.34: a photo that landed while the Camera was closed had no door to report
    // to, and the script deleted it later. So each scan also asks the other way
    // around: is the picture of this open "done" door already here?
    function reportLanded() {
        document.querySelectorAll('[data-partid^="nai-cam-done-"]').forEach(el => {
            const id = el.getAttribute('data-partid').slice('nai-cam-done-'.length);
            idbGet(id).then(rec => { if (rec && rec.data) signal(id, 'done'); }).catch(() => { });
        });
    }

    // ── Scan ────────────────────────────────────────────────────────────────
    function paintOne(node) {
        const raw = (node.nodeValue || '').trim();
        const id = raw.slice(CAM_SENTINEL.length).trim();
        if (!/^cam_[0-9a-z]{8}$/.test(id)) return;

        const host = containerFor(node);
        if (!host) return;

        const painted = host.getAttribute && host.getAttribute('data-nai-cam');
        if (painted && painted.indexOf('pending:') !== 0 && painted.indexOf('missing:') !== 0) {
            return;                                                 // already has its picture
        }

        if (!_camFirstSeen.has(id)) _camFirstSeen.set(id, Date.now());

        idbGet(id).then(rec => {
            if (rec && rec.data) {
                _camFirstSeen.delete(id);
                _camGaveUp.delete(id);
                paintImage(host, id, rec);
                signal(id, 'done');
                return;
            }

            if (!metaPresent(id)) { paintMissing(host, id); return; }

            paintPending(host, id);
            // Only a job we can SEE running is allowed to fail. Without the meta
            // node there is nothing in flight, so a stall says nothing about the
            // generation and must never be reported as a failure.
            const since = Date.now() - (_camFirstSeen.get(id) || Date.now());
            if (since > CAM_TIMEOUT_MS && !_camGaveUp.has(id)) {
                _camGaveUp.add(id);
                console.warn('[NAI Cam] no image for ' + id + ' after timeout; reporting failure');
                signal(id, 'fail');
            }
        }).catch(e => {
            dbg('paint failed:', e);
            paintMissing(host, id);
        });
    }

    function scan() {
        const nodes = findSentinels();
        for (let i = 0; i < nodes.length; i++) paintOne(nodes[i]);
        reportLanded();
    }

    // Debounced: NAI mounts widgets asynchronously and re-mounts them on every
    // document edit, so the observer fires in bursts while typing. One walk per
    // quiet moment.
    function nudge() {
        // Undebounced: a notification tone arriving 400ms late reads as a bug.
        // checkSfx dedupes on the cue value, so firing it often costs nothing.
        checkSfx();
        if (_camTmr) clearTimeout(_camTmr);
        _camTmr = setTimeout(() => { _camTmr = null; scan(); }, 400);
    }

    function start() {
        try {
            _camObs = new MutationObserver(nudge);
            // characterData matters and was missing. A sound cue is a TEXT NODE
            // whose value changes; if the UI updates it in place rather than
            // replacing the node, that is a characterData mutation. Without it
            // the observer never fired for sound at all, which is why cues were
            // only ever noticed by accident when something else moved the DOM.
            _camObs.observe(document.body, {
                childList: true, subtree: true, characterData: true
            });
        } catch (e) {
            // No observer means no repaint on edit. Say so rather than silently
            // degrading to a one-shot paint that looks like it works until the
            // first keystroke.
            console.warn('[NAI Cam] observer unavailable; snapshots will not repaint on edit:', e);
            _camObs = null;
        }
        // A pending snapshot resolves through IDB, and the write that resolves
        // it does not touch the DOM — so the observer alone would never re-fire.
        // This slow tick is the only thing that turns a spinner into a picture.
        setInterval(() => {
            if (document.querySelector('[data-nai-cam^="pending:"], [data-nai-cam^="missing:"]')) scan();
        }, 2000);
        // A cheap safety net for sound. checkSfx dedupes on the cue value, so
        // polling costs a TreeWalk and nothing else — and it means a cue is
        // never missed because of how the DOM happened to be updated.
        setInterval(checkSfx, 500);
        // Establishes the sound baseline without playing anything, so opening
        // the page never replays the last thing that happened.
        checkSfx();
        nudge();
        console.log('[NAI Cam] story painter ready \u2014 v' + CAM_VERSION);
    }

    // ── Phone sounds ────────────────────────────────────────────────────────
    //
    // Same cue mechanism as the painter above: the script emits a hidden token
    // "nai-sfx:<kind>:<uuid>" and this plays a sound when it CHANGES. The uuid
    // is what makes two messages of the same kind distinguishable — without it
    // a second incoming text would look identical to the first.
    //
    // FOLDED IN HERE rather than shipped as a third userscript. This one is
    // already the app's companion, and an extra install for a notification tone
    // is a poor trade. It stays silent unless the phone's sound setting is on,
    // because the script only emits cues when it is.
    //
    // NOTHING IS DOWNLOADED — every sound is synthesised, so there are no files
    // to host, no CORS and no licensing.
    const SFX_CUE = 'nai-sfx:';
    let SFX_VOLUME = 0.28;          // quieter than the camera; these fire often
    let lastSfx = '';
    let actx = null;

    // Browsers only honour resume() from inside a real user gesture. Calling it
    // while a sound is already playing does nothing, so a context created before
    // you had clicked anywhere stays suspended FOREVER and every cue is silently
    // dropped. Whether that happens depends on whether you happened to click in
    // the page before the first cue arrived, which is why sounds could work on
    // one machine and never on another.
    //
    // So: unlock once, from the first gesture, whatever it is.
    let sfxUnlocked = false;
    function unlockSfx() {
        try {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return;
            if (!actx) actx = new AC();
            if (actx.state === 'suspended') actx.resume().catch(() => {});
            if (actx.state === 'running') {
                sfxUnlocked = true;
                window.removeEventListener('pointerdown', unlockSfx, true);
                window.removeEventListener('keydown', unlockSfx, true);
                window.removeEventListener('touchstart', unlockSfx, true);
            }
        } catch (e) { /* no audio on this machine is not an error */ }
    }
    window.addEventListener('pointerdown', unlockSfx, true);
    window.addEventListener('keydown', unlockSfx, true);
    window.addEventListener('touchstart', unlockSfx, true);

    function sfxCtx() {
        if (!actx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            actx = new AC();
        }
        if (actx.state === 'suspended') {
            // Try anyway — harmless if ignored — but say so once, because a
            // silent failure here is indistinguishable from a broken install.
            actx.resume().catch(() => {});
            if (!sfxUnlocked) {
                console.warn('[NAI Sfx] audio is suspended \u2014 click anywhere in the page once to enable sound.');
            }
        }
        return actx;
    }

    function blip(freq, dur, delay, gainAmt, type, slideTo) {
        const c = sfxCtx();
        if (!c) return;
        const t0 = c.currentTime + (delay || 0);
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
        const peak = gainAmt * SFX_VOLUME;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(g); g.connect(c.destination);
        osc.start(t0); osc.stop(t0 + dur + 0.04);
    }

    function noiseBurst(delay, dur, cutoff, level) {
        const c = sfxCtx();
        if (!c) return;
        const t0 = c.currentTime + delay;
        const frames = Math.max(1, Math.floor(c.sampleRate * dur));
        const buf = c.createBuffer(1, frames, c.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < frames; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / frames, 3);
        const src = c.createBufferSource(); src.buffer = buf;
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
        const g = c.createGain(); g.gain.value = level * SFX_VOLUME;
        src.connect(f); f.connect(g); g.connect(c.destination);
        src.start(t0);
    }

    // Deliberately small sounds. These fire while someone is writing, so
    // anything with a tail or a melody would wear out inside ten minutes.
    // Two notes at most, all under a quarter second.
    const PHONE_SOUNDS = {
        // Incoming: rising two-note, the shape every messenger uses.
        in()      { blip(1318, 0.09, 0,     0.30, 'sine');
                    blip(1760, 0.16, 0.085, 0.26, 'sine'); },
        // Sent: falling, and quieter. You did it, so it needs less announcing.
        out()     { blip(1046, 0.07, 0,     0.16, 'sine');
                    blip(784,  0.11, 0.06,  0.13, 'sine'); },
        // Background activity: one soft knock, easy to ignore on purpose.
        notify()  { blip(880,  0.14, 0,     0.16, 'triangle');
                    noiseBurst(0, 0.05, 2200, 0.05); },
        // Shutter: mechanical, no pitch at all.
        shutter() { noiseBurst(0,    0.035, 6000, 0.42);
                    noiseBurst(0.07, 0.055, 3000, 0.30); },
        // Error: low, short, unmistakably not good news.
        error()   { blip(220, 0.16, 0, 0.20, 'sawtooth', 160); }
    };

    function findSfxCue() {
        let w;
        try {
            w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
                acceptNode(nd) {
                    return (nd.nodeValue && nd.nodeValue.indexOf(SFX_CUE) === 0)
                        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
                }
            });
        } catch (e) { return ''; }
        const nd = w.nextNode();
        return nd ? nd.nodeValue.trim() : '';
    }

    function checkSfx() {
        const cue = findSfxCue();
        if (!cue || cue === lastSfx) return;
        const first = lastSfx === '';
        lastSfx = cue;
        // Never fire on the first sighting: opening the phone would otherwise
        // replay whatever happened last.
        if (first) return;
        const kind = cue.slice(SFX_CUE.length).split(':')[0];
        const play = PHONE_SOUNDS[kind];
        if (play) { try { play(); } catch (e) { console.warn('[NAI Sfx]', e); } }
    }

    window.__naiSfxVolume = function (v) {
        SFX_VOLUME = Math.max(0, Math.min(1, Number(v) || 0));
        console.log('[NAI Sfx] volume', SFX_VOLUME);
        return SFX_VOLUME;
    };
    window.__naiSfxDiag = function () {
        const cue = findSfxCue();
        const info = {
            painterVersion: CAM_VERSION,
            audioSupported: !!(window.AudioContext || window.webkitAudioContext),
            audioState: actx ? actx.state : '(not created yet)',
            unlocked: sfxUnlocked,
            volume: SFX_VOLUME,
            cueFound: cue || '(none on screen)',
            lastCueSeen: lastSfx || '(none yet)',
            pageVisible: document.visibilityState
        };
        console.table ? console.table(info) : console.log(info);
        if (!info.audioSupported) console.warn('This browser has no Web Audio.');
        else if (info.audioState === 'suspended') console.warn('Suspended \u2014 click the page once, then run this again.');
        else if (info.cueFound === '(none on screen)') console.warn('No cue on screen. Is Phone Sounds on in script settings, and is the phone open?');
        return info;
    };
    window.__naiSfxTest = function (kind) {
        const play = PHONE_SOUNDS[kind || 'in'];
        if (play) play(); else console.log('[NAI Sfx] kinds: in, out, notify, shutter, error');
    };

    window.__naiCamDiag = function () {
        const s = findSentinels();
        const out = {
            version: CAM_VERSION,
            cssHasTagRule: !!document.getElementById('nai-cam-css')
                && document.getElementById('nai-cam-css').textContent.indexOf('nai-cam-tag') !== -1,
            tagsRendered: document.querySelectorAll('.nai-cam-tag').length,
            sentinelsOnScreen: s.length,
            sentinelTexts: s.slice(0, 6).map(n => (n.nodeValue || '').slice(0, 40)),
            observing: !!_camObs,
            painted: document.querySelectorAll('[data-nai-cam]').length,
            pending: document.querySelectorAll('[data-nai-cam^="pending:"]').length,
            missing: document.querySelectorAll('[data-nai-cam^="missing:"]').length
        };
        console.log('[NAI Cam] diag', out);
        return out;
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }

    }); // end runOnStories
})();
