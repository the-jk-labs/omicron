<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { page } from "$app/state";
  import { Tabs, Separator } from "bits-ui";
  import { untrack } from "svelte";
  import { fitPre } from "#lib/actions/fitPre.js";
  import { endpoints } from "#lib/api/index.js";
  import FollowButton from "#lib/components/FollowButton.svelte";
  import FollowListDialog from "#lib/components/FollowListDialog.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import LoadMoreButton from "#lib/components/LoadMoreButton.svelte";
  import PageTitle from "#lib/components/PageTitle.svelte";
  import PostCard from "#lib/components/PostCard.svelte";
  import ProfileLinkIcon from "#lib/components/ProfileLinkIcon.svelte";
  import ProfileLinksCard from "#lib/components/ProfileLinksCard.svelte";
  import ProfileMenu from "#lib/components/ProfileMenu.svelte";
  import ReadingListCard from "#lib/components/ReadingListCard.svelte";
  import RssButton from "#lib/components/RssButton.svelte";
  import TagList from "#lib/components/TagList.svelte";
  import Time from "#lib/components/Time.svelte";
  import Avatar from "#lib/components/ui/Avatar.svelte";
  import Button from "#lib/components/ui/Button.svelte";
  import { proxyImageHtml } from "#lib/imageProxy.js";
  import { platformMeta } from "#lib/profileLinks.js";
  import type { Post } from "#lib/types.js";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  const profile = $derived(data.profile);
  // Self/edit/follow only apply to local profiles; remote browsing is read-only.
  const isSelf = $derived(!data.remote && data.user?.id === profile.user.id);
  // A private local profile the viewer can't see into: header + counts render,
  // but posts, reading lists and the follower/following member lists are hidden
  // behind a "This account is private" notice (Instagram-style).
  const locked = $derived(!data.remote && data.profile.locked);
  // A frozen account reads as deactivated: no follow, no articles, no detail. Remote profiles are never frozen.
  const frozen = $derived(!data.remote && data.profile.frozen);
  // Followers removed live from the "Remove follower" dialog, so the count on
  // the page reflects the change without a reload. Reset when the profile
  // changes (navigation to another handle).
  let removedFollowers = $state(0);
  $effect(() => {
    profile.user.id;
    removedFollowers = 0;
  });
  const followerCount = $derived(profile.counts.followers - removedFollowers);
  const isAdmin = $derived(!data.remote && "isAdmin" in profile.user && profile.user.isAdmin);
  const isModerator = $derived(!data.remote && "isModerator" in profile.user && profile.user.isModerator);
  // Public reading lists (local profiles only); the owner also sees their private ones.
  const lists = $derived(!data.remote ? data.lists : []);
  // Profile links exist on local profiles only; remote actors carry none.
  const profileLinks = $derived(!data.remote && "links" in profile.user ? profile.user.links : []);
  // The custom About section, rendered from Markdown and sanitized on the
  // backend. Local profiles only — it has no ActivityPub equivalent, so remote
  // actors never carry one.
  const customSectionHtml = $derived(
    !data.remote && "customSectionHtml" in profile.user ? profile.user.customSectionHtml : "",
  );

  let posts = $state<Post[]>(untrack(() => data.page.items));
  let cursor = $state<string | null>(untrack(() => data.page.nextCursor));
  let loading = $state(false);
  // Reset the paginated list when navigating between profiles client-side;
  // "load more" appends to `posts` without changing `data`, so it isn't undone.
  $effect(() => {
    posts = data.page.items;
    cursor = data.page.nextCursor;
  });

  // "Recommendations" tab: posts this profile has recommended ("reposted").
  let recommended = $state<Post[]>(untrack(() => data.recommendations.items));
  let recommendedCursor = $state<string | null>(untrack(() => data.recommendations.nextCursor));
  let recommendedLoading = $state(false);
  $effect(() => {
    recommended = data.recommendations.items;
    recommendedCursor = data.recommendations.nextCursor;
  });

  async function loadMoreRecommended() {
    if (!recommendedCursor) return;
    recommendedLoading = true;
    try {
      const handle = profile.user.username;
      const next = data.remote
        ? await endpoints().remoteUserRecommendations(handle, recommendedCursor)
        : await endpoints().userRecommendations(handle, recommendedCursor);
      recommended = [...recommended, ...next.items];
      recommendedCursor = next.nextCursor;
    } finally {
      recommendedLoading = false;
    }
  }

  // The full fediverse address (@user@host). Remote handles already carry the
  // host; for local users it is the host this page was requested from.
  const fediHandle = $derived(data.remote ? `@${profile.user.username}` : `@${profile.user.username}@${page.url.host}`);

  let copied = $state(false);
  async function copyHandle() {
    try {
      await navigator.clipboard.writeText(fediHandle);
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      // Clipboard unavailable (insecure context); silently ignore.
    }
  }

  async function loadMore() {
    if (!cursor) return;
    loading = true;
    try {
      const handle = profile.user.username;
      const next = data.remote
        ? await endpoints().remoteUserPosts(handle, cursor)
        : await endpoints().userPosts(handle, cursor);
      posts = [...posts, ...next.items];
      cursor = next.nextCursor;
    } finally {
      loading = false;
    }
  }
