import * as z from "zod/mini";

const passkeySchema = z.object({
  id: z.string(),
  name: z.nullish(z.string()),
  backedUp: z.boolean(),
  createdAt: z.union([z.string(), z.date()]),
});
export const passkeysSchema = z.array(passkeySchema);

export type Passkey = z.infer<typeof passkeySchema>;
