const STATUS_RANK = {
  QUEUED: 0,
  SENT: 1,
  DELIVERED: 2,
  READ: 3,
  FAILED: 4,
};

const STATUS_TIMESTAMP_COLUMN = {
  SENT: 'sent_at',
  DELIVERED: 'delivered_at',
  READ: 'read_at',
  FAILED: 'failed_at',
};

// Forward-only progression. FAILED is only accepted before the message reaches
// the recipient (QUEUED or SENT); afterwards it is treated as stale.
function isTransitionAllowed(currentStatus, nextStatus) {
  if (!(currentStatus in STATUS_RANK) || !(nextStatus in STATUS_RANK)) {
    return false;
  }
  if (nextStatus === 'FAILED') {
    return currentStatus === 'QUEUED' || currentStatus === 'SENT';
  }
  return STATUS_RANK[nextStatus] > STATUS_RANK[currentStatus];
}

module.exports = { STATUS_RANK, STATUS_TIMESTAMP_COLUMN, isTransitionAllowed };
