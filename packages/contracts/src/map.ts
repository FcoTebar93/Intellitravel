import { z } from "zod";

export const mapConfigSchema = z.object({
  styleUrl: z.url().nullable(),
  attribution: z.string().min(1),
});

export type MapConfig = z.infer<typeof mapConfigSchema>;
