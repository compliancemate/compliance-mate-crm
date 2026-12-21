import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Drawer,
  InputNumber,
  Modal,
  Pagination,
  Radio,
  Space,
  Spin,
  Switch,
  Tabs,
  Tag,
  message,
} from 'antd';
import { TeamOutlined, CopyOutlined } from '@ant-design/icons';
import { crmApi } from '@/utils/crmApi';
import { stageLabel } from './leadStatus.mjs';

const url = 'lead/admin/';
const errorText = (e) =>
  e.response?.data?.message || 'Unable to complete this request. Refresh and try again.';
const panel = {
  border: '1px solid #dee8eb',
  borderRadius: 12,
  padding: 14,
  marginBottom: 12,
  overflowWrap: 'anywhere',
};
const line = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 10,
  justifyContent: 'space-between',
  marginBottom: 12,
};
function preview(shares, n) {
  const total = shares.reduce((s, r) => s + r.weight, 0);
  const counts = shares.map((s) => Math.floor(n / total) * s.weight);
  const scores = shares.map(() => 0);
  for (let j = 0; j < n % total; j++) {
    let pick = 0;
    shares.forEach(({ weight }, i) => {
      scores[i] += weight;
      if (scores[i] > scores[pick]) pick = i;
    });
    counts[pick]++;
    scores[pick] -= total;
  }
  return counts;
}

