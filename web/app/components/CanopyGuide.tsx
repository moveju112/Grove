import { type ReactNode, useContext, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api/client";
import { Button } from "../design/Button";
import { MAIN_TITLE, useMainChat } from "../state/mainChat";
import { Divider } from "../ui/Divider";
import { Stack } from "../ui/Stack";
import { Heading, Text } from "../ui/Text";
import { CreationDialog } from "./create/CreationDialog";
import { Icon } from "./icons";
import { mainStyles } from "./main-chat.stylex";
import { ProjectIcon } from "./ProjectIcon";
import { PaneToolsTarget } from "./ui/Controls";
import { controlStyles } from "./ui/controls.stylex";

/// recommended: 추천값과 다른 모델을 쓰고 있을 때 바꿀 추천값의 이름.
export type GuideModel = { control: ReactNode; isRecommended: boolean; recommended: string | null; onRecommend: () => void };

/// 처음 쓰는 사람에게만 저절로 열고, 닫으면 서버에 남겨 다른 기기에서도 다시 뜨지 않게 한다.
export function useCanopyGuide(enabled: boolean) {
    const main = useMainChat();
    const [asked, setAsked] = useState(false);
    const [closed, setClosed] = useState(false);
    const first = enabled && main.data?.guide === true && !closed;
    return {
        isOpen: first || asked,
        show: () => setAsked(true),
        close: () => {
            setAsked(false);
            if (!first) return;
            setClosed(true);
            // 저장하지 못하면 다음에 열 때 한 번 더 보일 뿐이므로 따로 알리지 않는다.
            void api.post<void>("/main/guide/close").then(main.reload, () => undefined);
        },
    };
}

/// 안내를 다시 여는 버튼. Canopy에는 도구 패널이 없으므로 그 버튼 자리에 둔다.
export function GuideTrigger({ onClick }: { onClick: () => void }) {
    const target = useContext(PaneToolsTarget);
    if (target === false) return null;
    const button = <Button type="button" variant="secondary" appearance="icon" xstyle={controlStyles.toolTrigger} aria-label={`${MAIN_TITLE} 안내`} title={`${MAIN_TITLE} 안내`}
        aria-haspopup="dialog" onClick={onClick}><Icon name="help" /></Button>;
    return target ? createPortal(button, target) : button;
}

const EXAMPLE = [{ id: "guide-shop", name: "쇼핑몰", title: "결제 오류 수정" }, { id: "guide-push", name: "알림 앱", title: "알림 묶어 보내기" }];
const POINTS = [
    ["프로젝트를 고르지 않아도 돼요", "할 일만 말하면 맞는 대화를 찾아 맡겨요."],
    ["여러 일을 한 번에 말해도 돼요", "되도록 동시에 하고, 하는 중에 덧붙인 말은 그 일에 합쳐요."],
    ["답변과 질문은 여기로 모여요", "답을 읽고 그 자리에서 이어서 말할 수 있어요."],
] as const;

/// Canopy가 무엇인지 알리고 Canopy의 모델만 고르게 한다. 고르면 바로 입력창의 모델이 바뀐다.
export function CanopyGuide({ model, onClose }: { model: GuideModel | null; onClose: () => void }) {
    return <CreationDialog label={`${MAIN_TITLE} 안내`} width={520} padding={5} onClose={onClose}
        footer={<Button type="button" variant="primary" data-autofocus xstyle={mainStyles.guideStart} onClick={onClose}>시작하기</Button>}>
        <Stack gap={4} xstyle={mainStyles.guide}>
            <Stack gap={1}>
                <Stack as="header" direction="horizontal" align="center" justify="between" gap={2}>
                    <Stack direction="horizontal" align="center" gap={2}><Icon name="canopy" size={20} /><Heading level={1}>{MAIN_TITLE}</Heading></Stack>
                    <Button type="button" variant="secondary" appearance="icon" aria-label="닫기" onClick={onClose}><Icon name="close" /></Button>
                </Stack>
                <Text as="p" display="block">한곳에서 말하면 알맞은 프로젝트에 일을 맡기고, 답을 모아 주는 대화예요.</Text>
            </Stack>
            <Stack gap={2} role="img" aria-label="한 번 말한 일을 두 프로젝트에 나눠 맡기는 예" xstyle={mainStyles.example}>
                <Text type="inherit" xstyle={mainStyles.exampleWords}>결제 오류 고치고, 알림은 묶어서 보내 줘</Text>
                {EXAMPLE.map((job) => <Stack key={job.id} direction="horizontal" align="center" gap={2} xstyle={mainStyles.exampleJob}>
                    <ProjectIcon size={16} project={{ id: job.id, name: job.name, icon: null }} />
                    <Text type="inherit" weight="bold" xstyle={mainStyles.project}>{job.name}</Text>
                    <Text type="inherit" color="secondary" maxLines={1} xstyle={mainStyles.title}>{job.title}</Text>
                    <Text type="inherit" xstyle={[mainStyles.state, mainStyles.running]}>진행 중</Text>
                </Stack>)}
            </Stack>
            <Stack as="ul" gap={3} xstyle={mainStyles.points}>
                {POINTS.map(([title, detail]) => <Stack key={title} as="li" direction="horizontal" gap={2}>
                    <Stack as="span" gap={0} xstyle={mainStyles.pointIcon}><Icon name="check" size={16} /></Stack>
                    <Stack gap={0}><Text weight="semibold">{title}</Text><Text type="supporting">{detail}</Text></Stack>
                </Stack>)}
            </Stack>
            {model && <Divider />}
            {model && <Stack gap={1} data-testid="guide-model">
                <Stack direction="horizontal" align="center" wrap="wrap" gap={2}>
                    <Stack gap={0} xstyle={mainStyles.guideText}>
                        <Text weight="semibold">{MAIN_TITLE} 모델</Text>
                        <Text type="supporting">어디에 맡길지만 정해서 가벼운 모델이면 충분해요. 실제 일은 프로젝트에서 쓰던 모델이 해요.</Text>
                    </Stack>
                    <Stack direction="horizontal" align="center" gap={1} xstyle={mainStyles.guideModel}>
                        {model.isRecommended && <Text type="supporting">추천</Text>}
                        {model.control}
                    </Stack>
                </Stack>
                {model.recommended && <Button type="button" appearance="link" xstyle={mainStyles.guideRecommend} onClick={model.onRecommend}>추천값 {model.recommended}로 바꾸기</Button>}
            </Stack>}
        </Stack>
    </CreationDialog>;
}
