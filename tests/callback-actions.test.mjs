import test from "node:test";
import assert from "node:assert/strict";
import { isGlobalCallbackAction } from "../src/utils/callback-actions.ts";

test("regular draft actions are not classified as global", () => {
  for (const action of ["gen", "regen", "rem", "edit", "pub", "cancel"]) {
    assert.equal(isGlobalCallbackAction(action), false, action);
  }
});

test("global draft actions are classified explicitly", () => {
  for (const action of ["ggen", "gregen", "grem", "gedit", "gpub", "gcancel"]) {
    assert.equal(isGlobalCallbackAction(action), true, action);
  }
});

test("unknown actions are not treated as global", () => {
  for (const action of ["g", "global", "generated", "gunknown"]) {
    assert.equal(isGlobalCallbackAction(action), false, action);
  }
});
