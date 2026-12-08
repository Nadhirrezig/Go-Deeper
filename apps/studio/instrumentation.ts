// Runs once when the studio server starts: bring the library in line with the disk
// (interrupted conversions, books converted with the CLI) before the first request, then delete
// the blog photos left unsaved on the studio for a week (in the background).
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getServices } = await import("./lib/services");
  await getServices().ready;
  const [{ getBlogPool }, { localImageStore }, { sweepLocalImages }] = await Promise.all([
    import("./lib/blog/db"),
    import("./lib/blog/image-store"),
    import("./lib/blog/unused-images"),
  ]);
  const pool = getBlogPool();
  if (pool) void sweepLocalImages(pool, localImageStore());
}
