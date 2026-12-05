/** What a history entry had on screen; see entryMemory.mjs. */
export interface EntryMemory<T> {
  get(key: string): T | null;
  set(key: string, value: T): void;
  readonly size: number;
}

export interface ScrollKeeper {
  settle(key: string, page: { returning: boolean; ready: boolean }): number | null;
  record(key: string, current: string, y: number): void;
}

export function createEntryMemory<T>(limit?: number): EntryMemory<T>;
export function entryKeyOf(historyState: unknown): string;
export function createScrollKeeper(memory: EntryMemory<number>): ScrollKeeper;
