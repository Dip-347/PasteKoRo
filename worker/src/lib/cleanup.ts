import { logEvent } from './logger'
import { deleteObjects } from './supabaseStorage'
import type { WorkerEnv } from '../types'

export interface DropDeletionResult {
  deletedObjects: number
  storageFailed: boolean
  dbDeleted: boolean
}

/**
 * Deletes a Drop's stored objects from Supabase Storage first, then removes
 * its D1 metadata & Drop record. If Storage deletion fails, marks Drop as
 * 'deleting' so scheduled cleanup retries later without stranding objects.
 */
export async function deleteDropAndStorageObjects(
  env: WorkerEnv,
  dropId: string,
): Promise<DropDeletionResult> {
  const itemRows = await env.DB.prepare(
    'SELECT object_key FROM content_items WHERE drop_id = ?',
  )
    .bind(dropId)
    .all<{ object_key: string }>()

  const keys = (itemRows.results ?? []).map((row) => row.object_key)
  const storageResult = await deleteObjects(env, keys)

  if (storageResult.failed) {
    await env.DB.prepare("UPDATE drops SET status = 'deleting' WHERE id = ?")
      .bind(dropId)
      .run()
    logEvent('warn', 'cleanup.storage_delete_failed', {
      dropId,
      objectCount: keys.length,
    })
    return {
      deletedObjects: 0,
      storageFailed: true,
      dbDeleted: false,
    }
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM content_items WHERE drop_id = ?').bind(dropId),
    env.DB.prepare('DELETE FROM upload_sessions WHERE drop_id = ?').bind(dropId),
    env.DB.prepare('DELETE FROM drops WHERE id = ?').bind(dropId),
  ])

  logEvent('info', 'cleanup.drop_deleted', {
    dropId,
    deletedObjects: storageResult.deletedCount,
  })

  return {
    deletedObjects: storageResult.deletedCount,
    storageFailed: false,
    dbDeleted: true,
  }
}
