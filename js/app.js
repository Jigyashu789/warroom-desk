// WarRoom Desk page script. It keeps one page object, App.page, that the page's own
// buttons and forms and the assistant's actions both call, so both follow one set of rules.
import { DeskClock, DeskLists, DeskRules } from "./desk-rules.js";

/**
 * Keeps the desk's records in this browser's storage, or in memory where there is none.
 */
class DeskStore {
  static KEY = "warroom-desk.v1";

  /**
   * Return the browser's storage, or null when it is missing or refuses access.
   */
  static storage() {
    try {
      if (typeof localStorage !== "undefined") {
        return localStorage;
      }
    } catch (error) {
      console.warn("Browser storage is not available; the desk keeps records in memory.", error);
    }
    return null;
  }

  /**
   * Load the saved records, or null when nothing usable is saved.
   */
  static load() {
    const storage = DeskStore.storage();
    if (!storage) {
      return null;
    }
    try {
      const data = JSON.parse(storage.getItem(DeskStore.KEY) || "null");
      if (data && Array.isArray(data.issues) && Array.isArray(data.minutes)) {
        return data;
      }
    } catch (error) {
      console.warn("Saved desk records could not be read; starting from the demo records.", error);
    }
    return null;
  }

  /**
   * Save the records.
   */
  static save(data) {
    const storage = DeskStore.storage();
    if (!storage) {
      return;
    }
    try {
      storage.setItem(DeskStore.KEY, JSON.stringify(data));
    } catch (error) {
      console.warn("The desk could not save to browser storage.", error);
    }
  }

  /**
   * Make fresh demo records.
   */
  static demo() {
    return {
      version: 1,
      nextIssue: 9,
      nextMinutes: 1,
      issues: DeskRules.demoIssues(DeskClock.today()),
      minutes: [],
    };
  }
}

/**
 * The desk: its records and every operation on them.
 */
class Desk {
  constructor(data) {
    this.data = data;
  }

  /**
   * Find an issue by id.
   */
  find(id) {
    return this.data.issues.find((issue) => issue.id === id) || null;
  }

  /**
   * Return a plain copy of one issue with its timing against today.
   */
  view(issue, today) {
    const copy = {...issue};
    copy.dueLabel = DeskClock.label(issue.due);
    copy.timing = DeskRules.timing(issue, today);
    copy.overdue = issue.status === "Open" && DeskClock.daysBetween(today, issue.due) < 0;
    return copy;
  }

  /**
   * The ids of every issue, for the actions' schemas.
   */
  issueIds() {
    return this.data.issues.map((issue) => issue.id);
  }

  /**
   * Return the desk as plain data: today, counts, every issue and the minutes.
   */
  getState() {
    const today = DeskClock.today();
    const issues = this.data.issues.map((issue) => this.view(issue, today));
    const open = issues.filter((issue) => issue.status === "Open");
    const byOwner = {};
    for (const issue of open) {
      byOwner[issue.owner] = (byOwner[issue.owner] || 0) + 1;
    }
    return {
      today: {date: today, label: DeskClock.label(today)},
      version: this.data.version,
      areas: [...DeskLists.AREAS],
      priorities: [...DeskLists.PRIORITIES],
      latestDueDate: DeskClock.addDays(today, DeskLists.LONGEST_DUE_DAYS),
      summary: {
        open: open.length,
        overdue: open.filter((issue) => issue.overdue).length,
        dueInNext7Days: open.filter((issue) => !issue.overdue && DeskClock.daysBetween(today, issue.due) <= 7).length,
        closed: issues.length - open.length,
        openByOwner: byOwner,
      },
      issues: issues,
      minutes: this.data.minutes.map((entry) => JSON.parse(JSON.stringify(entry))),
    };
  }

  /**
   * Raise a new issue.
   */
  addIssue(input) {
    const today = DeskClock.today();
    const check = DeskRules.checkNewIssue(input, today);
    if (!check.ok) {
      return check;
    }
    const issue = {
      id: `WR-${String(this.data.nextIssue).padStart(3, "0")}`,
      ...check.values,
      raisedOn: today,
      status: "Open",
      closedOn: "",
      closingNote: "",
    };
    this.data.nextIssue += 1;
    this.data.issues.push(issue);
    this.data.version += 1;
    return {ok: true, issue: this.view(issue, today), version: this.data.version};
  }

