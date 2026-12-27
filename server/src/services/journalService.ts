import { z } from 'zod';
import db, { nextStamp } from '../database.js';
import { entryFromRow } from './syncService.js';
import { AppError } from '../middleware/errorHandler.js';
import type { JournalEntry, JournalRow } from '../types.js';

export const createJournalSchema = z.object({
  id: z.string().uuid('id must be a valid UUIDv4'),
  title: z.string().default(''),
  content: z.string().default(''),
  journal_date: z.string().datetime({ message: 'journal_date must be ISO 8601' }),
  created_at: z.string().datetime({ message: 'created_at must be ISO 8601' }),
  updated_at: z.string().datetime({ message: 'updated_at must be ISO 8601' }),
});

export const updateJournalSchema = z.object({
  title: z.string().optional(),
  content: z.string().optional(),
  journal_date: z.string().datetime({ message: 'journal_date must be ISO 8601' }).optional(),
  updated_at: z.string().datetime({ message: 'updated_at must be ISO 8601' }),
});

export function getAllJournals(userId: string, since?: string): JournalEntry[] {
  let rows: JournalRow[];

  if (since) {
    rows = db
      .prepare('SELECT * FROM journals WHERE user_id = ? AND changed_at > ? ORDER BY journal_date DESC')
      .all(userId, since) as JournalRow[];
  } else {
    rows = db.prepare('SELECT * FROM journals WHERE user_id = ? ORDER BY journal_date DESC').all(userId) as JournalRow[];
  }

  return rows.map(entryFromRow);
}

export function getJournalById(userId: string, id: string): JournalEntry {
  const row = db.prepare('SELECT * FROM journals WHERE id = ? AND user_id = ?').get(id, userId) as
    | JournalRow
    | undefined;

  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'Journal not found');
  }

  return entryFromRow(row);
}

export function createJournal(userId: string, entry: z.infer<typeof createJournalSchema>): JournalEntry {
  const parsed = createJournalSchema.parse(entry);

  const existing = db.prepare('SELECT id FROM journals WHERE id = ? AND user_id = ?').get(parsed.id, userId);
  if (existing) {
    throw new AppError(409, 'CONFLICT', 'Journal with this ID already exists');
  }

  db.prepare(
    `INSERT INTO journals (id, user_id, title, content, journal_date, created_at, updated_at, changed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(parsed.id, userId, parsed.title, parsed.content, parsed.journal_date, parsed.created_at, parsed.updated_at, nextStamp());

  return getJournalById(userId, parsed.id);
}

export function updateJournal(
  userId: string,
  id: string,
  updates: z.infer<typeof updateJournalSchema>
): JournalEntry {
  const parsed = updateJournalSchema.parse(updates);

  const existing = db.prepare('SELECT id FROM journals WHERE id = ? AND user_id = ?').get(id, userId);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Journal not found');
  }

  const setClauses: string[] = [];
  const values: string[] = [];

  if (parsed.title !== undefined) {
    setClauses.push('title = ?');
    values.push(parsed.title);
  }
  if (parsed.content !== undefined) {
    setClauses.push('content = ?');
    values.push(parsed.content);
  }
  if (parsed.journal_date !== undefined) {
    setClauses.push('journal_date = ?');
    values.push(parsed.journal_date);
  }

  setClauses.push('updated_at = ?', 'changed_at = ?');
  values.push(parsed.updated_at, nextStamp(), id, userId);

  db.prepare(`UPDATE journals SET ${setClauses.join(', ')} WHERE id = ? AND user_id = ?`).run(...values);

  return getJournalById(userId, id);
}

export function deleteJournal(userId: string, id: string): { id: string; deleted: boolean; updated_at: string } {
  const existing = db.prepare('SELECT id FROM journals WHERE id = ? AND user_id = ?').get(id, userId);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Journal not found');
  }

  const now = new Date().toISOString();

  db.prepare('UPDATE journals SET deleted = 1, updated_at = ?, changed_at = ? WHERE id = ? AND user_id = ?').run(now, nextStamp(), id, userId);

  return { id, deleted: true, updated_at: now };
}
