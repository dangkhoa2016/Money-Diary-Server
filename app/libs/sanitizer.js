const htmlEntities = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#x27;',
  '/': '&#x2F;',
  '`': '&#x60;',
  '=': '&#x3D;',
};

const sqlSpecialChars = {
  "'": "''",
  '"': '""',
  '\\': '\\\\',
  '\0': '\\0',
  '\b': '\\b',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
  '\u001A': '\\Z',
  '\u0025': '\\%',
  '\u005F': '\\_',
};

const escapeHTML = (str) => {
  return String(str)
    .replace(/[&<>"'`=/]/g, (c) => htmlEntities[c] || c);
};

const stripHTMLTags = (str) => {
  return String(str).replace(/<[^>]*>?/gm, '');
};

const escapeSQL = (str) => {
  return String(str).replace(/['"\\\0\b\n\r\t\u001A\u0025\u005F]/g, (c) => sqlSpecialChars[c] || c);
};

const removeSqlComment = (str) => {
  return String(str).replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
};

const sanitizeString = (value, options = {}) => {
  options = options || {};
  let result = String(value).trim();

  if (options.html)
    result = escapeHTML(result);

  if (options.text)
    result = stripHTMLTags(result);

  if (options.sql)
    result = escapeSQL(result);

  if (options.noNullBytes)
    result = result.replace(/\0/g, '');

  if (options.noControlChars)
    result = result.replace(/[\x00-\x1F\x7F]/g, '');

  if (options.maxLength)
    result = result.substring(0, options.maxLength);

  if (options.removeNewlines)
    result = result.replace(/[\r\n]+/g, ' ');

  return result;
};

const sanitizeNumber = (value, options = {}) => {
  const num = Number(String(value).replace(/[^0-9.\-+eE]+/g, ''));
  if (isNaN(num))
    return options.defaultValue || 0;

  if (options.min !== undefined && num < options.min)
    return options.min;

  if (options.max !== undefined && num > options.max)
    return options.max;

  return Math.round(num * (options.precision || 1)) / (options.precision || 1);
};

const sanitizeBoolean = (value) => {
  if (typeof value === 'boolean')
    return value;

  const str = String(value).toLowerCase();
  return str === 'true' || str === '1' || str === 'yes';
};

const sanitizeDate = (value, options = {}) => {
  const date = new Date(value);

  if (isNaN(date.getTime()))
    return options.defaultValue || null;

  if (options.min)
    return date < new Date(options.min) ? new Date(options.min) : date;

  if (options.max)
    return date > new Date(options.max) ? new Date(options.max) : date;

  return date;
};

const sanitizeEmail = (value) => {
  const emailRegex = /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/;

  if (!emailRegex.test(String(value)))
    return null;

  return String(value).toLowerCase().trim();
};

const sanitizeObject = (obj, schema, options = {}) => {
  options = options || {};
  const result = {};

  if (!obj || typeof obj !== 'object')
    return result;

  for (const [key, value] of Object.entries(obj)) {
    if (!key || !String(key).trim())
      continue;

    const fieldConfig = schema && schema[key];
    const cleanKey = sanitizeString(key, { html: true, noNullBytes: true });

    if (!value && value !== 0)
      continue;

    if (fieldConfig && Array.isArray(fieldConfig.allowedKeys) && !fieldConfig.allowedKeys.includes(key))
      continue;

    const maxLen = fieldConfig && fieldConfig.maxLength ? fieldConfig.maxLength : (options.maxFieldLength || null);

    if (maxLen)
      result[cleanKey] = sanitizeString(value, { html: true, text: true, sql: true, noNullBytes: true, noControlChars: true, maxLength: maxLen, removeNewlines: true });
    else
      result[cleanKey] = sanitizeString(value, { html: true, text: true, sql: true, noNullBytes: true, noControlChars: true, removeNewlines: true });
  }

  return result;
};

const sanitizeArray = (arr, schema, options = {}) => {
  if (!Array.isArray(arr))
    return [];

  return arr.map(item => {
    if (typeof item === 'object')
      return sanitizeObject(item, schema, options);

    if (typeof item === 'string')
      return sanitizeString(item, { html: true, text: true, sql: true, removeNewlines: true });

    return item;
  }).filter(item => item !== null && item !== undefined);
};

const containsXSS = (str) => {
  if (!str)
    return false;

  const patterns = [
    /<[^>]*script/i,
    /javascript:/i,
    /onerror\s*=/i,
    /onload\s*=/i,
    /onclick\s*=/i,
    /onmouseover\s*=/i,
    /<svg/i,
    /<iframe/i,
    /<object/i,
    /<embed/i,
    /<form/i,
    /<body/i,
    /<img\s+[^>]*on/i,
    /vbscript:/i,
    /expression\(/i,
  ];

  return patterns.some(pattern => pattern.test(str));
};

const isValidIdentifier = (name) => {
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(String(name));
};

const sanitizeFileName = (fileName) => {
  const extNames = ['.json', '.csv', '.zip', '.txt', '.xml', '.log', '.diary', '.category'];
  const sanitized = sanitizeString(fileName, { html: true, removeNewlines: true, maxLength: 255 });
  let ext = '';

  for (const [, suffix] of extNames.entries()) {
    if (sanitized.toLowerCase().endsWith(suffix)) {
      ext = suffix;
      break;
    }
  }

  const nameWithoutExt = ext ? sanitized.substring(0, sanitized.length - ext.length) : sanitized;

  return nameWithoutExt.replace(/[^a-zA-Z0-9_\-\.]/g, '_') + ext;
};

const limitStringLength = (str, maxLength) => {
  const s = String(str);
  return s.length > maxLength ? s.substring(0, maxLength) : s;
};

const sanitizeEnum = (value, allowedValues) => {
  const clean = String(value).trim();
  return allowedValues.includes(clean) ? clean : null;
};

const validateRequired = (obj, fields) => {
  if (!obj || typeof obj !== 'object')
    return Object.fromEntries(fields.map(f => [f, false]));

  return Object.fromEntries(fields.map(f => [f, obj[f] !== undefined && obj[f] !== null && obj[f] !== '']));
};

const sanitizeJSONString = (str) => {
  try {
    const parsed = JSON.parse(str);
    return JSON.stringify(parsed);
  } catch {
    return '';
  }
};

const unescapeHTML = (str) => {
  const entities = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#x27;': "'",
    '&#39;': "'",
    '&#x2F;': '/',
    '&#x60;': '`',
    '&#x3D;': '=',
  };

  return String(str).replace(/&[#\w]+;/g, (entity) => {
    return entities[entity] || entity;
  });
};

module.exports = {
  sanitizeString,
  sanitizeNumber,
  sanitizeBoolean,
  sanitizeDate,
  sanitizeEmail,
  sanitizeObject,
  sanitizeArray,
  sanitizeFileName,
  containsXSS,
  isValidIdentifier,
  limitStringLength,
  sanitizeEnum,
  validateRequired,
  sanitizeJSONString,
  escapeHTML,
  stripHTMLTags,
  escapeSQL,
  unescapeHTML,
};
