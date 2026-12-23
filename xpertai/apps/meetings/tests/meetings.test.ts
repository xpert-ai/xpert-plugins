import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "./storage-fixture.js";
import { randomUUID } from "node:crypto";
import { sha256 } from "../src/file-store.js";
import { TestFileStore as FileStore } from "./storage-fixture.js";
import { Meetings } from "../src/meetings.js";
import { MeetingsView } from "../src/view.js";
import { VIEW } from "../src/domain.js";
import { Processing as BaseProcessing } from "../src/processing.js";
import { saveSummary } from "../src/summary-store.js";
import { type Meeting } from "../src/domain.js";
import { wav } from "../src/audio.js";
import { type Scope, type Summary } from "../src/domain.js";

class Processing extends BaseProcessing {
  constructor(
    store: FileStore,
    models: {
      transcribe(scope: Scope, audio: Buffer): Promise<string>;
      summarize(scope: Scope, input: Meeting): Promise<Summary>;
    }
  ) {
    super(store, models, {
      live: async () => {},
      finish: async (scope, input) => {
        await saveSummary(
          store,
          scope,
          input.id,
          input,
          await models.summarize(scope, input)
        );
      },
    });
  }
}
const scope: Scope = {
  tenantId: "tenant",
  organizationId: "org",
  userId: "alice",
  assistantId: "assistant",
};
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "meetings-")),
    store = new FileStore(root),
    queued: string[] = [];
  const service = new Meetings(store, async (_scope, id) => {
    queued.push(id);
  });
  const input = {
    id: randomUUID(),
    sessionId: randomUUID(),
    title: "Product review",
  };
  await service.create(scope, input);
  const pcm = Buffer.alloc(240000);
  for (let i = 0; i < pcm.length / 2; i++)
    pcm.writeInt16LE(Math.round(6000 * Math.sin(i / 10)), i * 2);
  const audio = wav(pcm);
  const upload = (track: "microphone" | "system", sequence = 0) =>
    service.upload(
      scope,
      {
        meetingId: input.id,
        sessionId: input.sessionId,
        track,
        sequence,
        startMs: sequence * 5000,
        endMs: (sequence + 1) * 5000,
        sha256: sha256(audio),
      },
      audio
    );
  const finish = () =>
    service.finish(scope, {
      meetingId: input.id,
      sessionId: input.sessionId,
      durationMs: 5000,
      reason: "user",
      chunks: { microphone: 1, system: 1 },
    });
  return {
    root,
    store,
    service,
    input,
    audio,
    upload,
    finish,
    queued,
    dispose: () => rm(root, { recursive: true, force: true }),
  };
}
const code = (expected: string) => (error: unknown) =>
  error instanceof Error && error.message === expected;

test("meeting list paginates scoped search results without returning full records", async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < 24; i++)
      await f.service.create(scope, { id: randomUUID(), sessionId: randomUUID(), title: `Pagination review ${i}` });
    const first = await f.service.list(scope, { page: 1, pageSize: 10, search: "Pagination review" });
    const second = await f.service.list(scope, { page: 2, pageSize: 10, search: "Pagination review" });
    const last = await f.service.list(scope, { page: 3, pageSize: 10, search: "Pagination review" });
    assert.deepEqual([first.total, first.page, first.pageSize, first.items.length, second.items.length, last.items.length], [24, 1, 10, 10, 10, 4]);
    assert.equal(new Set([...first.items, ...second.items, ...last.items].map(item => item.id)).size, 24);
    assert.ok(first.items.every(item => !("transcript" in item) && !("notes" in item)));
    assert.equal((await f.service.list({ ...scope, userId: "bob" }, { pageSize: 10, search: "Pagination review" })).total, 24);
    assert.equal((await f.service.list(scope, { search: "no matching title" })).total, 0);
  } finally { await f.dispose(); }
});
const summary: Summary = {
  overview: "Ship the draft.",
  decisions: [
    {
      text: "Ship the draft",
      evidence: { segmentId: "system-0", quote: "Ship the draft" },
    },
  ],
  actions: [
    {
      id: "one",
      text: "Prepare draft",
      owner: null,
      dueDate: null,
      evidence: { segmentId: "system-0", quote: "Ship the draft" },
    },
  ],
  questions: [],
};

