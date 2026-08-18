/** Caches a client-credentials OAuth token until shortly before it expires. */
export class CachedToken {
  private token: string | null = null;
  private expiresAt = 0;

  constructor(private fetchToken: () => Promise<{ token: string; expiresInSec: number }>) {}

  async get(): Promise<string> {
    const now = Date.now();
    if (this.token && now < this.expiresAt) return this.token;

    const { token, expiresInSec } = await this.fetchToken();
    this.token = token;
    // Refresh a minute early so an in-flight request never gets a token that
    // expires mid-call.
    this.expiresAt = now + Math.max(expiresInSec - 60, 30) * 1000;
    return token;
  }
}
