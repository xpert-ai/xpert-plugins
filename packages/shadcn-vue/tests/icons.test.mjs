import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import * as icons from "../dist/index.js";

const source = readFileSync(
  new URL("../src/icons.ts", import.meta.url),
  "utf8"
);
const names = [...source.matchAll(/export const (\w+) =/g)].map(
  (match) => match[1]
);
const render = (Icon, props, slots) =>
  renderToString(createSSRApp({ render: () => h(Icon, props, slots) }));

for (const name of names) {
  test(`Vue ${name} renders the shared rounded glyph`, async () => {
    const Icon = icons[name];
    assert.ok(Icon, `${name} is missing from the built public entry`);
    const html = await render(Icon);
    assert.match(html, /data-icon-provider="hugeicons"/);
    assert.ok(html.includes(`data-icon-name="${name}"`));
    assert.match(html, /stroke-width="1\.5"/);
    assert.match(html, /stroke="currentColor"/);
    assert.match(html, /stroke-linecap="round"/);
    assert.match(html, /stroke-linejoin="round"/);
    assert.match(html, /aria-hidden="true"/);
    assert.match(html, /<(path|circle|rect|line|polyline|polygon|ellipse)\b/);
    assert.doesNotMatch(html, /strokeWidth|strokeLinecap|strokeLinejoin/);
    assert.match(Icon.license, /Copyright \(c\) 2025 Hugeicons/);
    assert.match(Icon.license, /Permission is hereby granted/);
    assert.match(Icon.license, /THE SOFTWARE IS PROVIDED "AS IS"/);
  });
}

test("Vue SVG attributes, labels, slots and stroke overrides survive", async () => {
  const html = await render(
    icons.Check,
    {
      size: 32,
      width: 40,
      height: 36,
      strokeWidth: 3,
      stroke: "red",
      class: "custom-icon",
      role: "img",
      "aria-label": "Check",
    },
    { default: () => h("title", "Check") }
  );
  assert.match(html, /width="40"/);
  assert.match(html, /height="36"/);
  assert.match(html, /class="custom-icon"/);
  assert.match(html, /role="img"/);
  assert.doesNotMatch(html, /aria-hidden=/);
  assert.match(html, /<title>Check<\/title>/);
  assert.match(html, /<path[^>]+stroke="red"[^>]+stroke-width="3"/);
});

test("Vue absolute stroke width and explicit accessibility overrides survive", async () => {
  const html = await render(icons.Check, {
    size: 12,
    strokeWidth: 2,
    absoluteStrokeWidth: true,
    "aria-hidden": false,
    "aria-labelledby": "label",
  });
  assert.match(html, /stroke-width="4"/);
  assert.match(html, /aria-hidden="false"/);
  assert.match(html, /aria-labelledby="label"/);
});
