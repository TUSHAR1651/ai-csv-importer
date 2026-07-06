/**
 * Map `items` through `fn` with at most `limit` promises in flight.
 * Results keep input order. Aborting the signal stops new work from being
 * scheduled and rejects once in-flight items settle.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  if (limit < 1) throw new Error(`concurrency limit must be >= 1, got ${limit}`);

  const results = new Array<R>(items.length);
  let next = 0;
  let failure: unknown;

  async function worker(): Promise<void> {
    while (true) {
      if (failure !== undefined || signal?.aborted) return;
      const index = next++;
      if (index >= items.length) return;
      try {
        results[index] = await fn(items[index] as T, index);
      } catch (error) {
        failure = failure ?? error;
        return;
      }
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);

  if (failure !== undefined) throw failure;
  signal?.throwIfAborted();
  return results;
}
