import React, { useState, useRef, useEffect } from 'react';
import { Button, Modal, Descriptions, Tag, Space, Typography } from 'antd';
import { stageLabel } from './leadStatus.mjs';
import { fields, displayValue } from './qualification.mjs';
import LeadDataTable from './LeadDataTable';
import LeadForm from './LeadForm';
import dayjs from 'dayjs';
import LeadImport from '@/components/LeadImport/LeadImport';
import { pending } from '../Workspace/helpers.mjs';
import { Link, useSearchParams } from 'react-router-dom';
import { crmApi, accountApi } from '@/utils/crmApi';
import { useRole } from '@/utils/roleAccess';

const { Text } = Typography;

const Lead = ({ notInterestedOnly = false }) => {
  const { isAdmin } = useRole();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [editingLead, setEditingLead] = useState(null);
  const [viewingLead, setViewingLead] = useState(null);
  const tableRef = useRef(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const API_URL = import.meta.env.VITE_FILE_BASE_URL;

  useEffect(() => {
    const openLeadId = searchParams.get('openLead');
    if (openLeadId) {
      crmApi
        .get(`lead/${openLeadId}`)
        .then((res) => {
          setEditingLead(res.data.data);
          setIsModalOpen(true);
          searchParams.delete('openLead');
          setSearchParams(searchParams, { replace: true });
        })
        .catch(() => {
          searchParams.delete('openLead');
          setSearchParams(searchParams, { replace: true });
        });
    }
  }, [searchParams]);

  const showModal = () => {
    setEditingLead(null);
    setIsModalOpen(true);
  };

  const handleEdit = (lead) => {
    setEditingLead(lead);
    setIsModalOpen(true);
  };

  const handleViewDetails = (lead) => {
    setViewingLead(lead);
    setIsDetailModalOpen(true);
  };

  const handleCancel = () => {
    setIsModalOpen(false);
    setEditingLead(null);
  };

  const handleDetailCancel = () => {
    setIsDetailModalOpen(false);
    setViewingLead(null);
  };

  const handleSuccess = () => {
    setIsModalOpen(false);
    setEditingLead(null);
    tableRef.current?.refresh();
  };

  return (
    <>
      <div
        className="cm-title"
        style={{
          marginBottom: '20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <h1>
          {notInterestedOnly
            ? 'Not interested'
            : searchParams.has('board')
              ? 'Sales pipeline'
              : 'Leads'}
        </h1>
        {!notInterestedOnly && (
          <Space wrap>
            {isAdmin && <LeadImport onSuccess={() => tableRef.current?.refresh()} />}
            <Button type="primary" onClick={showModal}>
              + Add New Lead
            </Button>
          </Space>
        )}
      </div>

      <LeadDataTable
        ref={tableRef}
        notInterestedOnly={notInterestedOnly}
        onEdit={handleEdit}
        onViewDetails={handleViewDetails}
      />

      {/* Add / Edit Modal */}
      <Modal
        title={editingLead ? 'Edit Lead' : 'Add New Lead'}
        open={isModalOpen}
        onCancel={handleCancel}
        footer={null}
        width={600}
        destroyOnClose
      >
        <LeadForm initialValues={editingLead} isEdit={!!editingLead} onSuccess={handleSuccess} />
      </Modal>

      {/* View Details Modal */}
      <Modal
        title="Lead Details"
        open={isDetailModalOpen}
        onCancel={handleDetailCancel}
        footer={null}
        width={700}
      >
        {viewingLead && (
          <Descriptions column={{ xs: 1, sm: 2 }} bordered style={{ overflowWrap: 'anywhere' }}>
            <Descriptions.Item label="Lead Name" span={2}>
              <strong>{viewingLead.leadName}</strong>
            </Descriptions.Item>

            {fields
              .filter((field) => displayValue(viewingLead[field.name]))
              .map(({ name, label }) => (
                <Descriptions.Item key={name} label={label} span={2}>
                  {displayValue(viewingLead[name])}
                </Descriptions.Item>
              ))}
            <Descriptions.Item label="Assigned To">
              {viewingLead.assignedTo || '-'}
            </Descriptions.Item>

            <Descriptions.Item label="Service Type">
              {viewingLead.serviceType === 'Other'
                ? viewingLead.otherServiceType || 'Other'
                : viewingLead.serviceType || '-'}
            </Descriptions.Item>

            <Descriptions.Item label="Phone">{viewingLead.phone || '-'}</Descriptions.Item>

            <Descriptions.Item label="Email">{viewingLead.email || '-'}</Descriptions.Item>

            <Descriptions.Item label="Lead Received">
              {viewingLead.submittedAt
                ? dayjs(viewingLead.submittedAt).format('DD/MM/YYYY hh:mm A')
                : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Original Enquiry" span={2}>
              {viewingLead.message || '-'}
            </Descriptions.Item>

            <Descriptions.Item label="Status">
              <Tag>{stageLabel(viewingLead.status)}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Project value">
              {viewingLead.projectValue != null
                ? '₹' + viewingLead.projectValue.toLocaleString('en-IN')
                : '—'}
            </Descriptions.Item>
            {viewingLead.lostReason && (
              <Descriptions.Item label="Reason lost" span={2}>
                {viewingLead.lostReason}
              </Descriptions.Item>
            )}
            {!!viewingLead.stageHistory?.length && (
              <Descriptions.Item label="Stage history" span={2}>
                {viewingLead.stageHistory
                  .slice()
                  .reverse()
                  .map((item, index) => (
                    <div key={item._id || index}>
                      {dayjs(item.at).format('DD MMM YYYY, HH:mm')} · {item.by} ·{' '}
                      {item.from && stageLabel(item.from) + ' → '}
                      {stageLabel(item.to)} {item.reason}
                    </div>
                  ))}
              </Descriptions.Item>
            )}

            <Descriptions.Item label="Next follow-up" span={2}>
              {pending(viewingLead)[0]
                ? dayjs(pending(viewingLead)[0].date).format('DD MMM YYYY, h:mm A') +
                  ' · ' +
                  pending(viewingLead)[0].message
                : 'None scheduled'}
            </Descriptions.Item>
            <Descriptions.Item label="Quick actions" span={2}>
              <Space wrap>
                <Link to={'/tasks?lead=' + viewingLead._id}>Schedule task</Link>
                <Link to={'/clients?lead=' + viewingLead._id}>
                  {viewingLead.status === 'won' && !viewingLead.converted
                    ? 'Convert to client'
                    : 'WhatsApp / email'}
                </Link>
                <Link to={'/documents?lead=' + viewingLead._id}>Documents</Link>
                <Button
                  onClick={() => {
                    handleDetailCancel();
                    handleEdit(viewingLead);
                  }}
                >
                  Edit
                </Button>
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label="Latest Update" span={2}>
              {(() => {
                if (!viewingLead.updates || viewingLead.updates.length === 0)
                  return 'No updates added';
                const sorted = [...viewingLead.updates].sort(
                  (a, b) => new Date(b.date) - new Date(a.date)
                );
                const latest = sorted[0];
                return (
                  <>
                    {latest.message}
                    <br />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {dayjs(latest.date).format('DD/MM/YYYY hh:mm A')}
                    </Text>
                  </>
                );
              })()}
            </Descriptions.Item>
          </Descriptions>
        )}
      </Modal>
    </>
  );
};

export default Lead;
