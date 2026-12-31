import assert from "node:assert/strict";
import { describe, test } from "node:test";
import contribute from "../index.server.ts";
import { tabbedSidebarSettings } from "../shared/settings.ts";

describe("index.server.ts", () => {
  test("only calls server.registerSettings(tabbedSidebarSettings) and returns a cleanup function", () => {
    const registered = [];
    const unexpectedAccesses = [];
    const unexpectedCalls = [];

    const server = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "registerSettings") {
            return (definition) => {
              registered.push(definition);
            };
          }
          if (prop === "handle" || prop === "addHook" || prop === "on" || prop === "before") {
            return (...args) => {
              unexpectedCalls.push({ prop: String(prop), args });
            };
          }
          unexpectedAccesses.push(String(prop));
          return undefined;
        },
      },
    );

    const cleanup = contribute(server);

    assert.equal(registered.length, 1);
    assert.equal(registered[0], tabbedSidebarSettings);
    assert.equal(registered[0].id, "tabbed-sidebar");
    assert.equal(registered[0].scope, "host");
    assert.equal(registered[0].version, 1);
    assert.deepEqual(unexpectedCalls, []);
    assert.deepEqual(unexpectedAccesses, []);
    assert.equal(typeof cleanup, "function");

    cleanup();
    assert.deepEqual(unexpectedCalls, []);
    assert.deepEqual(unexpectedAccesses, []);
  });
});
