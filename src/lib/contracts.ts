import { z } from 'zod';

export const MAX_FILE_BYTES = 3 * 1024 * 1024;
export const MAX_CONTEXT_FILES = 5;
export const MAX_TEXT_LENGTH = 30_000;

export const tailoringSchema = z.object({
  cv: z.string().trim().min(50).max(MAX_TEXT_LENGTH),
  hiringMessage: z.string().trim().min(50).max(2000),
  changes: z.array(z.string().min(1).max(1000)).min(1).max(12),
  gaps: z.array(z.string().min(1).max(1000)).max(12),
});

export type TailoringResult = z.infer<typeof tailoringSchema>;

export class InputError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'InputError';
  }
}
