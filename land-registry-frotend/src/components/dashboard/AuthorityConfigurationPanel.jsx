import { useMemo, useState } from 'react';
import { Building2, Plus, RefreshCw, UserRoundCheck, UserRoundMinus } from 'lucide-react';
import { api } from '../../api/client.js';
import { Badge, Button, Card, Field, Notice, Spinner, inputStyle } from '../ui.jsx';
import { useResource } from './useResource.js';

const EMPTY_LIST = Object.freeze([]);
const today = new Date().toISOString().slice(0, 10);

export default function AuthorityConfigurationPanel({ user }) {
  const [version, setVersion] = useState(0);
  const [forms, setForms] = useState({
    county: { name: '', code: '' }, subCounty: { countyId: '', name: '', code: '' },
    area: { subCountyId: '', name: '', code: '' }, board: { landControlAreaId: '', name: '', reference: '', decisionQuorum: 1 },
    appointment: { boardId: '', userId: '', authorityRole: 'member', authorityReference: '', authorityIssuer: '', startsAt: today, endsAt: '' },
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState(null);
  const resource = useResource(() => api.boardConfiguration(), `${user?.id}:authority-configuration:${version}`, { enabled: user?.role === 'super_administrator' });
  const usersResource = useResource(() => api.listUsers({ page: 1, limit: 100 }), `${user?.id}:authority-users`, { enabled: user?.role === 'super_administrator' });
  const counties = resource.data?.data ?? EMPTY_LIST;
  const subCounties = useMemo(() => counties.flatMap((county) => (county.subCounties || []).map((row) => ({ ...row, county }))), [counties]);
  const areas = useMemo(() => subCounties.flatMap((subCounty) => (subCounty.landControlAreas || []).map((row) => ({ ...row, subCounty }))), [subCounties]);
  const boards = useMemo(() => areas.map((area) => area.board).filter(Boolean), [areas]);
  const users = (usersResource.data?.data || []).filter((row) => row.status === 'active' && row.emailVerifiedAt && ['user', 'land_control_board_member'].includes(row.role));

  const submit = async (event, action, message) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(message); setVersion((value) => value + 1); await resource.reload(); }
    catch (err) { setError(err.message || 'The authority configuration could not be saved.'); }
    finally { setBusy(false); }
  };
  const setForm = (key, field, value) => setForms((current) => ({ ...current, [key]: { ...current[key], [field]: value } }));
  const revoke = async (appointment) => {
    const reason = window.prompt(`Reason for revoking appointment ${appointment.authorityReference}:`);
    if (!reason?.trim()) return;
    setRemoving(appointment.id); setError(''); setNotice('');
    try { await api.revokeBoardAppointment(appointment.id, reason.trim()); setNotice('Board appointment revoked and audited.'); setVersion((value) => value + 1); await resource.reload(); }
    catch (err) { setError(err.message || 'The appointment could not be revoked.'); }
    finally { setRemoving(null); }
  };

  if (user?.role !== 'super_administrator') return <Notice tone="error">Only a Super Administrator can configure authority jurisdictions and appointments.</Notice>;

  return <div style={{ display: 'grid', gap: '1rem' }}>
    {error && <Notice tone="error">{error}</Notice>}{notice && <Notice tone="success">{notice}</Notice>}
    <Card title="Authority and jurisdiction administration" subtitle="Build the jurisdiction hierarchy and record the authority evidence for each appointment. Creating a user account alone never grants authority.">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: '.7rem', color: '#b8c8da', fontSize: '.84rem' }}>
        <div><strong>Super Admin</strong><p>Controls authority appointments, jurisdiction configuration, and privileged-role assignment.</p></div>
        <div><strong>System Admin</strong><p>Handles operational account, support, and service tasks. Cannot appoint professional or Board roles.</p></div>
        <div><strong>Land Control Board</strong><p>Access is restricted to active, dated appointments and referred cases in the Board’s Land Control Area.</p></div>
      </div>
    </Card>

    {resource.loading ? <Spinner label="Loading jurisdiction configuration…" /> : resource.error ? <Notice tone="error">{resource.error}</Notice> : <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: '1rem' }}>
        <Card title="County"><form onSubmit={(event) => submit(event, () => api.createCounty(forms.county), 'County added.')} style={{ display: 'grid', gap: '.65rem' }}><Field label="County name"><input required value={forms.county.name} onChange={(event) => setForm('county', 'name', event.target.value)} style={inputStyle} /></Field><Field label="Reference code (optional)"><input value={forms.county.code} onChange={(event) => setForm('county', 'code', event.target.value)} style={inputStyle} /></Field><Button type="submit" disabled={busy}><Plus size={14} /> Add county</Button></form></Card>
        <Card title="Sub-county"><form onSubmit={(event) => submit(event, () => api.createSubCounty(forms.subCounty), 'Sub-county added.')} style={{ display: 'grid', gap: '.65rem' }}><Field label="County"><select required value={forms.subCounty.countyId} onChange={(event) => setForm('subCounty', 'countyId', event.target.value)} style={inputStyle}><option value="">Select county</option>{counties.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field><Field label="Sub-county name"><input required value={forms.subCounty.name} onChange={(event) => setForm('subCounty', 'name', event.target.value)} style={inputStyle} /></Field><Field label="Reference code (optional)"><input value={forms.subCounty.code} onChange={(event) => setForm('subCounty', 'code', event.target.value)} style={inputStyle} /></Field><Button type="submit" disabled={busy}><Plus size={14} /> Add sub-county</Button></form></Card>
        <Card title="Land Control Area"><form onSubmit={(event) => submit(event, () => api.createLandControlArea(forms.area), 'Land Control Area added.')} style={{ display: 'grid', gap: '.65rem' }}><Field label="Sub-county"><select required value={forms.area.subCountyId} onChange={(event) => setForm('area', 'subCountyId', event.target.value)} style={inputStyle}><option value="">Select sub-county</option>{subCounties.map((row) => <option key={row.id} value={row.id}>{row.county.name} · {row.name}</option>)}</select></Field><Field label="Area name"><input required value={forms.area.name} onChange={(event) => setForm('area', 'name', event.target.value)} style={inputStyle} /></Field><Field label="Reference code (optional)"><input value={forms.area.code} onChange={(event) => setForm('area', 'code', event.target.value)} style={inputStyle} /></Field><Button type="submit" disabled={busy}><Plus size={14} /> Add Land Control Area</Button></form></Card>
        <Card title="Land Control Board"><form onSubmit={(event) => submit(event, () => api.createLandControlBoard({ ...forms.board, landControlAreaId: Number(forms.board.landControlAreaId), decisionQuorum: Number(forms.board.decisionQuorum) }), 'Board added to the jurisdiction.')} style={{ display: 'grid', gap: '.65rem' }}><Field label="Land Control Area"><select required value={forms.board.landControlAreaId} onChange={(event) => setForm('board', 'landControlAreaId', event.target.value)} style={inputStyle}><option value="">Select Area</option>{areas.filter((row) => !row.board).map((row) => <option key={row.id} value={row.id}>{row.subCounty.county.name} · {row.subCounty.name} · {row.name}</option>)}</select></Field><Field label="Board name"><input required value={forms.board.name} onChange={(event) => setForm('board', 'name', event.target.value)} style={inputStyle} /></Field><Field label="Authority reference"><input required minLength={3} value={forms.board.reference} onChange={(event) => setForm('board', 'reference', event.target.value)} style={inputStyle} /></Field><Field label="Decision quorum"><input type="number" required min="1" max="25" value={forms.board.decisionQuorum} onChange={(event) => setForm('board', 'decisionQuorum', event.target.value)} style={inputStyle} /></Field><Button type="submit" disabled={busy}><Building2 size={14} /> Configure Board</Button></form></Card>
      </div>

      <Card title="Appoint a Board member" subtitle="Only an active account with a verified email is eligible. Enter the appointment reference and issuing authority; access ends with the appointment dates.">
        {usersResource.loading ? <Spinner label="Loading verified accounts…" /> : usersResource.error ? <Notice tone="error">{usersResource.error}</Notice> : <form onSubmit={(event) => submit(event, () => api.appointBoardMember({ ...forms.appointment, boardId: Number(forms.appointment.boardId), userId: Number(forms.appointment.userId), endsAt: forms.appointment.endsAt || null }), 'Appointment recorded and access activated for its dates.')} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: '.7rem', alignItems: 'end' }}>
          <Field label="Board"><select required value={forms.appointment.boardId} onChange={(event) => setForm('appointment', 'boardId', event.target.value)} style={inputStyle}><option value="">Select Board</option>{boards.filter((row) => row.status === 'active').map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
          <Field label="Verified account"><select required value={forms.appointment.userId} onChange={(event) => setForm('appointment', 'userId', event.target.value)} style={inputStyle}><option value="">Select account</option>{users.map((row) => <option key={row.id} value={row.id}>{row.fullName} · {row.email}</option>)}</select></Field>
          <Field label="Appointment role"><select value={forms.appointment.authorityRole} onChange={(event) => setForm('appointment', 'authorityRole', event.target.value)} style={inputStyle}><option value="member">Member</option><option value="secretary">Secretary</option><option value="chairperson">Chairperson</option></select></Field>
          <Field label="Authority reference"><input required minLength={3} value={forms.appointment.authorityReference} onChange={(event) => setForm('appointment', 'authorityReference', event.target.value)} style={inputStyle} /></Field>
          <Field label="Appointing authority"><input required value={forms.appointment.authorityIssuer} onChange={(event) => setForm('appointment', 'authorityIssuer', event.target.value)} style={inputStyle} /></Field>
          <Field label="Starts"><input required type="date" value={forms.appointment.startsAt} onChange={(event) => setForm('appointment', 'startsAt', event.target.value)} style={inputStyle} /></Field>
          <Field label="Ends (optional)"><input type="date" value={forms.appointment.endsAt} onChange={(event) => setForm('appointment', 'endsAt', event.target.value)} style={inputStyle} /></Field>
          <Button type="submit" disabled={busy || boards.length === 0 || users.length === 0}><UserRoundCheck size={15} /> Record appointment</Button>
        </form>}
      </Card>

      <Card title="Configured jurisdiction hierarchy" actions={<Button variant="secondary" onClick={() => { setVersion((value) => value + 1); void resource.reload(); }}><RefreshCw size={14} /> Refresh</Button>}>
        {counties.length === 0 ? <p style={{ color: '#94a3b8' }}>No jurisdictions configured yet.</p> : <div style={{ display: 'grid', gap: '.75rem' }}>{counties.map((county) => <div key={county.id} style={{ padding: '.85rem', border: '1px solid rgba(148,163,184,.18)', borderRadius: 12 }}><strong>{county.name}</strong>{(county.subCounties || []).map((subCounty) => <div key={subCounty.id} style={{ margin: '.5rem 0 0 1rem', color: '#bdcadd' }}>↳ {subCounty.name}{(subCounty.landControlAreas || []).map((area) => <div key={area.id} style={{ margin: '.45rem 0 0 1rem', color: '#91a6bf' }}>↳ {area.name}{area.board ? <div style={{ margin: '.4rem 0 0 1rem' }}><Badge tone="info">{area.board.name} · {area.board.reference}</Badge><div style={{ marginTop: '.5rem', display: 'grid', gap: '.4rem' }}>{(area.board.appointments || []).map((appointment) => <div key={appointment.id} style={{ display: 'flex', gap: '.65rem', alignItems: 'center', flexWrap: 'wrap', color: '#a9b9ce', fontSize: '.8rem' }}><span>{appointment.member?.fullName} · {appointment.authorityRole} · {appointment.authorityReference} · {appointment.startsAt}{appointment.endsAt ? `–${appointment.endsAt}` : ''} · {appointment.appointmentStatus}</span>{appointment.appointmentStatus === 'active' && <Button variant="danger" disabled={removing === appointment.id} onClick={() => revoke(appointment)}><UserRoundMinus size={13} /> Revoke</Button>}</div>)}</div></div> : null}</div>)}</div>)}</div>)}</div>}
      </Card>
    </>}
  </div>;
}
