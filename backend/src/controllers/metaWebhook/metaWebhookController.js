const axios = require('axios');
const crypto = require('crypto');
const { insert } = require('../../services/leadAllocation');
const Lead = require('../../models/erpModels/Lead');
const enabled = () =>
  Boolean(
    process.env.META_PAGE_ACCESS_TOKEN &&
      process.env.META_WEBHOOK_VERIFY_TOKEN &&
      process.env.META_APP_SECRET
  );
exports.verifyWebhook = (req, res) => {
  if (!enabled()) return res.sendStatus(503);
  if (
    req.query['hub.mode'] === 'subscribe' &&
    req.query['hub.verify_token'] === process.env.META_WEBHOOK_VERIFY_TOKEN
  )
    return res.status(200).send(String(req.query['hub.challenge'] || ''));
  return res.sendStatus(403);
};

exports.receiveWebhook = async (req, res) => {
  if (!enabled()) return res.sendStatus(503);
  const actual = String(req.get('x-hub-signature-256') || '');
  const expected =
    'sha256=' +
    crypto
      .createHmac('sha256', process.env.META_APP_SECRET)
      .update(req.rawBody || Buffer.alloc(0))
      .digest('hex');
  if (
    actual.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
  )
    return res.sendStatus(403);
  try {
    for (const entry of req.body.entry || [])
      for (const change of entry.changes || []) {
        if (change.field !== 'leadgen') continue;
        const id = String(change.value?.leadgen_id || '');
        if (!/^\d+$/.test(id)) continue;
        if (await Lead.exists({ metaLeadId: id })) continue;
        const { data } = await axios.get(
          `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || 'v26.0'}/${id}`,
          { params: { access_token: process.env.META_PAGE_ACCESS_TOKEN }, timeout: 12000 }
        );
        const fields = Object.fromEntries(
          (data.field_data || []).map((f) => [f.name, f.values?.[0]])
        );
        await insert(
          {
            metaLeadId: id,
            serviceType: 'Biogas',
            submittedAt: data.created_time || new Date(),
            leadName: fields.full_name || fields.name || 'Meta Lead',
            email: fields.email || '',
            phone: fields.phone_number || '',
            source: 'Meta Lead Ads',
            status: 'new',
          },
          'meta'
        );
      }
    return res.sendStatus(200);
  } catch (e) {
    console.error('Meta delivery failed:', e.name);
    return res.sendStatus(503);
  }
};
