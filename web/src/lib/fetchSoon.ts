/** `fetch` that gives up when no answer has begun after `patience`
 * milliseconds. The download itself may take longer: a phone can be slow. */
export async function fetchSoon(address: string, patience: number): Promise<Response> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(new Error("The site takes too long to answer.")), patience);
  try {
    return await fetch(address, { signal: stop.signal });
  } finally {
    clearTimeout(timer);
  }
}
