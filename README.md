# n8n-nodes-callhuman

Call a person from an n8n workflow, read them a message, and **continue down a different branch for each answer**. They answer by pressing a key or, in the voice answer modes, in their own words (“yes, we’ll be there, don’t cancel it” → Confirm).

![A workflow with the CallHuman node: one output per option, plus No answer](https://www.callhuman.es/docs/n8n/workflow.webp)

No webhooks, Wait or Switch nodes to set up: the node places the call, pauses the execution while the phone rings, and resumes it down the branch of the option the person chose.

**Hear what a call sounds like:** a booking confirmation answered [by voice](https://www.callhuman.es/demo) or [by keypress](https://www.callhuman.es/demo?mode=keypad), in English or [Spanish](https://www.callhuman.es/demo?lang=es), and a [verification code](https://www.callhuman.es/demo?example=otp). Recorded with the same voice and words as a real call.

[CallHuman](https://www.callhuman.es) is an API for **transactional calls**: booking confirmations, approvals, verification codes and on-call alerts. Every call comes from a real phone number (your own dedicated number on higher plans, or CallHuman’s regional EU/US shared numbers on entry plans).

## Install

**Self-hosted n8n:** go to **Settings → Community nodes → Install**, and enter:

```text
n8n-nodes-callhuman
```

**n8n Cloud** only lists community nodes verified by n8n. This node is in n8n's verification review; once it's verified, you'll find it by searching "CallHuman" in the nodes panel. Until then, n8n Cloud users can get the same result with built-in nodes (HTTP Request, Wait and Switch): see the [n8n Cloud section of the guide](https://www.callhuman.es/docs/n8n#n8n-cloud).

## Credentials

Create an API key in your [CallHuman dashboard](https://www.callhuman.es/app) under **Developers → API keys**, then in n8n: **Credentials → New → CallHuman API** and paste it. n8n checks the key when you save.

You need an active CallHuman plan and a phone number to place calls.

## The node: Call and wait for answer

<img src="https://www.callhuman.es/docs/n8n/node.webp" alt="CallHuman node settings" width="380" align="right" />

| Field | What to enter |
|---|---|
| **Phone Number** | International E.164 format, e.g. `+34600111222` (30 supported countries across Europe, the US, and Canada; see [Phone numbers & supported countries](https://www.callhuman.es/docs/phone-numbers)). Usually mapped from a previous node. |
| **Message** | What we read when they answer. Wrap sensitive values like OTP codes or PINs in `[[...]]` (e.g. `Your code is [[4 8 2 9]]`) to speak them aloud while hiding them from CallHuman’s logs — see [Redacting sensitive data](https://www.callhuman.es/docs/redacting-sensitive-data). |
| **Language** | 19 spoken languages & regional accents across Europe and the Americas (English US/UK, Spanish Spain/LatAm, French France/Canada, Portuguese Portugal/Brazil, German, Italian, Dutch, Polish, Swedish, Danish, Norwegian, Finnish, Catalan, Czech, Turkish). |
| **Options** | One per answer: a **Label** (read as “Confirm, press 1”, “Press 1 or say Confirm” or “Say Confirm”, depending on the answer mode), an optional **ID** (returned as `option_id`) and an optional **Reply** said back before hanging up. An option can have **Sub-options** to open a submenu (one level; 0, or saying “back” in the voice modes, returns). Your plan sets how many answers a call can offer. |
| **Additional Fields** | **Answer Mode** (keypad only, keypad and voice, or voice only; *Project Default* uses your Settings), **Caller ID** (show or hide the number), **Voice** (from `GET /v1/voices`), **Time to Answer** (5–10 s), **Retries** (0–5) and **Retry Delay** (60–3600 s) if nobody answers, it’s busy or voicemail; **Metadata** returned with the result. |

**Outputs:** one per answer, named by its label (answers inside a submenu too), plus **No answer** (not answered, voicemail, failed, or answered without choosing). Without options it’s a one-way message (e.g. a code) with **Done** and **No answer**.

Each branch receives the result:

```json
{ "id": "call_x9f2k", "status": "answered", "option_id": "late_15", "option_label": "15 minutes", "answer_method": "voice", "answer_transcript": "we're running about fifteen minutes late", "metadata": { "booking_id": "bk_1042" } }
```

### Cancel a call

Select the **Cancel Call** operation and pass a `call_…` ID to immediately stop a queued call (including one waiting between retries) or hang up an active call without retrying (`POST /v1/calls/{id}/cancel`). Canceled unanswered calls do not count towards your quota.

<br clear="right" />

## Templates

Import from **Workflows → Import from file / URL**:

| Template | What it does |
|---|---|
| [Reconfirm a booking](https://www.callhuman.es/n8n/templates/reconfirm-booking.json) | Confirm, cancel or running late; updates the booking sheet, tells the floor on Slack and texts the guest if nobody answers |
| [Read a verification code](https://www.callhuman.es/n8n/templates/voice-otp.json) | One-way message, no retries, code never stored; falls back to SMS |
| [Approve by phone](https://www.callhuman.es/n8n/templates/approval.json) | Payments over 1,000 € need a yes by phone; logs who approved and when, and expires with no answer |
| [On-call alert with escalation](https://www.callhuman.es/n8n/templates/on-call-alert.json) | Fast retries, then the backup person, then the whole Slack channel |

## Requirements

- n8n 1.x or 2.x. CallHuman must reach your n8n over **public https** to send the answer back: n8n Cloud works as is; for self-hosted n8n set `WEBHOOK_URL` to a public https address.
- If the result never arrives (n8n unreachable), the execution continues through **No answer** after the call’s last possible attempt plus 3 hours.

## Links

- [Demo: hear a call](https://www.callhuman.es/demo) · [n8n guide](https://www.callhuman.es/docs/n8n) · [Redacting sensitive data](https://www.callhuman.es/docs/redacting-sensitive-data) · [Phone numbers & countries](https://www.callhuman.es/docs/phone-numbers) · [Languages](https://www.callhuman.es/docs/languages) · [API reference](https://www.callhuman.es/docs/api-reference) · [Allowed calls](https://www.callhuman.es/docs/allowed-use)
- Support: hello@callhuman.es

## License

MIT
