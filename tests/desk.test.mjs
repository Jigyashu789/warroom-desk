// Tests for WarRoom Desk's rules, page operations and assistant actions.
// Run from the site folder: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";

// Pin today, before the page loads.
globalThis.__WARROOM_TODAY__ = "2026-12-08";

/** A tiny element stand-in: enough for the page's rendering code. */
class FakeElement {
  constructor(tag) { this.tag = tag; this.children = []; this.textContent = ""; this.value = ""; this.hidden = false; this.attributes = {}; this.handlers = {}; this.dataset = {}; this.style = {setProperty() {}}; this.classes = new Set(); this.classList = {toggle: (name, on) => (on ? this.classes.add(name) : this.classes.delete(name))}; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(name, handler) { this.handlers[name] = handler; }
}
const elements = new Map();
globalThis.document = {
  getElementById(id) { if (!elements.has(id)) { elements.set(id, new FakeElement(id)); } return elements.get(id); },
  createElement(tag) { return new FakeElement(tag); },
  createElementNS(ns, tag) { return new FakeElement(tag); },
};
elements.set("desk-facts", Object.assign(new FakeElement("div"), {textContent: "The desk does not send emails."}));

const { App } = await import("../js/app.js");
const { DeskClock, DeskRules } = await import("../js/desk-rules.js");
const { registerActions } = await import("../site-actions.js");
const { AssistantMount } = await import("../site.js");

const actions = new Map();
registerActions({ register(definition) { actions.set(definition.name, definition); } });

test("dates: labels, arithmetic and real-date checks", () => {
  assert.equal(DeskClock.label("2026-12-08"), "Tue, Dec 8, 2026");
  assert.equal(DeskClock.addDays("2026-12-30", 3), "2027-01-02");
  assert.equal(DeskClock.daysBetween("2026-12-08", "2026-12-05"), -3);
  assert.equal(DeskClock.dayNumber("2026-02-30"), null);
});

test("state: demo desk counts and timings", () => {
  const state = App.page.getState();
  assert.equal(state.today.date, "2026-12-08");
  assert.equal(state.today.label, "Tue, Dec 8, 2026");
  assert.equal(state.summary.open, 7);
  assert.equal(state.summary.closed, 1);
  // WR-001 (-3), WR-003 (-1) are overdue; WR-004 is due today.
  assert.equal(state.summary.overdue, 2);
  assert.equal(state.issues.find((i) => i.id === "WR-001").timing, "Overdue by 3 days");
  assert.equal(state.issues.find((i) => i.id === "WR-003").timing, "Overdue by 1 day");
  assert.equal(state.issues.find((i) => i.id === "WR-004").timing, "Due today");
  // Due within 7 days and not overdue: WR-004 (0), WR-002 (1), WR-005 (5).
  assert.equal(state.summary.dueInNext7Days, 3);
  assert.equal(state.summary.openByOwner["Ravi Kumar"], 2);
  assert.equal(state.pageFacts, "The desk does not send emails.");
  assert.equal(document.getElementById("count-overdue").textContent, "2");
});

test("report: risk ranking, workload, ageing and areas", async () => {
  const report = await actions.get("get_desk_report").execute({});
  // WR-001: High (3) x (1 + 3/2) + 2 escalated = 9.5. WR-004: High, due today: 3 + 1 = 4.
  // WR-002: High, due tomorrow: 3 + 1 = 4 (later due date, so after WR-004). WR-003: Medium x 1.5 = 3.
  assert.deepEqual(report.topRisks.map((r) => [r.id, r.score]), [["WR-001", 9.5], ["WR-004", 4], ["WR-002", 4], ["WR-003", 3], ["WR-005", 2]]);
  assert.deepEqual(report.topRisks[0].reasons, ["High priority", "overdue by 3 days", "escalated"]);
  assert.deepEqual(report.escalatedOpen, ["WR-001"]);
  const maintenance = report.openByArea.find((row) => row.area === "Maintenance");
  assert.deepEqual([maintenance.open, maintenance.overdue], [2, 1]);
  assert.deepEqual(report.ownerWorkload[0], {owner: "Ravi Kumar", open: 2, overdue: 1, high: 1});
  // Raised 9, 4, 6, 2, 3, 1, 1 days ago.
  assert.deepEqual(report.openIssueAge.map((row) => row.open), [3, 3, 1, 0]);
  // WR-008 raised day -12, closed day -6.
  assert.equal(report.averageDaysToClose, 6);
  assert.equal(document.getElementById("count-escalated").textContent, "1");
});

test("escalation: flags, history, refusals", async () => {
  const result = await actions.get("update_issue").execute({id: "WR-003", escalated: true});
  assert.equal(result.ok, true);
  assert.equal(result.issue.escalated, true);
  assert.equal(result.issue.history.at(-1).what, "Escalated to the Plant Head");
  assert.equal((await actions.get("update_issue").execute({id: "WR-003", escalated: true})).ok, false);
  const back = await actions.get("update_issue").execute({id: "WR-003", escalated: false});
  assert.equal(back.issue.history.at(-1).what, "Escalation withdrawn");
  const report = await actions.get("get_desk_report").execute({});
  assert.deepEqual(report.escalatedOpen, ["WR-001"]);
});

test("raise_issue: adds an issue, renders it, refuses bad input without change", async () => {
  const before = App.page.getState();
  const bad = [
    {title: "ab", area: "Safety", owner: "Suresh", priority: "High", due: "2026-12-10"},
    {title: "Oil leak", area: "Kitchen", owner: "Suresh", priority: "High", due: "2026-12-10"},
    {title: "Oil leak", area: "Safety", owner: " ", priority: "High", due: "2026-12-10"},
    {title: "Oil leak", area: "Safety", owner: "Suresh", priority: "Urgent", due: "2026-12-10"},
    {title: "Oil leak", area: "Safety", owner: "Suresh", priority: "High", due: "2026-12-07"},
    {title: "Oil leak", area: "Safety", owner: "Suresh", priority: "High", due: "2027-06-07"},
    {title: "Oil leak", area: "Safety", owner: "Suresh", priority: "High", due: "2026-13-01"},
  ];
  for (const input of bad) {
    const result = await actions.get("raise_issue").execute(input);
    assert.equal(result.ok, false, JSON.stringify(input));
  }
  assert.deepEqual(App.page.getState(), before);
  // Limits accepted: due today, and 180 days ahead.
  const result = await actions.get("raise_issue").execute({title: "  Oil leak near   raw mill gearbox ", area: "Safety", owner: "Suresh Patil", priority: "High", due: "2026-12-08", notes: "Seen on night shift"});
  assert.equal(result.ok, true);
  assert.equal(result.issue.id, "WR-009");
  assert.equal(result.issue.title, "Oil leak near raw mill gearbox");
  assert.equal(result.version, before.version + 1);
  const far = await actions.get("raise_issue").execute({title: "Annual shutdown plan", area: "Maintenance", owner: "Ravi Kumar", priority: "Low", due: "2027-06-06"});
  assert.equal(far.ok, true);
  const rows = document.getElementById("issue-rows").children.map((row) => row.children[0].textContent);
  assert.ok(rows.includes("WR-009"));
});

test("update_issue: changes only given fields and refuses closed or unknown issues", async () => {
  const result = await actions.get("update_issue").execute({id: "WR-002", owner: "Arjun Rao", due: "2026-12-12"});
  assert.equal(result.ok, true);
  assert.deepEqual(result.changed, ["owner", "due"]);
  assert.deepEqual(result.issue.history.slice(-2).map((h) => h.what), ["Owner changed from Anita Desai to Arjun Rao", "Due date moved from 2026-12-09 to 2026-12-12"]);
  assert.equal(result.issue.priority, "High");
  assert.equal((await actions.get("update_issue").execute({id: "WR-008", owner: "X Y"})).ok, false);
  assert.equal((await actions.get("update_issue").execute({id: "WR-999", owner: "X Y"})).ok, false);
  assert.equal((await actions.get("update_issue").execute({id: "WR-002"})).ok, false);
});

test("close_issue: dialog details, refusals, and closing", async () => {
  const content = AssistantMount.dialogContent({action: "close_issue", origin: "http://localhost:8080", effect: "irreversible", arguments: {id: "WR-004", closingNote: " New guard fitted "}});
  assert.equal(content.refusal, undefined);
  assert.equal(content.details.Issue, "WR-004 — Missing guard on conveyor BC-7 tail pulley");
  assert.equal(content.details["Closing note"], "New guard fitted");
  assert.equal(content.confirm, "Close the issue");
  const refused = AssistantMount.dialogContent({action: "close_issue", origin: "x", effect: "irreversible", arguments: {id: "WR-008", closingNote: "done again"}});
  assert.match(refused.refusal, /already closed/);
  assert.equal(AssistantMount.dialogContent({action: "close_issue", origin: "x", effect: "irreversible", arguments: {id: "WR-004", closingNote: "ok"}}).refusal.includes("5 characters"), true);
  const result = await actions.get("close_issue").execute({id: "WR-004", closingNote: "New guard fitted and checked"});
  assert.equal(result.ok, true);
  assert.equal(result.issue.status, "Closed");
  assert.equal(result.issue.closedOn, "2026-12-08");
  assert.equal(result.issue.history.at(-1).what, "Closed: New guard fitted and checked");
  assert.equal((await actions.get("close_issue").execute({id: "WR-004", closingNote: "again please"})).ok, false);
});

test("publish_minutes: version check, dialog, frozen record", async () => {
  const state = App.page.getState();
  const stale = await actions.get("publish_minutes").execute({meeting: "Daily War Room", attendees: ["Plant Head"], expectedVersion: state.version - 1});
  assert.equal(stale.ok, false);
  assert.equal((await actions.get("publish_minutes").execute({meeting: "Daily War Room", attendees: ["Plant Head"], expectedVersion: state.version + 1})).ok, false);
  assert.equal((await actions.get("publish_minutes").execute({meeting: "Daily War Room", attendees: [], expectedVersion: state.version})).ok, false);
  const args = {meeting: " Daily War Room ", attendees: ["Plant Head", " Ravi Kumar ", "Plant Head"], expectedVersion: state.version};
  const content = AssistantMount.dialogContent({action: "publish_minutes", origin: "x", effect: "irreversible", arguments: args});
  assert.equal(content.details.Attendees, "Plant Head, Ravi Kumar");
  assert.equal(content.details["Open issues"], `${state.summary.open} (${state.summary.overdue} overdue)`);
  const result = await actions.get("publish_minutes").execute(args);
  assert.equal(result.ok, true);
  assert.equal(result.minutes.id, "MOM-001");
  assert.equal(result.minutes.open.length, state.summary.open);
  assert.ok(result.minutes.closed.some((i) => i.id === "WR-004"));
  assert.equal(App.page.getState().minutes.length, 1);
  assert.equal(document.getElementById("minutes-empty").hidden, true);
});

test("actions: names match the manifest and schemas use only allowed keywords", async () => {
  const { readFile } = await import("node:fs/promises");
  const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  assert.deepEqual([...actions.keys()].sort(), [...manifest.actions.agentTools].sort());
  const allowed = new Set(["type", "properties", "required", "additionalProperties", "items", "enum", "minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "format", "title", "description", "default"]);
  const walk = (schema) => {
    for (const [key, value] of Object.entries(schema)) {
      assert.ok(allowed.has(key) || key.startsWith("x-"), key);
      if (key === "properties") { Object.values(value).forEach(walk); }
      if (key === "items") { walk(value); }
    }
  };
  for (const definition of actions.values()) {
    walk(definition.inputSchema);
    assert.ok(["read", "write", "irreversible"].includes(definition.effect));
  }
  assert.ok(Object.keys(AssistantMount.DIALOGS).every((name) => actions.get(name).effect === "irreversible"));
});
