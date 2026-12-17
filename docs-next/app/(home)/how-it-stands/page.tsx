import { PageJsonLd } from '@/components/site/PageJsonLd';
import Link from 'next/link';
import type { Metadata } from 'next';
import { StandRuns } from '@/components/home/how-it-stands/StandRuns';
import { StandsFilm } from '@/components/home/how-it-stands/StandsFilm';
import type { StandData } from '@/components/home/how-it-stands/types';
import standsData from '@/components/home/how-it-stands/stands.json';
import { StandGrid } from '@/components/home/stand/StandGrid';
import { StandHonesty } from '@/components/home/stand/StandHonesty';
import { SiteFooter } from '@/components/SiteFooter';
import { SITE } from '@/lib/site';
import '../v2.css';
import '@/components/home/stand/stand.css';
import '@/components/home/how-it-works/how-it-works.css';
import '@/components/home/how-it-stands/how-it-stands.css';

const TITLE = 'How an answer stands — AgentFootprint';
const DESCRIPTION =
  'How AgentFootprint holds an agent’s claims to a record it did not write: what gets checked, who decides, and what the record cannot show.';

const data = standsData as unknown as StandData;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: `${SITE.url}/how-it-stands/` },
  openGraph: {
    type: 'website',
    url: `${SITE.url}/how-it-stands/`,
    siteName: SITE.name,
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: SITE.ogImage, width: 1200, height: 630, alt: TITLE }],
  },
  twitter: {
    card: 'summary_large_image',
    site: SITE.twitter,
    creator: SITE.twitter,
    title: TITLE,
    description: DESCRIPTION,
    images: [SITE.ogImage],
  },
};

export default function HowItStandsPage() {
  return (
    <div className="v2-home hs hw-page">
      <PageJsonLd name="How it stands" path="/how-it-stands/" description={DESCRIPTION} />
      {/* Tells the CSS a script ran, so the hero holds its place until the film boots. */}
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('sf-js')" }} />
      <StandsFilm data={data} />
      <StandRuns data={data} />
      <StandGrid />
      <StandHonesty />
      <nav className="hs-next" aria-label="Where to go next">
        <div className="sc-links">
          <Link className="v2-button v2-button-primary" href="/how-we-debug" prefetch={false}>
            When an answer is wrong: how we debug <span aria-hidden="true">→</span>
          </Link>
          <Link className="v2-button v2-button-quiet" href="/docs/getting-started/quick-start" prefetch={false}>
            Build your first agent <span aria-hidden="true">→</span>
          </Link>
        </div>
      </nav>
      <SiteFooter />
    </div>
  );
}
