import {
  saveApplicationReceivedAction,
  saveEventEmailMessageAction,
  saveEventReminderScheduleAction,
  sendTestEventEmailAction,
} from "../../event-email-actions";

/** The Emails tab's server calls, passed in so `/dev` can run the tab on fixtures. */
export interface EventEmailsClient {
  saveMessage: typeof saveEventEmailMessageAction;
  saveReminder: typeof saveEventReminderScheduleAction;
  saveReceived: typeof saveApplicationReceivedAction;
  sendTest: typeof sendTestEventEmailAction;
}

export const eventEmailsClient: EventEmailsClient = {
  saveMessage: saveEventEmailMessageAction,
  saveReminder: saveEventReminderScheduleAction,
  saveReceived: saveApplicationReceivedAction,
  sendTest: sendTestEventEmailAction,
};
