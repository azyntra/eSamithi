// Small helpers every money rule shares (OFFICER-ROLES §8.4).

// An error the API answers with: statusCode becomes the HTTP status, and a
// string code is echoed to the client (server.js error handler)
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(String(v)));
const rupees = (cents) => `Rs. ${(cents / 100).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// The same error the office routes have always thrown for a plain refusal
const refuse = (statusCode, message) => Object.assign(new Error(message), { statusCode });

module.exports = { fail, isDate, rupees, refuse };
