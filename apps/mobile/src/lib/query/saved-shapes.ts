import * as c from "@omicron/contract";
import type { QueryKey } from "@tanstack/react-query";
import * as z from "zod/mini";
import { passkeysSchema } from "@/lib/auth/passkey-schema";

const paged = <T extends z.ZodMiniType>(page: T) =>
  z.object({ pages: z.array(page), pageParams: z.array(z.nullable(z.string())) });

const posts = paged(c.PostPage);
const relations = c.RelationItems.shape.items;

const profileState = {
  counts: c.Profile.shape.counts,
  followState: c.FollowState,
  isMuted: z.boolean(),
  isBlocked: z.boolean(),
  locked: z.boolean(),
};

/** What each query holds in the cache (its `queryFn`'s result, not the response), by the first part of its key. */
const shapes = new Map<unknown, z.ZodMiniType>([
  ["me", c.MeResponse.shape.user],
  ["instance", c.InstanceInfo],
  ["feed", posts],
  ["post", c.Post],
  ["post-id", c.Post],
  ["related", c.PostItems.shape.items],
  ["comments", paged(c.CommentPage)],
  ["trending", c.PostItems.shape.items],
  ["suggested-users", c.SuggestedUsers.shape.items],
  ["trending-tags", c.TagList.shape.tags],
  [
    "profile",
    z.union([
      z.object({ ...profileState, remote: z.literal(false), user: c.Profile.shape.user }),
      z.object({ ...profileState, remote: z.literal(true), user: c.RemoteProfile.shape.user }),
    ]),
  ],
  ["profile-posts", posts],
  ["profile-lists", c.ReadingLists.shape.lists],
  ["relations", relations],
  ["tag", c.TagDetail],
  ["tag-posts", posts],
  ["followed-tags", c.TagList.shape.tags],
  ["notifications", paged(c.NotificationPage)],
  ["follow-requests", c.FollowRequests.shape.items],
  ["lists", c.ReadingLists.shape.lists],
  ["list", c.ReadingListDetail],
  ["list-items", posts],
  ["own-posts", posts],
  ["dashboard", c.DashboardSummary],
  ["muted", relations],
  ["blocked", relations],
  ["webhook-tokens", c.WebhookTokens.shape.tokens],
  ["connected-apps", c.ConnectedApps.shape.connections],
  ["passkeys", passkeysSchema],
  ["passkeys-available", z.boolean()],
  ["admin-email-changes", c.EmailChangeRequestList],
]);

export function shapeOf([kind, detail]: QueryKey): z.ZodMiniType | undefined {
  return kind === "own-posts" && detail === "counts" ? c.OwnPostCounts : shapes.get(kind);
}

/** Whether data saved by other code still fits what this code expects; a query without a shape never does. */
export function fitsShape(queryKey: QueryKey, data: unknown): boolean {
  const shape = shapeOf(queryKey);
  return shape !== undefined && z.validate(shape, data);
}
