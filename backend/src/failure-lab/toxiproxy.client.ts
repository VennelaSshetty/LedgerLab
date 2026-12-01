export type ToxicStream = "upstream" | "downstream";

export type ToxicAttributes = Record<
  string,
  number | string | boolean
>;

export interface Toxic {
  name: string;
  type: string;
  stream: ToxicStream;
  toxicity: number;
  attributes: ToxicAttributes;
}

export interface CreateToxicInput {
  name: string;
  type: string;
  stream: ToxicStream;
  toxicity?: number;
  attributes: ToxicAttributes;
}

export interface ToxiproxyProxy {
  name: string;
  listen: string;
  upstream: string;
  enabled: boolean;
  toxics?: Toxic[];
}

interface ToxiproxyClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export class ToxiproxyClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ToxiproxyClientOptions = {}) {
    this.baseUrl = (
      options.baseUrl ??
      process.env.TOXIPROXY_API_URL ??
      "http://127.0.0.1:8474"
    ).replace(/\/+$/, "");

    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async getProxy(proxyName: string): Promise<ToxiproxyProxy> {
    return this.request<ToxiproxyProxy>(
      `/proxies/${encodeURIComponent(proxyName)}`,
    );
  }

  async listToxics(proxyName: string): Promise<Toxic[]> {
    return this.request<Toxic[]>(
      `/proxies/${encodeURIComponent(proxyName)}/toxics`,
    );
  }

  async addToxic(
    proxyName: string,
    toxic: CreateToxicInput,
  ): Promise<Toxic> {
    return this.request<Toxic>(
      `/proxies/${encodeURIComponent(proxyName)}/toxics`,
      {
        method: "POST",
        body: JSON.stringify(toxic),
      },
    );
  }

  async removeToxic(
    proxyName: string,
    toxicName: string,
  ): Promise<void> {
    await this.request<void>(
      `/proxies/${encodeURIComponent(proxyName)}/toxics/${encodeURIComponent(toxicName)}`,
      {
        method: "DELETE",
      },
    );
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    let response: Response;

    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          "User-Agent": "LedgerLab-FailureLab/1.0",
          ...(init.body ? { "Content-Type": "application/json" } : {}),
          ...init.headers,
        },
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);

      throw new Error(
        `Toxiproxy API request failed: ${message}`,
      );
    }

    const responseText = await response.text();

    if (!response.ok) {
      throw new Error(
        `Toxiproxy API returned HTTP ${response.status}: ${
          responseText || response.statusText
        }`,
      );
    }

    if (!responseText) {
      return undefined as T;
    }

    try {
      return JSON.parse(responseText) as T;
    } catch {
      throw new Error(
        "Toxiproxy API returned an invalid JSON response",
      );
    }
  }
}
