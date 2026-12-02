import type { ReactNode } from "react";

/** A plain message in place of content: not configured, unreadable, empty. */
export function Notice({ children }: { children: ReactNode }) {
  return <p className="glass rounded-2xl p-6 text-sm text-muted-foreground">{children}</p>;
}

/** What /blogs and the editor show when BLOG_DATABASE_URL is not set. */
export function BlogDatabaseMissing() {
  return (
    <Notice>
      Les blogs ne sont pas reliés à leur base : ajoutez <code>BLOG_DATABASE_URL</code> au fichier{" "}
      <code>.env</code> (README, « Blog database »), puis redémarrez le studio.
    </Notice>
  );
}
