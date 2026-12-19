<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { Dialog, Slider } from "bits-ui";
  import { untrack } from "svelte";
  import Icon from "#lib/components/Icon.svelte";
  import Button from "#lib/components/ui/Button.svelte";

  // Instagram-style avatar cropper. Given a picked image (`src` object URL), the
  // user pans (drag) and zooms (slider) inside a circular viewport; confirming
  // renders the visible square region to a WebP File the caller then uploads.
  //
  // The crop is square (avatars render as circles everywhere via object-cover),
  // which also fixes non-square photos being squished into the avatar frame.
  let {
    open = $bindable(false),
    src,
    onCrop,
  }: {
    open?: boolean;
    src: string | null;
    /** Saves the crop; the dialog stays open, showing the message, if it throws. */
    onCrop: (file: File) => void | Promise<void>;
  } = $props();

  // CSS size of the square editing viewport, and the size of the exported image.
  // 512px is comfortably above the ~160px avatars ever render at, so the upload
  // pipeline (prepareImage) downscales rather than upscales.
  const VIEWPORT = 280;
  const OUTPUT = 512;

  let img = $state<HTMLImageElement | null>(null);
  let natural = $state({ w: 0, h: 0 });
  // Slider zoom multiplier over the base "cover" scale.
  let zoom = $state(1);
  // Top-left of the image relative to the viewport top-left, in CSS px.
  let offset = $state({ x: 0, y: 0 });
  let busy = $state(false);
  let error = $state("");
  $effect(() => {
    if (!open) error = "";
  });

  // Scale at which the image exactly covers the viewport (zoom = 1).
  const coverScale = $derived(natural.w && natural.h ? VIEWPORT / Math.min(natural.w, natural.h) : 1);
  const scale = $derived(coverScale * zoom);
  const displayW = $derived(natural.w * scale);
  const displayH = $derived(natural.h * scale);

  // Keep the image covering the viewport on every zoom/pan change.
  function clamp(x: number, y: number) {
    const minX = VIEWPORT - displayW;
    const minY = VIEWPORT - displayH;
    return {
      x: Math.min(0, Math.max(minX, x)),
      y: Math.min(0, Math.max(minY, y)),
    };
  }

  function onImageLoad(e: Event) {
    const el = e.currentTarget as HTMLImageElement;
    img = el;
    natural = { w: el.naturalWidth, h: el.naturalHeight };
    zoom = 1;
    // Center the image in the viewport at the base "cover" scale.
    const cs = VIEWPORT / Math.min(el.naturalWidth, el.naturalHeight);
    offset = { x: (VIEWPORT - el.naturalWidth * cs) / 2, y: (VIEWPORT - el.naturalHeight * cs) / 2 };
  }

  // Re-clamp toward the viewport bounds whenever the zoom (or image size)
  // changes. `offset` is read/written via untrack so this effect depends only on
  // zoom/displayW/displayH — reading its own output would loop infinitely.
  $effect(() => {
    void zoom;
    void displayW;
    void displayH;
    untrack(() => {
      offset = clamp(offset.x, offset.y);
    });
  });

  // ── drag to pan ──
  let dragging = false;
  let last = { x: 0, y: 0 };
  function onPointerDown(e: PointerEvent) {
    dragging = true;
    last = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: PointerEvent) {
    if (!dragging) return;
    offset = clamp(offset.x + (e.clientX - last.x), offset.y + (e.clientY - last.y));
    last = { x: e.clientX, y: e.clientY };
  }
  // Arrow keys nudge the photo, so the slider role holds for keyboard users too.
  const NUDGE: Record<string, [number, number]> = {
    ArrowLeft: [-10, 0],
    ArrowRight: [10, 0],
    ArrowUp: [0, -10],
    ArrowDown: [0, 10],
  };
  function onKeyDown(e: KeyboardEvent) {
    const step = NUDGE[e.key];
    if (!step) return;
    e.preventDefault();
    nudge(e.key);
  }

  function nudge(key: string) {
    const step = NUDGE[key];
    offset = clamp(offset.x + step[0], offset.y + step[1]);
  }

  function onPointerUp(e: PointerEvent) {
    dragging = false;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
  }

  async function confirm() {
    if (!img) return;
    busy = true;
    error = "";
    try {
      // Map the viewport square back to source-image pixels.
      const srcSize = VIEWPORT / scale;
      const srcX = -offset.x / scale;
      const srcY = -offset.y / scale;

      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT;
      canvas.height = OUTPUT;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, srcX, srcY, srcSize, srcSize, 0, 0, OUTPUT, OUTPUT);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
      if (!blob) return;
      await onCrop(new File([blob], "avatar.webp", { type: "image/webp" }));
      open = false;
    } catch (err) {
      error = err instanceof Error ? err.message : "Could not save the photo.";
    } finally {
      busy = false;
    }
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Portal>
    <Dialog.Overlay
      class="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50"
    />
    <Dialog.Content
      class="fixed top-1/2 left-1/2 z-50 w-full max-w-[94%] -translate-x-1/2 -translate-y-1/2 rounded-card border border-border bg-background p-6 shadow-popover sm:max-w-[360px]"
    >
      <Dialog.Title class="text-lg font-semibold tracking-tight text-foreground">Adjust photo</Dialog.Title>
      <Dialog.Description class="mt-1.5 text-sm text-foreground-alt">
        Reposition with the direction buttons, drag, or arrow keys on the photo. Use the zoom slider to frame your
        picture.
      </Dialog.Description>

      <div class="mt-5 flex flex-col items-center gap-5">
        <!-- Square editing surface with a circular avatar mask overlay. -->
        <div
          role="slider"
          aria-label="Reposition photo"
          tabindex="0"
          aria-valuenow={Math.round(offset.x)}
          aria-valuemin={Math.min(0, Math.round(VIEWPORT - displayW))}
          aria-valuemax={0}
          aria-valuetext={`${Math.round(offset.x)} pixels horizontally, ${Math.round(offset.y)} pixels vertically`}
          class="relative cursor-grab touch-none overflow-hidden rounded-card bg-dark select-none active:cursor-grabbing"
          style={`width:${VIEWPORT}px;height:${VIEWPORT}px`}
          onkeydown={onKeyDown}
          onpointerdown={onPointerDown}
          onpointermove={onPointerMove}
          onpointerup={onPointerUp}
          onpointercancel={onPointerUp}
        >
          {#if src}
            <img
              {src}
              alt=""
              draggable="false"
              onload={onImageLoad}
              class="pointer-events-none absolute max-w-none origin-top-left"
              style={`left:0;top:0;width:${displayW}px;height:${displayH}px;transform:translate(${offset.x}px,${offset.y}px)`}
            />
          {/if}
          <!-- Circular cutout: dims everything outside the avatar circle. -->
          <div
            class="pointer-events-none absolute inset-0"
            style="box-shadow:0 0 0 9999px rgba(0,0,0,0.5) inset;border-radius:50%"
          ></div>
        </div>

        <div class="flex flex-wrap justify-center gap-2" role="group" aria-label="Photo position">
          {#each ["Left", "Right", "Up", "Down"] as direction (direction)}
            <Button
              variant="outline"
              size="sm"
              aria-label={`Move photo ${direction.toLowerCase()}`}
              disabled={busy || !img}
              onclick={() => nudge(`Arrow${direction}`)}
            >
              {direction}
            </Button>
          {/each}
        </div>

        <div class="flex w-full items-center gap-3">
          <Icon name="minus" size={16} class="shrink-0 text-muted-foreground" />
          <Slider.Root
            type="single"
            bind:value={zoom}
            min={1}
            max={3}
            step={0.01}
            class="relative flex w-full touch-none items-center select-none"
          >
            <span class="relative h-2 w-full grow cursor-pointer overflow-hidden rounded-full bg-dark-10">
              <Slider.Range class="absolute h-full bg-foreground" />
            </span>
            <Slider.Thumb
              aria-label="Photo zoom"
              aria-valuetext={`${Math.round(zoom * 100)} percent`}
              index={0}
              class="block size-5 cursor-pointer rounded-full border border-border-input bg-background shadow-mini transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:outline-hidden active:scale-95"
            />
          </Slider.Root>
          <Icon name="plus" size={16} class="shrink-0 text-muted-foreground" />
        </div>
      </div>

      {#if error}<p class="mt-4 text-sm text-destructive" role="alert">{error}</p>{/if}

      <div class="mt-6 flex justify-end gap-2">
        <Dialog.Close
          class="inline-flex h-10 items-center justify-center rounded-input px-4 text-sm font-medium text-foreground hover:bg-muted active:scale-[0.98]"
        >
          Cancel
        </Dialog.Close>
        <Button variant="solid" class="h-10 px-5 text-sm" disabled={busy} onclick={confirm}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
