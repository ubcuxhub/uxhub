"use client";

import { PageContainer } from "@/components/shared/PageContainer";
import { Alert } from "@/components/ui/alert";
import { Table, TableBody, TableCard, TableCell, TableHead, TableHeader, TableRow, TableRowLink } from "@/components/ui/table";
import { isMessageEmail } from "@/lib/email-messages";
import type { EventEmailMessages, EventEmailRow } from "../../lib/event-emails";
import { useRecordRows } from "../../hooks/use-record-rows";

export interface EventEmailsProps {
  /** The tab's own URL. Each email opens at a path under it. */
  listHref: string;
  /** Stands in for the URL in demos; routes leave it unset. */
  currentPath?: string;
  rows: EventEmailRow[];
  messages: EventEmailMessages;
  /** Why emails aren't sending, if they aren't. */
  notice: string | null;
  /** Today's use of the daily cap, in a line. */
  usage: string;
}

/**
 * The event manager's Emails tab: every email the event sends and how many went
 * out. A row opens the email (`EventEmailPanel`) in a drawer over the list,
 * where everything about it is edited.
 */
export function EventEmails({ listHref, currentPath, rows, messages, notice, usage }: EventEmailsProps) {
  const records = useRecordRows(listHref, currentPath);
  const failed = rows.some((row) => row.counts.failed > 0);

  return (
    <PageContainer className="flex flex-col gap-4">
      {notice ? <Alert variant="neutral">{notice}</Alert> : null}
      <p className="text-small text-muted-foreground">{usage}</p>
      <TableCard>
        <Table stickyFirstColumn className="min-w-[48rem]">
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              <TableHead>When it sends</TableHead>
              <TableHead>Message</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const { email, name, when } = row;
              const href = `${listHref}/${email}`;
              const custom = isMessageEmail(email) && messages[email].message !== null;
              return (
                <TableRow key={email} {...records.rowProps(href)}>
                  <TableCell className="whitespace-nowrap">
                    <TableRowLink {...records.linkProps(href)}>{name}</TableRowLink>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{when}</TableCell>
                  <TableCell className="text-muted-foreground">{custom ? "Custom" : "Standard"}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                    <EmailStatus row={row} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableCard>
      <p className="text-small text-muted-foreground">
        Sent means our email provider accepted it, not that it reached the inbox.{failed ? " Failed emails won’t be tried again." : null}
      </p>
    </PageContainer>
  );
}

/** "Off", "70 sent, 37 waiting, 1 failed" or both: only failures stand out. */
function EmailStatus({ row: { off, counts, idle } }: { row: EventEmailRow }) {
  const parts = (["sent", "waiting", "failed"] as const).filter((key) => counts[key] > 0);
  if (parts.length === 0) return off ? "Off" : idle;
  return (
    <>
      {off ? "Off, " : null}
      {parts.map((key, index) => (
        <span key={key}>
          {index > 0 ? ", " : null}
          <span className={key === "failed" ? "font-medium text-destructive" : undefined}>
            {counts[key].toLocaleString("en-CA")} {key}
          </span>
        </span>
      ))}
    </>
  );
}