</script>

<PageTitle text={profile.user.displayName} />

<!-- Responsive grid. Mobile (app-style): avatar + action on the top row, identity
     stacked full-width below. Desktop (sm+): the original three-column row —
     avatar · identity · action. -->
<header
  class="mb-8 grid grid-cols-[auto_1fr] items-start gap-x-4 gap-y-4 pb-2 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-y-0"
>
  <div class="col-start-1 row-start-1 self-center sm:self-start">
    <Avatar name={profile.user.displayName} src={profile.user.avatarUrl ?? undefined} size={72} />
  </div>

  {#if data.remote}
    {#if data.user}
      <div class="col-start-2 row-start-1 flex shrink-0 items-center gap-2 self-center justify-self-end sm:col-start-3">
        <FollowButton username={data.profile.user.username} following={data.profile.isFollowing} remote />
        <ProfileMenu
          username={data.profile.user.username}
          muted={data.profile.isMuted}
          blocked={data.profile.isBlocked}
          remote
        />
      </div>
    {/if}
  {:else}
    <div class="col-start-2 row-start-1 flex shrink-0 items-center gap-2 self-center justify-self-end sm:col-start-3">
      <!-- Subscribing needs no account, so this shows for signed-out visitors
           too — unlike the follow/edit actions beside it. -->
      {#if data.seo?.indexingEnabled !== false}
        <RssButton
          path={`/@${profile.user.username}/feed.xml`}
          label={`Copy RSS feed link for ${profile.user.displayName}`}
        />
      {/if}
      {#if isSelf}
        <Button href="/settings" variant="outline" size="sm">
          <Icon name="edit" size={15} /> Edit profile
        </Button>
      {:else if data.user}
        {#if !frozen}
          <FollowButton
            username={data.profile.user.username}
            following={data.profile.isFollowing}
            followState={data.profile.followState}
          />
        {/if}
        <ProfileMenu
          username={data.profile.user.username}
          muted={data.profile.isMuted}
          blocked={data.profile.isBlocked}
        />
      {/if}
    </div>
  {/if}

  <!-- Identity block: name, handle, bio, stats. Spans both columns on mobile
       (its own row), middle column on desktop. -->
  <div class="col-span-2 row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
    <h1
      class="line-clamp-2 max-w-full overflow-hidden text-2xl font-bold tracking-tight break-words text-foreground"
      title={profile.user.displayName}
    >
      {profile.user.displayName}
    </h1>
    <div class="flex flex-wrap items-center gap-2">
      <!-- Remote usernames are `user@host`; drop the host here since the
           instance badge beside it already shows it (no duplication). -->
      <p class="truncate text-muted-foreground">@{profile.user.username.split("@")[0]}</p>
      {#if data.remote}
        <a
          href={data.profile.user.apId}
          target="_blank"
          rel="noreferrer"
          title="View on {data.profile.user.host}"
          class="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-dark-10 hover:text-foreground"
        >
          <Icon name="globe" size={12} />
          {data.profile.user.host}
        </a>
      {/if}
    </div>
    {#if profile.user.bio}<p class="mt-2 max-w-prose whitespace-pre-line text-foreground-alt">
        {profile.user.bio}
      </p>{/if}
    {#if profileLinks.length}
      <!-- Compact icon-only links; the About tab carries the labelled detail. -->
      <div class="mt-3 flex flex-wrap items-center gap-0.5">
        {#each profileLinks as link (link.platform + link.url)}
          {const meta = $derived(platformMeta(link.platform))}
          <a
            href={link.url}
            target="_blank"
            rel="me noopener noreferrer"
            title={link.label || meta.label}
            aria-label={link.label || meta.label}
            class="inline-flex size-7 items-center justify-center rounded-button text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ProfileLinkIcon platform={link.platform} size={15} />
          </a>
        {/each}
      </div>
    {/if}
    {#if profile.user.tags?.length}
      <TagList tags={profile.user.tags} class="mt-3" />
    {/if}
    <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      {#if data.remote}
        <span class="flex items-center gap-1">
          <Icon name="users" size={15} />
          <strong class="text-foreground">{profile.counts.followers}</strong> followers
        </span>
        <span>
          <strong class="text-foreground">{profile.counts.following}</strong> following
        </span>
      {:else if locked}
        <!-- Private profile: counts show, but the member lists stay hidden. -->
        <span class="flex items-center gap-1">
          <Icon name="users" size={15} />
          <strong class="text-foreground">{followerCount}</strong> followers
        </span>
        <span><strong class="text-foreground">{profile.counts.following}</strong> following</span>
      {:else}
        <FollowListDialog
          username={profile.user.username}
          kind="followers"
          title="Followers"
          canRemove={isSelf}
          onRemoved={() => removedFollowers++}
        >
          <span class="flex items-center gap-1">
            <Icon name="users" size={15} />
            <strong class="text-foreground">{followerCount}</strong> followers
          </span>
        </FollowListDialog>
        <FollowListDialog username={profile.user.username} kind="following" title="Following">
          <span><strong class="text-foreground">{profile.counts.following}</strong> following</span>
        </FollowListDialog>
      {/if}
    </div>
  </div>
</header>

<Tabs.Root value="articles" class="w-full">
  <Tabs.List class="mb-2 flex flex-wrap items-center gap-x-6 text-sm font-medium">
    <Tabs.Trigger
      value="articles"
      class="-mb-px inline-flex items-center border-b border-transparent py-3 text-muted-foreground data-[state=active]:border-foreground data-[state=active]:text-foreground"
    >
      Articles
    </Tabs.Trigger>
    {#if !data.remote && !locked}
      <Tabs.Trigger
        value="lists"
        class="-mb-px inline-flex items-center border-b border-transparent py-3 text-muted-foreground data-[state=active]:border-foreground data-[state=active]:text-foreground"
      >
        Lists
      </Tabs.Trigger>
    {/if}
    {#if !locked}
      <Tabs.Trigger
        value="recommendations"
        class="-mb-px inline-flex items-center border-b border-transparent py-3 text-muted-foreground data-[state=active]:border-foreground data-[state=active]:text-foreground"
      >
        Recommendations
      </Tabs.Trigger>
    {/if}
    <Tabs.Trigger
      value="about"
      class="-mb-px inline-flex items-center border-b border-transparent py-3 text-muted-foreground data-[state=active]:border-foreground data-[state=active]:text-foreground"
    >
      About
    </Tabs.Trigger>
  </Tabs.List>

  <Tabs.Content value="articles" class="pt-3 select-none">
    {#if frozen}
      <div class="rounded-card border border-border bg-background-alt px-6 py-12 text-center">
        <div class="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon name="lock" size={22} />
        </div>
        <p class="font-semibold text-foreground">This account is deactivated</p>
        <p class="mt-1 text-sm break-words text-muted-foreground">
          Its articles and profile details are hidden for now.
        </p>
      </div>
    {:else if locked}
      <div class="rounded-card border border-border bg-background-alt px-6 py-12 text-center">
        <div class="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon name="lock" size={22} />
        </div>
        <p class="font-semibold text-foreground">This account is private</p>
        <p class="mt-1 text-sm break-words text-muted-foreground" title={profile.user.displayName}>
          Follow {profile.user.displayName} to see their articles.
        </p>
      </div>
    {:else if posts.length === 0}
      <p class="py-10 text-center text-muted-foreground">No articles yet.</p>
    {:else}
      {#each posts as post, i (post.id)}
        <PostCard {post} eager={i < 3} />
      {/each}
      {#if cursor}
        <LoadMoreButton load={loadMore} {loading} />
      {/if}
    {/if}
  </Tabs.Content>

  {#if !data.remote}
    <Tabs.Content value="lists" class="pt-3">
      {#if lists.length === 0}
        <p class="py-10 text-center text-muted-foreground">
          {isSelf ? "You haven't shared any lists yet." : "No public lists yet."}
        </p>
      {:else}
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {#each lists as list (list.id)}
            <ReadingListCard {list} />
          {/each}
        </div>
      {/if}
    </Tabs.Content>
  {/if}

  {#if !locked}
    <Tabs.Content value="recommendations" class="pt-3 select-none">
      {#if recommended.length === 0}
        <p
          class="py-10 text-center break-words text-muted-foreground"
          title={isSelf ? undefined : profile.user.displayName}
        >
          {isSelf
            ? "You haven't recommended anything yet."
            : `${profile.user.displayName} hasn't recommended anything yet.`}
        </p>
      {:else}
        {#each recommended as post, i (post.id)}
          <PostCard {post} eager={i < 3} />
        {/each}
        {#if recommendedCursor}
          <LoadMoreButton load={loadMoreRecommended} loading={recommendedLoading} />
        {/if}
      {/if}
    </Tabs.Content>
  {/if}

  <Tabs.Content value="about" class="pt-3">
    <!-- The author's own free-form section leads the tab. Already rendered from
         Markdown and sanitized server-side (see backend lib/markdown.ts), so it
         is safe to drop straight in. -->
    {#if !data.remote && customSectionHtml}
      <!-- Full column width, not the `max-w-prose` reading measure the rest of
           the tab uses: this is a layout surface the author controls (badges,
           tables, ASCII art), and the narrower measure forced it to scroll. -->
      <div
        {@attach fitPre}
        class="prose-omicron prose-compact mb-3 w-full min-w-0 rounded-card border border-border bg-background-alt px-5 py-4"
      >
        {@html proxyImageHtml(customSectionHtml)}
      </div>
    {/if}

    {#if !data.remote && data.profile.user.links.length > 0}
      <div class="mb-3 max-w-prose">
        <ProfileLinksCard links={data.profile.user.links} />
      </div>
    {/if}

    <dl class="max-w-prose divide-y divide-border rounded-card border border-border bg-background-alt">
      <div class="flex items-center justify-between gap-3 px-4 py-3">
        <dt class="flex items-center gap-2 text-sm text-muted-foreground">
          <Icon name="at" size={15} /> Fediverse address
        </dt>
        <dd class="flex min-w-0 items-center gap-2">
          <span class="truncate text-sm text-foreground">{fediHandle}</span>
          <button
            type="button"
            onclick={copyHandle}
            title="Copy address"
            aria-label="Copy fediverse address"
            class="inline-flex size-7 shrink-0 items-center justify-center rounded-button text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Icon name={copied ? "check" : "copy"} size={15} />
          </button>
        </dd>
      </div>

      {#if !data.remote}
        {#if data.profile.user.publicEmail}
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <dt class="flex items-center gap-2 text-sm text-muted-foreground">
              <Icon name="mail" size={15} /> Email
            </dt>
            <dd class="min-w-0">
              <a
                href={`mailto:${data.profile.user.publicEmail}`}
                class="truncate text-sm text-foreground underline-offset-4 hover:underline"
              >
                {data.profile.user.publicEmail}
              </a>
            </dd>
          </div>
        {/if}

        <div class="flex items-center justify-between gap-3 px-4 py-3">
          <dt class="flex items-center gap-2 text-sm text-muted-foreground">
            <Icon name="calendar" size={15} /> Joined
          </dt>
          <dd class="text-sm text-foreground"><Time iso={data.profile.user.createdAt} kind="date" /></dd>
        </div>

        {#if isAdmin || isModerator}
          <div class="flex items-center justify-between gap-3 px-4 py-3">
            <dt class="flex items-center gap-2 text-sm text-muted-foreground">
              <Icon name="admin" size={15} /> Role
            </dt>
            <dd>
              <span
                class="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-foreground"
              >
                <Icon name="admin" size={12} />
                {isAdmin ? "Admin" : "Moderator"}
              </span>
            </dd>
          </div>
        {/if}
      {:else}
        <div class="flex items-center justify-between gap-3 px-4 py-3">
          <dt class="flex items-center gap-2 text-sm text-muted-foreground">
            <Icon name="globe" size={15} /> Profile
          </dt>
          <dd class="min-w-0">
            <a
              href={data.profile.user.apId}
              target="_blank"
              rel="noreferrer"
              class="truncate text-sm text-foreground underline-offset-4 hover:underline"
            >
              View on {data.profile.user.host}
            </a>
          </dd>
        </div>
      {/if}
    </dl>

    {#if isSelf && !profile.user.bio}
      <div class="mt-3 max-w-prose">
        <Separator.Root class="my-3 h-px bg-border" />
        <p class="text-sm text-muted-foreground">
          Your profile has no bio yet. Add one from Edit profile to tell people who you are.
        </p>
      </div>
    {/if}
  </Tabs.Content>
</Tabs.Root>
