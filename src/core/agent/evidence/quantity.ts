/**
 * `<number><short tail>` — a quantity with its unit or its adjective stuck to
 * it. The tail is capped at 5 letters because real units are short (`mbps`,
 * `gbps`, `hours`) while an identifier's alphabetic run is usually not, and an
 * optional `/word` covers `20/month` and `100mb/s`.
 */
export const NUMBER_WITH_TAIL = /^([-+]?\d+(?:\.\d+)?)[-/]?[a-z]{1,5}(?:\/[a-z]{1,5})?$/;
