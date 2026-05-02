import { promises as fs } from "fs";
import { dirname, resolve } from "path";

/**
 * On-disk shape of the persisted Webex OAuth token bundle.
 *
 * Notes:
 *  - Webex returns `expires_in` and `refresh_token_expires_in` in seconds.
 *    We persist absolute epoch-millisecond timestamps so the consumer never
 *    has to remember when the file was last written.
 *  - `scope` and `token_type` are kept verbatim for debuggability.
 */
export interface StoredTokens {
  access_token: string;
  refresh_token: string;
  token_type: string;
  scope?: string;
  expires_at: number;
  refresh_token_expires_at: number;
  obtained_at: number;
}

/** Type returned from POST /v1/access_token (both grants). */
export interface WebexTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  refresh_token_expires_in: number;
  token_type: string;
  scope?: string;
}

export class TokenStore {
  private readonly path: string;

  constructor(path: string) {
    this.path = resolve(path);
  }

  /** Returns the absolute path the store reads/writes. */
  public getPath(): string {
    return this.path;
  }

  /** Returns null if no token file exists yet. Throws on unreadable files. */
  public async load(): Promise<StoredTokens | null> {
    try {
      const raw = await fs.readFile(this.path, "utf8");
      const parsed = JSON.parse(raw) as Partial<StoredTokens>;
      if (
        !parsed.access_token ||
        !parsed.refresh_token ||
        typeof parsed.expires_at !== "number" ||
        typeof parsed.refresh_token_expires_at !== "number"
      ) {
        throw new Error(
          "Stored token file is missing required fields. Re-run /auth/start."
        );
      }
      return parsed as StoredTokens;
    } catch (err: any) {
      if (err && err.code === "ENOENT") return null;
      throw err;
    }
  }

  /**
   * Persists a fresh Webex token response, computing absolute expiry timestamps.
   * Always replaces the entire file (refresh tokens are rotated).
   */
  public async save(token: WebexTokenResponse): Promise<StoredTokens> {
    const now = Date.now();
    const stored: StoredTokens = {
      access_token: token.access_token,
      refresh_token: token.refresh_token,
      token_type: token.token_type,
      scope: token.scope,
      obtained_at: now,
      expires_at: now + token.expires_in * 1000,
      refresh_token_expires_at:
        now + token.refresh_token_expires_in * 1000,
    };
    await fs.mkdir(dirname(this.path), { recursive: true });
    // Restrict to user-only readable when supported by the platform.
    await fs.writeFile(this.path, JSON.stringify(stored, null, 2), {
      mode: 0o600,
    });
    return stored;
  }

  public async clear(): Promise<void> {
    try {
      await fs.unlink(this.path);
    } catch (err: any) {
      if (err && err.code !== "ENOENT") throw err;
    }
  }
}
