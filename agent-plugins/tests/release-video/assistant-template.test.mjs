import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Assistant template connections reference existing nodes after middleware removal", async () => {
  const template = JSON.parse(
    await readFile(
      new URL("../../release-video/templates/release-video-assistant.json", import.meta.url),
      "utf8",
    ),
  );
  const nodes = new Set(template.nodes.map((node) => node.key));
  for (const connection of template.connections) {
    assert.ok(nodes.has(connection.from), `Missing source: ${connection.from}`);
    assert.ok(nodes.has(connection.to), `Missing target: ${connection.to}`);
  }
  const providers = template.nodes
    .filter((node) => node.entity?.type === "middleware")
    .map((node) => node.entity.provider);
  const agent = template.nodes.find((node) => node.type === "agent").entity;
  assert.deepEqual(
    [...agent.options.middlewares.order].sort(),
    template.nodes
      .filter((node) => node.entity?.type === "middleware")
      .map((node) => node.key)
      .sort(),
    "Middleware order must reference each declared middleware exactly once",
  );
  assert.ok(providers.includes("SandboxFile"));
  assert.ok(providers.includes("project-tasks"));
  assert.ok(!providers.some((provider) => /^AgentProject.*Middleware$/.test(provider)));
  const prompt = template.nodes.find((node) => node.type === "agent").entity.prompt;
  assert.match(prompt, /present_files/);
  assert.match(prompt, /before review or acceptance/);
  assert.doesNotMatch(prompt, /accepted final review produces|acceptance automatically.*card/);
  assert.match(prompt, /supplied Project file paths/);
  assert.doesNotMatch(prompt, /context.outputFiles|context file/);
  assert.match(prompt, /project_decide_task/);
  assert.doesNotMatch(prompt, /stage-result|payload\.verdict|payloadSchemaPath|sourceIds/);
  assert.match(prompt, /project_start_pipeline/);
  assert.match(prompt, /context:{requirementsFile:path}/);
  assert.doesNotMatch(prompt, /input\.sha256|input\.materials|frozen requirements|freezes the raw/);
  assert.doesNotMatch(prompt, /context\.requirements\.metadata|context\.rules|starts with YAML|validates the packaged requirements contract/);
  assert.doesNotMatch(prompt, /agent_project_(read|save)_requirements/);
});
