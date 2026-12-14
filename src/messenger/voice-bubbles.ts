// ── Messenger: voice bubbles ────────────────────────────────────────────────
// Builds the play-button + waveform row and italic text parts for a voice bubble.
// rawText: the message text with *actions* and image prompts already stripped.
// Returns an array of UIParts to push into msgContent.
function buildVoiceBubbleParts(rawText: string, onPlay: () => void): UIPart[] {
    // Letter range: Basic Latin letters, extended Latin (À-ÖØ-öø-ÿ), Latin Extended-A/B,
    // Cyrillic (А-яЁё), combining diacritical marks (U+0300-U+036F)
    const _voiceLetterRe = /[^\u0041-\u005A\u0061-\u007A\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0400-\u04FF\u0300-\u036F0-9 !?,.:;'\-\n]/g;
    // Strip western-style emoticons (combinations of :;8= with )([]]3PpD/\) before general cleanup
    const _stripEmoticons = (s: string) =>
        s.replace(/[:;8=][)(\[\]3PpD\/\\]+|[)(\[\]3PpD\/\\]+[:;8=]/g, ' ')
         .replace(/ {2,}/g, ' ');
    const cleanedText = (() => {
        let s = rawText
            .replace(/\*[^*]*\*/g, '')
        s = _stripEmoticons(s);
        s = s
            .replace(_voiceLetterRe, ' ')
            .replace(/ {2,}/g, ' ')
            .trim();
        if (!s) return '';
        // Capitalise after sentence-ending punctuation; also clean spaces before . and ,
        s = s.replace(/ +([.,])/g, '$1');
        s = s.replace(/(^|[.!?]\s+)([a-zа-яёà-öø-ÿ])/g, (m, p, c) => p + c.toUpperCase());
        s = s.charAt(0).toUpperCase() + s.slice(1);
        if (!'.!?'.includes(s[s.length - 1])) s += '.';
        return s;
    })();

    // Duration
    const letters    = (rawText.match(/[a-zA-ZÀ-ÿ]/g) || []).length;
    const ellipsis   = (rawText.match(/\.\.\./g) || []).length;
    const loneDots   = (rawText.match(/(?<!\.)\.\s|(?<!\.)\.$/g) || []).length;
    const commas     = (rawText.match(/,/g) || []).length;
    const durationSec = Math.max(1, Math.round(letters / 5.3 + ellipsis + loneDots * 0.6 + commas * 0.3));
    const durStr = durationSec >= 60
        ? `${Math.floor(durationSec / 60)}:${String(durationSec % 60).padStart(2, '0')}`
        : `0:${String(durationSec).padStart(2, '0')}`;

    // Waveform
    const waveform = (() => {
        const WAVE_LEN = 24;
        type Clause = { text: string; endChar: string };
        const clauses: Clause[] = [];
        const clauseRe = /([^.!?,]+)([.!?,]*)/g;
        let cm: RegExpExecArray | null;
        while ((cm = clauseRe.exec(rawText)) !== null) {
            const t = cm[1].trim();
            if (t) clauses.push({ text: t, endChar: cm[2] || '' });
        }
        if (clauses.length === 0) clauses.push({ text: rawText, endChar: '' });

        const totalChars = clauses.reduce((s, c) => s + c.text.length, 0) || 1;
        const rawSlots   = clauses.map(c => Math.max(1, Math.round(c.text.length / totalChars * WAVE_LEN)));
        let diff = WAVE_LEN - rawSlots.reduce((a, b) => a + b, 0);
        for (let i = 0; diff !== 0; i = (i + 1) % rawSlots.length) {
            rawSlots[i] += diff > 0 ? 1 : -1;
            diff += diff > 0 ? -1 : 1;
            if (rawSlots[i] < 1) rawSlots[i] = 1;
        }

        let lcgS = rawText.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0) || 1;
        const lcg = () => { lcgS = (lcgS * 1664525 + 1013904223) & 0xffffffff; return (lcgS >>> 0) / 0xffffffff; };

        const glyphs: string[] = [];
        for (let ci = 0; ci < clauses.length; ci++) {
            const { endChar } = clauses[ci];
            const slots = rawSlots[ci];
            const isExclaim  = /[!]/.test(endChar) || /\?\?+/.test(endChar);
            const isEllipsis = /\.\.\./.test(endChar);
            const isComma    = endChar === ',';

            if (ci > 0) {
                const prevEnd = clauses[ci - 1].endChar;
                glyphs.push(prevEnd === ',' ? (lcg() < 0.5 ? '·' : '၊') : '·');
            }

            const amp: number[] = new Array(slots);
            amp[0] = lcg() * 0.25;
            for (let i = 1; i < slots; i++) {
                const attackPhase = i / slots < 0.35;
                const step = attackPhase ? lcg() * 0.45 : (lcg() - 0.35) * 0.7;
                amp[i] = Math.max(0, Math.min(1, amp[i - 1] + step));
            }
            if (isExclaim)       amp[slots - 1] = 1.0;
            else if (isEllipsis) amp[slots - 1] = Math.min(amp[slots - 1], 0.25);
            else if (isComma)    amp[slots - 1] = Math.min(amp[slots - 1], 0.5);

            for (let i = 0; i < slots; i++) {
                const a = amp[i];
                glyphs.push(a >= 0.75 ? '|' : a >= 0.35 ? '၊' : '·');
            }
        }

        for (let i = 3; i < glyphs.length; i++) {
            if (glyphs[i] === glyphs[i-1] && glyphs[i] === glyphs[i-2] && glyphs[i] === glyphs[i-3]) {
                const alts = ['·', '၊', '|'].filter(g => g !== glyphs[i]);
                glyphs[i] = alts[Math.floor(lcg() * alts.length)];
            }
        }
        while (glyphs.length > WAVE_LEN) glyphs.pop();
        while (glyphs.length < WAVE_LEN) glyphs.push('·');
        return glyphs.join('');
    })();

    const parts: UIPart[] = [];
    parts.push(api.v1.ui.part.row({
        style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", justifyContent: "flex-start", marginTop: "6px" },
        content: [
            api.v1.ui.part.button({
                iconId: "play-circle", text: "",
                style: {
                    background: "transparent", border: "none", padding: "0",
                    minWidth: "16px", width: "16px", height: "22px",
                    marginTop: "0", marginBottom: "0",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    flexShrink: "0", cursor: "pointer", opacity: "0.9"
                },
                callback: onPlay
            }),
            api.v1.ui.part.text({
                text: `**${waveform}**`, markdown: true,
                style: { color: "var(--text-color, #ffffff)", margin: "0", padding: "0", lineHeight: "1.2", fontSize: "0.95em" }
            }),
            api.v1.ui.part.text({
                text: durStr,
                style: { color: "var(--text-color, #ffffff)", margin: "0", padding: "0", lineHeight: "1.2", fontSize: "0.79em", flexShrink: "0" }
            })
        ]
    }));
    if (cleanedText) {
        parts.push(api.v1.ui.part.text({
            text: `*( ${cleanedText} )*`, markdown: true,
            style: { marginTop: "2px", fontSize: "0.88em", opacity: "0.75", lineHeight: "1.2" }
        }));
    }
    return parts;
}

