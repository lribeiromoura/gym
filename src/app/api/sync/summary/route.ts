import { NextRequest, NextResponse } from 'next/server';
import { getDbPool, isDatabaseConfigured } from '@/lib/db';
import { getServerSession, unauthorizedResponse, databaseUnavailableResponse } from '@/lib/auth';
import type { CloudSummaryResponse } from '@/types/sync';

export async function GET(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return databaseUnavailableResponse();
  }

  const session = await getServerSession(req.headers);
  if (!session) {
    return unauthorizedResponse();
  }

  const userId = session.user.id;
  const pool = getDbPool();

  try {
    // Run parallel queries to count active rows scoped strictly by user_id = $1, plus user_preferences existence check
    const [
      workoutHistoryRes,
      routinesRes,
      foldersRes,
      customExercisesRes,
      measurementsRes,
      progressPhotosRes,
      customFoodsRes,
      foodLogsRes,
      savedMealsRes,
      waterDaysRes,
      preferencesRes,
    ] = await Promise.all([
      pool.query(
        'SELECT COUNT(*)::int AS count FROM workout_sessions WHERE user_id = $1 AND (deleted_at IS NULL)',
        [userId]
      ),
      pool.query(
        'SELECT COUNT(*)::int AS count FROM routines WHERE user_id = $1 AND (deleted_at IS NULL)',
        [userId]
      ),
      pool.query(
        'SELECT COUNT(*)::int AS count FROM routine_folders WHERE user_id = $1 AND (deleted_at IS NULL)',
        [userId]
      ),
      pool.query(
        'SELECT COUNT(*)::int AS count FROM custom_exercises WHERE user_id = $1 AND (deleted_at IS NULL)',
        [userId]
      ),
      pool.query(
        'SELECT COUNT(*)::int AS count FROM body_measurements WHERE user_id = $1 AND (deleted_at IS NULL)',
        [userId]
      ),
      pool.query(
        'SELECT COUNT(*)::int AS count FROM progress_photos WHERE user_id = $1 AND (deleted_at IS NULL)',
        [userId]
      ),
      pool.query(
        'SELECT COUNT(*)::int AS count FROM custom_foods WHERE user_id = $1 AND (deleted_at IS NULL)',
        [userId]
      ),
      pool.query(
        'SELECT COUNT(*)::int AS count FROM food_logs WHERE user_id = $1 AND (deleted_at IS NULL)',
        [userId]
      ),
      pool.query(
        'SELECT COUNT(*)::int AS count FROM saved_meals WHERE user_id = $1 AND (deleted_at IS NULL)',
        [userId]
      ),
      pool.query(
        'SELECT COUNT(*)::int AS count FROM water_logs WHERE user_id = $1 AND water_ml > 0',
        [userId]
      ),
      pool.query(
        'SELECT 1 FROM user_preferences WHERE user_id = $1 LIMIT 1',
        [userId]
      ),
    ]);

    const counts = {
      workoutHistory: workoutHistoryRes.rows[0]?.count ?? 0,
      routines: routinesRes.rows[0]?.count ?? 0,
      folders: foldersRes.rows[0]?.count ?? 0,
      customExercises: customExercisesRes.rows[0]?.count ?? 0,
      measurements: measurementsRes.rows[0]?.count ?? 0,
      progressPhotos: progressPhotosRes.rows[0]?.count ?? 0,
      customFoods: customFoodsRes.rows[0]?.count ?? 0,
      foodLogs: foodLogsRes.rows[0]?.count ?? 0,
      savedMeals: savedMealsRes.rows[0]?.count ?? 0,
      waterDays: waterDaysRes.rows[0]?.count ?? 0,
    };

    const hasPreferences = (preferencesRes.rowCount ?? 0) > 0;
    const totalCount = Object.values(counts).reduce((acc, val) => acc + val, 0);
    const hasCloudData = totalCount > 0 || hasPreferences;

    const responseBody: CloudSummaryResponse = {
      hasCloudData,
      counts,
      serverTime: new Date().toISOString(),
    };

    return NextResponse.json(responseBody, { status: 200 });
  } catch (error) {
    console.error('[API /api/sync/summary] Error fetching cloud summary:', error);
    return NextResponse.json(
      { error: 'Erro interno ao consultar resumo da conta na nuvem.' },
      { status: 500 }
    );
  }
}
