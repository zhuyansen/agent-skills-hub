/** Numbers repeated tab labels ("Claude Code 1/2"); see installLabels.mjs. */
export function distinctLabels<T extends { label: string }>(options: T[]): T[];
/** distinctLabels, with each option's label before numbering kept as `method`. */
export function withMethod<T extends { label: string }>(options: T[]): (T & { method: string })[];
