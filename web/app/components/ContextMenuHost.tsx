import { useEffect, useState } from "react";
import { installContextMenu, type ContextMenuRequest } from "../state/contextMenu";
import { PointMenu } from "../ui/Menu";

/// 앱 전체의 우클릭 규칙과, 여는 버튼이 없는 항목이 함께 쓰는 메뉴 하나.
export function ContextMenuHost() {
    const [request, setRequest] = useState<ContextMenuRequest | null>(null);
    useEffect(() => installContextMenu(setRequest), []);
    // 다른 항목을 이어서 우클릭하면 새 메뉴로 연다.
    return request && <PointMenu key={`${request.x}:${request.y}:${request.label}`} label={request.label} items={request.items} at={request} onClose={() => setRequest(null)} />;
}
