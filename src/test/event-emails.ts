import { eventEmailSettings } from "@/features/admin/lib/event-emails";
import type { MessageEmail } from "@/lib/email-messages";
import type { Json } from "@/lib/supabase/database.types";
import { fetchEventApplicationSettings } from "@/lib/supabase-helpers/event-application-settings";
import { fetchEventEmailSettings, saveEventEmail, type EventEmailChange } from "@/lib/supabase-helpers/event-emails";
import { fetchEventReminderChoice } from "@/lib/supabase-helpers/event-reminders";
import type { DbClient } from "@/lib/supabase-helpers/types";

/** An email's settings as its panel would load them now. */
export async function loadEventEmail(db: DbClient, eventId: string, email: MessageEmail) {
  const [decisions, settings, reminder] = await Promise.all([
    fetchEventApplicationSettings(db, eventId),
    fetchEventEmailSettings(db, eventId),
    fetchEventReminderChoice(db, eventId),
  ]);
  return eventEmailSettings(decisions?.decision_messages, settings, reminder)[email];
}

/** Opens an email's panel, changes some of it and saves. `loaded`: a panel opened earlier. */
export async function changeEventEmail(
  db: DbClient,
  eventId: string,
  email: MessageEmail,
  changes: Partial<EventEmailChange>,
  loaded?: Awaited<ReturnType<typeof loadEventEmail>>
) {
  const { enabled, message, reminder, version } = loaded ?? (await loadEventEmail(db, eventId, email));
  return saveEventEmail(db, eventId, email, { enabled, message, times: reminder?.times, ...changes }, JSON.parse(version) as Json);
}