function Distribution({ data, save, busy }) {
  const { users, rule, count, snapshot } = data;
  const active = users.filter((u) => rule?.shares.some((r) => r.id === u.id));
  const [mode, setMode] = useState(rule?.shares.length ? rule.mode : 'equal');
  const [enabled, setEnabled] = useState(!!rule?.enabled);
  const [selected, select] = useState(
    rule?.shares.length
      ? active.map((u) => u.id)
      : users.filter((u) => u.duty === 'Sales executive').map((u) => u.id)
  );
  const [weights, setWeights] = useState(
    Object.fromEntries((rule?.shares || []).map((r) => [r.id, r.weight]))
  );
  const shares = users
    .filter((u) => selected.includes(u.id))
    .map((u) => ({ id: u.id, weight: mode === 'equal' ? 1 : weights[u.id] || 0 }));
  const sum = shares.reduce((s, r) => s + r.weight, 0);
  const valid =
    !!shares.length &&
    (mode === 'equal' ||
      (sum === 100 && shares.every((r) => Number.isInteger(r.weight) && r.weight > 0)));
  const numbers = valid ? preview(shares, count) : [];
  const employees = shares.map((s) => users.find((u) => u.id === s.id));
  const setEqual = () => {
    const n = selected.length;
    setWeights(
      Object.fromEntries(selected.map((id, i) => [id, Math.floor(100 / n) + (i < 100 % n ? 1 : 0)]))
    );
  };
  const changeMode = (v) => {
    if (v === 'custom' && mode !== 'custom') setEqual();
    setMode(v);
  };
  const apply = () =>
    Modal.confirm({
      title: 'Assign ' + count + ' unassigned leads?',
      content: (
        <>
          <p>Existing owners and your automatic rule stay unchanged.</p>
          {employees.map((u, i) => (
            <div key={u.id} style={line}>
              {u.name} <strong>{numbers[i]} leads</strong>
            </div>
          ))}
        </>
      ),
      okText: 'Confirm distribution',
      onOk: () => save('distribute', { mode, shares, snapshot }),
    });
  return (
    <>
      <div style={{ ...panel, background: '#eff9f5' }}>
        <div style={line}>
          <b style={{ fontSize: 17 }}>Incoming leads</b>
          <Tag color={rule?.enabled ? 'green' : 'default'}>
            {rule?.enabled ? 'Automatic' : 'Off'}
          </Tag>
        </div>
        {rule?.enabled ? (
          <p>
            Saved split ·{' '}
            {rule.shares
              .map(
                (s) =>
                  (users.find((u) => u.id === s.id)?.name || 'Inactive employee') +
                  ' ' +
                  (rule.mode === 'equal' ? '(equal)' : s.weight + '%')
              )
              .join(' · ')}
          </p>
        ) : (
          <p>
            {rule
              ? 'New unassigned leads wait for an admin.'
              : 'No custom rule yet. Meta keeps its existing rotation until you save a rule.'}
          </p>
        )}
        {rule?.enabled && active.length < rule.shares.length && (
          <Alert
            type="warning"
            message="Inactive accounts are skipped. Remaining shares are rebalanced automatically. If none remain, leads wait unassigned."
          />
        )}
      </div>
      <div style={line}>
        <b>Choose employees</b>
        <Space>
          <Button size="small" onClick={() => select(users.map((u) => u.id))}>
            Select all
          </Button>
          <Button size="small" onClick={() => select([])}>
            Clear
          </Button>
        </Space>
      </div>
      <Radio.Group
        value={mode}
        onChange={(e) => changeMode(e.target.value)}
        optionType="button"
        buttonStyle="solid"
        options={[
          { label: 'Equal split', value: 'equal' },
          { label: 'Custom %', value: 'custom' },
        ]}
      />
      <p>Pick one person for 100%, or select several to share leads.</p>
      {!users.length && (
        <Alert type="warning" message="Activate or create an employee in Team first." />
      )}
      {users.map((u) => {
        const index = shares.findIndex((s) => s.id === u.id),
          on = index >= 0;
        return (
          <div key={u.id} style={{ ...line, ...panel, background: on ? '#f7fbfa' : 'white' }}>
            <Checkbox
              checked={on}
              onChange={(e) =>
                select(
                  e.target.checked ? [...selected, u.id] : selected.filter((id) => id !== u.id)
                )
              }
            >
              <b>{u.name}</b>
              <br />
              <span style={{ fontSize: 12, color: '#627386' }}>
                {u.email} · {u.duty}
              </span>
            </Checkbox>
            {on && (
              <Space wrap>
                {mode === 'custom' ? (
                  <InputNumber
                    aria-label={'Share for ' + u.name}
                    min={0}
                    max={100}
                    precision={0}
                    value={weights[u.id] ?? 0}
                    onChange={(v) => setWeights({ ...weights, [u.id]: v })}
                    suffix="%"
                    style={{ width: 96 }}
                  />
                ) : (
                  <Tag color="cyan">{Number((100 / selected.length).toFixed(2))}%</Tag>
                )}
                {valid && <b>{numbers[index]} now</b>}
              </Space>
            )}
          </div>
        );
      })}
      {mode === 'custom' && (
        <div style={line}>
          <b style={{ color: valid ? '#087965' : '#bc3c36' }}>Total {sum}% / 100%</b>
          <Button disabled={!selected.length} onClick={setEqual}>
            Balance equally
          </Button>
        </div>
      )}
      {!valid && <p>Choose employees and give each a positive share totalling 100%.</p>}
      <div style={panel}>
        <div style={line}>
          <b>1 · Distribute existing leads</b>
          <Tag color="blue">{count} unassigned</Tag>
        </div>
        <p>
          Includes all open leads without a current or legacy owner, oldest first. Excludes won,
          lost, converted and not interested leads. List filters do not apply.
        </p>
        <Button block disabled={busy || !valid || !count} onClick={apply}>
          Distribute {count} leads now
        </Button>
      </div>
      <div style={panel}>
        <div style={line}>
          <b>2 · Automatically assign new leads</b>
          <Switch aria-label="Automatic assignment" checked={enabled} onChange={setEnabled} />
        </div>
        <p>
          Applies to new unassigned leads from Google Sheets, Meta, imports and admin entry.
          Explicit owners and employees’ own entries are preserved.
        </p>
        <Button
          block
          type="primary"
          disabled={busy || (enabled && !valid)}
          onClick={() =>
            save('settings', {
              enabled,
              mode,
              shares: valid ? shares : [],
              revision: rule?.revision || '',
            })
          }
        >
          {enabled ? 'Save automatic split' : 'Save with automation off'}
        </Button>
      </div>
    </>
  );
}

