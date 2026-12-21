<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { PUBLIC_APP_NAME } from "$app/env/public";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { DropdownMenu } from "bits-ui";
  import { ApiError, endpoints } from "#lib/api/index.js";
  import Icon from "#lib/components/Icon.svelte";
  import ImageDisplay from "#lib/components/ImageDisplay.svelte";
  import InstanceLogo from "#lib/components/InstanceLogo.svelte";
  import {
    notificationAction,
    notificationHref,
    notificationIcon,
    notificationSubject,
  } from "#lib/components/notifications.js";
  import SearchBar from "#lib/components/SearchBar.svelte";
  import Avatar from "#lib/components/ui/Avatar.svelte";
  import Button from "#lib/components/ui/Button.svelte";
  import { timeAgo } from "#lib/format.js";
  import { IMAGE_DISPLAY_OPTIONS, imageDisplay, type ImageDisplayPreference } from "#lib/imageDisplay.svelte.js";
  import { postPath } from "#lib/links.js";
  import { loadAuthClient } from "#lib/loadAuthClient.js";
  import { notifications } from "#lib/notifications.svelte.js";
  import { type FeedTab, feedTab, reading } from "#lib/prefs.svelte.js";
  import { theme } from "#lib/theme.svelte.js";
  import { timeZone } from "#lib/timezone.svelte.js";
  import type { Notification, User } from "#lib/types.js";

  // `minimal` strips the nav down to logo + theme toggle for standalone pages
  // (auth screens), which carry their own focused layout. `appName` comes from
  // the instance settings, falling back to the build-time env then the default.
  let {
    user,
    minimal = false,
    appName = PUBLIC_APP_NAME || "Omicron",
  }: {
    user: User | null;
    minimal?: boolean;
    appName?: string;
  } = $props();

  const inviteOnly = $derived(
    (page.data as { instance?: { inviteOnly?: boolean } | null }).instance?.inviteOnly === true,
  );

  async function logout() {
    await (await loadAuthClient()).signOut();
    // Reload data on the way home, not in place: on a protected page that would
    // rerun its guard and bounce through /login first.
    await goto("/", { refreshAll: true });
  }

  let lastFeed = $state<FeedTab | null>(null);
  let randomLoading = $state(false);
  let randomMessage = $state("");

  function homeFeed(): FeedTab {
    return (
      feedTab(page.url.searchParams.get("tab")) ??
      feedTab((page.data as { tab?: string }).tab) ??
      reading.defaultFeed ??
      "for-you"
    );
  }

  // Keep rolling within the chosen feed after navigating from it to an article.
  $effect(() => {
    if (page.url.pathname === "/") lastFeed = homeFeed();
  });

  async function openRandomPost() {
    if (randomLoading) return;
    randomLoading = true;
    randomMessage = "";
    const scope = page.url.pathname === "/" ? homeFeed() : (lastFeed ?? reading.defaultFeed ?? "for-you");
    lastFeed = scope;
    try {
      const { post } = await endpoints().randomPost(scope, scope === "for-you" ? null : reading.feedLangQuery());
      if (post) await goto(postPath(post));
      else randomMessage = "No posts match your current feed filters.";
    } catch (e) {
      randomMessage = e instanceof ApiError ? e.message : "Couldn't open a random post. Try again.";
    } finally {
      randomLoading = false;
    }
  }

  // Verbatim Bits UI docs DropdownMenu.Item class.
  const itemClass =
    "rounded-button data-highlighted:bg-muted ring-0! ring-transparent! flex h-10 w-full cursor-pointer select-none items-center gap-2.5 py-3 pl-3 pr-1.5 text-sm font-medium focus-visible:outline-hidden";

  // Notification bell state. The unread badge is driven by the polling store
  // (started/stopped with the signed-in user below); the list is fetched fresh
  // each time the dropdown opens, then marked read so the badge clears.
  let notifItems = $state<Notification[]>([]);
  let notifLoading = $state(false);

  async function loadNotifications() {
    notifLoading = true;
    try {
      const notificationPage = await endpoints().notifications();
      notifItems = notificationPage.items;
      // The polled count can lag; an unread row on screen is reason enough.
      if (notifications.count > 0 || notificationPage.items.some((n) => !n.read))
        await endpoints().markAllNotificationsRead();
      notifications.clear();
    } catch {
      // Leave any previously loaded items; the bell stays usable.
    } finally {
      notifLoading = false;
    }
  }

  // Poll for unread notifications only while signed in.
  $effect(() => {
    if (user) notifications.start();
    else notifications.stop();
  });
