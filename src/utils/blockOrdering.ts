import type { ContentBlockType, DraftContentBlock } from '../types/drop'

export function createBlockId(prefix: ContentBlockType): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

export function createEmptyBlock(type: ContentBlockType): DraftContentBlock {
  const id = createBlockId(type)
  if (type === 'text') {
    return { id, type: 'text', title: '', content: '' }
  }
  if (type === 'image') {
    return { id, type: 'image', items: [] }
  }
  return { id, type: 'file', items: [] }
}

export function moveBlock<T>(
  items: T[],
  fromIndex: number,
  direction: 'up' | 'down',
): T[] {
  const targetIndex = direction === 'up' ? fromIndex - 1 : fromIndex + 1
  if (
    fromIndex < 0 ||
    fromIndex >= items.length ||
    targetIndex < 0 ||
    targetIndex >= items.length
  ) {
    return items
  }
  const next = [...items]
  const [moved] = next.splice(fromIndex, 1)
  next.splice(targetIndex, 0, moved)
  return next
}

export function removeBlockById<T extends { id: string }>(
  items: T[],
  id: string,
): T[] {
  return items.filter((item) => item.id !== id)
}

export interface OrderedReceiverBlock<T> {
  blockOrder: number
  contentType: T extends { contentType: infer C } ? C : never
  items: T[]
}

export function groupItemsByBlockOrder<
  T extends { blockOrder: number; itemOrder: number; contentType: string },
>(items: T[]): Array<{ blockOrder: number; contentType: T['contentType']; items: T[] }> {
  const sorted = [...items].sort((a, b) => {
    if (a.blockOrder !== b.blockOrder) return a.blockOrder - b.blockOrder
    return a.itemOrder - b.itemOrder
  })

  const map = new Map<number, { blockOrder: number; contentType: T['contentType']; items: T[] }>()
  for (const item of sorted) {
    const existing = map.get(item.blockOrder)
    if (existing) {
      existing.items.push(item)
    } else {
      map.set(item.blockOrder, {
        blockOrder: item.blockOrder,
        contentType: item.contentType,
        items: [item],
      })
    }
  }

  return Array.from(map.values()).sort((a, b) => a.blockOrder - b.blockOrder)
}
