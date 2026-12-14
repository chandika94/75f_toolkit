function buildEntityReferenceQuery(key, rawValue) {
  const value = String(rawValue || '').replace(/^@+/, '').trim();
  const reference = `(${key}==\\"${value}\\" or ${key}==@${value})`;
  return key === 'pointRef' || key === 'scheduleRef' ? `(${reference} or (id==\\"${value}\\" or id==@${value}))` : reference;
}

function entityReferenceValues(value) {
  if (value === undefined || value === null || value === '') return [];
  let values = value;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return [];
    if (text.startsWith('[')) {
      if (!text.endsWith(']')) return null;
      try { values = JSON.parse(text); }
      catch (error) {
        const inner = text.slice(1, -1).trim();
        values = inner ? inner.split(',').map(item => item.trim().replace(/^"([^"]*)"$/, '$1')) : [];
      }
    } else values = [text];
  }
  if (!Array.isArray(values)) return null;
  if (values.some(item => typeof item !== 'string' || !item.trim() || /[\[\],"]/.test(item))) return null;
  return values.map(item => item.trim().replace(/^[rs]:/, ''));
}

function normalizeEntitySearchQuery(value) {
  const text = String(value || '').trim().toLowerCase();
  const expression = text.replace(/\\"/g,'"');
  const copied = expression.match(/^\(?\s*(\w+)\s*==\s*(?:"([^"]+)"|@([^\s)]+))\s*(?:or\s+\1\s*==\s*(?:"[^"]+"|@[^\s)]+))?\s*\)?$/);
  return (copied ? copied[2] || copied[3] : text.replace(/^"(.*)"$/,'$1')).replace(/^@+/,'');
}

function isEntityMarkerValue(value) {
  return value === true || value === 'm:' || value === 'M' || value === 'marker' || value === 'true' ||
    value === 1 || value === '' || (typeof value === 'object' && value !== null &&
      (value._kind === 'marker' || Object.keys(value).length === 0));
}

function entitySearchTags(entity) {
  const raw = entity.raw || entity;
  const tags = [entity.markers,entity.tags,entity._markers,raw.markers,raw.tags,raw._markers]
    .filter(Array.isArray).flat().map(tag => String(tag).trim()).filter(Boolean);
  for (const [key,value] of Object.entries(raw)) {
    if (!key.startsWith('_') && !/ref$/i.test(key) && isEntityMarkerValue(value)) tags.push(key);
  }
  return [...new Set(tags)];
}

function parseEntityTagSearch(query) {
  const text = String(query || '').trim().toLowerCase();
  const tokens = text.match(/\w+\s*(?:==|!=)\s*(?:"[^"]*"|@?[^()\s]+)|[\w-]+|[()]/g) || [];
  if (tokens.join('').replace(/\s/g,'') !== text.replace(/\s/g,'') || !tokens.some(token => ['and','or','not'].includes(token))) return null;
  const output = [], operators = [];
  let needsOperand = true;
  const precedence = {or:1,and:2,not:3};
  for (const token of tokens) {
    if (token === '(') {
      if (!needsOperand) return null;
      operators.push(token);
    } else if (token === ')') {
      if (needsOperand) return null;
      while (operators.length && operators[operators.length - 1] !== '(') output.push(operators.pop());
      if (operators.pop() !== '(') return null;
    } else if (token === 'not') {
      if (!needsOperand) return null;
      operators.push(token);
    } else if (token === 'and' || token === 'or') {
      if (needsOperand) return null;
      while (operators.length && precedence[operators[operators.length - 1]] >= precedence[token]) output.push(operators.pop());
      operators.push(token);
      needsOperand = true;
    } else {
      if (!needsOperand) return null;
      output.push(token);
      needsOperand = false;
    }
  }
  if (needsOperand || operators.includes('(')) return null;
  while (operators.length) output.push(operators.pop());
  return output;
}

function entitySearchField(entity, key) {
  const name = key.toLowerCase();
  for (const source of [entity,entity.raw || {}]) {
    const actualKey = Object.keys(source).find(field => field.toLowerCase() === name);
    if (actualKey !== undefined) {
      const value = source[actualKey];
      if (Array.isArray(value) && value.length === 0) return {present:false,value:undefined};
      if (value !== undefined && value !== null && value !== '' && value !== 'null' && value !== 'undefined' && (!Array.isArray(value) || value.length)) return {present:true,value};
    }
  }
  return {present:false,value:undefined};
}

function matchesEntitySearch(entity, query, searchText) {
  const text = String(query || '').trim().replace(/\\"/g,'"');
  const expression = text.replace(/^\((.*)\)$/s,'$1').trim();
  const tagExpression = parseEntityTagSearch(text);
  if (tagExpression) {
    const tags = new Set(entitySearchTags(entity).map(tag => tag.toLowerCase()));
    const values = [];
    const normalize = value => String(value ?? '').trim().replace(/^[rs]:/,'').replace(/^@+/,'').toLowerCase();
    for (const token of tagExpression) {
      if (token === 'not') values.push(!values.pop());
      else if (token === 'and' || token === 'or') {
        const right = values.pop(), left = values.pop();
        values.push(token === 'and' ? left && right : left || right);
      } else {
        const comparison = token.match(/^(\w+)\s*(==|!=)\s*(?:"([^"]*)"|@?(.+))$/);
        if (comparison) {
          const actual = entitySearchField(entity,comparison[1]);
          const matches = actual.present && (Array.isArray(actual.value) ? actual.value : [actual.value]).some(value => normalize(value) === normalize(comparison[3] ?? comparison[4]));
          values.push(comparison[2] === '!=' ? !matches : matches);
        } else values.push(tags.has(token) || entitySearchField(entity,token).present);
      }
    }
    return values[0];
  }
  const clausePattern = /(\w+)\s*(==|!=)\s*(?:"([^"]*)"|@?([^\s()]+))/gy;
  const clauses = [];
  let position = 0;
  while (position < expression.length) {
    clausePattern.lastIndex = position;
    const match = clausePattern.exec(expression);
    if (!match) break;
    clauses.push({key:match[1],operator:match[2],value:match[3] ?? match[4]});
    position = clausePattern.lastIndex;
    if (position === expression.length) break;
    const separator = expression.slice(position).match(/^\s+or\s+/i);
    if (!separator) break;
    position += separator[0].length;
  }
  const normalize = value => String(value ?? '').trim().replace(/^[rs]:/,'').replace(/^@+/,'').toLowerCase();
  if (clauses.length && position === expression.length) {
    return clauses.some(({key,operator,value}) => {
      const actual = entitySearchField(entity,key);
      const matches = actual.present && (Array.isArray(actual.value) ? actual.value : [actual.value]).some(item => normalize(item) === normalize(value));
      return operator === '!=' ? !matches : matches;
    });
  }
  const prefix = text.match(/^(==|!=)\s*(.*)$/s);
  const needle = normalizeEntitySearchQuery(prefix ? prefix[2] : text);
  const field = entitySearchField(entity,needle);
  const tags = new Set(entitySearchTags(entity).map(tag => tag.toLowerCase()));
  if (!prefix) return !text || field.present || tags.has(needle);
  const haystack = searchText ?? entity._searchText ?? [entity.id,entity.dis,entity.category,entity.pointCategory].filter(Boolean).join(' ');
  const matches = /^\w+ref$/i.test(needle) ? field.present :
    field.present || [String(haystack),...entitySearchTags(entity)].join(' ').toLowerCase().replace(/\b\w+ref\b/g,'').includes(needle);
  return prefix?.[1] === '!=' ? !matches : matches;
}
