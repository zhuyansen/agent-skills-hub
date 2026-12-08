// Types for repoBrand.mjs, a plain module so the Node page generators can import it too.
export declare function brandedName(repoFullName: string | null | undefined): string | null;
export declare function displayName(repoFullName: string | null | undefined, repoName?: string | null): string;
export declare function listNames(
  entries: Iterable<readonly [string, string]>,
): (repoFullName: string, shownName: string) => string;
