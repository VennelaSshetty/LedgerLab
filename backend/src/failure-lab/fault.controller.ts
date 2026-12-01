import { randomUUID } from "node:crypto";
import {
  ToxiproxyClient,
  type ToxicStream,
} from "./toxiproxy.client";

const ALLOWED_PROXIES = [
  "ledgerlab-postgres",
  "ledgerlab-kafka",
] as const;

export type FailureLabProxy =
  (typeof ALLOWED_PROXIES)[number];

export interface ActiveFault {
  id: string;
  proxyName: FailureLabProxy;
  toxicName: string;
  type: "latency" | "reset_peer";
  stream: ToxicStream;
  latencyMs: number;
  jitterMs: number;
  timeoutMs?: number;
}

interface FaultControllerOptions {
 client?: Pick<
  ToxiproxyClient,
  "getProxy" | "listToxics" | "addToxic" | "removeToxic"
>;
  enabled?: boolean;
}

export class FaultController {
  private readonly client: NonNullable<
    FaultControllerOptions["client"]
  >;

  private readonly enabled: boolean;

  private readonly activeFaults = new Map<string, ActiveFault>();

  constructor(options: FaultControllerOptions = {}) {
    this.client = options.client ?? new ToxiproxyClient();

    this.enabled =
      options.enabled ??
      process.env.FAILURE_LAB_ENABLED === "true";
  }

  async injectLatency(
    proxyName: FailureLabProxy,
    stream: ToxicStream,
    latencyMs: number,
    jitterMs = 0,
  ): Promise<ActiveFault> {
    this.assertEnabled();
    this.assertAllowedProxy(proxyName);
    this.validateLatency(latencyMs, jitterMs);

    if (stream !== "upstream" && stream !== "downstream") {
      throw new Error("Invalid toxic stream");
    }

    const proxy = await this.client.getProxy(proxyName);

    if (!proxy.enabled) {
      throw new Error(
        `Cannot inject a fault into disabled proxy: ${proxyName}`,
      );
    }

    const id = randomUUID();
    const toxicName = `ledgerlab-nemesis-${id}`;

    await this.client.addToxic(proxyName, {
      name: toxicName,
      type: "latency",
      stream,
      toxicity: 1,
      attributes: {
        latency: latencyMs,
        jitter: jitterMs,
      },
    });

    const fault: ActiveFault = {
      id,
      proxyName,
      toxicName,
      type: "latency",
      stream,
      latencyMs,
      jitterMs,
    };

    this.activeFaults.set(id, fault);

    return fault;
  }

    async injectResetPeer(
    proxyName: FailureLabProxy,
    stream: ToxicStream,
    timeoutMs = 0,
  ): Promise<ActiveFault> {
    this.assertEnabled();
    this.assertAllowedProxy(proxyName);

    if (stream !== "upstream" && stream !== "downstream") {
      throw new Error("Invalid toxic stream");
    }

    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0) {
      throw new Error(
        "timeoutMs must be a non-negative safe integer",
      );
    }

    const proxy = await this.client.getProxy(proxyName);

    if (!proxy.enabled) {
      throw new Error(
        `Cannot inject a fault into disabled proxy: ${proxyName}`,
      );
    }

    const id = randomUUID();
    const toxicName = `ledgerlab-nemesis-${id}`;

    await this.client.addToxic(proxyName, {
      name: toxicName,
      type: "reset_peer",
      stream,
      toxicity: 1,
      attributes: {
        timeout: timeoutMs,
      },
    });

    const fault: ActiveFault = {
      id,
      proxyName,
      toxicName,
      type: "reset_peer",
      stream,
      latencyMs: 0,
      jitterMs: 0,
      timeoutMs,
    };

    this.activeFaults.set(id, fault);

    return fault;
  }

  async removeFault(faultId: string): Promise<void> {
    this.assertEnabled();

    const fault = this.activeFaults.get(faultId);

    if (!fault) {
      throw new Error(
        `Fault is not owned by this controller: ${faultId}`,
      );
    }

    await this.client.removeToxic(
      fault.proxyName,
      fault.toxicName,
    );

    this.activeFaults.delete(faultId);
  }

  getActiveFaults(): ActiveFault[] {
    return [...this.activeFaults.values()];
  }

  async recoverOrphanedFaults(): Promise<string[]> {
  this.assertEnabled();

  const recovered: string[] = [];
  const errors: string[] = [];

  for (const proxyName of ALLOWED_PROXIES) {
    try {
      const toxics = await this.client.listToxics(proxyName);

      const orphaned = toxics.filter(
        (toxic) =>
          toxic.name.startsWith("ledgerlab-nemesis-") &&
          ![...this.activeFaults.values()].some(
            (fault) => fault.toxicName === toxic.name,
          ),
      );

      for (const toxic of orphaned) {
        try {
          await this.client.removeToxic(proxyName, toxic.name);
          recovered.push(toxic.name);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);

          errors.push(`${proxyName}/${toxic.name}: ${message}`);
        }
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);

      errors.push(`${proxyName}: ${message}`);
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `Orphaned fault recovery failed:\n${errors.join("\n")}`,
    );
  }

  return recovered;
}

 async cleanup(faultIds?: readonly string[]): Promise<void> {
  this.assertEnabled();

  const faults = faultIds
    ? faultIds
        .map((id) => this.activeFaults.get(id))
        .filter((fault): fault is ActiveFault => fault !== undefined)
    : this.getActiveFaults();

  const errors: string[] = [];

  for (const fault of faults) {
    try {
      await this.removeFault(fault.id);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);

      errors.push(`${fault.toxicName}: ${message}`);
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `Nemesis cleanup failed:\n${errors.join("\n")}`,
    );
  }
}

  private assertEnabled(): void {
    if (!this.enabled) {
      throw new Error(
        "Failure Lab is disabled. Set FAILURE_LAB_ENABLED=true to enable fault injection.",
      );
    }
  }

  private assertAllowedProxy(
    proxyName: string,
  ): asserts proxyName is FailureLabProxy {
    if (
      !ALLOWED_PROXIES.includes(
        proxyName as FailureLabProxy,
      )
    ) {
      throw new Error(
        `Proxy is not allowed in Failure Lab: ${proxyName}`,
      );
    }
  }

  private validateLatency(
    latencyMs: number,
    jitterMs: number,
  ): void {
    if (
      !Number.isSafeInteger(latencyMs) ||
      latencyMs < 0
    ) {
      throw new Error(
        "latencyMs must be a non-negative safe integer",
      );
    }

    if (
      !Number.isSafeInteger(jitterMs) ||
      jitterMs < 0
    ) {
      throw new Error(
        "jitterMs must be a non-negative safe integer",
      );
    }
  }
}
