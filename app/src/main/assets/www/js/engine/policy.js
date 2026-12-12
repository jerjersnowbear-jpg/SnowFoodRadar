export const MATCH_MODES = ['best','balanced','verify'];
export function matchMode(settings={}) {
  if (MATCH_MODES.includes(settings.matchMode)) return settings.matchMode;
  return settings.autoPin===false ? 'verify' : settings.askLess===false ? 'balanced' : 'best';
}
export function hasFullAddress(address) {
  return /^\s*\d{1,6}\s+\S/.test(address||'') && /,\s*[^,]+,\s*[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?(?:,\s*(?:USA|US|United States))?\s*$/i.test(address||'');
}
export function allowAutomatic(mode,decision) {
  return mode!=='verify' && !!decision.auto && (mode==='best'||(!decision.guess&&!decision.branchGuess));
}
