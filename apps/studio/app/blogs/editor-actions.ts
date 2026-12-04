import type { BlogEditorActions } from "../../lib/blog/editor-view";
import {
  deleteBlogPostAction,
  deleteBlogVersionAction,
  discardBlogChangesAction,
  publishBlogPostAction,
  unpublishBlogVersionAction,
} from "./actions";

/** The editor's publishing buttons (server actions), for the post pages. */
export const blogEditorActions: BlogEditorActions = {
  publish: publishBlogPostAction,
  unpublish: unpublishBlogVersionAction,
  discard: discardBlogChangesAction,
  deleteVersion: deleteBlogVersionAction,
  deletePost: deleteBlogPostAction,
};
