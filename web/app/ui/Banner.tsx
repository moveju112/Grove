import * as stylex from "@stylexjs/stylex";
import { Tooltip } from "./Tooltip";
import { type ReactNode, type Ref, useRef, useState } from "react";
import { Button } from "../design/Button";
import { type ElementProps, elementProps } from "./element";
import { DrawnIcon, signs } from "./Icon";

const styles = stylex.create({
    frame: { display: "flex", flexDirection: "column" },
    banner: {
        display: "flex", alignItems: "flex-start", flexWrap: "wrap", columnGap: "var(--spacing-2)", rowGap: "var(--spacing-3)",
        paddingBlock: "var(--spacing-3)", paddingInline: "var(--spacing-4)", borderRadius: "var(--radius-container)",
    },
    oneLine: { alignItems: "center" },
    icon: { display: "flex", alignItems: "center", flexShrink: 0 },
    words: { display: "flex", flexDirection: "column", flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
    wordsWithAction: { flexBasis: "8rem" },
    // 휴대폰 폭에서는 버튼이 다음 줄로 내려가 문구가 한 줄 폭을 다 쓴다.
    wordsFirst: { flexBasis: "17rem" },
    title: {
        fontSize: "var(--text-label-size)", lineHeight: "var(--text-label-leading)", fontWeight: "var(--font-weight-semibold)",
        overflowWrap: "anywhere", "--text-overflow-wrap": "anywhere",
    },
    description: {
        fontSize: "var(--text-supporting-size)", lineHeight: "var(--text-supporting-leading)",
        overflowWrap: "anywhere", "--text-overflow-wrap": "anywhere",
    },
    actions: {
        display: "flex", alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end", gap: "var(--spacing-2)", flexShrink: 0, maxWidth: "100%",
        marginInlineStart: "auto", marginBlock: "calc(-1 * (var(--spacing-3) - var(--spacing-2)))", color: "var(--color-text-primary)",
    },
    // 닫기 아이콘만 있으면 버튼의 투명한 여백만큼 문구 자리를 넓힌다.
    dismissOnly: { marginInlineStart: "calc(-1 * var(--spacing-2))" },
});
const tones = stylex.create({
    info: { backgroundColor: "var(--color-info-muted)", color: "var(--color-on-info-muted)" },
    warning: { backgroundColor: "var(--color-warning-muted)", color: "var(--color-on-warning-muted)" },
    error: { backgroundColor: "var(--color-error-muted)", color: "var(--color-on-error-muted)" },
    success: { backgroundColor: "var(--color-success-muted)", color: "var(--color-on-success-muted)" },
});
const dismissTones = stylex.create({
    button: { height: "var(--size-element-sm)", minHeight: 0, backgroundColor: "transparent" },
    info: { color: "var(--color-on-info-muted)" },
    warning: { color: "var(--color-on-warning-muted)" },
    error: { color: "var(--color-on-error-muted)" },
    success: { color: "var(--color-on-success-muted)" },
});

export type BannerProps = ElementProps & {
    ref?: Ref<HTMLDivElement>;
    status: keyof typeof tones;
    title: ReactNode;
    description?: ReactNode;
    icon?: ReactNode;
    endContent?: ReactNode;
    /** 버튼이 둘 이상이라 좁은 화면에서 문구를 밀어낼 때 쓴다. */
    wrapActions?: boolean;
    isDismissable?: boolean;
    dismissLabel?: string;
    onDismiss?: () => void;
};

export function Banner({ status, title, description, icon, endContent, wrapActions = false, isDismissable = false, dismissLabel = "닫기", onDismiss, role, xstyle, className, style, ...props }: BannerProps) {
    const [dismissed, setDismissed] = useState(false);
    const cameFrom = useRef<HTMLElement | null>(null);
    if (dismissed) return null;
    const remember = (node: EventTarget | null, banner: HTMLElement) => {
        if (node instanceof HTMLElement && node !== document.body && !banner.contains(node)) cameFrom.current = node;
    };
    // 닫기 버튼이 사라지며 초점을 잃지 않게, 배너로 오기 전 자리로 돌려준다.
    const dismiss = () => {
        setDismissed(true);
        onDismiss?.();
        if (cameFrom.current?.isConnected) cameFrom.current.focus();
    };
    // 급한 알림은 문구만 읽어 주도록 버튼을 뺀 본문에 역할을 둔다.
    const urgent = role === "alert";
    return <div onFocusCapture={(event) => remember(event.relatedTarget, event.currentTarget)}
        onPointerDownCapture={(event) => remember(document.activeElement, event.currentTarget)}
        {...elementProps("banner-frame", {}, stylex.props(styles.frame, xstyle), className, style)} role={urgent ? undefined : role} {...props}>
        <div {...elementProps("banner", { status }, stylex.props(styles.banner, !description && (!!endContent || isDismissable) && styles.oneLine, tones[status]))}>
            <div aria-hidden="true" {...stylex.props(styles.icon)}>{icon ?? <DrawnIcon glyph={signs[status]} />}</div>
            <div role={urgent ? "alert" : undefined} {...stylex.props(styles.words, !!endContent && styles.wordsWithAction, wrapActions && styles.wordsFirst)}>
                <div {...stylex.props(styles.title)}>{title}</div>
                {urgent && description && " "}
                {description && <div {...stylex.props(styles.description)}>{description}</div>}
            </div>
            {(endContent || isDismissable) && <div {...stylex.props(styles.actions, !endContent && styles.dismissOnly)}>
                {endContent}
                {isDismissable && <Tooltip content={dismissLabel}>
                    <Button type="button" appearance="icon" width="var(--size-element-sm)" aria-label={dismissLabel} onClick={dismiss} xstyle={[dismissTones.button, dismissTones[status]]}>
                        <DrawnIcon glyph={signs.close} size={16} />
                    </Button>
                </Tooltip>}
            </div>}
        </div>
    </div>;
}
