// Shrinks a phone photo so it uploads quickly and stays under the server size limit.
export async function toJpeg(file: File): Promise<string> {
  let source: ImageBitmap | HTMLImageElement;
  let w: number, h: number;
  try {
    source = await createImageBitmap(file);
    w = source.width; h = source.height;
  } catch {
    const url = URL.createObjectURL(file);
    source = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('This photo could not be opened. Use a JPEG or PNG photo.'));
      i.src = url;
    });
    w = source.naturalWidth; h = source.naturalHeight;
  }
  let max = 2000;
  let quality = 0.85;
  for (let attempt = 0; attempt < 5; attempt++) {
    const scale = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    c.getContext('2d')!.drawImage(source, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/jpeg', quality);
    if (out.length < 3_500_000) return out;
    max = Math.round(max * 0.8);
    quality = Math.max(0.6, quality - 0.08);
  }
  throw new Error('The photo is too large even after shrinking.');
}