  /**
   * Change an open issue's owner, due date, priority or notes.
   */
  updateIssue(input) {
    const today = DeskClock.today();
    const issue = this.find(input.id);
    const check = DeskRules.checkUpdate(issue, input, today);
    if (!check.ok) {
      return check;
    }
    Object.assign(issue, check.changes);
    this.data.version += 1;
    return {ok: true, issue: this.view(issue, today), changed: Object.keys(check.changes), version: this.data.version};
  }

  /**
   * Check closing an issue, changing nothing. Used before the confirmation dialog too.
   */
  checkClose(input) {
    const issue = this.find(input.id);
    const check = DeskRules.checkClose(issue, input);
    if (!check.ok) {
      return check;
    }
    return {ok: true, issue: this.view(issue, DeskClock.today()), note: check.note};
  }

  /**
   * Close an open issue with a closing note. The page has no way to reopen it.
   */
  closeIssue(input) {
    const check = this.checkClose(input);
    if (!check.ok) {
      return check;
    }
    const issue = this.find(input.id);
    issue.status = "Closed";
    issue.closedOn = DeskClock.today();
    issue.closingNote = check.note;
    this.data.version += 1;
    return {ok: true, issue: this.view(issue, issue.closedOn), version: this.data.version};
  }

  /**
   * Work out what the minutes would record, changing nothing.
   */
  checkMinutes(input) {
    const today = DeskClock.today();
    const openIssues = this.data.issues.filter((issue) => issue.status === "Open");
    const check = DeskRules.checkMinutes(input, this.data.version, openIssues.length);
    if (!check.ok) {
      return check;
    }
    const last = this.data.minutes[this.data.minutes.length - 1];
    const since = last ? last.publishedOn : "";
    const closed = this.data.issues.filter((issue) => issue.status === "Closed" && (!since || issue.closedOn >= since));
    const raised = this.data.issues.filter((issue) => !since || issue.raisedOn >= since);
    const open = openIssues
      .map((issue) => this.view(issue, today))
      .sort((a, b) => a.due.localeCompare(b.due));
    return {
      ok: true,
      record: {
        meeting: check.meeting,
        attendees: check.attendees,
        publishedOn: today,
        publishedLabel: DeskClock.label(today),
        sinceLastMinutes: since,
        open: open.map((issue) => ({id: issue.id, title: issue.title, area: issue.area, owner: issue.owner, priority: issue.priority, due: issue.due, timing: issue.timing})),
        overdueCount: open.filter((issue) => issue.overdue).length,
        closed: closed.map((issue) => ({id: issue.id, title: issue.title, closedOn: issue.closedOn, closingNote: issue.closingNote})),
        raised: raised.map((issue) => ({id: issue.id, title: issue.title, owner: issue.owner})),
      },
    };
  }

  /**
   * Publish minutes of meeting: a frozen record that the page cannot edit or delete.
   */
  publishMinutes(input) {
    const check = this.checkMinutes(input);
    if (!check.ok) {
      return check;
    }
    const record = {id: `MOM-${String(this.data.nextMinutes).padStart(3, "0")}`, ...check.record};
    this.data.nextMinutes += 1;
    this.data.minutes.push(record);
    this.data.version += 1;
    return {ok: true, minutes: JSON.parse(JSON.stringify(record)), version: this.data.version};
  }
}

/**
 * The page: renders the desk and wires its buttons and forms to the desk's operations.
 */
export class App {
  static page = null;

  /**
   * Create the page object once, render it and wire the page's own controls.
   */
  static start() {
    const desk = new Desk(DeskStore.load() || DeskStore.demo());
    App.page = new DeskPage(desk);
    App.page.render();
    App.page.wire();
    return App.page;
  }
}

/**
 * The page object the assistant's actions and the page's controls share.
 */
class DeskPage {
  constructor(desk) {
    this.desk = desk;
    this.el = {};
    for (const id of DeskPage.IDS) {
      this.el[id] = document.getElementById(id);
    }
    this.filter = "open";
  }

