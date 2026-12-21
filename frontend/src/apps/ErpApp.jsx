import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation } from 'react-router-dom';
import { Drawer, Button, Avatar, Dropdown, Badge, ConfigProvider, Alert } from 'antd';
import {
  MenuOutlined,
  TeamOutlined,
  BarChartOutlined,
  UserOutlined,
  FileTextOutlined,
  ApartmentOutlined,
  ScheduleOutlined,
  WalletOutlined,
  FolderOpenOutlined,
  HomeOutlined,
  SettingOutlined,
  BellOutlined,
  StopOutlined,
  ContactsOutlined,
  AppstoreOutlined,
} from '@ant-design/icons';
import { settingsAction } from '@/redux/settings/actions';
import { selectSettings } from '@/redux/settings/selectors';
import { useRole } from '@/utils/roleAccess';
import AppRouter from '@/router/AppRouter';
import PageLoader from '@/components/PageLoader';
import { crmApi } from '@/utils/crmApi';
import './workspace.css';

const links = [
  ['/', HomeOutlined, 'Dashboard'],
  ['/lead', ContactsOutlined, 'Leads'],
  ['/lead?board=1', AppstoreOutlined, 'Sales pipeline'],
  ['/tasks', ScheduleOutlined, 'Follow-ups & tasks'],
  ['/not-interested-leads', StopOutlined, 'Not interested'],
  ['/clients', TeamOutlined, 'Clients'],
  ['/projects', ApartmentOutlined, 'Projects'],
  ['/documents', FolderOpenOutlined, 'Documents'],
  ['/billing', WalletOutlined, 'Quotations & payments', true],
  ['/reports', BarChartOutlined, 'Reports', true],
  ['/employees', UserOutlined, 'Team', true],
  ['/settings', SettingOutlined, 'Settings', true],
  ['/about', FileTextOutlined, 'About'],
];
export default function ErpCrmApp() {
  const { user, isAdmin } = useRole(),
    dispatch = useDispatch(),
    loc = useLocation();
  const [duty, setDuty] = useState('');
  useEffect(() => {
    crmApi
      .get('lead/work/access')
      .then((r) => setDuty(r.data.duty))
      .catch(() => {});
  }, []);
  const [open, setOpen] = useState(false),
    [due, setDue] = useState(0);
  const { isSuccess, isLoading } = useSelector(selectSettings);
  useEffect(() => {
    dispatch(settingsAction.list({ entity: 'setting' }));
  }, []);
  useEffect(() => {
    setOpen(false);
  }, [loc]);
  useEffect(() => {
    const load = () =>
      crmApi
        .get('lead/dashboard')
        .then(({ data }) => setDue(data.data.counts.overdue + data.data.counts.upcoming))
        .catch(() => {});
    load();
    const timer = setInterval(load, 60000);
    window.refreshNotifications = load;
    return () => {
      clearInterval(timer);
      delete window.refreshNotifications;
    };
  }, [loc.pathname]);
  const brand = (
    <span className="cm-brand">
      <b>CM</b> Compliance Mate
    </span>
  );
  const items = [
    ['/profile', 'My profile'],
    ...(isAdmin
      ? [
          ['/customer', 'Existing customers'],
          ['/invoice', 'Existing invoices'],
          ['/payment', 'Existing payments'],
        ]
      : []),
    ['/logout', 'Sign out'],
  ].map(([key, label]) => ({ key, label: <Link to={key}>{label}</Link> }));
  return (
    <ConfigProvider
      theme={{
        token: {
          colorPrimary: '#087965',
          borderRadius: 9,
          colorText: '#182e40',
          colorBorder: '#d6e1e5',
          controlHeight: 36,
        },
      }}
    >
      <div className="cm-shell">
        <div className="cm-top">
          <Button
            aria-label="Open navigation"
            icon={<MenuOutlined />}
            onClick={() => setOpen(true)}
          />
          <Link to="/">{brand}</Link>
          <div style={{ flex: 1 }} />
          <Link to="/tasks" title="Overdue and due within 24 hours">
            <Badge count={due}>
              <BellOutlined style={{ fontSize: 21 }} />
            </Badge>
          </Link>
          <Dropdown menu={{ items }} trigger={['click']}>
            <button className="cm-user">
              <Avatar style={{ background: '#155943' }}>{user?.name?.[0]}</Avatar>
              <span>{user?.name}</span>
            </button>
          </Dropdown>
        </div>
        <Drawer
          width={280}
          title={brand}
          open={open}
          onClose={() => setOpen(false)}
          placement="left"
        >
          <nav className="cm-menu">
            {links
              .filter(
                (x) =>
                  !x[3] ||
                  isAdmin ||
                  (x[0] === '/billing' && duty === 'Accounts') ||
                  (x[0] === '/reports' && duty === 'Sales manager')
              )
              .map(([url, Icon, label]) => (
                <Link
                  key={url}
                  className={url === loc.pathname + loc.search ? 'current' : ''}
                  to={url}
                  onClick={() => setOpen(false)}
                >
                  <Icon />
                  {label}
                </Link>
              ))}
          </nav>
        </Drawer>
        <main className="cm-main">
          {isSuccess ? (
            <AppRouter />
          ) : isLoading ? (
            <PageLoader />
          ) : (
            <Alert
              type="error"
              message="Could not load CRM settings"
              action={
                <Button onClick={() => dispatch(settingsAction.list({ entity: 'setting' }))}>
                  Retry
                </Button>
              }
            />
          )}
        </main>
      </div>
    </ConfigProvider>
  );
}
