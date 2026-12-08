// WarRoom Desk business rules. Plain functions with no page access, so the page, the
// assistant's actions and the tests all share one set of rules.

/**
 * The fixed lists the desk uses.
 */
export class DeskLists {
  static AREAS = ["Production", "Maintenance", "Quality", "Safety", "Logistics", "Admin"];
  static PRIORITIES = ["High", "Medium", "Low"];
  static LONGEST_DUE_DAYS = 180;
  static TITLE_MAX = 120;
  static OWNER_MAX = 60;
  static NOTES_MAX = 300;
  static CLOSING_NOTE_MAX = 300;
  static MEETING_MAX = 80;
  static ATTENDEES_MAX = 20;
}

/**
 * Today's date and date arithmetic, on plain "YYYY-MM-DD" strings in the visitor's
 * local calendar.
 */
export class DeskClock {
  static WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  static MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /**
   * Return today's date. Tests pin it with globalThis.__WARROOM_TODAY__.
   *
   * :return: Today as "YYYY-MM-DD".
   */
  static today() {
    if (typeof globalThis.__WARROOM_TODAY__ === "string") {
      return globalThis.__WARROOM_TODAY__;
    }
    const now = new Date();
    return DeskClock.format(now.getFullYear(), now.getMonth() + 1, now.getDate());
  }

