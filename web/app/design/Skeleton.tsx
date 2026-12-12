import { Skeleton as AstryxSkeleton } from "@astryxdesign/core/Skeleton";
import type { ComponentProps } from "react";
import { appStyles } from "./app.stylex";

// 연결 복구를 기다리는 동안에도 반복 애니메이션 없이 모양을 유지한다.
export function Skeleton(props: Pick<ComponentProps<typeof AstryxSkeleton>, "width" | "height" | "radius">) {
    return <AstryxSkeleton {...props} xstyle={appStyles.skeleton} />;
}
