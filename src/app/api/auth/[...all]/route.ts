import { toNextJsHandler } from 'better-auth/next-js';
import { NextRequest } from 'next/server';
import { databaseUnavailableResponse, getAuth } from '@/lib/auth';
import { isDatabaseConfigured } from '@/lib/db';

function getHandlers() {
  return toNextJsHandler(getAuth());
}

export async function GET(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return databaseUnavailableResponse();
  }
  return getHandlers().GET(req);
}

export async function POST(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return databaseUnavailableResponse();
  }
  return getHandlers().POST(req);
}