test("shares notes across users and restart, rejects other Assistants and path traversal", async () => {
  const f = await fixture();
  try {
    await f.service.notes(scope, {
      meetingId: f.input.id,
      expectedRevision: 0,
      notes: "Private draft",
    });
    assert.equal(
      (await new FileStore(f.root).read(scope, f.input.id)).notes,
      "Private draft"
    );
    assert.equal(
      (await stat(join(f.store.directory(scope, f.input.id), "meeting.json")))
        .mode & 0o777,
      0o600
    );
    assert.equal(
      (await f.service.get({ ...scope, userId: "bob" }, f.input.id)).notes,
      "Private draft"
    );
    await assert.rejects(
      f.service.get({ ...scope, assistantId: "other" }, f.input.id),
      code("meeting_not_found")
    );
    await assert.rejects(
      f.service.get({ ...scope, organizationId: "other" }, f.input.id),
      code("meeting_not_found")
    );
    assert.throws(() => f.store.directory(scope, "../../other"));
    assert.equal((await f.service.list({ ...scope, userId: "bob" })).total, 1);
  } finally {
    await f.dispose();
  }
});
test("one concurrent member wins the notes revision, background metadata does not cause a false conflict", async () => {
  const f = await fixture();
  try {
    const results = await Promise.allSettled(
      ["A", "B"].map((notes) =>
        f.service.notes({ ...scope, userId: notes }, {
          meetingId: f.input.id,
          expectedRevision: 0,
          notes,
        })
      )
    );
    assert.equal(
      results.filter((result) => result.status === "fulfilled").length,
      1
    );
    assert.equal(
      results.filter((result) => result.status === "rejected").length,
      1
    );
    await f.service.start(scope, f.input.id, f.input.sessionId);
    await f.service.notes(scope, {
      meetingId: f.input.id,
      expectedRevision: 1,
      notes: "Latest",
    });
    assert.equal((await f.service.get(scope, f.input.id)).notes, "Latest");
  } finally {
    await f.dispose();
  }
});
test("chunk retries are idempotent; tampering, missing chunks and sealed appends fail", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.upload("microphone")).reused, false);
    assert.equal((await f.upload("microphone")).reused, true);
    await assert.rejects(f.finish(), code("chunks_missing"));
    await f.upload("system");
    await f.finish();
    await f.finish();
    await assert.rejects(f.upload("system", 1), code("capture_sealed"));
    await assert.rejects(
      f.service.upload(
        scope,
        {
          meetingId: f.input.id,
          sessionId: f.input.sessionId,
          track: "system",
          sequence: 0,
          startMs: 0,
          endMs: 5000,
          sha256: "0".repeat(64),
        },
        f.audio
      ),
      code("checksum_mismatch")
    );
  } finally {
    await f.dispose();
  }
});
test("host speech configuration errors remain actionable and audio survives for retry", async () => {
  const f = await fixture();
  try {
    await f.upload("microphone");
    await f.upload("system");
    let failure: string | null = "speech_to_text_model_missing";
    const worker = new Processing(f.store, {
      transcribe: async () => {
        if (failure) throw new Error(failure);
        return "Ship the draft";
      },
      summarize: async () => summary,
    });
    await assert.rejects(worker.live(scope, f.input.id), code(failure));
    assert.equal((await f.service.get(scope, f.input.id)).liveTranscription.errorCode, failure);
    await f.finish();
    for (const value of ["speech_to_text_model_missing", "speech_to_text_copilot_not_found", "private provider response"]) {
      failure = value;
      await assert.rejects(worker.run(scope, f.input.id), code(value));
      const record = await f.service.get(scope, f.input.id);
      assert.equal(record.processing, "failed");
      assert.equal(record.errorCode, value === "private provider response" ? "processing_failed" : value);
      assert.ok((await stat(join(f.store.directory(scope, f.input.id), "audio"))).isDirectory());
    }
    failure = null;
    await f.service.retry(scope, f.input.id);
    await worker.run(scope, f.input.id);
    assert.equal((await f.service.get(scope, f.input.id)).processing, "ready");
  } finally {
    await f.dispose();
  }
});
test("transcription retry reuses completed batches, preserves new notes, deletes audio only on success", async () => {
  const f = await fixture();
  try {
    await f.upload("microphone");
    await f.upload("system");
    await f.finish();
    let calls = 0,
      fail = true;
    const worker = new Processing(f.store, {
      transcribe: async () => {
        calls++;
        if (calls === 2) throw new Error("temporary");
        return "Ship the draft";
      },
      summarize: async () => {
        if (fail) {
          fail = false;
          throw new Error("temporary");
        }
        return summary;
      },
    });
    await assert.rejects(worker.run(scope, f.input.id));
    assert.equal((await f.service.get(scope, f.input.id)).transcript.length, 1);
    await assert.rejects(worker.run(scope, f.input.id));
    await f.service.notes(scope, {
      meetingId: f.input.id,
      expectedRevision: 0,
      notes: "A human addition",
    });
    await worker.run(scope, f.input.id);
    await worker.run(scope, f.input.id);
    const record = await f.service.get(scope, f.input.id);
    assert.equal(calls, 3);
    assert.equal(record.processing, "ready");
    assert.equal(record.summaryVersion, 1);
    assert.equal(record.notes, "A human addition");
    assert.equal(record.notesInputRevision, 1);
    await assert.rejects(
      stat(join(f.store.directory(scope, f.input.id), "audio"))
    );
    assert.match(
      (await f.service.export(scope, f.input.id, true)).content,
      /A human addition/
    );
  } finally {
    await f.dispose();
  }
});
test("summary evidence is validated against original content", async () => {
  const f = await fixture();
  try {
    await f.upload("microphone");
    await f.upload("system");
    await f.finish();
    const worker = new Processing(f.store, {
      transcribe: async () => "Something else",
      summarize: async () => summary,
    });
    await assert.rejects(
      worker.run(scope, f.input.id),
      code("invalid_evidence")
    );
    assert.equal((await f.service.get(scope, f.input.id)).summary, null);
    await stat(join(f.store.directory(scope, f.input.id), "audio"));
  } finally {
    await f.dispose();
  }
});
test("deletion racing an in-flight model cannot resurrect content or accept late upload", async () => {
  const f = await fixture();
  try {
    await f.upload("microphone");
    await f.upload("system");
    await f.finish();
    let started!: () => void, release!: () => void;
    const waiting = new Promise<void>((resolve) => {
        started = resolve;
      }),
      barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
    const worker = new Processing(f.store, {
      transcribe: async () => {
        started();
        await barrier;
        return "Ship the draft";
      },
      summarize: async () => summary,
    });
    const running = worker.run(scope, f.input.id);
    const rejected = assert.rejects(running);
    await waiting;
    await f.service.remove(scope, f.input.id);
    release();
    await rejected;
    await f.service.remove(scope, f.input.id);
    await assert.rejects(f.upload("system"), code("meeting_not_found"));
    await assert.rejects(
      f.service.create(scope, f.input),
      code("idempotency_conflict")
    );
    assert.equal((await f.store.read(scope, f.input.id, true)).deleted, true);
    assert.equal((await f.service.list(scope)).total, 0);
  } finally {
    await f.dispose();
  }
});
test("only the recorder's explicit cleanup removes expired audio, even outside the visible page", async () => {
  const f = await fixture();
  try {
    await f.upload("microphone");
    const record = await f.store.read(scope, f.input.id);
    const dir = f.store.directory(scope, record.id);
    record.updatedAt = "2000-01-01T00:00:00.000Z";
    record.processing = "failed";
    record.capture = "interrupted";
    record.notes = "Keep this";
    await f.store.save(scope, dir, record);
    const view = new MeetingsView({ meetings: f.service } as never);
    const context = { ...scope, hostType: "agent" as const, hostId: scope.assistantId, slots: [] };
    const cleanup = (userId: string, input = {}) =>
      view.executeViewAction({ ...context, userId }, VIEW, "audio.cleanup", { input });
    const list = await view.getViewData(context, VIEW, { search: "absent-title" });
    assert.equal(list.items.length, 0);
    assert.equal(list.meta?.hasExpiredAudio, true);
    const other = await view.getViewData({ ...context, userId: "bob" }, VIEW, {});
    assert.equal(other.items.length, 1);
    assert.equal(other.meta?.hasExpiredAudio, undefined);
    assert.equal((await cleanup("bob", { userId: "alice" })).success, false);
    assert.deepEqual((await cleanup("bob")).data, { removed: 0 });
    await assert.rejects(f.service.retry({ ...scope, userId: "bob" }, record.id), code("audio_expired"));
    assert.deepEqual(await f.store.read(scope, record.id), record);
    assert.ok(await stat(join(dir, "audio")));
    const results = await Promise.all([cleanup("alice"), cleanup("alice")]);
    assert.ok(results.every(r => r.success));
    assert.deepEqual(new Set(results.map(r => r.data)), new Set([{ removed: 0 }, { removed: 1 }]));
    const saved = await f.store.read(scope, record.id);
    assert.equal(saved.revision, record.revision + 1);
    assert.equal(saved.errorCode, "audio_expired");
    assert.equal(saved.notes, record.notes);
    await assert.rejects(stat(join(dir, "audio")), { code: "ENOENT" });
    assert.equal((await f.service.list(scope)).meta?.hasExpiredAudio, undefined);
    assert.deepEqual((await cleanup("alice")).data, { removed: 0 });
    assert.deepEqual(await f.store.read(scope, record.id), saved);
  } finally {
    await f.dispose();
  }
});

