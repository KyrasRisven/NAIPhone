// ============================================================================
// Camera: types & state
// ============================================================================
//
// WHAT THIS IS. A shutter button that takes a picture of the CURRENT STORY
// MOMENT, not of a chat thread. The picture lands in the story editor itself,
// anchored below the paragraph the cursor is in, as a decoration widget.
//
// THE DIVISION OF LABOUR, and it is the same one every other image in this
// script already uses:
//   1. This file builds a ⦗⦘/⟬⟭ prompt from story context (LLM call).
//   2. upsertImgRequest() resolves it — contacts, lorebook traits, precise
//      references, char_captions, negatives. NOTHING new is written for that.
//   3. This file renders the hidden nai-meta-* part the bridge already reads.
//   4. This file anchors a widget in the story carrying ONLY a sentinel string.
//   5. The BRIDGE generates, and paints the bytes into the sentinel's container.
//
// WHY THE WIDGET CARRIES A STRING AND NOT AN ID ATTRIBUTE. Inside a document
// decoration widget a script cannot name an element — `id:` on a UIPart does
// not survive into a queryable data-partid the way it does in a panel. The
// widget can only put TEXT inside a container. So the bridge TreeWalks for the
// sentinel text and climbs to its container. This is Auto-Illustrator's
// mechanism and it is proven in production; do not "improve" it into a
// querySelector without measuring first.
//
// WIDGETS DO NOT SURVIVE A RELOAD. The handle dies with the page and NAI drops
// the decoration. Every anchor is therefore mirrored into storyStorage and
// re-created by rebuildCameraWidgets() at init. The storage list is the source
// of truth; the handle Map is just this session's disposal handles.
//
// FAILURE IS A FIRST-CLASS STATE. A generation that dies leaves a spinner
// standing forever unless something tears it down. Three teardown paths exist,
// deliberately, because each covers a hole the others do not:
//   • the bridge clicks nai-cam-fail-<id>      (fast path, panel open)
//   • CAMERA_PENDING_TIMEOUT_MS reaps it       (panel closed / bridge absent; the
//     next time the Camera is open, see reapStaleCameraAnchors)
//   • clearAllCameraWidgets()                  (user-facing nuke, Camera screen)
// ============================================================================

const STORAGE_KEY_CAMERA   = "camera_anchors";

// MUST match the bridge constant exactly — changing it is a flag day.
const CAM_SENTINEL         = "nai-cam:";

const CAMERA_PENDING_TIMEOUT_MS = 180000;  // 3 min, then a pending anchor is reaped
const CAMERA_MAX_ANCHORS        = 40;      // photos with their full record; older done ones keep a small record
const CAMERA_MAX_SMALL_ANCHORS  = 400;     // 9.1.11: storage guard for the small records (see saveCameraAnchors)
const CAMERA_MAX_CRITIQUES      = 3;       // notes carried into a revision; see reviseCameraPrompt

type CameraAnchorStatus = "pending" | "done" | "failed";

type CameraAnchor = {
    id: string;                  // image request id AND IDB key AND sentinel payload
    sectionId: number;           // story section the widget hangs under
    status: CameraAnchorStatus;
    aspect: 'V' | 'S' | 'H';
    prompt: string;              // the ⦗⦘/⟬⟭ prompt, kept for retry + caption
    mode?: CameraShotMode;       // how the moment was chosen; replayed by reshoot
    offset?: number;             // where the context stopped; replayed by reshoot
    model?: string;              // which model actually took it, for the shot list
    passage?: string;            // the pinned text, if any; replayed by reshoot
    critiques?: string[];        // plain-English notes, oldest first, capped at CAMERA_MAX_CRITIQUES
    adjust?: CameraAdjust;       // manual tag/negative/strength overrides, carried across retakes
    createdAt: number;
};

// The 8 hex characters after "cam_". Shown on the photo in the story and on its
// row in the app, so a shot in the editor can be matched to its controls — with
// several photos in one story there is otherwise nothing to tell them apart.
function cameraShortId(id: string): string {
    return (id || "").replace(/^cam_/, "");
}

// Which shot is one tap from being deleted. Session-only: a pending confirm
// should not survive leaving the screen.
let _camConfirmDelete: string | null = null;

// Which shot the Camera screen is focused on. Session-only: it is a UI cursor,
// not a fact about the story, and it should not survive a reload.
let _cameraSelectedId: string | null = null;

// Session-only disposal handles. Deliberately NOT persisted: a handle from a
// previous page load is a dead object, and calling dispose() on one throws.
const _camWidgets = new Map<string, any>();

// 9.1.11: settings for the shot that runs now (Coverage, the epilogue snapshot). The
// player's own settings stay as they are, so a change during the shot is kept.
const _cameraShotSettings: { shot?: CameraShot; mode?: CameraShotMode; focus?: string } = {};

