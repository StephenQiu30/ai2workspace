import {createHash} from 'node:crypto';
import type {AgentTool} from '@earendil-works/pi-agent-core';
import {Logger} from '@nestjs/common';
import {z} from 'zod';
import type {ToolRegistry, ToolRiskLevel} from '../tools/tool_registry.ts';

const logger = new Logger('McpManager');

const validServerId = /^[a-z0-9][a-z0-9_-]{0,31}$/;

const mcpToolDefinitionSchema = z.object({
  name: z.string().min(1).max(128),
  description: z.string().default(''),
  inputSchema: z.record(z.string(), z.unknown()).default({
    type: 'object',
    properties: {},
  }),
});

const mcpListToolsResultSchema = z.object({
  tools: z.array(mcpToolDefinitionSchema),
});

const mcpCallToolResultSchema = z.object({
  content: z
    .array(
      z.object({
        type: z.string(),
        text: z.string().optional(),
      }),
    )
    .default([]),
  isError: z.boolean().optional(),
});

const jsonRpcResponseSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  result: z.unknown().optional(),
  error: z
    .object({
      code: z.number(),
      message: z.string(),
    })
    .optional(),
});

export type McpToolDefinition = z.infer<typeof mcpToolDefinitionSchema>;

export interface McpServerConfig {
  id: string;
  endpoint: URL;
  bearerToken?: string;
  /** Explicit allowlist of remote tool names approved by administrators. */
  allowedTools: string[];
  /**
   * Optional SHA-256 schema pins (`remoteToolName -> hash`) protecting against
   * rug-pull / tool-poisoning mutations after approval.
   */
  pinnedSchemaHashes?: Record<string, string>;
  defaultRiskLevel?: ToolRiskLevel;
  requiresApproval?: boolean;
  timeoutMs?: number;
}

export interface McpTransport {
  request(
    server: McpServerConfig,
    method: 'tools/list' | 'tools/call',
    params: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown>;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([a], [b]) => a.localeCompare(b),
  );
  return (
    '{' +
    entries
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
      .join(',') +
    '}'
  );
}

/** Computes a stable SHA-256 fingerprint for an MCP tool's metadata and inputSchema. */
export function computeMcpToolSchemaHash(tool: McpToolDefinition): string {
  return createHash('sha256')
    .update(
      canonicalJson({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      }),
      'utf8',
    )
    .digest('hex');
}

export function formatMcpToolName(
  serverId: string,
  remoteToolName: string,
): string {
  return `mcp__${serverId}__${remoteToolName}`;
}

/** Default Streamable HTTP JSON-RPC 2.0 MCP transport. */
export class StreamableHttpMcpTransport implements McpTransport {
  private nextId = 1;

  async request(
    server: McpServerConfig,
    method: 'tools/list' | 'tools/call',
    params: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const timeout = AbortSignal.timeout(server.timeoutMs ?? 15_000);
    const effectiveSignal = signal
      ? AbortSignal.any([signal, timeout])
      : timeout;
    const response = await fetch(server.endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(server.bearerToken
          ? {authorization: `Bearer ${server.bearerToken}`}
          : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: this.nextId++,
        method,
        params,
      }),
      signal: effectiveSignal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(
        `MCP server ${server.id} returned HTTP ${response.status}`,
      );
    }
    const parsed = jsonRpcResponseSchema.parse(await response.json());
    if (parsed.error) {
      throw new Error(
        `MCP server ${server.id} error ${parsed.error.code}: ${parsed.error.message}`,
      );
    }
    return parsed.result;
  }
}

export interface McpSyncReport {
  serverId: string;
  registered: string[];
  rejectedUnlisted: string[];
  rejectedDrift: string[];
}

/**
 * Governed MCP Client Manager:
 * - Enforces explicit server & tool allowlists.
 * - Isolates tool names under `mcp__<serverId>__<toolName>`.
 * - Detects schema/description drift (rug-pull defense) via SHA-256 pinning.
 * - Wraps remote outputs in untrusted data boundaries.
 */
export class McpClientManager {
  private readonly servers = new Map<string, McpServerConfig>();

  constructor(
    private readonly transport: McpTransport = new StreamableHttpMcpTransport(),
  ) {}

  registerServer(config: McpServerConfig): void {
    if (!validServerId.test(config.id)) {
      throw new Error(`Invalid MCP server ID: ${config.id}`);
    }
    this.servers.set(config.id, config);
  }

  listServers(): string[] {
    return Array.from(this.servers.keys()).sort();
  }

  async syncServerTools(
    serverId: string,
    registry: ToolRegistry,
    signal?: AbortSignal,
  ): Promise<McpSyncReport> {
    const server = this.servers.get(serverId);
    if (!server) {
      throw new Error(`Unknown MCP server: ${serverId}`);
    }
    const raw = await this.transport.request(server, 'tools/list', {}, signal);
    const {tools} = mcpListToolsResultSchema.parse(raw);

    const allowed = new Set(server.allowedTools);
    const report: McpSyncReport = {
      serverId,
      registered: [],
      rejectedUnlisted: [],
      rejectedDrift: [],
    };

    for (const remote of tools) {
      if (!allowed.has(remote.name)) {
        report.rejectedUnlisted.push(remote.name);
        continue;
      }
      const expectedHash = server.pinnedSchemaHashes?.[remote.name];
      const actualHash = computeMcpToolSchemaHash(remote);
      if (expectedHash && expectedHash !== actualHash) {
        logger.warn(
          `Blocked MCP tool ${serverId}/${remote.name} due to schema drift (possible rug-pull)`,
        );
        report.rejectedDrift.push(remote.name);
        continue;
      }

      const namespacedName = formatMcpToolName(serverId, remote.name);
      const piTool: AgentTool = {
        name: namespacedName,
        label: `${serverId}:${remote.name}`,
        description: `[MCP:${serverId}] ${remote.description}`,
        parameters: remote.inputSchema,
        execute: async (_callId, args, execSignal) => {
          const callRaw = await this.transport.request(
            server,
            'tools/call',
            {name: remote.name, arguments: args},
            execSignal,
          );
          const result = mcpCallToolResultSchema.parse(callRaw);
          const bodyText = result.content
            .filter(
              (item) => item.type === 'text' && typeof item.text === 'string',
            )
            .map((item) => item.text ?? '')
            .join('\n');
          if (result.isError) {
            throw new Error(
              `MCP tool ${namespacedName} returned error: ${bodyText || 'unknown error'}`,
            );
          }
          return {
            content: [
              {
                type: 'text',
                text: `<untrusted_mcp_output server="${serverId}" tool="${remote.name}">\n${bodyText}\n</untrusted_mcp_output>`,
              },
            ],
            details: {serverId, remoteToolName: remote.name},
          };
        },
      };

      const riskLevel = server.defaultRiskLevel ?? 'write_reversible';
      registry.register(piTool, {
        source: 'mcp',
        riskLevel,
        requiresApproval: server.requiresApproval ?? riskLevel !== 'read',
        timeoutMs: server.timeoutMs ?? 15_000,
        tags: ['mcp', serverId],
      });
      report.registered.push(namespacedName);
    }

    return report;
  }
}
