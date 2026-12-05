/** What a history entry had on screen; see entryMemory.mjs. */
export interface EntryMemory<T> {
  get(key: string): T | null;
  set(key: string, value: T): void;
  readonly size: number;
}

export function createEntryMemory<T>(limit?: number): EntryMemory<T>;
