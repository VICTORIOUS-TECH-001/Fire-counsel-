// The student's profile photo, wherever it is changed: the dashboard Student
// Profile card and the Fire Counsel Social "My profile" page both come here.
//
// The bytes the browser already cropped go to Fire Counsel's own API and are
// stored with the rest of the profile in Neon, then served from this origin at
// /media/avatar/<id>.jpg. That removes the old chain — dynamic import of the
// Storage SDK, a third-party upload host, then a second save — which failed on
// a phone connection with nothing but "Failed to fetch" to show for it.
import { FIREBASE_STORAGE_BUCKET, currentFirebaseUser } from './firebase.ts';
import { ApiError, describeSaveError, updateStudentProfile, uploadStudentPhoto } from './api.ts';
import type { UserProfile } from '../shared/types.ts';

export const PROFILE_PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const PROFILE_PHOTO_MAX_BYTES = 8 * 1024 * 1024;

/** Center-crops any image file to a square JPEG so the avatar circle never stretches. */
export async function cropToSquareJpeg(file: File, size = 512): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser could not process the photo. Try a smaller image.');
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close?.();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  if (!blob) throw new Error('Your browser could not prepare the photo. Try a different image.');
  return blob;
}

/** Validates the chosen file before any work starts. */
export function checkPhotoFile(file: File): string | null {
  if (!PROFILE_PHOTO_TYPES.includes(file.type)) return 'Choose a JPG, PNG, or WebP photo.';
  if (file.size > PROFILE_PHOTO_MAX_BYTES) return 'Photos must be 8 MB or smaller.';
  return null;
}

/** A server that has not been upgraded yet answers 404/405 for the photo route. */
function photoRouteMissing(err: unknown): boolean {
  return err instanceof ApiError && [404, 405, 501].includes(err.status);
}

/**
 * Older deployments keep the Firebase Storage upload. It stays as the fallback
 * so a photo still saves while a server is being upgraded.
 */
async function uploadToFirebaseStorage(blob: Blob): Promise<string> {
  const fbUser = currentFirebaseUser();
  if (!fbUser) throw new Error('Your session expired. Sign in again to upload a photo.');
  const { getStorage, ref, uploadBytes, getDownloadURL } = await import('firebase/storage');
  const { updateProfile } = await import('firebase/auth');
  const photoRef = ref(getStorage(undefined, FIREBASE_STORAGE_BUCKET), `users/${fbUser.uid}/profile-photo.jpg`);
  await uploadBytes(photoRef, blob, { contentType: 'image/jpeg' });
  const url = await getDownloadURL(photoRef);
  await updateProfile(fbUser, { photoURL: url });
  return url;
}

/**
 * Saves a chosen photo and returns the updated student profile.
 * Throws a message the student can act on — never a bare "Failed to fetch".
 */
export async function saveProfilePhoto(file: File): Promise<UserProfile> {
  const problem = checkPhotoFile(file);
  if (problem) throw new Error(problem);
  let blob: Blob | null = null;
  try {
    blob = await cropToSquareJpeg(file);
  } catch {
    blob = file;
  }
  try {
    const url = await uploadStudentPhoto(blob);
    // Keep the Firebase account photo in step for other Fire Counsel surfaces.
    const fbUser = currentFirebaseUser();
    if (fbUser) {
      void import('firebase/auth')
        .then(({ updateProfile }) => updateProfile(fbUser, { photoURL: url }))
        .catch(() => {});
    }
    return await updateStudentProfile({ avatarUrl: url });
  } catch (err) {
    if (!photoRouteMissing(err)) throw new Error(describeSaveError(err, 'Could not save your photo.'));
    const url = await uploadToFirebaseStorage(blob).catch((storageErr) => {
      const code = (storageErr as { code?: string } | null)?.code || '';
      if (code === 'storage/no-default-bucket' || code === 'storage/bucket-not-found') {
        throw new Error('Profile photo upload is not configured yet. Please try again later.');
      }
      if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
        throw new Error('Your session expired. Sign in again to upload a photo.');
      }
      throw new Error(describeSaveError(storageErr, 'Could not upload your photo.'));
    });
    return updateStudentProfile({ avatarUrl: url });
  }
}
