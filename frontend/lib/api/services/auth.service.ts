import { z } from "zod";

import { apiClient } from "@/lib/api/client";
import {
  authUserSchema,
  loginResponseSchema,
  type AuthUser,
  type LoginResponse,
} from "@/lib/auth/types";

/**
 * Authentication endpoints.
 *
 * Every response is parsed through its Zod schema so a backend contract change
 * fails loudly here rather than as an undefined deep inside a component.
 */

export const loginRequestSchema = z.object({
  email: z.string().min(1, "Email is required").email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
  rememberMe: z.boolean().default(false),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().min(1, "Email is required").email("Enter a valid email address"),
});
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    token: z.string().min(1),
    password: z
      .string()
      .min(12, "Use at least 12 characters")
      .regex(/[A-Z]/, "Include an uppercase letter")
      .regex(/[a-z]/, "Include a lowercase letter")
      .regex(/[0-9]/, "Include a number")
      .regex(/[^A-Za-z0-9]/, "Include a symbol"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });
export type ResetPasswordRequest = z.infer<typeof resetPasswordSchema>;

export const authService = {
  /** POST /auth/login — sets the httpOnly refresh cookie and returns the access token. */
  async login(payload: LoginRequest): Promise<LoginResponse> {
    const data = await apiClient.post<unknown>("/auth/login", payload, { anonymous: true });
    return loginResponseSchema.parse(data);
  },

  /** POST /auth/mfa/verify — answers an MFA challenge; on success the session is issued. */
  async verifyMfa(payload: { challengeId: string; code: string }): Promise<LoginResponse> {
    const data = await apiClient.post<unknown>("/auth/mfa/verify", payload, { anonymous: true });
    return loginResponseSchema.parse(data);
  },

  /** GET /auth/me — rehydrates the session on page load. */
  async me(): Promise<AuthUser> {
    const data = await apiClient.get<unknown>("/auth/me");
    return authUserSchema.parse(data);
  },

  /** POST /auth/logout — revokes the refresh token server-side. */
  async logout(): Promise<void> {
    await apiClient.post<void>("/auth/logout");
  },

  /** POST /auth/forgot-password — always resolves, to avoid leaking which emails exist. */
  async forgotPassword(payload: ForgotPasswordRequest): Promise<void> {
    await apiClient.post<void>("/auth/forgot-password", payload, { anonymous: true });
  },

  /** POST /auth/reset-password */
  async resetPassword(payload: Omit<ResetPasswordRequest, "confirmPassword">): Promise<void> {
    await apiClient.post<void>("/auth/reset-password", payload, { anonymous: true });
  },
};
