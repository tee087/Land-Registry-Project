import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Bell,
  Building2,
  ClipboardList,
  FileCheck2,
  FileText,
  LandPlot,
  LayoutDashboard,
  Link2,
  Menu,
  X,
  ScrollText,
  UserCircle,
  Users,
  Ruler,
} from 'lucide-react';
import OverviewPanel from './OverviewPanel.jsx';
import RegistrarDashboard from './RegistrarDashboard.jsx';
import ParcelsPanel from './ParcelsPanel.jsx';
import RegistrationsPanel from './RegistrationsPanel.jsx';
import TransfersPanel from './TransfersPanel.jsx';
import DocumentsPanel from './DocumentsPanel.jsx';
import EvidencePanel from './EvidencePanel.jsx';
import AuditPanel from './AuditPanel.jsx';
import UsersPanel from './UsersPanel.jsx';
import BlockchainPanel from './BlockchainPanel.jsx';
import ProfilePanel from './ProfilePanel.jsx';
import SurveyRequestsPanel from './SurveyRequestsPanel.jsx';
import SurveyorDashboard from './SurveyorDashboard.jsx';
import BoardDashboard from './BoardDashboard.jsx';
import AuthorityConfigurationPanel from './AuthorityConfigurationPanel.jsx';
import MarketplacePanel from './MarketplacePanel.jsx';
import LandWalletPanel from './LandWalletPanel.jsx';
import MarketAnalyticsPanel from './MarketAnalyticsPanel.jsx';
import ValuationsPanel from './ValuationsPanel.jsx';
import NotificationsPanel from '../NotificationsPanel.jsx';
import { Badge, Card } from '../ui.jsx';
import { api } from '../../api/client.js';

const ICONS = {
  overview: LayoutDashboard,
  parcels: LandPlot,
  registrations: FileCheck2,
  transfers: ArrowRightLeft,
  documents: FileText,
  evidence: ClipboardList,
  audit: ScrollText,
  users: Users,
  blockchain: Link2,
  notifications: Bell,
  profile: UserCircle,
  surveys: Ruler,
  board: Users,
  authority: Building2,
  marketplace: FileText,
  wallet: Building2,
  analytics: ScrollText,
  valuations: Ruler,
};

