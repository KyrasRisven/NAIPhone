/**
 * JavaScript source evaluated inside each QuickJS context BEFORE user script code.
 * Deliberately exposes NO browser globals (no window, document, fetch, setTimeout, TextDecoder).
 * Communicates with the Web Worker strictly through four native bridge functions:
 *   __hostSendAsync(callId, method, packedArgsJson)
 *   __hostSendSync(method, packedArgsJson)
 *   __hostSetTimer(timerId, ms)
 *   __hostClearTimer(timerId)
 */
export const GUEST_API_BOOTSTRAP = String.raw`
(function (scriptId) {
    'use strict';

    var _nextCallId = 1;
    var _nextCbId = 1;
    var _nextTimerId = 1;
    var _pendingCalls = new Map();
    var _cbs = new Map();
    var _cbScopes = new Map();
    var _timers = new Map();
    var _handleClosed = new Map();

    function _registerCb(fn, scope) {
        var id = 'cb_' + (_nextCbId++);
        _cbs.set(id, fn);
        if (scope) {
            var set = _cbScopes.get(scope);
            if (!set) { set = new Set(); _cbScopes.set(scope, set); }
            set.add(id);
        }
        return id;
    }

    function _pack(val, scope, seen, depth) {
        if (depth > 100) return undefined;
        if (val === null || val === undefined) return val;
        var t = typeof val;
        if (t === 'string' || t === 'boolean') return val;
        if (t === 'number') {
            return Number.isNaN(val) ? { __naiNum: 'NaN' }
                : val === Infinity ? { __naiNum: 'Infinity' }
                : val === -Infinity ? { __naiNum: '-Infinity' }
                : val;
        }
        if (t === 'bigint') return val.toString();
        if (t === 'function') return { __naiCb: _registerCb(val, scope) };
        if (t !== 'object') return undefined;
        if (!seen) seen = new Set();
        if (seen.has(val)) return undefined;
        seen.add(val);

        if (Array.isArray(val)) {
            var arr = new Array(val.length);
            for (var i = 0; i < val.length; i++) {
                var item = _pack(val[i], scope, seen, depth + 1);
                arr[i] = item === undefined ? null : item;
            }
            seen.delete(val);
            return arr;
        }

        // Preserve enumerable keys (including numeric/letter keys from spread strings
        // or boxed String objects) so strict UI validation catches NovelAI refusals!
        var out = {};
        var keys = Object.keys(val);
        for (var k = 0; k < keys.length; k++) {
            var key = keys[k];
            var pv = _pack(val[key], scope, seen, depth + 1);
            if (pv !== undefined) out[key] = pv;
        }
        seen.delete(val);
        return out;
    }

    function _packArgs(args, scope) {
        var arr = new Array(args.length);
        for (var i = 0; i < args.length; i++) {
            var pv = _pack(args[i], scope, null, 0);
            arr[i] = pv === undefined ? null : pv;
        }
        return JSON.stringify(arr);
    }

    function _unpack(val) {
        if (val === null || val === undefined || typeof val !== 'object') return val;
        if (val.__naiNum === 'NaN') return NaN;
        if (val.__naiNum === 'Infinity') return Infinity;
        if (val.__naiNum === '-Infinity') return -Infinity;
        if (Array.isArray(val)) {
            for (var i = 0; i < val.length; i++) val[i] = _unpack(val[i]);
            return val;
        }
        var keys = Object.keys(val);
        for (var k = 0; k < keys.length; k++) {
            var key = keys[k];
            val[key] = _unpack(val[key]);
        }
        return val;
    }

    function _safeFormatArg(a) {
        if (typeof a === 'string') return a;
        if (a instanceof Error) return a.stack || (a.name + ': ' + a.message);
        try {
            var s = JSON.stringify(a);
            return s === undefined ? String(a) : s;
        } catch (e) {
            try { return String(a); } catch (e2) { return '[unprintable]'; }
        }
    }

    function _callAsync(method, args, scope) {
        var callId = _nextCallId++;
        var payload = _packArgs(args, scope);
        return new Promise(function (resolve, reject) {
            _pendingCalls.set(callId, { resolve: resolve, reject: reject });
            try {
                __hostSendAsync(callId, method, payload);
            } catch (e) {
                _pendingCalls.delete(callId);
                reject(e);
            }
        });
    }

    function _callSync(method, args, scope) {
        var raw = __hostSendSync(method, _packArgs(args, scope));
        if (!raw) return undefined;
        return _unpack(JSON.parse(raw));
    }

    function _makeUiHandle(res, kind) {
        var handleId = (res && res.handleId) || ('h_' + Math.random().toString(36).slice(2));
        var closedPromise = new Promise(function (resolve) {
            _handleClosed.set(handleId, resolve);
        });
        return {
            id: res && res.id,
            closed: closedPromise,
            close: function () {
                return _callAsync('ui.' + kind + '.close', [handleId], null);
            },
            update: function (nextOpts) {
                var scope = 'handle:' + handleId + ':' + (_nextCallId++);
                return _callAsync('ui.' + kind + '.update', [handleId, nextOpts, scope], scope);
            }
        };
    }

    function _makeStorage(name) {
        return {
            get: function (key) { return _callAsync(name + '.get', [key], null); },
            set: function (key, value) { return _callAsync(name + '.set', [key, value], null); },
            remove: function (key) { return _callAsync(name + '.remove', [key], null); },
            keys: function () { return _callAsync(name + '.keys', [], null); }
        };
    }

    function _makePart(type) {
        return function (opts) {
            var base = { type: type };
            if (opts && typeof opts === 'object') {
                var keys = Object.keys(opts);
                for (var i = 0; i < keys.length; i++) {
                    var k = keys[i];
                    base[k] = opts[k];
                }
            } else if (opts !== undefined) {
                return Object.assign(base, opts);
            }
            return base;
        };
    }

    function _makeUuid() {
        var d = Date.now();
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
            var r = (d + Math.random() * 16) % 16 | 0;
            d = Math.floor(d / 16);
            return (c === 'x' ? r : ((r & 0x3) | 0x8)).toString(16);
        });
    }

    var _apiV1 = {
        script: {
            id: scriptId,
            getAllowedInput: function () { return 100000; },
            countUncachedInputTokens: function (messages) {
                try {
                    var len = 0;
                    if (Array.isArray(messages)) {
                        for (var i = 0; i < messages.length; i++) {
                            len += String((messages[i] && messages[i].content) || '').length;
                        }
                    }
                    return Promise.resolve(Math.max(1, Math.round(len / 4)));
                } catch (e) {
                    return Promise.resolve(0);
                }
            },
            getTimeUntilAllowedInput: function () { return Promise.resolve(0); },
            waitForAllowedInput: function () { return Promise.resolve(); }
        },
        log: function () {
            var parts = [];
            for (var i = 0; i < arguments.length; i++) parts.push(_safeFormatArg(arguments[i]));
            _callSync('log', parts, null);
        },
        error: function () {
            var parts = [];
            for (var i = 0; i < arguments.length; i++) parts.push(_safeFormatArg(arguments[i]));
            _callSync('error', parts, null);
        },
        uuid: _makeUuid,
        random: {
            int: function (min, max) {
                var lo = Math.ceil(Number(min));
                var hi = Math.floor(Number(max));
                return Math.floor(Math.random() * (hi - lo + 1)) + lo;
            }
        },
        timers: {
            setTimeout: function (fn, ms) {
                var id = _nextTimerId++;
                _timers.set(id, fn);
                __hostSetTimer(id, Math.max(0, Number(ms) || 0));
                return id;
            },
            clearTimeout: function (id) {
                _timers.delete(id);
                __hostClearTimer(Number(id) || 0);
            },
            sleep: function (ms) {
                return new Promise(function (resolve) {
                    var id = _nextTimerId++;
                    _timers.set(id, resolve);
                    __hostSetTimer(id, Math.max(0, Number(ms) || 0));
                });
            }
        },
        config: {
            get: function (key) { return _callAsync('config.get', [key], null); }
        },
        permissions: {
            has: function (perm) { return _callAsync('permissions.has', [perm], null); },
            request: function (perm, reason) { return _callAsync('permissions.request', [perm, reason], null); }
        },
        storage: _makeStorage('storage'),
        storyStorage: _makeStorage('storyStorage'),
        historyStorage: _makeStorage('historyStorage'),
        tempStorage: _makeStorage('tempStorage'),
        lorebook: {
            entries: function () { return _callAsync('lorebook.entries', [], null); },
            categories: function () { return _callAsync('lorebook.categories', [], null); },
            createEntry: function (entry) { return _callAsync('lorebook.createEntry', [entry], null); },
            updateEntry: function (id, patch) { return _callAsync('lorebook.updateEntry', [id, patch], null); },
            removeEntry: function (id) { return _callAsync('lorebook.removeEntry', [id], null); }
        },
        document: {
            sectionIds: function () { return _callAsync('document.sectionIds', [], null); },
            scan: function (cbOrUndef, opts) {
                if (typeof cbOrUndef === 'function') {
                    return _callAsync('document.scan', [null, opts || null], null).then(function (sections) {
                        var arr = Array.isArray(sections) ? sections : [];
                        for (var i = 0; i < arr.length; i++) {
                            var stop = cbOrUndef(arr[i]);
                            if (stop === false) break;
                        }
                        return arr;
                    });
                }
                return _callAsync('document.scan', [null, opts || null], null);
            },
            append: function (text) { return _callAsync('document.append', [text], null); },
            textFromSelection: function (sel) { return _callAsync('document.textFromSelection', [sel], null); },
            history: {
                mostRecentGenerationNodeId: function () { return _callAsync('document.history.mostRecentGenerationNodeId', [], null); }
            }
        },
        editor: {
            selection: {
                get: function () { return _callAsync('editor.selection.get', [], null); }
            },
            decorations: {
                createMarker: function (opts) {
                    return _callAsync('editor.decorations.createMarker', [opts], null).then(function (res) {
                        var id = res && res.id;
                        return {
                            id: id,
                            remove: function () { return _callAsync('editor.decorations.removeMarker', [id], null); }
                        };
                    });
                },
                createWidget: function (opts) {
                    var scope = 'widget:' + (_nextCallId++);
                    return _callAsync('editor.decorations.createWidget', [opts, scope], scope).then(function (res) {
                        var id = res && res.id;
                        return {
                            id: id,
                            remove: function () { return _callAsync('editor.decorations.removeWidget', [id], null); },
                            update: function (nextOpts) { return _callAsync('editor.decorations.updateWidget', [id, nextOpts], scope); }
                        };
                    });
                },
                clearWidgets: function () { return _callAsync('editor.decorations.clearWidgets', [], null); }
            }
        },
        memory: {
            get: function () { return _callAsync('memory.get', [], null); }
        },
        an: {
            get: function () { return _callAsync('an.get', [], null); }
        },
        generationParameters: {
            get: function () { return _callAsync('generationParameters.get', [], null); }
        },
        tokenizer: {
            encode: function (text, model) { return _callAsync('tokenizer.encode', [text, model || ''], null); }
        },
        generate: function (messages, params) {
            return _callAsync('generate', [messages, params || {}], null);
        },
        hooks: {
            register: function (name, fn) {
                var cbId = _registerCb(fn, 'hooks');
                return _callAsync('hooks.register', [name, cbId], null);
            }
        },
        messaging: {
            broadcast: function (data) { return _callAsync('messaging.broadcast', [data], null); },
            send: function (targetScriptId, data) { return _callAsync('messaging.send', [targetScriptId, data], null); },
            onMessage: function (fn) {
                var cbId = _registerCb(fn, 'messaging');
                return _callAsync('messaging.onMessage', [cbId], null);
            }
        },
        clipboard: {
            writeText: function (text) { return _callAsync('clipboard.writeText', [text], null); }
        },
        file: {
            prompt: function (opts) { return _callAsync('file.prompt', [opts || {}], null); },
            save: function (filename, content) { return _callAsync('file.save', [filename, content], null); }
        },
        tts: {
            speak: function (text) { return _callAsync('tts.speak', [text], null); }
        },
        ui: {
            register: function (exts) {
                return _callAsync('ui.register', [exts], 'ui:register');
            },
            update: function (exts) {
                return _callAsync('ui.update', [exts], 'ui:register');
            },
            updateParts: function (parts) {
                var scope = 'ui:updateParts:' + (_nextCallId++);
                return _callAsync('ui.updateParts', [parts], scope);
            },
            toast: function (message, opts) {
                return _callAsync('ui.toast', [message, opts || {}], null);
            },
            window: {
                open: function (opts) {
                    var scope = 'win:' + ((opts && opts.id) || 'default') + ':' + (_nextCallId++);
                    return _callAsync('ui.window.open', [opts, scope], scope).then(function (res) {
                        return _makeUiHandle(res, 'window');
                    });
                }
            },
            modal: {
                open: function (opts) {
                    var scope = 'modal:' + (_nextCallId++);
                    return _callAsync('ui.modal.open', [opts, scope], scope).then(function (res) {
                        return _makeUiHandle(res, 'modal');
                    });
                }
            },
            part: {
                box: _makePart('box'),
                button: _makePart('button'),
                checkboxInput: _makePart('checkboxInput'),
                collapsibleSection: _makePart('collapsibleSection'),
                column: _makePart('column'),
                image: _makePart('image'),
                multilineTextInput: _makePart('multilineTextInput'),
                numberInput: _makePart('numberInput'),
                row: _makePart('row'),
                sliderInput: _makePart('sliderInput'),
                text: _makePart('text'),
                textInput: _makePart('textInput')
            }
        }
    };

    globalThis.api = { v1: _apiV1 };

    globalThis.__guestResolveCall = function (callId, ok, valueJson, errorMsg) {
        var entry = _pendingCalls.get(callId);
        if (!entry) return;
        _pendingCalls.delete(callId);
        if (ok) {
            var val;
            try {
                val = valueJson ? _unpack(JSON.parse(valueJson)) : undefined;
            } catch (e) {
                entry.reject(e);
                return;
            }
            entry.resolve(val);
        } else {
            entry.reject(new Error(errorMsg || 'Host API error'));
        }
    };

    globalThis.__guestFireTimer = function (timerId) {
        var fn = _timers.get(timerId);
        if (!fn) return;
        _timers.delete(timerId);
        try {
            fn();
        } catch (e) {
            _apiV1.error('Uncaught timer error:', e);
        }
    };

    globalThis.__guestInvokeCb = function (cbId, argsJson) {
        var fn = _cbs.get(cbId);
        if (!fn) return JSON.stringify({ missing: true });
        var args = argsJson ? _unpack(JSON.parse(argsJson)) : [];
        try {
            var ret = fn.apply(null, args);
            if (ret && typeof ret.then === 'function') {
                ret.catch(function (e) {
                    _apiV1.error('Async callback error:', e);
                });
                return JSON.stringify({ ok: true, async: true });
            }
            return JSON.stringify({ ok: true, value: _pack(ret, null, null, 0) });
        } catch (e) {
            _apiV1.error('Callback error:', e);
            return JSON.stringify({ ok: false, error: _safeFormatArg(e) });
        }
    };

    globalThis.__guestReleaseScope = function (scope) {
        var set = _cbScopes.get(scope);
        if (!set) return;
        _cbScopes.delete(scope);
        set.forEach(function (id) { _cbs.delete(id); });
    };

    globalThis.__guestResolveHandleClosed = function (handleId) {
        var resolve = _handleClosed.get(handleId);
        if (!resolve) return;
        _handleClosed.delete(handleId);
        resolve();
    };
})
`;
