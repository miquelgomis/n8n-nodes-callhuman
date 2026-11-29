// Generates the workflow templates in templates/*.json (import them in n8n: Workflows → Import from file).
// They double as the screenshots of the docs and the README, so every branch ends in a real node.
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Stable ids, so regenerating the templates doesn't change them.
let counter = 0;
const uuid = () => {
  const h = createHash("sha1").update(`callhuman-template-${counter++}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const node = (name, type, typeVersion, position, parameters, extra = {}) => ({ id: uuid(), name, type, typeVersion, position, ...extra, parameters });

const webhook = (name, path, position = [0, 0]) =>
  node(name, "n8n-nodes-base.webhook", 2, position, { httpMethod: "POST", path, options: {} }, { webhookId: uuid() });

const callHuman = (name, position, parameters) =>
  node(name, "n8n-nodes-callhuman.callHuman", 1, position, { operation: "callAndWait", language: "en", ...parameters }, { webhookId: uuid() });

const slack = (name, position, channel, text) =>
  node(name, "n8n-nodes-base.slack", 2.3, position, { select: "channel", channelId: { __rl: true, value: channel, mode: "name" }, text, otherOptions: {} });

const sms = (name, position, to, message) =>
  node(name, "n8n-nodes-base.twilio", 1, position, { from: "", to, message, options: {} });

const sheetColumn = (id) => ({ id, displayName: id, required: false, defaultMatch: false, display: true, type: "string", canBeUsedToMatch: true });
const sheet = (name, position, operation, value, matchingColumns = []) =>
  node(name, "n8n-nodes-base.googleSheets", 4.5, position, {
    operation,
    documentId: { __rl: true, value: "", mode: "list" },
    sheetName: { __rl: true, value: "", mode: "list" },
    columns: { mappingMode: "defineBelow", value, matchingColumns, schema: Object.keys(value).map(sheetColumn) },
    options: {},
  });

const note = (content, position, width = 520, height = 240) =>
  node("How it works", "n8n-nodes-base.stickyNote", 1, position, { width, height, content });

/** connections({ from: [[to, …] per output] }) */
const connections = (map) =>
  Object.fromEntries(Object.entries(map).map(([from, outputs]) => [from, { main: outputs.map((targets) => targets.map((to) => ({ node: to, type: "main", index: 0 }))) }]));

const workflow = (name, nodes, links) => ({
  name,
  nodes,
  connections: connections(links),
  settings: { executionOrder: "v1" },
  meta: { templateCredsSetupCompleted: false },
});

// ── Reconfirm a booking ─────────────────────────────────────────────────────────
const booking = "$('Booking reminder').item.json.body";
const bookingId = { booking_id: "={{ $json.metadata.booking_id }}" };

const reconfirmBooking = workflow(
  "CallHuman · Reconfirm a booking",
  [
    webhook("Booking reminder", "booking-reminder"),
    callHuman("Call the guest", [320, 0], {
      phone: "={{ $json.body.phone }}",
      message: "=Hi {{ $json.body.name }}, this is La Plaza. You have a table for {{ $json.body.guests }} tonight at {{ $json.body.time }}.",
      options: { option: [
        { label: "Confirm", id: "confirm", reply: "Perfect, see you tonight!" },
        { label: "Cancel", id: "cancel", reply: "Done, your table is cancelled. Thank you for letting us know." },
        { label: "Running late", subOptions: { option: [
          { label: "15 minutes", id: "late_15", reply: "No problem, we'll hold your table." },
          { label: "30 minutes", id: "late_30", reply: "Thank you, we'll hold your table until then." },
        ] } },
      ] },
      additionalFields: { answerMode: "keypad_voice", metadata: "={{ JSON.stringify({ booking_id: $json.body.booking_id }) }}" },
    }),
    sheet("Mark as confirmed", [720, -360], "update", { ...bookingId, status: "Confirmed" }, ["booking_id"]),
    sheet("Mark as cancelled", [720, -180], "update", { ...bookingId, status: "Cancelled" }, ["booking_id"]),
    slack("Free the table", [980, -180], "#floor", `=Table for {{ ${booking}.guests }} at {{ ${booking}.time }} is free tonight ({{ ${booking}.name }} cancelled).`),
    sheet("Note the delay", [720, 45], "update", { ...bookingId, status: "={{ 'Running late: ' + $json.option_label.toLowerCase() }}" }, ["booking_id"]),
    slack("Tell the floor", [980, 45], "#floor", `={{ ${booking}.name }} ({{ ${booking}.time }}) is running late: {{ $('Call the guest').item.json.option_label.toLowerCase() }}.`),
    sms("Text the guest", [720, 270], `={{ ${booking}.phone }}`, `=Hi {{ ${booking}.name }}, we couldn't reach you about your table for {{ ${booking}.guests }} tonight at {{ ${booking}.time }}. Reply YES to keep it.`),
    sheet("Mark as unconfirmed", [980, 270], "update", { booking_id: `={{ ${booking}.booking_id }}`, status: "Unconfirmed" }, ["booking_id"]),
    note(
      "## Reconfirm a booking\nYour booking system POSTs each booking a few hours before:\n`{ \"booking_id\": \"bk_1042\", \"phone\": \"+34600111222\", \"name\": \"Ana\", \"guests\": 4, \"time\": \"9 pm\" }`\n\nThe guest answers by keypress or in their own words. Confirm, cancel and running late update the booking sheet; the floor hears about free tables and delays on Slack. If nobody answers after the retries, the guest gets a text. Needs a plan with at least 4 answers per call.",
      [-40, -460], 560, 300,
    ),
  ],
  {
    "Booking reminder": [["Call the guest"]],
    "Call the guest": [["Mark as confirmed"], ["Mark as cancelled"], ["Note the delay"], ["Note the delay"], ["Text the guest"]],
    "Mark as cancelled": [["Free the table"]],
    "Note the delay": [["Tell the floor"]],
    "Text the guest": [["Mark as unconfirmed"]],
  },
);

