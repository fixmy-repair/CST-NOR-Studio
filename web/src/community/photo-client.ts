import { communityPath, communityPhotoBytes, communityPhotoDimension, communityPhotoLimit } from './contract';
import { fetchCommunity } from './client';

export function formPhotos(form: FormData) {
  return form.getAll('photo').filter((value): value is File => value instanceof File && value.size > 0);
}

async function preparePhoto(file: File) {
  if (file.size > 32 * 1024 * 1024) throw new Error('Choose photos under 32 MiB before resizing.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error('This photo could not be opened. Try a JPEG, PNG, or a photo taken with the camera.'); });
    const scale = Math.min(1, communityPhotoDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('This browser could not resize the photo.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.5]) {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= communityPhotoBytes) return blob;
    }
    throw new Error('This photo is too large after resizing.');
  } finally { URL.revokeObjectURL(url); }
}

export async function submitWithPhotos<T>(data: Record<string, unknown>, photos: readonly File[]): Promise<T> {
  if (!photos.length) return fetchCommunity<T>('', data);
  if (photos.length > communityPhotoLimit) throw new Error(`Attach up to ${communityPhotoLimit} photos.`);
  const body = new FormData();
  body.set('submission', JSON.stringify(data));
  for (const [index, file] of photos.entries()) body.append('photo', await preparePhoto(file), `photo-${index + 1}.jpg`);
  const response = await fetch(communityPath, { method: 'POST', body });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? 'The submission could not be sent. Try again when online.');
  return result as T;
}
