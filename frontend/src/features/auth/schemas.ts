import { z } from 'zod';

export const emailSchema = z
  .string()
  .min(1, 'Enter your email address.')
  .pipe(z.email('Enter an email like name@umbc.edu.'));
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.'),
});
export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters, with a letter and a number.')
  .regex(/[a-zA-Z]/, 'Include at least one letter.')
  .regex(/[0-9]/, 'Include at least one number.');
export const newPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((data) => data.password === data.confirm, {
    path: ['confirm'],
    message: "Passwords don't match. Type the same password in both fields.",
  });
export const userSchema = z.object({
  id: z.string(),
  first_name: z.string(),
  last_name: z.string(),
  email: z.email(),
  company: z.object({
    id: z.string(),
    name: z.string(),
    type: z.enum([
      'owner',
      'general_contractor',
      'subcontractor',
      'architect_engineer',
      'facilities',
    ]),
  }),
  can_create_projects: z.boolean(),
});
export const loginResponseSchema = z.object({
  access_token: z.string(),
  expires_in: z.number(),
  user: userSchema,
});
