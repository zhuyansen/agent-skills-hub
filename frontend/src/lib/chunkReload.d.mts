/** Whether to reload for a lazy chunk that is gone; see chunkReload.mjs. */
export const RELOAD_WINDOW_MS: number;
export function shouldReloadForMissingChunk(getStorage: () => Storage | null | undefined, now?: number): boolean;
