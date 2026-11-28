import {
  type IDataObject,
  type IExecuteFunctions,
  type IHttpRequestMethods,
  type ILoadOptionsFunctions,
  type INodeExecutionData,
  type INodeProperties,
  type INodePropertyOptions,
  type INodeType,
  type INodeTypeDescription,
  type IWebhookFunctions,
  type IWebhookResponseData,
  type JsonObject,
  NodeApiError,
  NodeConnectionTypes,
  NodeOperationError,
} from "n8n-workflow";
import { type CallResult, configuredOutputs, FINAL_STATUSES, type NodeParameters, outputIndex, toApiOptions } from "./menu";

const LANGUAGES = [
  { name: "English (US)", value: "en" },
  { name: "English (UK)", value: "en-gb" },
  { name: "Spanish (Spain)", value: "es" },
  { name: "Spanish (Latin America)", value: "es-mx" },
  { name: "French (France)", value: "fr" },
  { name: "French (Canada)", value: "fr-ca" },
  { name: "Portuguese (Portugal)", value: "pt" },
  { name: "Portuguese (Brazil)", value: "pt-br" },
  { name: "German", value: "de" },
  { name: "Italian", value: "it" },
  { name: "Dutch", value: "nl" },
  { name: "Polish", value: "pl" },
  { name: "Swedish", value: "sv" },
  { name: "Danish", value: "da" },
  { name: "Norwegian", value: "nb" },
  { name: "Finnish", value: "fi" },
  { name: "Catalan", value: "ca" },
  { name: "Czech", value: "cs" },
  { name: "Turkish", value: "tr" },
];

const label: INodeProperties = {
  displayName: "Label",
  name: "label",
  type: "string",
  default: "",
  required: true,
  placeholder: "e.g. Confirm",
  description: 'What is offered: read as "Confirm, press 1", "Press 1 or say Confirm" or "Say Confirm", depending on the answer mode set in the project Settings. With voice, people can answer in their own words.',
};

const answerId: INodeProperties = {
  displayName: "ID",
  name: "id",
  type: "string",
  default: "",
  placeholder: "e.g. confirm",
  description: "Optional. Your identifier for this answer, returned as option_id in the result. If empty: answer_1, answer_2… Not used when the option has sub-options.",
};

const reply: INodeProperties = {
  displayName: "Reply",
  name: "reply",
  type: "string",
  default: "",
  placeholder: "e.g. Perfect, see you tonight!",
  description: "Optional. Read right after the person chooses this option, then the call ends. Leave empty when the option has sub-options. Wrap sensitive values in [[...]] to hide them from logs.",
};

/** Sub-options make this option a submenu (one level only). Your plan caps the answers per call. */
const subOptions = (values: INodeProperties[]): INodeProperties => ({
  displayName: "Sub-Options",
  name: "subOptions",
  type: "fixedCollection",
  typeOptions: { multipleValues: true, sortable: true },
  placeholder: "Add Sub-option",
  default: {},
  description: "Turn this option into a submenu. Pressing 0 or saying “back” returns to the previous menu.",
  options: [{ name: "option", displayName: "Sub-Option", values }],
});

