const RETRY_DELAY_MS = 300;

/**
 * Runs `task`, and once more after a short pause if it fails. The second
 * failure is thrown. `task` must be safe to repeat.
 *
 * supabase-js already retries reads on a dropped connection, so what reaches us
 * is mostly a request the API refused. The pause gives a momentary refusal,
 * such as one just after sign-in, time to clear.
 */
export async function retryOnce<T>(
  task: () => Promise<T>,
  onRetry: (error: unknown) => void,
): Promise<T> {
  try {
    return await task();
  } catch (error) {
    onRetry(error);
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return task();
  }
}
