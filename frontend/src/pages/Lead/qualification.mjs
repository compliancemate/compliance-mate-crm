export const fields = [
  { name: 'priority', label: 'Priority', choices: ['Hot', 'Warm', 'Cold'], multiple: false },
  { name: 'capacityTpd', label: 'Plant capacity (TPD)', choices: [], multiple: false },
  { name: 'projectState', label: 'State', choices: [], multiple: false },
  { name: 'district', label: 'District', choices: [], multiple: false },
  { name: 'city', label: 'City', choices: [], multiple: false },
  {
    name: 'landAvailability',
    label: 'Land availability',
    choices: ['Owned', 'Leased', 'Not Available', 'Under Arrangement'],
    multiple: false,
  },
  {
    name: 'feedstocks',
    label: 'Available feedstocks',
    choices: ['Cattle Dung', 'Press Mud', 'Agricultural Waste', 'Municipal Organic Waste', 'Other'],
    multiple: true,
  },
  { name: 'otherFeedstock', label: 'Other feedstock', choices: [], multiple: false },
  {
    name: 'investmentBudget',
    label: 'Investment capacity',
    choices: [
      'Below ₹1 Crore',
      '₹1–3 Crore',
      '₹3–5 Crore',
      '₹5–10 Crore',
      'Above ₹10 Crore',
      'Not Decided',
    ],
    multiple: false,
  },
  {
    name: 'financing',
    label: 'Financing',
    choices: ['Own Investment', 'Bank Loan Required', 'Both', 'Not Decided'],
    multiple: false,
  },
  {
    name: 'timeline',
    label: 'Expected project timeline',
    choices: ['Immediate', 'Within 3 Months', 'Within 6 Months', 'Within 12 Months', 'Not Decided'],
    multiple: false,
  },
  {
    name: 'requirements',
    label: 'Additional requirements',
    choices: [
      'Plant Setup',
      'Feasibility Study',
      'Licences',
      'Certifications',
      'Financial Assistance',
      'Technical Consultancy',
    ],
    multiple: true,
  },
];

export const locationOf = (lead) =>
  [lead.city, lead.district, lead.projectState].filter(Boolean).join(', ');
export const displayValue = (value) =>
  Array.isArray(value) ? value.filter((v) => v !== 'DPR').join(', ') : value;
export const savedFields = (lead) =>
  Object.fromEntries(
    fields.map(({ name }) => [
      name,
      name === 'requirements'
        ? lead.requirements?.filter((v) => v !== 'DPR')
        : lead[name] ?? undefined,
    ])
  );

export function qualificationChanges(values, initial) {
  const changes = {};
  for (const { name, multiple } of fields) {
    let value = values[name];
    if (name === 'otherFeedstock' && !values.feedstocks?.includes('Other')) value = '';
    if (typeof value === 'string') value = value.trim();
    if (value === '' || value == null) value = multiple ? [] : null;
    const before =
      name === 'requirements'
        ? (initial?.requirements || []).filter((v) => v !== 'DPR')
        : initial?.[name] ?? (multiple ? [] : null);
    if (JSON.stringify(before) !== JSON.stringify(value)) changes[name] = value;
  }
  return changes;
}
