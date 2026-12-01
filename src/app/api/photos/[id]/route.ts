import { NextRequest, NextResponse } from 'next/server';
import {
  databaseUnavailableResponse,
  getServerSession,
  unauthorizedResponse,
} from '@/lib/auth';
import { getDbPool, isDatabaseConfigured } from '@/lib/db';
import {
  deletePrivatePhoto,
  downloadPrivatePhoto,
  isSupabaseStorageConfigured,
} from '@/lib/supabase-storage';
import { isValidStoragePathForUser } from '@/lib/sync-validation';

interface PhotoRouteContext {
  params: Promise<{ id: string }>;
}

interface ProgressPhotoRow {
  storage_path: string;
  mime_type: string;
}

interface DeletedPhotoRow {
  storage_path: string;
}

function parsePhotoId(rawId: unknown): string | null {
  if (typeof rawId !== 'string') {
    return null;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawId);
  } catch {
    return null;
  }

  const trimmed = decoded.trim();
  if (
    trimmed.length === 0 ||
    trimmed === '.' ||
    trimmed.includes('..') ||
    /[/\\\x00-\x1f\x7f]/.test(trimmed)
  ) {
    return null;
  }

  return trimmed;
}

export async function GET(req: NextRequest, context: PhotoRouteContext) {
  if (!isDatabaseConfigured() || !isSupabaseStorageConfigured()) {
    return databaseUnavailableResponse();
  }

  const session = await getServerSession(req.headers);
  if (!session) {
    return unauthorizedResponse();
  }

  const { id: rawId } = await context.params;
  const id = parsePhotoId(rawId);
  if (!id) {
    return NextResponse.json(
      { error: 'Identificador da foto inválido.' },
      { status: 400 }
    );
  }

  try {
    const pool = getDbPool();
    const result = await pool.query<ProgressPhotoRow>(
      'SELECT storage_path, mime_type FROM progress_photos WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL',
      [session.user.id, id]
    );

    const row = result.rows[0];
    if (!row) {
      return NextResponse.json(
        { error: 'Foto não encontrada.' },
        { status: 404 }
      );
    }

    if (!isValidStoragePathForUser(row.storage_path, session.user.id)) {
      return NextResponse.json(
        { error: 'Acesso negado à foto solicitada.' },
        { status: 403 }
      );
    }

    const bytes = await downloadPrivatePhoto({
      userId: session.user.id,
      storagePath: row.storage_path,
    });

    if (!bytes) {
      return NextResponse.json(
        { error: 'Foto não encontrada.' },
        { status: 404 }
      );
    }

    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        'Content-Type': row.mime_type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store, no-cache, must-revalidate',
        Pragma: 'no-cache',
      },
    });
  } catch (error) {
    console.error('[API /api/photos/[id] GET] Erro ao obter foto privada:', error);
    return NextResponse.json(
      { error: 'Erro interno ao carregar a foto de progresso.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest, context: PhotoRouteContext) {
  if (!isDatabaseConfigured()) {
    return databaseUnavailableResponse();
  }

  const session = await getServerSession(req.headers);
  if (!session) {
    return unauthorizedResponse();
  }

  const { id: rawId } = await context.params;
  const id = parsePhotoId(rawId);
  if (!id) {
    return NextResponse.json(
      { error: 'Identificador da foto inválido.' },
      { status: 400 }
    );
  }

  try {
    const pool = getDbPool();
    const result = await pool.query<DeletedPhotoRow>(
      'UPDATE progress_photos SET deleted_at = NOW(), updated_at = NOW() WHERE user_id = $1 AND id = $2 RETURNING storage_path',
      [session.user.id, id]
    );

    const row = result.rows[0];
    if (row && isSupabaseStorageConfigured()) {
      try {
        await deletePrivatePhoto({
          userId: session.user.id,
          storagePath: row.storage_path,
        });
      } catch (storageError) {
        console.warn(
          '[API /api/photos/[id] DELETE] Falha ao remover arquivo do Storage após tombstone no banco:',
          storageError
        );
      }
    }

    return NextResponse.json({ ok: true, id }, { status: 200 });
  } catch (error) {
    console.error('[API /api/photos/[id] DELETE] Erro ao excluir foto:', error);
    return NextResponse.json(
      { error: 'Erro interno ao excluir a foto de progresso.' },
      { status: 500 }
    );
  }
}
