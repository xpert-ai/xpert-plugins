import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Decisions } from "../dist/decisions.js";
import {
  ProjectAccessRuntimeCapability,
  ProjectPipelineCommandsRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
} from "@xpert-ai/plugin-sdk";
import { decisionKind } from "../dist/domain.js";

function fixture() {
  const event = {
    userId: randomUUID(),
    tenantId: randomUUID(),
    organizationId: randomUUID(),
    projectId: randomUUID(),
    xpertId: randomUUID(),
    bindingId: randomUUID(),
    bindingRevision: 1,
  };
  event.sourceBindingRef = event.projectId;
  const attention = {
    id: randomUUID(),
    kind: "human",
    state: "open",
    generation: 1,
    inputDigest: "snapshot",
    revision: 2,
    outcomes: ["approve", "stop"],
    inputEvidence: [],
  };
  const row = {
    id: randomUUID(),
    caseId: randomUUID(),
    attention: attention.id,
    userId: event.userId,
    version: 2,
    generation: 1,
    inputDigest: "snapshot",
  };
  const decision = {
    requestId: row.id,
    requestVersion: 2,
    sourceRevision: "2",
    choice: "approve",
  };
  const notices = {
    async findOneBy(where) {
      return where.userId === event.userId && where.id === row.id ? row : null;
    },
    async update(where, value) {
      Object.assign(row, value);
      return { affected: 1 };
    },
  };
  const source = new Decisions({
    get: async () => ({
      requester: event.userId,
      coordinator: event.xpertId,
      instance: randomUUID(),
      brief: "版本接口",
    }),
    db: { getRepository: () => notices },
    caps: {
      require(cap) {
        if (cap === ProjectAccessRuntimeCapability)
          return {
            assertManage: async () => ({
              applicationBindings: {
                coordinatorId: event.xpertId,
                roles: { developer: randomUUID(), reviewer: randomUUID() },
              },
            }),
          };
        if (cap === ProjectPipelinesRuntimeCapability)
          return { graph: async () => ({ attentions: [attention] }) };
        if (cap === ProjectPipelineCommandsRuntimeCapability)
          return {
            decide: async (_, input) => {
              assert.equal(input.expectedRevision, attention.revision);
              assert.equal(input.inputDigest, attention.inputDigest);
              assert.equal(attention.state, "open");
              attention.state = "resolved";
              return { decisionId: randomUUID() };
            },
          };
        throw Error("unexpected capability");
      },
    },
  });
  return { event, attention, row, decision, outputs: source.outputs };
}
test("a current human gate offers the native outcomes and resumes once under duplicate delivery", async () => {
  const { event, attention, row, decision, outputs } = fixture();
  const card = await outputs.resolveForRecipient(event, {
    kind: decisionKind,
    key: row.id,
    recipientId: event.userId,
    revision: "2",
  });
  assert.equal(card.status, "visible");
  assert.deepEqual(
    card.decision.choices.map((x) => x.key),
    ["approve", "stop"],
  );
  assert.equal(
    (await outputs.submitDecision(event, decision)).status,
    "recorded",
  );
  assert.equal(attention.state, "resolved");
  assert.equal(
    (await outputs.submitDecision(event, decision)).status,
    "already_recorded",
  );
  assert.equal(
    (await outputs.submitDecision(event, { ...decision, choice: "stop" }))
      .status,
    "conflicting_choice",
  );
});
test("a different recipient or expired decision cannot advance the run", async () => {
  const { event, decision, outputs, attention } = fixture();
  assert.equal(
    (await outputs.submitDecision({ ...event, userId: randomUUID() }, decision))
      .status,
    "forbidden",
  );
  assert.equal(
    (await outputs.submitDecision(event, { ...decision, requestVersion: 1 }))
      .status,
    "stale",
  );
  attention.state = "superseded";
  assert.equal((await outputs.submitDecision(event, decision)).status, "stale");
});
test("both review-limit card choices resume the same attention exactly once", async () => {
  for (const choice of ["rescope", "stop"]) {
    const { event, row, decision, outputs, attention } = fixture();
    attention.outcomes = ["rescope", "stop"];
    const ref = { kind: decisionKind, key: row.id, revision: String(row.version), recipientId: event.userId };
    const card = await outputs.resolveForRecipient(event, ref);
    assert.deepEqual(card.decision.choices.map((c) => c.key), attention.outcomes);
    assert.deepEqual(card.decision.choices.map((c) => c.label.zh_Hans), ["退回重拟需求", "结束本次交付"]);
    const click = { ...decision, choice };
    assert.equal((await outputs.submitDecision(event, click)).status, "recorded");
    assert.equal(attention.state, "resolved");
    assert.equal((await outputs.submitDecision(event, click)).status, "already_recorded");
  }
});
