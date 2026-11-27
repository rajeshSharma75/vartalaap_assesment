function errorBody(code, message, details) {
  const error = { code, message };
  if (details && details.length > 0) {
    error.details = details;
  }
  return { error };
}

function validationDetails(result) {
  return result.error.issues.map((issue) => ({
    field: issue.path.join('.') || 'body',
    message: issue.message,
  }));
}

module.exports = { errorBody, validationDetails };
