const { tenantId: tenantIdSchema } = require('../validation/schemas');
const { errorBody } = require('../http/errors');

function requireTenant(req, res, next) {
  const header = req.get('x-tenant-id');
  if (!header) {
    return res.status(401).json(errorBody('TENANT_REQUIRED', 'x-tenant-id header is required'));
  }
  const parsed = tenantIdSchema.safeParse(header);
  if (!parsed.success) {
    return res.status(400).json(errorBody('INVALID_TENANT', 'x-tenant-id header is invalid'));
  }
  req.tenantId = parsed.data;
  return next();
}

module.exports = { requireTenant };
