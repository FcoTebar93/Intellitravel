import pg from "pg";

const adminUrl = "postgresql://travelmind:travelmind@localhost:5434/travelmind";
const url = new URL(adminUrl);
url.pathname = "/travelmind_test";
console.log("rewritten", url.toString());

const pool = new pg.Pool({
  connectionString: adminUrl,
  max: 1,
  connectionTimeoutMillis: 3000,
});
const current = await pool.query("select current_database()");
console.log("admin", current.rows[0]);
const exists = await pool.query(
  "select exists(select 1 from pg_database where datname = 'travelmind_test') as exists",
);
console.log("exists", exists.rows[0]);
await pool.end();

const test = new pg.Pool({
  connectionString: url.toString(),
  max: 1,
  connectionTimeoutMillis: 3000,
});
const selected = await test.query("select current_database()");
console.log("test", selected.rows[0]);
await test.end();
