import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { progressStyles as styles } from "./panel-progress.stylex";

export function PanelHeading({ title, count }: { title: string; count: number }) {
    return <span {...stylex.props(styles.heading)}>{title}
        {count > 0 && <span {...stylex.props(styles.count)}>전체 {count}개</span>}
    </span>;
}

/// 한 부모의 자식들을 이어 주는 선은 마지막 행의 분기점까지만 그린다.
export function BranchRow({ last, children }: { last: boolean; children: ReactNode }) {
    return <div {...stylex.props(styles.branch)}>
        <span aria-hidden="true" {...stylex.props(styles.stem, last && styles.stemEnd)} />
        {children}
    </div>;
}
