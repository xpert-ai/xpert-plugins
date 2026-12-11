import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(
  new URL("../packages/shadcn-ui/package.json", import.meta.url)
);
const ts = require("typescript");
const tracked = execFileSync("git", ["ls-files", "-z"], {
  cwd: root,
  encoding: "utf8",
}).split("\0");

test("source-owned controls use shared icons rather than legacy providers", () => {
  const failures = [];
  for (const file of tracked) {
    if (!/^(packages\/shadcn-(ui|vue)|xpertai|community)\//.test(file))
      continue;
    if (
      !/\.(tsx?|vue)$/.test(file) ||
      /(^|\/)(assets|dist|node_modules)\//.test(file)
    )
      continue;
    let text = readFileSync(
      new URL(file, new URL("../", import.meta.url)),
      "utf8"
    );
    if (file.endsWith(".vue"))
      text = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
        .map((match) => match[1])
        .join("\n");
    for (const statement of ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true
    ).statements) {
      if (
        !ts.isImportDeclaration(statement) &&
        !ts.isExportDeclaration(statement)
      )
        continue;
      const provider = statement.moduleSpecifier?.text;
      if (
        /^(lucide-react|lucide-vue-next|@lucide\/vue|@tabler\/icons-react)$/.test(
          provider ?? ""
        )
      ) {
        failures.push(`${file}: ${provider}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test("both shared registries use statically imported Hugeicons glyphs", () => {
  for (const framework of ["ui", "vue"]) {
    const source = readFileSync(
      new URL(`../packages/shadcn-${framework}/src/icons.ts`, import.meta.url),
      "utf8"
    );
    assert.doesNotMatch(source, /import\s+\*/);
    assert.doesNotMatch(source, /from ['"]@hugeicons\/core-free-icons['"]/);
    assert.match(source, /from ['"]@hugeicons\/core-free-icons\/\w+['"]/);
  }
});
