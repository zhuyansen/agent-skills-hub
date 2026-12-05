// Imported first by main.tsx, so it runs before any other module reads storage.
import { installStorageFallback } from "./safeStorage.mjs";

installStorageFallback();