export class CallHuman implements INodeType {
  description: INodeTypeDescription = {
    displayName: "CallHuman",
    name: "callHuman",
    icon: { light: "file:callhuman.svg", dark: "file:callhuman.dark.svg" },
    group: ["transform"],
    version: 1,
    subtitle: '={{$parameter["operation"] === "cancelCall" ? "Cancel " + $parameter["callId"] : "Call " + $parameter["phone"]}}',
    description: "Call a person, read a message and continue down the branch of the option they choose",
    defaults: { name: "Call and wait for answer" },
    usableAsTool: true,
    inputs: [NodeConnectionTypes.Main],
    // One output per final option (submenus included) + "No answer"; "Done" + "No answer" without options.
    outputs: `={{(${configuredOutputs})($parameter)}}`,
    credentials: [{ name: "callHumanApi", required: true }],
    // Resume webhook, like n8n's Wait node: CallHuman POSTs the result to $execution.resumeUrl.
    webhooks: [
      {
        name: "default",
        httpMethod: "POST",
        responseMode: "onReceived",
        responseData: "",
        path: "",
        restartWebhook: true,
      },
    ],
    properties: [
      {
        displayName: "Operation",
        name: "operation",
        type: "options",
        noDataExpression: true,
        options: [
          { name: "Call and Wait for Answer", value: "callAndWait", action: "Call a person and wait for the answer" },
          { name: "Cancel Call", value: "cancelCall", action: "Cancel a queued or active call" },
        ],
        default: "callAndWait",
      },
      {
        displayName: "Call ID",
        name: "callId",
        type: "string",
        default: "",
        required: true,
        placeholder: "e.g. call_x9f2k",
        description: "ID of the queued or in-progress call to cancel (stops pending retries immediately)",
        displayOptions: { show: { operation: ["cancelCall"] } },
      },
      {
        displayName: "Phone Number",
        name: "phone",
        type: "string",
        default: "",
        required: true,
        placeholder: "e.g. +34600111222",
        description: "International format, with + and country code",
        displayOptions: { show: { operation: ["callAndWait"] } },
      },
      {
        displayName: "Message",
        name: "message",
        type: "string",
        typeOptions: { rows: 3 },
        default: "",
        required: true,
        placeholder: "e.g. Hi! This is La Plaza about your table for 4 tonight at 8:30 pm.",
        description: "What we read when the person answers. Wrap sensitive values (e.g. [[4 8 2 9]]) to hide them from logs.",
        displayOptions: { show: { operation: ["callAndWait"] } },
      },
      {
        displayName: "Language",
        name: "language",
        type: "options",
        options: LANGUAGES,
        default: "en",
        description: "The language the message and the menus are read in",
        displayOptions: { show: { operation: ["callAndWait"] } },
      },
      {
        displayName: "Options",
        name: "options",
        type: "fixedCollection",
        typeOptions: { multipleValues: true, sortable: true },
        placeholder: "Add Option",
        default: {},
        description:
          "Each option gets its own output. Your plan sets how many answers a call can offer (submenus from 3). Leave empty for a one-way message (e.g. a code): outputs Done and No answer.",
        displayOptions: { show: { operation: ["callAndWait"] } },
        options: [
          {
            name: "option",
            displayName: "Option",
            values: [label, answerId, reply, subOptions([label, answerId, reply])],
          },
        ],
      },
      {
        displayName: "Additional Fields",
        name: "additionalFields",
        type: "collection",
        placeholder: "Add Field",
        default: {},
        displayOptions: { show: { operation: ["callAndWait"] } },
        options: [
          {
            displayName: "Answer Mode",
            name: "answerMode",
            type: "options",
            options: [
              { name: "Project Default", value: "", description: "The answer mode set in your project Settings" },
              { name: "Keypad Only", value: "keypad", description: "“Confirm, press 1”" },
              { name: "Keypad and Voice", value: "keypad_voice", description: "“Press 1 or say Confirm”" },
              { name: "Voice Only", value: "voice", description: "“Say Confirm”" },
            ],
            default: "",
            description: "How the person answers this call. Project Default uses your project Settings.",
          },
          {
            displayName: "Caller ID",
            name: "callerId",
            type: "options",
            options: [
              { name: "Project Default", value: "", description: "The caller ID setting of your project (shows the number unless you changed it)" },
              { name: "Show the Number", value: "show", description: "Recommended: people see who is calling and can call back" },
              { name: "Hide the Number", value: "hide", description: "The call shows as private; many people don't answer those" },
            ],
            default: "",
            description: "Whether the person sees the number the call comes from",
          },
          {
            displayName: "Metadata",
            name: "metadata",
            type: "json",
            default: "{}",
            description: "Any JSON object (max 4 KB) returned unchanged in the result, e.g. your booking ID",
          },
          {
            displayName: "Retries",
            name: "retries",
            type: "number",
            typeOptions: { minValue: 0, maxValue: 5 },
            default: 2,
            description: "How many more times we call if nobody answers, it's busy, rejected or voicemail. Default: 2 with options, 0 without.",
          },
          {
            displayName: "Retry Delay (Seconds)",
            name: "retryDelaySeconds",
            type: "number",
            typeOptions: { minValue: 60, maxValue: 3600 },
            default: 300,
            description: "Wait between the end of one attempt and the next",
          },
          {
            displayName: "Time to Answer (Seconds)",
            name: "answerSeconds",
            type: "number",
            typeOptions: { minValue: 5, maxValue: 10 },
            default: 10,
            description: "How long the person has to answer after the options are read (5–10). Leave it out to use your project's setting.",
          },
          {
            displayName: "Voice Name or ID",
            name: "voice",
            type: "options",
            typeOptions: { loadOptionsMethod: "getVoices" },
            default: "",
            description:
              'The voice the call is read with; every voice speaks all languages. Leave Project Default to use the one in your project Settings. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
          },
        ],
      },
    ],
  };

