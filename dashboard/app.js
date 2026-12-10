(function () {
  'use strict';
  var data = window.RADAR;
  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  var pct = function (v) { return v === null ? 'n/a' : (v >= 0 ? '+' : '') + v.toFixed(2) + '%'; };
  var board = document.getElementById('board');
  var filter = document.getElementById('filter');
  var watchOnly = document.getElementById('watch-only');
  var detail = document.getElementById('detail');

  document.getElementById('meta').textContent =
    'Snapshot ' + data.as_of + ' · ' + data.rows.length + ' protocols · watchlist floor ' + usd.format(data.floor_usd);
  document.getElementById('model-text').textContent =
    'Option A multi-factor score: (TVL in $M)^' + data.model.tvl_exponent + ' × $' +
    (data.model.tvl_to_value / 1000) + 'k × growth (capped at ' + data.model.growth_cap +
    '×) × maturity × category × chains. No-token protocols rank ahead of tokened protocols (discounted by ' +
    (1 - data.model.token_discount) * 100 + '% and scaled below the lowest no-token value); watchlist protocols get a ' +
    Math.round((data.model.watchlist_boost - 1) * 100) + '% boost. This is the entry’s own claim, not a prediction.';

  function cell(text, cls) {
    var td = document.createElement('td');
    if (cls) td.className = cls;
    td.textContent = text;
    return td;
  }

  function visible(r) {
    if (watchOnly.checked && !r.watchlist) return false;
    var q = filter.value.trim().toLowerCase();
    if (!q) return true;
    return (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) !== -1;
  }

  function showDetail(r) {
    document.getElementById('detail-name').textContent = r.name + ' (rank ' + r.rank + ')';
    var facts = document.getElementById('detail-facts');
    facts.textContent = '';
    [['Implied value', usd.format(r.implied_value_usd)],
     ['TVL', usd.format(r.tvl_usd)],
     ['7-day change', pct(r.change_7d)],
     ['Category', r.category || 'none recorded'],
     ['Chains', r.chains.join(', ') || 'none recorded'],
     ['Watchlist', r.watchlist ? 'yes' : 'no']].forEach(function (f) {
      var dt = document.createElement('dt'); dt.textContent = f[0];
      var dd = document.createElement('dd'); dd.textContent = f[1];
      facts.appendChild(dt); facts.appendChild(dd);
    });
    var steps = document.getElementById('detail-steps');
    steps.textContent = '';
    r.farm_steps.forEach(function (s) {
      var li = document.createElement('li'); li.textContent = s; steps.appendChild(li);
    });
    detail.hidden = false;
    detail.scrollIntoView({ behavior: 'smooth' });
  }

  function render() {
    board.textContent = '';
    data.rows.filter(visible).forEach(function (r) {
      var tr = document.createElement('tr');
      tr.appendChild(cell(String(r.rank), 'num'));
      tr.appendChild(cell(r.name));
      tr.appendChild(cell(usd.format(r.implied_value_usd), 'num'));
      tr.appendChild(cell(usd.format(r.tvl_usd), 'num'));
      tr.appendChild(cell(pct(r.change_7d), 'num'));
      tr.appendChild(cell(r.watchlist ? 'yes' : ''));
      tr.addEventListener('click', function () { showDetail(r); });
      board.appendChild(tr);
    });
  }

  filter.addEventListener('input', render);
  watchOnly.addEventListener('change', render);
  document.getElementById('close').addEventListener('click', function () { detail.hidden = true; });
  render();
})();
