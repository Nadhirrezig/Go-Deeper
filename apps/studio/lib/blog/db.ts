import { Pool } from "pg";

// One pool per server process, kept on globalThis so Next.js dev reloads reuse it.
const KEY = Symbol.for("vipgroup.studio.blogPool");
type GlobalWithBlogPool = typeof globalThis & { [KEY]?: Pool | null };

/**
 * The connection to the shared blog table (vipvisa's Neon database), or null when
 * BLOG_DATABASE_URL is not set. Separate from the library's PostgreSQL (DATABASE_URL / PG*).
 */
export function getBlogPool(): Pool | null {
  const scope = globalThis as GlobalWithBlogPool;
  if (scope[KEY] === undefined) {
    const url = process.env.BLOG_DATABASE_URL?.trim();
    if (url) {
      // Neon closes idle connections on its side: keep few, and drop them first.
      const pool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 30_000 });
      pool.on("error", (error) => console.error("[studio] blog database:", error.message));
      scope[KEY] = pool;
    } else {
      scope[KEY] = null;
    }
  }
  return scope[KEY];
}