  static IDS = [
    "today-label", "count-open", "count-overdue", "count-week", "count-closed",
    "issue-rows", "issue-empty", "filter-open", "filter-overdue", "filter-closed", "filter-all",
    "raise-form", "raise-title", "raise-area", "raise-owner", "raise-priority", "raise-due", "raise-notes", "raise-message",
    "close-form", "close-id", "close-note", "close-message",
    "minutes-form", "minutes-meeting", "minutes-attendees", "minutes-message", "minutes-list", "minutes-empty",
    "reset-demo", "desk-facts",
  ];

  // ---- Operations shared by the page and the assistant ----

  getState() {
    const state = this.desk.getState();
    const facts = this.el["desk-facts"];
    state.pageFacts = facts ? DeskRules.clean(facts.textContent) : "";
    return state;
  }

  issueIds() {
    return this.desk.issueIds();
  }

  addIssue(input) {
    return this.after(this.desk.addIssue(input), "raise-message");
  }

  updateIssue(input) {
    return this.after(this.desk.updateIssue(input), null);
  }

  checkClose(input) {
    return this.desk.checkClose(input);
  }

  closeIssue(input) {
    return this.after(this.desk.closeIssue(input), "close-message");
  }

  checkMinutes(input) {
    return this.desk.checkMinutes(input);
  }

  publishMinutes(input) {
    return this.after(this.desk.publishMinutes(input), "minutes-message");
  }

  /**
   * After a successful change: save, re-render and clear that panel's old error.
   */
  after(result, messageId) {
    if (result.ok) {
      DeskStore.save(this.desk.data);
      if (messageId && this.el[messageId]) {
        this.el[messageId].textContent = "";
      }
      this.render();
    }
    return result;
  }

  // ---- Rendering ----

  render() {
    const state = this.desk.getState();
    this.text("today-label", `Today: ${state.today.label}`);
    this.text("count-open", String(state.summary.open));
    this.text("count-overdue", String(state.summary.overdue));
    this.text("count-week", String(state.summary.dueInNext7Days));
    this.text("count-closed", String(state.summary.closed));
    this.renderIssues(state);
    this.renderCloseChoices(state);
    this.renderMinutes(state);
    for (const name of ["open", "overdue", "closed", "all"]) {
      const button = this.el[`filter-${name}`];
      if (button) {
        button.setAttribute("aria-pressed", String(this.filter === name));
      }
    }
  }

  text(id, value) {
    if (this.el[id]) {
      this.el[id].textContent = value;
    }
  }

