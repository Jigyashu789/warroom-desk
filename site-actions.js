// Registers WarRoom Desk's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// Each action wraps an operation of App.page, the same one the page's own forms call.
// Operations return {ok: false, reason, field} when they refuse input and change nothing.
import { App } from "./js/app.js";
import { DeskLists } from "./js/desk-rules.js";

/**
 * Describes the desk's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.reportAction());
    actions.register(SiteActions.raiseIssueAction());
    actions.register(SiteActions.updateIssueAction());
    actions.register(SiteActions.closeIssueAction());
    actions.register(SiteActions.publishMinutesAction());
  }

  static readStateAction() {
    return {
      name: "get_desk_state",
      description: "Read the desk: today's date, every issue (id, title, area, owner, priority, due date, status, timing such as 'Overdue by 3 days', escalated, notes, closing note, history of changes), counts by status and open issues per owner, published minutes, the version, and the page's facts on what the desk does not do. Changes nothing. Call it before answering about issues, owners, dates or minutes, and again in each turn that needs it: the visitor can also change the page.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readState,
    };
  }

  static readState() {
    return App.page.getState();
  }

  static reportAction() {
    return {
      name: "get_desk_report",
      description: "Read the desk's analytics: open and overdue issues by area, each owner's open, overdue and High priority counts, how many days open issues have been open, the five riskiest open issues with a score and reasons, escalated open issues, and the average days to close. Changes nothing. Call it for questions about risk, workload, trends or priorities, and again in each turn that needs it.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.report,
    };
  }

  static report() {
    return App.page.getReport();
  }

  static raiseIssueAction() {
    return {
      name: "raise_issue",
      description: "Raise a new open issue on the desk. Call it only when the visitor asks to log or raise an issue, after they have given the issue, area, owner and due date; ask for any of these that is missing, and use Medium priority if they give none. Work out dates from today in website_get_desk_state. Returns the new issue with its id, or ok false with a reason. The visitor can close it on the page.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["title", "area", "owner", "priority", "due"],
        properties: {
          title: {type: "string", minLength: 1, maxLength: DeskLists.TITLE_MAX, description: "What the issue is, in the visitor's words."},
          area: {type: "string", enum: DeskLists.AREAS, description: "The plant area it belongs to."},
          owner: {type: "string", minLength: 1, maxLength: DeskLists.OWNER_MAX, description: "The person who owns it, as the visitor names them."},
          priority: {type: "string", enum: DeskLists.PRIORITIES, description: "High, Medium or Low."},
          due: {type: "string", format: "date", description: "Due date as YYYY-MM-DD, today or later."},
          notes: {type: "string", maxLength: DeskLists.NOTES_MAX, description: "Optional extra detail the visitor gave."},
        },
      },
      execute: SiteActions.raiseIssue,
    };
  }

  static raiseIssue(args) {
    return App.page.addIssue(args);
  }

  static updateIssueAction() {
    return {
      name: "update_issue",
      description: "Change an open issue's owner, due date, priority or notes, or escalate it to the Plant Head (or withdraw the escalation). Escalating only flags it on this desk; it notifies no one. Call it only when the visitor asks for that change, with an issue id from website_get_desk_state; pass only the fields that change. Each change is written to the issue's history. Returns the updated issue, or ok false with a reason. It cannot close, reopen or delete an issue.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: {
          id: {type: "string", minLength: 1, maxLength: 12, description: "Issue id such as WR-004, from website_get_desk_state."},
          owner: {type: "string", minLength: 1, maxLength: DeskLists.OWNER_MAX, description: "New owner."},
          due: {type: "string", format: "date", description: "New due date as YYYY-MM-DD, today or later."},
          priority: {type: "string", enum: DeskLists.PRIORITIES, description: "New priority."},
          notes: {type: "string", maxLength: DeskLists.NOTES_MAX, description: "Replacement notes; an empty string clears them."},
          escalated: {type: "boolean", description: "true to escalate to the Plant Head, false to withdraw the escalation."},
        },
      },
      execute: SiteActions.updateIssue,
    };
  }

  static updateIssue(args) {
    return App.page.updateIssue(args);
  }

  static closeIssueAction() {
    return {
      name: "close_issue",
      description: "Close an open issue with a closing note saying what fixed it. The page cannot reopen a closed issue. Call it only when the visitor asks to close a specific issue; ask what fixed it if they have not said. The browser asks the visitor to confirm. Returns the closed issue, or ok false with a reason.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id", "closingNote"],
        properties: {
          id: {type: "string", minLength: 1, maxLength: 12, description: "Issue id such as WR-004, from website_get_desk_state."},
          closingNote: {type: "string", minLength: 1, maxLength: DeskLists.CLOSING_NOTE_MAX, description: "What fixed it, in the visitor's words."},
        },
      },
      execute: SiteActions.closeIssue,
    };
  }

  static closeIssue(args) {
    return App.page.closeIssue(args);
  }

  static publishMinutesAction() {
    return {
      name: "publish_minutes",
      description: "Publish minutes of meeting: a frozen record of every open issue with its owner and timing, and the issues closed and raised since the last minutes. Published minutes cannot be edited or deleted. Call it only when the visitor asks to publish or save the minutes; ask for the meeting name and attendees if they have not given them. In the turn you call it, first call website_get_desk_state and wait for its result: this needs its current version, and results from earlier turns are not kept. The browser asks the visitor to confirm. Returns the minutes, or ok false with a reason.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["meeting", "attendees", "expectedVersion"],
        properties: {
          meeting: {type: "string", minLength: 1, maxLength: DeskLists.MEETING_MAX, description: "Meeting name, such as Daily War Room."},
          attendees: {type: "array", minItems: 1, maxItems: DeskLists.ATTENDEES_MAX, items: {type: "string", maxLength: DeskLists.OWNER_MAX}, description: "Names of the people who attended, as the visitor gave them."},
          expectedVersion: {type: "integer", minimum: 0, description: "The latest version in this turn: from website_get_desk_state, or from a change made after that read."},
        },
      },
      execute: SiteActions.publishMinutes,
    };
  }

  static publishMinutes(args) {
    return App.page.publishMinutes(args);
  }
}

export const registerActions = SiteActions.registerActions;