export default function Dashboard({ user, refreshUser, walletAccount, onConnectWallet, onUnreadChange, onFindLand, onOpenGIS, onLogout }) {
  const [active, setActive] = useState('overview');
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('lrc.dashboardTheme') || 'dark');
  const [density, setDensity] = useState(() => localStorage.getItem('lrc.dashboardDensity') || 'comfortable');
  const [modeBusy, setModeBusy] = useState(false);
  const [modeError, setModeError] = useState('');
  const [modeErrorReference, setModeErrorReference] = useState('');
  const [modeNotice, setModeNotice] = useState('');
  const [modeRequest, setModeRequest] = useState(null);
  const modeRequestRef = useRef(null);
  const menuButtonRef = useRef(null);
  const drawerRef = useRef(null);
  const role = user?.role;

  useEffect(() => {
    localStorage.setItem('lrc.dashboardTheme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('lrc.dashboardDensity', density);
  }, [density]);

  useEffect(() => {
    if (role !== 'user') return undefined;
    let active = true;
    const syncRequest = async () => {
      try {
        const { data } = await api.accountModeRequestStatus();
        if (!active) return;
        if (data.request) {
          modeRequestRef.current = data.request;
          setModeRequest(data.request);
        } else if (modeRequestRef.current) {
          modeRequestRef.current = null;
          setModeRequest(null);
          await refreshUser();
          if (active) setModeNotice('The review request is no longer pending. Your workspace has been refreshed.');
        }
      } catch {
        // Leave the current workspace usable if the status check is temporarily unavailable.
      }
    };
    void syncRequest();
    const timer = window.setInterval(syncRequest, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [role, user?.id, refreshUser]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const returnFocusTo = menuButtonRef.current;
    const closeOnEscape = (event) => { if (event.key === 'Escape') setMenuOpen(false); };
    drawerRef.current?.querySelector('button')?.focus();
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      returnFocusTo?.focus();
    };
  }, [menuOpen]);

  const sections = useMemo(() => {
    if (role === 'surveyor') return [
      { id: 'overview', label: 'Overview' },
      { id: 'surveys', label: 'Assigned surveys' },
      { id: 'notifications', label: 'Notifications' },
      { id: 'profile', label: 'Profile' },
    ];
    if (role === 'land_control_board_member') return [
      { id: 'overview', label: 'Overview' },
      { id: 'board', label: 'Board cases' },
      { id: 'notifications', label: 'Notifications' },
      { id: 'profile', label: 'Profile' },
    ];
    if (role === 'registered_valuer') return [
      { id: 'overview', label: 'Overview' },
      { id: 'valuations', label: 'Valuation desk' },
      { id: 'analytics', label: 'Market observations' },
      { id: 'notifications', label: 'Notifications' },
      { id: 'profile', label: 'Profile' },
    ];
    const isBuyer = ['buyer', 'buyer_seller', 'investor', 'broker'].includes(user?.accountType);
    const isSeller = ['seller', 'buyer_seller', 'investor', 'broker'].includes(user?.accountType);
    const base = [
      { id: 'overview', label: 'Overview' },
      { id: 'parcels', label: role === 'registrar' ? 'Parcel register' : isBuyer && !isSeller ? 'Land records' : role === 'user' ? 'My properties' : 'Parcels' },
      { id: 'transfers', label: role === 'registrar' ? 'Transfer review' : isBuyer && isSeller ? 'Purchases & sales' : isBuyer ? 'Purchase requests' : 'Sales & transfers' },
      { id: 'surveys', label: role === 'surveyor' ? 'Survey queue' : 'Survey requests' },
    ];
    if (!isBuyer || isSeller || role !== 'user') base.push({ id: 'registrations', label: role === 'registrar' ? 'Review queue' : 'Registrations' }, { id: 'documents', label: role === 'registrar' ? 'Evidence documents' : 'Documents' });
    if (['investigator', 'administrator', 'system_administrator', 'super_administrator'].includes(role)) base.push({ id: 'evidence', label: 'Evidence' });
    if (['auditor', 'administrator', 'system_administrator', 'super_administrator'].includes(role)) base.push({ id: 'audit', label: 'Audit trail' });
    if (['administrator', 'system_administrator', 'super_administrator'].includes(role)) base.push({ id: 'users', label: 'Users' });
    if (role === 'super_administrator') base.push({ id: 'authority', label: 'Authority & jurisdictions' });
    if (role === 'registrar') base.push({ id: 'board', label: 'Board referrals' });
    base.push({ id: 'marketplace', label: 'Marketplace' }, { id: 'wallet', label: 'Land Wallet' }, { id: 'analytics', label: 'Market insights' });
    if (['registered_valuer', 'registrar', 'system_administrator', 'super_administrator'].includes(role)) base.push({ id: 'valuations', label: 'Valuations' });
    if (['registrar', 'administrator', 'system_administrator', 'super_administrator', 'auditor'].includes(role)) base.push({ id: 'blockchain', label: 'Blockchain' });
    base.push({ id: 'notifications', label: 'Notifications' });
    base.push({ id: 'profile', label: 'Profile' });
    return base;
  }, [role, user?.accountType]);

  const current = sections.some((section) => section.id === active) ? active : 'overview';

  const changeMode = async (nextMode) => {
    if (nextMode === user?.accountType || modeBusy) return;
    setModeBusy(true);
    setModeError('');
    setModeErrorReference('');
    setModeNotice('');
    try {
      const { data } = await api.requestAccountModeChange(nextMode);
      modeRequestRef.current = data;
      setModeRequest(data);
      setModeNotice('Request submitted. Reviews usually take a few hours. Your current workspace stays active until the site owner approves it.');
    } catch (error) {
      setModeError(error.message || 'Could not change your workspace mode.');
      setModeErrorReference(error.requestId || '');
    } finally {
      setModeBusy(false);
    }
  };

  const accountLabel = user?.role === 'user'
    ? ({ buyer: 'Buyer', seller: 'Seller', buyer_seller: 'Buyer + seller', investor: 'Property investor', broker: 'Property broker' }[user?.accountType] || 'Property account')
    : ({ registrar: 'Registrar', surveyor: 'Surveyor', registered_valuer: 'Registered valuer', land_control_board_member: 'Land Control Board member', administrator: 'System administrator', system_administrator: 'System administrator', super_administrator: 'Super administrator', auditor: 'Auditor', investigator: 'Investigator' }[user?.role] || 'Registry staff');

  const renderPanel = () => {
    switch (current) {
      case 'parcels': return <ParcelsPanel user={user} />;
      case 'registrations': return <RegistrationsPanel user={user} />;
      case 'transfers': return <TransfersPanel user={user} />;
      case 'surveys': return <SurveyRequestsPanel user={user} />;
      case 'documents': return <DocumentsPanel user={user} />;
      case 'evidence': return <EvidencePanel user={user} />;
      case 'audit': return <AuditPanel user={user} />;
      case 'users': return <UsersPanel user={user} />;
      case 'board': return <BoardDashboard user={user} />;
      case 'authority': return <AuthorityConfigurationPanel user={user} />;
      case 'marketplace': return <MarketplacePanel user={user} />;
      case 'wallet': return <LandWalletPanel user={user} />;
      case 'analytics': return <MarketAnalyticsPanel user={user} />;
      case 'valuations': return <ValuationsPanel user={user} />;
      case 'blockchain': return <BlockchainPanel user={user} />;
      case 'notifications': return <NotificationsPanel onUnreadChange={onUnreadChange} />;
      case 'profile': return <ProfilePanel user={user} refreshUser={refreshUser} walletAccount={walletAccount} onConnectWallet={onConnectWallet} theme={theme} setTheme={setTheme} density={density} setDensity={setDensity} onLogout={onLogout} onRequestModeChange={changeMode} modeBusy={modeBusy} modeError={modeError} modeErrorReference={modeErrorReference} modeNotice={modeNotice} modeRequest={modeRequest} />;
      default: return role === 'registrar'
        ? <RegistrarDashboard user={user} onNavigate={setActive} />
        : role === 'surveyor'
          ? <SurveyorDashboard user={user} onNavigate={setActive} onOpenGIS={onOpenGIS} />
          : role === 'land_control_board_member'
            ? <BoardDashboard user={user} />
        : <OverviewPanel user={user} onNavigate={setActive} onFindLand={onFindLand} onUnreadChange={onUnreadChange} />;
    }
  };

  return (
    <div className="lrc-dashboard-shell" data-theme={theme} data-density={density} style={{ maxWidth: '1240px', margin: '1.35rem auto 3rem', padding: '0 1.25rem' }}>
      <Card className="lrc-dashboard-topcard" style={{ marginBottom: '1.1rem' }}>
        <div className="lrc-workspace-heading">
          <div>
            <span className="lrc-workspace-eyebrow">LANDREGISTRYCHAIN · SECURE WORKSPACE</span>
            <h1 className="lrc-workspace-title">{user?.role === 'user' ? (user?.accountType === 'buyer' ? 'Buyer workspace' : user?.accountType === 'seller' ? 'Seller workspace' : user?.accountType === 'investor' ? 'Property investor workspace' : user?.accountType === 'broker' ? 'Property broker workspace' : 'Buyer + seller workspace') : user?.role === 'registrar' ? 'Registry review workspace' : ['administrator', 'system_administrator', 'super_administrator'].includes(user?.role) ? 'Administration workspace' : user?.role === 'surveyor' ? 'Surveyor workspace' : user?.role === 'registered_valuer' ? 'Valuation workspace' : user?.role === 'land_control_board_member' ? 'Land Control Board workspace' : user?.role === 'auditor' ? 'Audit and assurance workspace' : user?.role === 'investigator' ? 'Forensic workspace' : 'Registry workspace'}</h1>
            <p className="lrc-workspace-subtitle">Welcome back, {user?.fullName || user?.email}. Your records and tasks are organized here.</p>
          </div>
          <div className="lrc-workspace-actions">
            <div className="lrc-workspace-user-badges"><Badge tone="info">{accountLabel}</Badge></div>
            <button ref={menuButtonRef} type="button" className="lrc-workspace-menu-button" onClick={() => setMenuOpen(true)} aria-haspopup="dialog" aria-expanded={menuOpen} aria-label="Open workspace menu">
              <Menu size={18} /> Menu
            </button>
          </div>
        </div>
      </Card>

      {menuOpen && <button type="button" className="lrc-dashboard-backdrop" aria-label="Close workspace menu" onClick={() => setMenuOpen(false)} />}
      <aside ref={drawerRef} className={`lrc-dashboard-drawer${menuOpen ? ' is-open' : ''}`} role="dialog" aria-modal={menuOpen ? 'true' : undefined} aria-label="Workspace navigation" aria-hidden={!menuOpen} inert={!menuOpen}>
        <div className="lrc-dashboard-drawer-heading">
          <div><strong>Workspace</strong><span>{user?.fullName || user?.email}</span></div>
          <button type="button" onClick={() => setMenuOpen(false)} aria-label="Close workspace menu"><X size={20} /></button>
        </div>
        <nav aria-label="Dashboard sections" className="lrc-dashboard-nav">
          {sections.map((section) => {
            const Icon = ICONS[section.id] || LayoutDashboard;
            const isActive = current === section.id;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => { setActive(section.id); setMenuOpen(false); }}
                aria-current={isActive ? 'page' : undefined}
                className={`lrc-dashboard-nav-item${isActive ? ' is-active' : ''}`}
              >
                <Icon size={16} /> {section.label}
              </button>
            );
          })}
        </nav>
      </aside>

      <div style={{ minWidth: 0 }}>{renderPanel()}</div>
    </div>
  );
}
