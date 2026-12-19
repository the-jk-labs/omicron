<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import {
    PUBLIC_ABUSE_EMAIL,
    PUBLIC_APP_NAME,
    PUBLIC_CONTACT_EMAIL,
    PUBLIC_CONTACT_URL,
    PUBLIC_SOURCE_URL,
  } from "$app/env/public";
  import { page } from "$app/state";
  import PageTitle from "#lib/components/PageTitle.svelte";
  import type { InstanceInfo } from "#lib/types.js";

  const instance = $derived((page.data as { instance?: InstanceInfo | null }).instance ?? null);
  const appName = $derived(instance?.name || PUBLIC_APP_NAME || "Omicron");
  const domain = $derived(instance?.domain ?? "this instance");
  const contactUrl = $derived(instance?.contactUrl || PUBLIC_CONTACT_URL?.trim() || "");
  const contactEmail = $derived(instance?.contactEmail || PUBLIC_CONTACT_EMAIL?.trim() || "");
  const abuseEmail = $derived(instance?.abuseEmail || PUBLIC_ABUSE_EMAIL?.trim() || contactEmail);
</script>

<PageTitle text="Contact" />

<article class="mx-auto max-w-3xl">
  <h1 class="text-3xl font-bold tracking-tight text-foreground">Contact</h1>
  <p class="mt-3 text-sm leading-relaxed text-muted-foreground">
    Reach the operator of <strong>{domain}</strong> ({appName}) for general inquiries, data requests, and abuse reports.
  </p>

  <div class="prose-omicron mt-8">
    <h2>General contact</h2>
    {#if contactEmail}
      <p><a href={`mailto:${contactEmail}`}>{contactEmail}</a></p>
    {:else if contactUrl}
      <p><a href={contactUrl} target="_blank" rel="noopener noreferrer">{contactUrl}</a></p>
    {:else}
      <p>
        This instance has not published a dedicated contact address yet. If you have an account, use the <em>Flag</em>
        action on the relevant post or profile. It creates a report for the moderators.
      </p>
      <p class="text-sm text-muted-foreground">
        Operators: add contact details in Admin &gt; Instance &gt; Public information.
      </p>
    {/if}

    <h2>Abuse and takedown</h2>
    {#if abuseEmail}
      <p><a href={`mailto:${abuseEmail}`}>{abuseEmail}</a></p>
    {:else}
      <p>Use the Flag action on the post or user, or write to the general contact above.</p>
    {/if}
    <p>
      Include the URL of the content, a description of the issue, and your contact information. Moderators review
      reports at <a href="/admin">/admin</a> when signed in as a moderator or admin.
    </p>

    <h2>Fediverse</h2>
    <p>
      This instance federates via ActivityPub{#if instance?.federationEnabled}
        {" "}at
        <code>{domain}</code>{:else}
        {" "}when federation is enabled{/if}. You can follow authors from any compatible server.
    </p>

    <h2>Source</h2>
    <p>
      Source code per AGPL-3.0 §13: <a
        href={PUBLIC_SOURCE_URL || "https://github.com/the-jk-labs/omicron"}
        target="_blank"
        rel="noopener noreferrer"
      >
        Source
      </a>.
    </p>
  </div>
</article>
