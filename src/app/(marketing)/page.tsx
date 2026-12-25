import DotGrid from "@/features/marketing/components/DotGrid";
import EventsSection from "@/features/marketing/homepage-sections/EventsSection";
import Footer from "@/features/marketing/homepage-sections/Footer";
import HeroSection from "@/features/marketing/homepage-sections/HeroSection";
import LogoCarousel from "@/features/marketing/homepage-sections/LogoCarousel";
import MailingList from "@/features/marketing/homepage-sections/MailingListSection";
import Navbar from "@/features/marketing/homepage-sections/Navbar";
import TeamSection from "@/features/marketing/homepage-sections/TeamSection";
import WhoWeAreSection from "@/features/marketing/homepage-sections/WhoWeAreSection";

// Rebuilt at most hourly: each rebuild costs about a second of function CPU,
// and a five-minute timer rebuilt it around the clock. Event edits refresh it
// at once (`revalidatePublicEvents`); a scheduled publication or an event
// moving into the past can take up to the hour to show.
export const revalidate = 3600;

export default function Home() {
  return (
    <main className="bg-white">
      <Navbar />

      <div className="fixed inset-0 z-0 h-full w-full pointer-events-none">
        <DotGrid
          dotSize={6}
          gap={48}
          baseColor="#E5E5E5"
          activeColor="#000000"
          proximity={120}
          className="h-full w-full"
        />
      </div>

      <div className="relative z-10 flex flex-col gap-40">
        <HeroSection />
        <MailingList />
        <WhoWeAreSection />
        <LogoCarousel />
        <EventsSection />
        <TeamSection />
      </div>

      <div className="relative z-10 pt-24">
        <Footer />
      </div>
    </main>
  );
}
