// ============================================================================
// Core: state management
// ============================================================================

let currentWindowId: string | null = null;
let _currentScreen: string = "contacts"; // screen id or active chat lorebookId
let _generationInitiatorScreen: string | null = null; // Screen that initiated current generation; null when not generating
let isGeneratingChat = false;
let _isClickrShopBusy = false;
let isSummarizingChat = false;
let isGeneratingSceneShot = false;
let _isSkippingTime = false;   // 9.1.11: a time skip writes its recap (director/time-skip-pacing.ts)
let _isGeneratingScrollrPost = false;
let _isGeneratingScrollrComment = false;
let _generatingScrollrCommentPostId: string | null = null;
let lastUsedAspect: 'V'|'S'|'H' = 'V';
let _attachAspect: 'V'|'S'|'H' = 'V'; // aspect for next image attachment
let _activeChatContactId: string | null = null; // tracks currently viewed chat for editContact back-navigation
let _altGenMsgId: string | null = null; // msgId currently being alt-generated (disables footer)
let _redoMsgId: string | null = null; // 9.1.11: message that a redo is about to replace; not drawn meanwhile
let _saveStateQueue: Promise<void> = Promise.resolve(); // serializes concurrent saveChatState writes
let _chatForceImageResetOnLoadDone = false;
let _contactsOnlineResetOnLoadDone = false;
const viewLimits: Record<string, number> = {};

// Runtime-only group voice override: contactId → true/false
// Set by Persistent Context "Enable Voice" checkbox in group chats.
// Does NOT persist to storage and does NOT modify member enableVoice flags.
const _groupVoiceOverrides: Record<string, boolean> = {};

// Runtime-only flag: when true, shows edit buttons on contact messages.
// Not persisted — resets to false on every page load.
let allowContactMessageEdit = false;
let _forcedGenSenderId: string | null = null; // If set, next generation will reply only as this group member
let _enableSwipe = true; // cached from prefs, updated in renderChatWindow
// Runtime flag initialised from prefs on first render (set in renderChatWindow)
// When active, triggers AI replies at random 2–8s intervals.
// Auto-disables after 20 messages or when manually toggled off.
let _idleActive    = false;
let _idleContactId: string | null = null;
let _idleCount     = 0;
let _idleRunToken  = 0;

