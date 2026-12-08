import { describe, expect, it } from 'vitest'
import {
  createEmptyBlock,
  groupItemsByBlockOrder,
  moveBlock,
  removeBlockById,
} from '../blockOrdering'

describe('blockOrdering', () => {
  it('moves blocks up and down while respecting array bounds', () => {
    const blocks = [
      createEmptyBlock('text'),
      createEmptyBlock('image'),
      createEmptyBlock('file'),
    ]
    const ids = blocks.map((b) => b.id)

    const movedUp = moveBlock(blocks, 1, 'up')
    expect(movedUp.map((b) => b.id)).toEqual([ids[1], ids[0], ids[2]])

    const movedDown = moveBlock(blocks, 0, 'down')
    expect(movedDown.map((b) => b.id)).toEqual([ids[1], ids[0], ids[2]])

    expect(moveBlock(blocks, 0, 'up').map((b) => b.id)).toEqual(ids)
    expect(moveBlock(blocks, 2, 'down').map((b) => b.id)).toEqual(ids)
  })

  it('removes a block by ID cleanly', () => {
    const blocks = [createEmptyBlock('text'), createEmptyBlock('file')]
    const remaining = removeBlockById(blocks, blocks[0].id)
    expect(remaining).toHaveLength(1)
    expect(remaining[0].id).toBe(blocks[1].id)
  })

  it('preserves exact blockOrder and itemOrder for Receiver rendering', () => {
    const unordered = [
      { id: 'c', blockOrder: 2, itemOrder: 1, contentType: 'file' as const },
      { id: 'a', blockOrder: 0, itemOrder: 0, contentType: 'text' as const },
      { id: 'b', blockOrder: 2, itemOrder: 0, contentType: 'file' as const },
      { id: 'd', blockOrder: 1, itemOrder: 0, contentType: 'image' as const },
    ]

    const grouped = groupItemsByBlockOrder(unordered)
    expect(grouped.map((g) => g.blockOrder)).toEqual([0, 1, 2])
    expect(grouped[0].items.map((i) => i.id)).toEqual(['a'])
    expect(grouped[1].items.map((i) => i.id)).toEqual(['d'])
    expect(grouped[2].items.map((i) => i.id)).toEqual(['b', 'c'])
  })
})
