import 'dotenv/config';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dbConfig } from './pool.js';

const schemaPath = join(dirname(fileURLToPath(import.meta.url)), 'schema.sql');

async function migrate() {
  const { database, ...serverConfig } = dbConfig;

  // Connect without selecting a database so we can create it if it is missing.
  const connection = await mysql.createConnection({ ...serverConfig, multipleStatements: true });

  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\` ` +
        'DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',
    );
    await connection.changeUser({ database });

    const schema = await readFile(schemaPath, 'utf8');
    await connection.query(schema);

    const [tables] = await connection.query(
      'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name',
      [database],
    );

    console.log(`Migrated "${database}" on ${serverConfig.host}:${serverConfig.port}`);
    console.log(`Tables: ${tables.map((t) => t.name).join(', ') || '(none)'}`);
  } finally {
    await connection.end();
  }
}

migrate().catch((err) => {
  console.error(`Migration failed: ${err.message}`);
  process.exit(1);
});