  methods = {
    loadOptions: {
      /** The voice catalog from GET /v1/voices (public), after a "Project Default" option. */
      async getVoices(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
        const credentials = await this.getCredentials("callHumanApi");
        const baseUrl = String(credentials.baseUrl ?? "https://api.callhuman.es").replace(/\/$/, "");
        const res = (await this.helpers.httpRequestWithAuthentication.call(this, "callHumanApi", { method: "GET", url: `${baseUrl}/v1/voices`, json: true })) as {
          voices: { id: string; name: string; gender: string | null; description: string }[];
        };
        const gender = (g: string | null) => (g === "female" ? " (Female)" : g === "male" ? " (Male)" : "");
        return [
          { name: "Project Default", value: "", description: "The voice set in your project Settings" },
          ...res.voices.map((v) => ({ name: `${v.name}${gender(v.gender)}`, value: v.id, description: v.description })),
        ];
      },
    },
  };

  // The resume webhook lives only while one execution waits, and n8n creates and removes it
  // itself: there is nothing to register with CallHuman, so these hooks have nothing to do.
  webhookMethods = {
    default: {
      async checkExists(): Promise<boolean> {
        return true;
      },
      async create(): Promise<boolean> {
        return true;
      },
      async delete(): Promise<boolean> {
        return true;
      },
    },
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const operation = String(this.getNodeParameter("operation", 0, "callAndWait"));
    const credentials = await this.getCredentials("callHumanApi");
    const baseUrl = String(credentials.baseUrl ?? "https://api.callhuman.es").replace(/\/$/, "");

    if (operation === "cancelCall") {
      const items = this.getInputData();
      const canceled: INodeExecutionData[] = [];
      for (let i = 0; i < items.length; i++) {
        const callId = String(this.getNodeParameter("callId", i)).trim();
        let failure: NodeOperationError | NodeApiError | null = null;
        if (!/^call_[A-Za-z0-9]+$/.test(callId)) {
          failure = new NodeOperationError(this.getNode(), `Invalid Call ID "${callId}". Expected an ID like call_x9f2k.`, { itemIndex: i });
        } else {
          try {
            const result = (await this.helpers.httpRequestWithAuthentication.call(this, "callHumanApi", {
              method: "POST" as IHttpRequestMethods,
              url: `${baseUrl}/v1/calls/${encodeURIComponent(callId)}/cancel`,
              json: true,
            })) as IDataObject;
            canceled.push({ json: result, pairedItem: { item: i } });
          } catch (error) {
            failure = apiError(this, error);
          }
        }
        if (failure) {
          // "Continue on fail": the failed item goes out with its error and the rest are still cancelled.
          if (!this.continueOnFail()) throw failure;
          canceled.push({ json: { error: failure.message }, pairedItem: { item: i } });
        }
      }
      return [canceled];
    }

    // One call per execution (the workflow waits for it), using the first item.
    const parameters: NodeParameters = { operation, options: this.getNodeParameter("options", 0, {}) as NodeParameters["options"] };
    const outputs = configuredOutputs(parameters).map((): INodeExecutionData[] => []);

    let options;
    try {
      options = toApiOptions(parameters);
    } catch (error) {
      throw new NodeOperationError(this.getNode(), (error as Error).message);
    }

    const extra = this.getNodeParameter("additionalFields", 0, {}) as {
      answerMode?: string;
      callerId?: string;
      voice?: string;
      answerSeconds?: number;
      retries?: number;
      retryDelaySeconds?: number;
      metadata?: string | IDataObject;
    };
    let metadata: IDataObject = {};
    if (extra.metadata) {
      try {
        metadata = typeof extra.metadata === "string" ? (JSON.parse(extra.metadata) as IDataObject) : extra.metadata;
      } catch {
        throw new NodeOperationError(this.getNode(), "Metadata must be a JSON object, e.g. {\"booking_id\": \"bk_1042\"}");
      }
    }

    // Carries this execution's resume token: only this execution can be resumed with it.
    const webhookUrl = String(this.evaluateExpression("{{ $execution.resumeUrl }}", 0));
    if (!webhookUrl.startsWith("https://") && baseUrl === "https://api.callhuman.es") {
      throw new NodeOperationError(
        this.getNode(),
        "CallHuman can't reach this n8n to send the answer back: its webhook URL isn't public https.",
        { description: `Current URL: ${webhookUrl.split("?")[0]}. Use n8n Cloud, or set WEBHOOK_URL to a public https address (e.g. a tunnel) for self-hosted n8n.` },
      );
    }

    const body: IDataObject = {
      to: String(this.getNodeParameter("phone", 0)).replace(/[\s().-]/g, ""),
      message: this.getNodeParameter("message", 0),
      language: this.getNodeParameter("language", 0),
      webhook_url: webhookUrl,
      metadata,
    };
    if (options.length) body.options = options;
    if (extra.voice) body.voice = extra.voice;
    if (extra.callerId) body.hide_caller_id = extra.callerId === "hide";
    if (extra.answerMode && options.length) body.answer_mode = extra.answerMode;
    if (extra.answerSeconds !== undefined) body.answer_seconds = extra.answerSeconds;
    if (extra.retries !== undefined) body.retries = extra.retries;
    if (extra.retryDelaySeconds !== undefined) body.retry_delay_seconds = extra.retryDelaySeconds;

    let created: { id: string };
    try {
      created = await this.helpers.httpRequestWithAuthentication.call(this, "callHumanApi", {
        method: "POST" as IHttpRequestMethods,
        url: `${baseUrl}/v1/calls`,
        body,
        json: true,
      });
    } catch (error) {
      throw apiError(this, error);
    }

    // Wait for the result. If it never comes (e.g. n8n was unreachable), continue via "No answer".
    const retries = extra.retries ?? (options.length ? 2 : 0);
    const delay = extra.retryDelaySeconds ?? 300;
    const waitSeconds = retries * delay + 15 * 60 + 3 * 60 * 60;
    await this.putExecutionToWait(new Date(Date.now() + waitSeconds * 1000));

    outputs[outputs.length - 1] = [
      { json: { id: created.id, status: "timeout", option_id: null, option_label: null, answer_method: null, answer_transcript: null, metadata }, pairedItem: { item: 0 } },
    ];
    return outputs;
  }

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const body = this.getBodyData() as { id?: unknown };
    if (typeof body.id !== "string" || !/^call_[A-Za-z0-9]+$/.test(body.id)) {
      return { webhookResponse: { ok: false, error: "missing call id" } };
    }