  renderIssues(state) {
    const body = this.el["issue-rows"];
    if (!body) {
      return;
    }
    const order = {High: 0, Medium: 1, Low: 2};
    const shown = state.issues
      .filter((issue) => this.filter === "all"
        || (this.filter === "open" && issue.status === "Open")
        || (this.filter === "overdue" && issue.overdue)
        || (this.filter === "closed" && issue.status === "Closed"))
      .sort((a, b) => (a.status === b.status ? 0 : a.status === "Open" ? -1 : 1)
        || a.due.localeCompare(b.due) || order[a.priority] - order[b.priority]);
    const rows = [];
    for (const issue of shown) {
      const row = document.createElement("tr");
      if (issue.overdue) {
        row.className = "overdue";
      }
      const cells = [
        issue.id,
        issue.title + (issue.notes ? ` — ${issue.notes}` : "") + (issue.closingNote ? ` — Closed: ${issue.closingNote}` : ""),
        issue.area,
        issue.owner,
        issue.priority,
        issue.dueLabel,
        issue.status === "Open" ? issue.timing : `Closed ${DeskClock.label(issue.closedOn)}`,
      ];
      for (const value of cells) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      }
      rows.push(row);
    }
    body.replaceChildren(...rows);
    if (this.el["issue-empty"]) {
      this.el["issue-empty"].hidden = rows.length > 0;
    }
  }

  renderCloseChoices(state) {
    const select = this.el["close-id"];
    if (!select) {
      return;
    }
    const keep = select.value;
    const options = [];
    for (const issue of state.issues) {
      if (issue.status === "Open") {
        const option = document.createElement("option");
        option.value = issue.id;
        option.textContent = `${issue.id} — ${issue.title}`;
        options.push(option);
      }
    }
    select.replaceChildren(...options);
    if (options.some((option) => option.value === keep)) {
      select.value = keep;
    }
  }

  renderMinutes(state) {
    const list = this.el["minutes-list"];
    if (!list) {
      return;
    }
    const items = [];
    for (const record of [...state.minutes].reverse()) {
      const item = document.createElement("li");
      const heading = document.createElement("h4");
      heading.textContent = `${record.id} · ${record.meeting} · ${record.publishedLabel}`;
      const who = document.createElement("p");
      who.textContent = `Attendees: ${record.attendees.join(", ")}`;
      const summary = document.createElement("p");
      summary.textContent = `${record.open.length} open (${record.overdueCount} overdue), ${record.closed.length} closed and ${record.raised.length} raised ${record.sinceLastMinutes ? `since ${DeskClock.label(record.sinceLastMinutes)}` : "so far"}.`;
      const points = document.createElement("ul");
      for (const issue of record.open) {
        const point = document.createElement("li");
        point.textContent = `${issue.id} ${issue.title} — ${issue.owner}, ${issue.timing}`;
        points.append(point);
      }
      for (const issue of record.closed) {
        const point = document.createElement("li");
        point.textContent = `${issue.id} closed ${issue.closedOn}: ${issue.closingNote}`;
        points.append(point);
      }
      item.append(heading, who, summary, points);
      items.push(item);
    }
    list.replaceChildren(...items);
    if (this.el["minutes-empty"]) {
      this.el["minutes-empty"].hidden = items.length > 0;
    }
  }

  // ---- The page's own controls ----

  wire() {
    for (const name of ["open", "overdue", "closed", "all"]) {
      this.el[`filter-${name}`]?.addEventListener("click", this.setFilter.bind(this, name));
    }
    this.el["raise-form"]?.addEventListener("submit", this.onRaise.bind(this));
    this.el["close-form"]?.addEventListener("submit", this.onClose.bind(this));
    this.el["minutes-form"]?.addEventListener("submit", this.onMinutes.bind(this));
    this.el["reset-demo"]?.addEventListener("click", this.onReset.bind(this));
  }

  setFilter(name) {
    this.filter = name;
    this.render();
  }

  show(id, result) {
    this.text(id, result.ok ? "" : result.reason);
  }

  onRaise(event) {
    event.preventDefault();
    const result = this.addIssue({
      title: this.el["raise-title"].value,
      area: this.el["raise-area"].value,
      owner: this.el["raise-owner"].value,
      priority: this.el["raise-priority"].value,
      due: this.el["raise-due"].value,
      notes: this.el["raise-notes"].value,
    });
    this.show("raise-message", result);
    if (result.ok) {
      this.text("raise-message", `Raised ${result.issue.id}.`);
      for (const id of ["raise-title", "raise-owner", "raise-due", "raise-notes"]) {
        this.el[id].value = "";
      }
    }
  }

  onClose(event) {
    event.preventDefault();
    const input = {id: this.el["close-id"].value, closingNote: this.el["close-note"].value};
    const check = this.checkClose(input);
    if (!check.ok) {
      this.show("close-message", check);
      return;
    }
    if (typeof confirm === "function" && !confirm(`Close ${check.issue.id} — ${check.issue.title}? The page cannot reopen it.`)) {
      return;
    }
    const result = this.closeIssue(input);
    this.show("close-message", result);
    if (result.ok) {
      this.text("close-message", `Closed ${result.issue.id}.`);
      this.el["close-note"].value = "";
    }
  }

  onMinutes(event) {
    event.preventDefault();
    const input = {
      meeting: this.el["minutes-meeting"].value,
      attendees: String(this.el["minutes-attendees"].value).split(","),
      expectedVersion: this.desk.data.version,
    };
    const check = this.checkMinutes(input);
    if (!check.ok) {
      this.show("minutes-message", check);
      return;
    }
    if (typeof confirm === "function" && !confirm(`Publish minutes for "${check.record.meeting}"? Published minutes cannot be edited or deleted.`)) {
      return;
    }
    const result = this.publishMinutes(input);
    this.show("minutes-message", result);
    if (result.ok) {
      this.text("minutes-message", `Published ${result.minutes.id}.`);
    }
  }

  onReset() {
    if (typeof confirm === "function" && !confirm("Replace every issue and minutes on this desk with the demo records?")) {
      return;
    }
    const fresh = DeskStore.demo();
    fresh.version = this.desk.data.version + 1;
    this.desk.data = fresh;
    DeskStore.save(fresh);
    this.render();
  }
}

App.start();
