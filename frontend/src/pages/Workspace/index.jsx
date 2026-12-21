import React, { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  Button,
  Select,
  Input,
  InputNumber,
  Tag,
  Form,
  DatePicker,
  Modal,
  Calendar,
  Space,
  Alert,
  Spin,
  Empty,
  Checkbox,
  Segmented,
  message,
} from 'antd';
import { crmApi } from '@/utils/crmApi';
import { useRole } from '@/utils/roleAccess';
import { locationOf } from '../Lead/qualification.mjs';
import { stageLabel } from '../Lead/leadStatus.mjs';
import { pending, money, person, total, paid } from './helpers.mjs';
import dayjs from 'dayjs';
import Insights from './Insights';
import Billing from './Billing';

const names = {
  '/': 'Dashboard',
  '/tasks': 'Follow-ups & tasks',
  '/clients': 'Clients',
  '/projects': 'Projects',
  '/documents': 'Documents',
  '/billing': 'Quotations & payments',
  '/reports': 'Reports',
};
const steps = [
  'Initial consultation',
  'Site assessment',
  'Project report',
  'Financial assistance',
  'Licences and approvals',
  'Setup coordination',
  'Final handover',
];
const options = (list) => list.map((value) => ({ value, label: value }));
const date = (d) => dayjs(d).format('DD MMM YYYY, h:mm A');
function pick(rows) {
  return rows.map((r) => ({ value: r._id, label: r.leadName + (r.phone ? ' · ' + r.phone : '') }));
}
export default function Workspace() {
  const { pathname: path } = useLocation(),
    [params] = useSearchParams(),
    { isAdmin, user } = useRole();
  const [db, setDb] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(''),
    [row, setRow] = useState({}),
    [form] = Form.useForm();
  const [focus, setFocus] = useState(params.get('lead') || undefined);
  const [tab, setTab] = useState('Pending'),
    [day, setDay] = useState(dayjs()),
    [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null),
    [template, setTemplate] = useState('Follow-up'),
    [body, setBody] = useState('');
  const [now, setNow] = useState(Date.now());
  const lead = Form.useWatch('lead', form);
  async function load() {
    try {
      const [l, w, a] = await Promise.all(
        ['lead', 'lead/work', 'lead/work/access'].map((x) => crmApi.get(x))
      );
      setDb({ ...w.data, ...a.data, leads: l.data.data });
      setError('');
      window.refreshNotifications?.();
    } catch (e) {
      setError(e.response?.data?.message || 'Unable to load CRM data. Check the server and retry.');
    }
  }
  useEffect(() => {
    load();
    const timer = setInterval(() => {
      setNow(Date.now());
      if (!document.hidden) load();
    }, 60000);
    return () => clearInterval(timer);
  }, []);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview]
  );
  useEffect(() => {
    if (db && path === '/tasks' && params.get('lead'))
      open('Schedule task', { lead: params.get('lead'), priority: 'Warm', kind: 'Call' });
  }, [!!db]);
  if (!db)
    return error ? (
      <Alert type="error" message={error} action={<Button onClick={load}>Retry</Button>} />
    ) : (
      <Spin />
    );
  const { leads, clients, projects, files, bills, employees, duty } = db;
  const records = [...leads, ...db.related.filter((r) => !leads.some((l) => l._id === r._id))];
  const get = (id) => records.find((r) => r._id === id) || {};
  const clientsOnly = records.filter((r) => clients.some((c) => c._id === r._id));
  const won = leads.filter((r) => r.status === 'won' && !r.converted);
  const chosen = get(focus);
  const filtered = (arr) => arr.filter((x) => !focus || x.lead === focus);
  const tasks = leads
    .flatMap((l) => (l.followUps || []).filter((f) => f.date).map((f) => ({ ...f, lead: l._id })))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const due = filtered(tasks).filter((f) => f.status !== 'done');
  const list =
    tab === 'Completed'
      ? filtered(tasks).filter((f) => f.status === 'done')
      : due.filter(
          (f) =>
            tab === 'Pending' ||
            (tab === 'Overdue'
              ? Date.parse(f.date) < now
              : dayjs(f.date).isSame(tab === 'Today' ? dayjs() : day, 'day'))
        );
  function open(title, data = {}) {
    setRow(data);
    setFile(null);
    setModal(title);
    form.resetFields();
    form.setFieldsValue(data);
  }
  async function save(route, values) {
    if (busy) return;
    setBusy(true);
    try {
      await crmApi.post('lead/work/' + route, values);
      message.success('Saved');
      setModal('');
      await load();
    } catch (e) {
      message.error(e.response?.data?.message || 'Unable to save. Check your entries and retry.');
    } finally {
      setBusy(false);
    }
  }
  function submit(values) {
    if (modal === 'Schedule task')
      return save('task/' + values.lead, { ...values, date: values.date.toISOString() });
    if (modal === 'Client') return save('client/' + values.lead, values);
    if (modal === 'Project') return save('project', { ...values, id: row._id });
    if (modal === 'Upload document') {
      if (!file || file.size > 5242880)
        return message.warning('Choose a PDF, JPEG or PNG up to 5 MB.');
      const data = new FormData();
      data.append('file', file);
      data.append('category', values.category);
      data.append('project', values.project || '');
      return save('file/' + values.lead, data);
    }
  }
  async function fetchFile(f, view) {
    try {
      const res = await crmApi.get('lead/work/file/' + f._id, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      if (view) return setPreview({ url, ...f });
      const a = document.createElement('a');
      a.href = url;
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      message.error('Could not load the file.');
    }
  }
  const projectEdit = isAdmin || !!row._id;
  const addTask = () => open('Schedule task', { lead: focus, priority: 'Warm', kind: 'Call' });
  const lookup =
    path === '/tasks' ? leads : path === '/billing' || path === '/projects' ? clientsOnly : records;
  const templates = {
    'Follow-up': 'Can we schedule a call to discuss the next steps for your CBG project?',
    Acknowledgement:
      'Thank you for your CBG enquiry. What plant capacity and project location are you considering?',
    Proposal: 'Please review our proposal and let us know a convenient time to discuss it.',
    'Payment reminder': 'Please confirm the payment status of your outstanding invoice.',
    Documents: 'Please share the pending documents for your project.',
  };
  const draft =
    'Hello ' +
    (chosen.leadName || '') +
    ',\n\n' +
    templates[template] +
    '\n\n' +
    user.name +
    ' | Compliance Mate';
  const phone = String(chosen.phone || '').replace(/\D/g, '');
  const pdfList = filtered(files);
  return (
    <>
      <div className="cm-line cm-between">
        <h1>{names[path]}</h1>
        <Space wrap>
          <Button onClick={load}>Refresh</Button>
          {path === '/tasks' && (
            <Button type="primary" onClick={addTask}>
              + Schedule task
            </Button>
          )}
          {path === '/clients' && (
            <Button
              type="primary"
              disabled={!won.length}
              onClick={() =>
                open('Client', { lead: won.find((r) => r._id === focus) ? focus : won[0]?._id })
              }
            >
              Convert won lead ({won.length})
            </Button>
          )}
          {path === '/projects' && isAdmin && (
            <Button
              type="primary"
              disabled={!clients.length}
              onClick={() =>
                open('Project', {
                  lead: focus,
                  state: 'Active',
                  steps: steps.map((title) => ({ title, done: false })),
                })
              }
            >
              + New project
            </Button>
          )}
          {path === '/documents' && (
            <Button type="primary" onClick={() => open('Upload document', { lead: focus })}>
              + Upload file
            </Button>
          )}
        </Space>
      </div>
      {error && <Alert type="error" message={error} />}
      {['/', '/reports'].includes(path) ? (
        <Insights {...{ db, tasks, isAdmin, user, path }} />
      ) : (
        <>
          <div className="cm-line">
            <Select
              style={{ width: 350 }}
              showSearch
              allowClear
              optionFilterProp="label"
              options={pick(lookup)}
              placeholder="Filter by name or phone"
              value={focus}
              onChange={(v) => {
                setBody('');
                setFocus(v);
              }}
            />
            {focus && (
              <>
                <Link to={'/documents?lead=' + focus}>Documents</Link>
                {leads.some((l) => l._id === focus) && (
                  <>
                    <Link to={'/lead?openLead=' + focus}>Edit lead</Link>
                    <Link to={'/tasks?lead=' + focus}>Schedule</Link>
                  </>
                )}
              </>
            )}
          </div>
          {path === '/tasks' && (
            <>
              <div className="cm-pills">
                {['Pending', 'Today', 'Overdue', 'Calendar', 'Completed'].map((t) => (
                  <Button
                    key={t}
                    type={tab === t ? 'primary' : 'default'}
                    onClick={() => setTab(t)}
                  >
                    {t}
                  </Button>
                ))}
              </div>
              <div className="cm-grid" style={tab === 'Calendar' ? {} : { display: 'block' }}>
                {tab === 'Calendar' && (
                  <div className="cm-card">
                    <Calendar
                      fullscreen={false}
                      value={day}
                      onSelect={setDay}
                      fullCellRender={(d, info) => {
                        if (info.type !== 'date') return info.originNode;
                        const count = due.filter((f) => dayjs(f.date).isSame(d, 'day')).length;
                        return (
                          <div
                            style={{
                              background: d.isSame(day, 'day') ? '#d5f6ee' : '',
                              borderRadius: 6,
                            }}
                          >
                            {d.date()}
                            <div style={{ height: 16, color: '#07705e', fontSize: 11 }}>
                              {count || ''}
                            </div>
                          </div>
                        );
                      }}
                    />
                  </div>
                )}
                <div className="cm-card">
                  {tab === 'Calendar' && <h2>{day.format('D MMMM YYYY')}</h2>}
                  {!list.length && <Empty description="No tasks in this view" />}
                  {list.map((t) => (
                    <div
                      key={t._id}
                      className="cm-line cm-between"
                      style={{ padding: '10px 0', borderBottom: '1px solid #ecf0f5' }}
                    >
                      <div>
                        <b>{get(t.lead).leadName}</b> · {t.kind || 'Follow-up'} ·{' '}
                        {t.priority || get(t.lead).priority || 'Normal'}
                        <div>{t.message}</div>
                        <span className="cm-muted">
                          {date(t.date)} · {get(t.lead).assignedTo || 'Unassigned'}
                        </span>
                      </div>
                      <Space wrap>
                        {t.status !== 'done' && Date.parse(t.date) < now && (
                          <Tag color="red">Overdue</Tag>
                        )}
                        <Link to={'/clients?lead=' + t.lead}>Contact</Link>
                        {t.status !== 'done' && (
                          <Button
                            disabled={busy}
                            onClick={() => save('task/' + t.lead, { task: t._id })}
                          >
                            Mark done
                          </Button>
                        )}
                      </Space>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
          {path === '/clients' && (
            <>
              {focus && chosen._id && (
                <div className="cm-card" style={{ marginBottom: 16 }}>
                  <h2>{chosen.leadName}</h2>
                  <p>
                    {chosen.phone} · {chosen.email} · {locationOf(chosen)}
                  </p>
                  <div className="cm-line">
                    <Select
                      value={template}
                      options={options(Object.keys(templates))}
                      onChange={(v) => {
                        setTemplate(v);
                        setBody('');
                      }}
                    />
                  </div>
                  <Input.TextArea
                    rows={5}
                    value={body || draft}
                    onChange={(e) => setBody(e.target.value)}
                  />
                  <div className="cm-line" style={{ marginTop: 12 }}>
                    {phone && (
                      <Button
                        target="_blank"
                        rel="noreferrer"
                        href={
                          'https://wa.me/' +
                          (phone.length === 10 ? '91' : '') +
                          phone +
                          '?text=' +
                          encodeURIComponent(body || draft)
                        }
                      >
                        Open WhatsApp
                      </Button>
                    )}
                    {chosen.email && (
                      <Button
                        href={
                          'mailto:' +
                          chosen.email +
                          '?subject=' +
                          encodeURIComponent(template + ' | Compliance Mate') +
                          '&body=' +
                          encodeURIComponent(body || draft)
                        }
                      >
                        Open email
                      </Button>
                    )}
                    <span className="cm-muted">
                      Review the draft and attach files before sending. Contact only with consent.
                    </span>
                  </div>
                  {chosen.updates?.map((u) => (
                    <p key={u._id}>
                      {date(u.date)} · {u.message}
                    </p>
                  ))}
                </div>
              )}
              <div className="cm-grid">
                {clients
                  .filter((c) => !focus || c._id === focus)
                  .map((c) => (
                    <div className="cm-card" key={c._id}>
                      <h2>{get(c._id).leadName}</h2>
                      <p>
                        {c.organization} · {get(c._id).phone}
                      </p>
                      <p>{c.services}</p>
                      <Space wrap>
                        <Button onClick={() => setFocus(c._id)}>Contact</Button>
                        {leads.some((l) => l._id === c._id) && (
                          <Button onClick={() => open('Client', { ...c, lead: c._id })}>
                            Edit
                          </Button>
                        )}
                        <Link to={'/projects?lead=' + c._id}>
                          Projects ({projects.filter((p) => p.lead === c._id).length})
                        </Link>
                        <Link to={'/documents?lead=' + c._id}>Files</Link>
                        {(isAdmin || duty === 'Accounts') && (
                          <Link to={'/billing?lead=' + c._id}>Billing</Link>
                        )}
                      </Space>
                    </div>
                  ))}
              </div>
              {!clients.length && !focus && (
                <Empty description="Convert a won lead to create a client." />
              )}
            </>
          )}
          {path === '/projects' && (
            <>
              {!filtered(projects).length && (
                <Empty description="No projects yet. Convert a won lead to a client first." />
              )}
              <div className="cm-grid">
                {filtered(projects).map((p) => (
                  <div key={p._id} className="cm-card">
                    <Tag>{p.state}</Tag>
                    <h2>{p.name}</h2>
                    <p>
                      {get(p.lead).leadName} · {locationOf(get(p.lead))} ·{' '}
                      {get(p.lead).capacityTpd || '—'} TPD
                    </p>
                    <p>
                      {money(p.value)} · Due {p.due}
                    </p>
                    <p>
                      Manager · {employees.find((e) => e._id === p.manager)?.name || 'Unassigned'}
                    </p>
                    <progress
                      style={{ width: '100%', accentColor: '#087965' }}
                      max={p.steps.length}
                      value={p.steps.filter((s) => s.done).length}
                    />
                    <b>
                      {Math.round((100 * p.steps.filter((s) => s.done).length) / p.steps.length)}%
                      complete
                    </b>
                    {p.steps.map((s) => (
                      <p key={s._id}>
                        {s.done ? '✓' : '○'} {s.title} {s.owner} {s.approval}{' '}
                        {!s.done && s.due && dayjs(s.due).endOf('day').valueOf() < now && (
                          <Tag color="red">Delayed</Tag>
                        )}
                      </p>
                    ))}
                    <Space>
                      {(isAdmin || p.manager === String(user._id || user.id)) && (
                        <Button onClick={() => open('Project', p)}>Update project</Button>
                      )}
                      <Link to={'/documents?lead=' + p.lead}>Files</Link>
                    </Space>
                  </div>
                ))}
              </div>
            </>
          )}
          {path === '/documents' && (
            <>
              {!pdfList.length && <Empty description="No files uploaded" />}
              <div className="cm-grid">
                {pdfList.map((f) => (
                  <div key={f._id} className="cm-card">
                    <Tag>{f.category}</Tag>
                    <h2>{f.name}</h2>
                    <p>
                      {get(f.lead).leadName} · {projects.find((p) => p._id === f.project)?.name}
                    </p>
                    <Space wrap>
                      <Button onClick={() => fetchFile(f, true)}>Preview</Button>
                      <Button onClick={() => fetchFile(f, false)}>Download</Button>
                      {isAdmin ? (
                        <Select
                          value={f.state}
                          options={options(['Received', 'Approved', 'Rejected'])}
                          onChange={(state) => save('review/' + f._id, { state })}
                        />
                      ) : (
                        f.state
                      )}
                    </Space>
                  </div>
                ))}
              </div>
            </>
          )}
          {path === '/billing' &&
            (isAdmin || duty === 'Accounts' ? (
              <Billing {...{ clients, clientsOnly, get, focus, load }} bills={filtered(bills)} />
            ) : (
              <Alert message="Billing access required" />
            ))}
        </>
      )}
      <Modal
        title={preview?.name}
        open={!!preview}
        width={840}
        onCancel={() => setPreview(null)}
        footer={null}
      >
        {preview &&
          (preview.type === 'application/pdf' ? (
            <iframe title="File preview" src={preview.url} width="100%" height="500" />
          ) : (
            <img style={{ maxWidth: '100%' }} src={preview.url} />
          ))}
      </Modal>
      <Modal
        title={modal}
        open={!!modal}
        width={720}
        confirmLoading={busy}
        okText="Save"
        onOk={() => form.submit()}
        onCancel={() => setModal('')}
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={submit} preserve={false}>
          <Form.Item
            label={modal === 'Client' ? 'Won lead' : 'Lead / client'}
            name="lead"
            rules={[{ required: true }]}
          >
            <Select
              disabled={!!row._id}
              showSearch
              optionFilterProp="label"
              onChange={() => form.setFieldValue('project', undefined)}
              options={pick(
                modal === 'Client' && !row._id
                  ? won
                  : modal === 'Project'
                    ? clientsOnly
                    : modal === 'Schedule task'
                      ? leads
                      : records
              )}
            />
          </Form.Item>
          {modal === 'Schedule task' && (
            <>
              <p>Assigned to {get(lead).assignedTo || 'the lead owner once assigned'}</p>
              <Form.Item label="Task" name="kind">
                <Select
                  options={options([
                    'Call',
                    'Meeting',
                    'Site visit',
                    'Email',
                    'Payment reminder',
                    'Other',
                  ])}
                />
              </Form.Item>
              <Form.Item label="Priority" name="priority">
                <Select options={options(['Hot', 'Warm', 'Cold'])} />
              </Form.Item>
              <Form.Item label="Due" name="date" rules={[{ required: true }]}>
                <DatePicker showTime format="DD MMM YYYY HH:mm" />
              </Form.Item>
              <Form.Item
                label="Description"
                name="message"
                rules={[{ required: true, whitespace: true }]}
              >
                <Input.TextArea maxLength={500} />
              </Form.Item>
            </>
          )}
          {modal === 'Client' &&
            Object.entries({
              organization: 'Organisation',
              address: 'Billing address',
              gstin: 'GSTIN',
              services: 'Services purchased',
            }).map(([name, label]) => (
              <Form.Item name={name} label={label} key={name}>
                <Input />
              </Form.Item>
            ))}
          {modal === 'Upload document' && (
            <>
              <Form.Item label="Project" name="project">
                <Select
                  allowClear
                  options={projects
                    .filter((p) => p.lead === lead)
                    .map((p) => ({ value: p._id, label: p.name }))}
                />
              </Form.Item>
              <Form.Item label="Category" name="category" rules={[{ required: true }]}>
                <Select
                  options={options([
                    'Project report',
                    'Feasibility report',
                    'Land',
                    'Feedstock',
                    'Financial',
                    'Licences',
                    'Certifications',
                    'Quotations',
                    'Invoices',
                    'Agreements',
                    'Other',
                  ])}
                />
              </Form.Item>
              <input
                aria-label="Document"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(e) => setFile(e.target.files[0])}
              />
              <p>PDF, JPEG or PNG · 5 MB maximum</p>
            </>
          )}
          {modal === 'Project' && projectEdit && (
            <>
              <Form.Item name="name" label="Project name" rules={[{ required: true }]}>
                <Input disabled={!isAdmin} />
              </Form.Item>
              <Form.Item name="manager" label="Project manager">
                <Select
                  disabled={!isAdmin}
                  allowClear
                  options={employees.map((e) => ({ label: person(e), value: e._id }))}
                />
              </Form.Item>
              <div className="cm-grid">
                {['start', 'due'].map((k) => (
                  <Form.Item
                    key={k}
                    name={k}
                    label={k === 'start' ? 'Start' : 'Expected completion'}
                    rules={[{ required: true }]}
                  >
                    <Input type="date" disabled={!isAdmin} />
                  </Form.Item>
                ))}
                <Form.Item name="value" label="Value (₹)" rules={[{ required: true }]}>
                  <InputNumber min={0} disabled={!isAdmin} />
                </Form.Item>
                <Form.Item name="state" label="Status">
                  <Select options={options(['Active', 'On hold', 'Completed'])} />
                </Form.Item>
              </div>
              <Form.List name="steps">
                {(fields, { add, move, remove }) => (
                  <>
                    {fields.map(({ name, key }) => (
                      <div className="cm-card" key={key}>
                        <Form.Item name={[name, 'title']} rules={[{ required: true }]}>
                          <Input disabled={!isAdmin} placeholder="Milestone" />
                        </Form.Item>
                        <Space wrap>
                          <Form.Item name={[name, 'done']} valuePropName="checked">
                            <Checkbox>Done</Checkbox>
                          </Form.Item>
                          <Form.Item name={[name, 'due']}>
                            <Input type="date" />
                          </Form.Item>
                          <Form.Item name={[name, 'owner']}>
                            <Input placeholder="Responsible person" />
                          </Form.Item>
                          <Form.Item name={[name, 'approval']}>
                            <Select
                              placeholder="Client approval"
                              style={{ width: 150 }}
                              options={options(['Pending', 'Approved', 'Revisions'])}
                            />
                          </Form.Item>
                          {isAdmin && (
                            <>
                              <Button disabled={!name} onClick={() => move(name, name - 1)}>
                                Move up
                              </Button>
                              <Button disabled={fields.length === 1} onClick={() => remove(name)}>
                                Remove
                              </Button>
                            </>
                          )}
                        </Space>
                      </div>
                    ))}
                    {isAdmin && <Button onClick={() => add({ title: '' })}>+ Milestone</Button>}
                  </>
                )}
              </Form.List>
            </>
          )}
        </Form>
      </Modal>
    </>
  );
}
