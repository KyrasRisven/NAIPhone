// ── Emoji picker (shared) ───────────────────────────────────────────────────
// Started in Scrollr; Messenger uses it too, so it is in the core and stays in
// NAIPhone Lite.

const _scrollrInboxNotifications: { contactId: string; snippet: string }[] = [];

const COMMON_EMOJIS = [
    "🙂","😀","😄","😁","😆","😅","😂","🤣",
    "🙃","😉","😋","😛","😝","😜","🤪","🥴",
    "😐","🤨","😯","😦","😧","😮","😲","😵",
    "😕","🙁","☹️","😣","😖","😩","😫","😤",
    "😑","😓","😥","😰","😨","😱","😬","🤯",
    "😎","🧐","😏","😒","🙄","🤧","🤒","🤕",
    "🤔","🤫","🥱","😴","🤤","😪","😭","🥳",
    "😗","😙","😘","🥰","😍","😊","🤭","🤗",
    "😚","😳","😌","😔","😞","😟","😠","🥺",
    "🤢","🥶","🥵","😡","🤬","😈","🤓","😇",
    "🤮","🤑","🤩","🤐","👀","🌻","💃","💅",
    "👋","👏","✋","🖐️","✌️","👌","☝️","🖕",
    "👍","👎","🤝","🙏","💪","👊","✊","🙌",
    "🤖","☠️","💀","👹","🤡","👻","👽","👾",
    "❤️","💔","🔥","⭐️","🎉","🎊","🏆","💯",
    "💢","💦","💎","💩","💣","🥁","🍆","🍄"
];

async function openScrollrEmojiModal(
    makeInsertCallback: (text: string) => () => Promise<void>,
    idScope: "scrollr" | "chat" = "scrollr",
    afterClose?: () => Promise<void>
): Promise<void> {
    let modalHandle: any = null;
    const bindInsert = (text: string) => async () => {
        await makeInsertCallback(text)();
        if (modalHandle) await modalHandle.close();
        if (afterClose) await afterClose();
    };

    const emojiRows: UIPart[] = [];
    const columns = 8;
    let row: UIPart[] = [];
    COMMON_EMOJIS.forEach((emoji, i) => {
        row.push(api.v1.ui.part.button({
            id: `emoji-${idScope}-${i}`,
            text: emoji,
            style: {
                fontSize: "1.2em", width: "28px", height: "28px", padding: "0", margin: "0",
                background: "transparent", border: "none", minWidth: "unset", borderRadius: "6px"
            },
            callback: bindInsert(emoji)
        }));
        if (row.length === columns) {
            emojiRows.push(api.v1.ui.part.row({ style: { margin: "0", padding: "0", gap: "0" }, content: row }));
            row = [];
        }
    });
    if (row.length > 0) {
        emojiRows.push(api.v1.ui.part.row({ style: { margin: "0", padding: "0", gap: "0" }, content: row }));
    }

    const kaoRows: UIPart[] = SCROLLR_KAOMOJIS.map((kao, i) =>
        api.v1.ui.part.row({
            style: { margin: "0", padding: "0", gap: "0", height: "28px", alignItems: "center" },
            content: [api.v1.ui.part.button({
                id: `kaomoji-${idScope}-${i}`,
                text: kao,
                style: {
                    fontSize: "0.72em", height: "28px", padding: "0 4px", margin: "0",
                    background: "transparent", border: "none", minWidth: "unset",
                    whiteSpace: "nowrap", borderRadius: "6px"
                },
                callback: bindInsert(kao)
            })]
        })
    );

    modalHandle = await navModalOpen({
        title: "Select An Emoji",
        size: "small",
        content: [api.v1.ui.part.row({
            style: { gap: "0", margin: "0", padding: "6px 6px 6px 0", alignItems: "flex-start", overflow: "hidden" },
            content: [
                api.v1.ui.part.box({ style: { paddingTop: "6px", paddingRight: "0", paddingBottom: "0", paddingLeft: "0", border: "none", margin: "0", flexShrink: "0" }, content: emojiRows }),
                api.v1.ui.part.box({ style: { paddingTop: "6px", paddingRight: "0", paddingBottom: "0", paddingLeft: "4px", border: "none", margin: "0", flexShrink: "0" }, content: kaoRows })
            ]
        })]
    });
}
