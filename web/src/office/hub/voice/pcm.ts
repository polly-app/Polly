// Audio format conversion for the voice layer. Pure.

/** A resampler from `inRate` float audio to `outRate` 16-bit PCM, keeping its place across chunks. */
export function createDownsampler(inRate: number, outRate: number) {
  const step = inRate / outRate;
  /** Position of the next output sample, in input samples, relative to the start of the next chunk. */
  let pos = 0;
  /** The last input sample of the previous chunk, for interpolating across the seam. */
  let last = 0;
  return (input: Float32Array): Int16Array => {
    const out: number[] = [];
    while (pos < input.length) {
      const i = Math.floor(pos);
      const a = i < 0 ? last : input[i];
      const b = i + 1 < input.length ? input[i + 1] : a;
      const v = a + (b - a) * (pos - i);
      out.push(Math.max(-32768, Math.min(32767, Math.round(v * 32767))));
      pos += step;
    }
    pos -= input.length;
    if (input.length) last = input[input.length - 1];
    return Int16Array.from(out);
  };
}

/** 16-bit PCM bytes to float samples. A trailing odd byte is dropped. */
export function pcm16ToFloat(bytes: ArrayBuffer): Float32Array {
  const view = new DataView(bytes);
  const out = new Float32Array(bytes.byteLength >> 1);
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768;
  return out;
}
