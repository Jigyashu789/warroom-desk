# WarRoom Desk

An open agentic website for a plant's daily **war room meeting**: track issues, owners
and due dates, see what is overdue, close items and publish minutes of meeting, with an
AI agent network that runs in your browser.

Built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) to
the [Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).

## What it does

- **Issue log** with area, owner, priority, due date and live timing ("Overdue by 3 days").
- **Raise, update and close issues** on the page or by asking the assistant.
- **Minutes of meeting**: one click (or one sentence) freezes every open issue, what closed
  and what was raised since the last minutes.
- **Follow-up reminders**: a specialist agent drafts one polite reminder per owner, ready to
  paste into WhatsApp or email.
- **Risk ranking and insights**: animated charts for open issues by area, owner workload and
  issue age, plus a live top-5 risk list (priority × days overdue, escalations).
- **Board view, issue history and escalation**: switch between list and board, open any
  issue to see its full change history, and escalate it to the Plant Head.
- **Liquid-glass interface**: frosted, light-catching glass panels over an animated colour
  field, with count-up numbers, drawn charts and smooth transitions (reduced-motion aware).

## The agent network

`warroom_desk.hocon` (source) → `warroom_desk.network.json` (published, Neuro SAN data model).

| Agent | Job |
| --- | --- |
| `warroom_desk_assistant` (front agent) | Answers from the desk, raises, updates, escalates and closes issues, publishes minutes, delegates to the specialists |
| `risk_analyst` | Reads the analytics, ranks risks with reasons, flags overloaded owners, suggests next steps; never changes anything |
| `followup_drafter` | Reads the desk and drafts per-owner reminders; never changes anything |

Site actions (`site-actions.js`), each wrapping the same function the page's own forms use:

| Action | Effect | Wraps |
| --- | --- | --- |
| `get_desk_state` | read | `App.page.getState()` |
| `get_desk_report` | read | `App.page.getReport()` |
| `raise_issue` | write | `App.page.addIssue()` |
| `update_issue` | write (incl. escalation, logged to history) | `App.page.updateIssue()` |
| `close_issue` | irreversible (confirmation dialog) | `App.page.closeIssue()` |
| `publish_minutes` | irreversible (confirmation dialog, version check) | `App.page.publishMinutes()` |

**Live site:** https://jigyashu789.github.io/warroom-desk/

**Network URL:** `https://jigyashu789.github.io/warroom-desk/warroom_desk` — the folder holding
`agent-manifest.json`, then the network name. Other agent sites can load this network;
they get no site tools, so their assistant points visitors to this page.

## Try it

1. Open the site. Demo issues are dated around today.
2. Under **Ask WarRoom Desk**, open **⚙ AI model settings** and add your own key
   (hosted Otari by default; OpenRouter and other OpenAI-compatible providers work), or
   use **Connect with OpenRouter**.
3. Ask, for example: "What is overdue right now, and who owns each item?" or
   "Draft polite follow-up reminders for the owners of every overdue issue."
4. Afterwards, delete the saved setup in the settings and close the tab.

Your messages and the desk data the assistant reads go to the LLM provider you choose.
Issues and minutes are saved only in this browser (localStorage). **Reset to demo
records** restores the starting data.

## Run locally

Any static server works, for example `python3 -m http.server 8080`, then open
http://127.0.0.1:8080/. ES modules do not run from `file://`.

## Tests

```shell
node --test "tests/*.test.mjs"
```

Covers the date rules, the state reader, the risk/workload/ageing report, escalation and history, every action's refusals and limits, the
confirmation dialog details, the minutes version check and the action schemas.

## Files

| Path | Purpose |
| --- | --- |
| `index.html`, `styles.css` | The page |
| `js/desk-rules.js` | Business rules (no page access) |
| `js/app.js` | Page object `App.page`, rendering and the page's own forms |
| `site-actions.js` | Registers the site actions with the runtime |
| `site.js` | Boots the runtime and shows the confirmation dialogs |
| `warroom_desk.hocon`, `warroom_desk.network.json` | Agent network (source and published) |
| `agent-manifest.json`, `links.json` | Public manifest and peer link map |
| `agent-mcp.json`, `.well-known/` | Discovery metadata |
| `bridge/` | Action bridge page other agent sites load (shares no actions) |
| `runtime/` | Browser runtime from the agentify-website skill (Apache 2.0, unchanged) |

## Limits

- Static hosting; inference is bring-your-own-key, and the provider must allow CORS.
- `write` actions run without a dialog (only `irreversible` ones ask), as in the
  reference runtime.
- The network file, including agent instructions, is public by design.
- Data lives in one browser; there is no sync, sign-in, email or calendar.

## Credits

The `runtime/` folder and the bridge page come from Cognizant AI Lab's
[agentic-web](https://github.com/cognizant-ai-labs/agentic-web) agentify-website skill
(nsDeploy runtime, Apache 2.0). Developed with the help of AI coding tools, as the challenge rules allow.

## License

MIT for the site code (see `LICENSE`); `runtime/` keeps its Apache 2.0 license.
