// A lock on one machine resource, such as a simulator, held by one process at
// a time across processes. A lock left by a process that no longer runs is
// taken over; a live one is refused.
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export interface LockOwner {
  pid: number;
  holder: string;
  since: string;
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Takes the lock for `holder` until the returned release is called.
 *
 * @implements req.adapterkit.6e5f2a0f78ba
 */
export async function acquireLock(
  lockDirectory: string,
  holder: string,
  resource: string,
  alive: (pid: number) => boolean = isAlive,
): Promise<() => Promise<void>> {
  const ownerFile = path.join(lockDirectory, "owner.json");
  await mkdir(path.dirname(lockDirectory), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await mkdir(lockDirectory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error;
      }
      const owner = await readFile(ownerFile, "utf8")
        .then((text) => JSON.parse(text) as LockOwner)
        .catch(() => undefined);
      // A lock without its owner yet is being taken right now.
      const fresh = await stat(lockDirectory).then(
        (entry) => Date.now() - entry.mtimeMs < 30_000,
        () => false,
      );
      if (owner === undefined && fresh) {
        throw new Error(`The ${resource} lock ${lockDirectory} is being taken`);
      }
      if (owner !== undefined && alive(owner.pid)) {
        throw new Error(
          `The ${resource} is in use by ${owner.holder} (pid ${String(owner.pid)}, since ${owner.since}); ` +
            "it runs one batch at a time.",
        );
      }
      await rm(lockDirectory, { recursive: true, force: true });
      continue;
    }
    const owner: LockOwner = { pid: process.pid, holder, since: new Date().toISOString() };
    await writeFile(ownerFile, `${JSON.stringify(owner)}\n`);
    return async () => {
      await rm(lockDirectory, { recursive: true, force: true });
    };
  }
  throw new Error(`Could not take the ${resource} lock ${lockDirectory}`);
}
