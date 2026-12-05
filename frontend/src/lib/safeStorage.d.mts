/** Browser storage that cannot break the page; see safeStorage.mjs. */
type StorageKind = "localStorage" | "sessionStorage";
type StorageWindow = Partial<Record<StorageKind, Storage>>;

export function createMemoryStorage(): Storage;
export function isMemoryStorage(storage: unknown): boolean;
export function installStorageFallback(win?: StorageWindow): StorageKind[];
export function readStored(key: string, kind?: StorageKind, win?: StorageWindow): string | null;
export function writeStored(key: string, value: string, kind?: StorageKind, win?: StorageWindow): boolean;
export function removeStored(key: string, kind?: StorageKind, win?: StorageWindow): boolean;
