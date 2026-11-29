/** Decode a file into an AudioBuffer. The copy keeps the caller's bytes intact. */
export function decodeAudio(context: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return context.decodeAudioData(data.slice(0));
}

export function mixToMono(buffer: AudioBuffer): Float32Array {
  const length = buffer.length;
  const mixed = new Float32Array(length);
  const channels = buffer.numberOfChannels;
  for (let channel = 0; channel < channels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) mixed[i] += data[i];
  }
  if (channels > 1) {
    const scale = 1 / channels;
    for (let i = 0; i < length; i++) mixed[i] *= scale;
  }
  return mixed;
}

/** A download that is actually an HTML page (a watch page, a login wall, a 404). */
export function looksLikeHtml(data: ArrayBuffer): boolean {
  const head = new TextDecoder('latin1').decode(data.slice(0, 80)).trim().toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<?xml');
}