function Cleanup({ data, save, busy }) {
  const { items, archived } = data;
  const [tab, setTab] = useState('groups'),
    [page, setPage] = useState(1);
  const [chosen, choose] = useState({}),
    [keep, setKeep] = useState({});
  const selected = items.filter((g) => chosen[g.token] && !g.blocked);
  const choices = selected.map((g) => ({ token: g.token, keep: keep[g.token] || g.rows[0].id }));
  const count = selected.reduce((n, g) => n + g.rows.length - 1, 0);
  const safe = items.filter((g) => !g.blocked && !g.review).slice(0, 2000);
  const sliced = (list) => list.slice((page - 1) * 12, page * 12);
  const restore = (id) =>
    Modal.confirm({
      title: id === 'all' ? 'Restore all archived copies?' : 'Restore this copy?',
      content:
        'Restored leads return with their original owner and history. They can appear as duplicates again.',
      okText: 'Restore',
      onOk: () => save('restore', { id }),
    });
  function confirm() {
    Modal.confirm({
      title: 'Remove ' + count + (count === 1 ? ' extra copy?' : ' extra copies?'),
      okText: 'Archive copies',
      okButtonProps: { danger: true },
      content: (
        <>
          <p>
            Keep one lead per selected group. The other copies and their notes move to the archive.
            They are not merged into the retained lead.
          </p>
          <div style={{ maxHeight: 220, overflowY: 'auto' }}>
            {selected.map((g, i) => (
              <p key={g.token}>
                Keep {g.rows.find((r) => r.id === choices[i].keep)?.name} · remove{' '}
                {g.rows.length - 1}
              </p>
            ))}
          </div>
        </>
      ),
      onOk: () => save('cleanup', { choices }),
    });
  }
  return (
    <>
      <Tabs
        activeKey={tab}
        onChange={(v) => {
          setTab(v);
          setPage(1);
        }}
        items={[
          { key: 'groups', label: 'Groups (' + items.length + ')' },
          { key: 'trash', label: 'Archive (' + archived.length + ')' },
        ]}
      />
      {tab === 'groups' ? (
        <>
          <p>
            Matches use phone or email across the CRM, including Not Interested. Choose which lead
            to keep. Won leads, clients and records with files are protected.
          </p>
          <div
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 4,
              background: 'white',
              padding: '10px 0',
            }}
          >
            <Space wrap>
              <Button
                onClick={() => choose(Object.fromEntries(safe.map((g) => [g.token, true])))}
                disabled={!safe.length}
              >
                Select all clear matches ({safe.length})
              </Button>
              <Button type="text" onClick={() => choose({})}>
                Clear
              </Button>
            </Space>
            <Button
              block
              danger
              type="primary"
              style={{ marginTop: 10 }}
              disabled={busy || !count || choices.length > 2000}
              onClick={confirm}
            >
              Remove {count} duplicate {count === 1 ? 'copy' : 'copies'}
            </Button>
          </div>
          {items.length > 2000 && <p>Process up to 2,000 groups at a time.</p>}
          {!items.length && <Alert type="success" message="No duplicate groups found." />}
          {sliced(items).map((g) => (
            <div key={g.token} style={panel}>
              <div style={line}>
                <Checkbox
                  disabled={Boolean(g.blocked)}
                  checked={!!chosen[g.token]}
                  onChange={(e) => choose({ ...chosen, [g.token]: e.target.checked })}
                >
                  <b>
                    {g.rows.length} leads · {g.match || 'linked contacts'}
                  </b>
                </Checkbox>
                {g.review && <Tag color="orange">Review individually</Tag>}
              </div>
              {g.blocked ? (
                <Alert type="warning" message={g.blocked + '. Resolve this group manually.'} />
              ) : (
                g.review && (
                  <p>
                    Names or contact details differ. Confirm this is the same person before
                    selecting.
                  </p>
                )
              )}
              {g.rows.map((r) => (
                <div key={r.id} style={{ borderTop: '1px solid #e3eaee', padding: '12px 0' }}>
                  <Radio
                    checked={(keep[g.token] || g.rows[0].id) === r.id}
                    disabled={!!g.blocked || g.rows.some((x) => x.locked && x.id !== r.id)}
                    onChange={() => setKeep({ ...keep, [g.token]: r.id })}
                  >
                    Keep <strong>{r.name}</strong>
                  </Radio>
                  {r.locked && <Tag color="green">Protected</Tag>}
                  <div>
                    {r.phone} {r.email}
                  </div>
                  <small>
                    {stageLabel(r.stage)} · {r.owner || 'Unassigned'} · {r.notes} notes · {r.tasks}{' '}
                    follow-ups ·{' '}
                    {r.created ? new Date(r.created).toLocaleDateString('en-IN') : 'Older record'} ·
                    #{r.id.slice(-6)}
                  </small>
                </div>
              ))}
            </div>
          ))}
        </>
      ) : (
        <>
          <Button
            disabled={!archived.length || busy}
            onClick={() => restore('all')}
            style={{ marginBottom: 12 }}
          >
            Restore all copies
          </Button>
          {sliced(archived).map((r) => (
            <div key={r._id} style={{ ...panel, ...line }}>
              <div>
                <b>{r.leadName}</b>
                <div>
                  {r.phone} {r.email}
                </div>
                <small>{new Date(r.archivedAt).toLocaleString('en-IN')}</small>
              </div>
              <Button disabled={busy} onClick={() => restore(r._id)}>
                Restore
              </Button>
            </div>
          ))}
        </>
      )}
      <Pagination
        simple
        current={page}
        onChange={setPage}
        pageSize={12}
        showSizeChanger={false}
        total={tab === 'groups' ? items.length : archived.length}
      />
    </>
  );
}
function AdminPanel({ section, refresh }) {
  const [data, setData] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [version, bump] = useState(0);
  async function load(preserve = false) {
    setError('');
    try {
      setData((await crmApi.get(url + section)).data);
      if (preserve !== true) bump((v) => v + 1);
    } catch (e) {
      setError(errorText(e));
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function save(action, payload) {
    if (busy) return;
    setBusy(true);
    try {
      const { data: r } = await crmApi.post(url + action, payload);
      const note =
        action === 'settings'
          ? 'Automatic assignment settings saved'
          : action === 'distribute'
            ? r.assigned + (r.assigned === 1 ? ' lead assigned' : ' leads assigned')
            : action === 'cleanup'
              ? r.archived + (r.archived === 1 ? ' copy archived' : ' copies archived')
              : r.restored + (r.restored === 1 ? ' copy restored' : ' copies restored');
      if (r.skipped) message.warning(note + '. ' + r.skipped + ' changed records skipped.');
      else message.success(note);
      await load(action === 'distribute');
      if (action !== 'settings') await refresh();
    } catch (e) {
      setError(errorText(e));
      message.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const Panel = section === 'settings' ? Distribution : Cleanup;
  return (
    <Spin spinning={busy || (!data && !error)}>
      {error && (
        <Alert type="error" message={error} action={<Button onClick={load}>Refresh</Button>} />
      )}
      {data && <Panel key={version} {...{ data, save, busy }} />}
    </Spin>
  );
}
export default function LeadAdmin({ refresh }) {
  const [section, open] = useState('');
  return (
    <>
      <Button icon={<TeamOutlined />} onClick={() => open('settings')}>
        Distribute leads
      </Button>
      <Button icon={<CopyOutlined />} onClick={() => open('duplicates')}>
        Clean duplicates
      </Button>
      <Drawer
        title={section === 'settings' ? 'Lead distribution' : 'Duplicate cleanup'}
        width={610}
        open={!!section}
        onClose={() => open('')}
        destroyOnClose
      >
        {section && <AdminPanel key={section} section={section} refresh={refresh} />}
      </Drawer>
    </>
  );
}
