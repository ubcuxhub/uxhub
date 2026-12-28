import { sendTestDecisionEmailAction } from "../../decision-email-actions";
import { saveEventEmailMessageAction, saveEventReminderScheduleAction } from "../../event-email-actions";

/** The Emails tab's server calls, passed in so `/dev` can run the tab on fixtures. */
export interface EventEmailsClient {
  saveMessage: typeof saveEventEmailMessageAction;
  saveReminder: typeof saveEventReminderScheduleAction;
  sendTest: typeof sendTestDecisionEmailAction;
}

export const eventEmailsClient: EventEmailsClient = {
  saveMessage: saveEventEmailMessageAction,
  saveReminder: saveEventReminderScheduleAction,
  sendTest: sendTestDecisionEmailAction,
};
