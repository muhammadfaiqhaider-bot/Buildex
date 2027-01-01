import { useEffect, useState } from 'react';
import { demoLists, type Contact } from './api';
import { Badge, Modal } from './ui';

export default function ContactDetail({ contact, onClose, onEdit }: { contact: Contact; onClose(): void; onEdit(): void }) {
  const [lists, setLists] = useState('Loading…');
  useEffect(() => {
    void demoLists.list().then(r =>
      setLists(r.ok ? r.data.filter(l => l.memberIds.includes(contact.id)).map(l => l.name).join(', ') || 'None' : r.error.message));
  }, [contact.id]);
  return (
    <Modal title={contact.name} onClose={onClose}>
      <dl>
        <dt>Phone</dt><dd>{contact.phone}</dd>
        <dt>Tag</dt><dd>{contact.tag}</dd>
        <dt>Consent</dt><dd><Badge value={contact.consent} /></dd>
        <dt>Lists</dt><dd>{lists}</dd>
        <dt>Activity</dt><dd>No messages recorded</dd>
      </dl>
      <div className="tools end">
        <button onClick={onClose}>Close</button>
        <button className="primary" onClick={onEdit}>Edit contact</button>
      </div>
    </Modal>
  );
}
