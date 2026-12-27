import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, Images } from 'lucide-react';
import { communityPhotoLimit, communityPhotoPath } from '../community/contract';

export function CommunityPhotoPicker() {
  const root = useRef<HTMLFieldSetElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const form = root.current?.closest('form');
    const append = (event: FormDataEvent) => {
      for (const photo of photos) event.formData.append('photo', photo);
    };
    form?.addEventListener('formdata', append);
    return () => form?.removeEventListener('formdata', append);
  }, [photos]);

  function add(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (!selected.length) return;
    setPhotos(current => [...current, ...selected].slice(0, communityPhotoLimit));
    setError(photos.length + selected.length > communityPhotoLimit ? 'Only the first four photos were kept.' : '');
  }

  return <fieldset className="community-photo-picker" ref={root}>
    <legend>Photos (optional)</legend>
    <input ref={camera} hidden type="file" accept="image/*" capture="environment" aria-label="Take a photo" onChange={add}/>
    <input ref={library} hidden type="file" accept="image/*" multiple aria-label="Choose photos" onChange={add}/>
    <div className="line wrap">
      <button className="btn" type="button" disabled={photos.length >= communityPhotoLimit} onClick={() => camera.current?.click()}><Camera size={16}/> Take photo</button>
      <button className="btn" type="button" disabled={photos.length >= communityPhotoLimit} onClick={() => library.current?.click()}><Images size={16}/> Choose photos</button>
    </div>
    <p className="muted">Up to four photos. Keep serial numbers and customer details out of the image.</p>
    {error && <p role="status">{error}</p>}
    {photos.map((file, index) => <div key={index} className="line wrap community-picked-photo">
      <span>{file.name}</span><button className="text-button" type="button" onClick={() => {
        setPhotos(items => items.filter((_, position) => position !== index)); setError('');
      }} aria-label={`Remove photo ${index + 1}`}>Remove</button>
    </div>)}
  </fieldset>;
}

export function CommunityPhotoGallery({ photoIds = [], submission }: { photoIds?: readonly string[]; submission?: string }) {
  if (!photoIds.length) return null;
  return <div className="community-photo-gallery" aria-label={submission ? 'Photos awaiting review' : 'Repair photos'}>
    {photoIds.map((id, index) => {
      const url = communityPhotoPath + id + (submission ? '?submission=' + encodeURIComponent(submission) : '');
      return <div key={id}>
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open photo ${index + 1}`}>
          <img src={url} alt={`Repair photo ${index + 1}`} loading="lazy" decoding="async"/>
        </a>
        {submission && <label className="line"><input type="checkbox" name="photoId" value={id} defaultChecked/> Publish photo {index + 1}</label>}
      </div>;
    })}
  </div>;
}
