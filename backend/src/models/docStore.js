import { v4 as uuidv4 } from 'uuid'
import { Documentation } from './schemas.js'
import { isDBConnected } from '../config/db.js'

// ── In-Memory Documentation Store (with MongoDB Sync) ───────────
const docs = new Map()

const LEGACY_SEED_DOC_IDS = ['doc-1', 'doc-2', 'doc-3']

// Hydrate from MongoDB (never seed mock defaults on login)
async function hydrateDocsFromDB() {
  if (!isDBConnected()) return
  try {
    await Documentation.deleteMany({ docId: { $in: LEGACY_SEED_DOC_IDS } }).catch(() => {})

    const dbDocs = await Documentation.find({}).lean()
    docs.clear()
    if (dbDocs && dbDocs.length > 0) {
      for (const d of dbDocs) {
        docs.set(d.docId, {
          id: d.docId,
          title: d.title,
          category: d.category || 'General',
          content: d.content,
          tags: d.tags || [],
          updatedAt: d.updatedAt ? new Date(d.updatedAt).toISOString() : new Date().toISOString(),
        })
      }
      console.log(`📦 Hydrated ${dbDocs.length} documentation files from MongoDB`)
    }
  } catch (err) {
    console.warn('Could not sync documentation with MongoDB:', err.message)
  }
}

setTimeout(hydrateDocsFromDB, 2000)

export function getAllDocs() {
  return Array.from(docs.values()).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
}

export function getDocById(id) {
  return docs.get(id) || null
}

export function searchDocs(query) {
  if (!query) return getAllDocs()
  const q = query.toLowerCase()
  return getAllDocs().filter(
    (d) =>
      d.title.toLowerCase().includes(q) ||
      d.content.toLowerCase().includes(q) ||
      d.category.toLowerCase().includes(q) ||
      d.tags.some((t) => t.toLowerCase().includes(q))
  )
}

export function createDoc({ title, category = 'General', content = '', tags = [] }) {
  const id = `doc-${uuidv4().slice(0, 8)}`
  const formattedTags = Array.isArray(tags) ? tags : tags.split(',').map((t) => t.trim())
  const doc = {
    id,
    title,
    category,
    content,
    tags: formattedTags,
    updatedAt: new Date().toISOString(),
  }
  docs.set(id, doc)

  if (isDBConnected()) {
    Documentation.create({
      docId: id,
      title,
      category,
      content,
      tags: formattedTags,
      projectId: 'default',
    }).catch((err) => console.error('Failed to save document to MongoDB:', err.message))
  }

  return doc
}

export function updateDoc(id, updates) {
  const existing = docs.get(id)
  if (!existing) return null
  const formattedTags = updates.tags
    ? Array.isArray(updates.tags)
      ? updates.tags
      : updates.tags.split(',').map((t) => t.trim())
    : existing.tags

  const updated = {
    ...existing,
    ...updates,
    tags: formattedTags,
    updatedAt: new Date().toISOString(),
  }
  docs.set(id, updated)

  if (isDBConnected()) {
    Documentation.findOneAndUpdate(
      { docId: id },
      {
        $set: {
          ...(updates.title && { title: updates.title }),
          ...(updates.category && { category: updates.category }),
          ...(updates.content !== undefined && { content: updates.content }),
          ...(updates.tags && { tags: formattedTags }),
        },
      },
      { new: true }
    ).catch((err) => console.error('Failed to update document in MongoDB:', err.message))
  }

  return updated
}

export function deleteDoc(id) {
  const deleted = docs.delete(id)
  if (isDBConnected()) {
    Documentation.findOneAndDelete({ docId: id }).catch((err) =>
      console.error('Failed to delete document from MongoDB:', err.message)
    )
  }
  return deleted
}
