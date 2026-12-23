"use client";
import { useCallback, useEffect, useState } from "react";
import { KeyRound, Pencil, RefreshCw, Users } from "lucide-react";
import type { Actor } from "@/lib/model";
import { accessRoles, canManageAccess, canResetStaffPassword, operationGroups, type AccessChange, type AccessUser } from "@/lib/access-domain";
import { fgSections } from "@/lib/fg-model";
import { backendError, isLive, supabase } from "@/lib/repository";
import { isRawMaterialAccount, roleLabel } from "@/lib/module-access";
import { Badge, Button, Field, Modal, Select } from "./ui";

async function accessRequest(change?: AccessChange): Promise<{ users: AccessUser[]; passwordResetAvailable?: boolean }> {
  if (!isLive) return { users: [] };
  const { data, error } = await supabase().functions.invoke("pqms?module=access", { method: change ? "POST" : "GET", ...(change ? { body: change } : {}) });
  if (error) throw new Error(await backendError(error));
  if (data?.error) throw new Error(data.error);
  return data;
}
const message = (error: unknown) => error instanceof Error ? error.message : "Operation could not be completed.";
export function UserAccessPage({ actor, notify }: { actor: Actor; notify: (message: string, error?: boolean) => void }) {
  const [users, setUsers] = useState<AccessUser[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(""), [editing, setEditing] = useState<AccessUser | null>(null), [resetting, setResetting] = useState<AccessUser | null>(null), [search, setSearch] = useState("");
  const [passwordResetAvailable, setPasswordResetAvailable] = useState(false);
  const load = useCallback(async () => { setBusy(true); setError(""); try { const result = await accessRequest(); setUsers(result.users); setPasswordResetAvailable(result.passwordResetAvailable === true); } catch (error) { setError(message(error)); } finally { setBusy(false); } }, []);
  useEffect(() => { if (canManageAccess(actor)) void load(); }, [actor, load]);
  if (!canManageAccess(actor)) return <div className="callout danger">User Access permission is required.</div>;
  const visible = users.filter(user => `${user.name} ${user.email} ${roleLabel(user.role)}`.toLowerCase().includes(search.toLowerCase()));
  return <>
    <div className="page-heading"><div><div className="eyebrow">PEOPLE & PERMISSIONS</div><h1>User access</h1><p>Assign roles, plants and department permissions to each company account.</p></div><Button disabled={busy} onClick={() => void load()}><RefreshCw size={16} />Refresh accounts</Button></div>
    <div className="access-overview"><Users size={22} /><div><strong>{users.length} company accounts</strong><p>You and delegated access managers can update staff permissions. Changes take effect on the next request.</p></div></div>
    {error && <div className="callout danger" role="alert">{error}</div>}
    {!isLive && <div className="callout">Account permissions are managed in the live company workspace.</div>}
    <section className="panel"><div className="panel-heading"><h3>Company accounts</h3><input className="access-search" aria-label="Search user accounts" placeholder="Search name, email or role…" value={search} onChange={event => setSearch(event.target.value)} /></div>
    <div className="table-scroll"><table className="data-table access-table"><thead><tr><th>Name / email</th><th>Role / department</th><th>User access</th><th>Plant access</th><th>Finished Goods access</th><th>Status</th><th>Manage</th></tr></thead><tbody>{visible.map(user => <tr key={user.id}>
      <td><strong>{user.name}</strong><small className="fg-account-email">{user.email}</small></td><td>{roleLabel(user.role)}{user.incomingMaterials && <small className="fg-account-email">Incoming Materials</small>}{user.finishedGoods && <small className="fg-account-email">{user.finishedGoods.department}</small>}</td>
      <td><Badge tone={user.role === "Administrator" || user.canManageUsers ? "blue" : "neutral"}>{user.role === "Administrator" || user.canManageUsers ? "Can manage users" : "Staff"}</Badge>{user.certificateOfAnalysis&&<small>Certificate of Analysis</small>}</td>
      <td>{user.plants.map(plant => `Plant ${plant}`).join(", ") || "—"}</td><td>{user.finishedGoods ? fgSections.filter(section => user.finishedGoods!.sections.includes(section.id)).map(section => section.label).join(", ") || "View only" : "—"}</td>
      <td><Badge tone={user.active ? "green" : "red"}>{user.active ? "Active" : "Inactive"}</Badge></td><td><div className="access-account-actions"><Button size="sm" disabled={!isLive || user.id === actor.id || (actor.role !== "Administrator" && user.role === "Administrator")} onClick={() => setEditing(user)}><Pencil size={14} />Edit access</Button><Button size="sm" title={!passwordResetAvailable ? "Password reset is awaiting backend deployment." : undefined} disabled={!isLive || !passwordResetAvailable || !canResetStaffPassword(actor, user)} onClick={() => setResetting(user)}><KeyRound size={14} />Reset password</Button></div></td>
    </tr>)}</tbody></table></div>{busy && <p className="subtle" role="status">Loading company accounts…</p>}</section>
    {editing && <AccessEditor actor={actor} user={editing} close={() => setEditing(null)} save={async change => { const result = await accessRequest(change); setUsers(result.users); setEditing(null); notify("User access updated and recorded in the access history."); }} />}
    {resetting && <StaffPasswordResetDialog user={resetting} close={() => setResetting(null)} saved={() => { setResetting(null); notify("Staff password reset. Share the temporary password privately; they can change it after signing in."); }} />}
  </>;
}

function StaffPasswordResetDialog({ user, close, saved }: { user: AccessUser; close: () => void; saved: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <Modal open onOpenChange={open => { if (!open && !busy) close(); }} title={`Reset password for ${user.name}`} description={user.email}>
    <p className="subtle">Set a temporary password and share it privately with this person. They can choose their own password using Change password after signing in.</p>
    <form onSubmit={async event => {
      event.preventDefault(); if (busy) return; const form = event.currentTarget, data = new FormData(form), password = String(data.get("password"));
      setError(""); if (password !== data.get("confirm")) { setError("The passwords do not match."); return; } setBusy(true);
      try {
        const result = await supabase().functions.invoke("pqms?module=access&action=reset-password", { body: { id: user.id, version: user.version, password, reason: String(data.get("reason")) } });
        if (result.error) throw new Error(await backendError(result.error)); if (result.data?.error) throw new Error(result.data.error);
        if (!result.data?.reset) throw new Error("The reset could not be confirmed. Refresh before retrying."); form.reset(); saved();
      } catch (error) { setError(message(error)); } finally { setBusy(false); }
    }}>
      <Field label="Temporary password"><input name="password" type="password" minLength={8} maxLength={128} required autoComplete="new-password" disabled={busy} /></Field>
      <Field label="Confirm temporary password"><input name="confirm" type="password" minLength={8} maxLength={128} required autoComplete="new-password" disabled={busy} /></Field>
      <Field label="Reason for reset"><textarea name="reason" required minLength={5} maxLength={500} disabled={busy} placeholder="For example, staff member forgot their password…" /></Field>
      {error && <div className="callout danger" role="alert">{error}</div>}<div className="modal-actions"><Button type="button" disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" disabled={busy}>{busy ? "Resetting password…" : "Reset staff password"}</Button></div>
    </form>
  </Modal>;
}

function AccessEditor({ actor, user, close, save }: { actor: Actor; user: AccessUser; close: () => void; save: (change: AccessChange) => Promise<void> }) {
  const [draft, setDraft] = useState<AccessChange>({ ...structuredClone(user), reason: "" }), [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <Modal open onOpenChange={open => { if (!open && !busy) close(); }} title={`Access for ${user.name}`} description={user.email} wide>
    <form onSubmit={async event => { event.preventDefault(); setBusy(true); setError(""); try { await save(draft); } catch (error) { setError(message(error)); } finally { setBusy(false); } }}>
    <div className="access-form-grid"><Field label="Role"><Select value={draft.role} onChange={event => setDraft({ ...draft, role: event.target.value as AccessChange["role"], incomingMaterials: event.target.value === "Incoming Materials" && draft.incomingMaterials === true, plants: ["Finished Goods","Certificate of Analysis"].includes(event.target.value) ? [] : draft.plants.length ? draft.plants : ["A"], canManageUsers: event.target.value==="Incoming Materials" ? false : draft.canManageUsers, certificateOfAnalysis:event.target.value==="Incoming Materials" ? false : ["Administrator","Certificate of Analysis"].includes(event.target.value) || draft.certificateOfAnalysis })}>{accessRoles.filter(role => actor.role === "Administrator" || role !== "Administrator").map(role => <option key={role} value={role}>{roleLabel(role)}</option>)}</Select></Field>
    <Field label="Account status"><Select value={draft.active ? "active" : "inactive"} onChange={event => setDraft({ ...draft, active: event.target.value === "active" })}><option value="active">Active</option><option value="inactive">Inactive — block access</option></Select></Field></div>
    <fieldset className="access-permission-group"><legend>Plant access</legend>{(["A", "C"] as const).map(plant => <label className="access-check" key={plant}><input type="checkbox" disabled={["Finished Goods","Certificate of Analysis"].includes(draft.role)} checked={draft.plants.includes(plant)} onChange={event => setDraft({ ...draft, plants: event.target.checked ? [...draft.plants, plant] : draft.plants.filter(p => p !== plant) })} />Plant {plant}</label>)}<p className="subtle">Plant permissions apply to incoming and raw-material workflows.</p></fieldset>
    {draft.finishedGoods && <fieldset className="access-permission-group"><legend>Finished Goods permissions</legend><Field label="Department"><Select value={draft.finishedGoods.department} onChange={event => setDraft({ ...draft, finishedGoods: { ...draft.finishedGoods!, department: event.target.value as "QA" | "Warehouse" } })}><option>QA</option><option>Warehouse</option></Select></Field>
      <div className="access-check-grid">{fgSections.map(section => <label className="access-check" key={section.id}><input type="checkbox" checked={draft.finishedGoods!.sections.includes(section.id)} onChange={event => setDraft({ ...draft, finishedGoods: { ...draft.finishedGoods!, sections: event.target.checked ? [...draft.finishedGoods!.sections, section.id] : draft.finishedGoods!.sections.filter(s => s !== section.id) } })} />{section.label}{section.id === "release" ? " (through Approved By)" : ""}</label>)}</div><p className="subtle">Unchecked sections remain visible and cannot be edited. Approved By records the releasing account.</p></fieldset>}
    {!["Finished Goods","Certificate of Analysis"].includes(draft.role) && !isRawMaterialAccount(draft) && <fieldset className="access-permission-group"><legend>Incoming-material operations</legend><p className="subtle">The selected role sets the maximum permissions. Uncheck an operation group to restrict it further.</p><div className="access-check-grid">{operationGroups.map(group => <label className="access-check" key={group.label}><input type="checkbox" checked={!group.commands.some(command => draft.deniedCommands.includes(command))} onChange={event => setDraft({ ...draft, deniedCommands: event.target.checked ? draft.deniedCommands.filter(command => !group.commands.includes(command)) : [...new Set([...draft.deniedCommands, ...group.commands])] })} />{group.label}</label>)}</div></fieldset>}
    {isRawMaterialAccount(draft)&&<fieldset className="access-permission-group"><legend>Raw materials access</legend><p className="subtle">This account opens the Raw materials workspace. Register entries, suppliers, material masters, supplier COA extraction, G33-05 inspection reports and their original-format downloads follow the assigned raw-material and plant permissions.</p><label className="access-check"><input type="checkbox" checked={draft.incomingMaterials === true} onChange={event => setDraft({ ...draft, incomingMaterials: event.target.checked })} />Also allow Incoming Materials</label><p className="subtle">Register, import and correct incoming receipts, verify their documents and attach files within the assigned plants.</p></fieldset>}
    <fieldset className="access-permission-group"><legend>Certificate of Analysis</legend><label className="access-check"><input type="checkbox" disabled={isRawMaterialAccount(draft)||["Administrator","Certificate of Analysis"].includes(draft.role)} checked={["Administrator","Certificate of Analysis"].includes(draft.role)||draft.certificateOfAnalysis===true} onChange={event=>setDraft({...draft,certificateOfAnalysis:event.target.checked})}/>Create, edit and download Certificates of Analysis</label></fieldset>
    <fieldset className="access-permission-group"><legend>User access</legend><label className="access-check"><input type="checkbox" disabled={isRawMaterialAccount(draft)||actor.role !== "Administrator"} checked={draft.canManageUsers} onChange={event => setDraft({ ...draft, canManageUsers: event.target.checked })} />Allow this person to manage staff roles and permissions</label><p className="subtle">Only an Administrator can delegate User Access or change Administrator accounts. Each manager's own access must be changed by another administrator.</p></fieldset>
    <Field label="Reason for change"><textarea required minLength={5} maxLength={500} value={draft.reason} onChange={event => setDraft({ ...draft, reason: event.target.value })} placeholder="Explain the role or permission change…" /></Field>
    {error && <div className="callout danger" role="alert">{error}</div>}<div className="modal-actions"><Button type="button" disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" disabled={busy}>{busy ? "Saving access…" : "Save access"}</Button></div>
    </form>
  </Modal>;
}

export function ChangePasswordDialog({ open, close, notify }: { open: boolean; close: () => void; notify: (message: string, error?: boolean) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <Modal open={open} onOpenChange={value => { if (!value && !busy) { setError(""); close(); } }} title="Change your password" description="Choose a personal password for your company account.">
    <form onSubmit={async event => { event.preventDefault(); const form = event.currentTarget, data = new FormData(form), password = String(data.get("password")); setError(""); if (password.length < 12) { setError("Use at least 12 characters."); return; } if (password !== data.get("confirm")) { setError("The passwords do not match."); return; } setBusy(true); try { const result = await supabase().auth.updateUser({ password }); if (result.error) throw result.error; form.reset(); close(); notify("Your password has been changed."); } catch (error) { setError(message(error)); } finally { setBusy(false); } }}>
      <div className="access-password-note"><KeyRound size={20} /><p>Replace your initial password with one only you know. Use at least 12 characters.</p></div>
      <Field label="New password"><input name="password" type="password" minLength={12} required autoComplete="new-password" disabled={busy} /></Field><Field label="Confirm new password"><input name="confirm" type="password" minLength={12} required autoComplete="new-password" disabled={busy} /></Field>
      {error && <div className="callout danger" role="alert">{error}</div>}<div className="modal-actions"><Button type="button" disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" disabled={busy}>{busy ? "Changing password…" : "Change password"}</Button></div>
    </form>
  </Modal>;
}
