export function exclusion(p, settings) {
  if (p.sample) return 'Example restaurant';
  if (p.status === 'been' && p.verdict === 'yes') {
    if (settings.alertLiked === false) return 'Liked places switched off';
  } else if (p.status !== 'want') return 'Mark as Want or liked';
  if (!p.id || !String(p.id).trim()) return 'Missing saved ID';
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) ||
      Math.abs(p.lat)>90 || Math.abs(p.lng)>180) return 'Needs map pin';
  if (p.match?.guess || p.match?.branchGuess) return 'Confirm exact location';
  return '';
}

// Serialize permission dialogs and registration. Only the newest request updates the UI.
export function registrar(write, display) {
  let tail = Promise.resolve(), revision = 0;
  return () => {
    const current = ++revision;
    const run = async () => {
      if (current !== revision) return;
      const result = await write();
      if (current === revision && result) display(result);
      return result;
    };
    tail = tail.then(run, run);
    return tail;
  };
}