  /**
   * Build a "YYYY-MM-DD" string.
   */
  static format(year, month, day) {
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  /**
   * Parse a "YYYY-MM-DD" string into a UTC day number, or null when it is not a real date.
   */
  static dayNumber(text) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ""));
    if (!match) {
      return null;
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const stamp = Date.UTC(year, month - 1, day);
    const check = new Date(stamp);
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
      return null;
    }
    return Math.round(stamp / 86400000);
  }

  /**
   * Return the date a number of days after a date.
   */
  static addDays(text, days) {
    const date = new Date((DeskClock.dayNumber(text) + days) * 86400000);
    return DeskClock.format(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }

  /**
   * Return the number of days from one date to another.
   */
  static daysBetween(from, to) {
    return DeskClock.dayNumber(to) - DeskClock.dayNumber(from);
  }

  /**
   * Return a readable date such as "Tue, Dec 8, 2026".
   */
  static label(text) {
    const number = DeskClock.dayNumber(text);
    if (number === null) {
      return "";
    }
    const date = new Date(number * 86400000);
    return `${DeskClock.WEEKDAYS[date.getUTCDay()]}, ${DeskClock.MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
  }
}

/**
 * Checks and changes on the desk's records. Every check returns {ok: true, ...} or
 * {ok: false, reason, field} and changes nothing.
 */
export class DeskRules {
  /**
   * Refuse with a reason and the field it is about.
   */
  static refuse(reason, field) {
    return {ok: false, reason: reason, field: field};
  }

  /**
   * Squash runs of spaces and trim the ends.
   */
  static clean(text) {
    return String(text ?? "").replace(/\s+/g, " ").trim();
  }

  /**
   * Check a due date: a real date, not before today, and not too far ahead.
   */
  static checkDue(due, today) {
    if (DeskClock.dayNumber(due) === null) {
      return DeskRules.refuse("Give the due date as YYYY-MM-DD, such as 2026-12-15.", "due");
    }
    if (DeskClock.daysBetween(today, due) < 0) {
      return DeskRules.refuse(`The due date ${due} is in the past. Today is ${today}.`, "due");
    }
    if (DeskClock.daysBetween(today, due) > DeskLists.LONGEST_DUE_DAYS) {
      return DeskRules.refuse(`The due date can be at most ${DeskLists.LONGEST_DUE_DAYS} days from today (${DeskClock.addDays(today, DeskLists.LONGEST_DUE_DAYS)}).`, "due");
    }
    return {ok: true};
  }

  /**
   * Check a new issue. Returns the cleaned values when it passes.
   */
  static checkNewIssue(input, today) {
    const title = DeskRules.clean(input.title);
    const owner = DeskRules.clean(input.owner);
    const notes = DeskRules.clean(input.notes);
    if (title.length < 3) {
      return DeskRules.refuse("Describe the issue in at least 3 characters.", "title");
    }
    if (title.length > DeskLists.TITLE_MAX) {
      return DeskRules.refuse(`Keep the issue title to ${DeskLists.TITLE_MAX} characters.`, "title");
    }
    if (!DeskLists.AREAS.includes(input.area)) {
      return DeskRules.refuse(`Choose an area: ${DeskLists.AREAS.join(", ")}.`, "area");
    }
    if (owner.length < 2) {
      return DeskRules.refuse("Name the person who owns this issue.", "owner");
    }
    if (owner.length > DeskLists.OWNER_MAX) {
      return DeskRules.refuse(`Keep the owner's name to ${DeskLists.OWNER_MAX} characters.`, "owner");
    }
    if (!DeskLists.PRIORITIES.includes(input.priority)) {
      return DeskRules.refuse(`Choose a priority: ${DeskLists.PRIORITIES.join(", ")}.`, "priority");
    }
    const due = DeskRules.checkDue(input.due, today);
    if (!due.ok) {
      return due;
    }
    if (notes.length > DeskLists.NOTES_MAX) {
      return DeskRules.refuse(`Keep the notes to ${DeskLists.NOTES_MAX} characters.`, "notes");
    }
    return {
      ok: true,
      values: {title: title, area: input.area, owner: owner, priority: input.priority, due: input.due, notes: notes},
    };
  }

  /**
   * Check a change to an open issue's owner, due date, priority or notes.
   */
  static checkUpdate(issue, input, today) {
    if (!issue) {
      return DeskRules.refuse(`There is no issue ${input.id} on this desk.`, "id");
    }
    if (issue.status !== "Open") {
      return DeskRules.refuse(`${issue.id} is already closed, so it cannot be changed.`, "id");
    }
    const changes = {};
    if (input.owner !== undefined) {
      const owner = DeskRules.clean(input.owner);
      if (owner.length < 2) {
        return DeskRules.refuse("Name the person who owns this issue.", "owner");
      }
      if (owner.length > DeskLists.OWNER_MAX) {
        return DeskRules.refuse(`Keep the owner's name to ${DeskLists.OWNER_MAX} characters.`, "owner");
      }
      changes.owner = owner;
    }
    if (input.due !== undefined) {
      const due = DeskRules.checkDue(input.due, today);
      if (!due.ok) {
        return due;
      }
      changes.due = input.due;
    }
    if (input.priority !== undefined) {
      if (!DeskLists.PRIORITIES.includes(input.priority)) {
        return DeskRules.refuse(`Choose a priority: ${DeskLists.PRIORITIES.join(", ")}.`, "priority");
      }
      changes.priority = input.priority;
    }
    if (input.notes !== undefined) {
      const notes = DeskRules.clean(input.notes);
      if (notes.length > DeskLists.NOTES_MAX) {
        return DeskRules.refuse(`Keep the notes to ${DeskLists.NOTES_MAX} characters.`, "notes");
      }
      changes.notes = notes;
    }
    if (input.escalated !== undefined) {
      if (typeof input.escalated !== "boolean") {
        return DeskRules.refuse("Say whether the issue is escalated (true or false).", "escalated");
      }
      if (input.escalated === Boolean(issue.escalated)) {
        return DeskRules.refuse(`${issue.id} is already ${issue.escalated ? "escalated" : "not escalated"}.`, "escalated");
      }
      changes.escalated = input.escalated;
    }
    if (!Object.keys(changes).length) {
      return DeskRules.refuse("Say what to change: the owner, due date, priority, notes or escalation.", "id");
    }
    return {ok: true, changes: changes};
  }

  /**
   * Check closing an open issue with a closing note.
   */
  static checkClose(issue, input) {
    if (!issue) {
      return DeskRules.refuse(`There is no issue ${input.id} on this desk.`, "id");
    }
    if (issue.status !== "Open") {
      return DeskRules.refuse(`${issue.id} was already closed on ${issue.closedOn}.`, "id");
    }
    const note = DeskRules.clean(input.closingNote);
    if (note.length < 5) {
      return DeskRules.refuse("Add a closing note of at least 5 characters: what fixed it.", "closingNote");
    }
    if (note.length > DeskLists.CLOSING_NOTE_MAX) {
      return DeskRules.refuse(`Keep the closing note to ${DeskLists.CLOSING_NOTE_MAX} characters.`, "closingNote");
    }
    return {ok: true, note: note};
  }

  /**
   * Check publishing minutes of meeting. Returns the cleaned meeting and attendees.
   */
  static checkMinutes(input, version, openCount) {
    if (input.expectedVersion !== version) {
      return DeskRules.refuse(`The desk changed since you read it (version ${input.expectedVersion}, now ${version}). Read the desk again and check the issues before publishing.`, "expectedVersion");
    }
    const meeting = DeskRules.clean(input.meeting);
    if (meeting.length < 3) {
      return DeskRules.refuse("Name the meeting in at least 3 characters, such as Daily War Room.", "meeting");
    }
    if (meeting.length > DeskLists.MEETING_MAX) {
      return DeskRules.refuse(`Keep the meeting name to ${DeskLists.MEETING_MAX} characters.`, "meeting");
    }
    const attendees = [];
    for (const raw of input.attendees || []) {
      const name = DeskRules.clean(raw);
      if (name.length < 2 || name.length > DeskLists.OWNER_MAX) {
        return DeskRules.refuse(`Each attendee name needs 2 to ${DeskLists.OWNER_MAX} characters.`, "attendees");
      }
      if (!attendees.includes(name)) {
        attendees.push(name);
      }
    }
    if (!attendees.length) {
      return DeskRules.refuse("List at least one attendee.", "attendees");
    }
    if (attendees.length > DeskLists.ATTENDEES_MAX) {
      return DeskRules.refuse(`List at most ${DeskLists.ATTENDEES_MAX} attendees.`, "attendees");
    }
    if (openCount === 0) {
      return DeskRules.refuse("There are no open issues to report, so there is nothing to minute.", "meeting");
    }
    return {ok: true, meeting: meeting, attendees: attendees};
  }

  /**
   * Describe how an open issue stands against today.
   */
  static timing(issue, today) {
    if (issue.status !== "Open") {
      return "Closed";
    }
    const left = DeskClock.daysBetween(today, issue.due);
    if (left < 0) {
      return `Overdue by ${-left} day${left === -1 ? "" : "s"}`;
    }
    if (left === 0) {
      return "Due today";
    }
    return `Due in ${left} day${left === 1 ? "" : "s"}`;
  }

  /**
   * Describe one change for the issue's history.
   */
  static describeChange(issue, field, value) {
    if (field === "owner") {
      return `Owner changed from ${issue.owner} to ${value}`;
    }
    if (field === "due") {
      return `Due date moved from ${issue.due} to ${value}`;
    }
    if (field === "priority") {
      return `Priority changed from ${issue.priority} to ${value}`;
    }
    if (field === "escalated") {
      return value ? "Escalated to the Plant Head" : "Escalation withdrawn";
    }
    return value ? "Notes updated" : "Notes cleared";
  }

  static PRIORITY_WEIGHT = {High: 3, Medium: 2, Low: 1};
  static AGE_BUCKETS = [["0-2 days", 0, 2], ["3-7 days", 3, 7], ["8-14 days", 8, 14], ["15+ days", 15, Infinity]];

  /**
   * Work out a risk score for an open issue: priority, days overdue and escalation.
   */
  static risk(issue, today) {
    const overdue = Math.max(0, -DeskClock.daysBetween(today, issue.due));
    const left = DeskClock.daysBetween(today, issue.due);
    const dueSoon = left >= 0 && left <= 1 ? 1 : 0;
    const score = DeskRules.PRIORITY_WEIGHT[issue.priority] * (1 + overdue / 2) + dueSoon + (issue.escalated ? 2 : 0);
    const reasons = [`${issue.priority} priority`];
    if (overdue) {
      reasons.push(`overdue by ${overdue} day${overdue === 1 ? "" : "s"}`);
    } else if (dueSoon) {
      reasons.push(DeskClock.daysBetween(today, issue.due) === 0 ? "due today" : "due tomorrow");
    }
    if (issue.escalated) {
      reasons.push("escalated");
    }
    return {score: Math.round(score * 10) / 10, reasons: reasons};
  }

  /**
   * Build the desk's analytics: open and overdue issues by area, owner workload, how
   * long open issues have been open, and the riskiest open issues.
   */
  static report(issues, today) {
    const open = issues.filter((issue) => issue.status === "Open");
    const byArea = DeskLists.AREAS.map((area) => ({
      area: area,
      open: open.filter((issue) => issue.area === area).length,
      overdue: open.filter((issue) => issue.area === area && DeskClock.daysBetween(today, issue.due) < 0).length,
    }));
    const owners = {};
    for (const issue of open) {
      const row = owners[issue.owner] || (owners[issue.owner] = {owner: issue.owner, open: 0, overdue: 0, high: 0});
      row.open += 1;
      row.overdue += DeskClock.daysBetween(today, issue.due) < 0 ? 1 : 0;
      row.high += issue.priority === "High" ? 1 : 0;
    }
    const ageing = DeskRules.AGE_BUCKETS.map(([label, low, high]) => ({
      label: label,
      open: open.filter((issue) => {
        const age = DeskClock.daysBetween(issue.raisedOn, today);
        return age >= low && age <= high;
      }).length,
    }));
    const ranked = open
      .map((issue) => ({id: issue.id, title: issue.title, owner: issue.owner, due: issue.due, ...DeskRules.risk(issue, today)}))
      .sort((a, b) => b.score - a.score || a.due.localeCompare(b.due))
      .slice(0, 5);
    const closed = issues.filter((issue) => issue.status === "Closed");
    const closeDays = closed.map((issue) => DeskClock.daysBetween(issue.raisedOn, issue.closedOn));
    return {
      today: today,
      openByArea: byArea,
      ownerWorkload: Object.values(owners).sort((a, b) => b.overdue - a.overdue || b.open - a.open),
      openIssueAge: ageing,
      topRisks: ranked,
      escalatedOpen: open.filter((issue) => issue.escalated).map((issue) => issue.id),
      averageDaysToClose: closeDays.length ? Math.round(closeDays.reduce((a, b) => a + b, 0) / closeDays.length * 10) / 10 : null,
      riskScoreNote: "Risk score = priority weight (High 3, Medium 2, Low 1) x (1 + days overdue / 2), +1 if due today or tomorrow, +2 if escalated.",
    };
  }

  /**
   * Make the starting demo issues, dated around today.
   */
  static demoIssues(today) {
    const at = DeskClock.addDays.bind(null, today);
    const issues = [
      {id: "WR-001", title: "Kiln 2 main drive bearing temperature running high", area: "Maintenance", owner: "Ravi Kumar", priority: "High", due: at(-3), raisedOn: at(-9), status: "Open", closedOn: "", closingNote: "", notes: "Vibration readings shared in the shift log."},
      {id: "WR-002", title: "Cement mill 1 output below target for three shifts", area: "Production", owner: "Anita Desai", priority: "High", due: at(1), raisedOn: at(-4), status: "Open", closedOn: "", closingNote: "", notes: ""},
      {id: "WR-003", title: "Packing plant bag weight variation above limit", area: "Quality", owner: "Meena Iyer", priority: "Medium", due: at(-1), raisedOn: at(-6), status: "Open", closedOn: "", closingNote: "", notes: "Check calibration of packer 3."},
      {id: "WR-004", title: "Missing guard on conveyor BC-7 tail pulley", area: "Safety", owner: "Suresh Patil", priority: "High", due: at(0), raisedOn: at(-2), status: "Open", closedOn: "", closingNote: "", notes: ""},
      {id: "WR-005", title: "Truck turnaround time at weighbridge above 90 minutes", area: "Logistics", owner: "Arjun Rao", priority: "Medium", due: at(5), raisedOn: at(-3), status: "Open", closedOn: "", closingNote: "", notes: ""},
      {id: "WR-006", title: "Reply to pollution control board letter on stack monitoring", area: "Admin", owner: "Anita Desai", priority: "Medium", due: at(10), raisedOn: at(-1), status: "Open", closedOn: "", closingNote: "", notes: ""},
      {id: "WR-007", title: "Coal mill bag filter differential pressure high", area: "Maintenance", owner: "Ravi Kumar", priority: "Low", due: at(14), raisedOn: at(-1), status: "Open", closedOn: "", closingNote: "", notes: ""},
      {id: "WR-008", title: "Fire extinguisher refill due in raw mill area", area: "Safety", owner: "Suresh Patil", priority: "Medium", due: at(-5), raisedOn: at(-12), status: "Closed", closedOn: at(-6), closingNote: "All 14 extinguishers refilled and tagged.", notes: ""},
    ];
    for (const issue of issues) {
      issue.escalated = false;
      issue.history = [{on: issue.raisedOn, what: `Raised by the war room, owner ${issue.owner}`}];
      if (issue.status === "Closed") {
        issue.history.push({on: issue.closedOn, what: `Closed: ${issue.closingNote}`});
      }
    }
    const kiln = issues[0];
    kiln.escalated = true;
    kiln.history.splice(1, 0, {on: at(-5), what: `Due date moved from ${at(-6)} to ${at(-3)}`}, {on: at(-2), what: "Escalated to the Plant Head"});
    return issues;
  }
}
