// `pnpm blog:migrate` — brings the shared blog table (vipvisa's Neon database) up to date.
// Without --apply it only reports what would change. Reads BLOG_DATABASE_URL (repo-root .env).
// Node runs lib/blog/schema.ts directly (type stripping), so no build is needed.
import pg from "pg";
import { blogMigrationPlan, blogPostCounts, migrateBlog } from "../lib/blog/schema.ts";

const url = process.env.BLOG_DATABASE_URL?.trim();
if (!url) {
  console.error("BLOG_DATABASE_URL is not set: add it to the repo-root .env (see .env.example).");
  process.exit(1);
}
const apply = process.argv.includes("--apply");

// Never print the password: host and database only.
let target = "(unreadable BLOG_DATABASE_URL)";
try {
  const parsed = new URL(url);
  target = `${parsed.hostname}${parsed.pathname}`;
} catch {
  // pg reports the real problem below.
}

async function printCounts(pool) {
  const counts = await blogPostCounts(pool);
  if (!counts) {
    console.info("Posts: no blog_posts table yet.");
    return;
  }
  console.info("Posts (site / locale / status):");
  if (!counts.length) console.info("  none");
  for (const c of counts) console.info(`  ${c.site} / ${c.locale} / ${c.status}: ${c.posts}`);
}

const pool = new pg.Pool({ connectionString: url, max: 1 });
try {
  console.info(`Database: ${target}`);
  const plan = await blogMigrationPlan(pool);
  console.info(`Applied migrations: ${plan.applied.join(", ") || "none"}`);
  if (!plan.pending.length) {
    console.info("Up to date: nothing to apply.");
  } else if (!apply) {
    console.info("Pending migrations:");
    for (const m of plan.pending) console.info(`  ${m.version}. ${m.description}`);
    console.info("Dry run: nothing changed. Run it again with --apply to apply them.");
  } else {
    const applied = await migrateBlog(pool);
    console.info(`Applied: ${applied.join(", ") || "none (done by another run meanwhile)"}`);
  }
  await printCounts(pool);
} catch (error) {
  console.error(`Failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
