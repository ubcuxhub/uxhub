import * as Sentry from "@sentry/nextjs";

import { scrubClientEvent, sentryOptions } from "@/lib/sentry";

Sentry.init({
  ...sentryOptions,
  beforeSend: scrubClientEvent,
  ignoreErrors: [
    // Microsoft's Outlook Safe Links scanner rejects with this when it opens
    // a link from one of our emails; it is not our code.
    /Object Not Found Matching Id:\d+, MethodName:\w+, ParamCount:\d+/,
    // The browser cancels a view transition (the record drawer's morph) when
    // the tab is hidden mid-navigation. The navigation still completes.
    /Transition was aborted because of invalid state\. Document hidden/,
    // The check-in scanner's camera <video> unmounts while play() is
    // pending, e.g. when someone leaves the page mid-scan.
    /The play\(\) request was interrupted because the media was removed from the document/,
  ],
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
