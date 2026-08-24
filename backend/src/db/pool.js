import mysql from 'mysql2/promise';

// Keep STRICT_TRANS_TABLES on: XAMPP's default sql_mode omits it, which would silently
// truncate an over-long bio instead of raising an error.
const SESSION_SQL_MODE = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION,NO_ZERO_DATE,NO_ZERO_IN_DATE';

// `timezone: 'Z'` below tells mysql2 to read TIMESTAMP values as UTC, but MariaDB's default
// session time_zone is SYSTEM, so it hands back local wall-clock time. Left unpinned the two
// disagree and every createdAt/updatedAt in the API is shifted by the host's UTC offset.
const SESSION_SETUP = `SET SESSION sql_mode = '${SESSION_SQL_MODE}', SESSION time_zone = '+00:00'`;

export const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3307,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'text_to_speech',
};

const pool = mysql.createPool({
  ...dbConfig,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: 'utf8mb4_unicode_ci',
  timezone: 'Z',
  // DECIMAL columns (default_rate, rate) come back as JS numbers rather than strings.
  decimalNumbers: true,
  namedPlaceholders: true,
});

pool.on('connection', (connection) => {
  connection.query(SESSION_SETUP, (err) => {
    if (err) console.error('Failed to apply session settings:', err.message);
  });
});

/** Run a query and return just the rows. */
export async function query(sql, params) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

/** Run a query and return the first row, or null. */
export async function queryOne(sql, params) {
  const rows = await query(sql, params);
  return rows[0] ?? null;
}

/** Run `fn` inside a transaction, rolling back if it throws. */
export async function transaction(fn) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await fn(connection);
    await connection.commit();
    return result;
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

/** Verify the database is reachable; throws with a readable hint if not. */
export async function assertConnection() {
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    throw new Error(
      `Cannot reach MySQL at ${dbConfig.host}:${dbConfig.port} as "${dbConfig.user}" ` +
        `(database "${dbConfig.database}"): ${err.message}\n` +
        'Check that the server is running and that DB_* values in backend/.env are correct.',
    );
  }
}

export default pool;
