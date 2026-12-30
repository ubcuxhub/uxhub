import { saveEventEmailAction, sendTestEventEmailAction } from "../../event-email-actions";

/** The Emails tab's server calls, passed in so `/dev` can run the tab on fixtures. */
export interface EventEmailsClient {
  save: typeof saveEventEmailAction;
  sendTest: typeof sendTestEventEmailAction;
}

export const eventEmailsClient: EventEmailsClient = {
  save: saveEventEmailAction,
  sendTest: sendTestEventEmailAction,
};
