// ── Storage: app cache type ─────────────────────────────────────────────────
// Single api.v1.storage key "app_cache" holding all transient UI state.
// Structure: { chat_sim_add_contact_input, chat_sim_typing_for, chat_sim_draft_msg }
type AppCache = {
    camera_aspect?:             'V' | 'S' | 'H';  // Camera app: last chosen frame shape
    camera_note?:               string;           // Camera app: optional 'what's in frame' note
    camera_ref_priority?:       number;           // Camera app: 0-100, how far a reference photo outranks written traits
    camera_mode?:               'latest' | 'cursor' | 'pinned';  // Camera app: what the shutter aims at
    camera_mood?:               string;           // Camera app: mood / register of the shot
    camera_eyes?:               string;           // Camera app: whose eyes the shot is taken through
    camera_style?:              string;           // Camera app: rendering medium of the shot
    camera_advanced?:           boolean;          // Camera app: show the advanced controls
    camera_model?:              string;           // Camera app: 'v45' or 'v5', per shot
    epi_skip?:                  string;           // Epilogue: how far forward
    epi_custom?:                string;           // Epilogue: custom time skip
    epi_direction?:             string;           // Epilogue: where it ends up
    epi_tone?:                  number;           // Epilogue: index into EPILOGUE_TONES
    epi_length?:                number;           // Epilogue: index into EPILOGUE_LENGTHS
    epi_heading?:               boolean;          // Epilogue: prepend the heading
    stamp_tone?:                number;           // Stamp: index into EPILOGUE_TONES
    stamp_length?:              number;           // Stamp: index into STAMP_LENGTHS
    stamp_range?:               number;           // Stamp: index into STAMP_RANGES (8.36.0)
    stamp_oldest?:              boolean;          // Stamp: start from the oldest messages (9.1.12)
    summary_oldest?:            boolean;          // Summarize Chat: start from the oldest messages (9.1.12)
    camera_focus?:              string;           // Camera app: '' auto, '__blend__' send all, else a character name
    camera_angle?:              string;           // Camera app: pinned camera angle
    camera_shot?:               string;           // Camera app: pinned shot size
    camera_expression?:         string;           // Camera app: expression forced onto the focal character
    camera_expression_custom?:  string;           // Camera app: free-text expression, used when the toggle is 'other'
    camera_set_id?:             string;           // Camera app: active location/lighting set
    camera_continuity?:         boolean;          // Camera app: match the previous shot's setting
    chat_sim_add_contact_input: string;
    chat_sim_typing_for:        string;
    chat_sim_typing_as_persona?: string; // contactId when typing indicator should align right (persona gen)
    chat_sim_draft_msg:         Record<string, string>; // lorebookId → draft text
    chat_sim_attachment_media_body?: Record<string, string>; // lorebookId → attachment modal image/document body
    /** Live avatar SD payload for Generate (not contacts_data until Save Changes) */
    live_avatar_sd?: Record<string, { prompt: string; negative: string; charPrompt: string; charNegative: string }>;
    lastConversation?:          string; // last opened chat contact id
    show_update_note_banner?:   boolean;
    update_note_dismissed_for?: string;   // SCRIPT_VERSION the note was dismissed at
    chat_sim_force_image?:      Record<string, boolean>; // contactId → forceImage active
    chat_sim_force_scroll_bottom?: Record<string, boolean>; // contactId → one-shot force scroll to bottom
    chat_sim_thought_frozen?:   Record<string, boolean>; // threadId → freeze current thought reuse
    chat_sim_thoughts_read?:    Record<string, string | null>; // threadId → last read thought
    chat_sim_left?:             Record<string, { by: "you" | "them"; at: number }>; // 9.1.10: threadId → who left the chat (messenger/leaving.ts)
    chat_sim_thought_peek?:     Record<string, boolean>; // 9.1.10: threadId → the thought bubble under the header is open
    scrollr_current_page?:      number;  // Current Scrollr feed page (1-indexed)
    new_message_notice_contact_id?: string;
    new_message_notice_label?:      string;
    new_message_notice_token?:      number;
    new_message_notice_seen_token?: number;
    /** Last 3 personal contacts the player messaged (newest first); cleared on persona switch */
    recentChats?:               string[];
    onlineState?:               Record<string, boolean | { offline?: boolean; members?: Record<string, boolean> }>;
    tokensInputUsage?:          TokenCounterEntry[];
    tokensOutputUsage?:         TokenCounterEntry[];
    /** One-shot purge of inline image base64 from image_requests on load */
    _imageBase64PurgedOnLoad?:  boolean;
    npd_hash?:                  string;  // 9.1.5: hash of the <<<NAIPHONE_DATA>>> blocks last loaded or saved
    npd_auto?:                  boolean; // 9.1.5: false = do not load them when the phone opens
    npd_mem?:                   boolean; // 9.1.11: true = values equal to those blocks stay out of the story storage (storage/lorebook-data.ts)
    npd_autosave?:              number;  // 9.1.11: real minutes between timed Saves to the lorebook, 0 = off
    npd_gone?:                  string[]; // 9.1.11: ids removed with "Delete everything". An automatic Load from the lorebook does not bring them back
    avatar_webp?:               boolean; // 9.1.11: true = the bridge turns uploaded contact pictures into WebP
};

type TokenCounterEntry = {
    tokens: number;
    createdAt: number;
    source?: string;
};

type TokenCounterStorage = {
    input: TokenCounterEntry[];
    output: TokenCounterEntry[];
};

type ClickrData = {
    clickrScore: number;        // current points for spending
    clickrScoreTotal: number;   // lifetime total clicks
    hardcoreGems: number;       // shared hardcore reroll reserve
    clickrSpent?: number;       // 9.1.11: spent Credits that the balance has paid (see noteCreditSpend)
    clickrLastGain?: number;    // last click bonus (used by bridge feedback)
    clickrClickSeq?: number;    // monotonic click id so bridge can show one heart per click
    clickrLastHeartTier?: "yellow" | "orange" | "red";
    clickrRecentHearts?: string; // last up to 3 heart tiers as y/o/r chars
    clickrJackpotSeq?: number;
    clickrJackpotGain?: number;
    clicking_power_level?: number;
    passive_income_level?: number;
    critical_chance_level?: number;
    jackpot_amount_level?: number;
};

const DEFAULT_CACHE: AppCache = { chat_sim_add_contact_input: "", chat_sim_typing_for: "", chat_sim_draft_msg: {}, lastConversation: "", show_update_note_banner: false };

