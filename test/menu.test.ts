import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { answerIds, configuredOutputs, type NodeParameters, outputIndex, toApiOptions } from "../nodes/CallHuman/menu";

const booking: NodeParameters = {
  options: {
    option: [
      { id: "confirm", label: "Confirm", reply: "See you tonight." },
      { label: "Cancel" },
      { label: "Other options", subOptions: { option: [{ id: "change_time", label: "Change time", reply: "We'll call you." }, { label: "Talk to someone" }] } },
    ],
  },
};

const result = (status: string, option_id: string | null = null) => ({ id: "call_1", status, option_id, option_label: null, metadata: {} });

describe("CallHuman node menu", () => {
  it("one output per answer (named by its label, submenus included), plus No answer", () => {
    expect(configuredOutputs(booking).map((o) => o.displayName)).toEqual(["Confirm", "Cancel", "Change time", "Talk to someone", "No answer"]);
  });

  it("every answer gets an id: the typed one, or answer_<n>", () => {
    expect(answerIds(booking)).toEqual(["confirm", "answer_2", "change_time", "answer_4"]);
  });

  it("without options: Done + No answer", () => {
    expect(configuredOutputs({}).map((o) => o.displayName)).toEqual(["Done", "No answer"]);
  });

  it("cancelCall operation exposes a single Done output", () => {
    expect(configuredOutputs({ operation: "cancelCall" }).map((o) => o.displayName)).toEqual(["Done"]);
  });

  it("works as a serialized expression (no outer references)", () => {
    // n8n evaluates this function from its source text in a fresh context: it must not reference anything outside it.
    const fn = runInNewContext(`(${configuredOutputs.toString()})`) as typeof configuredOutputs;
    expect(fn(booking)).toHaveLength(5);
    expect(fn({ operation: "cancelCall" })).toHaveLength(1);
  });

  it("routes by option_id, wherever the answer sits in the menus", () => {
    expect(outputIndex(booking, result("answered", "change_time"))).toBe(2);
    expect(outputIndex(booking, result("answered", "confirm"))).toBe(0);
    expect(outputIndex(booking, result("answered", "answer_4"))).toBe(3);
    expect(outputIndex(booking, result("answered", null))).toBe(4);
    expect(outputIndex(booking, result("not_answered"))).toBe(4);
    expect(outputIndex(booking, result("canceled"))).toBe(4);
    expect(outputIndex({}, result("answered"))).toBe(0);
    expect(outputIndex({}, result("failed"))).toBe(1);
  });

  it("converts to the API body (ids on answers, none on submenu openers) and validates like the API", () => {
    expect(toApiOptions(booking)).toEqual([
      { id: "confirm", label: "Confirm", reply: "See you tonight." },
      { id: "answer_2", label: "Cancel" },
      { label: "Other options", options: [{ id: "change_time", label: "Change time", reply: "We'll call you." }, { id: "answer_4", label: "Talk to someone" }] },
    ]);
    expect(() => toApiOptions({ options: { option: Array.from({ length: 10 }, (_, i) => ({ label: `O${i}` })) } })).toThrow(
      "options has 10 items; the maximum per menu is 9 (keys 1–9). Group the rest into a submenu.",
    );
    expect(() => toApiOptions({ options: { option: [{ label: "A", reply: "x", subOptions: { option: [{ label: "B" }] } }] } })).toThrow(/both reply and options/);
    expect(() => toApiOptions({ options: { option: [{ label: " " }] } })).toThrow(/options\[0\]\.label is required/);
    expect(() => toApiOptions({ options: { option: [{ id: "x", label: "A" }, { id: "x", label: "B" }] } })).toThrow(/used twice/);
  });

  it("rejects a submenu inside a submenu", () => {
    expect(() => toApiOptions({ options: { option: [{ label: "A", subOptions: { option: [{ label: "B", subOptions: { option: [{ label: "C" }] } }] } }] } })).toThrow(/submenu inside a submenu/);
  });
});
