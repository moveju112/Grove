import { Skeleton } from "../../design/Skeleton";
import { Stack } from "@astryxdesign/core/Stack";

export function SidebarLoading({ label, compact = false }: { label: string; compact?: boolean }) {
    return <Stack role="status" aria-label={label} gap={0} paddingInline={2}>
        {["68%", "52%", "76%"].map((width) => <Stack key={width} direction="horizontal" align="center"
            height={compact ? 24 : 32} gap={2} aria-hidden="true">
            <Skeleton width={compact ? 12 : 16} height={compact ? 12 : 16} radius={1} />
            <Skeleton width={width} height={10} radius={1} />
        </Stack>)}
    </Stack>;
}
