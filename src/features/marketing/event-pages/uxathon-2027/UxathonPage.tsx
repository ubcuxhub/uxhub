import { Geist, Geist_Mono } from "next/font/google";
import type { EventMarketingPageProps } from "@/features/marketing/event-pages/types";
import { AltitudeRail } from "@/features/marketing/event-pages/uxathon-2027/components/AltitudeRail";
import { Loader } from "@/features/marketing/event-pages/uxathon-2027/components/Loader";
import { Nav } from "@/features/marketing/event-pages/uxathon-2027/components/Nav";
import { PageTransition } from "@/features/marketing/event-pages/uxathon-2027/components/PageTransition";
import { ProgressiveBlur } from "@/features/marketing/event-pages/uxathon-2027/components/ProgressiveBlur";
import { About, Climb } from "@/features/marketing/event-pages/uxathon-2027/components/sections/AboutClimb";
import { Footer } from "@/features/marketing/event-pages/uxathon-2027/components/sections/Footer";
import { Hero } from "@/features/marketing/event-pages/uxathon-2027/components/sections/Hero";
import { deadlineFor, loaderDates, startDay } from "@/features/marketing/event-pages/uxathon-2027/lib/event-data";
import "./uxathon-2027.css";

// Self-hosted at build time by next/font; same weights the prototype requested.
// adjustFontFallback is off so glyphs Geist lacks (the → in "Apply now →") fall back to the
// same system sans-serif as the prototype, not to next/font's resized-Arial fallback.
const geist = Geist({ subsets: ["latin"], adjustFontFallback: false, weight: ["300", "400", "500", "600"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin"], adjustFontFallback: false, weight: ["400", "500"], variable: "--font-geist-mono" });

/**
 * The UXathon 2027 site (fredotter/UXathon-2027), as the body of `/events/uxathon-2027`. The page
 * is a hike from a meadow to a snowy summit. Everything it shows is the original's, except what
 * comes from the event: the Apply button, the deadline and the dates.
 *
 * The root carries what their root layout put on <html> and <body>: the fonts, the page styles
 * (`.uxathon-2027` in the CSS) and the hero entrance's pre-paint `entering` class.
 */
export default function UxathonPage({ event, eventState, action }: EventMarketingPageProps) {
  const deadline = deadlineFor(event, eventState);
  return (
    <div className={`uxathon-2027 ${geist.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <Loader finalDate={loaderDates(event) ?? ""} />
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Nav />
      <PageTransition />
      <ProgressiveBlur />
      <AltitudeRail />
      <main id="main">
        <div className="hstack">
          <Hero action={action} deadline={deadline} />
          <About />
        </div>
        <Climb action={action} deadline={deadline} startDay={startDay(event)} />
      </main>
      <Footer />
    </div>
  );
}