test("cleanup preserves a concurrent deletion without rewriting its tombstone", async () => {
  const f = await fixture();
  try {
    const record = await f.store.read(scope, f.input.id);
    record.updatedAt = "2000-01-01T00:00:00.000Z";
    await f.store.save(scope, f.store.directory(scope, record.id), record);
    await f.service.remove(scope, record.id);
    const deleted = await f.store.read(scope, record.id, true);
    f.store.list = async () => [record]; // Stale scan before acquiring the record lock.
    assert.deepEqual(await f.service.expireAudio(scope), { removed: 0 });
    assert.deepEqual(await f.store.read(scope, record.id, true), deleted);
  } finally {
    await f.dispose();
  }
});

test("cleanup skips recordings, active claims, pending work and completed meetings without a new revision", async () => {
  const f = await fixture();
  try {
    await f.upload("microphone");
    const record = await f.store.read(scope, f.input.id);
    const dir = f.store.directory(scope, record.id);
    for (const state of [
      { capture: "recording" as const },
      { processingClaim: { id: randomUUID(), expiresAt: Date.now() + 60000 } },
      ...(["queued", "transcribing", "summarizing", "ready"] as const).map(processing => ({ processing })),
    ]) {
      const current = { ...record, updatedAt: "2000-01-01T00:00:00.000Z", ...state };
      await f.store.save(scope, dir, current);
      assert.equal((await f.service.list(scope)).meta?.hasExpiredAudio, undefined);
      assert.deepEqual(await f.service.expireAudio(scope), { removed: 0 });
      assert.deepEqual(await f.store.read(scope, record.id), current);
      assert.ok(await stat(join(dir, "audio")));
    }
  } finally {
    await f.dispose();
  }
});

