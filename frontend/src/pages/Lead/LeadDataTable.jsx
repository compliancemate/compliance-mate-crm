import LeadAdmin from './LeadAdmin';
import React, { useEffect, useState, forwardRef, useImperativeHandle } from 'react';
import {
  Modal,
  Checkbox,
  Input,
  Pagination,
  Dropdown,
  Spin,
  Empty,
  Tag,
  Button,
  Space,
  Popconfirm,
  Select,
  message,
} from 'antd';
import { crmApi, accountApi } from '@/utils/crmApi';
import { useRole } from '@/utils/roleAccess';
import { useSearchParams } from 'react-router-dom';

import { locationOf } from './qualification.mjs';
import Pipeline from './Pipeline';
import { statuses, stageLabel, filterLeadsByStatus } from './leadStatus.mjs';

import {
  TeamOutlined,
  ClockCircleOutlined,
  FireOutlined,
  CalendarOutlined,
  MoreOutlined,
  SearchOutlined,
  FilterOutlined,
  EditOutlined,
  DownloadOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import dayjs from 'dayjs';
import { pending } from '../Workspace/helpers.mjs';

const LeadDataTable = forwardRef(({ onEdit, onViewDetails, notInterestedOnly = false }, ref) => {
  const { isAdmin } = useRole();
  const [manager, setManager] = useState(false);
  useEffect(() => {
    if (!isAdmin)
      crmApi
        .get('lead/work/access')
        .then(({ data }) => {
          if (data.duty === 'Sales manager') {
            setManager(true);
            setEmployees(data.employees.map((e) => ({ ...e, enabled: true })));
          }
        })
        .catch(() => {});
  }, [isAdmin]);
  const [employees, setEmployees] = useState([]),
    [selectedKeys, setSelectedKeys] = useState([]),
    [employeeId, setEmployeeId] = useState(null),
    [assigning, setAssigning] = useState(false);
  useEffect(() => {
    if (isAdmin)
      accountApi
        .get('employees')
        .then((res) => setEmployees(res.data.data))
        .catch(() => message.error('Failed to load employee accounts'));
  }, [isAdmin]);
  const assignSelected = async () => {
    if (!selectedKeys.length || !employeeId) return message.warning('Select leads and an employee');
    setAssigning(true);
    try {
      await crmApi.post('lead/assign', { leadIds: selectedKeys, employeeId });
      message.success('Leads assigned successfully');
      setSelectedKeys([]);
      await fetchLeads();
    } catch (e) {
      message.error(e.response?.data?.message || 'Assignment failed');
    } finally {
      setAssigning(false);
    }
  };
  const [params, setParams] = useSearchParams();
  const board = params.get('board') === '1';
  const setBoard = (on) => setParams(on ? { board: '1' } : {});
  const [query, setQuery] = useState(params.get('search') || '');
  const [segment, setSegment] = useState('All leads');
  const [advanced, setAdvanced] = useState(false);
  const [sort, setSort] = useState('Newest');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);
  const [exporting, setExporting] = useState(false);
  const [duplicateIds, setDuplicateIds] = useState(new Set());
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [activeFilters, setActiveFilters] = useState({});
  const [leads, setLeads] = useState([]);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 10 });
  const [loading, setLoading] = useState(true);
  const [searchParams] = useSearchParams();
  useEffect(() => setQuery(searchParams.get('search') || ''), [searchParams]);

  const [review, setReview] = useState(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    setSelectedKeys([]);
    setReview(null);
    setPagination((previous) => ({ ...previous, current: 1 }));
  }, [query, notInterestedOnly, duplicatesOnly, board, segment, activeFilters, sort]);

  const deleteSelected = async () => {
    if (!review?.length || deleting) return;
    setDeleting(true);
    try {
      const { data } = await crmApi.post('lead/bulk-delete', {
        leadIds: review.map((row) => row._id),
      });
      const count = data.deletedCount;
      if (count === review.length)
        message.success(`Deleted ${count} ${count === 1 ? 'lead' : 'leads'}.`);
      else
        message.warning(
          `Deleted ${count} of ${review.length} selected leads. Review the refreshed list.`
        );
      setPagination((previous) => ({ ...previous, current: 1 }));
    } catch (error) {
      message.error(
        error.response?.data?.message ||
          'Could not confirm deletion. Check the lead list before retrying.'
      );
    } finally {
      setReview(null);
      setSelectedKeys([]);
      await fetchLeads();
      setDeleting(false);
    }
  };

  const fetchLeads = async () => {
    setLoading(true);
    try {
      const response = await crmApi.get(`lead`);
      setSelectedKeys([]);
      setDuplicateIds(new Set(response.data.duplicateIds || []));
      setLeads(response.data.data || []);
      window.refreshNotifications?.();
    } catch (error) {
      console.error('Error fetching leads:', error);
      message.error('Failed to load leads');
    } finally {
      setLoading(false);
    }
  };

  useImperativeHandle(ref, () => ({
    refresh: fetchLeads,
  }));

  useEffect(() => {
    fetchLeads();
  }, []);

  const handleDelete = async (id) => {
    try {
      await crmApi.delete(`lead/${id}`);
      message.success('Lead deleted successfully');
      fetchLeads();
    } catch (error) {
      console.error('Delete error:', error);
      message.error('Failed to delete lead');
    }
  };

  const pageLeads = filterLeadsByStatus(leads, notInterestedOnly);

  const groups = {
    'All leads': () => true,
    'Due today': (row) => pending(row).some((f) => dayjs(f.date).isSame(dayjs(now), 'day')),
    'Hot leads': (row) => row.priority === 'Hot',
    Overdue: (row) => pending(row).some((f) => Date.parse(f.date) < now),
  };
  const options = (key) =>
    [
      ...new Set(
        pageLeads
          .flatMap((x) => (key === 'location' ? [x.city, x.district, x.projectState] : [x[key]]))
          .filter(Boolean)
      ),
    ]
      .sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }))
      .map((value) => ({ label: key === 'status' ? stageLabel(value) : value, value }));
  const term = query.trim().toLowerCase();
  const matchingRows = pageLeads.filter(
    (row) =>
      groups[segment](row) &&
      (!duplicatesOnly || duplicateIds.has(row._id)) &&
      (!term ||
        [row.leadName, row.phone, row.email, row.assignedTo, locationOf(row)].some((v) =>
          String(v || '')
            .toLowerCase()
            .includes(term)
        ) ||
        (/^[+0-9 ()-]+$/.test(term) &&
          term.replace(/\D/g, '') &&
          String(row.phone || '')
            .replace(/\D/g, '')
            .includes(term.replace(/\D/g, '')))) &&
      Object.entries(activeFilters).every(
        ([key, value]) =>
          !value ||
          (key === 'location'
            ? [row.city, row.district, row.projectState].includes(value)
            : row[key] === value)
      )
  );
  if (sort === 'Name') matchingRows.sort((a, b) => a.leadName.localeCompare(b.leadName));
  if (sort === 'Capacity') matchingRows.sort((a, b) => (b.capacityTpd || 0) - (a.capacityTpd || 0));
  if (sort === 'Next follow-up')
    matchingRows.sort(
      (a, b) =>
        (Date.parse(pending(a)[0]?.date) || Infinity) -
        (Date.parse(pending(b)[0]?.date) || Infinity)
    );
  const size = pagination.pageSize,
    current = Math.max(1, Math.min(pagination.current, Math.ceil(matchingRows.length / size)));
  const page = matchingRows.slice((current - 1) * size, current * size);
  const startReview = () => {
    const ids = new Set(selectedKeys);
    const rows = matchingRows.filter((row) => ids.has(row._id));
    if (rows.length !== ids.size) {
      setSelectedKeys([]);
      return message.warning('The list changed. Select the leads again.');
    }
    setReview(rows);
  };

  const chosen = new Set(selectedKeys);
  const exportRows = chosen.size ? matchingRows.filter((row) => chosen.has(row._id)) : matchingRows;
  const exportExcel = async () => {
    setExporting(true);
    try {
      const result = await crmApi.post(
        'lead/export',
        { leadIds: exportRows.map((row) => row._id) },
        { responseType: 'blob' }
      );
      const url = URL.createObjectURL(result.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'Compliance-Mate-Leads.xlsx';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      message.error('Export failed. Refresh your leads and try again.');
    } finally {
      setExporting(false);
    }
  };
  if (board && !notInterestedOnly)
    return (
      <>
        <Button onClick={() => setBoard(false)}>Back to list</Button>
        <Pipeline rows={matchingRows} refresh={fetchLeads} view={onViewDetails} edit={onEdit} />
      </>
    );
  const icons = [TeamOutlined, CalendarOutlined, FireOutlined, ClockCircleOutlined];
  const checked = page.filter((row) => chosen.has(row._id)).length;
  function select(rows, add) {
    const next = new Set(chosen);
    rows.forEach((row) => (add ? next.add(row._id) : next.delete(row._id)));
    setSelectedKeys([...next]);
  }
  function reset() {
    setQuery('');
    setActiveFilters({});
    setSegment('All leads');
    setDuplicatesOnly(false);
    setSort('Newest');
    setParams({});
  }
  return (
    <>
      <div className="cm-stats">
        {Object.entries(groups).map(([title, match], i) => {
          const Icon = icons[i];
          return (
            <button
              key={title}
              className={'cm-stat ' + (segment === title ? 'active' : '')}
              onClick={() => setSegment(title === segment ? 'All leads' : title)}
            >
              <i>
                <Icon />
              </i>
              <div>
                <small>{title}</small>
                <strong>{pageLeads.filter(match).length}</strong>
              </div>
            </button>
          );
        })}
      </div>
      <div className="cm-card" style={{ padding: 0 }}>
        {isAdmin && (
          <div className="cm-line" style={{ padding: '14px 14px 0', margin: 0 }}>
            <LeadAdmin refresh={fetchLeads} />
          </div>
        )}
        <div className="cm-line" style={{ padding: 14, margin: 0 }}>
          <Input
            prefix={<SearchOutlined />}
            placeholder="Search name, phone, email or location"
            allowClear
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: '1 1 245px', minWidth: 0 }}
          />
          <Button icon={<FilterOutlined />} onClick={() => setAdvanced(!advanced)}>
            Filters {Object.values(activeFilters).filter(Boolean).length || ''}
          </Button>
          <Button
            type={duplicatesOnly ? 'primary' : 'default'}
            onClick={() => setDuplicatesOnly(!duplicatesOnly)}
          >
            Duplicates ({pageLeads.filter((row) => duplicateIds.has(row._id)).length})
          </Button>
          {!notInterestedOnly && <Button onClick={() => setBoard(true)}>Sales pipeline</Button>}
          {isAdmin && (
            <Button
              icon={<DownloadOutlined />}
              loading={exporting}
              disabled={!exportRows.length || exportRows.length > 10000}
              onClick={exportExcel}
            >
              Excel ({exportRows.length})
            </Button>
          )}
          {isAdmin && duplicatesOnly && (
            <span className="cm-muted">
              Use Clean duplicates to keep one contact in each group.
            </span>
          )}
          {(term ||
            duplicatesOnly ||
            segment !== 'All leads' ||
            Object.values(activeFilters).some(Boolean)) && (
            <Button type="link" onClick={reset}>
              Reset
            </Button>
          )}
        </div>
        {advanced && (
          <div className="cm-line" style={{ padding: '0 14px' }}>
            {Object.entries({
              status: 'Stage',
              assignedTo: 'Owner',
              priority: 'Priority',
              location: 'Location',
              serviceType: 'Service',
              capacityTpd: 'TPD',
            }).map(([key, label]) => (
              <Select
                key={key}
                placeholder={label}
                allowClear
                showSearch
                optionFilterProp="label"
                value={activeFilters[key]}
                style={{ flex: '1 1 130px', minWidth: 0 }}
                options={options(key)}
                onChange={(v) => setActiveFilters({ ...activeFilters, [key]: v })}
              />
            ))}
            <Select
              aria-label="Sort leads"
              style={{ width: 155 }}
              value={sort}
              onChange={setSort}
              options={['Newest', 'Name', 'Capacity', 'Next follow-up'].map((value) => ({ value }))}
            />
          </div>
        )}
        {(isAdmin || manager) && (
          <div className="cm-line" style={{ padding: '0 14px' }}>
            <Checkbox
              aria-label="Select page"
              checked={!!page.length && checked === page.length}
              indeterminate={checked > 0 && checked < page.length}
              onChange={(e) => select(page, e.target.checked)}
            >
              Select page
            </Checkbox>
            <span className="cm-muted">{chosen.size} selected</span>
            {chosen.size > 0 && (
              <>
                <Button size="small" onClick={() => select(matchingRows, true)}>
                  Select all {matchingRows.length}
                </Button>
                <Select
                  style={{ width: 175 }}
                  value={employeeId}
                  placeholder="Assign to"
                  onChange={setEmployeeId}
                  options={employees
                    .filter((e) => e.enabled)
                    .map((e) => ({
                      value: e._id,
                      label: [e.name, e.surname].filter(Boolean).join(' '),
                    }))}
                />
                <Button
                  onClick={assignSelected}
                  loading={assigning}
                  disabled={!employeeId || chosen.size > 500}
                >
                  Assign
                </Button>
                {isAdmin && (
                  <Button
                    danger
                    onClick={startReview}
                    disabled={duplicatesOnly || chosen.size > 500 || assigning || deleting}
                  >
                    Delete selected
                  </Button>
                )}
                <Button onClick={() => setSelectedKeys([])}>Clear</Button>
                {chosen.size > 500 && <span>Assign or delete up to 500 at a time.</span>}
              </>
            )}
          </div>
        )}
        {isAdmin && review && (
          <Modal
            open
            title={`Delete ${review.length} selected ${review.length === 1 ? 'lead' : 'leads'}?`}
            okText="Delete permanently"
            okButtonProps={{ danger: true }}
            confirmLoading={deleting}
            onOk={deleteSelected}
            onCancel={() => !deleting && setReview(null)}
            cancelButtonProps={{ disabled: deleting }}
            maskClosable={false}
            closable={!deleting}
          >
            <p>
              This permanently deletes the leads listed below, including their notes and follow-ups.
              This cannot be undone.
            </p>
            <ol style={{ maxHeight: '35vh', overflowY: 'auto', overflowWrap: 'anywhere' }}>
              {review.map((row) => (
                <li key={row._id}>
                  {row.leadName || 'Unnamed lead'} — {row.phone || row.email || row._id}
                </li>
              ))}
            </ol>
          </Modal>
        )}
        <div className="cm-row cm-label">
          {[
            'Lead & contact',
            'Project',
            'Stage / priority',
            'Assigned to',
            'Next follow-up',
            'Actions',
          ].map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        <Spin spinning={loading}>
          {!page.length && !loading && (
            <Empty style={{ padding: 24 }} description="No matching leads" />
          )}
          {page.map((row) => {
            const next = pending(row)[0],
              phone = String(row.phone || '').replace(/^p:/i, '');
            return (
              <article className="cm-row" key={row._id}>
                <div className="cm-stack">
                  {(isAdmin || manager) && (
                    <Checkbox
                      aria-label={'Select ' + row.leadName}
                      checked={chosen.has(row._id)}
                      onChange={(e) => select([row], e.target.checked)}
                    />
                  )}
                  <div>
                    <button className="cm-text" onClick={() => onViewDetails(row)}>
                      {row.leadName}
                    </button>
                    {duplicateIds.has(row._id) && <Tag color="orange">Duplicate</Tag>}
                    <div>
                      <a href={'tel:' + phone}>{phone}</a>
                    </div>
                    <div className="cm-muted">{row.email}</div>
                  </div>
                </div>
                <div>
                  <b>
                    {row.capacityTpd ? row.capacityTpd + ' TPD · ' : ''}
                    {row.otherServiceType || row.serviceType || '—'}
                  </b>
                  <div className="cm-muted">{locationOf(row)}</div>
                </div>
                <div>
                  <Tag color={statuses.find((x) => x.value === row.status)?.color}>
                    {stageLabel(row.status)}
                  </Tag>
                  <div className="cm-muted">{row.priority && row.priority + ' priority'}</div>
                </div>
                <div>{row.assignedTo || 'Unassigned'}</div>
                <div>
                  {next ? (
                    <>
                      <b style={{ color: Date.parse(next.date) < now ? '#b8384a' : '#087965' }}>
                        {dayjs(next.date).format('D MMM, h:mm A')}
                      </b>
                      <div className="cm-muted">{next.message?.slice(0, 48)}</div>
                    </>
                  ) : (
                    <Link to={'/tasks?lead=' + row._id}>+ Schedule</Link>
                  )}
                </div>
                <Space size={4}>
                  <Button
                    aria-label={'Edit ' + row.leadName}
                    icon={<EditOutlined />}
                    onClick={() => onEdit(row)}
                  />
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: [
                        { key: 'view', label: 'View details', onClick: () => onViewDetails(row) },
                        {
                          key: 'task',
                          label: <Link to={'/tasks?lead=' + row._id}>Add follow-up</Link>,
                        },
                        {
                          key: 'contact',
                          label: <Link to={'/clients?lead=' + row._id}>Contact & files</Link>,
                        },
                        ...(isAdmin
                          ? [
                              {
                                key: 'delete',
                                danger: true,
                                label: 'Delete',
                                onClick: () => setReview([row]),
                              },
                            ]
                          : []),
                      ],
                    }}
                  >
                    <Button aria-label={'Options for ' + row.leadName} icon={<MoreOutlined />} />
                  </Dropdown>
                </Space>
              </article>
            );
          })}
        </Spin>
        <div className="cm-line cm-between" style={{ padding: 14, margin: 0 }}>
          <span className="cm-muted">{matchingRows.length} leads</span>
          <Pagination
            responsive
            current={current}
            pageSize={size}
            total={matchingRows.length}
            showSizeChanger
            onChange={(current, pageSize) => setPagination({ current, pageSize })}
          />
        </div>
      </div>
    </>
  );
});
export default LeadDataTable;
