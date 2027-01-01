import { Text as GroveText } from "@astryxdesign/core/Text";
import { Stack } from "@astryxdesign/core/Stack";
import { Center } from "@astryxdesign/core/Center";
import { Icon } from "../icons";
import { identityStyles as styles } from "./identity.stylex";

export type AssistantIdentityProps = {
    name: string;
    /** 상태·모델 정보는 이름과 같은 텍스트 흐름에 넣어 글꼴별 기준선 차이를 막는다. */
    detail?: string;
    size?: "sm" | "md" | "lg";
    /** label: 이름과 장식 아이콘, avatar: 이름 있는 아이콘, decorative: 보조기술에서 전체 제외. */
    purpose?: "label" | "avatar" | "decorative";
};

function DefaultIcon() {
    return <Icon name="assistant" size="75%" data-testid="assistant-default-icon" />;
}

function Avatar({ size }: { size: "sm" | "md" | "lg" }) {
    const dimension = size === "sm" ? "1.25rem" : size === "lg" ? "2.5rem" : "1.75rem";
    return <Center isInline width={dimension} height={dimension} xstyle={styles.avatar} data-ui="assistant-avatar" aria-hidden="true">
        <DefaultIcon />
    </Center>;
}

/** API 호출·설정 저장 없이 전달받은 identity만 표시한다. */
export function AssistantIdentity({ name, detail, size = "md", purpose = "label" }: AssistantIdentityProps) {
    const displayName = name.trim() || "어시스턴트";
    return <Stack as="span" direction="horizontal" align="center" gap={2} maxWidth="100%"
        xstyle={styles.identity}
        data-size={size}
        data-purpose={purpose}
        data-testid="assistant-identity"
        role={purpose === "avatar" ? "img" : undefined}
        aria-label={purpose === "avatar" ? displayName : undefined}
        aria-hidden={purpose === "decorative" ? true : undefined}
    >
        <Avatar size={size} />
        {purpose === "label" && <GroveText type="inherit" color="inherit" xstyle={styles.name}>
            <GroveText type="inherit" color="inherit" dir="auto" data-testid="assistant-name">{displayName}</GroveText>
            {detail && <> <GroveText type="inherit" color="inherit" dir="auto">{detail}</GroveText></>}
        </GroveText>}
    </Stack>;
}
