// WarRoom Desk page script. It keeps one page object, App.page, that the page's own
// buttons and forms and the assistant's actions both call, so both follow one set of rules.
import { DeskClock, DeskLists, DeskRules } from "./desk-rules.js";

/**
 * Keeps the desk's records in this browser's storage, or in memory where there is none.
 */
class DeskStore {
  static KEY = "warroom-desk.v2";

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
   * Return an issue's history list, creating it for records saved before history existed.
   */
  static history(issue) {
    if (!Array.isArray(issue.history)) {
      issue.history = [];
    }
    return issue.history;
  }

  /**
   * Return the desk's analytics.
   */
  getReport() {
    return DeskRules.report(this.data.issues, DeskClock.today());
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
    copy.escalated = Boolean(issue.escalated);
    copy.history = (issue.history || []).map((entry) => ({...entry}));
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
      escalated: false,
      history: [{on: today, what: `Raised, owner ${check.values.owner}`}],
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
    for (const [field, value] of Object.entries(check.changes)) {
      Desk.history(issue).push({on: today, what: DeskRules.describeChange(issue, field, value)});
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
    issue.escalated = false;
    Desk.history(issue).push({on: issue.closedOn, what: `Closed: ${check.note}`});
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

const SVG_NS = "http://www.w3.org/2000/svg";
const AREA_COLORS = {Production: "#ff9f0a", Maintenance: "#ff453a", Quality: "#bf5af2", Safety: "#30d158", Logistics: "#64d2ff", Admin: "#ffd60a"};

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
    this.view = "table";
    this.selected = null;
    this.shownCounts = {};
  }

  static IDS = [
    "today-label", "count-open", "count-overdue", "count-week", "count-closed", "count-escalated",
    "issue-rows", "issue-empty", "filter-open", "filter-overdue", "filter-closed", "filter-all",
    "view-table", "view-board", "table-view", "board-view",
    "col-overdue", "col-week", "col-later", "col-closed", "n-overdue", "n-week", "n-later", "n-closed",
    "area-donut", "area-legend", "owner-bars", "age-bars", "risk-list", "avg-close",
    "drawer", "drawer-close", "drawer-id", "drawer-title", "drawer-meta", "drawer-notes", "drawer-history", "drawer-escalate", "drawer-message",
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

  getReport() {
    return this.desk.getReport();
  }

  addIssue(input) {
    return this.after(this.desk.addIssue(input), "raise-message");
  }

  updateIssue(input) {
    return this.after(this.desk.updateIssue(input), "drawer-message");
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
   * After a successful change: save, re-render and clear that panel's old message.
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

  // ---- Small helpers ----

  text(id, value) {
    if (this.el[id]) {
      this.el[id].textContent = value;
    }
  }

  make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  svg(tag, attributes) {
    const node = typeof document.createElementNS === "function" ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      node.setAttribute(name, String(value));
    }
    return node;
  }

  /**
   * Animate a counter from the number it showed to its new value.
   */
  count(id, value) {
    const node = this.el[id];
    if (!node) {
      return;
    }
    const from = this.shownCounts[id] ?? 0;
    this.shownCounts[id] = value;
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof requestAnimationFrame !== "function" || reduce || from === value) {
      node.textContent = String(value);
      return;
    }
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / 700);
      const eased = 1 - Math.pow(1 - t, 3);
      node.textContent = String(Math.round(from + (value - from) * eased));
      if (t < 1) {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  }

  // ---- Rendering ----

  render() {
    const state = this.desk.getState();
    const report = this.desk.getReport();
    this.text("today-label", state.today.label);
    this.count("count-open", state.summary.open);
    this.count("count-overdue", state.summary.overdue);
    this.count("count-week", state.summary.dueInNext7Days);
    this.count("count-closed", state.summary.closed);
    this.count("count-escalated", report.escalatedOpen.length);
    for (const name of ["open", "overdue", "closed", "all"]) {
      this.el[`filter-${name}`]?.setAttribute("aria-pressed", String(this.filter === name));
    }
    for (const name of ["table", "board"]) {
      this.el[`view-${name}`]?.setAttribute("aria-pressed", String(this.view === name));
    }
    if (this.el["table-view"]) {
      this.el["table-view"].hidden = this.view !== "table";
    }
    if (this.el["board-view"]) {
      this.el["board-view"].hidden = this.view !== "board";
    }
    this.renderIssues(state);
    this.renderBoard(state);
    this.renderAnalytics(report);
    this.renderCloseChoices(state);
    this.renderMinutes(state);
    this.renderDrawer(state);
  }

  badge(issue) {
    const wrap = this.make("span", "badges");
    wrap.append(this.make("span", `pill p-${issue.priority.toLowerCase()}`, issue.priority));
    if (issue.escalated) {
      wrap.append(this.make("span", "pill p-esc", "Escalated"));
    }
    return wrap;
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
    shown.forEach((issue, index) => {
      const row = this.make("tr", issue.overdue ? "overdue" : "");
      row.style.setProperty?.("--i", String(index));
      row.tabIndex = 0;
      row.dataset.id = issue.id;
      const idCell = this.make("td", "id-cell", issue.id);
      const titleCell = this.make("td");
      titleCell.append(this.make("span", "title", issue.title), this.badge(issue));
      const statusCell = this.make("td", issue.overdue ? "late" : "", issue.status === "Open" ? issue.timing : `Closed ${DeskClock.label(issue.closedOn)}`);
      row.append(idCell, titleCell, this.make("td", "", issue.area), this.make("td", "", issue.owner), this.make("td", "", issue.dueLabel), statusCell);
      row.addEventListener("click", this.openDrawer.bind(this, issue.id));
      row.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          this.openDrawer(issue.id);
        }
      });
      rows.push(row);
    });
    body.replaceChildren(...rows);
    if (this.el["issue-empty"]) {
      this.el["issue-empty"].hidden = rows.length > 0;
    }
  }

  renderBoard(state) {
    const columns = {overdue: [], week: [], later: [], closed: []};
    for (const issue of state.issues) {
      if (issue.status === "Closed") {
        columns.closed.push(issue);
      } else if (issue.overdue) {
        columns.overdue.push(issue);
      } else if (DeskClock.daysBetween(state.today.date, issue.due) <= 7) {
        columns.week.push(issue);
      } else {
        columns.later.push(issue);
      }
    }
    for (const [name, issues] of Object.entries(columns)) {
      const column = this.el[`col-${name}`];
      if (!column) {
        continue;
      }
      issues.sort((a, b) => a.due.localeCompare(b.due));
      const cards = issues.map((issue, index) => {
        const card = this.make("button", "glass tile");
        card.type = "button";
        card.style.setProperty?.("--i", String(index));
        card.style.setProperty?.("--area", AREA_COLORS[issue.area]);
        card.append(this.make("span", "tile-id", `${issue.id} · ${issue.area}`), this.make("span", "tile-title", issue.title), this.make("span", "tile-foot", `${issue.owner} — ${issue.status === "Open" ? issue.timing : "Closed"}`), this.badge(issue));
        card.addEventListener("click", this.openDrawer.bind(this, issue.id));
        return card;
      });
      column.replaceChildren(...cards);
      this.text(`n-${name}`, String(issues.length));
    }
  }

  renderAnalytics(report) {
    const donut = this.el["area-donut"];
    if (donut) {
      const total = report.openByArea.reduce((sum, row) => sum + row.open, 0) || 1;
      const radius = 52;
      const circumference = 2 * Math.PI * radius;
      let offset = 0;
      const parts = [this.svg("circle", {cx: 70, cy: 70, r: radius, fill: "none", stroke: "rgba(255,255,255,.08)", "stroke-width": 18})];
      const legend = [];
      for (const row of report.openByArea) {
        if (!row.open) {
          continue;
        }
        const length = circumference * row.open / total;
        parts.push(this.svg("circle", {
          cx: 70, cy: 70, r: radius, fill: "none", stroke: AREA_COLORS[row.area], "stroke-width": 18,
          "stroke-dasharray": `${length} ${circumference - length}`, "stroke-dashoffset": String(-offset),
          transform: "rotate(-90 70 70)", class: "arc",
        }));
        offset += length;
        const item = this.make("li", "", `${row.area}: ${row.open} open${row.overdue ? `, ${row.overdue} overdue` : ""}`);
        item.style.setProperty?.("--dot", AREA_COLORS[row.area]);
        legend.push(item);
      }
      const label = this.svg("text", {x: 70, y: 66, "text-anchor": "middle", class: "donut-num"});
      label.textContent = String(report.openByArea.reduce((sum, row) => sum + row.open, 0));
      const sub = this.svg("text", {x: 70, y: 86, "text-anchor": "middle", class: "donut-sub"});
      sub.textContent = "open";
      parts.push(label, sub);
      donut.replaceChildren(...parts);
      this.el["area-legend"]?.replaceChildren(...legend);
    }
    this.bars("owner-bars", report.ownerWorkload.map((row) => ({label: row.owner, value: row.open, hot: row.overdue, note: `${row.open} open · ${row.overdue} overdue`})));
    this.bars("age-bars", report.openIssueAge.map((row) => ({label: row.label, value: row.open, hot: 0, note: `${row.open}`})));
    const risks = this.el["risk-list"];
    if (risks) {
      risks.replaceChildren(...report.topRisks.map((risk) => {
        const item = this.make("li", "risk");
        item.append(this.make("span", "risk-score", risk.score.toFixed(1)), this.make("span", "risk-title", `${risk.id} ${risk.title}`), this.make("span", "risk-why", `${risk.owner} · ${risk.reasons.join(", ")}`));
        item.addEventListener("click", this.openDrawer.bind(this, risk.id));
        return item;
      }));
    }
    this.text("avg-close", report.averageDaysToClose === null ? "—" : `${report.averageDaysToClose} days`);
  }

  bars(id, rows) {
    const holder = this.el[id];
    if (!holder) {
      return;
    }
    const max = Math.max(1, ...rows.map((row) => row.value));
    holder.replaceChildren(...rows.map((row, index) => {
      const line = this.make("div", "bar-row");
      const track = this.make("div", "bar-track");
      const fill = this.make("div", row.hot ? "bar-fill hot" : "bar-fill");
      fill.style.setProperty?.("--w", `${Math.round(row.value / max * 100)}%`);
      fill.style.setProperty?.("--i", String(index));
      track.append(fill);
      line.append(this.make("span", "bar-label", row.label), track, this.make("span", "bar-note", row.note));
      return line;
    }));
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
        const option = this.make("option", "", `${issue.id} — ${issue.title}`);
        option.value = issue.id;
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
      const item = this.make("li", "glass minute");
      const points = this.make("ul");
      for (const issue of record.open) {
        points.append(this.make("li", "", `${issue.id} ${issue.title} — ${issue.owner}, ${issue.timing}`));
      }
      for (const issue of record.closed) {
        points.append(this.make("li", "", `${issue.id} closed ${issue.closedOn}: ${issue.closingNote}`));
      }
      item.append(
        this.make("h4", "", `${record.id} · ${record.meeting} · ${record.publishedLabel}`),
        this.make("p", "muted", `Attendees: ${record.attendees.join(", ")}`),
        this.make("p", "", `${record.open.length} open (${record.overdueCount} overdue), ${record.closed.length} closed and ${record.raised.length} raised ${record.sinceLastMinutes ? `since ${DeskClock.label(record.sinceLastMinutes)}` : "so far"}.`),
        points,
      );
      items.push(item);
    }
    list.replaceChildren(...items);
    if (this.el["minutes-empty"]) {
      this.el["minutes-empty"].hidden = items.length > 0;
    }
  }

  renderDrawer(state) {
    const drawer = this.el.drawer;
    if (!drawer) {
      return;
    }
    const issue = this.selected ? state.issues.find((item) => item.id === this.selected) : null;
    drawer.classList?.toggle("open", Boolean(issue));
    drawer.setAttribute("aria-hidden", String(!issue));
    if (!issue) {
      return;
    }
    this.text("drawer-id", `${issue.id} · ${issue.area}`);
    this.text("drawer-title", issue.title);
    this.text("drawer-meta", `${issue.owner} · ${issue.priority} priority · due ${issue.dueLabel} · ${issue.status === "Open" ? issue.timing : `closed ${DeskClock.label(issue.closedOn)}`}`);
    this.text("drawer-notes", issue.closingNote ? `Closing note: ${issue.closingNote}` : issue.notes || "No notes.");
    this.el["drawer-history"]?.replaceChildren(...[...issue.history].reverse().map((entry) => {
      const item = this.make("li");
      item.append(this.make("time", "", DeskClock.label(entry.on)), this.make("span", "", entry.what));
      return item;
    }));
    const escalate = this.el["drawer-escalate"];
    if (escalate) {
      escalate.hidden = issue.status !== "Open";
      escalate.textContent = issue.escalated ? "Withdraw escalation" : "Escalate to Plant Head";
    }
  }

  // ---- The page's own controls ----

  wire() {
    for (const name of ["open", "overdue", "closed", "all"]) {
      this.el[`filter-${name}`]?.addEventListener("click", this.setFilter.bind(this, name));
    }
    for (const name of ["table", "board"]) {
      this.el[`view-${name}`]?.addEventListener("click", this.setView.bind(this, name));
    }
    this.el["drawer-close"]?.addEventListener("click", this.openDrawer.bind(this, null));
    this.el["drawer-escalate"]?.addEventListener("click", this.onEscalate.bind(this));
    this.el["raise-form"]?.addEventListener("submit", this.onRaise.bind(this));
    this.el["close-form"]?.addEventListener("submit", this.onClose.bind(this));
    this.el["minutes-form"]?.addEventListener("submit", this.onMinutes.bind(this));
    this.el["reset-demo"]?.addEventListener("click", this.onReset.bind(this));
    if (typeof document.addEventListener === "function") {
      // The glass catches a highlight where the pointer is, like light on a real pane.
      document.addEventListener("pointermove", (event) => {
        const pane = event.target?.closest?.(".glass");
        if (pane) {
          const box = pane.getBoundingClientRect();
          pane.style.setProperty("--mx", `${event.clientX - box.left}px`);
          pane.style.setProperty("--my", `${event.clientY - box.top}px`);
        }
      });
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && this.selected) {
          this.openDrawer(null);
        }
      });
    }
  }

  setFilter(name) {
    this.filter = name;
    this.render();
  }

  setView(name) {
    this.view = name;
    this.render();
  }

  openDrawer(id) {
    this.selected = id;
    this.text("drawer-message", "");
    this.render();
    if (id) {
      this.el["drawer-close"]?.focus?.();
    }
  }

  show(id, result) {
    this.text(id, result.ok ? "" : result.reason);
  }

  onEscalate() {
    const issue = this.desk.find(this.selected);
    if (!issue) {
      return;
    }
    const result = this.updateIssue({id: issue.id, escalated: !issue.escalated});
    this.show("drawer-message", result);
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
    this.selected = null;
    DeskStore.save(fresh);
    this.render();
  }
}

App.start();
