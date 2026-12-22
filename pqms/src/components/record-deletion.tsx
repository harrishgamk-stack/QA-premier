"use client";
import { useState } from 'react';
import { Button, Field, Modal } from './ui';
export function RecordDeletion({ label, restore, submit, close }: { label: string; restore: boolean; submit: (reason: string) => Promise<void>; close: () => void }) {
  const [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  return <Modal open onOpenChange={open => { if (!open && !busy) close(); }} title={`${restore ? 'Restore' : 'Delete'} record`} description={label}>
    <p>{restore ? 'This record will return to the active list and downloads.' : 'This record will move to Deleted and leave active lists and downloads. You can restore it later. Saved product details and change history are kept.'}</p>
    <form onSubmit={async event => { event.preventDefault(); if (busy) return; setBusy(true); setError(''); try { await submit(reason); } catch (error) { setError(error instanceof Error ? error.message : 'The record could not be changed.'); } finally { setBusy(false); } }}>
      <Field label={`Reason for ${restore ? 'restoring' : 'deleting'}`}><textarea autoFocus required minLength={5} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} /></Field>
      {error && <div className="callout danger" role="alert">{error}</div>}
      <div className="modal-actions"><Button type="button" disabled={busy} onClick={close}>Cancel</Button><Button variant={restore ? 'primary' : 'danger'} disabled={busy}>{busy ? 'Saving…' : restore ? 'Restore record' : 'Delete record'}</Button></div>
    </form>
  </Modal>;
}