// ── Approve by phone ────────────────────────────────────────────────────────────
const invoice = "$('Invoice received').item.json.body";

const approval = workflow(
  "CallHuman · Approve by phone",
  [
    webhook("Invoice received", "invoice-received"),
    node("Over 1,000?", "n8n-nodes-base.if", 2.2, [240, 0], {
      conditions: {
        options: { caseSensitive: true, leftValue: "", typeValidation: "loose", version: 2 },
        conditions: [{ id: uuid(), leftValue: "={{ $json.body.amount }}", rightValue: 1000, operator: { type: "number", operation: "gt" } }],
        combinator: "and",
      },
      looseTypeValidation: true,
      options: {},
    }),
    callHuman("Ask for approval", [500, -120], {
      phone: "={{ $json.body.approver_phone }}",
      message: "=Hi, this is Finance. A payment of {{ $json.body.amount }} euros to {{ $json.body.vendor }} for {{ $json.body.description }} is waiting for your approval.",
      options: { option: [
        { label: "Approve", id: "approve", reply: "Approved. Thank you." },
        { label: "Reject", id: "reject", reply: "Rejected. We'll let the requester know." },
      ] },
      additionalFields: { metadata: "={{ JSON.stringify({ invoice_id: $json.body.invoice_id }) }}" },
    }),
    sheet("Log who approved", [880, -300], "append", {
      invoice_id: `={{ ${invoice}.invoice_id }}`,
      decision: "={{ $json.option_label }}",
      answered_by: "={{ $json.to }}",
      answer_method: "={{ $json.answer_method }}",
      at: "={{ $json.completed_at }}",
    }),
    node("Pay the invoice", "n8n-nodes-base.httpRequest", 4.2, [1140, 0], {
      method: "POST",
      url: `=https://payments.example.com/invoices/{{ ${invoice}.invoice_id }}/pay`,
      options: {},
    }),
    slack("Tell the requester", [880, -120], "#finance", `=Invoice {{ ${invoice}.invoice_id }} ({{ ${invoice}.amount }} € to {{ ${invoice}.vendor }}) was rejected by phone.`),
    sheet("Mark as expired", [880, 60], "update", { invoice_id: `={{ ${invoice}.invoice_id }}`, status: "Expired: not approved" }, ["invoice_id"]),
    note(
      "## Approve by phone\nPOST `{ \"invoice_id\": \"inv_381\", \"amount\": 4200, \"vendor\": \"Acme Supplies\", \"description\": \"office furniture\", \"approver_phone\": \"+34600111222\" }`.\n\nUp to 1,000 € it pays straight away. Above that, the approver hears the amount and the vendor and answers by keypress or voice. Who approved, how and when goes to the sheet. With no answer the invoice expires and is never paid: run it again to ask again.",
      [-40, -480], 560, 300,
    ),
  ],
  {
    "Invoice received": [["Over 1,000?"]],
    "Over 1,000?": [["Ask for approval"], ["Pay the invoice"]],
    "Ask for approval": [["Log who approved"], ["Tell the requester"], ["Mark as expired"]],
    "Log who approved": [["Pay the invoice"]],
  },
);