    // Don't trust the body: read the result from the API with this node's API key.
    const credentials = await this.getCredentials("callHumanApi");
    const baseUrl = String(credentials.baseUrl ?? "https://api.callhuman.es").replace(/\/$/, "");
    let result: CallResult;
    try {
      result = await this.helpers.httpRequestWithAuthentication.call(this, "callHumanApi", {
        method: "GET" as IHttpRequestMethods,
        url: `${baseUrl}/v1/calls/${body.id}`,
        json: true,
      });
    } catch {
      return { webhookResponse: { ok: false, error: "unknown call" } };
    }
    if (!FINAL_STATUSES.includes(result.status)) return { webhookResponse: { ok: true, waiting: true } };

    const parameters: NodeParameters = { options: this.getNodeParameter("options", {}) as NodeParameters["options"] };
    const outputs = configuredOutputs(parameters).map((): INodeExecutionData[] => []);
    outputs[outputIndex(parameters, result)] = [{ json: result as unknown as IDataObject, pairedItem: { item: 0 } }];
    return { workflowData: outputs, webhookResponse: { ok: true } };
  }
}

/** API errors keep CallHuman's message (it says how to fix it). */
function apiError(ctx: IExecuteFunctions, error: unknown) {
  const e = error as { response?: { body?: { error?: { code?: string; message?: string } } }; description?: string };
  const apiErrorBody = e.response?.body?.error;
  return new NodeApiError(ctx.getNode(), error as JsonObject, {
    message: apiErrorBody?.message ?? "CallHuman couldn't place the call",
    description: apiErrorBody?.code ? `Code: ${apiErrorBody.code}. How to fix it: https://www.callhuman.es/docs/errors#${apiErrorBody.code}` : undefined,
  });
}