</script>

{#snippet accountItems(user: User)}
  <div class="px-3 py-2">
    <p class="truncate text-sm font-semibold text-foreground">{user.displayName}</p>
    <p class="truncate text-xs text-muted-foreground">@{user.username}</p>
  </div>
  <DropdownMenu.Separator class="-mx-1 my-1 h-px bg-muted" />
  <DropdownMenu.Item onSelect={() => goto(`/@${user.username}`)} class={itemClass}>
    <Icon name="user" size={18} /> Profile
  </DropdownMenu.Item>
  {#if user.isPrivate}
    <DropdownMenu.Item onSelect={() => goto("/follow-requests")} class={itemClass}>
      <Icon name="lock" size={18} /> Follow requests
    </DropdownMenu.Item>
  {/if}
  <DropdownMenu.Item onSelect={() => goto("/compose")} class={itemClass}>
    <Icon name="compose" size={18} /> Write an article
  </DropdownMenu.Item>
  <DropdownMenu.Item onSelect={() => goto("/posts/manage")} class={itemClass}>
    <Icon name="posts" size={18} /> Your posts
  </DropdownMenu.Item>
  <DropdownMenu.Item onSelect={() => goto("/lists")} class={itemClass}>
    <Icon name="library" size={18} /> Lists
  </DropdownMenu.Item>
  <DropdownMenu.Separator class="-mx-1 my-1 h-px bg-muted" />
  <DropdownMenu.Item onSelect={() => goto("/dashboard")} class={itemClass}>
    <Icon name="chart" size={18} /> Stats
  </DropdownMenu.Item>
  {#if user.isAdmin || user.isModerator}
    <DropdownMenu.Item onSelect={() => goto("/admin")} class={itemClass}>
      <Icon name="gavel" size={18} />
      {user.isAdmin ? "Admin" : "Moderation"}
    </DropdownMenu.Item>
  {/if}
  <DropdownMenu.Item onSelect={() => goto("/settings")} class={itemClass}>
    <Icon name="settings" size={18} /> Settings
  </DropdownMenu.Item>
  <DropdownMenu.Separator class="-mx-1 my-1 h-px bg-muted" />
  <DropdownMenu.Item onSelect={logout} class={itemClass}>
    <Icon name="logout" size={18} /> Sign out
  </DropdownMenu.Item>
{/snippet}

{#snippet compactMenu(user: User | null)}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger
      class="inline-flex size-9 items-center justify-center rounded-full text-foreground select-none hover:bg-muted focus-visible:outline-hidden active:scale-[0.98] sm:hidden"
      aria-label="Menu"
    >
      <Icon name="menu" size={20} />
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        sideOffset={8}
        align="end"
        class="z-30 max-h-[calc(100dvh-5rem)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-muted bg-background px-1 py-1.5 shadow-popover focus-visible:outline-hidden"
      >
        {#if user}
          {@render accountItems(user)}
          <DropdownMenu.Separator class="-mx-1 my-1 h-px bg-muted" />
          <DropdownMenu.Item onSelect={openRandomPost} class={itemClass}>
            <Icon name="dices" size={18} /> Random post
          </DropdownMenu.Item>
        {:else}
          <DropdownMenu.Item onSelect={() => goto("/login")} class={itemClass}>
            <Icon name="user" size={18} /> Sign in
          </DropdownMenu.Item>
        {/if}
        <DropdownMenu.Item onSelect={() => theme.toggle()} class={itemClass}>
          <span class="inline-flex items-center gap-2.5 dark:hidden"><Icon name="moon" size={18} /> Dark theme</span>
          <span class="hidden items-center gap-2.5 dark:inline-flex"><Icon name="sun" size={18} /> Light theme</span>
        </DropdownMenu.Item>
        <DropdownMenu.Separator class="-mx-1 my-1 h-px bg-muted" />
        <DropdownMenu.Group>
          <DropdownMenu.GroupHeading class="px-3 py-1.5 text-xs font-medium text-muted-foreground">
            Images
          </DropdownMenu.GroupHeading>
          <DropdownMenu.RadioGroup
            value={imageDisplay.preference}
            onValueChange={(value) => imageDisplay.set(value as ImageDisplayPreference)}
          >
            {#each IMAGE_DISPLAY_OPTIONS as option (option.value)}
              <DropdownMenu.RadioItem value={option.value} class={itemClass}>
                {#snippet children({ checked })}
                  {option.label}
                  {#if checked}<Icon name="check" size={16} class="ml-auto" />{/if}
                {/snippet}
              </DropdownMenu.RadioItem>
            {/each}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Group>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
{/snippet}

<header class="sticky top-0 z-20 bg-background/80 backdrop-blur-sm">
  <nav class="relative mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
    <!-- `min-w-0` + `truncate`: the instance name is operator-chosen and can be
         long, and a narrow phone leaves the row barely wider than its contents.
         Without them the name refuses to give up width and the right-hand
         controls ride over it instead. -->
    <Button href="/" variant="plain" class="flex min-w-0 items-center gap-2 text-foreground hover:opacity-80">
      <InstanceLogo width={28} height={28} class="h-7 w-auto shrink-0" />
      <span class="truncate text-xl font-bold tracking-tight">{appName}</span>
    </Button>

    {#if !minimal}
      <!-- Centered search pill (sm and up) -->
      <div class="absolute top-1/2 left-1/2 hidden -translate-x-1/2 -translate-y-1/2 sm:block">
        <SearchBar />
      </div>
    {/if}

    <div class="flex shrink-0 items-center gap-1.5">
      <!-- Below sm only search, the bell and a sign-up button stay in the row; the rest moves into the menu. -->
      <div class={minimal ? "flex items-center gap-1.5" : "hidden items-center gap-1.5 sm:flex"}>
        <ImageDisplay />
      </div>
      {#if !minimal}
        <!-- Icon-only search fallback (below sm) — the pill is hidden here -->
        <Button
          href="/search"
          variant="icon"
          class="border-0! shadow-none! sm:hidden"
          aria-label="Search"
          title="Search"
        >
          <Icon name="search" size={18} />
        </Button>
      {/if}

      <div class={minimal ? "flex" : "hidden sm:flex"}>
        <Button
          onclick={() => theme.toggle()}
          variant="icon"
          class="border-0! shadow-none!"
          aria-label="Toggle dark mode"
          title="Toggle theme"
        >
          <!-- Both icons render; the `dark` class app.html sets before first paint picks
               one, since the server can't know the theme and the icon would flip. -->
          <span class="inline-flex dark:hidden"><Icon name="moon" size={18} /></span>
          <span class="hidden dark:inline-flex"><Icon name="sun" size={18} /></span>
        </Button>
      </div>

      {#if minimal}
        <!-- nothing else: auth pages own their own sign-in / register actions -->
      {:else if user}
        <DropdownMenu.Root onOpenChange={(open) => open && loadNotifications()}>
          <DropdownMenu.Trigger
            class="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground select-none hover:bg-muted focus-visible:outline-hidden active:scale-[0.98]"
            aria-label="Notifications"
          >
            <Icon name="bell" size={18} />
            {#if notifications.count > 0}
              <span
                class="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-xxs leading-none font-semibold text-background"
              >
                {notifications.count > 99 ? "99+" : notifications.count}
              </span>
            {/if}
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              sideOffset={8}
              align="end"
              class="z-30 w-[360px] max-w-[calc(100vw-2rem)] rounded-xl border border-muted bg-background p-1 shadow-popover focus-visible:outline-hidden"
            >
              <p class="px-3 py-2 text-sm font-semibold text-foreground">Notifications</p>
              <DropdownMenu.Separator class="-mx-1 my-1 h-px bg-muted" />
              {#if notifLoading && notifItems.length === 0}
                <p class="px-3 py-6 text-center text-sm text-muted-foreground">Loading…</p>
              {:else if notifItems.length === 0}
                <p class="px-3 py-6 text-center text-sm text-muted-foreground">No notifications yet.</p>
              {:else}
                <div class="max-h-[60vh] overflow-y-auto">
                  {#each notifItems as n (n.id)}
                    {const href = $derived(notificationHref(n))}
                    <DropdownMenu.Item
                      onSelect={() => href && goto(href)}
                      class="flex w-full cursor-pointer items-start gap-3 rounded-button px-3 py-2.5 ring-0! ring-transparent! select-none focus-visible:outline-hidden data-highlighted:bg-muted {n.read
                        ? ''
                        : 'bg-muted/40'}"
                    >
                      <div class="relative shrink-0">
                        {#if n.actor}
                          <Avatar name={n.actor.displayName} src={n.actor.avatarUrl ?? undefined} size={36} />
                          <span
                            class="absolute -right-1 -bottom-1 flex h-4 w-4 items-center justify-center rounded-full bg-background text-muted-foreground"
                          >
                            <Icon name={notificationIcon(n.type)} size={12} />
                          </span>
                        {:else}
                          <!-- Nobody did this — the instance did. An avatar with a "?" in it
                               would be claiming otherwise, so the icon stands alone. -->
                          <div
                            class="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground"
                          >
                            <Icon name={notificationIcon(n.type)} size={16} />
                          </div>
                        {/if}
                      </div>
                      <div class="min-w-0 flex-1">
                        <p class="text-sm leading-snug text-foreground">
                          <span class="font-semibold">{notificationSubject(n)}</span>
                          {notificationAction(n.type)}
                        </p>
                        {#if n.postTitle}
                          <p class="truncate text-xs text-muted-foreground">{n.postTitle}</p>
                        {:else if n.commentSnippet}
                          <p class="truncate text-xs text-muted-foreground">{n.commentSnippet}</p>
                        {/if}
                        <p class="mt-0.5 text-xs text-muted-foreground">{timeAgo(n.createdAt, timeZone.current)}</p>
                      </div>
                    </DropdownMenu.Item>
                  {/each}
                </div>
              {/if}
              <DropdownMenu.Separator class="-mx-1 my-1 h-px bg-muted" />
              <DropdownMenu.Item
                onSelect={() => goto("/notifications")}
                class="flex h-10 w-full cursor-pointer items-center justify-center rounded-button text-sm font-medium ring-0! ring-transparent! select-none focus-visible:outline-hidden data-highlighted:bg-muted"
              >
                See all
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        <div class="hidden sm:flex">
          <Button
            onclick={openRandomPost}
            variant="icon"
            class="border-0! shadow-none!"
            aria-label="Random post"
            title="Random post"
            aria-busy={randomLoading}
            disabled={randomLoading}
          >
            <Icon name="dices" size={18} />
          </Button>
        </div>

        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            class="hidden items-center justify-center rounded-full select-none active:scale-[0.98] sm:inline-flex"
            aria-label="Account menu"
          >
            <Avatar name={user.displayName} src={user.avatarUrl ?? undefined} size={34} />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              sideOffset={8}
              align="end"
              class="z-30 w-[229px] rounded-xl border border-muted bg-background px-1 py-1.5 shadow-popover focus-visible:outline-hidden"
            >
              {@render accountItems(user)}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        {@render compactMenu(user)}
      {:else}
        <Button href="/login" variant="ghost" class="hidden text-muted-foreground sm:inline-flex">Sign in</Button>
        {#if !inviteOnly}
          <Button href="/register" variant="solid">Get started</Button>
        {/if}
        {@render compactMenu(null)}
      {/if}
    </div>
  </nav>
  {#if randomMessage}
    <p role="status" class="mx-auto max-w-6xl px-4 pb-3 text-right text-sm text-muted-foreground">{randomMessage}</p>
  {/if}
</header>
