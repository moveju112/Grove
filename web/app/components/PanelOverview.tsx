import { Stack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { progressStyles as styles } from "./panel-progress.stylex";

export function PanelHeading({ title, count }: { title: string; count: number }) {
    return <span {...stylex.props(styles.heading)}>{title}
        {count > 0 && <span {...stylex.props(styles.count)}>전체 {count}개</span>}
    </span>;
}

type Metric = { label: string; count: number; tone?: "running" | "success" | "failure" | "warning" };

export function PanelCounts({ metrics, testId }: { metrics: Metric[]; testId: string }) {
    const extra = metrics.slice(3).filter((m) => m.count > 0);
    return <Stack gap={3} xstyle={styles.card} data-testid={testId}>
        <Stack direction="horizontal" gap={2}>
            {metrics.slice(0, 3).map(({ label, count, tone }, i) => <Stack gap={1} key={label} xstyle={[styles.metric, i > 0 && styles.separate]}>
                <Text color="secondary" type="supporting">{label}</Text>
                <strong {...stylex.props(styles.value, tone && styles[tone])}>{count}</strong>
            </Stack>)}
        </Stack>
        {extra.length > 0 && <Stack direction="horizontal" wrap="wrap" gap={3} xstyle={styles.divider}>
            {extra.map(({ label, count, tone }) => <Text key={label} type="supporting" xstyle={tone && styles[tone]}>{label} {count}</Text>)}
        </Stack>}
    </Stack>;
}

/// 한 부모의 자식들을 이어 주는 선은 마지막 행의 분기점까지만 그린다.
export function BranchRow({ last, children }: { last: boolean; children: ReactNode }) {
    return <div {...stylex.props(styles.branch)}>
        <span aria-hidden="true" {...stylex.props(styles.stem, last && styles.stemEnd)} />
        {children}
    </div>;
}
