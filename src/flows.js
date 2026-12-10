/* Expense Chat - slash commands and guided flows.
   Loaded after app.js (see main.js). Talks to app.js only through window.ECApp. */
(function () {
  'use strict';
  var A = window.ECApp;
  if (!A) return;

  var h = A.h, call = A.callServer;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var ALL = '__all';

  /* ---------- helpers ---------- */
  function todayIso() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
  function shift(iso, days) {
    var p = iso.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + days)).toISOString().slice(0, 10);
  }
  function monthRange(iso) {
    var p = iso.split('-').map(Number);
    var m = ('0' + p[1]).slice(-2);
    var last = new Date(Date.UTC(p[0], p[1], 0)).getUTCDate();
    return { from: p[0] + '-' + m + '-01', to: p[0] + '-' + m + '-' + ('0' + last).slice(-2), label: MONTHS[p[1] - 1] + ' ' + p[0] };
  }
  function nice(iso) { var p = String(iso).split('-').map(Number); return p[2] + ' ' + MONTHS[p[1] - 1] + ' ' + p[0]; }
  function fmt(n) { return 'Rs ' + Number(n || 0).toLocaleString('en-PK', { maximumFractionDigits: 2 }); }
  function fail(e) { A.addBot((e && e.message) || A.SERVER_ERR, 'error'); }
  function put(node) { return A.place(node); }
  function note(c, text) { c.appendChild(h('div', 'report-note', text)); }

  function shell(title, sub) {
    var c = h('div', 'confirm-card preview-card flow-card');
    var head = h('div', 'card-header');
    head.appendChild(h('span', 'status-tick', '/'));
    head.appendChild(h('span', null, title));
    c.appendChild(head);
    if (sub) c.appendChild(h('div', 'report-sub', sub));
    return c;
  }

  function lists(cb) {
    call('api_getLists', []).then(function (res) {
      if (!res || !res.ok) { A.addBot((res && res.message) || 'Could not read your Sheet.', 'error'); return; }
      cb(res);
    }).catch(fail);
  }

  /* Tap-to-choose card. options: [{label, value}] */
  function choice(title, sub, options, onPick) {
    var c = shell(title, sub), row = h('div', 'flow-choices'), btns = [];
    options.forEach(function (o) {
      var b = h('button', 'glass-btn', o.label); b.type = 'button';
      b.addEventListener('click', function () {
        btns.forEach(function (x) { x.disabled = true; x.classList.toggle('primary', x === b); });
        cancel.remove();
        onPick(o.value, o.label);
      });
      btns.push(b); row.appendChild(b);
    });
    var cancel = h('button', 'mini-action', 'Cancel'); cancel.type = 'button';
    cancel.addEventListener('click', function () {
      btns.forEach(function (x) { x.disabled = true; });
      cancel.remove(); note(c, 'Cancelled.');
    });
    c.appendChild(row); c.appendChild(cancel);
    put(c);
    return c;
  }
  function opts(list) { return list.map(function (x) { return { label: x, value: x }; }); }

  /* ---------- period picker (day / range / month / all) ---------- */
  function dateCard(isRange, cb) {
    var c = shell(isRange ? 'Date range' : 'Pick a day', isRange ? 'Choose the first and last day.' : 'Choose the day.');
    var grid = h('div', 'pv-grid');
    function field(label, val) {
      var w = h('label', 'flow-field', label);
      var i = h('input', 'pv-in'); i.type = 'date'; i.value = val; w.appendChild(i); grid.appendChild(w); return i;
    }
    var a = field(isRange ? 'From' : 'Day', todayIso());
    var b = isRange ? field('To', todayIso()) : null;
    c.appendChild(grid);
    var actions = h('div', 'pv-actions'), msg = h('span', 'pv-msg');
    var go = h('button', 'glass-btn primary', 'Continue'); go.type = 'button';
    go.addEventListener('click', function () {
      if (!a.value || (b && !b.value)) { msg.textContent = 'Choose the date' + (b ? 's.' : '.'); return; }
      if (b && b.value < a.value) { msg.textContent = 'The end date is before the start date.'; return; }
      go.disabled = true; a.disabled = true; if (b) b.disabled = true;
      cb(b ? { from: a.value, to: b.value, label: nice(a.value) + ' to ' + nice(b.value) } : { from: a.value, to: a.value, label: nice(a.value) });
    });
    actions.appendChild(msg); actions.appendChild(go); c.appendChild(actions);
    put(c);
  }

  function pickPeriod(title, cb) {
    var t = todayIso();
    choice(title, 'Which period?', [
      { label: 'Today', value: 'today' }, { label: 'Yesterday', value: 'yesterday' },
      { label: 'A specific day', value: 'day' }, { label: 'Date range', value: 'range' },
      { label: 'This month', value: 'month' }, { label: 'All time', value: 'all' }
    ], function (v) {
      if (v === 'today') cb({ from: t, to: t, label: 'Today (' + nice(t) + ')' });
      else if (v === 'yesterday') { var y = shift(t, -1); cb({ from: y, to: y, label: 'Yesterday (' + nice(y) + ')' }); }
      else if (v === 'month') { var m = monthRange(t); cb({ from: m.from, to: m.to, label: m.label }); }
      else if (v === 'all') cb({ from: '', to: '', label: 'All time' });
      else dateCard(v === 'range', cb);
    });
  }

  function presetPeriod(text) {
    var t = todayIso(), s = String(text || '').toLowerCase();
    var iso = s.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (iso) return { from: iso[1], to: iso[1], label: nice(iso[1]) };
    if (/\btoday\b/.test(s)) return { from: t, to: t, label: 'Today (' + nice(t) + ')' };
    if (/\byesterday\b/.test(s)) { var y = shift(t, -1); return { from: y, to: y, label: 'Yesterday (' + nice(y) + ')' }; }
    return null;
  }
  function presetAmount(text) {
    var s = String(text || '').replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');
    var m = s.match(/\b(\d[\d,]*(?:\.\d+)?)\b/);
    return m ? m[1].replace(/,/g, '') : '';
  }

  function fetchRows(filter, cb) {
    call('api_listTransactions', [filter]).then(function (res) {
      if (!res || !res.ok) { A.addBot((res && res.message) || 'Could not load transactions.', 'error'); return; }
      cb(res.rows || []);
    }).catch(fail);
  }

  function totals(rows) {
    var t = { exp: 0, inc: 0, trf: 0 };
    rows.forEach(function (x) {
      var k = x.type.toLowerCase();
      if (k === 'expense') t.exp += x.amount; else if (k === 'income') t.inc += x.amount; else t.trf++;
    });
    return t;
  }

  function metaOf(t) {
    return nice(t.date) + ' \u00B7 ' + (t.type === 'Transfer' ? 'Transfer ' + t.account + ' \u2192 ' + t.toAccount : (t.category || t.type) + ' \u00B7 ' + t.account);
  }

  /* ---------- /show ---------- */
  function listCard(rows, r) {
    var t = totals(rows);
    A.addReport({
      headLabel: 'Transactions', title: 'All transactions', subtitle: r.label,
      totalLabel: 'Total spent', totalAmount: fmt(t.exp),
      rows: rows.map(function (x) {
        return {
          label: x.description || x.category || x.type, meta: metaOf(x),
          value: (x.type === 'Income' ? '+' : x.type === 'Expense' ? '-' : '') + fmt(x.amount),
          rowIndex: x.rowIndex, actions: { edit: { rowIndex: x.rowIndex }, delete: { rowIndex: x.rowIndex } }
        };
      })
    }, null);
  }

  function summaryCard(rows, r) {
    if (!rows.length) { A.addBot('Query completed: no transactions found for ' + r.label + '.', 'query'); return; }
    var t = totals(rows);
    A.addBot('Query completed: ' + rows.length + ' transaction' + (rows.length === 1 ? '' : 's') + ' (' + r.label + '). Spent ' + fmt(t.exp) + (t.inc ? ', received ' + fmt(t.inc) : '') + '.', 'query');
    var sumRows = [{ label: 'Transactions', value: String(rows.length) }];
    if (t.inc) sumRows.push({ label: 'Received', value: fmt(t.inc) });
    if (t.trf) sumRows.push({ label: 'Transfers', value: String(t.trf) });
    var card = A.addReport({ title: 'Transactions', subtitle: r.label, totalLabel: 'Total spent', totalAmount: fmt(t.exp), rows: sumRows }, null);
    var act = h('div', 'card-actions');
    var b = h('button', 'glass-btn primary', 'Show all ' + rows.length + ' transactions'); b.type = 'button';
    b.addEventListener('click', function () { b.disabled = true; listCard(rows, r); });
    act.appendChild(b); card.appendChild(act);
  }

  function showFlow(text) {
    var pre = presetPeriod(text);
    function go(r) { fetchRows({ from: r.from, to: r.to }, function (rows) { summaryCard(rows, r); }); }
    if (pre) go(pre); else pickPeriod('Show transactions', go);
  }

  /* ---------- /breakdown ---------- */
  function breakdownFlow() {
    pickPeriod('Category breakdown', function (r) {
      fetchRows({ from: r.from, to: r.to, type: 'Expense' }, function (rows) {
        if (!rows.length) { A.addBot('Query completed: no expenses found for ' + r.label + '.', 'query'); return; }
        var total = 0, groups = {};
        rows.forEach(function (x) { total += x.amount; var k = x.category || 'Uncategorized'; (groups[k] = groups[k] || { a: 0, n: 0 }); groups[k].a += x.amount; groups[k].n++; });
        var out = Object.keys(groups).sort(function (a, b) { return groups[b].a - groups[a].a; }).map(function (k) {
          return { label: k, value: fmt(groups[k].a), meta: Math.round(groups[k].a / total * 100) + '% \u00B7 ' + groups[k].n + ' transactions' };
        });
        A.addBot('Query completed: ' + fmt(total) + ' spent across ' + out.length + ' categories (' + r.label + ').', 'query');
        A.addReport({ title: 'Spending by category', subtitle: r.label, totalLabel: 'Total spent', totalAmount: fmt(total), rows: out }, null);
      });
    });
  }

  /* ---------- /delete ---------- */
  function filterCard(r, prefillAmount, cb) {
    lists(function (l) {
      var c = shell('Narrow it down (optional)', r.label + ' \u00B7 leave blank to match everything');
      var grid = h('div', 'pv-grid');
      function wrap(label, node) { var w = h('label', 'flow-field', label); w.appendChild(node); grid.appendChild(w); return node; }
      var amt = wrap('Exact amount', h('input', 'pv-in')); amt.type = 'number'; amt.min = '0'; amt.step = '0.01'; amt.value = prefillAmount || ''; amt.placeholder = 'e.g. 150';
      var txt = wrap('Description contains', h('input', 'pv-in')); txt.type = 'text'; txt.placeholder = 'e.g. fries';
      var cat = wrap('Category', h('select', 'pv-in'));
      var acc = wrap('Account', h('select', 'pv-in'));
      [['Any category', cat, l.categories], ['Any account', acc, l.accounts]].forEach(function (p) {
        var o = h('option', null, p[0]); o.value = ''; p[1].appendChild(o);
        p[2].forEach(function (x) { var op = h('option', null, x); op.value = x; p[1].appendChild(op); });
      });
      c.appendChild(grid);
      var actions = h('div', 'pv-actions'), msg = h('span', 'pv-msg');
      var go = h('button', 'glass-btn primary', 'Find transactions'); go.type = 'button';
      go.addEventListener('click', function () {
        go.disabled = true; [amt, txt, cat, acc].forEach(function (n) { n.disabled = true; });
        cb({ amount: amt.value ? Number(amt.value) : '', text: txt.value.trim(), category: cat.value, account: acc.value });
      });
      actions.appendChild(msg); actions.appendChild(go); c.appendChild(actions);
      put(c);
    });
  }

  function selectCard(rows, r) {
    if (!rows.length) { A.addBot('No matching transactions found for ' + r.label + '.', 'query'); return; }
    var c = shell('Select what to delete', rows.length + ' found \u00B7 ' + r.label + ' \u00B7 untick anything you want to keep');
    var list = h('div', 'pv-list custom-scroll'), refs = [];
    var sum = h('div', 'report-sub');
    var actions = h('div', 'pv-actions'), msg = h('span', 'pv-msg');
    var cancel = h('button', 'glass-btn', 'Cancel'); cancel.type = 'button';
    var del = h('button', 'glass-btn danger', 'Delete selected'); del.type = 'button';
    var armed = false;

    function picked() { return refs.filter(function (x) { return x.chk.checked; }).map(function (x) { return x.t; }); }
    function update() {
      var p = picked(), total = p.reduce(function (n, x) { return n + x.amount; }, 0);
      sum.textContent = 'Selected: ' + p.length + ' \u00B7 ' + fmt(total);
      armed = false; del.textContent = 'Delete selected'; msg.textContent = '';
    }
    rows.forEach(function (t) {
      var row = h('label', 'sel-row'), chk = h('input'); chk.type = 'checkbox'; chk.checked = true;
      var main = h('div', 'sel-main');
      main.appendChild(h('div', null, t.description || t.category || t.type));
      main.appendChild(h('div', 'sel-meta', metaOf(t)));
      row.appendChild(chk); row.appendChild(main); row.appendChild(h('span', 'sel-amt', fmt(t.amount)));
      chk.addEventListener('change', update);
      list.appendChild(row); refs.push({ chk: chk, t: t });
    });
    c.appendChild(list); c.appendChild(sum);
    actions.appendChild(msg); actions.appendChild(cancel); actions.appendChild(del); c.appendChild(actions);

    function lock() { refs.forEach(function (x) { x.chk.disabled = true; }); cancel.disabled = true; del.disabled = true; }
    cancel.addEventListener('click', function () { lock(); actions.remove(); note(c, 'Cancelled. Nothing was deleted.'); });
    del.addEventListener('click', function () {
      var p = picked();
      if (!p.length) { msg.textContent = 'Tick at least one transaction.'; return; }
      if (!armed) { armed = true; del.textContent = 'Tap again to delete ' + p.length; return; }
      lock(); msg.textContent = 'Deleting...';
      var total = p.reduce(function (n, x) { return n + x.amount; }, 0);
      call('api_deleteRows', [p.map(function (x) { return { rowIndex: x.rowIndex, date: x.date, amount: x.amount, description: x.description }; })]).then(function (res) {
        if (res && res.ok) {
          actions.remove(); note(c, 'Deleted.');
          A.addBot('Deleted ' + res.deleted + ' transaction' + (res.deleted === 1 ? '' : 's') + ' (' + fmt(total) + ').', 'added');
        } else {
          refs.forEach(function (x) { x.chk.disabled = false; }); cancel.disabled = false; del.disabled = false;
          armed = false; del.textContent = 'Delete selected';
          msg.textContent = (res && res.message) || 'Could not delete.';
        }
      }).catch(function (e) { cancel.disabled = false; del.disabled = false; msg.textContent = (e && e.message) || A.SERVER_ERR; });
    });
    update();
    put(c);
  }

  function deleteFlow(text) {
    var pre = presetPeriod(text), amount = presetAmount(text);
    function go(r) {
      filterCard(r, amount, function (f) {
        fetchRows({ from: r.from, to: r.to, amount: f.amount, text: f.text, category: f.category, account: f.account }, function (rows) { selectCard(rows, r); });
      });
    }
    if (pre) go(pre); else pickPeriod('Delete transactions', go);
  }

  /* ---------- budgets ---------- */
  function period() { var d = new Date(); return { m: d.getMonth() + 1, y: d.getFullYear() }; }

  function showBudget(cat) {
    var p = period();
    call('api_getBudget', [p.m, p.y, cat || null]).then(function (res) {
      if (!res || !res.ok) { A.addBot((res && res.message) || 'Could not load budgets.', 'error'); return; }
      if (cat && !(res.card && res.card.rows && res.card.rows.length)) {
        A.addBot('No budget is set for ' + cat + ' yet.', 'query');
        choice('Set a budget for ' + cat + '?', '', [{ label: 'Set budget', value: 'y' }, { label: 'Not now', value: 'n' }], function (v) { if (v === 'y') setBudgetFlow(cat); });
        return;
      }
      if (res.reply) A.addBot(res.reply, 'query');
      if (res.card) A.addBudgetCard(res.card, null);
    }).catch(fail);
  }

  function budgetFlow() {
    lists(function (l) {
      var o = [{ label: 'All categories', value: ALL }].concat(l.categories.map(function (x) { return { label: x, value: x }; }));
      choice('Budget status', 'Which category?', o, function (v) { showBudget(v === ALL ? null : v); });
    });
  }

  function amountCard(cat) {
    var p = period();
    call('api_getBudget', [p.m, p.y, cat]).then(function (res) {
      var cur = res && res.card && res.card.rows && res.card.rows.length ? res.budget.rows[0].budget : 0;
      var c = shell('Budget for ' + cat, cur ? 'Current monthly budget: ' + fmt(cur) : 'No budget set yet.');
      var w = h('label', 'flow-field', 'Monthly budget (PKR)');
      var i = h('input', 'pv-in'); i.type = 'number'; i.min = '1'; i.step = '1'; i.placeholder = 'e.g. 15000'; if (cur) i.value = cur;
      w.appendChild(i); c.appendChild(w);
      var actions = h('div', 'pv-actions'), msg = h('span', 'pv-msg');
      var save = h('button', 'glass-btn primary', 'Save budget'); save.type = 'button';
      function doSave() {
        var n = Number(i.value);
        if (!(n > 0) || !isFinite(n)) { msg.textContent = 'Enter a positive amount.'; return; }
        save.disabled = true; i.disabled = true; msg.textContent = 'Saving...';
        call('api_setBudget', [cat, n]).then(function (r) {
          if (r && r.ok) { actions.remove(); A.addBot(r.message || 'Budget saved.', 'added'); showBudget(cat); }
          else { save.disabled = false; i.disabled = false; msg.textContent = (r && r.message) || 'Could not save.'; }
        }).catch(function (e) { save.disabled = false; i.disabled = false; msg.textContent = (e && e.message) || A.SERVER_ERR; });
      }
      save.addEventListener('click', doSave);
      i.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doSave(); } });
      actions.appendChild(msg); actions.appendChild(save); c.appendChild(actions);
      put(c); i.focus();
    }).catch(fail);
  }

  function setBudgetFlow(cat) {
    if (cat) { amountCard(cat); return; }
    lists(function (l) {
      choice('Set a budget', 'Which category?', opts(l.categories), function (v) { amountCard(v); });
    });
  }

  function clearBudgetFlow() {
    var p = period();
    call('api_getBudget', [p.m, p.y, null]).then(function (res) {
      var names = (res && res.card && res.card.rows || []).map(function (r) { return r.label; });
      if (!names.length) { A.addBot('You have no budgets set.', 'query'); return; }
      var o = [{ label: 'All budgets', value: ALL }].concat(opts(names));
      choice('Clear a budget', 'Which category?', o, function (v) {
        var what = v === ALL ? 'all budgets' : 'the ' + v + ' budget';
        choice('Remove ' + what + '?', 'Only the limit is removed. Your transactions are not touched.', [{ label: 'Remove', value: 'y' }, { label: 'Keep', value: 'n' }], function (ok) {
          if (ok !== 'y') { A.addBot('Kept. Nothing changed.', 'query'); return; }
          call('api_clearBudget', [v === ALL ? null : v]).then(function (r) {
            A.addBot((r && r.message) || 'Done.', r && r.ok ? 'added' : 'error');
          }).catch(fail);
        });
      });
    }).catch(fail);
  }

  /* ---------- /help ---------- */
  var CMDS = [
    { name: 'add', desc: 'How to add expenses, income and transfers', modes: ['finance'], run: function () {
      A.addBot('Just type it, no command needed:\n\u2022 120 bus fare\n\u2022 200 fries from nayapay\n\u2022 received 300 in cash\n\u2022 transferred 500 from cash to nayapay\nSeveral at once also works: "120 bus cash, 200 fries, 300 received". I will ask for any account or category you leave out.', 'query'); } },
    { name: 'show', desc: 'Show transactions for a day, range or month', modes: ['finance'], run: showFlow },
    { name: 'delete', desc: 'Delete specific transactions by date, amount or category', modes: ['finance'], run: deleteFlow },
    { name: 'clear', desc: 'Clear ALL transactions (asks to confirm)', modes: ['finance'], run: function () { A.sendText('clear'); } },
    { name: 'undo', desc: 'Undo the last transaction', modes: ['finance'], run: function () { A.sendText('undo'); } },
    { name: 'balance', desc: 'Balance of every account', modes: ['finance'], run: function () { A.sendText('show all account balances'); } },
    { name: 'breakdown', desc: 'Spending by category for a period', modes: ['finance'], run: breakdownFlow },
    { name: 'budget', desc: 'Budget status for a category or all', modes: ['finance'], run: budgetFlow },
    { name: 'setbudget', desc: 'Create or change a category budget', modes: ['finance'], run: function () { setBudgetFlow(); } },
    { name: 'clearbudget', desc: 'Remove one budget or all budgets', modes: ['finance'], run: clearBudgetFlow },
    { name: 'export', desc: 'Download a monthly report', modes: ['finance'], run: function () { A.downloadReport(); } },
    { name: 'chatbot', desc: 'Switch to the General Chatbot', modes: ['finance'], run: function () { A.newThread('chat'); } },
    { name: 'finance', desc: 'Switch to the Finance Manager', modes: ['chat'], run: function () { A.newThread('finance'); } },
    { name: 'new', desc: 'Start a new chat', modes: ['finance', 'chat'], run: function () { A.newThread(A.getMode()); } },
    { name: 'help', desc: 'Show everything this app can do', modes: ['finance', 'chat'], run: helpCard }
  ];

  function helpCard() {
    var mode = A.getMode();
    var c = shell('Help', mode === 'finance' ? 'Type normally to add transactions, or start with / for commands.' : 'Ask anything. Start with / for commands.');
    var ul = h('ul', 'report-rows custom-scroll');
    CMDS.filter(function (x) { return x.modes.indexOf(mode) >= 0; }).forEach(function (x) {
      var li = h('li', 'report-row'), main = h('div', 'rr-main');
      main.appendChild(h('span', 'rr-label', '/' + x.name)); main.appendChild(h('span', 'rr-meta', x.desc));
      li.appendChild(main); ul.appendChild(li);
    });
    c.appendChild(ul);
    if (mode === 'finance') note(c, 'Also works as plain words: "budget status", "show transactions", "delete transaction today 150", "set budget".');
    put(c);
  }

  /* ---------- plain-words routing + slash execution ---------- */
  function intercept(text) {
    var t = String(text || '').trim(), low = t.toLowerCase();
    if (!t) return false;
    if (t.charAt(0) === '/') {
      var name = low.slice(1).split(/\s+/)[0], cmd = CMDS.filter(function (x) { return x.name === name && x.modes.indexOf(A.getMode()) >= 0; })[0];
      A.addUser(t);
      if (cmd) cmd.run(t); else A.addBot('I do not know "/' + name + '". Type / to see the list, or /help.', 'error');
      return true;
    }
    if (A.getMode() !== 'finance') return false;
    var flow = null;
    if (/^(show |view |check |see )?(my |the )?budgets?( status| review| summary| report)?$/.test(low) || /^budget (status|review)/.test(low)) flow = budgetFlow;
    else if (/^(set|create|add|make|change|edit|update|alter) (a |my |the )?(category )?budgets?\b/.test(low)) flow = function () { setBudgetFlow(); };
    else if (/^(clear|remove|delete|reset) (my |the |a |all )?(category )?budgets?\b/.test(low)) flow = clearBudgetFlow;
    else if (/^(show|list|view|see) (me )?(all |my )?(the )?transactions?\b/.test(low)) flow = function () { showFlow(t); };
    else if (/^(show |view )?(category )?breakdown$/.test(low)) flow = breakdownFlow;
    else if (low === 'help') flow = helpCard;
    else if (/^(delete|remove|clear)\b/.test(low) && !/^(clear|clear all|clear transactions|clear my transactions)$/.test(low)) flow = function () { deleteFlow(t); };
    if (!flow) return false;
    A.addUser(t);
    flow();
    return true;
  }

  /* ---------- slash menu ---------- */
  var input = document.getElementById('input'), form = document.getElementById('composer');
  var menu = h('div', 'slash-menu custom-scroll hidden');
  menu.setAttribute('role', 'listbox');
  var items = [], active = 0;
  if (form) { form.style.position = 'relative'; form.appendChild(menu); }

  function hide() { menu.classList.add('hidden'); items = []; }
  function pick(cmd) {
    hide();
    A.setInput('');
    A.addUser('/' + cmd.name);
    cmd.run('/' + cmd.name);
    input.focus();
  }
  function render() {
    menu.innerHTML = '';
    items.forEach(function (cmd, i) {
      var row = h('div', 'slash-item' + (i === active ? ' active' : ''));
      row.setAttribute('role', 'option');
      row.appendChild(h('span', 'slash-name', '/' + cmd.name));
      row.appendChild(h('span', 'slash-desc', cmd.desc));
      row.addEventListener('mousedown', function (e) { e.preventDefault(); pick(cmd); });
      menu.appendChild(row);
    });
    menu.classList.remove('hidden');
    var el = menu.children[active]; if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }
  function refresh() {
    var v = input.value;
    if (!/^\/[a-z]*$/i.test(v)) { hide(); return; }
    var q = v.slice(1).toLowerCase(), mode = A.getMode();
    var avail = CMDS.filter(function (x) { return x.modes.indexOf(mode) >= 0; });
    items = avail.filter(function (x) { return x.name.indexOf(q) === 0; });
    if (!items.length) items = avail.filter(function (x) { return x.name.indexOf(q) >= 0; });
    if (!items.length) { hide(); return; }
    active = 0; render();
  }
  if (input) {
    input.addEventListener('input', refresh);
    input.addEventListener('blur', function () { setTimeout(hide, 120); });
    input.addEventListener('keydown', function (e) {
      if (menu.classList.contains('hidden') || !items.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % items.length; render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + items.length) % items.length; render(); }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); pick(items[active]); }
      else if (e.key === 'Escape') { e.preventDefault(); hide(); }
    }, true);
  }

  window.ECFlows = {
    intercept: intercept,
    open: function (name, arg) {
      if (name === 'setbudget') setBudgetFlow(arg);
      else if (name === 'budget') budgetFlow();
    }
  };
})();
