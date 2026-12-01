import { beforeEach, describe, expect, it, vi } from "vitest";
import { FaultController } from "../../src/failure-lab/fault.controller";
import type { ToxiproxyClient } from "../../src/failure-lab/toxiproxy.client";

describe("FaultController", () => {
 const getProxy = vi.fn();
const listToxics = vi.fn();
const addToxic = vi.fn();
const removeToxic = vi.fn();

 const client = {
  getProxy,
  listToxics,
  addToxic,
  removeToxic,
} as unknown as Pick<
  ToxiproxyClient,
  "getProxy" | "listToxics" | "addToxic" | "removeToxic"
>;

  let controller: FaultController;

  beforeEach(() => {
    vi.clearAllMocks();

    getProxy.mockResolvedValue({
      name: "ledgerlab-postgres",
      listen: "0.0.0.0:15433",
      upstream: "postgres:5432",
      enabled: true,
    });

    addToxic.mockImplementation(
      async (_proxyName, toxic) => toxic,
    );

    removeToxic.mockResolvedValue(undefined);

    listToxics.mockResolvedValue([]);

    controller = new FaultController({
      client,
      enabled: true,
    });
  });

  it("injects and tracks a latency fault", async () => {
    const fault = await controller.injectLatency(
      "ledgerlab-postgres",
      "downstream",
      2000,
      100,
    );

    expect(fault.type).toBe("latency");
    expect(fault.latencyMs).toBe(2000);
    expect(fault.jitterMs).toBe(100);
    expect(controller.getActiveFaults()).toEqual([fault]);

    expect(addToxic).toHaveBeenCalledWith(
      "ledgerlab-postgres",
      expect.objectContaining({
        type: "latency",
        stream: "downstream",
        toxicity: 1,
        attributes: {
          latency: 2000,
          jitter: 100,
        },
      }),
    );
  });

  it("blocks fault injection when Failure Lab is disabled", async () => {
    const disabledController = new FaultController({
      client,
      enabled: false,
    });

    await expect(
      disabledController.injectLatency(
        "ledgerlab-postgres",
        "downstream",
        1000,
      ),
    ).rejects.toThrow("Failure Lab is disabled");

    expect(getProxy).not.toHaveBeenCalled();
    expect(addToxic).not.toHaveBeenCalled();
  });

  it("rejects proxies outside the Failure Lab allowlist", async () => {
    await expect(
      controller.injectLatency(
        "production-postgres" as never,
        "downstream",
        1000,
      ),
    ).rejects.toThrow("Proxy is not allowed");

    expect(getProxy).not.toHaveBeenCalled();
    expect(addToxic).not.toHaveBeenCalled();
  });

  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid latency: %s",
    async (latency) => {
      await expect(
        controller.injectLatency(
          "ledgerlab-postgres",
          "downstream",
          latency,
        ),
      ).rejects.toThrow("latencyMs");

      expect(addToxic).not.toHaveBeenCalled();
    },
  );

  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid jitter: %s",
    async (jitter) => {
      await expect(
        controller.injectLatency(
          "ledgerlab-postgres",
          "downstream",
          1000,
          jitter,
        ),
      ).rejects.toThrow("jitterMs");

      expect(addToxic).not.toHaveBeenCalled();
    },
  );

  it("rejects an invalid stream", async () => {
    await expect(
      controller.injectLatency(
        "ledgerlab-postgres",
        "invalid" as never,
        1000,
      ),
    ).rejects.toThrow("Invalid toxic stream");

    expect(addToxic).not.toHaveBeenCalled();
  });

  it("does not inject a fault into a disabled proxy", async () => {
    getProxy.mockResolvedValue({
      name: "ledgerlab-postgres",
      listen: "0.0.0.0:15433",
      upstream: "postgres:5432",
      enabled: false,
    });

    await expect(
      controller.injectLatency(
        "ledgerlab-postgres",
        "downstream",
        1000,
      ),
    ).rejects.toThrow("disabled proxy");

    expect(addToxic).not.toHaveBeenCalled();
  });

  it("removes an owned fault", async () => {
    const fault = await controller.injectLatency(
      "ledgerlab-postgres",
      "downstream",
      1000,
    );

    await controller.removeFault(fault.id);

    expect(removeToxic).toHaveBeenCalledWith(
      "ledgerlab-postgres",
      fault.toxicName,
    );

    expect(controller.getActiveFaults()).toEqual([]);
  });

  it("does not remove a fault it does not own", async () => {
    await expect(
      controller.removeFault("unknown-fault"),
    ).rejects.toThrow("not owned");

    expect(removeToxic).not.toHaveBeenCalled();
  });

  it("cleans up all active faults", async () => {
    await controller.injectLatency(
      "ledgerlab-postgres",
      "downstream",
      1000,
    );

    await controller.injectLatency(
      "ledgerlab-kafka",
      "upstream",
      2000,
    );

    await controller.cleanup();

    expect(removeToxic).toHaveBeenCalledTimes(2);
    expect(controller.getActiveFaults()).toEqual([]);
  });

  it("continues cleanup when one fault removal fails", async () => {
    const firstFault = await controller.injectLatency(
      "ledgerlab-postgres",
      "downstream",
      1000,
    );

    const secondFault = await controller.injectLatency(
      "ledgerlab-kafka",
      "upstream",
      2000,
    );

    removeToxic.mockImplementation(
      async (_proxyName, toxicName) => {
        if (toxicName === firstFault.toxicName) {
          throw new Error("simulated removal failure");
        }
      },
    );

    await expect(controller.cleanup()).rejects.toThrow(
      "Nemesis cleanup failed",
    );

    expect(removeToxic).toHaveBeenCalledTimes(2);

    expect(
      controller.getActiveFaults().map((fault) => fault.id),
    ).toEqual([firstFault.id]);

    expect(
      controller.getActiveFaults().map((fault) => fault.id),
    ).not.toContain(secondFault.id);
  });

    it("removes orphaned Nemesis faults from Toxiproxy", async () => {
    listToxics.mockImplementation(async (proxyName) => {
  if (proxyName === "ledgerlab-postgres") {
    return [
      {
        name: "ledgerlab-nemesis-old-process-123",
        type: "latency",
        stream: "downstream",
        toxicity: 1,
        attributes: {
          latency: 1000,
          jitter: 0,
        },
      },
    ];
  }

  return [];
});

    const recovered = await controller.recoverOrphanedFaults();

    expect(recovered).toEqual([
      "ledgerlab-nemesis-old-process-123",
    ]);

    expect(listToxics).toHaveBeenCalledTimes(2);

    expect(removeToxic).toHaveBeenCalledWith(
      "ledgerlab-postgres",
      "ledgerlab-nemesis-old-process-123",
    );
  });

  it("preserves faults owned by the current controller", async () => {
    const ownedFault = await controller.injectLatency(
      "ledgerlab-postgres",
      "downstream",
      1000,
    );

    listToxics.mockResolvedValue([
      {
        name: ownedFault.toxicName,
        type: "latency",
        stream: "downstream",
        toxicity: 1,
        attributes: {
          latency: 1000,
          jitter: 0,
        },
      },
    ]);

    const recovered = await controller.recoverOrphanedFaults();

    expect(recovered).toEqual([]);
    expect(removeToxic).not.toHaveBeenCalled();
    expect(controller.getActiveFaults()).toEqual([ownedFault]);
  });

  it("preserves unrelated Toxiproxy faults", async () => {
    listToxics.mockResolvedValue([
      {
        name: "manual-maintenance-latency",
        type: "latency",
        stream: "downstream",
        toxicity: 1,
        attributes: {
          latency: 500,
          jitter: 0,
        },
      },
    ]);

    const recovered = await controller.recoverOrphanedFaults();

    expect(recovered).toEqual([]);
    expect(removeToxic).not.toHaveBeenCalled();
  });

    it("injects and tracks a PostgreSQL connection reset fault", async () => {
    const fault = await controller.injectResetPeer(
      "ledgerlab-postgres",
      "upstream",
    );

    expect(fault.type).toBe("reset_peer");
    expect(fault.stream).toBe("upstream");
    expect(controller.getActiveFaults()).toContainEqual(fault);

    expect(addToxic).toHaveBeenCalledWith(
      "ledgerlab-postgres",
      expect.objectContaining({
        type: "reset_peer",
        stream: "upstream",
        toxicity: 1,
        attributes: {
          timeout: 0,
        },
      }),
    );
  });

  it("rejects an invalid reset timeout", async () => {
    await expect(
      controller.injectResetPeer(
        "ledgerlab-postgres",
        "upstream",
        -1,
      ),
    ).rejects.toThrow("timeoutMs");

    expect(addToxic).not.toHaveBeenCalled();
  });

  it("removes a reset_peer fault during cleanup", async () => {
    const fault = await controller.injectResetPeer(
      "ledgerlab-postgres",
      "upstream",
    );

    await controller.cleanup();

    expect(removeToxic).toHaveBeenCalledWith(
      "ledgerlab-postgres",
      fault.toxicName,
    );

    expect(controller.getActiveFaults()).toEqual([]);
  });
});
