import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { useId } from "react";
import { type ElementProps, elementProps } from "./element";

const styles = stylex.create({
    message: { display: "flex", alignItems: "flex-start", maxWidth: "100%", fontSize: "var(--font-size)", lineHeight: 1.5 },
    column: { display: "flex", flexDirection: "column", flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
    name: {
        fontSize: "var(--text-supporting-size)", fontWeight: "var(--font-weight-semibold)", lineHeight: "var(--text-supporting-leading)",
        color: "var(--color-text-secondary)", alignSelf: "stretch", marginBlockEnd: "var(--spacing-1)", display: { default: null, ":empty": "none" },
    },
    content: { display: "flex", flexDirection: "column", gap: "var(--spacing-0-5)", minWidth: 0, width: "100%" },
    bubble: {
        display: "flex", flexDirection: "column", maxWidth: "max(80%, 280px)", padding: "var(--spacing-2) var(--spacing-3)", borderRadius: "16px 16px 4px 16px",
        fontFamily: "var(--font-family-body)", fontSize: "var(--text-body-size)", lineHeight: "var(--text-body-leading)", overflowWrap: "break-word", wordBreak: "break-word",
        backgroundColor: "var(--bubble)", color: "var(--text)",
    },
});
const sides = stylex.create({
    assistant: { alignItems: "flex-start" },
    user: { alignItems: "flex-end" },
    system: { alignItems: "center" },
});
const rows = stylex.create({
    assistant: {},
    user: { flexDirection: "row-reverse" },
    system: { justifyContent: "center" },
});
const columns = stylex.create({ system: { maxWidth: "90%" } });
const WHO = { assistant: "답변", user: "내 메시지", system: "안내" };

export function ChatMessage({ sender, name, children, xstyle, className, style, ...props }: ElementProps & { sender: keyof typeof sides; name?: ReactNode; children?: ReactNode }) {
    const nameId = useId();
    const named = name != null && name !== false && sender !== "system";
    return <article aria-label={named ? undefined : WHO[sender]} aria-labelledby={named ? nameId : undefined} {...props}
        {...elementProps("chat-message", { sender }, stylex.props(styles.message, rows[sender], xstyle), className, style)}>
        <div {...stylex.props(styles.column, sides[sender], sender === "system" && columns.system)}>
            {named && <div id={nameId} {...stylex.props(styles.name)}>{name}</div>}
            <div {...stylex.props(styles.content, sides[sender])}>{children}</div>
        </div>
    </article>;
}

/** 내가 보낸 글의 말풍선. 답변은 말풍선 없이 놓는다. */
export function ChatBubble({ children }: { children: ReactNode }) {
    return <div {...elementProps("chat-message-bubble", { sender: "user" }, stylex.props(styles.bubble))}>{children}</div>;
}
