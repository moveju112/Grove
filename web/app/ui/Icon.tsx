import * as stylex from "@stylexjs/stylex";
import type { ComponentType, SVGProps } from "react";
import { elementProps } from "./element";

const styles = stylex.create({ icon: { flexShrink: 0 } });
const sizes = stylex.create({
    12: { width: 12, height: 12 },
    16: { width: 16, height: 16 },
    18: { width: 18, height: 18 },
    24: { width: 24, height: 24 },
});
const colors = stylex.create({
    inherit: { color: "inherit" },
    secondary: { color: "var(--color-icon-secondary)" },
    warning: { color: "var(--color-icon-warning)" },
    blue: { color: "var(--color-icon-blue)" },
});

export type IconColor = keyof typeof colors;
export type Glyph = ComponentType<SVGProps<SVGSVGElement>>;
type DrawnProps = { glyph: Glyph; size?: keyof typeof sizes; color?: IconColor; xstyle?: stylex.StyleXStyles; "data-testid"?: string };

export function DrawnIcon({ glyph: Shape, size = 18, color = "inherit", xstyle, ...props }: DrawnProps) {
    return <Shape aria-hidden="true" focusable="false" {...elementProps("icon", { size, color }, stylex.props(styles.icon, colors[color], sizes[size], xstyle))} {...props} />;
}

// 아래 도형은 Lucide(ISC)에서 가져왔다. 여러 부품이 함께 쓴다.
function lucide(...paths: string[]): Glyph {
    return function Shape(props) {
        return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...props}>
            {paths.map((d) => <path key={d} d={d} />)}
        </svg>;
    };
}
const ring = "M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0";
export const signs = {
    info: lucide(ring, "M12 16v-4", "M12 8h.01"),
    success: lucide("M21.801 10A10 10 0 1 1 17 3.335", "m9 11 3 3L22 4"),
    warning: lucide("m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3", "M12 9v4", "M12 17h.01"),
    error: lucide(ring, "m15 9-6 6", "m9 9 6 6"),
    upload: lucide("M12 3v12", "m17 8-5-5-5 5", "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"),
    chevronDown: lucide("m6 9 6 6 6-6"),
    chevronLeft: lucide("m15 18-6-6 6-6"),
    chevronRight: lucide("m9 18 6-6-6-6"),
    check: lucide("M20 6 9 17l-5-5"),
    close: lucide("M18 6 6 18", "m6 6 12 12"),
    externalLink: lucide("M15 3h6v6", "M10 14 21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"),
};
