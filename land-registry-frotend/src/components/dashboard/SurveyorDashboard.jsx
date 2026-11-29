import { ClipboardCheck, MapPinned, Ruler, ShieldCheck } from 'lucide-react';
import { api } from '../../api/client.js';
import { Button, Card, Notice, Spinner } from '../ui.jsx';
import { useResource } from './useResource.js';

export default function SurveyorDashboard({ user, onNavigate, onOpenGIS }) {
  const { data, loading, error, reload } = useResource(() => api.listSurveyRequests(), user?.id, { enabled: Boolean(user) });
  const requests = data?.data || [];
  const counts = {
    assigned: requests.filter((request) => ['assigned', 'in_review', 'information_provided'].includes(request.status)).length,
    waiting: requests.filter((request) => request.status === 'information_requested').length,
    completed: requests.filter((request) => request.status === 'completed').length,
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <Card title="Surveyor workspace" subtitle="Your assigned survey cases, parcel references, and professional review activity. Appointment access is controlled by the system administrator.">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9, marginTop: 12 }}>
          <Button onClick={() => onNavigate('surveys')}><ClipboardCheck size={15} /> Open survey queue</Button>
          <Button variant="secondary" onClick={onOpenGIS}><MapPinned size={15} /> Open GIS map</Button>
          <Button variant="ghost" onClick={reload}>Refresh</Button>
        </div>
      </Card>
      {loading ? <Card title="Assigned work"><Spinner label="Loading your assigned survey requests…" /></Card> : error ? <Card title="Assigned work"><Notice tone="error">{error}</Notice></Card> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 10 }}>
          {[
            [Ruler, 'Open assigned cases', counts.assigned, '#38bdf8'],
            [ClipboardCheck, 'Waiting for requester', counts.waiting, '#fbbf24'],
            [ShieldCheck, 'Completed reviews', counts.completed, '#4ade80'],
          ].map(([Icon, title, count, color]) => <Card key={title} style={{ padding: 16 }}><div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#a9bad0', fontSize: '.78rem', fontWeight: 700 }}><Icon size={16} color={color} />{title}</div><div style={{ color: '#f8fafc', fontSize: '1.8rem', fontWeight: 800, marginTop: 10 }}>{count}</div></Card>)}
        </div>
      )}
      <Card title="Your work boundaries" subtitle="What a platform Surveyor account can and cannot do">
        <ul style={{ margin: 0, paddingLeft: 20, color: '#cbd5e1', lineHeight: 1.8, fontSize: '.88rem' }}>
          <li>Only assigned survey requests and their parcel references are accessible.</li>
          <li>Survey plans, coordinates, control points, and boundary geometry are recorded in the survey layer.</li>
          <li>Survey submissions do not alter the registry’s title, proprietor, or ownership history.</li>
          <li>Every decision and SHA-256 finding digest is recorded in the platform audit trail; it is not a statutory seal or legal digital signature.</li>
        </ul>
      </Card>
    </div>
  );
}
