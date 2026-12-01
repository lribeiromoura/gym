import { NextRequest, NextResponse } from 'next/server';
import {
  databaseUnavailableResponse,
  getServerSession,
  unauthorizedResponse,
} from '@/lib/auth';
import { getDbPool, isDatabaseConfigured } from '@/lib/db';
import {
  RATE_LIMIT_PRESETS,
  checkRateLimit,
  rateLimitExceededResponse,
} from '@/lib/rate-limit';
import {
  buildUserPhotoStoragePath,
  isSupabaseStorageConfigured,
  uploadPrivatePhoto,
} from '@/lib/supabase-storage';
import {
  MAX_PHOTO_BYTES,
  MAX_PROGRESS_PHOTOS_PER_ACCOUNT,
  detectImageMimeFromMagicBytes,
  validatePhotoMetadata,
} from '@/lib/sync-validation';
import type { UploadedPhotoResponse } from '@/types/sync';

const INVALID_FILE_MESSAGE =
  'Arquivo inválido. Envie uma imagem JPEG, PNG ou WebP válida de até 10 MB.';
const QUOTA_EXCEEDED_MESSAGE =
  'Limite de 200 fotos de progresso atingido. Exclua uma foto antiga para adicionar novas.';

/**
 * Handles authenticated private progress photo uploads with binary magic-byte
 * validation, rate limiting, active-photo quota enforcement, and DB upsert.
 */
export async function POST(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return databaseUnavailableResponse();
  }

  if (!isSupabaseStorageConfigured()) {
    return NextResponse.json(
      { error: 'Armazenamento privado de fotos não configurado no servidor.' },
      { status: 503 }
    );
  }

  const session = await getServerSession(req.headers);
  if (!session) {
    return unauthorizedResponse();
  }

  const rateLimit = checkRateLimit(
    `photos:upload:${session.user.id}`,
    RATE_LIMIT_PRESETS.photoUpload
  );
  if (!rateLimit.allowed) {
    return rateLimitExceededResponse(
      rateLimit.retryAfterSeconds,
      'Muitos envios de fotos. Aguarde alguns segundos e tente novamente.'
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      {
        error:
          'Formato de envio inválido. Utilize multipart/form-data para enviar a foto.',
      },
      { status: 400 }
    );
  }

  const rawFile = formData.get('file');
  const metaValidation = validatePhotoMetadata({
    id: formData.get('id'),
    date: formData.get('date'),
    weightKg: formData.get('weightKg'),
    caption: formData.get('caption'),
    pose: formData.get('pose'),
    updatedAt: formData.get('updatedAt'),
  });

  if (!metaValidation.ok) {
    return NextResponse.json({ error: metaValidation.error }, { status: 400 });
  }
  const meta = metaValidation.value;

  if (
    !(rawFile instanceof Blob) ||
    rawFile.size <= 0 ||
    rawFile.size > MAX_PHOTO_BYTES
  ) {
    return NextResponse.json({ error: INVALID_FILE_MESSAGE }, { status: 400 });
  }

  const bytes = new Uint8Array(await rawFile.arrayBuffer());
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_PHOTO_BYTES) {
    return NextResponse.json({ error: INVALID_FILE_MESSAGE }, { status: 400 });
  }

  const detectedMime = detectImageMimeFromMagicBytes(bytes);
  if (!detectedMime) {
    return NextResponse.json({ error: INVALID_FILE_MESSAGE }, { status: 400 });
  }

  let storagePath: string;
  try {
    storagePath = buildUserPhotoStoragePath(
      session.user.id,
      meta.id,
      detectedMime
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Identificador da foto inválido para armazenamento.';
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const pool = getDbPool();

  try {
    const quotaRes = await pool.query<{ total: number }>(
      'SELECT COUNT(*)::int AS total FROM progress_photos WHERE user_id = $1 AND deleted_at IS NULL AND id <> $2',
      [session.user.id, meta.id]
    );
    const totalActive = quotaRes.rows[0]?.total ?? 0;

    if (totalActive >= MAX_PROGRESS_PHOTOS_PER_ACCOUNT) {
      return NextResponse.json(
        { error: QUOTA_EXCEEDED_MESSAGE },
        { status: 422 }
      );
    }

    await uploadPrivatePhoto({
      userId: session.user.id,
      storagePath,
      bytes,
      mimeType: detectedMime,
    });

    await pool.query(
      `INSERT INTO progress_photos (
        user_id,
        id,
        date,
        weight_kg,
        caption,
        pose,
        storage_path,
        mime_type,
        size_bytes,
        updated_at,
        deleted_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, NULL)
      ON CONFLICT (user_id, id) DO UPDATE SET
        date = EXCLUDED.date,
        weight_kg = EXCLUDED.weight_kg,
        caption = EXCLUDED.caption,
        pose = EXCLUDED.pose,
        storage_path = EXCLUDED.storage_path,
        mime_type = EXCLUDED.mime_type,
        size_bytes = EXCLUDED.size_bytes,
        updated_at = EXCLUDED.updated_at,
        deleted_at = NULL`,
      [
        session.user.id,
        meta.id,
        meta.date,
        meta.weightKg,
        meta.caption,
        meta.pose,
        storagePath,
        detectedMime,
        bytes.byteLength,
        meta.updatedAt,
      ]
    );

    return NextResponse.json<UploadedPhotoResponse>({
      id: meta.id,
      date: meta.date,
      weightKg: meta.weightKg,
      caption: meta.caption,
      pose: meta.pose,
      dataUrl: `/api/photos/${encodeURIComponent(meta.id)}`,
      updatedAt: meta.updatedAt,
    });
  } catch (error) {
    console.error('[API /api/photos/upload] Error uploading progress photo:', error);
    return NextResponse.json(
      { error: 'Erro interno ao enviar foto de progresso.' },
      { status: 500 }
    );
  }
}
