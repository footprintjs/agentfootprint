import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { asset } from './site';
import { GitHubIcon } from '../components/SiteHeader';

// Brand wordmark: the binary-footprint mark · "agent" muted · "footprint" bold.
// Rendered as the Fumadocs nav title, so it appears identically on every layout
// (homepage + docs) and Fumadocs wraps it in the home link automatically.
function Wordmark() {
  return (
    <span className="af-wordmark">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={asset('/footprint-logo.png')} alt="" className="af-wordmark-icon" aria-hidden="true" />
      {/* one word: "agent" + "footprint" sit flush (no gap) so it reads "agentfootprint" */}
      <span className="af-wordmark-text">
        <span className="lo">agent</span>
        <span className="hi">footprint</span>
      </span>
    </span>
  );
}

/**
 * Shared layout options — the single source of truth for the site header.
 * Both the homepage (HomeLayout) and the docs (notebook DocsLayout) spread
 * these, so the nav (wordmark, links, built-in search + theme toggle) is the
 * same everywhere. No custom header markup or Fumadocs-internal CSS overrides.
 */
export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: <Wordmark />,
    },
    links: [
      {
        // explicit Home link so the homepage is reachable from the shared header on
        // BOTH layouts (the wordmark links home too, but a labeled link is discoverable).
        text: 'Home',
        url: '/',
        active: 'url',
        secondary: true,
      },
      {
        text: 'How it stands',
        url: '/how-it-stands',
        active: 'nested-url',
        secondary: true,
      },
      {
        text: 'How we debug',
        url: '/how-we-debug',
        active: 'nested-url',
        secondary: true,
      },
      {
        text: 'Features',
        url: '/features',
        active: 'nested-url',
        secondary: true,
      },
      {
        text: 'Demo to App',
        url: '/how-to-build',
        active: 'nested-url',
        secondary: true,
      },
      {
        text: 'Prompt to Harness',
        url: '/engineering',
        active: 'nested-url',
        secondary: true,
      },
      {
        text: 'Security & Trustworthy AI',
        url: '/security',
        active: 'nested-url',
        secondary: true,
      },
      {
        text: 'Docs',
        url: '/docs',
        active: 'nested-url',
        // secondary → right-aligned, so the link sits in the same place on both
        // the HomeLayout nav and the notebook docs nav.
        secondary: true,
      },
      {
        type: 'icon',
        icon: <GitHubIcon size="1em" />,
        text: 'GitHub',
        url: 'https://github.com/footprintjs/agentfootprint',
        external: true,
      },
    ],
  };
}
