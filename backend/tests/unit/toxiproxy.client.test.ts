import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ToxiproxyClient,
  type Toxic,
  type ToxiproxyProxy,
} from "../../src/failure-lab/toxiproxy.client";

describe("ToxiproxyClient", () => {
  const fetchMock = vi.fn<typeof fetch>();

  const client = new ToxiproxyClient({
    baseUrl: "http://127.0.0.1:8474/",
    fetchImpl: fetchMock,
  });

  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("gets proxy information and sends the required User-Agent", async () => {
    const proxy: ToxiproxyProxy = {
      name: "ledgerlab-postgres",
      listen: "0.0.0.0:15433",
      upstream: "postgres:5432",
      enabled: true,
    };

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(proxy), { status: 200 }),
    );

    const result = await client.getProxy("ledgerlab-postgres");

    expect(result).toEqual(proxy);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8474/proxies/ledgerlab-postgres",
      expect.objectContaining({
        headers: expect.objectContaining({
          "User-Agent": "LedgerLab-FailureLab/1.0",
        }),
      }),
    );
  });

  it("lists existing toxics", async () => {
    const toxics: Toxic[] = [
      {
        name: "test-latency",
        type: "latency",
        stream: "downstream",
        toxicity: 1,
        attributes: { latency: 500 },
      },
    ];

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(toxics), { status: 200 }),
    );

    const result = await client.listToxics("ledgerlab-postgres");

    expect(result).toEqual(toxics);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8474/proxies/ledgerlab-postgres/toxics",
      expect.any(Object),
    );
  });

  it("creates a toxic using POST with JSON", async () => {
    const toxic: Toxic = {
      name: "test-latency",
      type: "latency",
      stream: "downstream",
      toxicity: 1,
      attributes: { latency: 500 },
    };

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(toxic), { status: 200 }),
    );

    const result = await client.addToxic(
      "ledgerlab-postgres",
      toxic,
    );

    expect(result).toEqual(toxic);

    const [, request] = fetchMock.mock.calls[0];

    expect(request?.method).toBe("POST");
    expect(request?.headers).toEqual(
      expect.objectContaining({
        "User-Agent": "LedgerLab-FailureLab/1.0",
        "Content-Type": "application/json",
      }),
    );
    expect(request?.body).toBe(JSON.stringify(toxic));
  });

  it("removes a toxic using DELETE", async () => {
    fetchMock.mockResolvedValue(
      new Response(null, { status: 204 }),
    );

    await expect(
      client.removeToxic("ledgerlab-postgres", "test-latency"),
    ).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8474/proxies/ledgerlab-postgres/toxics/test-latency",
      expect.objectContaining({
        method: "DELETE",
      }),
    );
  });

  it("encodes proxy and toxic names in URLs", async () => {
    fetchMock.mockResolvedValue(
      new Response("[]", { status: 200 }),
    );

    await client.listToxics("proxy/name");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8474/proxies/proxy%2Fname/toxics",
      expect.any(Object),
    );
  });

  it("reports HTTP errors returned by Toxiproxy", async () => {
    fetchMock.mockResolvedValue(
      new Response("proxy not found", { status: 404 }),
    );

    await expect(
      client.getProxy("missing-proxy"),
    ).rejects.toThrow(
      "Toxiproxy API returned HTTP 404: proxy not found",
    );
  });

  it("reports network connection errors", async () => {
    fetchMock.mockRejectedValue(
      new Error("connection refused"),
    );

    await expect(
      client.getProxy("ledgerlab-postgres"),
    ).rejects.toThrow(
      "Toxiproxy API request failed: connection refused",
    );
  });

  it("rejects invalid JSON responses", async () => {
    fetchMock.mockResolvedValue(
      new Response("{invalid-json", { status: 200 }),
    );

    await expect(
      client.getProxy("ledgerlab-postgres"),
    ).rejects.toThrow(
      "Toxiproxy API returned an invalid JSON response",
    );
  });
});
