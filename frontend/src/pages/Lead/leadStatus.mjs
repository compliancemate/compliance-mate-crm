// Both pages use the saved status; no leads are copied or deleted.
export const filterLeadsByStatus = (leads, notInterestedOnly = false) =>
  leads.filter((lead) => (lead.status === 'not_interested') === notInterestedOnly);

export const stages = [
  ['new', 'New Lead', 'blue'],
  ['contacted', 'Contacted', 'gold'],
  ['qualified', 'Qualified', 'purple'],
  ['meeting', 'Meeting Scheduled', 'cyan'],
  ['assessment', 'Site Visit / Assessment', 'geekblue'],
  ['proposal', 'Proposal Sent', 'orange'],
  ['negotiation', 'Negotiation', 'magenta'],
  ['won', 'Won', 'green'],
  ['lost', 'Lost', 'red'],
].map(([value, label, color]) => ({ value, label, color }));
export const statuses = [
  ...stages,
  { value: 'not_interested', label: 'Not Interested', color: 'red' },
];
export const stageLabel = (value) =>
  statuses.find((stage) => stage.value === value)?.label || value || 'New Lead';
