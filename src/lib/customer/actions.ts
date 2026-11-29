"use server";

import { AuthError } from "@auth/core/errors";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { Prisma, type User } from "@prisma/client";
import { z } from "zod";
import { getLocale } from "@/lib/i18n-server";
import { isEmailConfigured } from "@/lib/notifications/email";
import { prisma } from "@/lib/prisma";
import { customerVisibleOrder } from "./pages";
import { customerSignInUrl } from "./auth";
import { consumeChallenge, deliverChallenge, issueChallenge, sendChallenge, sendSecurityNotice, type EmailPurpose } from "./challenges";
import { challengeMinutes, emailPurposes } from "./email-template";
import { activeCustomerSession, customerSession, lockCustomer, revokeCustomerSession } from "./session";
import { customerOrigin, customerPost, emailInput, hashPassword, identifier, passwordFits, passwordMatches, rateLimit, tokenHash, tokenInput } from "./security";
import { emailFieldError, passwordFieldErrors, profileInput, type AccountFieldErrors } from "./form-validation";

export type AccountResult = "ok" | "sent" | "invalid" | "failed" | "signinError" | "rate" | "unavailable" | "emailPending" | "emailUnavailable" | "deliveryFailed" | { fields: AccountFieldErrors };
const needsPassword = new Set(["register", "reset", "addPassword"]);
const emailChangeProofs = ["emailOld", "emailNew"];
const emailChangeContext = z.tuple([z.literal("v2"), z.string(), emailInput]);
const encodeEmailChange = (binding: string, address: string) => JSON.stringify(["v2", binding, address]);

function emailChangeAddress(context: string | null | undefined, binding: string) {
  if (!context) return null;
  try {
    const proof = emailChangeContext.safeParse(JSON.parse(context));
    return proof.success && proof.data[1] === binding ? proof.data[2] : null;
  } catch { return null; }
}

function resetContext(user: { passwordHash: string | null; emailVerified: Date | null }) {
  return tokenHash(JSON.stringify([user.passwordHash, user.emailVerified]));
}

function scheduleEmail(data: Parameters<typeof sendChallenge>[0], locale: Awaited<ReturnType<typeof getLocale>>) {
  after(async () => {
    try { await sendChallenge(data, locale); }
    catch { console.warn("Customer email request failed"); }
  });
}

function scheduleSecurityNotice(to: string, locale: Awaited<ReturnType<typeof getLocale>>, event: "changePassword" | "emailNew") {
  after(async () => {
    try { await sendSecurityNotice(to, locale, event); }
    catch { console.warn("Customer security notification failed"); }
  });
}