// ── On-call alert with escalation ───────────────────────────────────────────────
const alert = "$('Alert').item.json.body";

const onCallAlert = workflow(
  "CallHuman · On-call alert with escalation",
  [
    webhook("Alert", "on-call-alert"),
    callHuman("Call the on-call person", [320, 0], {
      phone: "={{ $json.body.phone }}",
      message: "=Production alert: {{ $json.body.summary }}.",
      options: { option: [{ label: "I'm on it", id: "on_it", reply: "Thanks. We'll tell the team you're on it." }, { label: "Escalate", id: "escalate" }] },
      additionalFields: { retries: 3, retryDelaySeconds: 60 },
    }),
    slack("Post: on-call is on it", [720, -200], "#incidents", `=:white_check_mark: On-call is on it: {{ ${alert}.summary }}`),
    callHuman("Call the backup", [720, 100], {
      phone: `={{ ${alert}.backup_phone }}`,
      message: `=Production alert, escalated to you: {{ ${alert}.summary }}.`,
      options: { option: [{ label: "I'm on it", id: "on_it", reply: "Thanks. We'll tell the team." }] },
      additionalFields: { retries: 3, retryDelaySeconds: 60 },
    }),
    slack("Post: backup is on it", [1100, 0], "#incidents", `=:white_check_mark: Backup is on it: {{ ${alert}.summary }}`),
    slack("Page the whole team", [1100, 200], "#incidents", `=<!channel> Nobody acknowledged: {{ ${alert}.summary }}`),
    note(
      "## On-call alert\nPOST `{ \"phone\": \"+34600111222\", \"backup_phone\": \"+34600333444\", \"summary\": \"Checkout is down\" }` from your monitoring.\n\nRetries 3 times, 1 minute apart. If they say \"escalate\" or don't answer, the backup is called. If nobody acknowledges, the whole channel is paged.",
      [-40, -440], 560, 260,
    ),
  ],
  {
    Alert: [["Call the on-call person"]],
    "Call the on-call person": [["Post: on-call is on it"], ["Call the backup"], ["Call the backup"]],
    "Call the backup": [["Post: backup is on it"], ["Page the whole team"]],
  },
);

// ── Read a verification code ────────────────────────────────────────────────────
const voiceOtp = workflow(
  "CallHuman · Read a verification code",
  [
    webhook("Code requested", "voice-code"),
    callHuman("Read the code", [320, 0], {
      phone: "={{ $json.body.phone }}",
      message: "=Your verification code is [[{{ $json.body.code.split('').join(' ') }}]]. Again: [[{{ $json.body.code.split('').join(' ') }}]].",
      options: {},
    }),
    sms("Send the code by SMS", [700, 90], "={{ $('Code requested').item.json.body.phone }}", "=Your verification code is {{ $('Code requested').item.json.body.code }}."),
    note(
      "## Voice verification code\nPOST `{ \"phone\": \"+14155552671\", \"code\": \"4829\" }`.\n\nNo options: a one-way message read once, with no retries, so a code is never read after it expired. The code goes between `[[…]]`: it's spoken but never stored. If nobody answers, it goes by SMS.",
      [-40, -400], 520, 240,
    ),
  ],
  {
    "Code requested": [["Read the code"]],
    "Read the code": [[], ["Send the code by SMS"]],
  },
);

const templates = {
  "reconfirm-booking": reconfirmBooking,
  "voice-otp": voiceOtp,
  approval,
  "on-call-alert": onCallAlert,
};

// Also served by the website: https://www.callhuman.es/n8n/templates/<name>.json
const web = "../../apps/web/public/n8n/templates";
mkdirSync(web, { recursive: true });
for (const [file, wf] of Object.entries(templates)) {
  const json = `${JSON.stringify(wf, null, 2)}\n`;
  writeFileSync(`templates/${file}.json`, json);
  writeFileSync(`${web}/${file}.json`, json);
  console.log(`templates/${file}.json`);
}
