// ── Scrollr: generation lock ────────────────────────────────────────────────

// Prevents concurrent Scrollr generation requests (posts + comments share one lock).
// Separate from isGeneratingChat so Messenger and Scrollr don't block each other.
let _isGeneratingScrollr = false;

