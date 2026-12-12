const { PGlite } = require('@electric-sql/pglite');

function testPool() {
  const db = new PGlite();
  let queue = Promise.resolve();

  async function query(sql, params = []) {
    const result = params.length ? await db.query(sql, params) : (await db.exec(sql)).at(-1);
    return { rows: result?.rows || [], rowCount: result?.rowCount ?? result?.affectedRows ?? 0 };
  }

  async function connect() {
    const previous = queue;
    let release;
    queue = new Promise(resolve => { release = resolve; });
    await previous;
    return { query, release };
  }

  return {
    connect,
    async query(sql, params) {
      const client = await connect();
      try {
        return await client.query(sql, params);
      } finally {
        client.release();
      }
    },
    async end() {
      await queue;
      await db.close();
    },
  };
}

module.exports = { testPool };
