// Picks the parser for the current page.
(function () {
  const CA = globalThis.CA = globalThis.CA || {};
  CA.parserFor = url => Object.values(CA.parsers || {}).find(p => p.match(url)) || null;
  CA.parsePage = (doc, url) => { const p = CA.parserFor(url); return p ? p.parse(doc, url) : null; };
})();
