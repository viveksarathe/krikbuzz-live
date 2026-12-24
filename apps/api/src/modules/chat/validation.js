import { z } from 'zod';

const bodySchema = z.strictObject({
  text: z.string().refine(text => !/[\p{Cc}\p{Cs}]/u.test(text)).trim().min(1).refine(text => [...text].length <= 300),
});

export function parseMessage(body) {
  const parsed = bodySchema.safeParse(body);
  return parsed.success ? parsed.data.text : null;
}

export const pageSchema = z.strictObject({
  before: z.uuid().optional(),
  limit: z.string().regex(/^[0-9]+$/).transform(Number).pipe(z.int().min(1).max(100)).default(30),
});
