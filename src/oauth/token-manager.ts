import axios, { type AxiosInstance } from "axios";
import {
  TokenStore,
  type StoredTokens,
  type WebexTokenResponse,
} from "./token-store.js";

export interface TokenManagerOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Optional override for the Webex token endpoint (used by tests). */
  tokenUrl?: string;
  /**
   * Refresh the access token if it expires within this many seconds.
   * Default: 60s.
   */
  refreshLeewaySeconds?: number;
  /** Optional axios instance for tests / custom transport. */
  http?: AxiosInstance;
}

const DEFAULT_TOKEN_URL = "https://webexapis.com/v1/access_token";

/**
 * Coordinates loading, refreshing, and persisting Webex OAuth tokens.
 *
 * Security notes:
 *  - Token values are NEVER logged. Only structural hints (lengths, expiry
 *    deltas) appear in any debug output.
 *  - Refresh tokens are rotated: every refresh persists the newest pair.
 *  - Concurrent calls share a single in-flight refresh promise so we don't
 *    burn a refresh round-trip per request.
 */
export class TokenManager {
  private readonly store: TokenStore;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly redirectUri: string;
  private readonly tokenUrl: string;
  private readonly leewayMs: number;
  private readonly http: AxiosInstance;
  private refreshing: Promise<StoredTokens> | null = null;
  private cached: StoredTokens | null = null;

  constructor(store: TokenStore, opts: TokenManagerOptions) {
    if (!opts.clientId || !opts.clientSecret || !opts.redirectUri) {
      throw new Error(
        "TokenManager requires clientId, clientSecret, and redirectUri."
      );
    }
    this.store = store;
    this.clientId = opts.clientId;
    this.clientSecret = opts.clientSecret;
    this.redirectUri = opts.redirectUri;
    this.tokenUrl = opts.tokenUrl ?? DEFAULT_TOKEN_URL;
    this.leewayMs = (opts.refreshLeewaySeconds ?? 60) * 1000;
    this.http = opts.http ?? axios.create({ timeout: 15_000 });
  }

  /** Returns the persisted token bundle without refreshing. */
  public async peek(): Promise<StoredTokens | null> {
    if (this.cached) return this.cached;
    this.cached = await this.store.load();
    return this.cached;
  }

  /**
   * Returns true if a token exists AND is still within its access-token
   * validity (minus leeway).
   */
  public async isAuthenticated(): Promise<boolean> {
    const t = await this.peek();
    if (!t) return false;
    return t.expires_at - Date.now() > this.leewayMs;
  }

  /**
   * Returns a non-expired access token, refreshing on demand.
   * Throws a clear, action-oriented error when no token has ever been stored.
   */
  public async getAccessToken(): Promise<string> {
    const tokens = await this.peek();
    if (!tokens) {
      throw new Error(
        "Not authenticated with Webex. Visit /auth/start to begin the OAuth flow."
      );
    }
    if (tokens.expires_at - Date.now() > this.leewayMs) {
      return tokens.access_token;
    }
    const refreshed = await this.refresh();
    return refreshed.access_token;
  }

  /**
   * Forces a refresh using the current refresh_token. Concurrent calls share
   * the same in-flight request.
   */
  public async refresh(): Promise<StoredTokens> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = this.doRefresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  /** Persists the result of an authorization-code exchange (initial login). */
  public async storeFromAuthCodeResponse(
    response: WebexTokenResponse
  ): Promise<StoredTokens> {
    const saved = await this.store.save(response);
    this.cached = saved;
    return saved;
  }

  /**
   * Exchanges an authorization code for tokens. Caller is responsible for
   * having validated the OAuth `state` parameter prior to calling.
   */
  public async exchangeAuthorizationCode(code: string): Promise<StoredTokens> {
    if (!code || typeof code !== "string") {
      throw new Error("Authorization code is required.");
    }
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: this.clientId,
      client_secret: this.clientSecret,
      code,
      redirect_uri: this.redirectUri,
    });
    const response = await this.postTokenEndpoint(body);
    return this.storeFromAuthCodeResponse(response);
  }

  private async doRefresh(): Promise<StoredTokens> {
    const tokens = await this.peek();
    if (!tokens) {
      throw new Error(
        "Cannot refresh: no token on file. Visit /auth/start to authenticate."
      );
    }
    if (tokens.refresh_token_expires_at <= Date.now()) {
      throw new Error(
        "Refresh token has expired. Visit /auth/start to re-authenticate."
      );
    }

    const body = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: this.clientId,
      client_secret: this.clientSecret,
      refresh_token: tokens.refresh_token,
    });

    const response = await this.postTokenEndpoint(body);
    const saved = await this.store.save(response);
    this.cached = saved;
    return saved;
  }

  private async postTokenEndpoint(
    body: URLSearchParams
  ): Promise<WebexTokenResponse> {
    try {
      const res = await this.http.post<WebexTokenResponse>(
        this.tokenUrl,
        body.toString(),
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          // Critical: prevent axios from following redirects with secrets in
          // the body to a host other than the configured token endpoint.
          maxRedirects: 0,
        }
      );
      const data = res.data;
      if (!data?.access_token || !data?.refresh_token) {
        throw new Error(
          "Webex token response missing access_token or refresh_token."
        );
      }
      return data;
    } catch (err: any) {
      // Strip secrets from any error surface; we want the status and the
      // human description, NOT the request body.
      const status = err?.response?.status;
      const description =
        err?.response?.data?.error_description ||
        err?.response?.data?.error ||
        err?.message ||
        "unknown error";
      throw new Error(
        `Webex token endpoint request failed${
          status ? ` (HTTP ${status})` : ""
        }: ${description}`
      );
    }
  }
}
