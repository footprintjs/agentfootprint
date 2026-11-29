import { git } from './git.mjs';
import { validVersion } from './github.mjs';

export function releaseHeadingDate(changelog, version) {
  if (!validVersion(version)) throw new Error('The release heading needs an exact stable version');
  const prefix = '## [' + version + ']';
  const headings = changelog.split('\n').flatMap((line) => {
    const name = /^ {0,3}##[ \t]+\[([^\]]+)\]/.exec(line)?.[1];
    return name === undefined ? [] : [{ line, name: name.trim() }];
  });
  const matches = headings.filter((entry) => entry.name === version);
  const heading = matches[0];
  const match = heading?.line.startsWith(prefix)
    ? heading.line.slice(prefix.length).match(/^ - ([0-9]{4}-[0-9]{2}-[0-9]{2})$/)
    : null;
  if (matches.length !== 1 || headings[0] !== heading || !match) {
    throw new Error('Expected one canonical current release heading');
  }
  const date = match[1];
  const day = new Date(date + 'T00:00:00Z');
  if (
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== date ||
    date.startsWith('0000')
  ) {
    throw new Error('The release heading date is not a valid calendar day');
  }
  return date;
}

/** The caller has established that this exact open PR owns the advertised App ref. */
export function proposalHeadingSource(prior, nextVersion) {
  if (!validVersion(nextVersion)) throw new Error('Expected the proposed stable version');
  if (!prior) return null;
  const head = prior.head.sha;
  const previous = JSON.parse(git('show', head + ':package.json')).version;
  if (!validVersion(previous)) throw new Error('The verified App proposal has no stable version');
  if (previous !== nextVersion) return null;
  return {
    number: prior.number,
    head,
    date: releaseHeadingDate(git('show', head + ':CHANGELOG.md'), previous),
  };
}

/** Prove the preparation reused the date from the same proposal verified by the writer. */
export function checkPreparedHeading(prior, version, prepared, observed) {
  const source = proposalHeadingSource(prior, version);
  if (JSON.stringify(source) !== observed) {
    throw new Error('The exact release heading source changed after preparation');
  }
  if (
    source &&
    releaseHeadingDate(git('show', prepared + ':CHANGELOG.md'), version) !== source.date
  ) {
    throw new Error('The prepared release heading did not retain the verified date');
  }
}
