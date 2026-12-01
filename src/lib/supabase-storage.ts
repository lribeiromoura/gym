import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  type AllowedImageMime,
  isValidStoragePathForUser,
} from '@/lib/sync-validation';

const DEFAULT_PHOTOS_BUCKET = 'progress-photos';
const SAFE_PHOTO_ID_RE = /^[a-zA-Z0-9._-]+$/;

const MIME_TO_EXTENSION: Record<AllowedImageMime, 'jpg' | 'png' | 'webp'> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

interface CachedSupabaseStorage {
  client: SupabaseClient;
  cacheKey: string;
}

const globalForSupabaseStorage = globalThis as unknown as {
  supabaseStorage?: CachedSupabaseStorage;
};

function readServerStorageConfig(): {
  url: string;
  serviceRoleKey: string;
  bucket: string;
} {
  if (typeof window !== 'undefined') {
    throw new Error(
      'O acesso ao Supabase Storage privado é exclusivo do servidor.'
    );
  }

  const url = process.env.SUPABASE_URL?.trim() ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
  const bucket =
    process.env.SUPABASE_PHOTOS_BUCKET?.trim() || DEFAULT_PHOTOS_BUCKET;

  return { url, serviceRoleKey, bucket };
}

function getSupabaseStorageClient(): {
  client: SupabaseClient;
  bucket: string;
} {
  const { url, serviceRoleKey, bucket } = readServerStorageConfig();

  if (!url || !serviceRoleKey) {
    throw new Error(
      'SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY não configurada no ambiente do servidor.'
    );
  }

  const cacheKey = `${url}\n${serviceRoleKey}`;
  if (
    !globalForSupabaseStorage.supabaseStorage ||
    globalForSupabaseStorage.supabaseStorage.cacheKey !== cacheKey
  ) {
    const client = createClient(url, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });

    globalForSupabaseStorage.supabaseStorage = {
      client,
      cacheKey,
    };
  }

  return {
    client: globalForSupabaseStorage.supabaseStorage.client,
    bucket,
  };
}

function assertValidUserStoragePath(storagePath: string, userId: string): void {
  if (!isValidStoragePathForUser(storagePath, userId)) {
    throw new Error(
      'Caminho de armazenamento inválido ou não pertencente ao usuário autenticado.'
    );
  }
}

function isNotFoundStorageError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const candidate = error as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    message?: unknown;
  };

  if (
    candidate.status === 404 ||
    candidate.statusCode === '404' ||
    candidate.statusCode === 404
  ) {
    return true;
  }

  if (
    candidate.code === 'NoSuchKey' ||
    candidate.code === 'NotFound' ||
    candidate.statusCode === 'NoSuchKey'
  ) {
    return true;
  }

  if (typeof candidate.message === 'string') {
    const message = candidate.message.toLowerCase();
    return (
      message.includes('not found') ||
      message.includes('nosuchkey') ||
      message.includes('object not found')
    );
  }

  return false;
}

/**
 * Checks whether server-side Supabase Storage environment variables are configured.
 */
export function isSupabaseStorageConfigured(): boolean {
  if (typeof window !== 'undefined') {
    return false;
  }

  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

/**
 * Builds and validates a user-scoped private storage path (`${userId}/${photoId}.${ext}`).
 */
export function buildUserPhotoStoragePath(
  userId: string,
  photoId: string,
  mimeType: AllowedImageMime
): string {
  const ext = Object.prototype.hasOwnProperty.call(MIME_TO_EXTENSION, mimeType)
    ? MIME_TO_EXTENSION[mimeType]
    : undefined;

  if (!ext) {
    throw new Error(
      'Formato de imagem não suportado. Utilize JPEG, PNG ou WebP.'
    );
  }

  if (
    typeof photoId !== 'string' ||
    photoId.length === 0 ||
    photoId === '.' ||
    photoId.includes('..') ||
    !SAFE_PHOTO_ID_RE.test(photoId)
  ) {
    throw new Error('Identificador da foto inválido para armazenamento.');
  }

  const storagePath = `${userId}/${photoId}.${ext}`;
  assertValidUserStoragePath(storagePath, userId);
  return storagePath;
}

/**
 * Uploads private progress photo bytes to the user-scoped path in the private bucket.
 */
export async function uploadPrivatePhoto(params: {
  userId: string;
  storagePath: string;
  bytes: Uint8Array;
  mimeType: AllowedImageMime;
}): Promise<void> {
  const { userId, storagePath, bytes, mimeType } = params;
  assertValidUserStoragePath(storagePath, userId);

  if (!Object.prototype.hasOwnProperty.call(MIME_TO_EXTENSION, mimeType)) {
    throw new Error(
      'Formato de imagem não suportado. Utilize JPEG, PNG ou WebP.'
    );
  }

  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    throw new Error('Conteúdo binário da foto inválido ou vazio.');
  }

  const { client, bucket } = getSupabaseStorageClient();
  const { error } = await client.storage
    .from(bucket)
    .upload(storagePath, bytes, {
      upsert: true,
      contentType: mimeType,
      cacheControl: '0',
    });

  if (error) {
    throw new Error(
      `Falha ao enviar foto privada para o armazenamento: ${error.message}`
    );
  }
}

/**
 * Downloads private progress photo bytes from the user-scoped path, or returns null when not found.
 */
export async function downloadPrivatePhoto(params: {
  userId: string;
  storagePath: string;
}): Promise<Uint8Array | null> {
  const { userId, storagePath } = params;
  assertValidUserStoragePath(storagePath, userId);

  const { client, bucket } = getSupabaseStorageClient();
  const { data, error } = await client.storage
    .from(bucket)
    .download(storagePath);

  if (error) {
    if (isNotFoundStorageError(error)) {
      return null;
    }
    throw new Error(
      `Falha ao baixar foto privada do armazenamento: ${error.message}`
    );
  }

  if (!data) {
    return null;
  }

  return new Uint8Array(await data.arrayBuffer());
}

/**
 * Deletes a private progress photo object from the user-scoped path, ignoring missing objects.
 */
export async function deletePrivatePhoto(params: {
  userId: string;
  storagePath: string;
}): Promise<void> {
  const { userId, storagePath } = params;
  assertValidUserStoragePath(storagePath, userId);

  const { client, bucket } = getSupabaseStorageClient();
  const { error } = await client.storage.from(bucket).remove([storagePath]);

  if (error && !isNotFoundStorageError(error)) {
    throw new Error(
      `Falha ao excluir foto privada do armazenamento: ${error.message}`
    );
  }
}