test("corrupt files are reported and expired failed audio is removed without deleting notes", async () => {
  const f = await fixture();
  try {
    await f.upload("microphone");
    const record = await f.store.read(scope, f.input.id);
    record.updatedAt = "2000-01-01T00:00:00.000Z";
    record.notes = "Keep this";
    await f.store.save(scope, f.store.directory(scope, f.input.id), record);
    await f.service.list(scope);
    assert.notEqual((await f.service.get(scope, f.input.id)).errorCode, "audio_expired");
    await assert.rejects(f.service.retry(scope, f.input.id), code("audio_expired"));
    assert.equal(
      (await f.service.get(scope, f.input.id)).errorCode,
      "audio_expired"
    );
    assert.equal((await f.service.get(scope, f.input.id)).notes, "Keep this");
    await assert.rejects(
      f.service.retry(scope, f.input.id),
      code("audio_expired")
    );
    const file = join(f.store.directory(scope, f.input.id), "meeting.json");
    await writeFile(file, "invalid JSON");
    await assert.rejects(f.service.list(scope), code("storage_corrupt"));
  } finally {
    await f.dispose();
  }
});

test("live transcription appears before finish, retries checkpoints and finalization consumes only the tail", async () => {
  const f = await fixture();
  try {
    let calls = 0;
    const worker = new Processing(f.store, {
      transcribe: async () => {
        calls++;
        return "Ship the draft";
      },
      summarize: async () => summary,
    });
    await f.service.start(scope, f.input.id, f.input.sessionId);
    await f.upload("microphone");
    await worker.live(scope, f.input.id);
    let m = await f.service.get(scope, f.input.id);
    assert.equal(m.capture, "recording");
    assert.equal(m.expectedChunks, null);
    assert.equal(m.processing, "not_started");
    assert.equal(m.transcript.length, 1);
    await worker.live(scope, f.input.id);
    assert.equal(calls, 1);
    await f.upload("system");
    await worker.live(scope, f.input.id);
    await f.finish();
    await worker.run(scope, f.input.id);
    m = await f.service.get(scope, f.input.id);
    assert.equal(calls, 2);
    assert.equal(m.processing, "ready");
    assert.equal(m.liveTranscription.status, "complete");
    assert.match(
      await readFile(
        join(f.store.directory(scope, f.input.id), "summary.md"),
        "utf8"
      ),
      /Ship the draft/
    );
  } finally {
    await f.dispose();
  }
});
test("live provider failure leaves recording and notes usable and resumes without duplicate segments", async () => {
  const f = await fixture();
  try {
    let failing = true;
    const worker = new Processing(f.store, {
      transcribe: async () => {
        if (failing) throw new Error("offline");
        return "Recovered";
      },
      summarize: async () => summary,
    });
    await f.service.start(scope, f.input.id, f.input.sessionId);
    await f.upload("microphone");
    await assert.rejects(worker.live(scope, f.input.id));
    const m = await f.service.get(scope, f.input.id);
    assert.equal(m.capture, "recording");
    assert.equal(m.processing, "not_started");
    assert.equal(m.liveTranscription.status, "retrying");
    await f.service.notes(scope, {
      meetingId: f.input.id,
      notes: "Safe",
      expectedRevision: 0,
    });
    failing = false;
    await worker.live(scope, f.input.id);
    await worker.live(scope, f.input.id);
    assert.equal((await f.service.get(scope, f.input.id)).transcript.length, 1);
    assert.equal((await f.service.get(scope, f.input.id)).notes, "Safe");
  } finally {
    await f.dispose();
  }
});

