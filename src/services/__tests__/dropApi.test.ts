import { describe, expect, it } from 'vitest'
import { dropApiService, isBackendConfigured } from '../dropApi'

describe('dropApiService (Phase 2 honesty guarantees)', () => {
  it('reports backend unconfigured when VITE_API_BASE_URL is unset', () => {
    expect(isBackendConfigured()).toBe(false)
  })

  it('rejects non-6-digit access codes before making network calls', async () => {
    const res = await dropApiService.getDropByCode('12ab')
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error.code).toBe('INVALID_CODE')
    }
  })

  it('returns BACKEND_NOT_CONFIGURED instead of fake success for Drop creation and retrieval', async () => {
    const initRes = await dropApiService.initDrop()
    expect(initRes.ok).toBe(false)
    if (!initRes.ok) {
      expect(initRes.error.code).toBe('BACKEND_NOT_CONFIGURED')
    }

    const getRes = await dropApiService.getDropByCode('482915')
    expect(getRes.ok).toBe(false)
    if (!getRes.ok) {
      expect(getRes.error.code).toBe('BACKEND_NOT_CONFIGURED')
    }

    const dlRes = await dropApiService.requestItemDownload('item-1', '482915')
    expect(dlRes.ok).toBe(false)
    if (!dlRes.ok) {
      expect(dlRes.error.code).toBe('BACKEND_NOT_CONFIGURED')
    }
  })
})
