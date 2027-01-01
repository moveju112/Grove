import { ContextMenu } from "@astryxdesign/core/ContextMenu";
import * as stylex from "@stylexjs/stylex";
import { useEffect, useRef, useState } from "react";
import { installContextMenu, type ContextMenuRequest } from "../state/contextMenu";

const styles = stylex.create({
    // 메뉴는 누른 좌표에 뜬다. 기준점만 두고 화면에서 자리를 차지하지 않는다.
    origin: { position: "fixed", insetBlockStart: 0, insetInlineStart: 0, width: 0, height: 0, pointerEvents: "none" },
});

/// 앱 전체의 우클릭 규칙과, 여는 버튼이 없는 항목이 함께 쓰는 메뉴 하나.
export function ContextMenuHost() {
    const origin = useRef<HTMLElement>(null);
    const [request, setRequest] = useState<ContextMenuRequest | null>(null);
    useEffect(() => installContextMenu(setRequest), []);
    // 위치·바깥 클릭·Escape·초점 복귀는 Astryx ContextMenu가 소유한다.
    useEffect(() => {
        if (request) origin.current?.dispatchEvent(new MouseEvent("contextmenu", {
            bubbles: true, cancelable: true, button: 2, clientX: request.x, clientY: request.y,
        }));
    }, [request]);
    return <ContextMenu ref={origin} triggerXstyle={styles.origin} label={request?.label} items={request?.items ?? []}>{null}</ContextMenu>;
}
