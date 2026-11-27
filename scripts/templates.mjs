// Generates the workflow templates in templates/*.json (import them in n8n: Workflows → Import from file).
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Stable ids, so regenerating the templates doesn't change them.
let counter = 0;
const randomUUID = () => {
  const h = createHash("sha1").update(`callhuman-template-${counter++}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const NODE = "n8n-nodes-callhuman.callHuman";

function workflow(name, trigger, call, branches, extra = { nodes: [], connections: {} }) {
  const outputs = branches.map(([output, node], i) => ({ output, node, y: i * 180 - ((branches.length - 1) * 180) / 2 }));
  return {
    name,
    nodes: [
      { id: randomUUID(), name: trigger.name, type: "n8n-nodes-base.webhook", typeVersion: 2, position: [0, 0], webhookId: randomUUID(), parameters: { httpMethod: "POST", path: trigger.path, options: {} } },
      { id: randomUUID(), name: call.name, type: NODE, typeVersion: 1, position: [320, 0], webhookId: randomUUID(), parameters: call.parameters },
      ...outputs.filter((o) => o.node).map((o) => ({ id: randomUUID(), name: o.node, type: "n8n-nodes-base.noOp", typeVersion: 1, position: [700, o.y], parameters: {} })),
      ...extra.nodes,
      {
        id: randomUUID(), name: "How it works", type: "n8n-nodes-base.stickyNote", typeVersion: 1, position: [-40, -420],
        parameters: { width: 520, height: 260, content: call.note },
      },
    ],
    connections: {
      [trigger.name]: { main: [[{ node: call.name, type: "main", index: 0 }]] },
      [call.name]: { main: outputs.map((o) => (o.node ? [{ node: o.node, type: "main", index: 0 }] : [])) },
      ...extra.connections,
    },
    settings: { executionOrder: "v1" },
    meta: { templateCredsSetupCompleted: false },
  };
}

const templates = {
  "reconfirm-booking": workflow(
    "CallHuman · Reconfirm a booking",
    { name: "New booking", path: "new-booking" },
    {
      name: "Call and wait for answer",
      note: "## Reconfirm a booking\nPOST `{ \"phone\": \"+34600111222\", \"name\": \"Ana\", \"time\": \"8:30 pm\" }` to the webhook.\n\nThe guest answers by keypress or in their own words. Each answer continues down its own branch, also the ones inside **Other options**. Needs a plan with at least 4 answers per call. Replace the placeholder nodes with your booking system.",
      parameters: {
        operation: "callAndWait",
        phone: "={{ $json.body.phone }}",
        message: "=Hi {{ $json.body.name }}! This is La Plaza about your table tonight at {{ $json.body.time }}.",
        language: "en",
        options: { option: [
          { label: "Confirm", id: "confirm", reply: "Perfect, see you tonight!" },
          { label: "Cancel", id: "cancel", reply: "Done, your table is cancelled. Thank you for letting us know." },
          { label: "Other options", subOptions: { option: [
            { label: "Change the time", id: "change_time", reply: "We'll call you back to find another time." },
            { label: "Change the number of guests", id: "change_guests", reply: "We'll call you back to update it." },
          ] } },
        ] },
        additionalFields: { metadata: "={{ JSON.stringify({ booking_id: $json.body.booking_id }) }}" },
      },
    },
    [["Confirm", "Mark as confirmed"], ["Cancel", "Free the table"], ["Change the time", "Call back: new time"], ["Change guests", "Call back: guests"], ["No answer", "Send a reminder email"]],
  ),
  "voice-otp": workflow(
    "CallHuman · Read a verification code",
    { name: "Code requested", path: "voice-code" },
    {
      name: "Read the code",
      note: "## Voice verification code\nPOST `{ \"phone\": \"+14155552671\", \"code\": \"4829\" }`.\n\nNo options: a one-way message read once, with no retries, so a code is never read after it expired. Outputs: **Done** and **No answer**.",
      parameters: {
        operation: "callAndWait",
        phone: "={{ $json.body.phone }}",
        message: "=Your verification code is {{ $json.body.code.split('').join(' ') }}. Again: {{ $json.body.code.split('').join(' ') }}.",
        language: "en",
        options: {},
      },
    },
    [["Done", "Code delivered"], ["No answer", "Fall back to SMS"]],
  ),
  approval: workflow(
    "CallHuman · Approve by phone",
    { name: "Approval needed", path: "approval" },
    {
      name: "Ask for approval",
      note: "## Approve by phone\nPOST `{ \"phone\": \"+34600111222\", \"amount\": \"4,800\", \"vendor\": \"Acme\" }`.\n\nThe approver says \"yes, go ahead\" or presses 1. Use it after a Slack or email request nobody answered.",
      parameters: {
        operation: "callAndWait",
        phone: "={{ $json.body.phone }}",
        message: "=Hi, this is Finance. A payment of {{ $json.body.amount }} euros to {{ $json.body.vendor }} is waiting for your approval.",
        language: "en",
        options: { option: [
          { label: "Approve", id: "approve", reply: "Approved. Thank you." },
          { label: "Reject", id: "reject", reply: "Rejected. We'll let the team know." },
        ] },
      },
    },
    [["Approve", "Pay the invoice"], ["Reject", "Notify the requester"], ["No answer", "Escalate by email"]],
  ),
  "on-call-alert": workflow(
    "CallHuman · On-call alert with escalation",
    { name: "Alert", path: "on-call-alert" },
    {
      name: "Call the on-call person",
      note: "## On-call alert\nPOST `{ \"phone\": \"+34600111222\", \"backup_phone\": \"+34600333444\", \"summary\": \"Checkout is down\" }`.\n\nRetries 3 times, 1 minute apart. If they say \"escalate\" or don't answer, the backup is called.",
      parameters: {
        operation: "callAndWait",
        phone: "={{ $json.body.phone }}",
        message: "=Production alert: {{ $json.body.summary }}.",
        language: "en",
        options: { option: [{ label: "I'm on it", id: "on_it", reply: "Thanks. We'll tell the team you're on it." }, { label: "Escalate", id: "escalate" }] },
        additionalFields: { retries: 3, retryDelaySeconds: 60 },
      },
    },
    [["I'm on it", "Acknowledge the incident"], ["Escalate", null], ["No answer", null]],
    {
      nodes: [
        {
          id: randomUUID(), name: "Call the backup", type: NODE, typeVersion: 1, position: [700, 180], webhookId: randomUUID(),
          parameters: {
            operation: "callAndWait",
            phone: "={{ $('Alert').item.json.body.backup_phone }}",
            message: "=Production alert, escalated to you: {{ $('Alert').item.json.body.summary }}.",
            language: "en",
            options: { option: [{ label: "I'm on it", id: "on_it", reply: "Thanks." }] },
            additionalFields: { retries: 3, retryDelaySeconds: 60 },
          },
        },
        { id: randomUUID(), name: "Backup is on it", type: "n8n-nodes-base.noOp", typeVersion: 1, position: [1040, 100], parameters: {} },
        { id: randomUUID(), name: "Nobody answered", type: "n8n-nodes-base.noOp", typeVersion: 1, position: [1040, 280], parameters: {} },
      ],
      connections: {
        "Call the backup": { main: [[{ node: "Backup is on it", type: "main", index: 0 }], [{ node: "Nobody answered", type: "main", index: 0 }]] },
      },
    },
  ),
};

// Escalate and No answer of the first call both go to the backup.
const alert = templates["on-call-alert"];
alert.connections["Call the on-call person"].main[1] = [{ node: "Call the backup", type: "main", index: 0 }];
alert.connections["Call the on-call person"].main[2] = [{ node: "Call the backup", type: "main", index: 0 }];

// Also served by the website: https://www.callhuman.es/n8n/templates/<name>.json
const web = "../../apps/web/public/n8n/templates";
mkdirSync(web, { recursive: true });
for (const [file, wf] of Object.entries(templates)) {
  const json = `${JSON.stringify(wf, null, 2)}\n`;
  writeFileSync(`templates/${file}.json`, json);
  writeFileSync(`${web}/${file}.json`, json);
  console.log(`templates/${file}.json`);
}
