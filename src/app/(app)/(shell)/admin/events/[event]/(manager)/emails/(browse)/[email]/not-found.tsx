import { RecordNotFound } from "@/components/shared/RecordDrawer";

/** In the drawer over the list, which still shows the emails there are. */
export default function EventEmailNotFound() {
  return <RecordNotFound noun="email" description="This event doesn’t send this email, or the link may be wrong." />;
}
