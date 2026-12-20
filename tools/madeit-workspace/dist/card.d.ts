import { type ProjectResolution } from "./facts.ts";
export type CardProject = Omit<ProjectResolution, "layers" | "display">;
export declare const CARD_LINE_MAX = 2048;
export declare function toCardLine(resolution: ProjectResolution): string;
export declare function fromCardLine(text: string): CardProject | null;
//# sourceMappingURL=card.d.ts.map