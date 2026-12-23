import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DefaultRuntimeCapabilityRegistry,
  WorkspaceFilesRuntimeCapability,
  type IAgentMiddlewareContext,
  type PluginContext,
} from "@xpert-ai/plugin-sdk";
import { MeetingsBackend } from "../src/backend.js";
import { configSchema, type Config } from "../src/config.js";
import { MeetingDocuments } from "../src/documents.js";
import { MeetingsMiddleware } from "../src/middleware.js";

test("concurrent search tools use their own Agent files and never borrow View or worker access", async () => {
  const unexpected = () => assert.fail("unexpected fallback");
  const backend = new MeetingsBackend(
    { config: configSchema.parse({}), resolve: unexpected } as unknown as PluginContext<Config>,
    new MeetingDocuments(unexpected)
  );
  const middleware = new MeetingsMiddleware(backend);
  const reads: string[] = [];
  function search(userId: string, granted = true) {
    const capabilities = new DefaultRuntimeCapabilityRegistry();
    if (granted) {
      capabilities.register(WorkspaceFilesRuntimeCapability.id, {
        scope: { catalog: "xperts" },
        appData: () => ({
          async list(path: string) {
            assert.equal(path, "records");
            await Promise.resolve();
            reads.push(userId);
            return [];
          },
        }),
      });
    }
    const { tools } = middleware.createMiddleware({}, {
      tenantId: "tenant", organizationId: "org", userId, xpertId: "assistant-" + userId,
      runtime: { capabilities },
    } as IAgentMiddlewareContext);
    return tools!.find((tool) => tool.name === "meetings_search")!;
  }
  const a = search("alice"), b = search("bob");
  await Promise.all([a.invoke({}), b.invoke({})]);
  assert.deepEqual([...new Set(reads)].sort(), ["alice", "bob"]);
  await assert.rejects(search("denied", false).invoke({}), { code: "workspace_storage_unavailable" });
});
