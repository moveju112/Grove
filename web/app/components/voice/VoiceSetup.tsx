import { Stack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useEffect } from "react";
import { api } from "../../api/client";
import type { VoiceStatus } from "../../api/generated";
import { Button } from "../../design/Button";
import { usePaneVisible } from "../../state/paneVisibility";
import { subscribeSecondTick } from "../../state/secondTick";
import { useQuery } from "../../state/store";

/// 음성 입력 설정 행의 준비 상태. 준비가 끝나면 아무것도 보이지 않는다.
export function VoiceSetup() {
    const status = useQuery<VoiceStatus>("voice", () => api.getContract("VoiceStatus", "/voice"));
    const visible = usePaneVisible();
    const downloading = status.data?.state === "downloading";
    useEffect(() => downloading && visible ? subscribeSecondTick(status.reload) : undefined, [downloading, visible]);
    if (!status.data || status.data.state === "off") return null;
    const { state, downloaded_bytes, total_bytes, error } = status.data;
    if (state === "downloading") return <Text as="p" display="block" type="supporting" color="secondary" hasTabularNumbers role="status">
        내려받는 중 · {Math.floor(downloaded_bytes / total_bytes * 100)}%
    </Text>;
    if (state === "failed") return <Stack direction="horizontal" align="center" wrap="wrap" gap={2}>
        <Text type="supporting" color="error" role="alert">{error}</Text>
        <Button type="button" variant="secondary" density="compact" onClick={() => void api.post("/voice/install").finally(status.reload)}>다시 받기</Button>
    </Stack>;
    return navigator.mediaDevices ? null : <Text as="p" display="block" type="supporting" color="warning">
        지금 접속한 주소에서는 브라우저가 마이크를 막아요. HTTPS 주소로 접속해 주세요.
    </Text>;
}
