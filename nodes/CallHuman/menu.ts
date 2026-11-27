/**
 * Pure logic of the CallHuman node: outputs, conversion to the API body and routing.
 * Same rules as the API (docs/05): max 9 options per menu, one submenu level, reply xor
 * sub-options, and every answer has an id (D-068). The plan's cap on answers per call is
 * checked by the API (its message says how to fix it).
 */

/** How the options look in the node parameters (fixedCollection, nested). */
export type ParamOption = { id?: string; label?: string; reply?: string; subOptions?: { option?: ParamOption[] } };
export type NodeParameters = { operation?: string; options?: { option?: ParamOption[] } };

export type ApiOption = { id?: string; label: string; reply?: string; options?: ApiOption[] };

export const NO_ANSWER = "No answer";
export const DONE = "Done";

/**
 * Output list from the node parameters: one per answer (named by its label, wherever it sits
 * in the menus) plus "No answer"; without options, "Done" + "No answer".
 * Must stay self-contained (no imports, no outer variables): n8n serializes it into the
 * `outputs` expression so the editor redraws the outputs as options change.
 */
export function configuredOutputs(parameters: NodeParameters) {
  if (parameters?.operation === "cancelCall") {
    return [{ type: "main", displayName: "Done" }];
  }
  const outputs: { type: "main"; displayName: string }[] = [];
  const walk = (options: ParamOption[] | undefined) => {
    (options ?? []).forEach((option) => {
      const sub = option?.subOptions?.option;
      if (sub && sub.length) walk(sub);
      else outputs.push({ type: "main", displayName: (option?.label ?? "").trim() || `Answer ${outputs.length + 1}` });
    });
  };
  walk(parameters?.options?.option);
  if (!outputs.length) outputs.push({ type: "main", displayName: "Done" });
  outputs.push({ type: "main", displayName: "No answer" });
  return outputs;
}

/** The answers (options that end the call), in output order. */
function answers(parameters: NodeParameters): ParamOption[] {
  const out: ParamOption[] = [];
  const walk = (options: ParamOption[] | undefined) => {
    for (const o of options ?? []) {
      if (o.subOptions?.option?.length) walk(o.subOptions.option);
      else out.push(o);
    }
  };
  walk(parameters.options?.option);
  return out;
}

/** The id of each answer, in output order: the one typed in the node, or "answer_<n>". */
export function answerIds(parameters: NodeParameters): string[] {
  return answers(parameters).map((o, i) => (o.id ?? "").trim() || `answer_${i + 1}`);
}

/** Converts the parameters to the API `options`, or throws with the same messages as the API. */
export function toApiOptions(parameters: NodeParameters): ApiOption[] {
  const ids = answerIds(parameters);
  const seen = new Set<string>();
  for (const id of ids) {
    if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(id)) throw new Error(`Answer id "${id}" must be 1–64 characters: letters, digits, _ - . or :.`);
    if (seen.has(id)) throw new Error(`Answer id "${id}" is used twice. Each answer needs its own id.`);
    seen.add(id);
  }
  let next = 0;
  const walk = (options: ParamOption[], at: string, level: number): ApiOption[] => {
    if (options.length > 9) {
      throw new Error(`${at} has ${options.length} items; the maximum per menu is 9 (keys 1–9). Group the rest into a submenu.`);
    }
    return options.map((o, i) => {
      const here = `${at}[${i}]`;
      const label = (o.label ?? "").trim();
      const reply = (o.reply ?? "").trim();
      const sub = o.subOptions?.option ?? [];
      if (!label) throw new Error(`${here}.label is required: the text offered to the person, e.g. "Confirm".`);
      if (reply && sub.length) {
        throw new Error(`${here} has both reply and options. An option either ends the call (reply) or opens a submenu (options), not both.`);
      }
      if (sub.length) {
        if (level >= 2) throw new Error(`${here}.options is a submenu inside a submenu. Only one level of submenus is allowed: move these options up a level.`);
        return { label, options: walk(sub, `${here}.options`, level + 1) };
      }
      return { id: ids[next++], label, ...(reply ? { reply } : {}) };
    });
  };
  return walk(parameters.options?.option ?? [], "options", 1);
}

export type CallResult = {
  id: string;
  status: string;
  option_id: string | null;
  option_label: string | null;
  answer_method?: "keypad" | "voice" | null;
  answer_transcript?: string | null;
  metadata: unknown;
};

export const FINAL_STATUSES = ["answered", "not_answered", "failed", "canceled"];

/**
 * Which output a finished call goes to: the chosen answer (by its id), "Done" for an answered
 * one-way message, and "No answer" for everything else (not answered, failed, canceled, or
 * answered without choosing anything).
 */
export function outputIndex(parameters: NodeParameters, result: CallResult): number {
  const ids = answerIds(parameters);
  const noAnswer = Math.max(ids.length, 1);
  if (!ids.length) return result.status === "answered" ? 0 : noAnswer;
  if (result.status !== "answered" || !result.option_id) return noAnswer;
  const index = ids.indexOf(result.option_id);
  return index >= 0 ? index : noAnswer;
}
