/** The first paint of a pre-rendered page the app takes over; see ssrShell.mjs. */
export type ShellKind = "skill" | "category";

export const SHELL_CLASS: string;
export const THEME_SCRIPT: string;
export const SHELL_CLOSE: string;
export function shellOpen(kind: ShellKind): string;
export function isSsrShell(html: unknown): html is string;
