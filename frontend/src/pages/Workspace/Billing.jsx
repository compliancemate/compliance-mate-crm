import { createPortal } from 'react-dom';
import React, { useState } from 'react';
import { Button, Input, InputNumber, Select, Form, Modal, Space, Tag, Empty, message } from 'antd';
import { crmApi } from '@/utils/crmApi';
import { money, paid, total } from './helpers.mjs';
import dayjs from 'dayjs';
export default function Billing({ clients, clientsOnly, get, focus, load, bills }) {
  const [form] = Form.useForm(),
    [item, setItem] = useState(null),
    [busy, setBusy] = useState(false),
    [print, setPrint] = useState(null);
  const values = Form.useWatch([], form) || {};
  const client = clients.find((c) => c._id === print?.lead);
  const update = async (id, body) => {
    setBusy(true);
    try {
      await crmApi.post('lead/work/bill' + (id ? '/' + id : ''), body);
      setItem(null);
      await load();
      message.success('Saved');
    } catch (e) {
      message.error(e.response?.data?.message || 'Could not save');
    } finally {
      setBusy(false);
    }
  };
  function start(row) {
    form.resetFields();
    setItem(row);
    form.setFieldsValue(row._id ? {} : { lead: focus, seller: 'Compliance Mate', discount: 0 });
  }
  const printable = print && (
    <article className="cm-invoice">
      <h1>
        {print.invoice ? 'Invoice' : 'Quotation'} {print.invoice || print.number}
      </h1>
      <p>
        {dayjs(print.invoicedAt || print.createdAt).format('DD MMM YYYY')} · Due {print.due}
      </p>
      <h3>{print.seller}</h3>
      <p>
        {print.address} {print.gstin}
      </p>
      <h3>Bill to · {client?.organization || get(print.lead).leadName}</h3>
      <p>
        {client?.address} {client?.gstin}
      </p>
      <p>Place of supply · {print.place}</p>
      <hr />
      <p>
        {print.description} · {print.sac}
      </p>
      <p>
        Price {money(print.price)} · Discount {money(print.discount)}
      </p>
      <p>
        Taxable value {money(print.price - print.discount)} · GST {print.gst}%{' '}
        {money(total(print) - print.price + print.discount)}
      </p>
      <h2>Total {money(total(print))}</h2>
      {print.invoice && (
        <p>
          Payments {money(paid(print))} · Balance {money(total(print) - paid(print))}
        </p>
      )}
    </article>
  );
  return (
    <>
      {print && createPortal(<div id="cm-print">{printable}</div>, document.body)}
      <div className="cm-line">
        <Button type="primary" disabled={!clientsOnly.length} onClick={() => start({})}>
          + Quotation
        </Button>
        <b>Received {money(bills.reduce((n, q) => n + paid(q), 0))}</b> · Outstanding{' '}
        {money(bills.filter((q) => q.invoice).reduce((n, q) => n + total(q) - paid(q), 0))}
      </div>
      {!bills.length && <Empty description="Convert a won lead before preparing a quotation." />}
      <div className="cm-grid">
        {bills.map((q) => {
          const balance = total(q) - paid(q),
            contact = get(q.lead);
          return (
            <div key={q._id} className="cm-card">
              <Tag color={q.invoice ? 'green' : 'blue'}>
                {q.invoice && balance <= 0 ? 'Paid' : q.status}
              </Tag>
              <h2>
                {contact.leadName} · {money(total(q))}
              </h2>
              <p>
                {q.invoice || q.number} · {q.description}
              </p>
              <p>
                Due {q.due}{' '}
                {q.invoice && balance > 0 && dayjs(q.due).endOf('day').isBefore(dayjs()) && (
                  <Tag color="red">Overdue</Tag>
                )}
              </p>
              {q.invoice && <p>Outstanding {money(balance)}</p>}
              {q.payments.map((p) => (
                <p key={p._id}>
                  {dayjs(p.date).format('D MMM YY')} · {p.reference} · {money(p.amount)}
                </p>
              ))}
              <Space wrap>
                <Button onClick={() => setPrint(q)}>Print / PDF</Button>
                {(
                  {
                    Draft: ['Sent', 'Accepted', 'Declined'],
                    Sent: ['Accepted', 'Declined'],
                    Accepted: ['Invoiced'],
                  }[q.status] || []
                ).map((status) => (
                  <Button
                    key={status}
                    disabled={busy}
                    onClick={() =>
                      Modal.confirm({
                        title:
                          status === 'Invoiced' ? 'Create invoice?' : 'Mark as ' + status + '?',
                        onOk: () => update(q._id, { status }),
                      })
                    }
                  >
                    {status === 'Invoiced' ? 'Create invoice' : status}
                  </Button>
                ))}
                {q.invoice && balance > 0 && (
                  <>
                    <Button onClick={() => start(q)}>Record payment</Button>
                    {contact.email && (
                      <Button
                        href={
                          'mailto:' +
                          contact.email +
                          '?subject=' +
                          encodeURIComponent('Reminder ' + q.invoice) +
                          '&body=' +
                          encodeURIComponent(
                            'Hello ' +
                              contact.leadName +
                              ', please confirm payment of ' +
                              money(balance) +
                              ' due ' +
                              q.due +
                              '.'
                          )
                        }
                      >
                        Email reminder
                      </Button>
                    )}
                  </>
                )}
              </Space>
            </div>
          );
        })}
      </div>
      <Modal
        open={!!item}
        title={item?._id ? 'Record payment' : 'New quotation'}
        onCancel={() => setItem(null)}
        onOk={() => form.submit()}
        confirmLoading={busy}
        destroyOnClose
      >
        <Form
          layout="vertical"
          form={form}
          preserve={false}
          onFinish={(v) => update(item._id, item._id ? { ...v, status: 'Payment' } : v)}
        >
          {item?._id ? (
            <>
              <Form.Item name="amount" label="Amount received (₹)" rules={[{ required: true }]}>
                <InputNumber min={0.01} precision={2} max={total(item) - paid(item)} />
              </Form.Item>
              <Form.Item
                name="reference"
                label="Transaction reference"
                rules={[{ required: true }]}
              >
                <Input />
              </Form.Item>
            </>
          ) : (
            <>
              <Form.Item name="lead" label="Client" rules={[{ required: true }]}>
                <Select options={clientsOnly.map((r) => ({ value: r._id, label: r.leadName }))} />
              </Form.Item>
              {Object.entries({
                seller: 'Seller',
                address: 'Seller address',
                gstin: 'Seller GSTIN',
                place: 'Place of supply',
                sac: 'SAC / HSN',
                description: 'Service description',
                due: 'Due date',
              }).map(([name, label]) => (
                <Form.Item
                  key={name}
                  name={name}
                  label={label}
                  rules={[{ required: ['seller', 'description', 'due'].includes(name) }]}
                >
                  <Input type={name === 'due' ? 'date' : 'text'} />
                </Form.Item>
              ))}
              <Space wrap>
                {[
                  ['price', 'Price (₹)'],
                  ['discount', 'Discount (₹)'],
                  ['gst', 'GST (%)'],
                ].map(([name, label]) => (
                  <Form.Item key={name} name={name} label={label} rules={[{ required: true }]}>
                    <InputNumber min={0} precision={2} />
                  </Form.Item>
                ))}
              </Space>
              <h2>Total {money(total(values))}</h2>
            </>
          )}
        </Form>
      </Modal>
      <Modal
        open={!!print}
        title="Preview"
        okText="Print / Save PDF"
        onOk={() => window.print()}
        onCancel={() => setPrint(null)}
      >
        {printable}
      </Modal>
    </>
  );
}
