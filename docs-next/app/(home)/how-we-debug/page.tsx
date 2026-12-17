import { PageJsonLd } from '@/components/site/PageJsonLd';
import Link from 'next/link';
import type { Metadata } from 'next';
import { DebugFilm } from '@/components/home/how-we-debug/DebugFilm';
import { DebugReads } from '@/components/home/how-we-debug/DebugReads';
import type { DebugWalk } from '@/components/home/how-we-debug/types';
import walkData from '@/components/home/how-we-debug/walk.json';
import { SiteFooter } from '@/components/SiteFooter';
import { SITE } from '@/lib/site';
import '../v2.css';
import '@/components/home/stand/stand.css';
import '@/components/home/how-it-works/how-it-works.css';
import '@/components/home/how-we-debug/how-we-debug.css';

const TITLE = 'How we debug a wrong answer — AgentFootprint';
const DESCRIPTION =
  'One saved run, one wrong answer, walked back to its cause with the library’s read tools. Every step only reads the recording; nothing runs again.';

const walk = walkData as unknown as DebugWalk;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: `${SITE.url}/how-we-debug/` },
  openGraph: {
    type: 'website',
    url: `${SITE.url}/how-we-debug/`,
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

export default function HowWeDebugPage() {
  return (
    <div className="v2-home hw-page">
      <PageJsonLd name="How we debug" path="/how-we-debug/" description={DESCRIPTION} />
      {/* Tells the CSS a script ran, so the hero holds its place until the film boots. */}
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('sf-js')" }} />
      <DebugFilm walk={walk} />
      <DebugReads walk={walk} />
      <nav className="hs-next" aria-label="Where to go next">
        <div className="sc-links">
          <Link className="v2-button v2-button-primary" href="/how-it-works" prefetch={false}>
            How the record is written: how it works <span aria-hidden="true">→</span>
          </Link>
          <Link className="v2-button v2-button-quiet" href="/how-it-stands" prefetch={false}>
            Where claims get compared: how it stands <span aria-hidden="true">→</span>
          </Link>
          <Link className="v2-button v2-button-quiet" href="/docs/debug/debug" prefetch={false}>
            Debugging docs <span aria-hidden="true">→</span>
          </Link>
        </div>
      </nav>
      <SiteFooter />
    </div>
  );
}
