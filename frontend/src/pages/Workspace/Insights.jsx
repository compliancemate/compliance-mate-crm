import React, { useState } from 'react';
import { Button, DatePicker, Select, Tag, Space, Alert, message } from 'antd';
import { Link } from 'react-router-dom';
import dayjs from 'dayjs';
import { money, total, paid } from './helpers.mjs';
import { stageLabel } from '../Lead/leadStatus.mjs';
import { crmApi } from '@/utils/crmApi';

function group(rows, key) {
  const map = new Map();
  for (const row of rows) {
    const name = key(row) || 'Unspecified';
    map.set(name, (map.get(name) || 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}
export default function Insights({ db, tasks, isAdmin, user, path }) {
  const [period, setPeriod] = useState('All time'),
    [range, setRange] = useState(null);
  const report = path === '/reports',
    manager = isAdmin || db.duty === 'Sales manager';
  if (report && !manager) return <Alert message="Manager access required" />;
  const now = dayjs(),
    starts = {
      Today: now.startOf('day'),
      '7 days': now.subtract(6, 'day').startOf('day'),
      '30 days': now.subtract(29, 'day').startOf('day'),
      'This month': now.startOf('month'),
      Custom: range?.[0]?.startOf('day'),
    };
  const start = starts[period],
    end = period === 'Custom' ? range?.[1]?.endOf('day') : now;
  const rows = db.leads.filter(
    (l) => !start || (l.createdAt && dayjs(l.createdAt) >= start && dayjs(l.createdAt) <= end)
  );
  const ids = new Set(rows.map((l) => l._id)),
    bills = db.bills.filter((q) => q.invoice && ids.has(q.lead)),
    projects = db.projects.filter((p) => ids.has(p.lead));
  const due = tasks.filter((t) => ids.has(t.lead) && t.status !== 'done');
  const won = rows.filter((r) => r.status === 'won').length;
  const metrics = {
    'Total leads': rows.length,
    'New leads': rows.filter((r) => r.status === 'new').length,
    'Hot leads': rows.filter((r) => r.priority === 'Hot').length,
    'Due / overdue': due.filter((t) => dayjs(t.date) < now.endOf('day')).length,
    Qualified: rows.filter((r) => r.status === 'qualified').length,
    'Converted clients': rows.filter((r) => r.converted).length,
    'Active projects': projects.filter((p) => p.state === 'Active').length,
    'Won / leads': rows.length ? ((won / rows.length) * 100).toFixed(1) + '%' : '—',
    ...(isAdmin
      ? {
          Received: money(bills.reduce((n, q) => n + paid(q), 0)),
          Outstanding: money(bills.reduce((n, q) => n + total(q) - paid(q), 0)),
        }
      : {}),
  };
  const groups = {
    'Sales stages': group(rows, (r) => stageLabel(r.status)),
    Capacity: group(rows, (r) => r.capacityTpd && r.capacityTpd + ' TPD'),
    'Lead dates': group(rows, (r) => r.createdAt && dayjs(r.createdAt).format('YYYY-MM-DD')).sort(
      (a, b) => b[0].localeCompare(a[0])
    ),
    State: group(rows, (r) => r.projectState),
    Priority: group(rows, (r) => r.priority),
    Projects: group(projects, (p) => p.state),
    'Lost reasons': group(
      rows.filter((r) => r.status === 'lost'),
      (r) => r.lostReason
    ),
  };
  if (isAdmin) {
    if (report) {
      groups['Source'] = group(rows, (r) => r.source);
      groups['Campaign'] = group(rows, (r) => r.campaignName);
    }
  }
  const team = group(rows, (l) => l.assignedTo || 'Unassigned').map(([name, count]) => [
    name,
    count,
    rows.filter((l) => (l.assignedTo || 'Unassigned') === name && l.status === 'won').length,
  ]);
  function csv() {
    const data = [
      ['Metric', 'Group', 'Value'],
      ...Object.entries(metrics).map(([key, value]) => [key, '', value]),
      ...Object.entries(groups).flatMap(([title, list]) =>
        list.map(([key, value]) => [title, key, value])
      ),
      ...team.flatMap(([n, c, w]) => [
        ['Team leads', n, c],
        ['Team won', n, w],
      ]),
    ];
    const text = data
      .map((line) =>
        line
          .map(
            (v) =>
              '"' +
              String(v)
                .replace(/^([=+@-])/, "'$1")
                .replaceAll('"', '""') +
              '"'
          )
          .join(',')
      )
      .join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'CBG-report.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function excel() {
    try {
      const result = await crmApi.post(
        'lead/export',
        { leadIds: [...ids] },
        { responseType: 'blob' }
      );
      const url = URL.createObjectURL(result.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'CBG-leads.xlsx';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      message.error('Unable to export. Select up to 10,000 leads.');
    }
  }
  return (
    <>
      <div className="cm-line cm-between">
        <Space wrap>
          <Select
            value={period}
            onChange={setPeriod}
            style={{ width: 140 }}
            options={['All time', 'Today', '7 days', '30 days', 'This month', 'Custom'].map(
              (value) => ({ value })
            )}
          />
          {period === 'Custom' && <DatePicker.RangePicker value={range} onChange={setRange} />}
          <span className="cm-muted">
            By lead creation date · totals include all activity for these leads
          </span>
        </Space>
        {report ? (
          <Space wrap>
            <Button onClick={csv}>Report CSV</Button>
            {isAdmin && (
              <Button disabled={!ids.size} onClick={excel}>
                Leads Excel
              </Button>
            )}
          </Space>
        ) : (
          <Link to="/lead">
            <Button type="primary">View leads</Button>
          </Link>
        )}
      </div>
      <div className="cm-stats">
        {Object.entries(metrics).map(([key, value]) => (
          <div className="cm-card" key={key}>
            <div className="cm-muted">{key}</div>
            <strong style={{ fontSize: 22 }}>{value}</strong>
          </div>
        ))}
      </div>
      {manager && (
        <div className="cm-line">
          <Link to="/lead">
            Uncontacted for 24h ·{' '}
            {
              rows.filter(
                (r) =>
                  r.status === 'new' && r.createdAt && dayjs(r.createdAt) < now.subtract(24, 'hour')
              ).length
            }
          </Link>
          {isAdmin && (
            <Tag color={db.meta ? 'green' : 'orange'}>
              Meta webhook · {db.meta ? 'Credentials configured' : 'Setup needed'}
            </Tag>
          )}
        </div>
      )}
      <div className="cm-grid">
        {!report && (
          <>
            <section className="cm-card">
              <h2>Recent enquiries</h2>
              {rows.slice(0, 6).map((l) => (
                <div key={l._id} className="cm-line cm-between">
                  <Link to={'/lead?openLead=' + l._id}>{l.leadName}</Link>
                  <Tag>{stageLabel(l.status)}</Tag>
                </div>
              ))}
            </section>
            <section className="cm-card">
              <h2>Follow-ups</h2>
              {!due.length && 'No pending tasks'}
              {due.slice(0, 6).map((t) => (
                <p key={t._id}>
                  <Link to="/tasks">{rows.find((l) => l._id === t.lead)?.leadName}</Link> ·{' '}
                  {t.message}
                  <br />
                  <span style={{ color: dayjs(t.date) < now ? '#be3948' : '#087965' }}>
                    {dayjs(t.date).format('DD MMM, h:mm A')}
                  </span>
                </p>
              ))}
            </section>
            <section className="cm-card">
              <h2>Latest activity</h2>
              {rows
                .flatMap((l) => [
                  ...(l.updates || []).map((u) => ({
                    at: u.date,
                    name: l.leadName,
                    msg: u.message,
                  })),
                  ...(l.stageHistory || []).map((h) => ({
                    at: h.at,
                    name: l.leadName,
                    msg: stageLabel(h.to),
                  })),
                ])
                .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
                .slice(0, 6)
                .map((x, i) => (
                  <p key={i}>
                    <b>{x.name}</b> · {x.msg}
                  </p>
                ))}
            </section>
          </>
        )}
        {manager && (
          <section className="cm-card">
            <h2>Team performance</h2>
            {team.map(([n, c, w]) => (
              <div className="cm-line cm-between" key={n}>
                <b>{n}</b>
                <span>
                  {c} leads · {w} won · {Math.round((100 * w) / c)}%
                </span>
              </div>
            ))}
          </section>
        )}
        {Object.entries(groups).map(([title, list]) => (
          <section className="cm-card" style={{ maxHeight: 355, overflowY: 'auto' }} key={title}>
            <h2>{title}</h2>
            {!list.length && 'No records'}
            {list.map(([key, value]) => (
              <div key={key} style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{key}</span>
                  <b>{value}</b>
                </div>
                <div style={{ height: 7, background: '#edf3f5', borderRadius: 5 }}>
                  <div
                    style={{
                      borderRadius: 5,
                      height: '100%',
                      background: '#168a78',
                      width: (100 * value) / Math.max(...list.map((x) => x[1])) + '%',
                    }}
                  />
                </div>
              </div>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}
