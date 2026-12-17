export const ownerDemoEmail = "harrish.g@pc.my";
export function isOwnerDemoAccount(email: string | null | undefined) {
  return email?.trim().toLowerCase() === ownerDemoEmail;
}
