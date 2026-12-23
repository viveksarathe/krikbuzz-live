import { z } from 'zod';

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email());
export const passwordSchema = z.string().refine(password => {
  const bytes = new TextEncoder().encode(password).length;
  return bytes >= 8 && bytes <= 72;
});

export const loginSchema = z.strictObject({ email: emailSchema, password: passwordSchema });
export const signupSchema = loginSchema.extend({ name: z.string().trim().min(1).max(80) });
