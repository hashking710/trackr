/** Fetches JSON and throws a formatted error on a non-2xx response — the
 * "check res.ok, throw with body text" pattern every REST client here needs. */
export async function fetchJson<T>(url: string, init: RequestInit, errorLabel: string): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${errorLabel} failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}
