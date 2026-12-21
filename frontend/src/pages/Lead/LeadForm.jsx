import React, { useState, useEffect } from 'react';
import { statuses } from './leadStatus.mjs';
import { fields, savedFields, qualificationChanges } from './qualification.mjs';
import {
  Row,
  Col,
  InputNumber,
  Form,
  Input,
  DatePicker,
  Select,
  Button,
  message,
  Space,
  Card,
} from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import { crmApi, accountApi } from '@/utils/crmApi';
import { useRole } from '@/utils/roleAccess';
import dayjs from 'dayjs';
import { EMPLOYEES } from '@/config/employees';
import { SERVICE_TYPES } from '@/config/serviceTypes';

const API_URL = import.meta.env.VITE_FILE_BASE_URL;
const { Option } = Select;

const LeadForm = ({ initialValues, onSuccess, isEdit = false }) => {
  const { user, isAdmin } = useRole();
  const [employees, setEmployees] = useState([]);
  useEffect(() => {
    if (isAdmin)
      accountApi
        .get('employees')
        .then((res) => setEmployees(res.data.data))
        .catch(() => message.error('Failed to load employee accounts'));
  }, [isAdmin]);
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [followUps, setFollowUps] = useState([{ date: null, message: '', status: 'pending' }]);
  const [updates, setUpdates] = useState([{ message: '' }]);
  const selectedServiceType = Form.useWatch('serviceType', form);
  const feedstocks = Form.useWatch('feedstocks', form);
  const selectedStatus = Form.useWatch('status', form);
  const followUpRequired = !isEdit && selectedStatus !== 'not_interested';

  // Load initial data properly
  useEffect(() => {
    if (initialValues) {
      form.setFieldsValue({
        ...savedFields(initialValues),
        leadName: initialValues.leadName,
        assignedUser:
          initialValues.assignedUser ||
          (initialValues.assignedTo ? `legacy:${initialValues.assignedTo}` : undefined),
        serviceType: initialValues.serviceType,
        otherServiceType: initialValues.otherServiceType,
        phone: initialValues.phone,
        email: initialValues.email,
        projectValue: initialValues.projectValue,
        lostReason: initialValues.lostReason,
        status: initialValues.status,
      });

      if (initialValues.followUps && initialValues.followUps.length > 0) {
        const formattedFollowUps = initialValues.followUps.map((fu) => ({
          _id: fu._id,
          kind: fu.kind,
          priority: fu.priority,
          date: fu.date ? dayjs(fu.date) : null,
          message: fu.message || '',
          status: fu.status || 'pending',
        }));
        setFollowUps(formattedFollowUps);
      }
      if (initialValues.updates && initialValues.updates.length > 0) {
        const formattedUpdates = initialValues.updates.map((u) => ({
          message: u.message || '',
          date: u.date,
        }));
        setUpdates(formattedUpdates);
      }
    }
  }, [initialValues, form]);

  const addFollowUp = () => {
    setFollowUps([...followUps, { date: null, message: '', status: 'pending' }]);
  };

  const removeFollowUp = (index) => {
    if (followUps.length === 1) return;
    setFollowUps(followUps.filter((_, i) => i !== index));
  };

  const addUpdate = () => {
    setUpdates([...updates, { message: '' }]);
  };

  const removeUpdate = (index) => {
    if (updates.length === 1) return;
    setUpdates(updates.filter((_, i) => i !== index));
  };

  const onFinish = async (values) => {
    if (
      !isEdit &&
      values.status !== 'not_interested' &&
      followUps.some((fu) => !fu.date || !dayjs(fu.date).isValid() || !fu.message?.trim())
    ) {
      message.error('Please enter a follow-up date and time and a message for each follow-up.');
      return;
    }
    setLoading(true);
    try {
      const basic = { ...values };
      fields.forEach(({ name }) => delete basic[name]);
      const payload = {
        ...basic,
        originalUpdate: initialValues?.updatedAt,
        ...qualificationChanges(values, initialValues),
        followUps: followUps
          .map((fu) => ({
            _id: fu._id,
            kind: fu.kind,
            priority: fu.priority,
            date: fu.date ? dayjs(fu.date).toISOString() : null,
            message: fu.message?.trim() || '',
            status: fu.status || 'pending',
          }))
          .filter((fu) => fu.date),
        updates: updates
          .map((u) => ({
            message: u.message?.trim() || '',
            date: u.date || new Date().toISOString(), // preserve existing date, only stamp new ones with "now"
          }))
          .filter((u) => u.message),
      };

      if (isAdmin) {
        const selected = values.assignedUser;
        payload.assignedUser = selected && !selected.startsWith('legacy:') ? selected : null;
        payload.assignedTo = selected?.startsWith('legacy:') ? selected.slice(7) : '';
      } else {
        delete payload.assignedUser;
        delete payload.assignedTo;
      }
      if (isEdit && initialValues?._id) {
        await crmApi.put(`lead/${initialValues._id}`, payload);
        message.success('Lead updated successfully');
      } else {
        await crmApi.post(`lead`, payload);
        message.success('Lead created successfully');
      }

      if (onSuccess) onSuccess();
    } catch (error) {
      console.error('Update Error:', error.response?.data || error);
      message.error(error.response?.data?.message || 'Failed to update lead');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Form
      form={form}
      layout="vertical"
      onFinish={onFinish}
      initialValues={{ status: 'new', serviceType: 'Biogas' }}
    >
      {/* Basic Fields */}
      <Form.Item name="leadName" label="Lead Name" rules={[{ required: true }]}>
        <Input />
      </Form.Item>

      {isAdmin ? (
        <Form.Item name="assignedUser" label="Assigned To">
          <Select placeholder="Select employee account" allowClear>
            {employees
              .filter(
                (employee) => employee.enabled || employee._id === initialValues?.assignedUser
              )
              .map((employee) => (
                <Option key={employee._id} value={employee._id}>
                  {employee.name} {employee.surname || ''} — {employee.email}
                  {!employee.enabled ? ' (Inactive)' : ''}
                </Option>
              ))}
            {!initialValues?.assignedUser && initialValues?.assignedTo && (
              <Option value={`legacy:${initialValues.assignedTo}`}>
                {initialValues.assignedTo} (Legacy — not linked)
              </Option>
            )}
          </Select>
        </Form.Item>
      ) : (
        <Form.Item label="Assigned To">
          <Input value={[user?.name, user?.surname].filter(Boolean).join(' ')} disabled />
        </Form.Item>
      )}
      <Form.Item name="serviceType" label="Service Type">
        <Select placeholder="Select service type" allowClear>
          {SERVICE_TYPES.map((type) => (
            <Option key={type} value={type}>
              {type}
            </Option>
          ))}
        </Select>
      </Form.Item>

      {selectedServiceType === 'Other' && (
        <Form.Item
          name="otherServiceType"
          label="Please specify service type"
          rules={[{ required: true, message: 'Please enter the service type' }]}
        >
          <Input placeholder="Enter service type" />
        </Form.Item>
      )}

      <Form.Item name="phone" label="Phone">
        <Input />
      </Form.Item>

      <Form.Item name="email" label="Email">
        <Input type="email" />
      </Form.Item>

      {initialValues?.message && (
        <Form.Item label="Original Enquiry">
          <Input.TextArea value={initialValues.message} rows={3} disabled />
        </Form.Item>
      )}
      {initialValues?.submittedAt && (
        <Form.Item label="Lead Received">
          <Input value={dayjs(initialValues.submittedAt).format('DD/MM/YYYY hh:mm A')} disabled />
        </Form.Item>
      )}

      <Form.Item name="status" label="Status">
        <Select disabled={initialValues?.converted} options={statuses} />
      </Form.Item>
      {selectedStatus === 'lost' && (
        <Form.Item
          name="lostReason"
          label="Reason lost"
          rules={[{ required: true, whitespace: true }]}
        >
          <Input.TextArea maxLength={500} />
        </Form.Item>
      )}
      <Form.Item name="projectValue" label="Potential project value (₹)">
        <InputNumber
          style={{ width: '100%' }}
          min={0}
          precision={2}
          placeholder="Amount in rupees"
        />
      </Form.Item>

      <Card title="CBG qualification" size="small" style={{ marginBottom: 16 }}>
        <Row gutter={16}>
          {fields.map(({ name, label, choices, multiple }) => {
            if (name === 'otherFeedstock' && !feedstocks?.includes('Other')) return null;
            return (
              <Col key={name} xs={24} sm={multiple ? 24 : 12}>
                <Form.Item
                  name={name}
                  label={label}
                  rules={
                    name === 'capacityTpd'
                      ? [
                          {
                            type: 'number',
                            min: 0.001,
                            message: 'Enter a positive capacity in TPD',
                          },
                        ]
                      : []
                  }
                >
                  {name === 'capacityTpd' ? (
                    <InputNumber
                      min={0.001}
                      precision={3}
                      placeholder="e.g. 3 or 15"
                      style={{ width: '100%' }}
                    />
                  ) : choices.length ? (
                    <Select
                      allowClear
                      mode={multiple ? 'multiple' : undefined}
                      placeholder="Select"
                      options={choices.map((value) => ({ value, label: value }))}
                    />
                  ) : (
                    <Input maxLength={160} allowClear />
                  )}
                </Form.Item>
                {name === 'capacityTpd' && (
                  <Space wrap size={4} style={{ marginBottom: 16 }}>
                    {[1, 2, 3, 5, 10, 15].map((size) => (
                      <Button
                        key={size}
                        size="small"
                        onClick={() => form.setFieldValue(name, size)}
                      >
                        {size}
                      </Button>
                    ))}
                  </Space>
                )}
              </Col>
            );
          })}
        </Row>
      </Card>

      {/* Follow-ups Section */}
      <Card title="Follow-ups" style={{ marginBottom: 16 }}>
        {followUps.map((fu, index) => (
          <div
            key={index}
            style={{ marginBottom: 16, padding: 12, border: '1px solid #f0f0f0', borderRadius: 8 }}
          >
            <Space direction="vertical" style={{ width: '100%' }}>
              {fu.status === 'done' && <b>Completed</b>}
              {followUpRequired && (
                <span>
                  <span style={{ color: '#ff4d4f' }}>* </span>Follow-up Date &amp; Time
                </span>
              )}
              <DatePicker
                aria-label="Follow-up Date and Time"
                aria-required={followUpRequired}
                showTime={{ format: 'hh:mm A' }}
                format="DD/MM/YYYY hh:mm A"
                style={{ width: '100%' }}
                placeholder="Follow-up Date & Time"
                value={fu.date}
                onChange={(date) => {
                  const newFollowUps = [...followUps];
                  newFollowUps[index].date = date;
                  setFollowUps(newFollowUps);
                }}
              />
              {followUpRequired && (
                <span>
                  <span style={{ color: '#ff4d4f' }}>* </span>Follow-up Message
                </span>
              )}
              <Input.TextArea
                aria-label="Follow-up Message"
                aria-required={followUpRequired}
                rows={2}
                placeholder="Follow-up Message"
                value={fu.message}
                onChange={(e) => {
                  const newFollowUps = [...followUps];
                  newFollowUps[index].message = e.target.value;
                  setFollowUps(newFollowUps);
                }}
              />
              <Button
                danger
                icon={<DeleteOutlined />}
                onClick={() => removeFollowUp(index)}
                disabled={followUps.length === 1}
              >
                Remove
              </Button>
            </Space>
          </div>
        ))}

        <Button type="dashed" onClick={addFollowUp} block icon={<PlusOutlined />}>
          + Add Another Follow-up
        </Button>
      </Card>

      <Card title="Client Updates" style={{ marginBottom: 16 }}>
        {updates.map((u, index) => (
          <div
            key={index}
            style={{ marginBottom: 16, padding: 12, border: '1px solid #f0f0f0', borderRadius: 8 }}
          >
            <Space direction="vertical" style={{ width: '100%' }}>
              <Input.TextArea
                rows={2}
                placeholder="What happened when you connected with the client?"
                value={u.message}
                onChange={(e) => {
                  const newUpdates = [...updates];
                  newUpdates[index].message = e.target.value;
                  setUpdates(newUpdates);
                }}
              />
              <Button
                danger
                icon={<DeleteOutlined />}
                onClick={() => removeUpdate(index)}
                disabled={updates.length === 1}
              >
                Remove
              </Button>
            </Space>
          </div>
        ))}

        <Button type="dashed" onClick={addUpdate} block icon={<PlusOutlined />}>
          + Add Another Update
        </Button>
      </Card>

      <Form.Item>
        <Button type="primary" htmlType="submit" loading={loading} block>
          {isEdit ? 'Update Lead' : 'Create Lead'}
        </Button>
      </Form.Item>
    </Form>
  );
};

export default LeadForm;
