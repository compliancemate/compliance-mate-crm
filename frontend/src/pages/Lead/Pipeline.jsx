import React, { useState } from 'react';
import { Button, Card, Select, Tag, Space, Modal, Input, message } from 'antd';
import { stages } from './leadStatus.mjs';
import { locationOf } from './qualification.mjs';
import { crmApi } from '@/utils/crmApi';

const money = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export default function Pipeline({ rows, refresh, view, edit }) {
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState(null);
  const [reason, setReason] = useState('');
  const won = rows.filter((row) => row.status === 'won').length;
  const closed = won + rows.filter((row) => row.status === 'lost').length;

  async function move(row, status, lostReason) {
    if (!row || saving || row.status === status) return;
    if (status === 'lost' && !lostReason) {
      setReason('');
      setPending(row);
      return;
    }
    setSaving(true);
    try {
      await crmApi.put('lead/' + row._id, { status, lostReason, previousStage: row.status });
      setPending(null);
      await refresh();
      message.success('Stage updated');
    } catch (error) {
      message.error(error.response?.data?.message || 'Could not update stage');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <p>
        {rows.length} leads · {won} won · Win rate among closed leads{' '}
        {closed ? Math.round((won * 100) / closed) + '%' : '—'}
      </p>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,285px),1fr))',
          gap: 12,
          maxWidth: '100%',
          paddingBottom: 16,
        }}
      >
        {stages.map((stage) => {
          const list = rows.filter((row) => (row.status || 'new') === stage.value);
          const total = list.reduce((sum, row) => sum + (row.projectValue || 0), 0);
          return (
            <section
              key={stage.value}
              aria-label={stage.label}
              style={{
                flex: '0 0 254px',
                background: '#f2f5fa',
                borderRadius: 12,
                padding: 12,
                minHeight: 110,
                minWidth: 0,
                maxHeight: 480,
                overflowY: 'auto',
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain');
                move(
                  rows.find((row) => row._id === id),
                  stage.value
                );
              }}
            >
              <Tag color={stage.color}>
                {stage.label} · {list.length}
              </Tag>
              <p>
                {list.some((row) => row.projectValue != null)
                  ? money.format(total)
                  : 'No value entered'}
              </p>
              {list.map((row) => (
                <div
                  key={row._id}
                  draggable={!saving && !row.converted}
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', row._id)}
                >
                  <Card
                    size="small"
                    style={{ marginBottom: 10, cursor: 'grab', overflowWrap: 'anywhere' }}
                  >
                    <strong>{row.leadName}</strong>
                    <div>
                      {[row.priority, row.capacityTpd && row.capacityTpd + ' TPD', locationOf(row)]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    <div>{row.assignedTo || 'Unassigned'}</div>
                    {row.projectValue != null && <div>{money.format(row.projectValue)}</div>}
                    {row.lostReason && <div>{row.lostReason}</div>}
                    <Select
                      style={{ width: '100%', margin: '10px 0' }}
                      aria-label={'Stage for ' + row.leadName}
                      value={stage.value}
                      options={stages}
                      disabled={saving || row.converted}
                      onChange={(next) => move(row, next)}
                    />
                    <Space>
                      <Button size="small" onClick={() => view(row)}>
                        Details
                      </Button>
                      <Button size="small" onClick={() => edit(row)}>
                        Edit
                      </Button>
                    </Space>
                  </Card>
                </div>
              ))}
            </section>
          );
        })}
      </div>
      <Modal
        open={!!pending}
        title={'Mark ' + pending?.leadName + ' as lost?'}
        okText="Mark lost"
        okButtonProps={{ disabled: !reason.trim() }}
        confirmLoading={saving}
        onCancel={() => !saving && setPending(null)}
        onOk={() => move(pending, 'lost', reason.trim())}
      >
        <Input.TextArea
          rows={3}
          maxLength={500}
          placeholder="Reason for losing this lead"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Modal>
    </>
  );
}