test("finish waits for an in-flight live chunk and drains the remaining audio without losing the job", async () => {
  const f = await fixture();
  try {
    await f.upload("microphone");
    await f.upload("system");
    let started!: () => void,
      release!: () => void,
      calls = 0;
    const pending = new Promise<void>((resolve) => {
      started = resolve;
    });
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const worker = new Processing(f.store, {
      transcribe: async () => {
        if (++calls === 1) {
          started();
          await barrier;
        }
        return "Ship the draft";
      },
      summarize: async () => summary,
    });
    const live = worker.live(scope, f.input.id);
    await pending;
    await f.finish();
    const final = worker.run(scope, f.input.id);
    release();
    await live;
    await final;
    const result = await f.service.get(scope, f.input.id);
    assert.equal(result.processing, "ready");
    assert.equal(result.transcript.length, 2);
    assert.equal(calls, 2);
  } finally {
    await f.dispose();
  }
});

test("final transcription refines short live fragments with context and preserves collaborative human summary", async () => {
  const f = await fixture();
  try {
    let calls = 0;
    const worker = new Processing(f.store, {
      transcribe: async () => {
        calls++;
        return "Ship the draft";
      },
      summarize: async () => summary,
    });
    for (const track of ["microphone", "system"] as const) {
      await f.upload(track, 0);
      await f.upload(track, 1);
    }
    await worker.live(scope, f.input.id);
    assert.equal((await f.service.get(scope, f.input.id)).transcript.length, 4);
    await f.store.update(scope, f.input.id, (m) => {
      m.documents.summary = { id: randomUUID(), sequence: 5 };
      m.summaryMarkdown = "# Human decision\n\nKeep this edit.";
    });
    await f.service.finish(scope, {
      meetingId: f.input.id,
      sessionId: f.input.sessionId,
      durationMs: 10000,
      reason: "user",
      chunks: { microphone: 2, system: 2 },
    });
    await worker.run(scope, f.input.id);
    await worker.run(scope, f.input.id);
    const result = await f.service.get(scope, f.input.id);
    assert.equal(calls, 6);
    assert.equal(result.transcript.length, 2);
    assert.equal(
      result.transcript.every((s) => s.final && s.endMs === 10000),
      true
    );
    assert.equal(result.summaryMarkdown, "# Human decision\n\nKeep this edit.");
    assert.match(
      await readFile(
        join(f.store.directory(scope, f.input.id), "summaries", "1.md"),
        "utf8"
      ),
      /Ship the draft/
    );
    assert.match(
      (await f.service.export(scope, f.input.id)).content,
      /Keep this edit/
    );
  } finally {
    await f.dispose();
  }
});

