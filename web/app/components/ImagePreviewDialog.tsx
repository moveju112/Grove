import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Stack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import * as stylex from "@stylexjs/stylex";
import { Button } from "../design/Button";
import { isNarrow, subscribeNarrow } from "../state/device";
import type { Attachment } from "../state/sendRecovery";
import { attachmentStyles as styles } from "./attachments.stylex";
import { CreationDialog } from "./create/CreationDialog";
import { Icon } from "./icons";
import { useImageZoom } from "./imageZoom";

export type PreviewSource = { url: string | null; original?: boolean; error: string | null; retry?: () => void };
type Gallery = { images: Attachment[]; sources: Record<string, PreviewSource>; index: number; select: (id: string) => void };

export function ImagePreviewDialog({ name, source, onClose, onDownload, gallery }: {
    name: string; source?: PreviewSource; onClose: () => void; onDownload?: () => void; gallery?: Gallery;
}) {
    const activeThumb = useRef<HTMLButtonElement>(null);
    const stage = useRef<HTMLDivElement>(null);
    const image = useRef<HTMLImageElement>(null);
    const zoom = useImageZoom(stage, image, gallery?.images[gallery.index]?.id ?? name);
    // 넓은 화면은 가운데 창으로 열고 사용자가 고를 때만 전체 화면으로 바꾼다. 좁은 화면은 창이 화면과 거의 같아 항상 전체 화면이다.
    const narrow = useSyncExternalStore(subscribeNarrow, isNarrow, () => false);
    const [expanded, setExpanded] = useState(false);
    const fullscreen = narrow || expanded;
    useEffect(() => {
        activeThumb.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [gallery?.index]);
    const move = (delta: number) => {
        if (!gallery) return;
        const { images, index, select } = gallery;
        select(images[(index + delta + images.length) % images.length]!.id);
    };
    return <CreationDialog label={`${name} 미리보기`} fullscreen={fullscreen} fill width={960}
        xstyle={fullscreen ? undefined : styles.previewWindow} onClose={onClose}>
        <Stack gap={2} xstyle={styles.viewer} onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            // 확대 버튼을 두지 않으므로 키보드에는 +·-·0을 제공한다.
            const factor = event.key === "+" || event.key === "=" ? 1.5 : event.key === "-" ? 1 / 1.5 : 0;
            if (factor || event.key === "0") {
                event.preventDefault();
                if (factor) zoom.step(factor);
                else zoom.reset();
                return;
            }
            if (!gallery || event.shiftKey) return;
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            event.stopPropagation();
            move(event.key === "ArrowLeft" ? -1 : 1);
        }}>
            <Stack direction="horizontal" justify="end" align="center" gap={1}>
                {gallery && <Text role="status" type="supporting" color="secondary" xstyle={styles.counter}>{gallery.index + 1} / {gallery.images.length}</Text>}
                {onDownload && <Button type="button" variant="secondary" density="compact" onClick={onDownload}>원문 다운로드</Button>}
                {!narrow && <Button type="button" appearance="icon" aria-label="전체 화면" title="전체 화면" aria-pressed={expanded}
                    onClick={() => setExpanded(!expanded)}><Icon name={expanded ? "minimize" : "maximize"} /></Button>}
                <Button type="button" appearance="icon" aria-label="미리보기 닫기" onClick={onClose}><Icon name="close" /></Button>
            </Stack>
            {/* 사진을 누른 뒤에도 키보드 조작이 이 대화상자 안에 남도록 영역이 초점을 받는다. */}
            <Stack ref={stage} tabIndex={-1} align="center" justify="center" xstyle={styles.stage}>
                {source?.url && !source.error
                    ? <img ref={image} {...stylex.props(styles.zoomImage)} src={source.url} alt={name} draggable={false} onLoad={zoom.refresh} />
                    : source?.error ? <><Text color="error" role="alert">{source.error}</Text>
                        {source.retry && <Button type="button" onClick={source.retry}>다시 불러오기</Button>}</>
                        : <Text role="status">이미지를 불러오는 중…</Text>}
                {gallery && <>
                    <Button type="button" appearance="icon" width={44} aria-label="이전 사진" xstyle={[styles.arrow, styles.left]}
                        onClick={() => move(-1)}><Icon name="chevronLeft" size={20} /></Button>
                    <Button type="button" appearance="icon" width={44} aria-label="다음 사진" xstyle={[styles.arrow, styles.right]}
                        onClick={() => move(1)}><Icon name="chevronRight" size={20} /></Button>
                </>}
            </Stack>
            {gallery && <Stack direction="horizontal" gap={2} role="group" aria-label="사진 선택" data-swipe-blocked xstyle={[styles.strip, styles.filmstrip]}>
                {gallery.images.map((image, i) => {
                    const thumbnail = gallery.sources[image.id];
                    const active = i === gallery.index;
                    return <Button key={image.id} ref={active ? activeThumb : undefined} type="button" variant="secondary" width={56}
                        aria-label={`${i + 1}번째 사진, ${image.name}`} aria-current={active || undefined}
                        xstyle={[styles.galleryThumb, active && styles.current]} onClick={() => gallery.select(image.id)}>
                        {thumbnail?.url && !thumbnail.error ? <img {...stylex.props(styles.thumbImage)} src={thumbnail.url} alt="" />
                            : <Icon name="file" />}
                    </Button>;
                })}
            </Stack>}
        </Stack>
    </CreationDialog>;
}
