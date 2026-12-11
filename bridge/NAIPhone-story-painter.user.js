// ==UserScript==
// @name         NAIPhone — Story Painter & Sounds
// @namespace    http://tampermonkey.net/
// @version      1.6.1
// @description  Paints NAIPhone camera snapshots into the story editor, and plays the phone's notification sounds. Companion to the NAI Chat Simulator Bridge.
// @match        https://novelai.net/stories*
// @grant        none
// @license      MIT
// ==/UserScript==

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

    // Stamped into the boot log and __naiCamDiag(). Tampermonkey does not
    // auto-update a pasted script, so "is the new one actually running" is a
    // question worth being able to answer in one line.
    const CAM_VERSION    = '1.6.1';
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
})();