test("transcription runs outside workspace locks and a replaced processing claim fences late checkpoints", async () => {
  const f = await fixture();
  try {
    await f.upload("microphone");
    await f.upload("system");
    await f.finish();
    let resume: () => void = () => {},
      reached: () => void = () => {};
    const gate = new Promise<void>((r) => {
      resume = r;
    });
    const entered = new Promise<void>((r) => {
      reached = r;
    });
    const worker = new Processing(f.store, {
      transcribe: async () => {
        await f.store.withProcessingLock(
          scope,
          f.input.id,
          "processing",
          async () => {}
        );
        reached();
        await gate;
        return "stale transcription";
      },
      summarize: async () => summary,
    });
    const failed = assert.rejects(
      worker.run(scope, f.input.id),
      /processing_claim_lost/
    );
    await entered;
    await assert.rejects(worker.run(scope, f.input.id), /processing_busy/);
    const successor = randomUUID();
    await f.store.update(scope, f.input.id, (m) => {
      m.processingClaim = { id: successor, expiresAt: Date.now() + 60000 };
      m.processing = "summarizing";
    });
    resume();
    await failed;
    const current = await f.store.read(scope, f.input.id);
    assert.equal(current.transcript.length, 0);
    assert.equal(current.processing, "summarizing");
    assert.equal(current.processingClaim?.id, successor);
  } finally {
    await f.dispose();
  }
});