async function emailAssigned(tx: Prisma.TransactionClient, email: string) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public."User" WHERE lower(email) = ${email}`;
  return Boolean(row);
}

// Credential mutations hold the customer row lock before touching proofs or sessions.
async function revokeCredentialState(tx: Prisma.TransactionClient, userId: string) {
  await tx.customerChallenge.deleteMany({ where: { userId, purpose: { in: ["reset", "addPassword", ...emailChangeProofs] } } });
  await tx.session.deleteMany({ where: { userId } });
}

export async function changeCustomerPassword(_: AccountResult | null, data: FormData): Promise<AccountResult> {
  if (!await customerPost() || !(data instanceof FormData)) return "unavailable";
  const session = await customerSession();
  if (!session) return "unavailable";
  const currentPassword = data.get("currentPassword");
  if (typeof currentPassword !== "string" || !currentPassword) return { fields: { currentPassword: "passwordRequired" } };
  const password = data.get("password");
  const fields = passwordFieldErrors(password, data.get("confirmPassword"));
  if (fields) return { fields };
  if (typeof password !== "string") return "invalid";
  if (!await rateLimit("changePassword", session.id)) return "rate";
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { passwordHash: true } });
  if (!user?.passwordHash) return "unavailable";
  if (!await passwordMatches(currentPassword, user.passwordHash)) return { fields: { currentPassword: "passwordIncorrect" } };
  if (currentPassword === password) return { fields: { password: "passwordUnchanged" } };
  const hash = await hashPassword(password);
  const changed = await prisma.$transaction(async (tx) => {
    if (!await lockCustomer(tx, session.id) || !await activeCustomerSession(tx, session.id, session.binding)) return false;
    const current = await tx.user.findUniqueOrThrow({ where: { id: session.id }, select: { passwordHash: true } });
    if (current.passwordHash !== user.passwordHash) return false;
    await tx.user.update({ where: { id: session.id }, data: { passwordHash: hash }, select: { id: true } });
    await revokeCredentialState(tx, session.id);
    return true;
  });
  if (!changed) return "unavailable";
  if (session.emailVerified && isEmailConfigured()) scheduleSecurityNotice(session.email, await getLocale(), "changePassword");
  return "ok";
}

export async function signInCustomer(_: AccountResult | null, data: FormData): Promise<AccountResult> {
  if (!await customerPost()) return "unavailable";
  if (!(data instanceof FormData)) return "invalid";
  const email = emailInput.safeParse(data.get("email"));
  const password = data.get("password");
  if (!email.success) return { fields: { email: emailFieldError(data.get("email")) ?? "emailInvalid" } };
  if (typeof password !== "string" || !password) return { fields: { password: "passwordRequired" } };
  if (!passwordFits(password)) return "signinError";
  try {
    if (await customerSignInUrl("credentials", { email: email.data, password }) === `${customerOrigin()}/account`) redirect("/account");
  } catch (error) {
    if (error instanceof AuthError) return "signinError";
    throw error;
  }
  return "signinError";
}

export async function signOutCustomer() {
  if (!await customerPost()) return;
  await revokeCustomerSession();
  redirect("/account/sign-in");
}

export async function updateProfile(_: AccountResult | null, data: FormData): Promise<AccountResult> {
  if (!await customerPost()) return "unavailable";
  if (!(data instanceof FormData)) return "failed";
  const session = await customerSession();
  if (!session) return "unavailable";
  const input = profileInput.safeParse({ firstName: data.get("firstName"), lastName: data.get("lastName"), phone: data.get("phone") });
  if (!input.success) {
    const fields: AccountFieldErrors = {};
    for (const { path: [field] } of input.error.issues) {
      if (field === "phone") fields.phone = "phoneInvalid";
      if (field === "firstName" || field === "lastName") fields[field] = typeof data.get(field) === "string" ? "tooLong" : "invalid";
    }
    return { fields };
  }
  const result = await prisma.$transaction(async (tx) => {
    if (!await lockCustomer(tx, session.id) || !await activeCustomerSession(tx, session.id, session.binding)) return false;
    await tx.user.update({ where: { id: session.id }, data: {
      firstName: input.data.firstName || null, lastName: input.data.lastName || null, phone: input.data.phone || null,
    }, select: { id: true } });
    return true;
  });
  return result ? "ok" : "unavailable";
}

export async function requestAccountEmail(mode: "register" | "reset" | "verify" | "addPassword" | "emailOld" | "claim", _: AccountResult | null, data: FormData): Promise<AccountResult> {
  if (!await customerPost() || !isEmailConfigured()) return "unavailable";
  if (!(data instanceof FormData)) return "invalid";
  const locale = await getLocale();
  if (mode === "register" || mode === "reset") {
    const email = emailInput.safeParse(data.get("email"));
    if (!email.success) return { fields: { email: emailFieldError(data.get("email")) ?? "emailInvalid" } };
    if (!await rateLimit(`email:${mode}`, email.data, 5)) return "sent";
    const [user] = await prisma.$queryRaw<Pick<User, "id" | "role" | "passwordHash" | "emailVerified">[]>`
      SELECT id, role, "passwordHash", "emailVerified" FROM public."User" WHERE lower(email) = ${email.data}`;
    if (mode === "register" && !user) scheduleEmail({ email: email.data, purpose: mode }, locale);
    if (mode === "reset" && user?.role === "CUSTOMER" && user.passwordHash && user.emailVerified) {
      scheduleEmail({ email: email.data, purpose: mode, userId: user.id, context: resetContext(user) }, locale);
    }
    return "sent";
  }
  const session = await customerSession();
  if (!session || !["verify", "emailOld", "addPassword", "claim"].includes(mode)) return "invalid";
  if (!await rateLimit(`email:${mode}`, session.email, 5)) return "rate";
  const common = { email: session.email, userId: session.id, context: session.binding };
  if (mode === "verify") {
    if (session.emailVerified) return "invalid";
    return await sendChallenge({ ...common, purpose: mode }, locale) ? "sent" : "failed";
  }
  if (!session.emailVerified) return "invalid";
  if (mode === "addPassword") {
    const user = await prisma.user.findUnique({ where: { id: session.id }, select: { passwordHash: true } });
    if (!user || user.passwordHash) return "invalid";
    return await sendChallenge({ ...common, purpose: mode }, locale) ? "sent" : "failed";
  }
  if (mode === "emailOld") {
    const email = emailInput.safeParse(data.get("email"));
    if (!email.success) return { fields: { email: emailFieldError(data.get("email")) ?? "emailInvalid" } };
    if (email.data === session.email.toLowerCase()) return { fields: { email: "emailUnchanged" } };
    const user = await prisma.user.findUniqueOrThrow({ where: { id: session.id }, select: { passwordHash: true } });
    if (user.passwordHash) {
      const password = data.get("currentPassword");
      if (typeof password !== "string" || !password) return { fields: { currentPassword: "passwordRequired" } };
      if (!await passwordMatches(password, user.passwordHash)) return { fields: { currentPassword: "passwordIncorrect" } };
    }
    // Google-only customers prove recent ownership through the verified old mailbox.
    const stage = await prisma.$transaction(async (tx) => {
      if (!await lockCustomer(tx, session.id) || !await activeCustomerSession(tx, session.id, session.binding)) return "invalid";
      const current = await tx.user.findUniqueOrThrow({ where: { id: session.id }, select: { email: true, emailVerified: true, passwordHash: true } });
      if (!current.emailVerified || current.email !== session.email || current.passwordHash !== user.passwordHash) return "invalid";
      if (await emailAssigned(tx, email.data)) return "emailUnavailable";
      await tx.customerChallenge.deleteMany({ where: { userId: session.id, purpose: { in: emailChangeProofs } } });
      return { token: await issueChallenge(tx, { ...common, purpose: mode, context: encodeEmailChange(session.binding, email.data) }, challengeMinutes(mode)) };
    });
    if (stage === "emailUnavailable") return { fields: { email: "emailUnavailable" } };
    if (stage === "invalid") return "unavailable";
    return await deliverChallenge(stage.token, { email: session.email, purpose: mode }, locale) ? "emailPending" : "deliveryFailed";
  }
  const number = identifier.safeParse(data.get("number"));
  if (!number.success) return { fields: { number: data.get("number") ? "orderNumberInvalid" : "required" } };
  const order = await prisma.order.findFirst({
    where: { number: number.data, customerId: null,
      customerEmail: { equals: session.email, mode: "insensitive" }, ...customerVisibleOrder },
    select: { id: true },
  });
  if (order) scheduleEmail({ ...common, purpose: "claim", orderId: order.id }, locale);
  return "sent";
}

export async function confirmAccountEmail(mode: EmailPurpose, _: AccountResult | null, data: FormData): Promise<AccountResult> {
  if (!await customerPost()) return "unavailable";
  if (!(data instanceof FormData)) return "invalid";
  const purpose = z.enum(emailPurposes).safeParse(mode);
  const token = tokenInput.safeParse(data.get("token"));
  if (!purpose.success || !token.success) return "invalid";
  const password = needsPassword.has(mode) ? data.get("password") : null;
  if (needsPassword.has(mode)) {
    const fields = passwordFieldErrors(password, data.get("confirmPassword"));
    if (fields) return { fields };
  }
  const publicProof = mode === "register" || mode === "reset";
  const session = publicProof ? null : await customerSession();
  if (!publicProof && !session) return "invalid";
  const digest = tokenHash(token.data);
  if (!await rateLimit("confirm", session ? tokenHash(`${digest}:${session.binding}`) : digest, 8)) return "rate";
  const owner = session ? { id: session.id, context: mode === "emailOld" || mode === "emailNew" ? undefined : session.binding } : undefined;
  // Keep bcrypt out of the transaction and skip it for invalid or expired proofs.
  const candidate = needsPassword.has(mode) ? await prisma.customerChallenge.findFirst({
    where: { tokenHash: digest, purpose: mode, expires: { gt: new Date() }, userId: owner?.id, context: owner?.context }, select: { userId: true },
  }) : null;
  if (needsPassword.has(mode) && !candidate) return "invalid";
  const customerId = session?.id ?? candidate?.userId;
  const hash = typeof password === "string" ? await hashPassword(password) : null;
  let outcome: boolean | "emailUnavailable" | { email: string; token: string } | { previousAddress: string };
  try {
    outcome = await prisma.$transaction(async (tx) => {
      if (mode !== "register" && (!customerId || !await lockCustomer(tx, customerId) ||
          (session && !await activeCustomerSession(tx, customerId, session.binding)))) return false;
      const emailChange = mode === "emailOld" || mode === "emailNew";
      let address: string | null = null;
      if (emailChange && session) {
        const proof = await tx.customerChallenge.findFirst({
          where: { tokenHash: digest, userId: session.id, purpose: mode }, select: { context: true },
        });
        address = emailChangeAddress(proof?.context, session.binding);
        // An attempt from another live session must not consume the real link.
        if (!address) return false;
      }
      const challenge = await consumeChallenge(tx, digest, mode, owner);
      if (!challenge) return false;
      if (mode === "register") {
        if (!hash) return false;
        await tx.user.create({ data: { email: challenge.email, emailVerified: new Date(), passwordHash: hash, role: "CUSTOMER" }, select: { id: true } });
        return true;
      }
      if (!challenge.userId || customerId !== challenge.userId) return false;
      const user = await tx.user.findUniqueOrThrow({ where: { id: challenge.userId }, select: { id: true, email: true, emailVerified: true, passwordHash: true } });
      if (mode === "reset") {
        if (!hash || user.email !== challenge.email || !user.emailVerified || !user.passwordHash || resetContext(user) !== challenge.context) return false;
        await tx.user.update({ where: { id: user.id }, data: { passwordHash: hash }, select: { id: true } });
        await revokeCredentialState(tx, user.id);
        return true;
      }
      if (!session) return false;
      if (emailChange) {
        if (!address || !user.emailVerified || user.email !== session.email) return false;
        if (mode === "emailOld") {
          if (user.email !== challenge.email || user.email.toLowerCase() === address) return false;
          if (await emailAssigned(tx, address)) return "emailUnavailable";
          const token = await issueChallenge(tx, { email: address, userId: user.id, purpose: "emailNew",
            context: encodeEmailChange(session.binding, user.email) }, challengeMinutes("emailNew"));
          return { email: address, token };
        }
        if (user.email.toLowerCase() !== address) return false;
        if (await emailAssigned(tx, challenge.email)) return "emailUnavailable";
        await tx.user.update({ where: { id: user.id }, data: { email: challenge.email, emailVerified: new Date() }, select: { id: true } });
        await revokeCredentialState(tx, user.id);
        return { previousAddress: user.email };
      }
      if (challenge.email !== user.email || challenge.context !== session.binding) return false;
      if (mode === "verify" && !user.emailVerified) {
        await tx.user.update({ where: { id: user.id }, data: { emailVerified: new Date() }, select: { id: true } });
        return true;
      }
      if (!user.emailVerified) return false;
      if (mode === "addPassword" && !user.passwordHash && hash) {
        await tx.user.update({ where: { id: user.id }, data: { passwordHash: hash }, select: { id: true } });
        await revokeCredentialState(tx, user.id);
        return true;
      }
      if (mode === "claim" && challenge.orderId) {
        const claim = await tx.order.updateMany({ where: { id: challenge.orderId, customerId: null,
          customerEmail: { equals: user.email, mode: "insensitive" }, ...customerVisibleOrder },
          data: { customerId: session.id } });
        return claim.count === 1;
      }
      return false;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      if (mode !== "emailNew") return "invalid";
      await prisma.customerChallenge.deleteMany({ where: { tokenHash: digest, purpose: "emailNew" } });
      return "emailUnavailable";
    }
    throw error;
  }
  if (outcome === "emailUnavailable") return outcome;
  if (typeof outcome === "object" && "token" in outcome) {
    if (!await rateLimit("email:emailNew", outcome.email, 5)) {
      await prisma.customerChallenge.deleteMany({ where: { tokenHash: tokenHash(outcome.token) } });
      return "rate";
    }
    return await deliverChallenge(outcome.token, { email: outcome.email, purpose: "emailNew" }, await getLocale()) ? "emailPending" : "deliveryFailed";
  }
  if (typeof outcome === "object") scheduleSecurityNotice(outcome.previousAddress, await getLocale(), "emailNew");
  return outcome ? "ok" : "invalid";
}
