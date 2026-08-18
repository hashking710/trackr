import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { config } from "../config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function openDb(): DatabaseSync {
  const db = new DatabaseSync(config.databasePath);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");

  const schema = readFileSync(path.join(__dirname, "schema.sql"), "utf-8");
  db.exec(schema);

  runMigrations(db);

  return db;
}

/**
 * schema.sql's CREATE TABLE IF NOT EXISTS only applies to brand-new
 * databases — it's a no-op against an existing table, so columns added to
 * schema.sql later need an explicit ALTER TABLE here too. SQLite has no
 * "ADD COLUMN IF NOT EXISTS", so we just swallow the duplicate-column error.
 */
function runMigrations(db: DatabaseSync): void {
  const migrations = ["ALTER TABLE packages ADD COLUMN notify_mode TEXT NOT NULL DEFAULT 'milestones'"];
  for (const sql of migrations) {
    try {
      db.exec(sql);
    } catch (err) {
      if (!(err as Error).message.includes("duplicate column")) throw err;
    }
  }
}
