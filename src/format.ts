/** Clock text for the transport and the spectrogram ruler. */
export function formatTime(seconds: number, fractionDigits = 1): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  const shown = rest.toFixed(fractionDigits);
  const padded = fractionDigits > 0 ? shown.padStart(fractionDigits + 3, '0') : shown.padStart(2, '0');
  return `${minutes}:${padded}`;
}
