/**
 * Resolves or rejects with the original promise, but never waits longer than
 * `ms`. Used for destructive actions so a stalled request becomes a visible,
 * retryable error instead of an indefinite spinner.
 */
export async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
