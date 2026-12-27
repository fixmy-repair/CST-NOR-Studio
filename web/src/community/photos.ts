import { communityId, communityPhotoBytes, communityPhotoDimension, communityPhotoLimit, communityPhotoPath } from './contract';
import { requireOwner } from './auth';
import { CommunityError, type CommunityEnvironment, type CommunitySession } from './http';

const photoId = /^[a-f0-9]{64}$/;
export const multipartPhotoLimit = communityPhotoLimit * communityPhotoBytes + 65536;

export async function readPhotoSubmission(request: Request) {
  const body = request.body;
  const length = Number(request.headers.get('Content-Length'));
  if (!body) throw new CommunityError('The submission is empty.');
  if (length > multipartPhotoLimit) throw new CommunityError('The photo submission is too large.', 413);
  let bytes = 0;
  const bounded = body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > multipartPhotoLimit) throw new CommunityError('The photo submission is too large.', 413);
      controller.enqueue(chunk);
    },
  }));
  try {
    const form = await new Response(bounded, { headers: { 'Content-Type': request.headers.get('Content-Type') ?? '' } }).formData();
    const payload = form.get('submission');
    if (typeof payload !== 'string' || payload.length > 32768) throw new CommunityError('Check the submission fields.');
    const data: unknown = JSON.parse(payload);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new CommunityError('Check the submission fields.');
    const values = form.getAll('photo');
    const photos = values.filter((value): value is File => value instanceof File);
    if (photos.length !== values.length || photos.length > communityPhotoLimit ||
      !photos.every(value => value.type === 'image/jpeg' && value.size > 0 && value.size <= communityPhotoBytes)) {
      throw new CommunityError('Attach up to four JPEG photos of 1 MiB or less each.');
    }
    return { data: data as Record<string, unknown>, photos };
  } catch (error) {
    if (bytes > multipartPhotoLimit) throw new CommunityError('The photo submission is too large.', 413);
    if (error instanceof CommunityError) throw error;
    throw new CommunityError('The photo submission could not be read.');
  }
}

// Retain JPEG image data while dropping application and comment segments, including EXIF and GPS metadata.
export function stripJpegMetadata(input: Uint8Array) {
  const invalid = () => new CommunityError('A photo is invalid or exceeds the supported dimensions.');
  if (input[0] !== 0xff || input[1] !== 0xd8) throw invalid();
  const output = new Uint8Array(input.length);
  output.set(input.subarray(0, 2));
  let position = 2;
  let written = 2;
  let hasFrame = false;
  let hasScan = false;
  while (position + 1 < input.length) {
    const start = position;
    if (input[position++] !== 0xff) throw invalid();
    while (input[position] === 0xff) position++;
    const marker = input[position++];
    if (marker === 0xd9 && hasFrame && hasScan) {
      output.set([0xff, 0xd9], written);
      return output.subarray(0, written + 2);
    }
    if (marker < 0xc0 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9) || position + 2 > input.length) throw invalid();
    const size = input[position] * 256 + input[position + 1];
    const end = position + size;
    if (size < 2 || end > input.length) throw invalid();
    if (marker === 0xc0 || marker === 0xc2) {
      if (size < 8 || hasFrame) throw invalid();
      const height = input[position + 3] * 256 + input[position + 4];
      const width = input[position + 5] * 256 + input[position + 6];
      if (!width || !height || width > communityPhotoDimension || height > communityPhotoDimension) throw invalid();
      hasFrame = true;
    }
    position = end;
    if (marker === 0xda) {
      if (!hasFrame) throw invalid();
      hasScan = true;
      while (position < input.length) {
        position = input.indexOf(0xff, position);
        if (position < 0) throw invalid();
        const next = input[position + 1];
        if (next !== 0 && (next < 0xd0 || next > 0xd7)) break;
        position += 2;
      }
    }
    if (marker < 0xe0 || (marker > 0xef && marker !== 0xfe)) {
      output.set(input.subarray(start, position), written);
      written += position - start;
    }
  }
  throw invalid();
}

export async function storeSubmissionPhotos(env: CommunityEnvironment, submissionId: string, files: File[]) {
  if (!files.length) return [];
  if (!env.COMMUNITY_PHOTOS) throw new CommunityError('Photo uploads are unavailable.', 503);
  const images = new Map<string, Uint8Array>();
  for (const file of files) {
    const bytes = stripJpegMetadata(new Uint8Array(await file.arrayBuffer()));
    const context = new TextEncoder().encode(submissionId);
    const input = new Uint8Array(context.length + bytes.length);
    input.set(context);
    input.set(bytes, context.length);
    const digest = await crypto.subtle.digest('SHA-256', input);
    const id = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
    images.set(id, bytes);
  }
  for (const [id, bytes] of images) await env.COMMUNITY_PHOTOS.put(id, bytes);
  return [...images.keys()];
}

export async function discardUnpublishedPhotos(env: CommunityEnvironment, photos: string[]) {
  if (photos.length) await env.COMMUNITY_PHOTOS?.delete(photos).catch(() => undefined);
}

export async function readCommunityPhoto(request: Request, url: URL, db: CommunitySession, env: CommunityEnvironment) {
  const id = url.pathname.slice(communityPhotoPath.length);
  const submission = url.searchParams.get('submission');
  if (!photoId.test(id) || (submission !== null && !communityId.test(submission))) throw new CommunityError('Photo not found.', 404);
  let visible;
  if (submission) {
    await requireOwner(request, db);
    visible = await db.prepare(`SELECT 1 FROM community_submissions s, json_each(s.payload,'$.photoIds') photo
      WHERE s.id=? AND photo.value=? AND NOT EXISTS(SELECT 1 FROM community_submission_decisions d WHERE d.submission_id=s.id)`)
      .bind(submission, id).first();
  } else {
    visible = await db.prepare(`SELECT 1 FROM community_photo_publications p JOIN community_cases c ON c.id=p.case_id
      LEFT JOIN community_records r ON r.id=p.record_id
      WHERE p.id=? AND c.hidden=0 AND (p.record_id IS NULL OR r.hidden=0)`).bind(id).first();
  }
  const file = visible ? await env.COMMUNITY_PHOTOS?.get(id) : null;
  if (!file) throw new CommunityError('Photo not found.', 404);
  return new Response(file.body, { headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(file.size),
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
