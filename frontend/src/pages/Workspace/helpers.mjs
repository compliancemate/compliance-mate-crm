export const pending = (row) =>
  (row.followUps || [])
    .filter((f) => f.status !== 'done' && f.date)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
export const money = (value) =>
  Number(value || 0).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  });
export const person = (row) => [row.name, row.surname].filter(Boolean).join(' ');
export const total = (q) =>
  Math.round((Number(q.price) - Number(q.discount || 0)) * (100 + Number(q.gst || 0))) / 100;
export const paid = (q) => (q.payments || []).reduce((n, p) => n + p.amount, 0);
